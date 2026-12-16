import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { addShopItem } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import {
  isShopSlug,
  MAX_CATALOG_REQUEST_BYTES,
  parseNewProductInput,
} from "@/lib/validation";

/**
 * POST /api/seller/[shopSlug]/items (NewProductInput) -> ShopMenu
 *
 * Adds one product to the signed-in seller's own shop. The item id is generated
 * inside the SQL transaction, which takes the same per-shop advisory lock as
 * publish and checkout and bumps the menu revision. Ownership is re-checked
 * there, so an unknown or foreign shop is a 404.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request, MAX_CATALOG_REQUEST_BYTES);
  if (!body.ok) return body.response;

  const parsed = parseNewProductInput(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await addShopItem({
      shopSlug,
      ownerUserId: guard.userId,
      ...parsed.value,
    });

    switch (outcome.status) {
      case "ok":
        return jsonOk(outcome.menu, 201);
      case "not_found":
        return jsonError(404, "not_found");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
