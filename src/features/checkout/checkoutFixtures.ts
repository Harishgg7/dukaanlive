/**
 * Fictional checkout fixtures strictly for offline UI previews and unit tests
 * when the backend endpoint `/api/shops/[shopSlug]/orders` is unavailable.
 *
 * IMPORTANT: Never imported by `Checkout.tsx` in production behavior.
 */

import type {
  CartLine,
  OrderReceipt,
  OrderRequest,
  ShopItem,
} from "@/lib/contracts";
import {
  FIXTURE_MENU,
  FIXTURE_ORDER_REQUEST,
  FIXTURE_SHOP_NAME,
  FIXTURE_SHOP_PHONE,
  FIXTURE_SHOP_SLUG,
} from "@/lib/fixtures";
import { formatPaise } from "@/lib/money";
import { buildOrderStatusPath } from "@/lib/orderStatus";

export const CHECKOUT_FIXTURE_SHOP_SLUG = FIXTURE_SHOP_SLUG;
export const CHECKOUT_FIXTURE_SHOP_NAME = FIXTURE_SHOP_NAME;
export const CHECKOUT_FIXTURE_ITEMS: ShopItem[] = FIXTURE_MENU.items;
export const CHECKOUT_FIXTURE_CART: CartLine[] = FIXTURE_ORDER_REQUEST.items;

/** Fictional capability for offline previews; never used for a real order. */
export const CHECKOUT_FIXTURE_STATUS_CAPABILITY =
  "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";

/**
 * Builds a fictional `OrderReceipt` matching the server contract for preview/test
 * scenarios when `/api/shops/[shopSlug]/orders` is unavailable.
 */
export function buildFixtureOrderReceipt(
  request: OrderRequest,
  items: ShopItem[] = CHECKOUT_FIXTURE_ITEMS,
  shopName: string = CHECKOUT_FIXTURE_SHOP_NAME,
): OrderReceipt {
  const byId = new Map(items.map((item) => [item.id, item]));
  const lines = request.items.map((cartLine) => {
    const item = byId.get(cartLine.itemId);
    return {
      itemId: cartLine.itemId,
      name: item?.name ?? cartLine.itemId,
      quantity: cartLine.quantity,
      unitPricePaise: item?.pricePaise ?? 0,
    };
  });

  const totalPaise = lines.reduce(
    (sum, line) => sum + line.unitPricePaise * line.quantity,
    0,
  );
  const orderId = "7f8e9a1b-4c2d-4e5f-9a8b-1234567890ab";
  const phoneDigits = FIXTURE_SHOP_PHONE.replace(/[^0-9]/g, "");
  const paymentLabel = request.paymentMethod === "upi" ? "UPI" : "Cash on delivery";
  const itemLines = lines
    .map(
      (line) =>
        `• ${line.quantity} × ${line.name} — ${formatPaise(line.unitPricePaise * line.quantity)}`,
    )
    .join("\n");

  const message = [
    `Hi ${shopName}, here is my order ${orderId.slice(0, 8)}.`,
    itemLines,
    `Total: ${formatPaise(totalPaise)}`,
    `Name: ${request.buyerName.trim()}`,
    `Flat: ${request.flatNumber.trim()}`,
    `Payment: ${paymentLabel}`,
  ].join("\n");

  return {
    orderId,
    totalPaise,
    lines,
    whatsappUrl: `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`,
    statusUrl: buildOrderStatusPath(CHECKOUT_FIXTURE_STATUS_CAPABILITY),
  };
}
