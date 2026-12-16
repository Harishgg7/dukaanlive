import { apiErrorResponse, requireSellerSession, requireSellerWrite } from "@/lib/api";
import { listMenuTemplates, saveMenuTemplate } from "@/lib/db";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, parseMenuTemplateInput } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** GET /api/seller/[shopSlug]/templates -> { templates: MenuTemplate[] } */
export async function GET(
  _request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  try {
    const templates = await listMenuTemplates(shopSlug, guard.userId);
    if (!templates) return jsonError(404, "not_found");
    return jsonOk({ templates });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * POST /api/seller/[shopSlug]/templates { name } ->
 *   { template: MenuTemplate, templates: MenuTemplate[] }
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

  const parsed = parseMenuTemplateInput(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const outcome = await saveMenuTemplate(
      shopSlug,
      guard.userId,
      parsed.value.name,
    );

    switch (outcome.status) {
      case "ok":
        return jsonOk(
          { template: outcome.template, templates: outcome.templates },
          201,
        );
      case "not_found":
        return jsonError(404, "not_found");
      case "too_many_templates":
        return jsonError(409, "too_many_templates");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
