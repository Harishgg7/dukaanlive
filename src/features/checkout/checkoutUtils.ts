import type {
  CartLine,
  OrderLine,
  OrderReceipt,
  OrderRequest,
  PaymentMethod,
  ShopItem,
} from "@/lib/contracts";
import {
  isShopSlug,
  isUuid,
  MAX_BUYER_NAME,
  MAX_FLAT_NUMBER,
  MAX_LINE_QUANTITY,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
  parseOrderRequest,
} from "@/lib/validation";
import { parseOrderStatusPath } from "@/lib/orderStatus";

import type {
  CartDisplayLine,
  CartSummary,
  CheckoutFieldErrors,
  CheckoutSubmissionError,
} from "./checkoutTypes";

/**
 * Generates an RFC 4122 v4 UUID compatible with `isUuid` in `@/lib/validation`.
 */
export function generateIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // Set version 4 and RFC 4122 variant bits.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Builds a deterministic request signature excluding `idempotencyKey` so
 * identical retries reuse the exact same UUID while edited fields get a new UUID.
 */
export function buildOrderSignature(input: {
  shopSlug: string;
  items: CartLine[];
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod | null;
}): string {
  const sortedItems = [...input.items]
    .map((line) => ({ itemId: line.itemId, quantity: line.quantity }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));

  return JSON.stringify({
    shopSlug: input.shopSlug,
    items: sortedItems,
    buyerName: input.buyerName.trim(),
    flatNumber: input.flatNumber.trim(),
    paymentMethod: input.paymentMethod,
  });
}

/**
 * Joins raw cart lines with the shop's menu items and computes an estimated
 * INR subtotal in integer paise.
 */
export function buildCartSummary(
  items: ShopItem[],
  cart: CartLine[],
): CartSummary {
  const itemById = new Map<string, ShopItem>();
  for (const item of items) {
    itemById.set(item.id, item);
  }

  // Merge duplicate item IDs gracefully while preserving cart order.
  const mergedQuantities = new Map<string, number>();
  for (const line of cart) {
    if (!line || typeof line.itemId !== "string") continue;
    const qty = Number.isFinite(line.quantity) ? Math.floor(line.quantity) : 0;
    if (qty <= 0) continue;
    mergedQuantities.set(line.itemId, (mergedQuantities.get(line.itemId) ?? 0) + qty);
  }

  const lines: CartDisplayLine[] = [];
  const normalizedCart: CartLine[] = [];
  let estimatedSubtotalPaise = 0;
  let totalQuantity = 0;
  let hasMissingItems = false;
  let hasUnavailableItems = false;
  let hasQuantityLimitError = false;

  for (const [itemId, quantity] of mergedQuantities.entries()) {
    const menuItem = itemById.get(itemId);
    normalizedCart.push({ itemId, quantity });
    totalQuantity += quantity;

    if (quantity > MAX_LINE_QUANTITY) {
      hasQuantityLimitError = true;
    }

    if (!menuItem) {
      hasMissingItems = true;
      lines.push({
        itemId,
        name: itemId.replace(/-/g, " "),
        description: "This item is no longer on the live menu.",
        quantity,
        unitPricePaise: 0,
        lineTotalPaise: 0,
        stock: 0,
        soldOut: true,
        missingFromMenu: true,
        exceedsStock: true,
      });
      continue;
    }

    const exceedsStock = menuItem.soldOut || menuItem.stock <= 0 || quantity > menuItem.stock;
    if (exceedsStock) {
      hasUnavailableItems = true;
    }

    const unitPricePaise = Number.isFinite(menuItem.pricePaise)
      ? Math.max(0, Math.round(menuItem.pricePaise))
      : 0;
    const lineTotalPaise = unitPricePaise * quantity;
    estimatedSubtotalPaise += lineTotalPaise;

    lines.push({
      itemId: menuItem.id,
      name: menuItem.name,
      description: menuItem.description,
      quantity,
      unitPricePaise,
      lineTotalPaise,
      stock: menuItem.stock,
      soldOut: menuItem.soldOut,
      missingFromMenu: false,
      exceedsStock,
    });
  }

  if (lines.length > MAX_ORDER_LINES || totalQuantity > MAX_ORDER_QUANTITY) {
    hasQuantityLimitError = true;
  }

  let cartBlockingReason: string | null = null;
  if (lines.length === 0) {
    cartBlockingReason = "Your basket is empty. Add items from the menu to continue.";
  } else if (hasMissingItems) {
    cartBlockingReason =
      "One or more items in your basket are no longer on this menu. Return to the menu to update your order.";
  } else if (hasUnavailableItems) {
    cartBlockingReason =
      "Some items in your basket are sold out or exceed current stock. Return to the menu to adjust quantities.";
  } else if (lines.length > MAX_ORDER_LINES) {
    cartBlockingReason = `You can order at most ${MAX_ORDER_LINES} distinct items per order.`;
  } else if (hasQuantityLimitError) {
    cartBlockingReason = `Orders are limited to ${MAX_LINE_QUANTITY} items per product and ${MAX_ORDER_QUANTITY} items total.`;
  }

  return {
    lines,
    normalizedCart,
    estimatedSubtotalPaise,
    totalQuantity,
    hasMissingItems,
    hasUnavailableItems,
    hasQuantityLimitError,
    cartBlockingReason,
  };
}

