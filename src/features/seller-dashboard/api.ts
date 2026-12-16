import type {
  MenuProposal,
  SellerOrder,
  SellerShop,
  ShopMenu,
} from "@/lib/contracts";
import {
  parseProductDraft,
  type ProductDraft,
  type SellerOrderPatch,
} from "@/lib/validation";

import type { SellerApiResult } from "./types";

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
      return "Shop or order was not found for your account.";
    case "no_shop":
      return "This account has no shop yet. Finish shop setup first.";
    case "name_invalid":
      return "Enter a product name of up to 80 characters.";
    case "description_invalid":
      return "Keep the description under 280 characters.";
    case "price_invalid":
      return "Enter a price between ₹1 and ₹10,000.";
    case "stock_invalid":
      return "Enter a whole stock number from 0 to 10,000.";
    case "item_id_failed":
      return "The product could not be added just now. Please try again.";
    case "menu_ai_unconfigured":
      return "AI fill is not configured on this deployment. Type the product details manually.";
    case "menu_ai_timeout":
      return "The assistant took too long to reply. Try again, or type the product details.";
    case "menu_ai_failed":
    case "menu_ai_invalid":
      return "The assistant could not read that note. Try rephrasing, or type the product details.";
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

function isSellerShop(value: unknown): value is SellerShop {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.menu === "object" &&
    record.menu !== null &&
    Array.isArray((record.menu as { items?: unknown }).items) &&
    Array.isArray(record.orders)
  );
}

function isShopMenu(value: unknown): value is ShopMenu {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.slug === "string" &&
    typeof record.name === "string" &&
    typeof record.revision === "number" &&
    Array.isArray(record.items)
  );
}

function isSellerOrder(value: unknown): value is SellerOrder {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.orderId === "string" &&
    typeof record.status === "string" &&
    typeof record.paymentStatus === "string" &&
    Array.isArray(record.lines)
  );
}

export async function fetchSellerShop(): Promise<SellerApiResult<SellerShop>> {
  try {
    const response = await fetch("/api/seller", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });

    const { isJson, data } = await readJsonSafe(response);

    if (response.status === 401) {
      return { kind: "unauthenticated" };
    }

    if (response.status === 404 && extractErrorCode(data) === "no_shop") {
      return { kind: "no_shop" };
    }

    // Endpoint not deployed yet (non-JSON 404) or Supabase env vars not configured yet.
    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }

    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }

    if (!response.ok) {
      return {
        kind: "error",
        status: response.status,
        code,
        message: friendlySellerError(code, response.status),
      };
    }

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

    if (response.status === 401) {
      return { kind: "unauthenticated" };
    }

    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }

    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }

    if (response.status === 409) {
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

    if (response.status === 401) {
      return { kind: "unauthenticated" };
    }

    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }

    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }

    if (response.status === 409) {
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
 *
 * Read-only: Adaption proposes name/price/stock for one product. A null field
 * means the note did not say, so the caller leaves that form value untouched.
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

    if (response.status === 401) {
      return { kind: "unauthenticated" };
    }

    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }

    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }

    if (!response.ok) {
      return {
        kind: "error",
        status: response.status,
        code,
        message: friendlySellerError(code, response.status),
      };
    }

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
 * POST /api/seller/[shopSlug]/items -> ShopMenu
 *
 * Adds one product. The server generates the item id and bumps the menu
 * revision, so the returned menu replaces the local one and any draft map is
 * rebuilt from it.
 */
export async function addShopProduct(
  shopSlug: string,
  input: {
    name: string;
    description: string;
    pricePaise: number;
    stock: number;
  },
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

    if (response.status === 401) {
      return { kind: "unauthenticated" };
    }

    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }

    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }

    if (!response.ok) {
      return {
        kind: "error",
        status: response.status,
        code,
        message: friendlySellerError(code, response.status),
      };
    }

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
