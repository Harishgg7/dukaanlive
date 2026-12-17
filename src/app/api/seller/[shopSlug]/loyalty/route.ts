import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { createLoyaltyReward, toggleLoyaltyReward } from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, isUuid, parseLoyaltyRewardInput } from "@/lib/validation";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

  const parsed = parseLoyaltyRewardInput(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const reward = await createLoyaltyReward(
      shopSlug,
      guard.userId,
      parsed.value,
    );
    if (!reward) return jsonError(404, "not_found");
    return jsonOk({ reward }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  if (
    !isRecord(body.value) ||
    !isUuid(body.value.rewardId) ||
    typeof body.value.active !== "boolean"
  ) {
    return jsonError(400, "reward_patch_invalid");
  }

  try {
    const reward = await toggleLoyaltyReward(
      shopSlug,
      guard.userId,
      body.value.rewardId,
      body.value.active,
    );
    if (!reward) return jsonError(404, "not_found");
    return jsonOk({ reward });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
