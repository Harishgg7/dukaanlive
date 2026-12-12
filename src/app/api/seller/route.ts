import { apiErrorResponse, requireSellerSession } from "@/lib/api";
import { getSellerShop } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/http";

export const dynamic = "force-dynamic";

/** GET /api/seller -> SellerShop for the first shop owned by the seller. */
export async function GET() {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  try {
    const shop = await getSellerShop(guard.userId);
    if (!shop) return jsonError(404, "not_found");
    return jsonOk(shop);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
