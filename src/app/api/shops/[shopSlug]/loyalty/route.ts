import { apiErrorResponse, rateLimitResponse } from "@/lib/api";
import { getPublicLoyaltyStatus } from "@/lib/biDb";
import { jsonError, jsonFresh } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import { isE164Phone, isShopSlug, normalizePhone } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * GET /api/shops/[shopSlug]/loyalty?phone=... -> PublicLoyaltyStatus
 *
 * Returns active rewards and (only when a valid E.164 phone is supplied)
 * that specific phone's points balance in this shop.
 */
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
  const rawPhone = url.searchParams.get("phone");
  let phone: string | null = null;
  if (rawPhone && rawPhone.trim().length > 0) {
    const normalized = normalizePhone(rawPhone);
    if (!isE164Phone(normalized)) {
      return jsonError(400, "buyer_phone_invalid");
    }
    phone = normalized;
  }

  try {
    const status = await getPublicLoyaltyStatus(shopSlug, phone);
    if (!status) return jsonError(404, "not_found");
    return jsonFresh(status);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
