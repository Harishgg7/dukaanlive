import { draftCatalogBatch } from "@/lib/adaption";
import { apiErrorResponse, rateLimitResponse, requireSellerWrite } from "@/lib/api";
import { getOwnedMenu } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rateLimit";
import {
  isSafeImageUrl,
  isShopSlug,
  MAX_CATALOG_REQUEST_BYTES,
  MAX_PROPOSAL_TEXT,
} from "@/lib/validation";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * POST /api/seller/[shopSlug]/catalog-draft
 *   { text?: string, imageDataUrl?: string } -> BatchProductDraft
 *
 * Read-only with respect to the catalog. Ownership is checked before Adaption
 * is called. Validates text length and image URI format/size before calling
 * the multimodal extractor.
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
    `ai:catalog-draft:${guard.userId}:${getClientIp(request)}`,
    { limit: 20, windowMs: 60_000 },
  );
  if (limited) return limited;

  const body = await readJsonBody(request, MAX_CATALOG_REQUEST_BYTES);
  if (!body.ok) return body.response;

  if (!isRecord(body.value)) {
    return jsonError(400, "body_must_be_object");
  }

  let text: string | undefined;
  if (body.value.text !== undefined && body.value.text !== null) {
    if (typeof body.value.text !== "string") {
      return jsonError(400, "text_invalid");
    }
    const trimmed = body.value.text.trim();
    if (trimmed.length > MAX_PROPOSAL_TEXT) {
      return jsonError(400, "text_invalid");
    }
    if (trimmed.length > 0) text = trimmed;
  }

  let imageDataUrl: string | undefined;
  if (body.value.imageDataUrl !== undefined && body.value.imageDataUrl !== null) {
    if (typeof body.value.imageDataUrl !== "string") {
      return jsonError(400, "image_url_invalid");
    }
    const trimmed = body.value.imageDataUrl.trim();
    if (trimmed.length > 0) {
      if (!isSafeImageUrl(trimmed)) {
        return jsonError(400, "image_url_invalid");
      }
      imageDataUrl = trimmed;
    }
  }

  if (!text && !imageDataUrl) {
    return jsonError(400, "draft_input_empty");
  }

  try {
    const menu = await getOwnedMenu(shopSlug, guard.userId);
    if (!menu) return jsonError(404, "not_found");

    const draft = await draftCatalogBatch({ text, imageDataUrl });
    return jsonOk(draft);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
