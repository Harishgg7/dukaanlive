import {
  apiErrorResponse,
  requireSellerSession,
  requireSellerWrite,
} from "@/lib/api";
import { getSellerIntelligence, updateShopBiSettings } from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, parseBiSettingsUpdate } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** GET /api/seller/[shopSlug]/intelligence -> SellerIntelligencePayload */
export async function GET(
  _request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  try {
    const result = await getSellerIntelligence(shopSlug, guard.userId);
    if (!result) return jsonError(404, "not_found");
    return jsonOk(result.intelligence);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** PATCH /api/seller/[shopSlug]/intelligence -> { biSettings: BiSettings } */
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

  const parsed = parseBiSettingsUpdate(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await updateShopBiSettings(
      shopSlug,
      guard.userId,
      parsed.value,
    );
    switch (outcome.status) {
      case "ok":
        return jsonOk({ biSettings: outcome.biSettings });
      case "not_found":
        return jsonError(404, "not_found");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
