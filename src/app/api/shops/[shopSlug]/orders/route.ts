import { createHash } from "node:crypto";

import { apiErrorResponse } from "@/lib/api";
import type { OrderReceipt } from "@/lib/contracts";
import { checkoutOrder } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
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
 * private and carries the only WhatsApp link in the system.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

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
    });

    switch (outcome.status) {
      case "ok": {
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
          }),
        };
        return jsonOk(receipt);
      }
      case "not_found":
        return jsonError(404, "not_found");
      case "validation":
        return jsonError(400, "validation");
      case "unknown_item":
        return jsonError(400, "unknown_item");
      case "insufficient_stock":
        return jsonError(409, "insufficient_stock");
      case "idempotency_conflict":
        return jsonError(409, "idempotency_conflict");
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
