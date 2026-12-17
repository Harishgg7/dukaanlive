import { generateBusinessCoach, MenuAiUnavailableError } from "@/lib/adaption";
import { apiErrorResponse, rateLimitResponse, requireSellerWrite } from "@/lib/api";
import { getSellerIntelligence, saveCoachSnapshot } from "@/lib/biDb";
import { jsonError, jsonOk } from "@/lib/http";
import { buildRuleBasedCoachSuggestion } from "@/lib/intelligence";
import { getClientIp } from "@/lib/rateLimit";
import { isShopSlug } from "@/lib/validation";

/**
 * POST /api/seller/[shopSlug]/coach -> { snapshot: AiCoachSnapshot }
 *
 * Calls Adaption AI grounded in aggregated shop metrics. If Adaption is
 * unconfigured or fails, records and returns an explicitly labeled
 * `source: "rule_based"` fallback with `aiUnavailableReason` so rule-based
 * logic is never disguised as an AI prediction.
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
    `ai:coach:${guard.userId}:${getClientIp(request)}`,
    { limit: 10, windowMs: 60_000 },
  );
  if (limited) return limited;

  try {
    const data = await getSellerIntelligence(shopSlug, guard.userId);
    if (!data) return jsonError(404, "not_found");

    try {
      const payload = await generateBusinessCoach(
        data.menu.name,
        data.intelligence,
      );
      const snapshot = await saveCoachSnapshot(shopSlug, guard.userId, {
        source: "adaption_ai",
        payload,
      });
      if (!snapshot) return jsonError(404, "not_found");
      return jsonOk({ snapshot });
    } catch (error) {
      if (error instanceof MenuAiUnavailableError) {
        const fallbackPayload = buildRuleBasedCoachSuggestion(data.intelligence);
        const snapshot = await saveCoachSnapshot(shopSlug, guard.userId, {
          source: "rule_based",
          payload: fallbackPayload,
          aiUnavailableReason: error.code,
        });
        if (!snapshot) return jsonError(404, "not_found");
        return jsonOk({ snapshot });
      }
      throw error;
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
