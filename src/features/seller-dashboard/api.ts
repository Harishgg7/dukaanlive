import type {
  BatchProductDraft,
  CatalogUpdateInput,
  MenuProposal,
  MenuTemplate,
  NewProductInput,
  SellerOrder,
  SellerShop,
  ShopMenu,
  ShopSettings,
  ShopSettingsUpdate,
} from "@/lib/contracts";
import {
  parseBatchProductDraft,
  parseProductDraft,
  type ProductDraft,
  type SellerOrderPatch,
} from "@/lib/validation";

import type { SellerApiResult } from "./types";

/** Maps any non-ok `SellerApiResult` to a safe user-facing message. */
export function sellerResultMessage<T>(
  result: Exclude<SellerApiResult<T>, { kind: "ok" }>,
): string {
  switch (result.kind) {
    case "unauthenticated":
      return "Your seller session expired. Sign in again to continue.";
    case "no_shop":
      return "This account has no shop yet. Finish shop setup first.";
    case "fixture_fallback":
      return "Live backend is not configured yet. Refresh to use fixture mode.";
    case "conflict":
    case "error":
      return result.message;
  }
}

function extractErrorCode(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof (payload as { error: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }
  return "unknown";
}

function friendlySellerError(code: string, status: number): string {
  switch (code) {
    case "stale_revision":
      return "The menu changed after you loaded it. Refresh to see the latest prices and stock before publishing.";
    case "insufficient_stock":
      return "Not enough stock remains to confirm this order. Refresh to view current stock.";
    case "invalid_state":
      return "This order status changed already. Refresh orders to view the latest state.";
    case "unauthenticated":
      return "Your seller session expired. Sign in again to continue.";
    case "cross_origin":
      return "Request blocked for security. Reload this page from your shop URL and try again.";
    case "not_found":
      return "Shop, item, or order was not found for your account.";
    case "no_shop":
      return "This account has no shop yet. Finish shop setup first.";
    case "name_invalid":
      return "Enter a valid name of up to 80 characters.";
    case "phone_invalid":
      return "Enter a full WhatsApp number including country code (for example +919876543210).";
    case "upi_id_invalid":
      return "Enter a valid UPI ID like meena.tiffin@okaxis, or leave it blank.";
    case "paused_reason_invalid":
      return "Keep the pause message under 160 characters.";
    case "order_hours_invalid":
      return "Keep the order hours under 120 characters.";
    case "description_invalid":
      return "Keep the description under 280 characters.";
    case "category_invalid":
      return "Keep the category under 40 characters.";
    case "dietary_invalid":
      return "Choose Veg, Egg, or Non-veg.";
    case "image_url_invalid":
      return "Use an https:// image URL or upload a compressed photo under 250 KB.";
    case "price_invalid":
      return "Enter a price between ₹1 and ₹10,000.";
    case "stock_invalid":
      return "Enter a whole stock number from 0 to 10,000.";
    case "template_name_invalid":
      return "Enter a template name of up to 60 characters.";
    case "too_many_templates":
      return "You can save up to 20 templates. Delete an old one first.";
    case "rate_limited":
      return "Too many AI requests in a short time. Please wait a moment and try again.";
    case "item_id_failed":
      return "The product could not be added just now. Please try again.";
    case "menu_ai_unconfigured":
      return "AI assistant is not configured on this deployment. You can still add or edit items manually.";
    case "menu_ai_timeout":
      return "The assistant took too long to reply. Try again, or add items manually.";
    case "menu_ai_failed":
    case "menu_ai_invalid":
      return "The assistant could not read that input. Try clearer text or a sharper photo.";
    case "supabase_unconfigured":
      return "Live backend is not configured yet.";
    case "service_unavailable":
      return "The server is temporarily unavailable. Please try again in a moment.";
    default:
      return status >= 500
        ? "Something went wrong on the server. Please refresh and try again."
        : "That update could not be saved. Review the values and try again.";
  }
}

async function readJsonSafe(response: Response): Promise<{ isJson: boolean; data: unknown }> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return { isJson: false, data: null };
  }
  try {
    const data: unknown = await response.json();
    return { isJson: true, data };
  } catch {
    return { isJson: false, data: null };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSellerShop(value: unknown): value is SellerShop {
  if (!isRecord(value)) return false;
  return (
    isRecord(value.menu) &&
    Array.isArray(value.menu.items) &&
    Array.isArray(value.orders)
  );
}

function isShopMenu(value: unknown): value is ShopMenu {
  if (!isRecord(value)) return false;
  return (
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.revision === "number" &&
    Array.isArray(value.items)
  );
}

function isSellerOrder(value: unknown): value is SellerOrder {
  if (!isRecord(value)) return false;
  return (
    typeof value.orderId === "string" &&
    typeof value.status === "string" &&
    typeof value.paymentStatus === "string" &&
    Array.isArray(value.lines)
  );
}

function isShopSettings(value: unknown): value is ShopSettings {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === "string" &&
    typeof value.phone === "string" &&
    (value.upiId === null || typeof value.upiId === "string") &&
    typeof value.isOpen === "boolean" &&
    typeof value.pausedReason === "string" &&
    typeof value.orderHours === "string"
  );
}

