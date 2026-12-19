/**
 * Pure, client-safe validation shared by the API, the AI adapter, the UI and
 * tests. No Node built-ins and no secrets: everything here runs in a browser.
 */

import type {
  AiCoachSuggestion,
  BatchProductDraft,
  BatchProductDraftItem,
  BiSettingsUpdate,
  CartLine,
  CatalogUpdateInput,
  DemandRequestStatus,
  DietaryTag,
  FulfillmentType,
  MenuChange,
  MenuProposal,
  NewProductInput,
  OrderRequest,
  PaymentMethod,
  PaymentStatus,
  ShopExpenseInput,
  ShopMenu,
  ShopSettingsUpdate,
} from "./contracts";

export type { NewProductInput } from "./contracts";

export const MAX_REQUEST_BYTES = 16 * 1024;
export const MAX_CATALOG_REQUEST_BYTES = 512 * 1024;
export const MAX_ORDER_LINES = 10;
export const MAX_LINE_QUANTITY = 10;
export const MAX_ORDER_QUANTITY = 20;
export const MAX_BUYER_NAME = 60;
export const MAX_FLAT_NUMBER = 20;
export const MAX_PROPOSAL_TEXT = 500;
export const MAX_PROPOSAL_CHANGES = 20;
export const MAX_CATALOG_CHANGES = 50;
export const MAX_BATCH_DRAFT_ITEMS = 30;
export const MIN_PRICE_PAISE = 100;
export const MAX_PRICE_PAISE = 1_000_000;
export const MAX_STOCK = 10_000;
export const MAX_SHOP_NAME = 80;
export const MAX_SHOP_SLUG = 40;
export const MAX_ITEM_NAME = 80;
export const MAX_ITEM_DESCRIPTION = 280;
export const MAX_EMAIL = 254;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;
export const MAX_UPI_ID = 321;
export const MAX_PAUSED_REASON = 160;
export const MAX_ORDER_HOURS = 120;
export const MAX_CATEGORY = 40;
export const MAX_IMAGE_URL = 2048;
export const MAX_IMAGE_DATA_URI_BYTES = 250 * 1024;
export const MAX_PICKUP_SLOT = 40;
export const MAX_BUYER_NOTE = 200;
export const MAX_TEMPLATE_NAME = 60;
const MAX_INT32 = 2_147_483_647;

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["upi", "cod"];
export const PAYMENT_STATUSES: readonly PaymentStatus[] = ["unpaid", "paid"];
export const DIETARY_TAGS: readonly DietaryTag[] = ["veg", "egg", "non_veg"];
export const FULFILLMENT_TYPES: readonly FulfillmentType[] = ["delivery", "pickup"];

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const IMAGE_DATA_URI_PATTERN =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

const MENU_CHANGE_KEYS = new Set(["itemId", "pricePaise", "stock", "soldOut"]);
const CATALOG_CHANGE_KEYS = new Set([
  "itemId",
  "pricePaise",
  "costPricePaise",
  "minMarginBps",
  "stock",
  "soldOut",
  "name",
  "description",
  "category",
  "dietary",
  "imageUrl",
  "archived",
  "position",
]);
const SETTINGS_UPDATE_KEYS = new Set([
  "name",
  "phone",
  "upiId",
  "isOpen",
  "pausedReason",
  "orderHours",
]);
const BATCH_DRAFT_ITEM_KEYS = new Set([
  "name",
  "description",
  "pricePaise",
  "stock",
  "category",
  "dietary",
]);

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

/** E.164 phone number, e.g. +919876543210 (the schema stores this shape). */
export function isE164Phone(value: unknown): value is string {
  return typeof value === "string" && /^\+[1-9][0-9]{7,14}$/.test(value);
}

export function isDietaryTag(value: unknown): value is DietaryTag {
  return value === "veg" || value === "egg" || value === "non_veg";
}

export function isFulfillmentType(value: unknown): value is FulfillmentType {
  return value === "delivery" || value === "pickup";
}

/** Validates a UPI VPA like `meena.kitchen@okicici`. */
export function isValidUpiId(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_UPI_ID && UPI_ID_PATTERN.test(value);
}

/**
 * Validates an item image URL: empty string, safe https:// URL (<= 2048 chars),
 * or raster data:image/*;base64 URI under 250KB. Rejects http:, javascript:, svg.
 */
export function isSafeImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value === "") return true;

  if (value.startsWith("data:")) {
    return (
      value.length <= MAX_IMAGE_DATA_URI_BYTES && IMAGE_DATA_URI_PATTERN.test(value)
    );
  }

  if (value.length > MAX_IMAGE_URL || /\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Lower-cases free text into the shop-slug alphabet and caps the length. */
export function normalizeShopSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, MAX_SHOP_SLUG)
    .replace(/-+$/, "");
}

/** A readable starting slug for a business name; the seller can edit it. */
export function suggestShopSlug(name: string): string {
  return normalizeShopSlug(name);
}

/** Strips spaces, dashes, dots and brackets people type into phone fields. */
export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s().-]/g, "");
}

