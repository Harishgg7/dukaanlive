import "server-only";

import type {
  CartLine,
  DietaryTag,
  FulfillmentType,
  MenuChange,
  MenuTemplate,
  MenuTemplateItem,
  OrderLine,
  OrderStatusSnapshot,
  PaymentMethod,
  PaymentStatus,
  SellerOrder,
  SellerShop,
  ShopItem,
  ShopMenu,
  ShopSettings,
  ShopSettingsUpdate,
} from "@/lib/contracts";
import { isOrderStatus, parseOrderStatusSnapshot } from "@/lib/orderStatus";
import { createServiceClient } from "@/lib/supabase/service";
import { isUuid } from "@/lib/validation";

/**
 * Server-only database access through the service client.
 *
 * Reads use PostgREST selects and security-definer JSON projections scoped to a
 * shop. Every mutation goes through a Postgres function (RPC) that takes a
 * per-shop advisory lock and re-checks ownership, revision and stock inside the
 * transaction.
 */

type OrderRow = {
  id: string;
  total_paise: number;
  buyer_name: string;
  flat_number: string;
  payment_method: PaymentMethod;
  status: SellerOrder["status"];
  payment_status: PaymentStatus;
  created_at: string;
  fulfillment_type?: FulfillmentType;
  pickup_slot?: string;
  buyer_note?: string;
  buyer_phone?: string;
  loyalty_points_redeemed?: number;
  loyalty_discount_paise?: number;
  loyalty_points_earned?: number;
};

type LineRow = {
  order_id: string;
  item_id: string;
  name: string;
  quantity: number;
  unit_price_paise: number;
  unit_cost_paise?: number | null;
};

type TemplateRow = {
  id: string;
  name: string;
  items_snapshot: unknown;
  created_at: string;
};

const ORDER_COLUMNS =
  "id,total_paise,buyer_name,flat_number,payment_method,status,payment_status,created_at,fulfillment_type,pickup_slot,buyer_note,buyer_phone,loyalty_points_redeemed,loyalty_discount_paise,loyalty_points_earned";
const LINE_COLUMNS = "order_id,item_id,name,quantity,unit_price_paise,unit_cost_paise";
const TEMPLATE_COLUMNS = "id,name,items_snapshot,created_at";
const SELLER_ORDER_LIMIT = 50;

type ServiceClient = ReturnType<typeof createServiceClient>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDietary(value: unknown): value is DietaryTag {
  return value === "veg" || value === "egg" || value === "non_veg";
}

function isFulfillment(value: unknown): value is FulfillmentType {
  return value === "delivery" || value === "pickup";
}

function toOrderLine(row: LineRow): OrderLine {
  const line: OrderLine = {
    itemId: row.item_id,
    name: row.name,
    quantity: row.quantity,
    unitPricePaise: row.unit_price_paise,
  };
  if (typeof row.unit_cost_paise === "number") {
    line.unitCostPaise = row.unit_cost_paise;
  }
  return line;
}

function toSellerOrder(row: OrderRow, lines: LineRow[]): SellerOrder {
  const order: SellerOrder = {
    orderId: row.id,
    totalPaise: row.total_paise,
    lines: lines.map(toOrderLine),
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    buyerName: row.buyer_name,
    flatNumber: row.flat_number,
    createdAt: new Date(row.created_at).toISOString(),
  };

  if (isFulfillment(row.fulfillment_type)) {
    order.fulfillmentType = row.fulfillment_type;
  }
  if (typeof row.pickup_slot === "string" && row.pickup_slot.length > 0) {
    order.pickupSlot = row.pickup_slot;
  }
  if (typeof row.buyer_note === "string" && row.buyer_note.length > 0) {
    order.buyerNote = row.buyer_note;
  }
  if (typeof row.buyer_phone === "string" && row.buyer_phone.length > 0) {
    order.buyerPhone = row.buyer_phone;
  }
  if (typeof row.loyalty_points_redeemed === "number" && row.loyalty_points_redeemed > 0) {
    order.loyaltyPointsRedeemed = row.loyalty_points_redeemed;
  }
  if (typeof row.loyalty_discount_paise === "number" && row.loyalty_discount_paise > 0) {
    order.loyaltyDiscountPaise = row.loyalty_discount_paise;
  }
  if (typeof row.loyalty_points_earned === "number" && row.loyalty_points_earned > 0) {
    order.loyaltyPointsEarned = row.loyalty_points_earned;
  }

  return order;
}

