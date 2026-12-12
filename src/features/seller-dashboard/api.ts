import type {
  MenuProposal,
  SellerOrder,
  SellerShop,
  ShopMenu,
} from "@/lib/contracts";
import type { SellerOrderPatch } from "@/lib/validation";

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