/** A seller's shop details, as typed on /seller/setup. */
export type ShopSetupInput = {
  name: string;
  slug: string;
  phone: string;
};

/** Validates the shop setup form. The owner id never comes from this body. */
export function parseShopSetupInput(value: unknown): ParseResult<ShopSetupInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const name = trimmedString(value.name, 1, MAX_SHOP_NAME);
  if (!name) return { ok: false, error: "name_invalid" };

  const slug = normalizeShopSlug(typeof value.slug === "string" ? value.slug : "");
  if (!isShopSlug(slug)) return { ok: false, error: "slug_invalid" };

  const phone = normalizePhone(typeof value.phone === "string" ? value.phone : "");
  if (!isE164Phone(phone)) return { ok: false, error: "phone_invalid" };

  return { ok: true, value: { name, slug, phone } };
}

/** Validates PATCH /api/seller/[shopSlug]/settings. */
export function parseShopSettingsUpdate(
  value: unknown,
): ParseResult<ShopSettingsUpdate> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  for (const key of Object.keys(value)) {
    if (!SETTINGS_UPDATE_KEYS.has(key)) {
      return { ok: false, error: "settings_unknown_field" };
    }
  }

  const update: ShopSettingsUpdate = {};
  let fields = 0;

  if ("name" in value) {
    const name = trimmedString(value.name, 1, MAX_SHOP_NAME);
    if (!name) return { ok: false, error: "name_invalid" };
    update.name = name;
    fields += 1;
  }

  if ("phone" in value) {
    const phone = normalizePhone(typeof value.phone === "string" ? value.phone : "");
    if (!isE164Phone(phone)) return { ok: false, error: "phone_invalid" };
    update.phone = phone;
    fields += 1;
  }

  if ("upiId" in value) {
    if (value.upiId === null || value.upiId === "") {
      update.upiId = null;
    } else if (typeof value.upiId === "string") {
      const trimmed = value.upiId.trim();
      if (trimmed === "") {
        update.upiId = null;
      } else if (!isValidUpiId(trimmed)) {
        return { ok: false, error: "upi_id_invalid" };
      } else {
        update.upiId = trimmed;
      }
    } else {
      return { ok: false, error: "upi_id_invalid" };
    }
    fields += 1;
  }

  if ("isOpen" in value) {
    if (typeof value.isOpen !== "boolean") {
      return { ok: false, error: "is_open_invalid" };
    }
    update.isOpen = value.isOpen;
    fields += 1;
  }

  if ("pausedReason" in value) {
    if (typeof value.pausedReason !== "string") {
      return { ok: false, error: "paused_reason_invalid" };
    }
    const reason = value.pausedReason.trim();
    if (reason.length > MAX_PAUSED_REASON) {
      return { ok: false, error: "paused_reason_invalid" };
    }
    update.pausedReason = reason;
    fields += 1;
  }

  if ("orderHours" in value) {
    if (typeof value.orderHours !== "string") {
      return { ok: false, error: "order_hours_invalid" };
    }
    const hours = value.orderHours.trim();
    if (hours.length > MAX_ORDER_HOURS) {
      return { ok: false, error: "order_hours_invalid" };
    }
    update.orderHours = hours;
    fields += 1;
  }

  if (fields === 0) return { ok: false, error: "settings_empty" };

  return { ok: true, value: update };
}

/** Validates POST /api/seller/[shopSlug]/items. */
export function parseNewProductInput(value: unknown): ParseResult<NewProductInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const name = trimmedString(value.name, 1, MAX_ITEM_NAME);
  if (!name) return { ok: false, error: "name_invalid" };

  let description = "";
  if (value.description !== undefined && value.description !== null) {
    if (typeof value.description !== "string") {
      return { ok: false, error: "description_invalid" };
    }
    description = value.description.trim();
    if (description.length > MAX_ITEM_DESCRIPTION) {
      return { ok: false, error: "description_invalid" };
    }
  }

  if (!isIntInRange(value.pricePaise, MIN_PRICE_PAISE, MAX_PRICE_PAISE)) {
    return { ok: false, error: "price_invalid" };
  }

  if (!isIntInRange(value.stock, 0, MAX_STOCK)) {
    return { ok: false, error: "stock_invalid" };
  }

  const result: NewProductInput = {
    name,
    description,
    pricePaise: value.pricePaise,
    stock: value.stock,
  };

  if (value.category !== undefined && value.category !== null) {
    if (typeof value.category !== "string") {
      return { ok: false, error: "category_invalid" };
    }
    const category = value.category.trim();
    if (category.length > MAX_CATEGORY) {
      return { ok: false, error: "category_invalid" };
    }
    result.category = category;
  }

  if (value.dietary !== undefined && value.dietary !== null) {
    if (!isDietaryTag(value.dietary)) {
      return { ok: false, error: "dietary_invalid" };
    }
    result.dietary = value.dietary;
  }

  if (value.imageUrl !== undefined && value.imageUrl !== null) {
    if (typeof value.imageUrl !== "string") {
      return { ok: false, error: "image_url_invalid" };
    }
    const imageUrl = value.imageUrl.trim();
    if (!isSafeImageUrl(imageUrl)) {
      return { ok: false, error: "image_url_invalid" };
    }
    result.imageUrl = imageUrl;
  }

  if (value.costPricePaise !== undefined && value.costPricePaise !== null) {
    if (!isIntInRange(value.costPricePaise, 0, MAX_PRICE_PAISE)) {
      return { ok: false, error: "cost_price_invalid" };
    }
    result.costPricePaise = value.costPricePaise;
  }

  return { ok: true, value: result };
}

