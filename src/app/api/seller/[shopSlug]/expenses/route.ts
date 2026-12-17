import {
  apiErrorResponse,
  requireSellerSession,
  requireSellerWrite,
} from "@/lib/api";
import {
  createShopExpense,
  deleteShopExpense,
  listShopExpenses,
} from "@/lib/biDb";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { isShopSlug, isUuid, parseExpenseInput } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerSession();
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  try {
    const expenses = await listShopExpenses(shopSlug, guard.userId);
    if (!expenses) return jsonError(404, "not_found");
    return jsonOk({ expenses });
  } catch (error) {
    return apiErrorResponse(error);
  }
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

  const parsed = parseExpenseInput(body.value);
  if (!parsed.ok) return jsonError(400, parsed.error);

  try {
    const expense = await createShopExpense(
      shopSlug,
      guard.userId,
      parsed.value,
    );
    if (!expense) return jsonError(404, "not_found");
    return jsonOk({ expense }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ shopSlug: string }> },
) {
  const guard = await requireSellerWrite(request);
  if (!guard.ok) return guard.response;

  const { shopSlug } = await context.params;
  if (!isShopSlug(shopSlug)) return jsonError(404, "not_found");

  const url = new URL(request.url);
  const expenseId = url.searchParams.get("id");
  if (!isUuid(expenseId)) return jsonError(400, "expense_id_invalid");

  try {
    const deleted = await deleteShopExpense(shopSlug, guard.userId, expenseId);
    if (deleted === null || deleted === false) return jsonError(404, "not_found");
    return jsonOk({ deleted: true, id: expenseId });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
