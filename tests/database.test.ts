import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { FIXTURE_MENU, FIXTURE_SELLER_SHOP } from "@/lib/fixtures";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_EMAIL,
  OWNER_ID,
  readItems,
  readRevision,
  requestHash,
} from "./support/pglite";

type CheckoutResult = {
  replayed?: boolean;
  shopName?: string;
  shopPhone?: string;
  order?: {
    orderId: string;
    totalPaise: number;
    lines: Array<{
      itemId: string;
      name: string;
      quantity: number;
      unitPricePaise: number;
    }>;
  };
  error?: string;
  itemId?: string;
};

type MenuResult = {
  menu?: {
    slug: string;
    name: string;
    revision: number;
    items: Array<{
      id: string;
      name: string;
      pricePaise: number;
      stock: number;
      soldOut: boolean;
    }>;
  };
  error?: string;
  revision?: number;
};

type OrderResult = {
  order?: {
    orderId: string;
    status: string;
    paymentStatus: string;
    totalPaise: number;
  };
  changed?: boolean;
  error?: string;
  itemId?: string;
};

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

async function checkout(
  db: PGlite,
  slug: string,
  key: string,
  hash: string,
  items: Array<{ itemId: string; quantity: number; [key: string]: unknown }>,
  overrides: { buyerName?: string; flatNumber?: string; paymentMethod?: string } = {},
): Promise<CheckoutResult> {
  return callFunction<CheckoutResult>(
    db,
    "select public.checkout_order($1, $2::uuid, $3, $4::jsonb, $5, $6, $7) as result",
    [
      slug,
      key,
      hash,
      JSON.stringify(items),
      overrides.buyerName ?? "Aarti Sharma",
      overrides.flatNumber ?? "B-402",
      overrides.paymentMethod ?? "cod",
    ],
  );
}

function confirmOrder(
  db: PGlite,
  slug: string,
  owner: string,
  orderId: string,
): Promise<OrderResult> {
  return callFunction<OrderResult>(
    db,
    "select public.confirm_order($1, $2::uuid, $3::uuid) as result",
    [slug, owner, orderId],
  );
}

function rejectOrder(
  db: PGlite,
  slug: string,
  owner: string,
  orderId: string,
): Promise<OrderResult> {
  return callFunction<OrderResult>(
    db,
    "select public.reject_order($1, $2::uuid, $3::uuid) as result",
    [slug, owner, orderId],
  );
}

function setPaymentStatus(
  db: PGlite,
  slug: string,
  owner: string,
  orderId: string,
  status: string,
): Promise<OrderResult> {
  return callFunction<OrderResult>(
    db,
    "select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4) as result",
    [slug, owner, orderId, status],
  );
}

function publish(
  db: PGlite,
  slug: string,
  owner: string,
  revision: number,
  changes: unknown[],
): Promise<MenuResult> {
  return callFunction<MenuResult>(
    db,
    "select public.publish_menu($1, $2::uuid, $3, $4::jsonb) as result",
    [slug, owner, revision, JSON.stringify(changes)],
  );
}