/** A one-product detail draft. `null` means the note did not say, never a guess. */
export type ProductDraft = {
  name: string | null;
  pricePaise: number | null;
  stock: number | null;
};

const PRODUCT_DRAFT_KEYS = new Set(["name", "pricePaise", "stock"]);

/**
 * Strict shape/bounds check for the product-draft response. Only the three
 * documented keys are allowed; absent or null fields stay null so the form can
 * leave the seller's own value untouched.
 */
export function parseProductDraft(value: unknown): ParseResult<ProductDraft> {
  if (!isRecord(value)) return { ok: false, error: "draft_invalid" };

  for (const key of Object.keys(value)) {
    if (!PRODUCT_DRAFT_KEYS.has(key)) {
      return { ok: false, error: "draft_unknown_field" };
    }
  }

  let name: string | null = null;
  if (value.name !== undefined && value.name !== null) {
    name = trimmedString(value.name, 1, MAX_ITEM_NAME);
    if (!name) return { ok: false, error: "draft_name_invalid" };
  }

  let pricePaise: number | null = null;
  if (value.pricePaise !== undefined && value.pricePaise !== null) {
    if (!isIntInRange(value.pricePaise, MIN_PRICE_PAISE, MAX_PRICE_PAISE)) {
      return { ok: false, error: "draft_price_invalid" };
    }
    pricePaise = value.pricePaise;
  }

  let stock: number | null = null;
  if (value.stock !== undefined && value.stock !== null) {
    if (!isIntInRange(value.stock, 0, MAX_STOCK)) {
      return { ok: false, error: "draft_stock_invalid" };
    }
    stock = value.stock;
  }

  return { ok: true, value: { name, pricePaise, stock } };
}

/**
 * Strict validator for batch AI / menu-photo product extraction.
 * Accepts either a raw array of items or `{ items: [...] }` (from JSON-object
 * LLM responses) and returns a validated `BatchProductDraft` array.
 */
export function parseBatchProductDraft(
  value: unknown,
): ParseResult<BatchProductDraft> {
  let rawList: unknown;
  if (Array.isArray(value)) {
    rawList = value;
  } else if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length !== 1 || !("items" in value) || !Array.isArray(value.items)) {
      return { ok: false, error: "batch_draft_invalid" };
    }
    rawList = value.items;
  } else {
    return { ok: false, error: "batch_draft_invalid" };
  }

  if (
    !Array.isArray(rawList) ||
    rawList.length < 1 ||
    rawList.length > MAX_BATCH_DRAFT_ITEMS
  ) {
    return { ok: false, error: "batch_draft_invalid" };
  }

  const items: BatchProductDraftItem[] = [];
  for (const rawItem of rawList) {
    if (!isRecord(rawItem)) return { ok: false, error: "batch_draft_invalid" };

    for (const key of Object.keys(rawItem)) {
      if (!BATCH_DRAFT_ITEM_KEYS.has(key)) {
        return { ok: false, error: "batch_draft_unknown_field" };
      }
    }

    const name = trimmedString(rawItem.name, 1, MAX_ITEM_NAME);
    if (!name) return { ok: false, error: "batch_draft_name_invalid" };

    if (!isIntInRange(rawItem.pricePaise, MIN_PRICE_PAISE, MAX_PRICE_PAISE)) {
      return { ok: false, error: "batch_draft_price_invalid" };
    }

    if (!isIntInRange(rawItem.stock, 0, MAX_STOCK)) {
      return { ok: false, error: "batch_draft_stock_invalid" };
    }

    const draftItem: BatchProductDraftItem = {
      name,
      pricePaise: rawItem.pricePaise,
      stock: rawItem.stock,
    };

    if (rawItem.description !== undefined && rawItem.description !== null) {
      if (typeof rawItem.description !== "string") {
        return { ok: false, error: "batch_draft_description_invalid" };
      }
      const description = rawItem.description.trim();
      if (description.length > MAX_ITEM_DESCRIPTION) {
        return { ok: false, error: "batch_draft_description_invalid" };
      }
      if (description.length > 0) {
        draftItem.description = description;
      }
    }

    if (rawItem.category !== undefined && rawItem.category !== null) {
      if (typeof rawItem.category !== "string") {
        return { ok: false, error: "batch_draft_category_invalid" };
      }
      const category = rawItem.category.trim();
      if (category.length > MAX_CATEGORY) {
        return { ok: false, error: "batch_draft_category_invalid" };
      }
      if (category.length > 0) {
        draftItem.category = category;
      }
    }

    if (rawItem.dietary !== undefined && rawItem.dietary !== null) {
      if (!isDietaryTag(rawItem.dietary)) {
        return { ok: false, error: "batch_draft_dietary_invalid" };
      }
      draftItem.dietary = rawItem.dietary;
    }

    items.push(draftItem);
  }

  return { ok: true, value: items };
}

