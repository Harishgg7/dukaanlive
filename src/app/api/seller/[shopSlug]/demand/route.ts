import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { updateDemandRequestStatus } from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, parseDemandStatusPatch } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseDemandStatusPatch(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const updatedCount = await updateDemandRequestStatus(
      shopSlug,
      guard.userId,
      parsed.value.normalizedName,
      parsed.value.status,
    );
    if (updatedCount === null) return jsonError(404, "not_found");
    return jsonOk({
      normalizedName: parsed.value.normalizedName,
      status: parsed.value.status,
      updatedCount,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
