import "server-only";

import { appendFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";

import type { MenuProposal, ShopMenu } from "@/lib/contracts";
import {
  getAdaptionConfig,
  getAdaptionTimeoutMs,
  getEvidenceLogPath,
} from "@/lib/env";
import {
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
 * The model only ever returns a draft patch. Nothing is written to the
 * database here: the seller reviews the proposal and publishes it explicitly.
 * Output is validated strictly (unknown item ids, stale revision, unknown
 * fields and out-of-bounds values are rejected), so a bad completion can never
 * reach the database.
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
Reply with ONLY a JSON object of this exact shape:
{"revision": <integer>, "changes": [{"itemId": <string>, "pricePaise"?: <integer>, "stock"?: <integer>, "soldOut"?: <boolean>}]}
Rules:
- "revision" MUST be exactly the current revision stated below.
- "itemId" MUST be one of the existing item ids below. Never invent or rename items.
- Include only fields the seller actually asks to change. Omit every unchanged field. Never guess.
- pricePaise is an integer in paise (6000 means ₹60.00), between 100 and 1000000.
- stock is an integer between 0 and 10000. soldOut is a boolean.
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

/**
 * The single Adaption transport. Server-only: the key never reaches the
 * browser. Throws MenuAiUnavailableError with a clear code on any failure.
 */
async function requestCompletion(
  system: string,
  userText: string,
): Promise<CompletionOutcome> {
  const config = getAdaptionConfig();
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
          { role: "user", content: userText },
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