/** Email shape check used by the sign-up form. Deliberately simple and local. */
export function isEmailAddress(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_EMAIL) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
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

  let fulfillmentType: FulfillmentType | undefined;
  if (value.fulfillmentType !== undefined && value.fulfillmentType !== null) {
    if (!isFulfillmentType(value.fulfillmentType)) {
      return { ok: false, error: "fulfillment_type_invalid" };
    }
    fulfillmentType = value.fulfillmentType;
  }

  let flatNumber: string | null = null;
  if (
    fulfillmentType === "pickup" &&
    (value.flatNumber === undefined ||
      value.flatNumber === null ||
      (typeof value.flatNumber === "string" && value.flatNumber.trim() === ""))
  ) {
    flatNumber = "Pickup";
  } else {
    flatNumber = trimmedString(value.flatNumber, 1, MAX_FLAT_NUMBER);
  }
  if (!flatNumber) return { ok: false, error: "flat_number_invalid" };

  const paymentMethod = value.paymentMethod;
  if (paymentMethod !== "upi" && paymentMethod !== "cod") {
    return { ok: false, error: "payment_method_invalid" };
  }

  const result: OrderRequest = {
    idempotencyKey,
    items,
    buyerName,
    flatNumber,
    paymentMethod,
  };

  if (fulfillmentType !== undefined) {
    result.fulfillmentType = fulfillmentType;
  }

  if (value.pickupSlot !== undefined && value.pickupSlot !== null) {
    if (typeof value.pickupSlot !== "string") {
      return { ok: false, error: "pickup_slot_invalid" };
    }
    const pickupSlot = value.pickupSlot.trim();
    if (pickupSlot.length > MAX_PICKUP_SLOT) {
      return { ok: false, error: "pickup_slot_invalid" };
    }
    if (pickupSlot.length > 0) {
      result.pickupSlot = pickupSlot;
    }
  }

  if (value.buyerNote !== undefined && value.buyerNote !== null) {
    if (typeof value.buyerNote !== "string") {
      return { ok: false, error: "buyer_note_invalid" };
    }
    const buyerNote = value.buyerNote.trim();
    if (buyerNote.length > MAX_BUYER_NOTE) {
      return { ok: false, error: "buyer_note_invalid" };
    }
    if (buyerNote.length > 0) {
      result.buyerNote = buyerNote;
    }
  }

  if (value.buyerPhone !== undefined && value.buyerPhone !== null) {
    if (typeof value.buyerPhone !== "string") {
      return { ok: false, error: "buyer_phone_invalid" };
    }
    const buyerPhone = normalizePhone(value.buyerPhone);
    if (buyerPhone.length > 0) {
      if (!isE164Phone(buyerPhone)) {
        return { ok: false, error: "buyer_phone_invalid" };
      }
      result.buyerPhone = buyerPhone;
    }
  }

  if (value.loyaltyRewardId !== undefined && value.loyaltyRewardId !== null) {
    if (!isUuid(value.loyaltyRewardId)) {
      return { ok: false, error: "loyalty_reward_invalid" };
    }
    result.loyaltyRewardId = value.loyaltyRewardId;
  }

  if (value.redeemPoints !== undefined && value.redeemPoints !== null) {
    if (!isIntInRange(value.redeemPoints, 0, 100_000)) {
      return { ok: false, error: "loyalty_points_invalid" };
    }
    if (value.redeemPoints > 0) {
      result.redeemPoints = value.redeemPoints;
    }
  }

  if (value.loyaltyCapability !== undefined && value.loyaltyCapability !== null) {
    if (!isUuid(value.loyaltyCapability)) {
      return { ok: false, error: "loyalty_capability_invalid" };
    }
    result.loyaltyCapability = value.loyaltyCapability;
  }

  if (result.loyaltyRewardId && result.redeemPoints && result.redeemPoints > 0) {
    return { ok: false, error: "loyalty_redemption_conflict" };
  }

  // Spending points always needs the receipt capability that proves ownership
  // of the phone. A typed phone number alone is never enough.
  if (
    (result.loyaltyRewardId || (result.redeemPoints ?? 0) > 0) &&
    !result.loyaltyCapability
  ) {
    return { ok: false, error: "loyalty_capability_required" };
  }

  return { ok: true, value: result };
}

/** Validates `{ text: string }` for the proposals endpoint. */
export function parseProposalText(value: unknown): ParseResult<{ text: string }> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const text = trimmedString(value.text, 1, MAX_PROPOSAL_TEXT);
  if (!text) return { ok: false, error: "text_invalid" };
  return { ok: true, value: { text } };
}

