/**
 * Pure, client-safe validation shared by the API, the AI adapter, the UI and
 * tests. No Node built-ins and no secrets: everything here runs in a browser.
 */

import type {
  CartLine,
  MenuChange,
  MenuProposal,
  OrderRequest,
  PaymentMethod,
  PaymentStatus,
  ShopMenu,
} from "./contracts";

export const MAX_REQUEST_BYTES = 16 * 1024;
export const MAX_ORDER_LINES = 10;
export const MAX_LINE_QUANTITY = 10;
export const MAX_ORDER_QUANTITY = 20;
export const MAX_BUYER_NAME = 60;
export const MAX_FLAT_NUMBER = 20;
export const MAX_PROPOSAL_TEXT = 500;
export const MAX_PROPOSAL_CHANGES = 20;
export const MIN_PRICE_PAISE = 100;
export const MAX_PRICE_PAISE = 1_000_000;
export const MAX_STOCK = 10_000;

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["upi", "cod"];
export const PAYMENT_STATUSES: readonly PaymentStatus[] = ["unpaid", "paid"];

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const MENU_CHANGE_KEYS = new Set(["itemId", "pricePaise", "stock", "soldOut"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function trimmedString(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return null;
  return trimmed;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isShopSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_PATTERN.test(value);
}

/** Validates a full checkout body. Unknown extra keys are ignored. */
export function parseOrderRequest(value: unknown): ParseResult<OrderRequest> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const idempotencyKey = value.idempotencyKey;
  if (!isUuid(idempotencyKey)) return { ok: false, error: "idempotency_key_invalid" };

  const rawItems = value.items;
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > MAX_ORDER_LINES) {
    return { ok: false, error: "items_invalid" };
  }

  const items: CartLine[] = [];
  const seen = new Set<string>();
  let totalQuantity = 0;

  for (const rawItem of rawItems) {
    if (!isRecord(rawItem)) return { ok: false, error: "items_invalid" };
    const itemId = rawItem.itemId;
    const quantity = rawItem.quantity;
    if (!isShopSlug(itemId) || seen.has(itemId)) {
      return { ok: false, error: "items_invalid" };
    }
    if (!isIntInRange(quantity, 1, MAX_LINE_QUANTITY)) {
      return { ok: false, error: "quantity_invalid" };
    }
    seen.add(itemId);
    totalQuantity += quantity;
    items.push({ itemId, quantity });
  }

  if (totalQuantity > MAX_ORDER_QUANTITY) return { ok: false, error: "quantity_invalid" };

  const buyerName = trimmedString(value.buyerName, 1, MAX_BUYER_NAME);
  if (!buyerName) return { ok: false, error: "buyer_name_invalid" };

  const flatNumber = trimmedString(value.flatNumber, 1, MAX_FLAT_NUMBER);
  if (!flatNumber) return { ok: false, error: "flat_number_invalid" };

  const paymentMethod = value.paymentMethod;
  if (paymentMethod !== "upi" && paymentMethod !== "cod") {
    return { ok: false, error: "payment_method_invalid" };
  }

  return {
    ok: true,
    value: { idempotencyKey, items, buyerName, flatNumber, paymentMethod },
  };
}

/** Validates `{ text: string }` for the proposals endpoint. */
export function parseProposalText(value: unknown): ParseResult<{ text: string }> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const text = trimmedString(value.text, 1, MAX_PROPOSAL_TEXT);
  if (!text) return { ok: false, error: "text_invalid" };
  return { ok: true, value: { text } };
}

