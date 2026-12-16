import { apiErrorResponse, requireSellerSession } from "@/lib/api";
import { getSellerOrders } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/seller/orders -> { orders: SellerOrder[] }
 *
 * Orders-only read used by the Orders tab refresh and polling. It returns no
 * menu, so a background refresh can never overwrite the seller's unsaved menu
 * drafts. Authentication is the same verified Supabase session as /api/seller.
 */
export async function GET() {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  try {
    const orders = await getSellerOrders(guard.userId);
    if (!orders) return jsonError(404, "no_shop");
    return jsonOk({ orders });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