function isMenuTemplate(value: unknown): value is MenuTemplate {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    Array.isArray(value.itemsSnapshot) &&
    typeof value.createdAt === "string"
  );
}

function mapCommonFailure<T>(
  response: Response,
  isJson: boolean,
  data: unknown,
  options?: { allowConflict?: boolean },
): SellerApiResult<T> | null {
  if (response.status === 401) {
    return { kind: "unauthenticated" };
  }

  if (response.status === 404 && extractErrorCode(data) === "no_shop") {
    return { kind: "no_shop" };
  }

  if (response.status === 404 && !isJson) {
    return { kind: "fixture_fallback", reason: "endpoint_missing" };
  }

  const code = extractErrorCode(data);
  if (response.status === 503 && code === "supabase_unconfigured") {
    return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
  }

  if (options?.allowConflict && response.status === 409) {
    return {
      kind: "conflict",
      code,
      message: friendlySellerError(code, response.status),
    };
  }

  if (!response.ok) {
    return {
      kind: "error",
      status: response.status,
      code,
      message: friendlySellerError(code, response.status),
    };
  }

  return null;
}

export async function fetchSellerShop(): Promise<SellerApiResult<SellerShop>> {
  try {
    const response = await fetch("/api/seller", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<SellerShop>(response, isJson, data);
    if (failure) return failure;

    if (!isSellerShop(data)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected seller dashboard payload.",
      };
    }

    return { kind: "ok", data };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not reach the server. Check your connection and retry.",
    };
  }
}

export async function publishMenuProposal(
  shopSlug: string,
  proposal: MenuProposal,
): Promise<SellerApiResult<ShopMenu>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(proposal),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<ShopMenu>(response, isJson, data, {
      allowConflict: true,
    });
    if (failure) return failure;

    if (!isShopMenu(data)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected menu response after publishing.",
      };
    }

    return { kind: "ok", data };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not publish menu changes. Check your connection and try again.",
    };
  }
}

/**
 * PATCH /api/seller/[shopSlug]/catalog -> ShopMenu
 *
 * Atomically updates item metadata (name, description, category, dietary,
 * imageUrl, archived, position / reorderIds) and any price/stock/soldOut edits.
 */
