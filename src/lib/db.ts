import "server-only";

import type {
  CartLine,
  OrderLine,
  OrderStatusSnapshot,
  PaymentMethod,
  PaymentStatus,
  SellerOrder,
  SellerShop,
  ShopItem,
  ShopMenu,
} from "@/lib/contracts";
import { parseOrderStatusSnapshot } from "@/lib/orderStatus";
import { createServiceClient } from "@/lib/supabase/service";
import { isUuid } from "@/lib/validation";

/**
 * Server-only database access through the service client.
 *
 * Reads use PostgREST selects scoped to a shop. Every mutation goes through a
 * Postgres function (RPC) that takes a per-shop advisory lock and re-checks
 * ownership, revision and stock inside the transaction.
 */

type ShopRow = {
  id: string;
  slug: string;
  name: string;
  phone: string;
  revision: number;
};

type ItemRow = {
  id: string;
  name: string;
  description: string;
  price_paise: number;
  stock: number;
  sold_out: boolean;
  position: number;
};

type OrderRow = {
  id: string;
  total_paise: number;
  buyer_name: string;
  flat_number: string;
  payment_method: PaymentMethod;
  status: SellerOrder["status"];
  payment_status: PaymentStatus;
  created_at: string;
};

type LineRow = {
  order_id: string;
  item_id: string;
  name: string;
  quantity: number;
  unit_price_paise: number;
};

const SHOP_COLUMNS = "id,slug,name,phone,revision";
const ITEM_COLUMNS = "id,name,description,price_paise,stock,sold_out,position";
const ORDER_COLUMNS =
  "id,total_paise,buyer_name,flat_number,payment_method,status,payment_status,created_at";
const LINE_COLUMNS = "order_id,item_id,name,quantity,unit_price_paise";
const SELLER_ORDER_LIMIT = 50;

type ServiceClient = ReturnType<typeof createServiceClient>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toShopItem(row: ItemRow): ShopItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    pricePaise: row.price_paise,
    stock: row.stock,
    soldOut: row.sold_out,
  };
}

function toMenu(shop: ShopRow, items: ItemRow[]): ShopMenu {
  return {
    slug: shop.slug,
    name: shop.name,
    revision: shop.revision,
    items: items.map(toShopItem),
  };
}

function toOrderLine(row: LineRow): OrderLine {
  return {
    itemId: row.item_id,
    name: row.name,
    quantity: row.quantity,
    unitPricePaise: row.unit_price_paise,
  };
}

function toSellerOrder(row: OrderRow, lines: LineRow[]): SellerOrder {
  return {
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
    lines.push({
      itemId: entry.itemId,
      name: entry.name,
      quantity: entry.quantity,
      unitPricePaise: entry.unitPricePaise,
    });
  }
  return lines;
}

/** Strict read of the ShopMenu JSON returned by menu_json / publish_menu. */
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
    items.push({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      pricePaise: entry.pricePaise,
      stock: entry.stock,
      soldOut: entry.soldOut,
    });
  }

  return {
    slug: value.slug,
    name: value.name,
    revision: value.revision,
    items,
  };
}

/** Fresh public menu for one shop, or null when the slug is unknown. */
export async function getPublicMenu(slug: string): Promise<ShopMenu | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select(SHOP_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!shopData) return null;

  const shop = shopData as ShopRow;
  const { data: itemData, error: itemError } = await client
    .from("shop_items")
    .select(ITEM_COLUMNS)
    .eq("shop_id", shop.id)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (itemError) throw itemError;

  return toMenu(shop, (itemData ?? []) as ItemRow[]);
}

/** Menu for a shop only when the signed-in user owns it. */
export async function getOwnedMenu(
  slug: string,
  ownerUserId: string,
): Promise<ShopMenu | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select(SHOP_COLUMNS)
    .eq("slug", slug)
    .eq("owner_user_id", ownerUserId)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!shopData) return null;

  const shop = shopData as ShopRow;
  const { data: itemData, error: itemError } = await client
    .from("shop_items")
    .select(ITEM_COLUMNS)
    .eq("shop_id", shop.id)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (itemError) throw itemError;

  return toMenu(shop, (itemData ?? []) as ItemRow[]);
}

/**
 * First shop owned by the signed-in seller, with its menu and recent orders.
 * Other shops are never readable through this function.
 */
export async function getSellerShop(userId: string): Promise<SellerShop | null> {
  const client = createServiceClient();

  const { data: shopData, error: shopError } = await client
    .from("shops")
    .select(SHOP_COLUMNS)
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (shopError) throw shopError;
  if (!shopData) return null;

  const shop = shopData as ShopRow;

  const { data: itemData, error: itemError } = await client
    .from("shop_items")
    .select(ITEM_COLUMNS)
    .eq("shop_id", shop.id)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (itemError) throw itemError;

  const { data: orderData, error: orderError } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("shop_id", shop.id)
    .order("created_at", { ascending: false })
    .limit(SELLER_ORDER_LIMIT);
  if (orderError) throw orderError;

  const orders = (orderData ?? []) as OrderRow[];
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

  return {
    menu: toMenu(shop, (itemData ?? []) as ItemRow[]),
    orders: await readSellerOrders(client, shop.id),
  };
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

/** Adds a product to an owned shop through the service-only RPC. */
export async function addShopItem(input: {
  shopSlug: string;
  ownerUserId: string;
  name: string;
  description: string;
  pricePaise: number;
  stock: number;
}): Promise<AddItemOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("add_shop_item", {
    p_shop_slug: input.shopSlug,
    p_owner_user_id: input.ownerUserId,
    p_name: input.name,
    p_description: input.description,
    p_price_paise: input.pricePaise,
    p_stock: input.stock,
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
      /** Server-generated capability for the buyer's private status link. */
      statusCapability: string;
      replayed: boolean;
    }
  | { status: "not_found" }
  | { status: "validation" }
  | { status: "unknown_item" }
  | { status: "insufficient_stock"; itemId: string | null }
  | { status: "idempotency_conflict" };

export type CheckoutInput = {
  shopSlug: string;
  idempotencyKey: string;
  requestHash: string;
  items: CartLine[];
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod;
};

export async function checkoutOrder(input: CheckoutInput): Promise<CheckoutOutcome> {
  const client = createServiceClient();
  const { data, error } = await client.rpc("checkout_order", {
    p_shop_slug: input.shopSlug,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
    p_items: input.items,
    p_buyer_name: input.buyerName,
    p_flat_number: input.flatNumber,
    p_payment_method: input.paymentMethod,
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
      case "insufficient_stock":
        return {
          status: "insufficient_stock",
          itemId: typeof data.itemId === "string" ? data.itemId : null,
        };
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

  return {
    status: "ok",
    orderId: order.orderId,
    totalPaise: order.totalPaise,
    lines,
    shopName: data.shopName,
    shopPhone: data.shopPhone,
    statusCapability: order.statusCapability,
    replayed: data.replayed === true,
  };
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
    (order.status !== "pending" &&
      order.status !== "confirmed" &&
      order.status !== "rejected")
  ) {
    throw new Error("invalid_order_result");
  }

  const lines = parseLines(order.lines);
  if (!lines) throw new Error("invalid_order_result");

  return {
    status: "ok",
    order: {
      orderId: order.orderId,
      totalPaise: order.totalPaise,
      lines,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      buyerName: order.buyerName,
      flatNumber: order.flatNumber,
      createdAt: order.createdAt,
    },
  };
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
