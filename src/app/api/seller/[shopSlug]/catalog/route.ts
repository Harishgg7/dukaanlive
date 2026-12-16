import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { updateShopItemsCatalog } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  isShopSlug,
  MAX_CATALOG_REQUEST_BYTES,
  parseCatalogUpdate,
} from "@/lib/validation";

/**
 * PATCH /api/seller/[shopSlug]/catalog (CatalogUpdateInput) -> ShopMenu
 *
 * Atomically updates item names, descriptions, categories, dietary tags,
 * image URLs, prices, stock, soldOut, archived flags, and/or display order
 * (`reorderIds`) inside a single per-shop locked SQL transaction.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request, MAX_CATALOG_REQUEST_BYTES);
  if (!body.ok) return body.response;

  const parsed = parseCatalogUpdate(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await updateShopItemsCatalog(
      shopSlug,
      guard.userId,
      parsed.value.revision,
      parsed.value.changes,
      parsed.value.reorderIds,
    );

    switch (outcome.status) {
      case "ok":
        return jsonOk(outcome.menu);
      case "not_found":
        return jsonError(404, "not_found");
      case "stale_revision":
        return jsonError(409, "stale_revision");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