/** Validates `{ name: string }` for saving a daily menu template. */
export function parseMenuTemplateInput(value: unknown): ParseResult<{ name: string }> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const name = trimmedString(value.name, 1, MAX_TEMPLATE_NAME);
  if (!name) return { ok: false, error: "template_name_invalid" };
  return { ok: true, value: { name } };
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

function parseReorderIds(value: unknown): ParseResult<string[]> {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_CATALOG_CHANGES) {
    return { ok: false, error: "reorder_ids_invalid" };
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isShopSlug(entry) || seen.has(entry)) {
      return { ok: false, error: "reorder_ids_invalid" };
    }
    seen.add(entry);
    ids.push(entry);
  }
  return { ok: true, value: ids };
}

/** Strict shape/bounds check for a MenuProposal. */
export function parseMenuProposal(value: unknown): ParseResult<MenuProposal> {
  if (!isRecord(value)) return { ok: false, error: "proposal_invalid" };

  const revision = value.revision;
  if (!isIntInRange(revision, 1, MAX_INT32)) {
    return { ok: false, error: "revision_invalid" };
  }

  const hasNewItems = "newItems" in value && value.newItems !== undefined;
  const hasReorderIds = "reorderIds" in value && value.reorderIds !== undefined;

  let newItems: NewProductInput[] | undefined;
  if (hasNewItems) {
    if (
      !Array.isArray(value.newItems) ||
      value.newItems.length > MAX_BATCH_DRAFT_ITEMS
    ) {
      return { ok: false, error: "new_items_invalid" };
    }
    newItems = [];
    for (const rawItem of value.newItems) {
      const parsedItem = parseNewProductInput(rawItem);
      if (!parsedItem.ok) return parsedItem;
      newItems.push(parsedItem.value);
    }
  }

  let reorderIds: string[] | undefined;
  if (hasReorderIds) {
    const parsedReorder = parseReorderIds(value.reorderIds);
    if (!parsedReorder.ok) return parsedReorder;
    reorderIds = parsedReorder.value;
  }

  const rawChanges = value.changes;
  if (!Array.isArray(rawChanges) || rawChanges.length > MAX_PROPOSAL_CHANGES) {
    return { ok: false, error: "changes_invalid" };
  }
  if (
    rawChanges.length === 0 &&
    (!newItems || newItems.length === 0) &&
    (!reorderIds || reorderIds.length === 0)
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

  const proposal: MenuProposal = { revision, changes };
  if (newItems && newItems.length > 0) proposal.newItems = newItems;
  if (reorderIds && reorderIds.length > 0) proposal.reorderIds = reorderIds;

  return { ok: true, value: proposal };
}

function parseCatalogChange(value: unknown): ParseResult<MenuChange> {
  if (!isRecord(value)) return { ok: false, error: "change_invalid" };

  for (const key of Object.keys(value)) {
    if (!CATALOG_CHANGE_KEYS.has(key)) return { ok: false, error: "change_unknown_field" };
  }

  const itemId = value.itemId;
  if (!isShopSlug(itemId)) return { ok: false, error: "change_item_invalid" };

  const change: MenuChange = { itemId };
  let fields = 0;

  if ("name" in value) {
    const name = trimmedString(value.name, 1, MAX_ITEM_NAME);
    if (!name) return { ok: false, error: "name_invalid" };
    change.name = name;
    fields += 1;
  }
  if ("description" in value) {
    if (typeof value.description !== "string") {
      return { ok: false, error: "description_invalid" };
    }
    const description = value.description.trim();
    if (description.length > MAX_ITEM_DESCRIPTION) {
      return { ok: false, error: "description_invalid" };
    }
    change.description = description;
    fields += 1;
  }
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
  if ("category" in value) {
    if (typeof value.category !== "string") {
      return { ok: false, error: "category_invalid" };
    }
    const category = value.category.trim();
    if (category.length > MAX_CATEGORY) {
      return { ok: false, error: "category_invalid" };
    }
    change.category = category;
    fields += 1;
  }
  if ("dietary" in value) {
    if (!isDietaryTag(value.dietary)) {
      return { ok: false, error: "dietary_invalid" };
    }
    change.dietary = value.dietary;
    fields += 1;
  }
  if ("imageUrl" in value) {
    if (typeof value.imageUrl !== "string") {
      return { ok: false, error: "image_url_invalid" };
    }
    const imageUrl = value.imageUrl.trim();
    if (!isSafeImageUrl(imageUrl)) {
      return { ok: false, error: "image_url_invalid" };
    }
    change.imageUrl = imageUrl;
    fields += 1;
  }
  if ("archived" in value) {
    if (typeof value.archived !== "boolean") {
      return { ok: false, error: "archived_invalid" };
    }
    change.archived = value.archived;
    fields += 1;
  }
  if ("position" in value) {
    if (!isIntInRange(value.position, 0, MAX_STOCK)) {
      return { ok: false, error: "position_invalid" };
    }
    change.position = value.position;
    fields += 1;
  }

  if (fields === 0) return { ok: false, error: "change_empty" };
  return { ok: true, value: change };
}

/** Validates full catalog edits (rename, description, category, dietary, image, reorder, archive). */
export function parseCatalogUpdate(value: unknown): ParseResult<CatalogUpdateInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const revision = value.revision;
  if (!isIntInRange(revision, 1, MAX_INT32)) {
    return { ok: false, error: "revision_invalid" };
  }

  const rawChanges = value.changes ?? [];
  if (!Array.isArray(rawChanges) || rawChanges.length > MAX_CATALOG_CHANGES) {
    return { ok: false, error: "changes_invalid" };
  }

  let reorderIds: string[] | undefined;
  if (value.reorderIds !== undefined && value.reorderIds !== null) {
    const parsedReorder = parseReorderIds(value.reorderIds);
    if (!parsedReorder.ok) return parsedReorder;
    reorderIds = parsedReorder.value;
  }

  if (rawChanges.length === 0 && (!reorderIds || reorderIds.length === 0)) {
    return { ok: false, error: "changes_invalid" };
  }

  const changes: MenuChange[] = [];
  const seen = new Set<string>();
  for (const rawChange of rawChanges) {
    const parsed = parseCatalogChange(rawChange);
    if (!parsed.ok) return parsed;
    if (seen.has(parsed.value.itemId)) return { ok: false, error: "change_duplicate_item" };
    seen.add(parsed.value.itemId);
    changes.push(parsed.value);
  }

  return {
    ok: true,
    value: reorderIds ? { revision, changes, reorderIds } : { revision, changes },
  };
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
  if (proposal.reorderIds) {
    for (const id of proposal.reorderIds) {
      if (!knownIds.has(id)) return { ok: false, error: "unknown_item" };
    }
  }
  return { ok: true, value: proposal };
}