export async function updateShopCatalog(
  shopSlug: string,
  input: CatalogUpdateInput,
): Promise<SellerApiResult<ShopMenu>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/catalog`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(input),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<ShopMenu>(response, isJson, data, {
      allowConflict: true,
    });
    if (failure) return failure;

    const menuCandidate = isRecord(data) && isShopMenu(data.menu) ? data.menu : data;
    if (!isShopMenu(menuCandidate)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected catalog response after saving.",
      };
    }

    return { kind: "ok", data: menuCandidate };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not save catalog changes. Check your connection and try again.",
    };
  }
}

export async function patchSellerOrder(
  shopSlug: string,
  orderId: string,
  patch: SellerOrderPatch,
): Promise<SellerApiResult<SellerOrder>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/orders/${encodeURIComponent(orderId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(patch),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<SellerOrder>(response, isJson, data, {
      allowConflict: true,
    });
    if (failure) return failure;

    if (!isSellerOrder(data)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected order response from the server.",
      };
    }

    return { kind: "ok", data };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not update the order. Check your connection and try again.",
    };
  }
}

/**
 * POST /api/seller/[shopSlug]/product-draft { text } -> ProductDraft
 */
export async function fillProductDraft(
  shopSlug: string,
  text: string,
): Promise<SellerApiResult<ProductDraft>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/product-draft`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ text }),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<ProductDraft>(response, isJson, data);
    if (failure) return failure;

    const parsed = parseProductDraft(data);
    if (!parsed.ok) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected product draft from the server.",
      };
    }

    return { kind: "ok", data: parsed.value };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message:
        "Could not reach the product assistant. Check your connection, or type the details.",
    };
  }
}

/**
 * POST /api/seller/[shopSlug]/catalog-draft { text?, imageDataUrl? } -> BatchProductDraft
 */
export async function draftCatalogBatch(
  shopSlug: string,
  input: { text?: string; imageDataUrl?: string },
): Promise<SellerApiResult<BatchProductDraft>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/catalog-draft`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(input),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<BatchProductDraft>(response, isJson, data);
    if (failure) return failure;

    const parsed = parseBatchProductDraft(data);
    if (!parsed.ok) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected batch draft from the server.",
      };
    }

    return { kind: "ok", data: parsed.value };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message:
        "Could not reach the batch catalog assistant. Check your connection and try again.",
    };
  }
}

/**
 * POST /api/seller/[shopSlug]/items -> ShopMenu
 */
export async function addShopProduct(
  shopSlug: string,
  input: NewProductInput,
): Promise<SellerApiResult<ShopMenu>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/items`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(input),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<ShopMenu>(response, isJson, data);
    if (failure) return failure;

    if (!isShopMenu(data)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected catalog response from the server.",
      };
    }

    return { kind: "ok", data };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not add the product. Check your connection and try again.",
    };
  }
}

/**
 * PATCH /api/seller/[shopSlug]/settings -> ShopSettings (or { settings, menu })
 */
export async function patchShopSettings(
  shopSlug: string,
  input: ShopSettingsUpdate,
): Promise<SellerApiResult<{ settings: ShopSettings; menu?: ShopMenu }>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/settings`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(input),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<{ settings: ShopSettings; menu?: ShopMenu }>(
      response,
      isJson,
      data,
    );
    if (failure) return failure;

    if (isShopSettings(data)) {
      return { kind: "ok", data: { settings: data } };
    }
    if (isRecord(data) && isShopSettings(data.settings)) {
      return {
        kind: "ok",
        data: {
          settings: data.settings,
          menu: isShopMenu(data.menu) ? data.menu : undefined,
        },
      };
    }

    return {
      kind: "error",
      status: 500,
      code: "invalid_response",
      message: "Received an unexpected shop settings response.",
    };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not save shop settings. Check your connection and try again.",
    };
  }
}

/**
 * POST /api/seller/[shopSlug]/templates { name } -> { template, templates? }
 */
export async function saveMenuTemplateApi(
  shopSlug: string,
  name: string,
): Promise<SellerApiResult<{ template: MenuTemplate; templates?: MenuTemplate[] }>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/templates`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name }),
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<{
      template: MenuTemplate;
      templates?: MenuTemplate[];
    }>(response, isJson, data);
    if (failure) return failure;

    if (isRecord(data) && isMenuTemplate(data.template)) {
      const templates = Array.isArray(data.templates)
        ? data.templates.filter(isMenuTemplate)
        : undefined;
      return { kind: "ok", data: { template: data.template, templates } };
    }

    return {
      kind: "error",
      status: 500,
      code: "invalid_response",
      message: "Received an unexpected template response.",
    };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not save the menu template. Check your connection and try again.",
    };
  }
}

