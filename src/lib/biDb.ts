import "server-only";

import type {
  AiCoachSnapshot,
  BiSettings,
  BiSettingsUpdate,
  DemandRequestRecord,
  DemandRequestStatus,
  LoyaltyAccount,
  LoyaltyReward,
  LoyaltyTransaction,
  PublicLoyaltyStatus,
  SellerIntelligencePayload,
  SellerLoyaltySummary,
  SellerOrder,
  ShopExpense,
  ShopExpenseInput,
  ShopMenu,
  SupplierPriceEntry,
  SupplierRecord,
} from "@/lib/contracts";
import { getOwnedMenu } from "@/lib/db";
import { computeSellerIntelligence } from "@/lib/intelligence";
import { createServiceClient } from "@/lib/supabase/service";
import {
  normalizeLookupKey,
  parseAiCoachSuggestion,
  type DemandRequestInput,
  type LoyaltyRewardInput,
  type SupplierInput,
  type SupplierPriceInput,
} from "@/lib/validation";

const BI_HISTORY_ORDER_LIMIT = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function resolveOwnedShopId(
  shopSlug: string,
  ownerUserId: string,
): Promise<string | null> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("shops")
    .select("id")
    .eq("slug", shopSlug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (error) throw error;
  if (!isRecord(data) || typeof data.id !== "string") return null;
  return data.id;
}

async function resolvePublicShopId(shopSlug: string): Promise<{
  id: string;
  loyaltyEnabled: boolean;
  pointsPer100Inr: number;
  pointValuePaise: number;
} | null> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("shops")
    .select(
      "id,loyalty_enabled,loyalty_points_per_100_inr,loyalty_point_value_paise",
    )
    .eq("slug", shopSlug)
    .maybeSingle();
  if (error) throw error;
  if (!isRecord(data) || typeof data.id !== "string") return null;
  return {
    id: data.id,
    loyaltyEnabled: Boolean(data.loyalty_enabled),
    pointsPer100Inr:
      typeof data.loyalty_points_per_100_inr === "number"
        ? data.loyalty_points_per_100_inr
        : 5,
    pointValuePaise:
      typeof data.loyalty_point_value_paise === "number"
        ? data.loyalty_point_value_paise
        : 100,
  };
}

function parseBiSettings(value: unknown): BiSettings {
  if (!isRecord(value)) {
    return {
      minProfitMarginBps: 1500,
      retentionInactiveDays: 14,
      loyaltyEnabled: true,
      loyaltyPointsPer100Inr: 5,
      loyaltyPointValuePaise: 100,
    };
  }
  return {
    minProfitMarginBps:
      typeof value.minProfitMarginBps === "number"
        ? value.minProfitMarginBps
        : 1500,
    retentionInactiveDays:
      typeof value.retentionInactiveDays === "number"
        ? value.retentionInactiveDays
        : 14,
    loyaltyEnabled:
      typeof value.loyaltyEnabled === "boolean" ? value.loyaltyEnabled : true,
    loyaltyPointsPer100Inr:
      typeof value.loyaltyPointsPer100Inr === "number"
        ? value.loyaltyPointsPer100Inr
        : 5,
    loyaltyPointValuePaise:
      typeof value.loyaltyPointValuePaise === "number"
        ? value.loyaltyPointValuePaise
        : 100,
  };
}