function parseLines(value: unknown): OrderLine[] | null {
  if (!Array.isArray(value)) return null;
  const lines: OrderLine[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.itemId !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.quantity !== "number" ||
      typeof entry.unitPricePaise !== "number"
    ) {
      return null;
    }
    const line: OrderLine = {
      itemId: entry.itemId,
      name: entry.name,
      quantity: entry.quantity,
      unitPricePaise: entry.unitPricePaise,
    };
    if (
      typeof entry.unitCostPaise === "number" &&
      Number.isInteger(entry.unitCostPaise) &&
      entry.unitCostPaise >= 0
    ) {
      line.unitCostPaise = entry.unitCostPaise;
    }
    lines.push(line);
  }
  return lines;
}

function parseTemplateItems(value: unknown): MenuTemplateItem[] {
  if (!Array.isArray(value)) return [];
  const items: MenuTemplateItem[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.itemId !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.pricePaise !== "number" ||
      typeof entry.stock !== "number" ||
      typeof entry.soldOut !== "boolean"
    ) {
      continue;
    }
    const item: MenuTemplateItem = {
      itemId: entry.itemId,
      name: entry.name,
      pricePaise: entry.pricePaise,
      stock: entry.stock,
      soldOut: entry.soldOut,
    };
    if (typeof entry.category === "string" && entry.category.length > 0) {
      item.category = entry.category;
    }
    if (isDietary(entry.dietary)) {
      item.dietary = entry.dietary;
    }
    items.push(item);
  }
  return items;
}

function parseMenuTemplateRow(row: TemplateRow): MenuTemplate {
  return {
    id: row.id,
    name: row.name,
    itemsSnapshot: parseTemplateItems(row.items_snapshot),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function parseMenuTemplateJson(
  value: unknown,
  errorCode = "invalid_template_result",
): MenuTemplate {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.createdAt !== "string"
  ) {
    throw new Error(errorCode);
  }
  return {
    id: value.id,
    name: value.name,
    itemsSnapshot: parseTemplateItems(value.itemsSnapshot),
    createdAt: value.createdAt,
  };
}

function parseShopSettingsJson(
  value: unknown,
  errorCode = "invalid_settings_result",
): ShopSettings {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    typeof value.phone !== "string" ||
    (value.upiId !== null && typeof value.upiId !== "string") ||
    typeof value.isOpen !== "boolean" ||
    typeof value.pausedReason !== "string" ||
    typeof value.orderHours !== "string"
  ) {
    throw new Error(errorCode);
  }
  return {
    name: value.name,
    phone: value.phone,
    upiId: value.upiId,
    isOpen: value.isOpen,
    pausedReason: value.pausedReason,
    orderHours: value.orderHours,
  };
}

/**
 * Strict read of the ShopMenu JSON returned by `menu_json`, `menu_json_v2`,
 * `publish_menu`, `publish_menu_v2` and `update_shop_items_catalog`.
 * Never includes private shop settings (`phone` or `upiId`).
 */
function parseMenuJson(value: unknown, errorCode = "invalid_menu_result"): ShopMenu {
  if (
    !isRecord(value) ||
    typeof value.slug !== "string" ||
    typeof value.name !== "string" ||
    typeof value.revision !== "number" ||
    !Array.isArray(value.items)
  ) {
    throw new Error(errorCode);
  }

  const items: ShopItem[] = [];
  for (const entry of value.items) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.description !== "string" ||
      typeof entry.pricePaise !== "number" ||
      typeof entry.stock !== "number" ||
      typeof entry.soldOut !== "boolean"
    ) {
      throw new Error(errorCode);
    }

    const item: ShopItem = {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      pricePaise: entry.pricePaise,
      stock: entry.stock,
      soldOut: entry.soldOut,
    };

    if (typeof entry.category === "string") item.category = entry.category;
    if (isDietary(entry.dietary)) item.dietary = entry.dietary;
    if (typeof entry.imageUrl === "string") item.imageUrl = entry.imageUrl;
    if (typeof entry.archived === "boolean") item.archived = entry.archived;
    if (typeof entry.position === "number") item.position = entry.position;
    if (typeof entry.costPricePaise === "number") item.costPricePaise = entry.costPricePaise;
    if (typeof entry.minMarginBps === "number") item.minMarginBps = entry.minMarginBps;
    if (typeof entry.createdAt === "string") item.createdAt = entry.createdAt;
    if (typeof entry.lastRestockedAt === "string") item.lastRestockedAt = entry.lastRestockedAt;

    items.push(item);
  }

  const menu: ShopMenu = {
    slug: value.slug,
    name: value.name,
    revision: value.revision,
    items,
  };

  if (typeof value.isOpen === "boolean") menu.isOpen = value.isOpen;
  if (typeof value.pausedReason === "string") menu.pausedReason = value.pausedReason;
  if (typeof value.orderHours === "string") menu.orderHours = value.orderHours;
  if (Array.isArray(value.categories)) {
    menu.categories = value.categories.filter(
      (cat): cat is string => typeof cat === "string",
    );
  }

  return menu;
}