describe("database authorization", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    await createShop(db, {
      slug: "auth-shop",
      ownerId: OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
    });
  });

  after(async () => {
    await db.close();
  });

  it("enables RLS and grants nothing to anon/authenticated", async () => {
    for (const table of ["shops", "shop_items", "orders", "order_lines"]) {
      const rls = await db.query<{ enabled: boolean }>(
        "select relrowsecurity as enabled from pg_class where oid = $1::regclass",
        [`public.${table}`],
      );
      assert.equal(rls.rows[0]?.enabled, true, `${table} must have RLS enabled`);

      const privileges = await db.query<{
        anon: boolean;
        authenticated: boolean;
        service: boolean;
      }>(
        `select has_table_privilege('anon', $1, 'select') as anon,
                has_table_privilege('authenticated', $1, 'select') as authenticated,
                has_table_privilege('service_role', $1, 'select') as service`,
        [`public.${table}`],
      );
      assert.equal(privileges.rows[0]?.anon, false, `anon must not read ${table}`);
      assert.equal(
        privileges.rows[0]?.authenticated,
        false,
        `authenticated must not read ${table}`,
      );
      assert.equal(privileges.rows[0]?.service, true);
    }
  });

  it("blocks anon table reads and RPC execution", async () => {
    await db.exec("set role anon");
    try {
      await assert.rejects(() => db.query("select * from public.orders"));
      await assert.rejects(() => db.query("select * from public.shops"));
      await assert.rejects(() =>
        db.query(
          "select public.checkout_order($1, $2::uuid, $3, $4::jsonb, $5, $6, $7)",
          [
            "auth-shop",
            uuid(1),
            requestHash("a"),
            JSON.stringify([{ itemId: "dosa", quantity: 1 }]),
            "Buyer",
            "A-1",
            "cod",
          ],
        ),
      );
    } finally {
      await db.exec("reset role");
    }
  });

  it("keeps RLS policies closed even if a select grant is added", async () => {
    await db.exec("grant select on public.orders to authenticated");
    try {
      await db.exec("set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [OWNER_ID]);
      const rows = await db.query<{ count: string }>(
        "select count(*)::text as count from public.orders",
      );
      assert.equal(rows.rows[0]?.count, "0");
    } finally {
      await db.exec("reset role");
      await db.exec("revoke select on public.orders from authenticated");
    }
  });

  it("lets only service_role read order data", async () => {
    await db.exec("set role service_role");
    try {
      await db.query("select count(*) from public.orders");
      await db.query("select count(*) from public.order_lines");
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("checkout workflow", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    shopId = await createShop(db, {
      slug: "checkout-shop",
      name: "Checkout Shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [
        { id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 8 },
        { id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6 },
      ],
    });
  });

  after(async () => {
    await db.close();
  });

  it("prices from stored rows, snapshots lines and leaves stock pending", async () => {
    const result = await checkout(db, "checkout-shop", uuid(10), requestHash("a"), [
      { itemId: "lemon-rice", quantity: 2, unitPricePaise: 1 },
      { itemId: "dosa", quantity: 1 },
    ]);

    assert.equal(result.error, undefined);
    assert.equal(result.replayed, false);
    assert.equal(result.order?.totalPaise, 17000);
    assert.equal(result.shopPhone, "+12025550142");
    assert.deepEqual(
      result.order?.lines.map((line) => [
        line.itemId,
        line.name,
        line.quantity,
        line.unitPricePaise,
      ]),
      [
        ["dosa", "Dosa", 1, 5000],
        ["lemon-rice", "Lemon Rice", 2, 6000],
      ],
    );

    const order = await db.query<{ status: string; total_paise: number }>(
      "select status, total_paise from public.orders where id = $1",
      [result.order?.orderId],
    );
    assert.equal(order.rows[0]?.status, "pending");
    assert.equal(order.rows[0]?.total_paise, 17000);

    assert.deepEqual(
      (await readItems(db, shopId)).map((item) => item.stock),
      [6, 8],
    );
    assert.equal(await readRevision(db, shopId), 1);
  });

  it("replays the same request and rejects a mismatched idempotency key", async () => {
    const key = uuid(11);
    const hash = requestHash("b");
    const first = await checkout(db, "checkout-shop", key, hash, [
      { itemId: "dosa", quantity: 2 },
    ]);
    assert.ok(first.order);

    const replay = await checkout(db, "checkout-shop", key, hash, [
      { itemId: "dosa", quantity: 2 },
    ]);
    assert.equal(replay.replayed, true);
    assert.equal(replay.order?.orderId, first.order?.orderId);

    const count = await db.query<{ count: string }>(
      "select count(*)::text as count from public.orders where idempotency_key = $1::uuid",
      [key],
    );
    assert.equal(count.rows[0]?.count, "1");

    const conflict = await checkout(db, "checkout-shop", key, requestHash("c"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.deepEqual(conflict, { error: "idempotency_conflict" });
  });

  it("rejects missing, sold-out and over-stock lines", async () => {
    const unknown = await checkout(db, "checkout-shop", uuid(12), requestHash("d"), [
      { itemId: "biryani", quantity: 1 },
    ]);
    assert.equal(unknown.error, "unknown_item");
    assert.equal(unknown.itemId, "biryani");

    const tooMany = await checkout(db, "checkout-shop", uuid(13), requestHash("e"), [
      { itemId: "dosa", quantity: 7 },
    ]);
    assert.equal(tooMany.error, "insufficient_stock");
    assert.equal(tooMany.itemId, "dosa");

    const overLimit = await checkout(db, "checkout-shop", uuid(14), requestHash("f"), [
      { itemId: "dosa", quantity: 11 },
    ]);
    assert.equal(overLimit.error, "validation");

    await db.query("update public.shop_items set sold_out = true where shop_id = $1 and id = 'dosa'", [
      shopId,
    ]);
    try {
      const soldOut = await checkout(db, "checkout-shop", uuid(15), requestHash("1"), [
        { itemId: "dosa", quantity: 1 },
      ]);
      assert.equal(soldOut.error, "insufficient_stock");
    } finally {
      await db.query(
        "update public.shop_items set sold_out = false where shop_id = $1 and id = 'dosa'",
        [shopId],
      );
    }
  });

  it("rejects unknown shops", async () => {
    const missing = await checkout(db, "no-such-shop", uuid(16), requestHash("2"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.deepEqual(missing, { error: "not_found" });
  });
});

describe("confirmation and rejection", () => {
  let db: PGlite;
  let confirmShopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    confirmShopId = await createShop(db, {
      slug: "confirm-shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 4000, stock: 5 }],
    });
  });

  after(async () => {
    await db.close();
  });

  it("decrements once, bumps the revision and retries safely", async () => {
    const checkoutResult = await checkout(db, "confirm-shop", uuid(20), requestHash("a"), [
      { itemId: "dosa", quantity: 2 },
    ]);
    const orderId = checkoutResult.order?.orderId;
    assert.ok(orderId);

    const wrongOwner = await confirmOrder(db, "confirm-shop", OTHER_OWNER_ID, orderId);
    assert.deepEqual(wrongOwner, { error: "not_found" });
    assert.equal((await readItems(db, confirmShopId))[0]?.stock, 5);

    const first = await confirmOrder(db, "confirm-shop", OWNER_ID, orderId);
    assert.equal(first.changed, true);
    assert.equal(first.order?.status, "confirmed");
    assert.equal((await readItems(db, confirmShopId))[0]?.stock, 3);
    assert.equal(await readRevision(db, confirmShopId), 2);

    const retry = await confirmOrder(db, "confirm-shop", OWNER_ID, orderId);
    assert.equal(retry.changed, false);
    assert.equal(retry.order?.status, "confirmed");
    assert.equal((await readItems(db, confirmShopId))[0]?.stock, 3);
    assert.equal(await readRevision(db, confirmShopId), 2);

    const paid = await setPaymentStatus(db, "confirm-shop", OWNER_ID, orderId, "paid");
    assert.equal(paid.order?.paymentStatus, "paid");
    assert.equal((await readItems(db, confirmShopId))[0]?.stock, 3);
  });

  it("never moves stock on reject and cannot confirm afterwards", async () => {
    const shopId = await createShop(db, {
      slug: "reject-shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 4000, stock: 4 }],
    });
    const checkoutResult = await checkout(db, "reject-shop", uuid(21), requestHash("b"), [
      { itemId: "dosa", quantity: 2 },
    ]);
    const orderId = checkoutResult.order?.orderId;
    assert.ok(orderId);

    const rejected = await rejectOrder(db, "reject-shop", OWNER_ID, orderId);
    assert.equal(rejected.changed, true);
    assert.equal(rejected.order?.status, "rejected");
    assert.equal((await readItems(db, shopId))[0]?.stock, 4);
    assert.equal(await readRevision(db, shopId), 1);

    const again = await rejectOrder(db, "reject-shop", OWNER_ID, orderId);
    assert.equal(again.changed, false);
    assert.equal((await readItems(db, shopId))[0]?.stock, 4);

    const confirmRejected = await confirmOrder(db, "reject-shop", OWNER_ID, orderId);
    assert.deepEqual(confirmRejected, { error: "invalid_state" });
    assert.equal((await readItems(db, shopId))[0]?.stock, 4);
  });

  it("does not oversell when two pending orders compete for the last item", async () => {
    const shopId = await createShop(db, {
      slug: "race-shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 3000, stock: 1 }],
    });

    const first = await checkout(db, "race-shop", uuid(22), requestHash("c"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    const second = await checkout(db, "race-shop", uuid(23), requestHash("d"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.ok(first.order);
    assert.ok(second.order);

    const confirmed = await confirmOrder(db, "race-shop", OWNER_ID, first.order.orderId);
    assert.equal(confirmed.changed, true);
    assert.deepEqual((await readItems(db, shopId))[0], {
      id: "dosa",
      pricePaise: 3000,
      stock: 0,
      soldOut: true,
    });
    assert.equal(await readRevision(db, shopId), 2);

    const tooLate = await confirmOrder(db, "race-shop", OWNER_ID, second.order.orderId);
    assert.equal(tooLate.error, "insufficient_stock");
    assert.equal((await readItems(db, shopId))[0]?.stock, 0);
    assert.equal(await readRevision(db, shopId), 2);

    const stillPending = await db.query<{ status: string }>(
      "select status from public.orders where id = $1",
      [second.order.orderId],
    );
    assert.equal(stillPending.rows[0]?.status, "pending");
  });
});

describe("publish workflow", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    shopId = await createShop(db, {
      slug: "publish-shop",
      name: "Publish Shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [
        { id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 8 },
        { id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6 },
      ],
    });
  });

  after(async () => {
    await db.close();
  });

  it("applies only present fields and bumps the revision", async () => {
    const snapshotOrder = await checkout(db, "publish-shop", uuid(30), requestHash("a"), [
      { itemId: "lemon-rice", quantity: 1 },
    ]);
    assert.equal(snapshotOrder.order?.totalPaise, 6000);

    const result = await publish(db, "publish-shop", OWNER_ID, 1, [
      { itemId: "lemon-rice", pricePaise: 6500 },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.menu?.revision, 2);
    assert.deepEqual(
      result.menu?.items.map((item) => [item.id, item.pricePaise, item.stock, item.soldOut]),
      [
        ["lemon-rice", 6500, 8, false],
        ["dosa", 5000, 6, false],
      ],
    );

    // Existing orders keep their itemised snapshot prices.
    const line = await db.query<{ unit_price_paise: number; name: string }>(
      "select unit_price_paise, name from public.order_lines where order_id = $1",
      [snapshotOrder.order?.orderId],
    );
    assert.equal(line.rows[0]?.unit_price_paise, 6000);
    assert.equal(line.rows[0]?.name, "Lemon Rice");

    assert.equal((await readRevision(db, shopId)), 2);
  });

  it("rejects stale revisions without writing", async () => {
    const stale = await publish(db, "publish-shop", OWNER_ID, 1, [
      { itemId: "dosa", pricePaise: 5200 },
    ]);
    assert.equal(stale.error, "stale_revision");
    assert.equal(stale.revision, 2);
    assert.deepEqual(
      (await readItems(db, shopId)).find((item) => item.id === "dosa")?.pricePaise,
      5000,
    );
    assert.equal(await readRevision(db, shopId), 2);
  });

  it("rejects unknown fields, items, empty or duplicate patches and bounds", async () => {
    const cases: Array<{ changes: unknown[]; error: string }> = [
      { changes: [{ itemId: "lemon-rice", pricePaise: 6500, name: "X" }], error: "unknown_field" },
      { changes: [{ itemId: "biryani", stock: 1 }], error: "unknown_item" },
      { changes: [{ itemId: "lemon-rice" }], error: "empty_change" },
      {
        changes: [
          { itemId: "lemon-rice", stock: 1 },
          { itemId: "lemon-rice", stock: 2 },
        ],
        error: "duplicate_item",
      },
      { changes: [{ itemId: "lemon-rice", pricePaise: 99 }], error: "price_invalid" },
      { changes: [{ itemId: "lemon-rice", pricePaise: 1_000_001 }], error: "price_invalid" },
      { changes: [{ itemId: "lemon-rice", stock: -1 }], error: "stock_invalid" },
      { changes: [{ itemId: "lemon-rice", stock: 10_001 }], error: "stock_invalid" },
      { changes: [{ itemId: "lemon-rice", soldOut: "yes" }], error: "sold_out_invalid" },
    ];

    for (const testCase of cases) {
      const result = await publish(db, "publish-shop", OWNER_ID, 2, testCase.changes);
      assert.equal(result.error, testCase.error, JSON.stringify(testCase.changes));
    }
    assert.equal(await readRevision(db, shopId), 2);
  });

  it("checks ownership inside the mutation", async () => {
    const foreign = await publish(db, "publish-shop", OTHER_OWNER_ID, 2, [
      { itemId: "dosa", stock: 1 },
    ]);
    assert.deepEqual(foreign, { error: "not_found" });
    assert.equal(await readRevision(db, shopId), 2);
  });

  it("applies a sold-out flag without touching stock", async () => {
    const result = await publish(db, "publish-shop", OWNER_ID, 2, [
      { itemId: "dosa", soldOut: true },
    ]);
    assert.equal(result.error, undefined);
    assert.equal(result.menu?.revision, 3);
    assert.deepEqual(
      result.menu?.items.find((item) => item.id === "dosa"),
      {
        id: "dosa",
        name: "Dosa",
        description: "",
        pricePaise: 5000,
        stock: 6,
        soldOut: true,
      },
    );
  });
});

describe("multi-shop isolation", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    await createShop(db, {
      slug: "shop-a",
      ownerId: OWNER_ID,
      revision: 1,
      items: [{ id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 8 }],
    });
    await createShop(db, {
      slug: "shop-b",
      ownerId: OTHER_OWNER_ID,
      revision: 1,
      items: [{ id: "lemon-rice", name: "Lemon Rice", pricePaise: 4500, stock: 3 }],
    });
  });

  after(async () => {
    await db.close();
  });

  it("keeps identical item ids independent per shop", async () => {
    const published = await publish(db, "shop-a", OWNER_ID, 1, [
      { itemId: "lemon-rice", pricePaise: 6100 },
    ]);
    assert.equal(published.menu?.revision, 2);

    const shopB = await db.query<{ price_paise: number }>(
      `select i.price_paise
       from public.shop_items i
       join public.shops s on s.id = i.shop_id
       where s.slug = 'shop-b' and i.id = 'lemon-rice'`,
    );
    assert.equal(shopB.rows[0]?.price_paise, 4500);

    const foreignPublish = await publish(db, "shop-b", OWNER_ID, 1, [
      { itemId: "lemon-rice", pricePaise: 1 },
    ]);
    assert.deepEqual(foreignPublish, { error: "not_found" });
  });

  it("scopes idempotency keys per shop", async () => {
    const sharedKey = uuid(40);
    const inA = await checkout(db, "shop-a", sharedKey, requestHash("a"), [
      { itemId: "lemon-rice", quantity: 1 },
    ]);
    const inB = await checkout(db, "shop-b", sharedKey, requestHash("a"), [
      { itemId: "lemon-rice", quantity: 1 },
    ]);

    assert.equal(inA.order?.totalPaise, 6100);
    assert.equal(inB.order?.totalPaise, 4500);
    assert.notEqual(inA.order?.orderId, inB.order?.orderId);
  });
});

