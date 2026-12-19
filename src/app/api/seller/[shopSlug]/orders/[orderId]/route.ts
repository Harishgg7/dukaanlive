import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import {
  advanceOrderStatus,
  confirmOrder,
  rejectOrder,
  setOrderPaymentStatus,
  type OrderActionOutcome,
} from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, isUuid, parseSellerOrderPatch } from "@/lib/validation";

function orderOutcomeResponse(outcome: OrderActionOutcome): Response {
  switch (outcome.status) {
    case "ok":
      return jsonOk(outcome.order);
    case "not_found":
      return jsonError(404, "not_found");
    case "invalid_state":
      return jsonError(409, "invalid_state");
    case "insufficient_stock":
      return jsonError(409, "insufficient_stock");
  }
}

/**
 * PATCH /api/seller/[shopSlug]/orders/[orderId] -> SellerOrder
 *
 * `{ action: "confirm" | "reject" }` or `{ paymentStatus: "paid" | "unpaid" }`.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ shopSlug: string; orderId: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug, orderId } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");
  if (!isUuid(orderId)) return jsonError(400, "order_id_invalid");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseSellerOrderPatch(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    if ("action" in parsed.value) {
      const outcome =
        parsed.value.action === "confirm"
          ? await confirmOrder(shopSlug, guard.userId, orderId)
          : parsed.value.action === "reject"
            ? await rejectOrder(shopSlug, guard.userId, orderId)
            : await advanceOrderStatus(
                shopSlug,
                guard.userId,
                orderId,
                parsed.value.action === "complete"
                  ? "completed"
                  : "ready_for_pickup",
              );
      return orderOutcomeResponse(outcome);
    }

    const outcome = await setOrderPaymentStatus(
      shopSlug,
      guard.userId,
      orderId,
      parsed.value.paymentStatus,
    );
    return orderOutcomeResponse(outcome);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