/**
 * Fresh public menu for one shop, or null when the slug is unknown.
 * Uses `menu_json_v2(id, false)` so archived items are hidden and `phone` /
 * `upiId` are never returned.
 */
export async function getPublicMenu(slug: string): Promise<ShopMenu | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopData) || typeof shopData.id !== "string") return null;

  const { data: menuData, error: menuError } = await client.rpc("menu_json_v2", {
    p_shop_id: shopData.id,
    p_include_archived: false,
  });
  if (menuError) throw menuError;
  if (!menuData) return null;

  return parseMenuJson(menuData, "invalid_menu_result");
}

/** Alias kept for callers referencing `getPublicShopMenu`. */
export const getPublicShopMenu = getPublicMenu;

/** Menu for a shop only when the signed-in user owns it (includes archived items). */
export async function getOwnedMenu(
  slug: string,
  ownerUserId: string,
): Promise<ShopMenu | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("slug", slug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopData) || typeof shopData.id !== "string") return null;

  const { data: menuData, error: menuError } = await client.rpc("menu_json_v2", {
    p_shop_id: shopData.id,
    p_include_archived: true,
  });
  if (menuError) throw menuError;
  if (!menuData) return null;

  return parseMenuJson(menuData, "invalid_menu_result");
}

/** Seller-only shop settings for a shop owned by the signed-in user. */
export async function getOwnedShopSettings(
  slug: string,
  ownerUserId: string,
): Promise<ShopSettings | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("slug", slug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopData) || typeof shopData.id !== "string") return null;

  const { data: settingsData, error: settingsError } = await client.rpc(
    "seller_shop_settings_json",
    { p_shop_id: shopData.id },
  );
  if (settingsError) throw settingsError;
  if (!settingsData) return null;

  return parseShopSettingsJson(settingsData, "invalid_settings_result");
}

async function fetchTemplatesForShopId(shopId: string): Promise<MenuTemplate[]> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("menu_templates")
    .select(TEMPLATE_COLUMNS)
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as TemplateRow[]).map(parseMenuTemplateRow);
}

/**
 * First shop owned by the signed-in seller, with its menu (including archived
 * items), recent orders, settings, and saved templates.
 * Other shops are never readable through this function.
 */
export async function getSellerShop(userId: string): Promise<SellerShop | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopData) || typeof shopData.id !== "string") return null;

  const shopId = shopData.id;

  const [menuResult, settingsResult, ordersResult, templates] = await Promise.all([
    client.rpc("menu_json_v2", {
      p_shop_id: shopId,
      p_include_archived: true,
    }),
    client.rpc("seller_shop_settings_json", {
      p_shop_id: shopId,
    }),
    client
      .from("orders")
      .select(ORDER_COLUMNS)
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(SELLER_ORDER_LIMIT),
    fetchTemplatesForShopId(shopId),
  ]);

  if (menuResult.error) throw menuResult.error;
  if (settingsResult.error) throw settingsResult.error;
  if (ordersResult.error) throw ordersResult.error;

  const menu = parseMenuJson(menuResult.data, "invalid_menu_result");
  const settings = parseShopSettingsJson(settingsResult.data, "invalid_settings_result");
  const orders = (ordersResult.data ?? []) as OrderRow[];
  const linesByOrder = await fetchOrderLinesByOrderId(client, orders);

  return {
    menu,
    orders: orders.map((order) =>
      toSellerOrder(
        order,
        (linesByOrder.get(order.id) ?? []).sort((a, b) =>
          a.item_id.localeCompare(b.item_id),
        ),
      ),
    ),
    settings,
    templates,
  };
}

