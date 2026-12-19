import { getVerifiedBuyerPhone } from "@/lib/supabase/server";
import { createHash } from "node:crypto";

import { apiErrorResponse, rateLimitResponse } from "@/lib/api";
import type { OrderReceipt } from "@/lib/contracts";
import { checkoutOrder } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import {
  canonicalOrderRequestJson,
  isShopSlug,
  parseOrderRequest,
} from "@/lib/validation";
import { buildOrderStatusPath } from "@/lib/orderStatus";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

/**
 * POST /api/shops/[shopSlug]/orders -> OrderReceipt
 *
 * Prices and totals come from stored menu rows inside the RPC. The response is
 * private and carries the saved order and its WhatsApp draft.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const limited = rateLimitResponse(
    `orders:${shopSlug}:${getClientIp(request)}`,
    { limit: 20, windowMs: 60_000 },
  );
  if (limited) return limited;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseOrderRequest(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  const requestHash = createHash("sha256")
    .update(canonicalOrderRequestJson(parsed.value))
    .digest("hex");

  try {
    const outcome = await checkoutOrder({
      shopSlug,
      idempotencyKey: parsed.value.idempotencyKey,
      requestHash,
      items: parsed.value.items,
      buyerName: parsed.value.buyerName,
      flatNumber: parsed.value.flatNumber,
      paymentMethod: parsed.value.paymentMethod,
      fulfillmentType: parsed.value.fulfillmentType,
      pickupSlot: parsed.value.pickupSlot,
      buyerNote: parsed.value.buyerNote,
      buyerPhone: parsed.value.buyerPhone,
      loyaltyRewardId: parsed.value.loyaltyRewardId,
      redeemPoints: parsed.value.redeemPoints,
      loyaltyCapability: parsed.value.loyaltyCapability,
      verifiedPhone: await getVerifiedBuyerPhone(),
    });

    switch (outcome.status) {
      case "ok": {
        const fulfillmentType =
          outcome.fulfillmentType ?? parsed.value.fulfillmentType;
        const pickupSlot = outcome.pickupSlot ?? parsed.value.pickupSlot;
        const buyerNote = outcome.buyerNote ?? parsed.value.buyerNote;

        // The capability never goes into the WhatsApp message: only this
        // private response and the buyer's own browser ever see it.
        const receipt: OrderReceipt = {
          statusUrl: buildOrderStatusPath(outcome.statusCapability),
          orderId: outcome.orderId,
          totalPaise: outcome.totalPaise,
          lines: outcome.lines,
          whatsappUrl: buildWhatsAppUrl({
            phone: outcome.shopPhone,
            shopName: outcome.shopName,
            orderId: outcome.orderId,
            buyerName: parsed.value.buyerName,
            flatNumber: parsed.value.flatNumber,
            paymentMethod: parsed.value.paymentMethod,
            lines: outcome.lines,
            totalPaise: outcome.totalPaise,
            fulfillmentType,
            pickupSlot,
            buyerNote,
            buyerPhone: parsed.value.buyerPhone,
          }),
        };

        if (fulfillmentType !== undefined) {
          receipt.fulfillmentType = fulfillmentType;
        }
        if (pickupSlot) {
          receipt.pickupSlot = pickupSlot;
        }
        if (buyerNote) {
          receipt.buyerNote = buyerNote;
        }
        if (outcome.loyaltyPointsRedeemed) {
          receipt.loyaltyPointsRedeemed = outcome.loyaltyPointsRedeemed;
        }
        if (outcome.loyaltyDiscountPaise) {
          receipt.loyaltyDiscountPaise = outcome.loyaltyDiscountPaise;
        }
        return jsonOk(receipt);
      }
      case "not_found":
        return jsonError(404, "not_found");
      case "validation":
        return jsonError(400, "validation");
      case "unknown_item":
        return jsonError(400, "unknown_item");
      case "shop_closed":
        return jsonError(409, "shop_closed");
      case "insufficient_stock":
        return jsonError(409, "insufficient_stock");
      case "idempotency_conflict":
        return jsonError(409, "idempotency_conflict");
      case "loyalty_error":
        return jsonError(409, outcome.code);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