export type SellerOrderPatch =
  | { action: "confirm" | "reject" | "ready_for_pickup" | "complete" }
  | { paymentStatus: PaymentStatus };

/** Validates the PATCH body: exactly one action or one payment status. */
export function parseSellerOrderPatch(value: unknown): ParseResult<SellerOrderPatch> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const hasAction = "action" in value;
  const hasPaymentStatus = "paymentStatus" in value;
  if (hasAction === hasPaymentStatus) return { ok: false, error: "patch_invalid" };

  if (hasAction) {
    if (
      value.action !== "confirm" &&
      value.action !== "reject" &&
      value.action !== "ready_for_pickup" &&
      value.action !== "complete"
    ) {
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
  const payload: Record<string, unknown> = {
    idempotencyKey: request.idempotencyKey,
    items: [...request.items].sort((a, b) => a.itemId.localeCompare(b.itemId)),
    buyerName: request.buyerName,
    flatNumber: request.flatNumber,
    paymentMethod: request.paymentMethod,
  };
  if (request.fulfillmentType !== undefined) {
    payload.fulfillmentType = request.fulfillmentType;
  }
  if (request.pickupSlot !== undefined) {
    payload.pickupSlot = request.pickupSlot;
  }
  if (request.buyerNote !== undefined) {
    payload.buyerNote = request.buyerNote;
  }
  if (request.buyerPhone !== undefined) {
    payload.buyerPhone = request.buyerPhone;
  }
  if (request.loyaltyRewardId !== undefined) {
    payload.loyaltyRewardId = request.loyaltyRewardId;
  }
  if (request.redeemPoints !== undefined) {
    payload.redeemPoints = request.redeemPoints;
  }
  if (request.loyaltyCapability !== undefined) {
    payload.loyaltyCapability = request.loyaltyCapability;
  }
  return JSON.stringify(payload);
}


// ---------------------------------------------------------------------------
// Business Intelligence & Loyalty validators
// ---------------------------------------------------------------------------

export const MAX_EXPENSE_AMOUNT_PAISE = 10_000_000;
export const MAX_SUPPLIER_PRICE_PAISE = 10_000_000;

export function normalizeLookupKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

const BI_SETTINGS_KEYS = new Set([
  "minProfitMarginBps",
  "retentionInactiveDays",
  "loyaltyEnabled",
  "loyaltyPointsPer100Inr",
  "loyaltyPointValuePaise",
]);

export function parseBiSettingsUpdate(value: unknown): ParseResult<BiSettingsUpdate> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  for (const key of Object.keys(value)) {
    if (!BI_SETTINGS_KEYS.has(key)) {
      return { ok: false, error: "settings_unknown_field" };
    }
  }

  const update: BiSettingsUpdate = {};
  let fields = 0;

  if ("minProfitMarginBps" in value) {
    if (!isIntInRange(value.minProfitMarginBps, 0, 9000)) {
      return { ok: false, error: "margin_invalid" };
    }
    update.minProfitMarginBps = value.minProfitMarginBps;
    fields += 1;
  }

  if ("retentionInactiveDays" in value) {
    if (!isIntInRange(value.retentionInactiveDays, 1, 365)) {
      return { ok: false, error: "inactive_days_invalid" };
    }
    update.retentionInactiveDays = value.retentionInactiveDays;
    fields += 1;
  }

  if ("loyaltyEnabled" in value) {
    if (typeof value.loyaltyEnabled !== "boolean") {
      return { ok: false, error: "loyalty_enabled_invalid" };
    }
    update.loyaltyEnabled = value.loyaltyEnabled;
    fields += 1;
  }

  if ("loyaltyPointsPer100Inr" in value) {
    if (!isIntInRange(value.loyaltyPointsPer100Inr, 0, 100)) {
      return { ok: false, error: "loyalty_rate_invalid" };
    }
    update.loyaltyPointsPer100Inr = value.loyaltyPointsPer100Inr;
    fields += 1;
  }

  if ("loyaltyPointValuePaise" in value) {
    if (!isIntInRange(value.loyaltyPointValuePaise, 10, 10_000)) {
      return { ok: false, error: "loyalty_value_invalid" };
    }
    update.loyaltyPointValuePaise = value.loyaltyPointValuePaise;
    fields += 1;
  }

  if (fields === 0) return { ok: false, error: "settings_empty" };
  return { ok: true, value: update };
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  );
}