async function fetchOrderLinesByOrderId(
  client: ServiceClient,
  orders: OrderRow[],
): Promise<Map<string, LineRow[]>> {
  const linesByOrder = new Map<string, LineRow[]>();

  if (orders.length > 0) {
    const { data: lineData, error: lineError } = await client
      .from("order_lines")
      .select(LINE_COLUMNS)
      .in(
        "order_id",
        orders.map((order) => order.id),
      );
    if (lineError) throw lineError;

    for (const line of (lineData ?? []) as LineRow[]) {
      const existing = linesByOrder.get(line.order_id);
      if (existing) {
        existing.push(line);
      } else {
        linesByOrder.set(line.order_id, [line]);
      }
    }
  }

  return linesByOrder;
}

/** Recent orders for one shop, newest first. Never spans shops. */
async function readSellerOrders(
  client: ServiceClient,
  shopId: string,
): Promise<SellerOrder[]> {
  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false })
    .limit(SELLER_ORDER_LIMIT);
  if (orderError) throw orderError;

  const orders = (orderData ?? []) as OrderRow[];
  const linesByOrder = await fetchOrderLinesByOrderId(client, orders);

  return orders.map((order) =>
    toSellerOrder(
      order,
      (linesByOrder.get(order.id) ?? []).sort((a, b) =>
        a.item_id.localeCompare(b.item_id),
      ),
    ),
  );
}

/**
 * Orders for the first shop owned by the signed-in seller, or null when the
 * account has no shop yet.
 *
 * This is the only read the Orders tab polling uses, so a background refresh
 * can never touch the menu or an unsaved draft.
 */
export async function getSellerOrders(
  userId: string,
): Promise<SellerOrder[] | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!shopData) return null;

  return readSellerOrders(client, (shopData as { id: string }).id);
}

/** Slug of the first shop owned by the signed-in seller, or null. */
export async function getSellerShopSlug(userId: string): Promise<string | null> {
  const client = createServiceClient();
  const { data, error } = await client
    .from("shops")
    .select("slug")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!isRecord(data) || typeof data.slug !== "string") return null;
  return data.slug;
}

export type CreateShopOutcome =
  | { status: "created"; slug: string }
  | { status: "existing"; slug: string }
  | { status: "slug_taken" }
  | { status: "invalid"; error: string };

/**
 * Creates the seller's first shop through the service-only RPC.
 * A repeat submit returns the shop that already exists instead of a second one.
 */