export async function updateShopBiSettings(
  shopSlug: string,
  ownerUserId: string,
  patch: BiSettingsUpdate,
): Promise<{ status: "ok"; biSettings: BiSettings } | { status: "not_found" } | { status: "invalid"; error: string }> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("update_bi_settings", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_settings: patch,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_bi_settings_result");
  if (typeof data.error === "string") {
    return data.error === "not_found"
      ? { status: "not_found" }
      : { status: "invalid", error: data.error };
  }
  return {
    status: "ok",
    biSettings: parseBiSettings(data.biSettings),
  };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

function mapExpenseRow(row: Record<string, unknown>): ShopExpense {
  return {
    id: String(row.id),
    title: String(row.title),
    category: String(row.category ?? "General"),
    amountPaise: Number(row.amount_paise),
    incurredOn: String(row.incurred_on),
    notes: String(row.notes ?? ""),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function listShopExpenses(
  shopSlug: string,
  ownerUserId: string,
): Promise<ShopExpense[] | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("shop_expenses")
    .select("id,title,category,amount_paise,incurred_on,notes,created_at")
    .eq("shop_id", shopId)
    .order("incurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((row) => mapExpenseRow(row as Record<string, unknown>));
}

export async function createShopExpense(
  shopSlug: string,
  ownerUserId: string,
  input: ShopExpenseInput,
): Promise<ShopExpense | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("shop_expenses")
    .insert({
      shop_id: shopId,
      title: input.title,
      category: input.category,
      amount_paise: input.amountPaise,
      incurred_on: input.incurredOn,
      notes: input.notes ?? "",
    })
    .select("id,title,category,amount_paise,incurred_on,notes,created_at")
    .single();
  if (error) throw error;
  return mapExpenseRow(data as Record<string, unknown>);
}

export async function deleteShopExpense(
  shopSlug: string,
  ownerUserId: string,
  expenseId: string,
): Promise<boolean | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("shop_expenses")
    .delete()
    .eq("shop_id", shopId)
    .eq("id", expenseId)
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// Customer Demand Requests
// ---------------------------------------------------------------------------

function mapDemandRow(row: Record<string, unknown>): DemandRequestRecord {
  return {
    id: String(row.id),
    itemName: String(row.item_name),
    normalizedName: String(row.normalized_name),
    buyerNote: String(row.buyer_note ?? ""),
    buyerPhone: String(row.buyer_phone ?? ""),
    status: (row.status as DemandRequestStatus) ?? "open",
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function submitPublicDemandRequest(
  shopSlug: string,
  input: DemandRequestInput,
): Promise<DemandRequestRecord | null> {
  const shop = await resolvePublicShopId(shopSlug);
  if (!shop) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("demand_requests")
    .insert({
      shop_id: shop.id,
      item_name: input.itemName,
      normalized_name: normalizeLookupKey(input.itemName),
      buyer_note: input.buyerNote,
      buyer_phone: input.buyerPhone,
    })
    .select("id,item_name,normalized_name,buyer_note,buyer_phone,status,created_at")
    .single();
  if (error) throw error;
  return mapDemandRow(data as Record<string, unknown>);
}

export async function updateDemandRequestStatus(
  shopSlug: string,
  ownerUserId: string,
  normalizedName: string,
  status: DemandRequestStatus,
): Promise<number | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("demand_requests")
    .update({ status })
    .eq("shop_id", shopId)
    .eq("normalized_name", normalizeLookupKey(normalizedName))
    .select("id");
  if (error) throw error;
  return (data ?? []).length;
}

// ---------------------------------------------------------------------------
// Suppliers & Price Comparison
// ---------------------------------------------------------------------------

function mapSupplierRow(row: Record<string, unknown>): SupplierRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone ?? ""),
    notes: String(row.notes ?? ""),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (error.code === "23505") return true;
  return (
    typeof error.message === "string" &&
    /duplicate key|unique constraint/i.test(error.message)
  );
}

export async function createOrUpdateSupplier(
  shopSlug: string,
  ownerUserId: string,
  input: SupplierInput,
): Promise<{ supplier: SupplierRecord; created: boolean } | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const normalizedTarget = normalizeLookupKey(input.name);

  const findExisting = async (): Promise<Record<string, unknown> | undefined> => {
    const { data: existingList, error: findError } = await client
      .from("suppliers")
      .select("id,name,phone,notes,created_at")
      .eq("shop_id", shopId);
    if (findError) throw findError;

    return (existingList ?? []).find(
      (s) =>
        normalizeLookupKey(String((s as Record<string, unknown>).name)) ===
        normalizedTarget,
    ) as Record<string, unknown> | undefined;
  };

  const updateSupplier = async (id: string): Promise<SupplierRecord> => {
    const { data: updated, error: updateError } = await client
      .from("suppliers")
      .update({
        name: input.name,
        phone: input.phone,
        notes: input.notes,
      })
      .eq("id", id)
      .eq("shop_id", shopId)
      .select("id,name,phone,notes,created_at")
      .single();
    if (updateError) throw updateError;
    return mapSupplierRow(updated as Record<string, unknown>);
  };

  const match = await findExisting();
  if (match) {
    return { supplier: await updateSupplier(String(match.id)), created: false };
  }

  const { data, error } = await client
    .from("suppliers")
    .insert({
      shop_id: shopId,
      name: input.name,
      phone: input.phone,
      notes: input.notes,
    })
    .select("id,name,phone,notes,created_at")
    .single();
  if (error) {
    if (isUniqueViolation(error)) {
      const racedMatch = await findExisting();
      if (racedMatch) {
        return {
          supplier: await updateSupplier(String(racedMatch.id)),
          created: false,
        };
      }
    }
    throw error;
  }
  return {
    supplier: mapSupplierRow(data as Record<string, unknown>),
    created: true,
  };
}

