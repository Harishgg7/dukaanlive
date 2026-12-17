import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { createOrUpdateSupplier, recordSupplierPrice } from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  isShopSlug,
  parseSupplierInput,
  parseSupplierPriceInput,
} from "@/lib/validation";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  if (!isRecord(body.value)) {
    return jsonError(400, "body_must_be_object");
  }

  const kind = body.value.kind;
  try {
    if (kind === "supplier") {
      const parsed = parseSupplierInput(body.value);
      if (!parsed.ok) return jsonError(400, parsed.error);
      const outcome = await createOrUpdateSupplier(
        shopSlug,
        guard.userId,
        parsed.value,
      );
      if (!outcome) return jsonError(404, "not_found");
      return jsonOk(
        { supplier: outcome.supplier },
        outcome.created ? 201 : 200,
      );
    }

    if (kind === "price") {
      const parsed = parseSupplierPriceInput(body.value);
      if (!parsed.ok) return jsonError(400, parsed.error);
      const outcome = await recordSupplierPrice(
        shopSlug,
        guard.userId,
        parsed.value,
      );
      if (outcome.status === "not_found") return jsonError(404, "not_found");
      if (outcome.status === "invalid_item") return jsonError(400, "unknown_item");
      return jsonOk({ entry: outcome.entry }, 201);
    }

    return jsonError(400, "supplier_action_invalid");
  } catch (error) {
    return apiErrorResponse(error);
  }
}
