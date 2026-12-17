import "server-only";

import { appendFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";

import type {
  AiCoachSuggestion,
  BatchProductDraft,
  MenuProposal,
  SellerIntelligencePayload,
  ShopMenu,
} from "@/lib/contracts";
import {
  getAdaptionConfig,
  getAdaptionTimeoutMs,
  getEvidenceLogPath,
} from "@/lib/env";
import {
  parseAiCoachSuggestion,
  parseBatchProductDraft,
  parseMenuProposal,
  parseProductDraft,
  validateProposalAgainstMenu,
  type ProductDraft,
} from "@/lib/validation";

/**
 * Adaption AI provider adapter.
 *
 * Endpoint: POST https://api.prod.adaptionlabs.ai/api/v1/chat/completions
 * Auth:     Authorization: Bearer $ADAPTION_API_KEY
 * Model:    $ADAPTION_MODEL (default glm-5.2)
 *
 * The model only ever returns a draft patch or product draft. Nothing is
 * written to the database here: the seller reviews the proposal and publishes
 * or adds items explicitly. Output is validated strictly (unknown item ids,
 * stale revision, unknown fields and out-of-bounds values are rejected), so a
 * bad completion can never reach the database.
 */

export type MenuAiErrorCode =
  | "menu_ai_unconfigured"
  | "menu_ai_timeout"
  | "menu_ai_failed"
  | "menu_ai_invalid";

export class MenuAiUnavailableError extends Error {
  readonly code: MenuAiErrorCode;

  constructor(code: MenuAiErrorCode) {
    super(code);
    this.name = "MenuAiUnavailableError";
    this.code = code;
  }
}

const MAX_EVIDENCE_FIELD = 120;

const SYSTEM_INSTRUCTIONS = `You convert a small local business seller's note (for example a tiffin kitchen, home baker or local shop) into a strict menu patch.
The note may be in English, Indian English, Hinglish, Hindi, Tamil, Telugu, Kannada, Marathi, Bengali, Malayalam, or regional transliterated phrasing (for example: "Aaj dosa 70 rupaye", "idli khatam", "lemon rice 10 plate", "filter coffee illai / mudinchu / over", "rs 65").
Reply with ONLY a JSON object of this exact shape:
{"revision": <integer>, "changes": [{"itemId": <string>, "pricePaise"?: <integer>, "stock"?: <integer>, "soldOut"?: <boolean>}]}
Rules:
- "revision" MUST be exactly the current revision stated below.
- "itemId" MUST be one of the existing item ids below. Never invent or rename items.
- Include only fields the seller actually asks to change. Omit every unchanged field. Never guess.
- pricePaise is an integer in paise (6000 means ₹60.00, "70 rupaye" means 7000), between 100 and 1000000.
- stock is an integer between 0 and 10000 (e.g. "10 plate" or "12 left" means stock 10 or 12). soldOut is a boolean ("khatam", "finished", "nahi hai", "illai", "sold out" means soldOut: true).
- At most one change per item and at most 20 changes.
- If the note does not clearly map to a change on an existing item, reply with {"revision": <current revision>, "changes": []}.`;

function buildSystemPrompt(menu: ShopMenu): string {
  const items = menu.items
    .map(
      (item) =>
        `- ${item.id}: ${item.name}, ${item.pricePaise} paise, stock ${item.stock}${item.soldOut ? ", sold out" : ""}`,
    )
    .join("\n");
  return `${SYSTEM_INSTRUCTIONS}\n\nCurrent revision: ${menu.revision}\nCurrent items:\n${items}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** AbortSignal.timeout aborts with TimeoutError; a manual abort uses AbortError. */
function isTimeoutError(error: unknown): boolean {
  return isRecord(error) && (error.name === "TimeoutError" || error.name === "AbortError");
}

/** Accepts a bare JSON object or the same object wrapped in a code fence. */
function stripCodeFence(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```[a-zA-Z]*\s*/, "")
    .replace(/```$/, "")
    .trim();
}

function extractContent(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first: unknown = choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return null;
  const content = first.message.content;
  return typeof content === "string" ? content : null;
}

function sanitizeEvidenceField(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[^A-Za-z0-9._:/-]/g, "").slice(0, MAX_EVIDENCE_FIELD);
  return cleaned.length > 0 ? cleaned : null;
}

type EvidenceEntry = {
  at: string;
  provider: "adaption";
  completionId: string | null;
  model: string | null;
  shopSlug: string | null;
  revision: number;
  changeCount: number;
  latencyMs: number;
};

/**
 * Opt-in evidence log ($ADAPTION_EVIDENCE_LOG, a file name inside outputs/).
 * Records only the provider completion id/model and patch metadata; never the
 * transcript, buyer details or secrets. Disabled by default and never fails
 * the request. `basename` keeps the path inside outputs/.
 */
async function recordEvidence(entry: EvidenceEntry): Promise<void> {
  const logName = getEvidenceLogPath();
  if (!logName) return;
  try {
    await mkdir(join(process.cwd(), "outputs"), { recursive: true });
    await appendFile(
      join(process.cwd(), "outputs", basename(logName)),
      `${JSON.stringify(entry)}\n`,
      "utf8",
    );
  } catch {
    // Evidence logging must never break a seller request.
  }
}

type CompletionOutcome = {
  payload: unknown;
  content: string;
  model: string;
};

type ChatUserContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

/**
 * The single Adaption transport. Server-only: the key never reaches the
 * browser. Throws MenuAiUnavailableError with a clear code on any failure.
 */
async function requestCompletion(
  system: string,
  userContent: ChatUserContent,
): Promise<CompletionOutcome> {
  const config = getAdaptionConfig(Array.isArray(userContent));
  if (!config) throw new MenuAiUnavailableError("menu_ai_unconfigured");

  let response: Response;
  try {
    response = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(getAdaptionTimeoutMs()),
      cache: "no-store",
    });
  } catch (error) {
    throw new MenuAiUnavailableError(
      isTimeoutError(error) ? "menu_ai_timeout" : "menu_ai_failed",
    );
  }

  if (!response.ok) throw new MenuAiUnavailableError("menu_ai_failed");

  let payload: unknown;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    throw new MenuAiUnavailableError("menu_ai_invalid");
  }

  const content = extractContent(payload);
  if (!content) throw new MenuAiUnavailableError("menu_ai_invalid");

  return { payload, content, model: config.model };
}

function parseJsonContent(content: string): unknown {
  try {
    return JSON.parse(stripCodeFence(content)) as unknown;
  } catch {
    throw new MenuAiUnavailableError("menu_ai_invalid");
  }
}

export type ProposeMenuInput = {
  shopSlug: string;
  menu: ShopMenu;
  text: string;
};

/**
 * Calls Adaption and returns a validated draft proposal.
 * Throws MenuAiUnavailableError with a clear code on any failure.
 */
export async function proposeMenu(input: ProposeMenuInput): Promise<MenuProposal> {
  const startedAt = Date.now();
  const completion = await requestCompletion(
    buildSystemPrompt(input.menu),
    input.text,
  );

  const parsed = parseMenuProposal(parseJsonContent(completion.content));
  if (!parsed.ok) throw new MenuAiUnavailableError("menu_ai_invalid");

  const checked = validateProposalAgainstMenu(parsed.value, input.menu);
  if (!checked.ok) throw new MenuAiUnavailableError("menu_ai_invalid");

  await recordEvidence({
    at: new Date().toISOString(),
    provider: "adaption",
    completionId: isRecord(completion.payload)
      ? sanitizeEvidenceField(completion.payload.id)
      : null,
    model:
      (isRecord(completion.payload)
        ? sanitizeEvidenceField(completion.payload.model)
        : null) ?? sanitizeEvidenceField(completion.model),
    shopSlug: sanitizeEvidenceField(input.shopSlug),
    revision: input.menu.revision,
    changeCount: checked.value.changes.length,
    latencyMs: Date.now() - startedAt,
  });

  return checked.value;
}

const PRODUCT_SYSTEM_INSTRUCTIONS = `You extract exactly one new catalog product from a small local business seller's note (for example a tiffin kitchen, home baker or local shop).
The note may be in English, Indian English, Hinglish, Hindi, Tamil, Telugu, Kannada, Marathi, Bengali, Malayalam, or regional transliterated phrasing (for example: "Aaj masala dosa 65 rupaye, 8 plate", "Filter coffee 45.50 rs, 3 left").
Reply with ONLY a JSON object of this exact shape:
{"name": <string|null>, "pricePaise": <integer|null>, "stock": <integer|null>}
Rules:
- The note describes exactly one product. If it mentions more than one, use the first product only.
- "name" is the product name the seller said, 1 to 80 characters. Use null when the note does not name a product.
- "pricePaise" is the price in integer paise (65.50 rupees means 6550), between 100 and 1000000. Use null when the note has no price.
- "stock" is the available quantity as a whole number between 0 and 10000. Use null when the note has no stock or quantity.
- Include only these three keys. Never invent a name, price or stock the seller did not say, and never carry a value over from another product.
- Do not include a description, category, id, currency or any other field.`;

export type DraftProductInput = {
  text: string;
};

/**
 * Calls Adaption and returns validated details for exactly one new product.
 * Nullable fields mean the note did not mention them: the seller's form keeps
 * its own value. Nothing is saved here.
 */
export async function draftProduct(
  input: DraftProductInput,
): Promise<ProductDraft> {
  const completion = await requestCompletion(
    PRODUCT_SYSTEM_INSTRUCTIONS,
    input.text,
  );

  const parsed = parseProductDraft(parseJsonContent(completion.content));
  if (!parsed.ok) throw new MenuAiUnavailableError("menu_ai_invalid");

  return parsed.value;
}

const BATCH_CATALOG_SYSTEM_INSTRUCTIONS = `You extract a list of catalog products from a small local business seller's voice/text note and/or a photo of a menu board or handwritten price list.
Notes and menus may be in English, Indian English, Hinglish, Hindi, Tamil, Telugu, Kannada, Marathi, Bengali, Malayalam, or regional transliterated phrasing (for example: "Idli 40 rupaye 10 plate, Masala Dosa 70 rs, Filter Coffee 30").
Reply with ONLY a JSON object of this exact shape:
{"items": [{"name": <string>, "description"?: <string>, "pricePaise": <integer>, "stock": <integer>, "category"?: <string>, "dietary"?: "veg" | "egg" | "non_veg"}]}
Rules:
- Return between 1 and 30 items inside "items".
- "name" is 1 to 80 characters.
- "description" is optional, up to 280 characters. Omit if not stated or implied by the menu line.
- "pricePaise" is required, integer in paise (e.g. ₹65 or "65 rupaye" means 6500), between 100 and 1000000.
- "stock" is required, integer between 0 and 10000. Use 0 if marked sold out / khatam; if the note or photo lists a dish and price without a quantity, use 10 as the default stock.
- "category" is optional, up to 40 characters (e.g. "Tiffin", "Rice & Mains", "Snacks", "Beverages", "Bakery").
- "dietary" is optional: "veg", "egg", or "non_veg" (infer clearly from dish name when obvious, e.g. chicken/mutton/fish -> "non_veg", egg/omelette -> "egg", otherwise "veg").
- Include ONLY these keys per item. Do not include id, currency, or any other top-level key besides "items".`;

export type DraftCatalogBatchInput = {
  text?: string;
  imageDataUrl?: string;
};

/**
 * Calls Adaption (text and/or multimodal image_url) to extract multiple catalog
 * products for seller review. Never writes to the database.
 */
export async function draftCatalogBatch(
  input: DraftCatalogBatchInput,
): Promise<BatchProductDraft> {
  const trimmedText = input.text?.trim() ?? "";
  const trimmedImage = input.imageDataUrl?.trim() ?? "";

  if (!trimmedText && !trimmedImage) {
    throw new MenuAiUnavailableError("menu_ai_invalid");
  }

  const userContent: ChatUserContent = trimmedImage
    ? [
        {
          type: "text",
          text:
            trimmedText ||
            "Extract all products, prices, and optional categories/dietary tags visible in this menu image.",
        },
        {
          type: "image_url",
          image_url: { url: trimmedImage },
        },
      ]
    : trimmedText;

  const completion = await requestCompletion(
    BATCH_CATALOG_SYSTEM_INSTRUCTIONS,
    userContent,
  );

  const parsed = parseBatchProductDraft(parseJsonContent(completion.content));
  if (!parsed.ok) throw new MenuAiUnavailableError("menu_ai_invalid");

  return parsed.value;
}


const BUSINESS_COACH_SYSTEM_INSTRUCTIONS = `You are DukaanLive's practical daily business coach for a small local shop owner.
Given aggregated, factual shop metrics (sales, profit coverage, slow-moving stock, customer demand requests, supplier price comparisons, retention, and upcoming occasions), generate concise, actionable daily advice.
Reply with ONLY a JSON object of this exact shape:
{
  "headline": <string, 1-140 chars>,
  "dailySummary": <string, 1-500 chars>,
  "itemsToPromote": [<string, 1-200 chars each, up to 5 items>],
  "underperformingItems": [<string, 1-200 chars each, up to 5 items>],
  "operationalActions": [<string, 1-200 chars each, up to 6 items>]
}
Rules:
- Base every suggestion strictly on the provided metrics. Never invent sales, prices, costs, or predictions.
- If cost data or order history is incomplete, acknowledge that gap directly instead of guessing profits or demand numbers.
- Keep each string in itemsToPromote, underperformingItems, and operationalActions <= 200 characters.
- Keep advice crisp, warm, and immediately actionable for a neighbourhood seller.`;

/**
 * Generates daily AI Business Coach suggestions grounded in aggregated shop metrics
 * (never buyer PII). Throws MenuAiUnavailableError if Adaption is unconfigured or fails.
 */
export async function generateBusinessCoach(
  shopName: string,
  intelligence: Omit<SellerIntelligencePayload, "coach">,
): Promise<AiCoachSuggestion> {
  const sanitizedMetrics = {
    shopName,
    healthScore: {
      overallScore: intelligence.healthScore.overallScore,
      grade: intelligence.healthScore.grade,
      pillars: intelligence.healthScore.pillars.map((p) => ({
        label: p.label,
        score: p.score,
        maxScore: p.maxScore,
        status: p.status,
      })),
    },
    profit: {
      confirmedOrderCount: intelligence.profit.confirmedOrderCount,
      totalRevenueInr: Number((intelligence.profit.totalRevenuePaise / 100).toFixed(2)),
      totalExpensesInr: Number((intelligence.profit.totalExpensesPaise / 100).toFixed(2)),
      netProfitInr:
        intelligence.profit.netProfitPaise !== null
          ? Number((intelligence.profit.netProfitPaise / 100).toFixed(2))
          : null,
      costCoveragePercent: intelligence.profit.costCoveragePercent,
      topProducts: intelligence.profit.productProfitability.slice(0, 5).map((p) => ({
        name: p.name,
        unitsSold: p.unitsSold,
        revenueInr: Number((p.revenuePaise / 100).toFixed(2)),
        marginPercent: p.marginPercent,
      })),
    },
    unsoldStock: intelligence.unsoldStock.items
      .filter((item) => item.status !== "healthy")
      .slice(0, 5)
      .map((item) => ({
        name: item.name,
        stock: item.stock,
        unitsSold30d: item.unitsSold30d,
        status: item.status,
      })),
    topDemandRequests: intelligence.demand.insights
      .filter((d) => d.openRequests > 0)
      .slice(0, 5)
      .map((d) => ({
        item: d.displayName,
        openRequests: d.openRequests,
      })),
    supplierSavings: intelligence.suppliers.comparisons.slice(0, 3).map((c) => ({
      product: c.productName,
      cheapestSupplier: c.cheapestSupplierName,
      potentialSavingsInr: Number((c.potentialSavingsPaise / 100).toFixed(2)),
    })),
    retention: {
      totalCustomers: intelligence.retention.totalCustomers,
      repeatCustomers: intelligence.retention.repeatCustomers,
      decliningCount: intelligence.retention.decliningCount,
      inactiveCount: intelligence.retention.inactiveCount,
      hasSufficientData: intelligence.retention.hasSufficientData,
    },
    upcomingFestival: intelligence.festival.upcomingFestivals[0] ?? null,
    hasSufficientFestivalHistory: intelligence.festival.hasSufficientHistory,
  };

  const completion = await requestCompletion(
    BUSINESS_COACH_SYSTEM_INSTRUCTIONS,
    JSON.stringify(sanitizedMetrics),
  );

  const parsed = parseAiCoachSuggestion(parseJsonContent(completion.content));
  if (!parsed.ok) throw new MenuAiUnavailableError("menu_ai_invalid");

  return parsed.value;
}
