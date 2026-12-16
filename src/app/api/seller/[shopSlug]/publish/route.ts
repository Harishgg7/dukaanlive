import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { publishMenuV2 } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, parseMenuProposal } from "@/lib/validation";

/**
 * POST /api/seller/[shopSlug]/publish (MenuProposal) -> ShopMenu
 *
 * The only path that writes menu price/stock/soldOut changes from proposals.
 * Requires the current revision; ownership, revision and item ids are
 * re-checked inside the SQL transaction.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = parseMenuProposal(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await publishMenuV2(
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