export function parseExpenseInput(value: unknown): ParseResult<ShopExpenseInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const title = trimmedString(value.title, 1, 80);
  if (!title) return { ok: false, error: "expense_title_invalid" };

  let category = "General";
  if (value.category !== undefined && value.category !== null) {
    const parsedCat = trimmedString(value.category, 1, 40);
    if (!parsedCat) return { ok: false, error: "expense_category_invalid" };
    category = parsedCat;
  }

  if (!isIntInRange(value.amountPaise, 1, MAX_EXPENSE_AMOUNT_PAISE)) {
    return { ok: false, error: "expense_amount_invalid" };
  }

  let incurredOn = new Date().toISOString().slice(0, 10);
  if (value.incurredOn !== undefined && value.incurredOn !== null) {
    if (typeof value.incurredOn !== "string") {
      return { ok: false, error: "expense_date_invalid" };
    }
    const trimmedDate = value.incurredOn.trim();
    if (!isValidIsoDate(trimmedDate)) {
      return { ok: false, error: "expense_date_invalid" };
    }
    incurredOn = trimmedDate;
  }

  let notes = "";
  if (value.notes !== undefined && value.notes !== null) {
    if (typeof value.notes !== "string" || value.notes.trim().length > 240) {
      return { ok: false, error: "expense_notes_invalid" };
    }
    notes = value.notes.trim();
  }

  return {
    ok: true,
    value: {
      title,
      category,
      amountPaise: value.amountPaise,
      incurredOn,
      notes,
    },
  };
}

export type DemandRequestInput = {
  itemName: string;
  buyerNote: string;
  buyerPhone: string;
};

export function parseDemandRequestInput(value: unknown): ParseResult<DemandRequestInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };

  const itemName = trimmedString(value.itemName, 1, 80);
  if (!itemName) return { ok: false, error: "item_name_invalid" };

  let buyerNote = "";
  if (value.buyerNote !== undefined && value.buyerNote !== null) {
    if (typeof value.buyerNote !== "string" || value.buyerNote.trim().length > 200) {
      return { ok: false, error: "buyer_note_invalid" };
    }
    buyerNote = value.buyerNote.trim();
  }

  let buyerPhone = "";
  if (value.buyerPhone !== undefined && value.buyerPhone !== null) {
    if (typeof value.buyerPhone !== "string") {
      return { ok: false, error: "buyer_phone_invalid" };
    }
    const normalized = normalizePhone(value.buyerPhone);
    if (normalized.length > 0) {
      if (!isE164Phone(normalized)) {
        return { ok: false, error: "buyer_phone_invalid" };
      }
      buyerPhone = normalized;
    }
  }

  return { ok: true, value: { itemName, buyerNote, buyerPhone } };
}

export function parseDemandStatusPatch(
  value: unknown,
): ParseResult<{ normalizedName: string; status: DemandRequestStatus }> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const normalizedName = trimmedString(value.normalizedName, 1, 80);
  if (!normalizedName) return { ok: false, error: "item_name_invalid" };
  if (
    value.status !== "open" &&
    value.status !== "stocked" &&
    value.status !== "dismissed"
  ) {
    return { ok: false, error: "demand_status_invalid" };
  }
  return {
    ok: true,
    value: { normalizedName: normalizeLookupKey(normalizedName), status: value.status },
  };
}

export type SupplierInput = {
  name: string;
  phone: string;
  notes: string;
};

