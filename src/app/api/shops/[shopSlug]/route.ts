import { apiErrorResponse } from "@/lib/api";
import { getPublicMenu } from "@/lib/db";
import { jsonError, jsonFresh } from "@/lib/http";
import { isShopSlug } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** GET /api/shops/[shopSlug] -> ShopMenu (always fresh). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  try {
    const menu = await getPublicMenu(shopSlug);
    if (!menu) return jsonError(404, "not_found");
    return jsonFresh(menu);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
