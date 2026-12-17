import type {
  AiCoachSnapshot,
  BiSettings,
  BiSettingsUpdate,
  DemandRequestStatus,
  LoyaltyReward,
  SellerIntelligencePayload,
  ShopExpense,
  ShopExpenseInput,
  SupplierPriceEntry,
  SupplierRecord,
} from "@/lib/contracts";
import type {
  LoyaltyRewardInput,
  SupplierInput,
  SupplierPriceInput,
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

function friendlyBiError(code: string, status: number): string {
  switch (code) {
    case "unauthenticated":
      return "Your seller session expired. Sign in again to continue.";
    case "cross_origin":
      return "Request blocked for security. Reload this page and try again.";
    case "not_found":
      return "Shop or record not found for your account.";
    case "supabase_unconfigured":
      return "Live backend is not configured yet.";
    case "rate_limited":
      return "Too many AI coach requests. Please wait a moment before refreshing.";
    case "expense_title_invalid":
      return "Enter an expense title (1–80 characters).";
    case "expense_amount_invalid":
      return "Enter a valid expense amount above ₹0.";
    case "expense_date_invalid":
      return "Choose a valid expense date.";
    case "supplier_name_invalid":
      return "Enter a supplier name (1–80 characters).";
    case "phone_invalid":
      return "Enter a valid WhatsApp/phone number with country code, e.g. +919876543210.";
    case "product_name_invalid":
      return "Enter the product or raw material name.";
    case "supplier_price_invalid":
      return "Enter a valid supplier price above ₹0.";
    case "reward_title_invalid":
      return "Enter a reward title (1–80 characters).";
    case "reward_points_invalid":
      return "Enter a whole number of points (1–100,000).";
    case "reward_discount_invalid":
      return "Enter a reward discount between ₹1 and ₹1,000.";
    case "margin_invalid":
      return "Enter a minimum margin between 0% and 90%.";
    case "inactive_days_invalid":
      return "Enter an inactivity threshold between 1 and 365 days.";
    default:
      return status >= 500
        ? "Something went wrong on the server. Please try again."
        : "Could not save that update. Check the fields and try again.";
  }
}

async function biRequest<T>(
  url: string,
  init?: RequestInit,
): Promise<SellerApiResult<T>> {
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });

    const contentType = response.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    let data: unknown = null;
    if (isJson) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }

    if (response.status === 401) return { kind: "unauthenticated" };
    const code = extractErrorCode(data);
    if (response.status === 503 && code === "supabase_unconfigured") {
      return { kind: "fixture_fallback", reason: "supabase_unconfigured" };
    }
    if (response.status === 404 && !isJson) {
      return { kind: "fixture_fallback", reason: "endpoint_missing" };
    }
    if (!response.ok) {
      return {
        kind: "error",
        status: response.status,
        code,
        message: friendlyBiError(code, response.status),
      };
    }

    return { kind: "ok", data: data as T };
  } catch {
    return {
      kind: "error",
      status: 0,
      code: "network_error",
      message: "Network error while loading business insights. Check your connection.",
    };
  }
}

export function fetchSellerIntelligence(
  shopSlug: string,
): Promise<SellerApiResult<SellerIntelligencePayload>> {
  return biRequest<SellerIntelligencePayload>(
    `/api/seller/${encodeURIComponent(shopSlug)}/intelligence`,
    { method: "GET" },
  );
}

export function patchBiSettingsApi(
  shopSlug: string,
  patch: BiSettingsUpdate,
): Promise<SellerApiResult<{ biSettings: BiSettings }>> {
  return biRequest<{ biSettings: BiSettings }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/intelligence`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );
}

export function generateAiCoachApi(
  shopSlug: string,
): Promise<SellerApiResult<{ snapshot: AiCoachSnapshot }>> {
  return biRequest<{ snapshot: AiCoachSnapshot }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/coach`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function createShopExpenseApi(
  shopSlug: string,
  input: ShopExpenseInput,
): Promise<SellerApiResult<{ expense: ShopExpense }>> {
  return biRequest<{ expense: ShopExpense }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/expenses`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function deleteShopExpenseApi(
  shopSlug: string,
  expenseId: string,
): Promise<SellerApiResult<{ deleted: boolean; id: string }>> {
  return biRequest<{ deleted: boolean; id: string }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/expenses?id=${encodeURIComponent(expenseId)}`,
    { method: "DELETE" },
  );
}

export function patchDemandStatusApi(
  shopSlug: string,
  normalizedName: string,
  status: DemandRequestStatus,
): Promise<SellerApiResult<{ normalizedName: string; status: DemandRequestStatus; updatedCount: number }>> {
  return biRequest(
    `/api/seller/${encodeURIComponent(shopSlug)}/demand`,
    { method: "PATCH", body: JSON.stringify({ normalizedName, status }) },
  );
}

export function createSupplierApi(
  shopSlug: string,
  input: SupplierInput,
): Promise<SellerApiResult<{ supplier: SupplierRecord }>> {
  return biRequest<{ supplier: SupplierRecord }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/suppliers`,
    { method: "POST", body: JSON.stringify({ kind: "supplier", ...input }) },
  );
}

export function recordSupplierPriceApi(
  shopSlug: string,
  input: SupplierPriceInput,
): Promise<SellerApiResult<{ entry: SupplierPriceEntry }>> {
  return biRequest<{ entry: SupplierPriceEntry }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/suppliers`,
    { method: "POST", body: JSON.stringify({ kind: "price", ...input }) },
  );
}

export function createLoyaltyRewardApi(
  shopSlug: string,
  input: LoyaltyRewardInput,
): Promise<SellerApiResult<{ reward: LoyaltyReward }>> {
  return biRequest<{ reward: LoyaltyReward }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/loyalty`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function toggleLoyaltyRewardApi(
  shopSlug: string,
  rewardId: string,
  active: boolean,
): Promise<SellerApiResult<{ reward: LoyaltyReward }>> {
  return biRequest<{ reward: LoyaltyReward }>(
    `/api/seller/${encodeURIComponent(shopSlug)}/loyalty`,
    { method: "PATCH", body: JSON.stringify({ rewardId, active }) },
  );
}