export async function createShopForOwner(input: {
  ownerUserId: string;
  name: string;
  slug: string;
  phone: string;
}): Promise<CreateShopOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("create_shop", {
    p_owner_user_id: input.ownerUserId,
    p_name: input.name,
    p_slug: input.slug,
    p_phone: input.phone,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_shop_result");

  if (typeof data.error === "string") {
    return { status: "invalid", error: data.error };
  }
  if (data.status === "slug_taken") return { status: "slug_taken" };
  if (typeof data.slug !== "string") throw new Error("invalid_shop_result");
  if (data.status === "existing") return { status: "existing", slug: data.slug };
  if (data.status === "created") return { status: "created", slug: data.slug };
  throw new Error("invalid_shop_result");
}

export type AddItemOutcome =
  | { status: "ok"; itemId: string; menu: ShopMenu }
  | { status: "not_found" }
  | { status: "invalid"; error: string };

/** Adds a product to an owned shop through the service-only `add_shop_item_v2` RPC. */
export async function addShopItem(input: {
  shopSlug: string;
  ownerUserId: string;
  name: string;
  description: string;
  pricePaise: number;
  stock: number;
  category?: string;
  dietary?: DietaryTag;
  imageUrl?: string;
  costPricePaise?: number;
}): Promise<AddItemOutcome> {
  const client = createServiceClient();
  const { data, error } =
    input.costPricePaise !== undefined
      ? await client.rpc("add_shop_item_v3", {
          p_shop_slug: input.shopSlug,
          p_owner_user_id: input.ownerUserId,
          p_name: input.name,
          p_description: input.description,
          p_price_paise: input.pricePaise,
          p_stock: input.stock,
          p_category: input.category ?? "",
          p_dietary: input.dietary ?? "veg",
          p_image_url: input.imageUrl ?? "",
          p_cost_price_paise: input.costPricePaise,
        })
      : await client.rpc("add_shop_item_v2", {
          p_shop_slug: input.shopSlug,
          p_owner_user_id: input.ownerUserId,
          p_name: input.name,
          p_description: input.description,
          p_price_paise: input.pricePaise,
          p_stock: input.stock,
          p_category: input.category ?? "",
          p_dietary: input.dietary ?? "veg",
          p_image_url: input.imageUrl ?? "",
        });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_item_result");

  if (typeof data.error === "string") {
    return data.error === "not_found"
      ? { status: "not_found" }
      : { status: "invalid", error: data.error };
  }
  if (typeof data.itemId !== "string") throw new Error("invalid_item_result");

  return {
    status: "ok",
    itemId: data.itemId,
    menu: parseMenuJson(data.menu, "invalid_item_result"),
  };
}

export type CheckoutOutcome =
  | {
      status: "ok";
      orderId: string;
      totalPaise: number;
      lines: OrderLine[];
      shopName: string;
      shopPhone: string;
      fulfillmentType?: FulfillmentType;
      pickupSlot?: string;
      buyerNote?: string;
      loyaltyPointsRedeemed?: number;
      loyaltyDiscountPaise?: number;
      /** Server-generated capability for the buyer's private status link. */
      statusCapability: string;
      replayed: boolean;
    }
  | { status: "not_found" }
  | { status: "validation" }
  | { status: "unknown_item" }
  | { status: "insufficient_stock"; itemId: string | null }
  | { status: "idempotency_conflict" }
  | { status: "shop_closed"; pausedReason?: string }
  | {
      status: "loyalty_error";
      code:
        | "loyalty_disabled"
        | "loyalty_phone_required"
        | "insufficient_loyalty_points"
        | "loyalty_reward_invalid"
        | "loyalty_min_order_not_met"
        | "loyalty_phone_verification_required"
        | "loyalty_capability_required"
        | "loyalty_capability_invalid";
    };

export type CheckoutInput = {
  shopSlug: string;
  idempotencyKey: string;
  requestHash: string;
  items: CartLine[];
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod;
  fulfillmentType?: FulfillmentType;
  pickupSlot?: string;
  buyerNote?: string;
  buyerPhone?: string;
  loyaltyRewardId?: string;
  redeemPoints?: number;
  /** Receipt capability proving ownership of `buyerPhone`'s points. */
  loyaltyCapability?: string;
  verifiedPhone?: string | null;
};

export async function checkoutOrder(input: CheckoutInput): Promise<CheckoutOutcome> {
  const client = createServiceClient();
  const usesLoyalty =
    Boolean(input.loyaltyRewardId) || (input.redeemPoints ?? 0) > 0;
  const { data, error } = usesLoyalty
    ? await client.rpc("checkout_order_v4", {
        p_shop_slug: input.shopSlug,
        p_idempotency_key: input.idempotencyKey,
        p_request_hash: input.requestHash,
        p_items: input.items,
        p_buyer_name: input.buyerName,
        p_flat_number: input.flatNumber,
        p_payment_method: input.paymentMethod,
        p_fulfillment_type: input.fulfillmentType ?? "delivery",
        p_pickup_slot: input.pickupSlot ?? "",
        p_buyer_note: input.buyerNote ?? "",
        p_buyer_phone: input.buyerPhone ?? "",
        p_loyalty_reward_id: input.loyaltyRewardId ?? null,
        p_redeem_points: input.redeemPoints ?? 0,
        p_loyalty_capability: input.loyaltyCapability ?? null,
        p_verified_phone: input.verifiedPhone ?? null,
      })
    : await client.rpc("checkout_order_v2", {
        p_shop_slug: input.shopSlug,
        p_idempotency_key: input.idempotencyKey,
        p_request_hash: input.requestHash,
        p_items: input.items,
        p_buyer_name: input.buyerName,
        p_flat_number: input.flatNumber,
        p_payment_method: input.paymentMethod,
        p_fulfillment_type: input.fulfillmentType ?? "delivery",
        p_pickup_slot: input.pickupSlot ?? "",
        p_buyer_note: input.buyerNote ?? "",
        p_buyer_phone: input.buyerPhone ?? "",
      });
  if (error) throw error;

  if (!isRecord(data)) throw new Error("invalid_checkout_result");

  if (typeof data.error === "string") {
    switch (data.error) {
      case "not_found":
        return { status: "not_found" };
      case "validation":
        return { status: "validation" };
      case "unknown_item":
        return { status: "unknown_item" };
      case "idempotency_conflict":
        return { status: "idempotency_conflict" };
      case "shop_paused":
      case "shop_closed":
        return {
          status: "shop_closed",
          pausedReason:
            typeof data.pausedReason === "string" ? data.pausedReason : undefined,
        };
      case "insufficient_stock":
        return {
          status: "insufficient_stock",
          itemId: typeof data.itemId === "string" ? data.itemId : null,
        };
      case "loyalty_disabled":
      case "loyalty_phone_required":
      case "insufficient_loyalty_points":
      case "loyalty_reward_invalid":
      case "loyalty_min_order_not_met":
      case "loyalty_phone_verification_required":
      case "loyalty_capability_required":
      case "loyalty_capability_invalid":
        return { status: "loyalty_error", code: data.error };
      default:
        throw new Error("unexpected_checkout_error");
    }
  }

  const order = data.order;
  if (
    !isRecord(order) ||
    typeof order.orderId !== "string" ||
    typeof order.totalPaise !== "number" ||
    !isUuid(order.statusCapability) ||
    typeof data.shopName !== "string" ||
    typeof data.shopPhone !== "string"
  ) {
    throw new Error("invalid_checkout_result");
  }

  const lines = parseLines(order.lines);
  if (!lines) throw new Error("invalid_checkout_result");

  const outcome: CheckoutOutcome = {
    status: "ok",
    orderId: order.orderId,
    totalPaise: order.totalPaise,
    lines,
    shopName: data.shopName,
    shopPhone: data.shopPhone,
    statusCapability: order.statusCapability,
    replayed: data.replayed === true,
  };

  if (isFulfillment(order.fulfillmentType)) {
    outcome.fulfillmentType = order.fulfillmentType;
  }
  if (typeof order.pickupSlot === "string" && order.pickupSlot.length > 0) {
    outcome.pickupSlot = order.pickupSlot;
  }
  if (typeof order.buyerNote === "string" && order.buyerNote.length > 0) {
    outcome.buyerNote = order.buyerNote;
  }
  if (
    typeof order.loyaltyPointsRedeemed === "number" &&
    order.loyaltyPointsRedeemed > 0
  ) {
    outcome.loyaltyPointsRedeemed = order.loyaltyPointsRedeemed;
  }
  if (
    typeof order.loyaltyDiscountPaise === "number" &&
    order.loyaltyDiscountPaise > 0
  ) {
    outcome.loyaltyDiscountPaise = order.loyaltyDiscountPaise;
  }

  return outcome;
}

/**
 * Buyer-facing status for one capability, or null when the capability matches
 * no order.
 *
 * The capability is the only accepted key: there is no lookup by order id, by
 * short id or by slug. The RPC is service-role only and returns no buyer
 * details.
 */
export async function getOrderStatusByCapability(
  capability: string,
): Promise<OrderStatusSnapshot | null> {
  if (!isUuid(capability)) return null;

  const client = createServiceClient();
  const { data, error } = await client.rpc("order_status_by_capability", {
    p_capability: capability,
  });
  if (error) throw error;
  if (data === null || data === undefined) return null;

  const snapshot = parseOrderStatusSnapshot(data);
  if (!snapshot) throw new Error("invalid_order_status_result");
  return snapshot;
}

export async function getOrderUpiPayment(capability: string) {
  if (!isUuid(capability)) return null;
  const client = createServiceClient();
  const { data, error } = await client.rpc("order_upi_payment_by_capability", {
    p_capability: capability,
  });
  if (error) throw error;
  if (!isRecord(data) || typeof data.upiId !== "string" ||
      typeof data.amountPaise !== "number" || !Number.isSafeInteger(data.amountPaise) ||
      data.amountPaise <= 0) {
    return null;
  }
  return { upiId: data.upiId, amountPaise: data.amountPaise };
}

export type OrderActionOutcome =
  | { status: "ok"; order: SellerOrder }
  | { status: "not_found" }
  | { status: "invalid_state" }
  | { status: "insufficient_stock"; itemId: string | null };

function parseOrderAction(data: unknown): OrderActionOutcome {
  if (!isRecord(data)) throw new Error("invalid_order_result");

  if (typeof data.error === "string") {
    switch (data.error) {
      case "not_found":
        return { status: "not_found" };
      case "invalid_state":
        return { status: "invalid_state" };
      case "insufficient_stock":
        return {
          status: "insufficient_stock",
          itemId: typeof data.itemId === "string" ? data.itemId : null,
        };
      case "validation":
        throw new Error("unexpected_order_validation");
      default:
        throw new Error("unexpected_order_error");
    }
  }

  const order = data.order;
  if (
    !isRecord(order) ||
    typeof order.orderId !== "string" ||
    typeof order.totalPaise !== "number" ||
    typeof order.buyerName !== "string" ||
    typeof order.flatNumber !== "string" ||
    typeof order.createdAt !== "string" ||
    (order.paymentMethod !== "upi" && order.paymentMethod !== "cod") ||
    (order.paymentStatus !== "unpaid" && order.paymentStatus !== "paid") ||
    (order.paymentStatus !== "unpaid" && order.paymentStatus !== "paid") ||
    !isOrderStatus(order.status)
  ) {
    throw new Error("invalid_order_result");
  }

  const lines = parseLines(order.lines);
  if (!lines) throw new Error("invalid_order_result");

  const parsedOrder: SellerOrder = {
    orderId: order.orderId,
    totalPaise: order.totalPaise,
    lines,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    buyerName: order.buyerName,
    flatNumber: order.flatNumber,
    createdAt: order.createdAt,
  };

  if (isFulfillment(order.fulfillmentType)) {
    parsedOrder.fulfillmentType = order.fulfillmentType;
  }
  if (typeof order.pickupSlot === "string" && order.pickupSlot.length > 0) {
    parsedOrder.pickupSlot = order.pickupSlot;
  }
  if (typeof order.buyerNote === "string" && order.buyerNote.length > 0) {
    parsedOrder.buyerNote = order.buyerNote;
  }
  if (typeof order.buyerPhone === "string" && order.buyerPhone.length > 0) {
    parsedOrder.buyerPhone = order.buyerPhone;
  }
  if (
    typeof order.loyaltyPointsRedeemed === "number" &&
    Number.isInteger(order.loyaltyPointsRedeemed) &&
    order.loyaltyPointsRedeemed > 0
  ) {
    parsedOrder.loyaltyPointsRedeemed = order.loyaltyPointsRedeemed;
  }
  if (
    typeof order.loyaltyDiscountPaise === "number" &&
    Number.isInteger(order.loyaltyDiscountPaise) &&
    order.loyaltyDiscountPaise > 0
  ) {
    parsedOrder.loyaltyDiscountPaise = order.loyaltyDiscountPaise;
  }
  if (
    typeof order.loyaltyPointsEarned === "number" &&
    Number.isInteger(order.loyaltyPointsEarned) &&
    order.loyaltyPointsEarned > 0
  ) {
    parsedOrder.loyaltyPointsEarned = order.loyaltyPointsEarned;
  }

  return { status: "ok", order: parsedOrder };
}

export async function confirmOrder(
  shopSlug: string,
  ownerUserId: string,
  orderId: string,
): Promise<OrderActionOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("confirm_order", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_order_id: orderId,
  });
  if (error) throw error;
  return parseOrderAction(data);
}