export async function recordSupplierPrice(
  shopSlug: string,
  ownerUserId: string,
  input: SupplierPriceInput,
): Promise<
  | { status: "ok"; entry: SupplierPriceEntry }
  | { status: "not_found" }
  | { status: "invalid_item" }
> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return { status: "not_found" };

  const client = createServiceClient();
  const { data: supplierRow, error: supplierError } = await client
    .from("suppliers")
    .select("id,name")
    .eq("shop_id", shopId)
    .eq("id", input.supplierId)
    .maybeSingle();
  if (supplierError) throw supplierError;
  if (!isRecord(supplierRow)) return { status: "not_found" };

  if (input.itemId) {
    const { data: itemRow, error: itemError } = await client
      .from("shop_items")
      .select("id")
      .eq("shop_id", shopId)
      .eq("id", input.itemId)
      .maybeSingle();
    if (itemError) throw itemError;
    if (!isRecord(itemRow)) return { status: "invalid_item" };
  }

  const { data, error } = await client
    .from("supplier_prices")
    .insert({
      shop_id: shopId,
      supplier_id: input.supplierId,
      item_id: input.itemId,
      product_name: input.productName,
      normalized_product: normalizeLookupKey(input.productName),
      unit_price_paise: input.unitPricePaise,
      unit_label: input.unitLabel,
      notes: input.notes,
    })
    .select(
      "id,supplier_id,item_id,product_name,normalized_product,unit_price_paise,unit_label,notes,recorded_at",
    )
    .single();
  if (error) throw error;
  const row = data as Record<string, unknown>;

  return {
    status: "ok",
    entry: {
      id: String(row.id),
      supplierId: String(row.supplier_id),
      supplierName: String(supplierRow.name),
      itemId: typeof row.item_id === "string" ? row.item_id : null,
      productName: String(row.product_name),
      normalizedProduct: String(row.normalized_product),
      unitPricePaise: Number(row.unit_price_paise),
      unitLabel: String(row.unit_label),
      notes: String(row.notes ?? ""),
      recordedAt: new Date(String(row.recorded_at)).toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Customer Loyalty
// ---------------------------------------------------------------------------

function mapLoyaltyReward(row: Record<string, unknown>): LoyaltyReward {
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description ?? ""),
    pointsCost: Number(row.points_cost),
    discountPaise: Number(row.discount_paise),
    minOrderPaise: Number(row.min_order_paise ?? 0),
    active: Boolean(row.active),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

/** Public rewards; balances require an Auth-verified phone and matching receipt. */
export async function getPublicLoyaltyStatus(
  shopSlug: string,
  capability: string | null,
  verifiedPhone: string | null = null,
): Promise<PublicLoyaltyStatus | null> {
  const shop = await resolvePublicShopId(shopSlug);
  if (!shop) return null;

  if (!shop.loyaltyEnabled) {
    return {
      loyaltyEnabled: false,
      pointsPer100Inr: 0,
      pointValuePaise: 0,
      pointsBalance: 0,
      rewards: [],
    };
  }

  const client = createServiceClient();

  if (capability && verifiedPhone) {
    const { data, error } = await client.rpc("loyalty_status_by_capability", {
      p_shop_slug: shopSlug,
      p_capability: capability,
      p_verified_phone: verifiedPhone,
    });
    if (error) throw error;
    if (!isRecord(data)) return null;

    const rewards = Array.isArray(data.rewards) ? data.rewards : [];
    return {
      loyaltyEnabled: Boolean(data.loyaltyEnabled),
      pointsPer100Inr: Number(data.pointsPer100Inr ?? 0),
      pointValuePaise: Number(data.pointValuePaise ?? 0),
      pointsBalance: Number(data.pointsBalance ?? 0),
      rewards: rewards
        .filter(isRecord)
        .map((reward) => mapLoyaltyReward(reward)),
    };
  }

  const { data: rewardsData, error: rewardsError } = await client
    .from("loyalty_rewards")
    .select(
      "id,title,description,points_cost,discount_paise,min_order_paise,active,created_at",
    )
    .eq("shop_id", shop.id)
    .eq("active", true)
    .order("points_cost", { ascending: true });
  if (rewardsError) throw rewardsError;

  return {
    loyaltyEnabled: shop.loyaltyEnabled,
    pointsPer100Inr: shop.pointsPer100Inr,
    pointValuePaise: shop.pointValuePaise,
    pointsBalance: 0,
    rewards: (rewardsData ?? []).map((r) =>
      mapLoyaltyReward(r as Record<string, unknown>),
    ),
  };
}

export async function createLoyaltyReward(
  shopSlug: string,
  ownerUserId: string,
  input: LoyaltyRewardInput,
): Promise<LoyaltyReward | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("loyalty_rewards")
    .insert({
      shop_id: shopId,
      title: input.title,
      description: input.description,
      points_cost: input.pointsCost,
      discount_paise: input.discountPaise,
      min_order_paise: input.minOrderPaise,
      active: true,
    })
    .select(
      "id,title,description,points_cost,discount_paise,min_order_paise,active,created_at",
    )
    .single();
  if (error) throw error;
  return mapLoyaltyReward(data as Record<string, unknown>);
}

export async function toggleLoyaltyReward(
  shopSlug: string,
  ownerUserId: string,
  rewardId: string,
  active: boolean,
): Promise<LoyaltyReward | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("loyalty_rewards")
    .update({ active })
    .eq("shop_id", shopId)
    .eq("id", rewardId)
    .select(
      "id,title,description,points_cost,discount_paise,min_order_paise,active,created_at",
    )
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return mapLoyaltyReward(data as Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// Full Shop Intelligence Read & AI Coach Snapshot Persistence
// ---------------------------------------------------------------------------

async function fetchLoyaltySummary(
  shopId: string,
  biSettings: BiSettings,
): Promise<SellerLoyaltySummary> {
  const client = createServiceClient();
  const [accountsRes, rewardsRes, txRes] = await Promise.all([
    client
      .from("customer_loyalty_accounts")
      .select(
        "id,customer_phone,buyer_name,flat_number,points_balance,lifetime_earned,lifetime_redeemed,updated_at",
      )
      .eq("shop_id", shopId)
      .order("points_balance", { ascending: false })
      .limit(100),
    client
      .from("loyalty_rewards")
      .select(
        "id,title,description,points_cost,discount_paise,min_order_paise,active,created_at",
      )
      .eq("shop_id", shopId)
      .order("points_cost", { ascending: true }),
    client
      .from("loyalty_transactions")
      .select("id,account_id,order_id,delta_points,reason,created_at")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  if (accountsRes.error) throw accountsRes.error;
  if (rewardsRes.error) throw rewardsRes.error;
  if (txRes.error) throw txRes.error;

  const accounts: LoyaltyAccount[] = (accountsRes.data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      customerPhone: String(r.customer_phone),
      buyerName: String(r.buyer_name ?? ""),
      flatNumber: String(r.flat_number ?? ""),
      pointsBalance: Number(r.points_balance ?? 0),
      lifetimeEarned: Number(r.lifetime_earned ?? 0),
      lifetimeRedeemed: Number(r.lifetime_redeemed ?? 0),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    };
  });

  const accountMetaById = new Map(
    accounts.map((acct) => [
      acct.id,
      { customerPhone: acct.customerPhone, buyerName: acct.buyerName },
    ]),
  );

  const missingAccountIds = Array.from(
    new Set(
      (txRes.data ?? [])
        .map((row) => String((row as Record<string, unknown>).account_id))
        .filter((id) => !accountMetaById.has(id)),
    ),
  );

  if (missingAccountIds.length > 0) {
    const { data: missingRows, error: missingError } = await client
      .from("customer_loyalty_accounts")
      .select("id,customer_phone,buyer_name")
      .eq("shop_id", shopId)
      .in("id", missingAccountIds);
    if (missingError) throw missingError;
    for (const row of (missingRows ?? []) as Array<Record<string, unknown>>) {
      accountMetaById.set(String(row.id), {
        customerPhone: String(row.customer_phone ?? ""),
        buyerName: String(row.buyer_name ?? ""),
      });
    }
  }

  const rewards = (rewardsRes.data ?? []).map((row) =>
    mapLoyaltyReward(row as Record<string, unknown>),
  );

  const transactions: LoyaltyTransaction[] = (txRes.data ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    const acct = accountMetaById.get(String(r.account_id));
    return {
      id: String(r.id),
      accountId: String(r.account_id),
      customerPhone: acct?.customerPhone ?? "",
      buyerName: acct?.buyerName ?? "Customer",
      orderId: typeof r.order_id === "string" ? r.order_id : null,
      deltaPoints: Number(r.delta_points),
      reason: String(r.reason),
      createdAt: new Date(String(r.created_at)).toISOString(),
    };
  });

  let totalPointsOutstanding = accounts.reduce(
    (sum, acct) => sum + acct.pointsBalance,
    0,
  );
  if (accounts.length === 100) {
    const { data: allBalances, error: balanceError } = await client
      .from("customer_loyalty_accounts")
      .select("points_balance")
      .eq("shop_id", shopId)
      .limit(10_000);
    if (balanceError) throw balanceError;
    totalPointsOutstanding = (allBalances ?? []).reduce(
      (sum, row) =>
        sum + Number((row as Record<string, unknown>).points_balance ?? 0),
      0,
    );
  }

  return {
    settings: {
      loyaltyEnabled: biSettings.loyaltyEnabled,
      loyaltyPointsPer100Inr: biSettings.loyaltyPointsPer100Inr,
      loyaltyPointValuePaise: biSettings.loyaltyPointValuePaise,
    },
    totalPointsOutstanding,
    accounts,
    rewards,
    transactions,
  };
}

export async function saveCoachSnapshot(
  shopSlug: string,
  ownerUserId: string,
  snapshot: {
    source: "adaption_ai" | "rule_based";
    payload: AiCoachSnapshot["payload"];
    aiUnavailableReason?: string;
  },
): Promise<AiCoachSnapshot | null> {
  const shopId = await resolveOwnedShopId(shopSlug, ownerUserId);
  if (!shopId) return null;

  const client = createServiceClient();
  const { data, error } = await client
    .from("ai_coach_snapshots")
    .insert({
      shop_id: shopId,
      source: snapshot.source,
      ai_unavailable_reason: snapshot.aiUnavailableReason ?? null,
      payload: snapshot.payload,
    })
    .select("id,source,ai_unavailable_reason,payload,created_at")
    .single();
  if (error) throw error;
  const row = data as Record<string, unknown>;
  const reason =
    typeof row.ai_unavailable_reason === "string" &&
    row.ai_unavailable_reason.length > 0
      ? row.ai_unavailable_reason
      : undefined;
  return {
    id: String(row.id),
    source: row.source as "adaption_ai" | "rule_based",
    createdAt: new Date(String(row.created_at)).toISOString(),
    ...(reason ? { aiUnavailableReason: reason } : {}),
    payload: snapshot.payload,
  };
}

export async function getSellerIntelligence(
  shopSlug: string,
  ownerUserId: string,
): Promise<{ menu: ShopMenu; intelligence: SellerIntelligencePayload } | null> {
  const client = createServiceClient();
  const { data: shopRow, error: shopError } = await client
    .from("shops")
    .select(
      "id,min_profit_margin_bps,retention_inactive_days,loyalty_enabled,loyalty_points_per_100_inr,loyalty_point_value_paise",
    )
    .eq("slug", shopSlug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopRow) || typeof shopRow.id !== "string") return null;

  const shopId = shopRow.id;
  const biSettings: BiSettings = {
    minProfitMarginBps: Number(shopRow.min_profit_margin_bps ?? 1500),
    retentionInactiveDays: Number(shopRow.retention_inactive_days ?? 14),
    loyaltyEnabled: Boolean(shopRow.loyalty_enabled ?? true),
    loyaltyPointsPer100Inr: Number(shopRow.loyalty_points_per_100_inr ?? 5),
    loyaltyPointValuePaise: Number(shopRow.loyalty_point_value_paise ?? 100),
  };

  const [
    menu,
    ordersRes,
    expensesRes,
    demandRes,
    suppliersRes,
    supplierPricesRes,
    loyalty,
    coachRes,
  ] = await Promise.all([
    getOwnedMenu(shopSlug, ownerUserId),
    client
      .from("orders")
      .select(
        "id,total_paise,buyer_name,flat_number,payment_method,status,payment_status,created_at,fulfillment_type,pickup_slot,buyer_note,buyer_phone,loyalty_points_redeemed,loyalty_discount_paise,loyalty_points_earned",
      )
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(BI_HISTORY_ORDER_LIMIT),
    client
      .from("shop_expenses")
      .select("id,title,category,amount_paise,incurred_on,notes,created_at")
      .eq("shop_id", shopId)
      .order("incurred_on", { ascending: false })
      .limit(200),
    client
      .from("demand_requests")
      .select("id,item_name,normalized_name,buyer_note,buyer_phone,status,created_at")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(200),
    client
      .from("suppliers")
      .select("id,name,phone,notes,created_at")
      .eq("shop_id", shopId)
      .order("name", { ascending: true }),
    client
      .from("supplier_prices")
      .select(
        "id,supplier_id,item_id,product_name,normalized_product,unit_price_paise,unit_label,notes,recorded_at",
      )
      .eq("shop_id", shopId)
      .order("recorded_at", { ascending: false })
      .limit(300),
    fetchLoyaltySummary(shopId, biSettings),
    client
      .from("ai_coach_snapshots")
      .select("id,source,ai_unavailable_reason,payload,created_at")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!menu) return null;
  if (ordersRes.error) throw ordersRes.error;
  if (expensesRes.error) throw expensesRes.error;
  if (demandRes.error) throw demandRes.error;
  if (suppliersRes.error) throw suppliersRes.error;
  if (supplierPricesRes.error) throw supplierPricesRes.error;
  if (coachRes.error) throw coachRes.error;

  const rawOrders = (ordersRes.data ?? []) as Array<Record<string, unknown>>;
  const orderIds = rawOrders.map((o) => String(o.id));
  const linesByOrder = new Map<string, SellerOrder["lines"]>();

  if (orderIds.length > 0) {
    const ORDER_LINE_BATCH_SIZE = 100;
    const batches: string[][] = [];
    for (let i = 0; i < orderIds.length; i += ORDER_LINE_BATCH_SIZE) {
      batches.push(orderIds.slice(i, i + ORDER_LINE_BATCH_SIZE));
    }

    const batchResults = await Promise.all(
      batches.map(async (batch) => {
        const { data: lineData, error: lineError } = await client
          .from("order_lines")
          .select(
            "order_id,item_id,name,quantity,unit_price_paise,unit_cost_paise",
          )
          .in("order_id", batch);
        if (lineError) throw lineError;
        return (lineData ?? []) as Array<Record<string, unknown>>;
      }),
    );

    for (const lineRows of batchResults) {
      for (const row of lineRows) {
        const orderId = String(row.order_id);
        const list = linesByOrder.get(orderId) ?? [];
        list.push({
          itemId: String(row.item_id),
          name: String(row.name),
          quantity: Number(row.quantity),
          unitPricePaise: Number(row.unit_price_paise),
          ...(typeof row.unit_cost_paise === "number"
            ? { unitCostPaise: row.unit_cost_paise }
            : {}),
        });
        linesByOrder.set(orderId, list);
      }
    }
  }

  const orders: SellerOrder[] = rawOrders.map((o) => ({
    orderId: String(o.id),
    totalPaise: Number(o.total_paise),
    lines: linesByOrder.get(String(o.id)) ?? [],
    status: o.status as SellerOrder["status"],
    paymentMethod: o.payment_method as SellerOrder["paymentMethod"],
    paymentStatus: o.payment_status as SellerOrder["paymentStatus"],
    buyerName: String(o.buyer_name),
    flatNumber: String(o.flat_number),
    createdAt: new Date(String(o.created_at)).toISOString(),
    ...(typeof o.buyer_phone === "string" && o.buyer_phone.length > 0
      ? { buyerPhone: o.buyer_phone }
      : {}),
    ...(typeof o.loyalty_points_redeemed === "number" &&
    o.loyalty_points_redeemed > 0
      ? { loyaltyPointsRedeemed: o.loyalty_points_redeemed }
      : {}),
    ...(typeof o.loyalty_discount_paise === "number" &&
    o.loyalty_discount_paise > 0
      ? { loyaltyDiscountPaise: o.loyalty_discount_paise }
      : {}),
    ...(typeof o.loyalty_points_earned === "number" &&
    o.loyalty_points_earned > 0
      ? { loyaltyPointsEarned: o.loyalty_points_earned }
      : {}),
  }));

  const suppliers = (suppliersRes.data ?? []).map((row) =>
    mapSupplierRow(row as Record<string, unknown>),
  );
  const supplierNameById = new Map(suppliers.map((s) => [s.id, s.name]));

  const supplierPrices: SupplierPriceEntry[] = (
    supplierPricesRes.data ?? []
  ).map((row) => {
    const r = row as Record<string, unknown>;
    const supplierId = String(r.supplier_id);
    return {
      id: String(r.id),
      supplierId,
      supplierName: supplierNameById.get(supplierId) ?? "Supplier",
      itemId: typeof r.item_id === "string" ? r.item_id : null,
      productName: String(r.product_name),
      normalizedProduct: String(r.normalized_product),
      unitPricePaise: Number(r.unit_price_paise),
      unitLabel: String(r.unit_label ?? "unit"),
      notes: String(r.notes ?? ""),
      recordedAt: new Date(String(r.recorded_at)).toISOString(),
    };
  });

  let coach: AiCoachSnapshot | null = null;
  if (isRecord(coachRes.data)) {
    const parsedCoach = parseAiCoachSuggestion(coachRes.data.payload);
    if (parsedCoach.ok) {
      const reason =
        typeof coachRes.data.ai_unavailable_reason === "string" &&
        coachRes.data.ai_unavailable_reason.length > 0
          ? coachRes.data.ai_unavailable_reason
          : undefined;
      coach = {
        id: String(coachRes.data.id),
        source:
          coachRes.data.source === "adaption_ai"
            ? "adaption_ai"
            : "rule_based",
        createdAt: new Date(String(coachRes.data.created_at)).toISOString(),
        ...(reason ? { aiUnavailableReason: reason } : {}),
        payload: parsedCoach.value,
      };
    }
  }

  const intelligence = computeSellerIntelligence({
    items: menu.items,
    orders,
    expenses: (expensesRes.data ?? []).map((row) =>
      mapExpenseRow(row as Record<string, unknown>),
    ),
    demandRequests: (demandRes.data ?? []).map((row) =>
      mapDemandRow(row as Record<string, unknown>),
    ),
    suppliers,
    supplierPrices,
    loyalty,
    biSettings,
    coach,
  });

  return { menu, intelligence };
}