/**
 * POST /api/seller/[shopSlug]/templates/[templateId] -> { menu }
 */
export async function applyMenuTemplateApi(
  shopSlug: string,
  templateId: string,
): Promise<SellerApiResult<ShopMenu>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/templates/${encodeURIComponent(templateId)}`,
      {
        method: "POST",
        credentials: "same-origin",
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<ShopMenu>(response, isJson, data);
    if (failure) return failure;

    const menuCandidate = isRecord(data) && isShopMenu(data.menu) ? data.menu : data;
    if (!isShopMenu(menuCandidate)) {
      return {
        kind: "error",
        status: 500,
        code: "invalid_response",
        message: "Received an unexpected menu response after applying template.",
      };
    }

    return { kind: "ok", data: menuCandidate };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not apply the template. Check your connection and try again.",
    };
  }
}

/**
 * DELETE /api/seller/[shopSlug]/templates/[templateId] -> { templates } | { deleted: true }
 */
export async function deleteMenuTemplateApi(
  shopSlug: string,
  templateId: string,
): Promise<SellerApiResult<MenuTemplate[] | null>> {
  try {
    const response = await fetch(
      `/api/seller/${encodeURIComponent(shopSlug)}/templates/${encodeURIComponent(templateId)}`,
      {
        method: "DELETE",
        credentials: "same-origin",
      },
    );

    const { isJson, data } = await readJsonSafe(response);
    const failure = mapCommonFailure<MenuTemplate[] | null>(response, isJson, data);
    if (failure) return failure;

    if (isRecord(data) && Array.isArray(data.templates)) {
      return { kind: "ok", data: data.templates.filter(isMenuTemplate) };
    }
    return { kind: "ok", data: null };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Could not delete the template. Check your connection and try again.",
    };
  }
}

export type SellerOrdersResult =
  | { kind: "ok"; orders: SellerOrder[] }
  | { kind: "unauthenticated" }
  | { kind: "no_shop" }
  | { kind: "aborted" }
  | { kind: "error"; message: string };

/**
 * GET /api/seller/orders -> { orders }
 *
 * Orders only. The Orders tab uses this for its manual refresh and for
 * background polling, so neither path can touch the menu or unsaved drafts.
 * `signal` lets the caller cancel an in-flight request on tab switch or
 * unmount; an aborted request reports `kind: "aborted"` instead of an error.
 */
export async function fetchSellerOrders(
  signal?: AbortSignal,
): Promise<SellerOrdersResult> {
  try {
    const response = await fetch("/api/seller/orders", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });

    if (response.status === 401) return { kind: "unauthenticated" };

    const { isJson, data } = await readJsonSafe(response);
    const code = extractErrorCode(data);

    if (response.status === 404 && isJson && code === "no_shop") {
      return { kind: "no_shop" };
    }

    if (!response.ok) {
      return {
        kind: "error",
        message: friendlySellerError(code, response.status),
      };
    }

    const record =
      typeof data === "object" && data !== null
        ? (data as Record<string, unknown>)
        : null;
    const orders = record && Array.isArray(record.orders) ? record.orders : null;

    if (!orders || !orders.every(isSellerOrder)) {
      return {
        kind: "error",
        message: "Received an unexpected orders payload from the server.",
      };
    }

    return { kind: "ok", orders };
  } catch {
    if (signal?.aborted) return { kind: "aborted" };
    return {
      kind: "error",
      message: "Could not refresh orders. Check your connection and retry.",
    };
  }
}