export function parseSupplierInput(value: unknown): ParseResult<SupplierInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const name = trimmedString(value.name, 1, 80);
  if (!name) return { ok: false, error: "supplier_name_invalid" };

  let phone = "";
  if (value.phone !== undefined && value.phone !== null) {
    if (typeof value.phone !== "string") {
      return { ok: false, error: "phone_invalid" };
    }
    const normalized = normalizePhone(value.phone);
    if (normalized.length > 0) {
      if (!isE164Phone(normalized)) {
        return { ok: false, error: "phone_invalid" };
      }
      phone = normalized;
    }
  }

  let notes = "";
  if (value.notes !== undefined && value.notes !== null) {
    if (typeof value.notes !== "string" || value.notes.trim().length > 200) {
      return { ok: false, error: "supplier_notes_invalid" };
    }
    notes = value.notes.trim();
  }

  return { ok: true, value: { name, phone, notes } };
}

export type SupplierPriceInput = {
  supplierId: string;
  itemId: string | null;
  productName: string;
  unitPricePaise: number;
  unitLabel: string;
  notes: string;
};

export function parseSupplierPriceInput(
  value: unknown,
): ParseResult<SupplierPriceInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  if (!isUuid(value.supplierId)) {
    return { ok: false, error: "supplier_id_invalid" };
  }

  let itemId: string | null = null;
  if (value.itemId !== undefined && value.itemId !== null && value.itemId !== "") {
    if (!isShopSlug(value.itemId)) {
      return { ok: false, error: "item_id_invalid" };
    }
    itemId = value.itemId;
  }

  const productName = trimmedString(value.productName, 1, 80);
  if (!productName) return { ok: false, error: "product_name_invalid" };

  if (!isIntInRange(value.unitPricePaise, 1, MAX_SUPPLIER_PRICE_PAISE)) {
    return { ok: false, error: "supplier_price_invalid" };
  }

  let unitLabel = "unit";
  if (value.unitLabel !== undefined && value.unitLabel !== null) {
    const parsedLabel = trimmedString(value.unitLabel, 1, 24);
    if (!parsedLabel) return { ok: false, error: "unit_label_invalid" };
    unitLabel = parsedLabel;
  }

  let notes = "";
  if (value.notes !== undefined && value.notes !== null) {
    if (typeof value.notes !== "string" || value.notes.trim().length > 160) {
      return { ok: false, error: "supplier_notes_invalid" };
    }
    notes = value.notes.trim();
  }

  return {
    ok: true,
    value: {
      supplierId: value.supplierId,
      itemId,
      productName,
      unitPricePaise: value.unitPricePaise,
      unitLabel,
      notes,
    },
  };
}

export type LoyaltyRewardInput = {
  title: string;
  description: string;
  pointsCost: number;
  discountPaise: number;
  minOrderPaise: number;
};

export function parseLoyaltyRewardInput(
  value: unknown,
): ParseResult<LoyaltyRewardInput> {
  if (!isRecord(value)) return { ok: false, error: "body_must_be_object" };
  const title = trimmedString(value.title, 1, 80);
  if (!title) return { ok: false, error: "reward_title_invalid" };

  let description = "";
  if (value.description !== undefined && value.description !== null) {
    if (typeof value.description !== "string" || value.description.trim().length > 200) {
      return { ok: false, error: "reward_description_invalid" };
    }
    description = value.description.trim();
  }

  if (!isIntInRange(value.pointsCost, 1, 100_000)) {
    return { ok: false, error: "reward_points_invalid" };
  }
  if (!isIntInRange(value.discountPaise, 100, 100_000)) {
    return { ok: false, error: "reward_discount_invalid" };
  }

  let minOrderPaise = 0;
  if (value.minOrderPaise !== undefined && value.minOrderPaise !== null) {
    if (!isIntInRange(value.minOrderPaise, 0, MAX_PRICE_PAISE)) {
      return { ok: false, error: "reward_min_order_invalid" };
    }
    minOrderPaise = value.minOrderPaise;
  }

  return {
    ok: true,
    value: {
      title,
      description,
      pointsCost: value.pointsCost,
      discountPaise: value.discountPaise,
      minOrderPaise,
    },
  };
}

export function parseAiCoachSuggestion(
  value: unknown,
): ParseResult<AiCoachSuggestion> {
  if (!isRecord(value)) return { ok: false, error: "coach_invalid" };

  const headline = trimmedString(value.headline, 1, 140);
  const dailySummary = trimmedString(value.dailySummary, 1, 500);
  if (!headline || !dailySummary) return { ok: false, error: "coach_invalid" };

  const parseList = (raw: unknown, maxLen: number): string[] | null => {
    if (!Array.isArray(raw) || raw.length > maxLen) return null;
    const items: string[] = [];
    for (const entry of raw) {
      const s = trimmedString(entry, 1, 200);
      if (!s) return null;
      items.push(s);
    }
    return items;
  };

  const itemsToPromote = parseList(value.itemsToPromote, 5);
  const underperformingItems = parseList(value.underperformingItems, 5);
  const operationalActions = parseList(value.operationalActions, 6);

  if (!itemsToPromote || !underperformingItems || !operationalActions) {
    return { ok: false, error: "coach_invalid" };
  }

  return {
    ok: true,
    value: {
      headline,
      dailySummary,
      itemsToPromote,
      underperformingItems,
      operationalActions,
    },
  };
}
