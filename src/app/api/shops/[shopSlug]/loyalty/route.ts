import { getVerifiedBuyerPhone } from "@/lib/supabase/server";
import { apiErrorResponse, rateLimitResponse } from "@/lib/api";
import { getPublicLoyaltyStatus } from "@/lib/biDb";
import { jsonError, jsonFresh } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import { isShopSlug, isUuid } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** Public rewards; balances additionally require an Auth-verified phone matching the receipt. */
export async function GET(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const limited = rateLimitResponse(
    `loyalty-lookup:${shopSlug}:${getClientIp(request)}`,
    { limit: 30, windowMs: 60_000 },
  );
  if (limited) return limited;

  const url = new URL(request.url);
  const rawCapability = url.searchParams.get("capability");
  let capability: string | null = null;
  if (rawCapability && rawCapability.trim().length > 0) {
    if (!isUuid(rawCapability.trim())) {
      return jsonError(400, "loyalty_capability_invalid");
    }
    capability = rawCapability.trim();
  }

  try {
    const status = await getPublicLoyaltyStatus(shopSlug, capability, await getVerifiedBuyerPhone());
    if (!status) return jsonError(404, "not_found");
    return jsonFresh(status);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