export async function rejectOrder(
  shopSlug: string,
  ownerUserId: string,
  orderId: string,
): Promise<OrderActionOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("reject_order", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_order_id: orderId,
  });
  if (error) throw error;
  return parseOrderAction(data);
}

export async function advanceOrderStatus(
  shopSlug: string,
  ownerUserId: string,
  orderId: string,
  targetStatus: "ready_for_pickup" | "completed",
): Promise<OrderActionOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("advance_order_status", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_order_id: orderId,
    p_target_status: targetStatus,
  });
  if (error) throw error;
  return parseOrderAction(data);
}

export async function setOrderPaymentStatus(
  shopSlug: string,
  ownerUserId: string,
  orderId: string,
  paymentStatus: PaymentStatus,
): Promise<OrderActionOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("set_order_payment_status", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_order_id: orderId,
    p_payment_status: paymentStatus,
  });
  if (error) throw error;
  return parseOrderAction(data);
}

export type PublishOutcome =
  | { status: "ok"; menu: ShopMenu }
  | { status: "not_found" }
  | { status: "stale_revision"; revision: number }
  | { status: "invalid"; error: string };

function parsePublishRpcResult(data: unknown): PublishOutcome {
  if (!isRecord(data)) throw new Error("invalid_publish_result");

  if (typeof data.error === "string") {
    switch (data.error) {
      case "not_found":
        return { status: "not_found" };
      case "stale_revision":
        return {
          status: "stale_revision",
          revision: typeof data.revision === "number" ? data.revision : 0,
        };
      default:
        return { status: "invalid", error: data.error };
    }
  }

  return { status: "ok", menu: parseMenuJson(data.menu, "invalid_publish_result") };
}

