import { proposeMenu } from "@/lib/adaption";
import { apiErrorResponse, rateLimitResponse, requireSellerWrite } from "@/lib/api";
import { getOwnedMenu } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import { isShopSlug, parseProposalText } from "@/lib/validation";

/**
 * POST /api/seller/[shopSlug]/proposals { text } -> MenuProposal
 *
 * Returns a draft only. The seller reviews it and publishes explicitly through
 * /publish; this route never writes menu data.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const limited = rateLimitResponse(
    `ai:proposals:${guard.userId}:${getClientIp(request)}`,
    { limit: 20, windowMs: 60_000 },
  );
  if (limited) return limited;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseProposalText(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const menu = await getOwnedMenu(shopSlug, guard.userId);
    if (!menu) return jsonError(404, "not_found");

    const proposal = await proposeMenu({
      shopSlug,
      menu,
      text: parsed.value.text,
    });
    return jsonOk(proposal);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