function parseMenuChange(value: unknown): ParseResult<MenuChange> {
  if (!isRecord(value)) return { ok: false, error: "change_invalid" };

  for (const key of Object.keys(value)) {
    if (!MENU_CHANGE_KEYS.has(key)) return { ok: false, error: "change_unknown_field" };
  }

  const itemId = value.itemId;
  if (!isShopSlug(itemId)) return { ok: false, error: "change_item_invalid" };

  const change: MenuChange = { itemId };
  let fields = 0;

  if ("pricePaise" in value) {
    if (!isIntInRange(value.pricePaise, MIN_PRICE_PAISE, MAX_PRICE_PAISE)) {
      return { ok: false, error: "change_price_invalid" };
    }
    change.pricePaise = value.pricePaise;
    fields += 1;
  }
  if ("stock" in value) {
    if (!isIntInRange(value.stock, 0, MAX_STOCK)) {
      return { ok: false, error: "change_stock_invalid" };
    }
    change.stock = value.stock;
    fields += 1;
  }
  if ("soldOut" in value) {
    if (typeof value.soldOut !== "boolean") {
      return { ok: false, error: "change_sold_out_invalid" };
    }
    change.soldOut = value.soldOut;
    fields += 1;
  }

  // A patch must say what changes: no guessing at unchanged fields.
  if (fields === 0) return { ok: false, error: "change_empty" };

  return { ok: true, value: change };
}

/** Strict shape/bounds check for a MenuProposal. */
export function parseMenuProposal(value: unknown): ParseResult<MenuProposal> {
  if (!isRecord(value)) return { ok: false, error: "proposal_invalid" };

  const revision = value.revision;
  if (!isIntInRange(revision, 1, Number.MAX_SAFE_INTEGER)) {
    return { ok: false, error: "revision_invalid" };
  }

  const rawChanges = value.changes;
  if (
    !Array.isArray(rawChanges) ||
    rawChanges.length < 1 ||
    rawChanges.length > MAX_PROPOSAL_CHANGES
  ) {
    return { ok: false, error: "changes_invalid" };
  }

  const changes: MenuChange[] = [];
  const seen = new Set<string>();

  for (const rawChange of rawChanges) {
    const parsed = parseMenuChange(rawChange);
    if (!parsed.ok) return parsed;
    if (seen.has(parsed.value.itemId)) return { ok: false, error: "change_duplicate_item" };
    seen.add(parsed.value.itemId);
    changes.push(parsed.value);
  }

  return { ok: true, value: { revision, changes } };
}

/**
 * Checks a proposal against the menu it was generated from.
 * Unknown item IDs and a stale revision are rejected; nothing is written here.
 */
export function validateProposalAgainstMenu(
  proposal: MenuProposal,
  menu: ShopMenu,
): ParseResult<MenuProposal> {
  if (proposal.revision !== menu.revision) {
    return { ok: false, error: "stale_revision" };
  }
  const knownIds = new Set(menu.items.map((item) => item.id));
  for (const change of proposal.changes) {
    if (!knownIds.has(change.itemId)) return { ok: false, error: "unknown_item" };
  }
  return { ok: true, value: proposal };
}

export type SellerOrderPatch =
  | { action: "confirm" | "reject" }
  | { paymentStatus: PaymentStatus };

/** Validates the PATCH body: exactly one action or one payment status. */
export function parseSellerOrderPatch(value: unknown): ParseResult<SellerOrderPatch> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const hasAction = "action" in value;
  const hasPaymentStatus = "paymentStatus" in value;
  if (hasAction === hasPaymentStatus) return { ok: false, error: "patch_invalid" };

  if (hasAction) {
    if (value.action !== "confirm" && value.action !== "reject") {
      return { ok: false, error: "action_invalid" };
    }
    return { ok: true, value: { action: value.action } };
  }

  if (value.paymentStatus !== "paid" && value.paymentStatus !== "unpaid") {
    return { ok: false, error: "payment_status_invalid" };
  }
  return { ok: true, value: { paymentStatus: value.paymentStatus } };
}

/**
 * Stable JSON used to hash a checkout request for idempotency. Items are
 * sorted so a different line order is still the same request.
 */
export function canonicalOrderRequestJson(request: OrderRequest): string {
  return JSON.stringify({
    idempotencyKey: request.idempotencyKey,
    items: [...request.items].sort((a, b) => a.itemId.localeCompare(b.itemId)),
    buyerName: request.buyerName,
    flatNumber: request.flatNumber,
    paymentMethod: request.paymentMethod,
  });
}