export async function publishMenu(
  shopSlug: string,
  ownerUserId: string,
  revision: number,
  changes: unknown,
): Promise<PublishOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("publish_menu", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_revision: revision,
    p_changes: changes,
  });
  if (error) throw error;
  return parsePublishRpcResult(data);
}

export async function publishMenuV2(
  shopSlug: string,
  ownerUserId: string,
  revision: number,
  changes: MenuChange[],
  reorderIds?: string[],
): Promise<PublishOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("publish_menu_v2", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_revision: revision,
    p_changes: changes,
    p_reorder_ids: reorderIds ?? null,
  });
  if (error) throw error;
  return parsePublishRpcResult(data);
}

export async function updateShopItemsCatalog(
  shopSlug: string,
  ownerUserId: string,
  revision: number,
  changes: MenuChange[],
  reorderIds?: string[],
): Promise<PublishOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("update_shop_items_catalog", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_revision: revision,
    p_changes: changes,
    p_reorder_ids: reorderIds ?? null,
  });
  if (error) throw error;
  return parsePublishRpcResult(data);
}

export type UpdateShopSettingsOutcome =
  | { status: "ok"; settings: ShopSettings; menu: ShopMenu }
  | { status: "not_found" }
  | { status: "invalid"; error: string };

export async function updateShopSettings(
  shopSlug: string,
  ownerUserId: string,
  settings: ShopSettingsUpdate,
): Promise<UpdateShopSettingsOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("update_shop_settings", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_settings: settings,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_settings_result");

  if (typeof data.error === "string") {
    return data.error === "not_found"
      ? { status: "not_found" }
      : { status: "invalid", error: data.error };
  }

  return {
    status: "ok",
    settings: parseShopSettingsJson(data.settings, "invalid_settings_result"),
    menu: parseMenuJson(data.menu, "invalid_settings_result"),
  };
}

