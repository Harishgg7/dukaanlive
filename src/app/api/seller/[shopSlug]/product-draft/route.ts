import { draftProduct } from "@/lib/adaption";
import { apiErrorResponse, rateLimitResponse, requireSellerWrite } from "@/lib/api";
import { getOwnedMenu } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import { isShopSlug, parseProposalText } from "@/lib/validation";

/**
 * POST /api/seller/[shopSlug]/product-draft { text } ->
 *   { name: string | null, pricePaise: number | null, stock: number | null }
 *
 * Read-only with respect to the catalog. Ownership is checked before Adaption
 * is called, and only the signed-in owner can reach it. Nullable fields mean
 * the note did not say, so the form leaves the seller's value untouched. The
 * seller reviews and edits the form, then adds the product explicitly through
 * POST /api/seller/[shopSlug]/items.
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
    `ai:product-draft:${guard.userId}:${getClientIp(request)}`,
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

    const draft = await draftProduct({ text: parsed.value.text });
    return jsonOk(draft);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
