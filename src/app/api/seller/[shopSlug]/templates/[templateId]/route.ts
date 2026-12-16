import { apiErrorResponse, requireSellerWrite } from "@/lib/api";
import { applyMenuTemplate, deleteMenuTemplate } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/http";
import { isShopSlug, isUuid } from "@/lib/validation";

/** POST /api/seller/[shopSlug]/templates/[templateId] -> { menu: ShopMenu } */
export async function POST(
  request: Request,
  context: { params: Promise<{ shopSlug: string; templateId: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug, templateId } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");
  if (!isUuid(templateId)) return jsonError(400, "template_id_invalid");

  try {
    const outcome = await applyMenuTemplate(shopSlug, guard.userId, templateId);
    switch (outcome.status) {
      case "ok":
        return jsonOk({ menu: outcome.menu });
      case "not_found":
        return jsonError(404, "not_found");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** DELETE /api/seller/[shopSlug]/templates/[templateId] -> { templates: MenuTemplate[] } */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ shopSlug: string; templateId: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug, templateId } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");
  if (!isUuid(templateId)) return jsonError(400, "template_id_invalid");

  try {
    const outcome = await deleteMenuTemplate(shopSlug, guard.userId, templateId);
    switch (outcome.status) {
      case "ok":
        return jsonOk({ templates: outcome.templates });
      case "not_found":
        return jsonError(404, "not_found");
      case "invalid":
        return jsonError(400, outcome.error);
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
