import { apiErrorResponse, requireSellerSession, requireSellerWrite } from "@/lib/api";
import { getOwnedShopSettings, updateShopSettings } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, parseShopSettingsUpdate } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** GET /api/seller/[shopSlug]/settings -> ShopSettings */
export async function GET(
  _request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  try {
    const settings = await getOwnedShopSettings(shopSlug, guard.userId);
    if (!settings) return jsonError(404, "not_found");
    return jsonOk(settings);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** PATCH /api/seller/[shopSlug]/settings (ShopSettingsUpdate) -> ShopSettings */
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

  const parsed = parseShopSettingsUpdate(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await updateShopSettings(
      shopSlug,
      guard.userId,
      parsed.value,
    );

    switch (outcome.status) {
      case "ok":
        return jsonOk(outcome.settings);
      case "not_found":
        return jsonError(404, "not_found");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