/** Lists saved daily menu templates for an owned shop, or null when not found/not owned. */
export async function listMenuTemplates(
  shopSlug: string,
  ownerUserId: string,
): Promise<MenuTemplate[] | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select("id")
    .eq("slug", shopSlug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!isRecord(shopData) || typeof shopData.id !== "string") return null;

  return fetchTemplatesForShopId(shopData.id);
}

export type SaveTemplateOutcome =
  | { status: "ok"; template: MenuTemplate; templates: MenuTemplate[] }
  | { status: "not_found" }
  | { status: "too_many_templates" }
  | { status: "invalid"; error: string };

export async function saveMenuTemplate(
  shopSlug: string,
  ownerUserId: string,
  name: string,
): Promise<SaveTemplateOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("save_menu_template", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_name: name,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_template_result");

  if (typeof data.error === "string") {
    if (data.error === "not_found") return { status: "not_found" };
    if (data.error === "too_many_templates") return { status: "too_many_templates" };
    return { status: "invalid", error: data.error };
  }

  const template = parseMenuTemplateJson(data.template, "invalid_template_result");
  const templates = (await listMenuTemplates(shopSlug, ownerUserId)) ?? [template];
  return { status: "ok", template, templates };
}

export type ApplyTemplateOutcome =
  | { status: "ok"; menu: ShopMenu; appliedCount: number }
  | { status: "not_found" }
  | { status: "invalid"; error: string };

export async function applyMenuTemplate(
  shopSlug: string,
  ownerUserId: string,
  templateId: string,
): Promise<ApplyTemplateOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("apply_menu_template", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_template_id: templateId,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_template_result");

  if (typeof data.error === "string") {
    return data.error === "not_found"
      ? { status: "not_found" }
      : { status: "invalid", error: data.error };
  }

  return {
    status: "ok",
    menu: parseMenuJson(data.menu, "invalid_template_result"),
    appliedCount: typeof data.appliedCount === "number" ? data.appliedCount : 0,
  };
}

export type DeleteTemplateOutcome =
  | { status: "ok"; templates: MenuTemplate[] }
  | { status: "not_found" }
  | { status: "invalid"; error: string };

export async function deleteMenuTemplate(
  shopSlug: string,
  ownerUserId: string,
  templateId: string,
): Promise<DeleteTemplateOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("delete_menu_template", {
    p_shop_slug: shopSlug,
    p_owner_user_id: ownerUserId,
    p_template_id: templateId,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("invalid_template_result");

  if (typeof data.error === "string") {
    return data.error === "not_found"
      ? { status: "not_found" }
      : { status: "invalid", error: data.error };
  }

  const templates = (await listMenuTemplates(shopSlug, ownerUserId)) ?? [];
  return { status: "ok", templates };
}