export function validateCheckoutFields(input: {
  shopSlug: string;
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod | null;
  summary: CartSummary;
}): { valid: boolean; errors: CheckoutFieldErrors } {
  const errors: CheckoutFieldErrors = {};

  if (!isShopSlug(input.shopSlug)) {
    errors.cart = "This shop link looks invalid. Please return to the storefront and try again.";
  } else if (input.summary.cartBlockingReason) {
    errors.cart = input.summary.cartBlockingReason;
  }

  const trimmedName = input.buyerName.trim();
  if (trimmedName.length === 0) {
    errors.buyerName = "Please enter your name so the shop knows who ordered.";
  } else if (trimmedName.length > MAX_BUYER_NAME) {
    errors.buyerName = `Name must be ${MAX_BUYER_NAME} characters or fewer.`;
  }

  const trimmedFlat = input.flatNumber.trim();
  if (trimmedFlat.length === 0) {
    errors.flatNumber = "Please enter your flat or door number for delivery.";
  } else if (trimmedFlat.length > MAX_FLAT_NUMBER) {
    errors.flatNumber = `Flat number must be ${MAX_FLAT_NUMBER} characters or fewer.`;
  }

  if (input.paymentMethod !== "upi" && input.paymentMethod !== "cod") {
    errors.paymentMethod = "Choose GPay / UPI or Cash on Delivery.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validates and builds the exact `OrderRequest` payload expected by
 * `POST /api/shops/[shopSlug]/orders`.
 */
export function buildValidatedOrderRequest(input: {
  idempotencyKey: string;
  items: CartLine[];
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod;
}): { ok: true; value: OrderRequest } | { ok: false; error: string } {
  if (!isUuid(input.idempotencyKey)) {
    return { ok: false, error: "idempotency_key_invalid" };
  }

  return parseOrderRequest({
    idempotencyKey: input.idempotencyKey,
    items: input.items,
    buyerName: input.buyerName,
    flatNumber: input.flatNumber,
    paymentMethod: input.paymentMethod,
  });
}

export function extractApiErrorCode(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof (payload as { error: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }
  return "unknown";
}

export function mapCheckoutApiError(
  status: number,
  code: string,
): CheckoutSubmissionError {
  if (status === 409) {
    if (code === "insufficient_stock") {
      return {
        title: "Stock just ran low",
        message:
          "One or more items no longer have enough stock left for this quantity. Your details are saved—head back to the menu to adjust your basket.",
        status,
        code,
        canRetry: false,
        suggestBackToMenu: true,
        shouldRotateKey: false,
      };
    }
    if (code === "idempotency_conflict") {
      return {
        title: "Order details changed mid-retry",
        message:
          "This confirmation key was previously used for slightly different order details. Tap Try again to submit with a fresh confirmation key.",
        status,
        code,
        canRetry: true,
        suggestBackToMenu: false,
        shouldRotateKey: true,
      };
    }
    return {
      title: "Menu updated while checking out",
      message:
        "The shop refreshed its availability just now. Please review your basket on the menu or try again.",
      status,
      code,
      canRetry: true,
      suggestBackToMenu: true,
      shouldRotateKey: false,
    };
  }

  if (status === 404) {
    return {
      title: "Ordering endpoint unavailable",
      message:
        "We could not reach this shop's live order endpoint right now. Your basket and details are safe—try again in a moment.",
      status,
      code,
      canRetry: true,
      suggestBackToMenu: false,
      shouldRotateKey: false,
    };
  }

  if (status === 503 || code === "supabase_unconfigured" || code === "service_unavailable") {
    return {
      title: "Ordering service temporarily unavailable",
      message:
        "The shop's order service is not configured or is momentarily offline. Your basket and form details are preserved—please retry shortly.",
      status,
      code,
      canRetry: true,
      suggestBackToMenu: false,
      shouldRotateKey: false,
    };
  }

  if (status === 400) {
    const detailMap: Record<string, string> = {
      buyer_name_invalid: "Please check your name (1–60 characters) and try again.",
      flat_number_invalid: "Please check your flat number (1–20 characters) and try again.",
      payment_method_invalid: "Please select GPay / UPI or Cash on Delivery.",
      items_invalid: "Your basket items could not be verified. Return to the menu and try again.",
      quantity_invalid: "Item quantities exceed the per-order limit. Please adjust your basket.",
      unknown_item: "An item in your basket is no longer on the menu. Return to the menu to refresh.",
    };
    return {
      title: "Please review your order details",
      message:
        detailMap[code] ??
        "Some order details could not be validated. Check your name, flat number, and basket items.",
      status,
      code,
      canRetry: true,
      suggestBackToMenu: code === "items_invalid" || code === "unknown_item" || code === "quantity_invalid",
      shouldRotateKey: false,
    };
  }

  return {
    title: "Could not place your order",
    message:
      "Something unexpected happened while saving your order. Your basket and details are preserved—retry safely using the same confirmation key.",
    status,
    code,
    canRetry: true,
    suggestBackToMenu: false,
    shouldRotateKey: false,
  };
}

export function mapNetworkError(): CheckoutSubmissionError {
  return {
    title: "Connection interrupted",
    message:
      "We could not reach the server to save your order. Your basket and details are intact—tap Retry to send the exact same request safely.",
    canRetry: true,
    suggestBackToMenu: false,
    shouldRotateKey: false,
  };
}

/**
 * Validates the private `OrderReceipt` returned by `POST /api/shops/[shopSlug]/orders`.
 */
export function parseOrderReceipt(payload: unknown): OrderReceipt | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return null;
  }

  const record = payload as Record<string, unknown>;
  if (typeof record.orderId !== "string" || record.orderId.trim().length === 0) {
    return null;
  }

  if (
    typeof record.totalPaise !== "number" ||
    !Number.isInteger(record.totalPaise) ||
    record.totalPaise < 0
  ) {
    return null;
  }

  if (!Array.isArray(record.lines) || record.lines.length === 0) {
    return null;
  }

  const lines: OrderLine[] = [];
  for (const rawLine of record.lines) {
    if (typeof rawLine !== "object" || rawLine === null || Array.isArray(rawLine)) {
      return null;
    }
    const line = rawLine as Record<string, unknown>;
    if (
      typeof line.itemId !== "string" ||
      line.itemId.trim().length === 0 ||
      typeof line.name !== "string" ||
      line.name.trim().length === 0 ||
      typeof line.quantity !== "number" ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      typeof line.unitPricePaise !== "number" ||
      !Number.isInteger(line.unitPricePaise) ||
      line.unitPricePaise < 0
    ) {
      return null;
    }
    lines.push({
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
    });
  }

  if (typeof record.whatsappUrl !== "string") {
    return null;
  }
  try {
    const parsedUrl = new URL(record.whatsappUrl);
    if (parsedUrl.protocol !== "https:") return null;
  } catch {
    return null;
  }

  // Optional: receipts written before the private status capability existed
  // still parse, so existing consumers and fixtures keep working.
  let statusUrl: string | undefined;
  if (record.statusUrl !== undefined) {
    const parsedStatusUrl = parseOrderStatusPath(record.statusUrl);
    if (!parsedStatusUrl) return null;
    statusUrl = parsedStatusUrl;
  }

  return {
    orderId: record.orderId,
    totalPaise: record.totalPaise,
    lines,
    whatsappUrl: record.whatsappUrl,
    statusUrl,
  };
}

export function formatShortOrderId(orderId: string): string {
  const clean = orderId.trim();
  if (clean.length <= 8) return clean.toUpperCase();
  return clean.slice(0, 8).toUpperCase();
}

export function formatShopTitle(shopSlug: string): string {
  return shopSlug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
