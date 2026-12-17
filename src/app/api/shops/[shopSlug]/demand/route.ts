import { apiErrorResponse, rateLimitResponse } from "@/lib/api";
import { submitPublicDemandRequest } from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import { isShopSlug, parseDemandRequestInput } from "@/lib/validation";

/** POST /api/shops/[shopSlug]/demand -> logs an unavailable item request. */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const limited = rateLimitResponse(
    `demand:${shopSlug}:${getClientIp(request)}`,
    { limit: 15, windowMs: 60_000 },
  );
  if (limited) return limited;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseDemandRequestInput(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const record = await submitPublicDemandRequest(shopSlug, parsed.value);
    if (!record) return jsonError(404, "not_found");
    return jsonOk({ request: record }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