describe("seed data", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
  });

  after(async () => {
    await db.close();
  });

  it("seeds the fictional shop and matches the fixtures", async () => {
    const seedSql = readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8");
    await db.exec(seedSql);

    const menu = await callFunction<unknown>(
      db,
      "select public.menu_json(id) as result from public.shops where slug = 'meenas-tiffin'",
      [],
    );
    assert.deepEqual(menu, FIXTURE_MENU);

    const orders = await db.query<{
      status: string;
      total_paise: number;
      buyer_name: string;
      flat_number: string;
    }>(
      `select status, total_paise, buyer_name, flat_number
       from public.orders
       order by created_at desc`,
    );
    assert.deepEqual(
      orders.rows.map((row) => [
        row.status,
        row.total_paise,
        row.buyer_name,
        row.flat_number,
      ]),
      FIXTURE_SELLER_SHOP.orders.map((order) => [
        order.status,
        order.totalPaise,
        order.buyerName,
        order.flatNumber,
      ]),
    );
  });

  it("is safe to re-run", async () => {
    const seedSql = readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8");
    await db.exec(seedSql);

    const items = await db.query<{ count: string }>(
      `select count(*)::text as count
       from public.shop_items i
       join public.shops s on s.id = i.shop_id
       where s.slug = 'meenas-tiffin'`,
    );
    const orders = await db.query<{ count: string }>(
      `select count(*)::text as count
       from public.orders o
       join public.shops s on s.id = o.shop_id
       where s.slug = 'meenas-tiffin'`,
    );
    assert.equal(items.rows[0]?.count, "2");
    assert.equal(orders.rows[0]?.count, "3");
  });
});
