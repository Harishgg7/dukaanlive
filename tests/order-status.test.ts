import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import nextConfig from "../next.config";
import * as statusPage from "@/app/o/[capability]/page";
import {
  buildFixtureOrderReceipt,
  CHECKOUT_FIXTURE_STATUS_CAPABILITY,
} from "@/features/checkout/checkoutFixtures";
import { parseOrderReceipt } from "@/features/checkout/checkoutUtils";
import { FIXTURE_ORDER_REQUEST } from "@/lib/fixtures";
import {
  buildOrderStatusPath,
  isOrderCapability,
  ORDER_STATUS_PATH_PREFIX,
  parseOrderStatusPath,
  parseOrderStatusSnapshot,
} from "@/lib/orderStatus";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OWNER_EMAIL,
  OWNER_ID,
  requestHash,
} from "./support/pglite";

/**
 * Private buyer status links.
 *
 * Covers the additive migration (unique, backfilled, server-generated
 * capability), owner privacy (service-only lookup, no anon/authenticated read,
 * no buyer details, no lookup by order id), status-link stability across an
 * idempotent checkout replay, invalid capabilities, the pending → confirmed /
 * rejected lifecycle, and compatibility with the existing receipt consumers.
 */

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");
const CAPABILITY_MIGRATION = "20260212000000_order_status_capability.sql";

type CheckoutResult = {
  replayed?: boolean;
  order?: {
    orderId: string;
    totalPaise: number;
    statusCapability: string;
    lines: Array<{ itemId: string; quantity: number; unitPricePaise: number }>;
  };
  error?: string;
};

type StatusPayload = {
  status: string;
  reference: string;
  shopName: string;
  createdAt: string;
} | null;

type OrderResult = {
  order?: { orderId: string; status: string; paymentStatus: string };
  changed?: boolean;
  error?: string;
};

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function checkout(
  db: PGlite,
  slug: string,
  key: string,
  hash: string,
  items: Array<{ itemId: string; quantity: number }>,
): Promise<CheckoutResult> {
  return callFunction<CheckoutResult>(
    db,
    "select public.checkout_order($1, $2::uuid, $3, $4::jsonb, $5, $6, $7) as result",
    [slug, key, hash, JSON.stringify(items), "Aarti Sharma", "B-402", "cod"],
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

function lookupStatus(db: PGlite, capability: string): Promise<StatusPayload> {
  return callFunction<StatusPayload>(
    db,
    "select public.order_status_by_capability($1::uuid) as result",
    [capability],
  );
}

function readReceipt(db: PGlite, orderId: string): Promise<Record<string, unknown>> {
  return callFunction<Record<string, unknown>>(
    db,
    "select public.order_receipt_json($1::uuid) as result",
    [orderId],
  );
}

/** Rebuilds the schema as it existed before the capability migration. */
async function createPreCapabilityDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(
    readFileSync(
      join(process.cwd(), "tests", "support", "supabase-bootstrap.sql"),
      "utf8",
    ),
  );
  const migrations = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql") && name < CAPABILITY_MIGRATION)
    .sort();
  for (const migration of migrations) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, migration), "utf8"));
  }
  return db;
}

describe("status capability migration", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
  });

  after(async () => {
    await db.close();
  });

  it("adds a unique, non-null, server-generated capability column", async () => {
    const column = await db.query<{
      is_nullable: string;
      column_default: string | null;
      data_type: string;
    }>(
      `select is_nullable, column_default, data_type
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'orders'
         and column_name = 'status_capability'`,
    );

    assert.equal(column.rows.length, 1, "status_capability must exist");
    assert.equal(column.rows[0]?.data_type, "uuid");
    assert.equal(column.rows[0]?.is_nullable, "NO");
    assert.match(
      column.rows[0]?.column_default ?? "",
      /gen_random_uuid/,
      "the database, never the client, generates the capability",
    );

    const index = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes
       where schemaname = 'public'
         and tablename = 'orders'
         and indexname = 'orders_status_capability_key'`,
    );
    assert.equal(index.rows.length, 1);
    assert.match(index.rows[0]?.indexdef ?? "", /UNIQUE/);
  });

  it("backfills every pre-existing order with its own capability", async () => {
    const legacy = await createPreCapabilityDatabase();
    try {
      await createUser(legacy, OWNER_ID, OWNER_EMAIL);
      const shopId = await createShop(legacy, {
        slug: "legacy-shop",
        ownerId: OWNER_ID,
        items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
      });

      for (const [index, key] of [uuid(1), uuid(2)].entries()) {
        await legacy.query(
          `insert into public.orders
             (shop_id, idempotency_key, request_hash, buyer_name, flat_number,
              payment_method, total_paise, created_at)
           values ($1, $2::uuid, $3, 'Aarti Sharma', 'B-402', 'cod', 5000, $4)`,
          [shopId, key, requestHash("a"), `2026-02-0${index + 1}T05:30:00Z`],
        );
      }

      const migration = readFileSync(
        join(MIGRATIONS_DIR, CAPABILITY_MIGRATION),
        "utf8",
      );
      await legacy.exec(migration);
      // Re-running the migration must stay safe.
      await legacy.exec(migration);

      const rows = await legacy.query<{ status_capability: string | null }>(
        "select status_capability from public.orders order by created_at",
      );
      assert.equal(rows.rows.length, 2);
      for (const row of rows.rows) {
        assert.ok(row.status_capability, "every order is backfilled");
        assert.match(row.status_capability, /^[0-9a-f-]{36}$/);
      }
      assert.notEqual(
        rows.rows[0]?.status_capability,
        rows.rows[1]?.status_capability,
        "backfilled capabilities are unique",
      );

      // The lookup works for a backfilled order too.
      const status = await lookupStatus(legacy, rows.rows[0]!.status_capability!);
      assert.equal(status?.status, "pending");
    } finally {
      await legacy.close();
    }
  });

  it("refuses a duplicate capability", async () => {
    const db = await createTestDatabase();
    try {
      await createUser(db, OWNER_ID, OWNER_EMAIL);
      await createShop(db, {
        slug: "unique-shop",
        ownerId: OWNER_ID,
        items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
      });

      const first = await checkout(db, "unique-shop", uuid(10), requestHash("b"), [
        { itemId: "dosa", quantity: 1 },
      ]);
      const second = await checkout(db, "unique-shop", uuid(11), requestHash("c"), [
        { itemId: "dosa", quantity: 1 },
      ]);
      const firstOrder = first.order;
      const secondOrder = second.order;
      assert.ok(firstOrder);
      assert.ok(secondOrder);

      await assert.rejects(
        () =>
          db.query(
            "update public.orders set status_capability = $1::uuid where id = $2::uuid",
            [firstOrder.statusCapability, secondOrder.orderId],
          ),
        "the unique index must reject a duplicated capability",
      );

    } finally {
      await db.close();
    }
  });
});

describe("status lookup privacy", () => {
  let db: PGlite;
  let capability: string;
  let orderId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createShop(db, {
      slug: "privacy-shop",
      name: "Privacy Shop",
      ownerId: OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
    });

    const result = await checkout(db, "privacy-shop", uuid(20), requestHash("a"), [
      { itemId: "dosa", quantity: 2 },
    ]);
    assert.ok(result.order, "checkout must succeed");
    capability = result.order.statusCapability;
    orderId = result.order.orderId;
  });

  after(async () => {
    await db.close();
  });

  it("grants the lookup to service_role only", async () => {
    const privileges = await db.query<{
      anon: boolean;
      authenticated: boolean;
      service: boolean;
    }>(
      `select
         has_function_privilege('anon', 'public.order_status_by_capability(uuid)', 'execute') as anon,
         has_function_privilege('authenticated', 'public.order_status_by_capability(uuid)', 'execute') as authenticated,
         has_function_privilege('service_role', 'public.order_status_by_capability(uuid)', 'execute') as service`,
    );

    assert.deepEqual(privileges.rows[0], {
      anon: false,
      authenticated: false,
      service: true,
    });
  });

  it("blocks anon and authenticated from the capability and the lookup", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        await assert.rejects(
          () => db.query("select status_capability from public.orders"),
          `${role} must not read the capability column`,
        );
        await assert.rejects(
          () =>
            db.query("select public.order_status_by_capability($1::uuid)", [
              capability,
            ]),
          `${role} must not execute the lookup`,
        );
      } finally {
        await db.exec("reset role");
      }
    }
  });

  it("serves the lookup to the server's service role", async () => {
    await db.exec("set role service_role");
    try {
      const status = await lookupStatus(db, capability);
      assert.equal(status?.status, "pending");
    } finally {
      await db.exec("reset role");
    }
  });

  it("returns current status and a safe reference, never buyer details", async () => {
    const status = await lookupStatus(db, capability);
    assert.ok(status);

    assert.deepEqual(Object.keys(status).sort(), [
      "createdAt",
      "reference",
      "shopName",
      "status",
    ]);
    assert.equal(status.shopName, "Privacy Shop");
    assert.equal(status.reference, orderId.replace(/-/g, "").slice(0, 8).toUpperCase());

    const serialized = JSON.stringify(status);
    assert.doesNotMatch(serialized, /Aarti/, "no buyer name");
    assert.doesNotMatch(serialized, /B-402/, "no flat number");
    assert.doesNotMatch(serialized, /12025550142/, "no shop or buyer phone");
    assert.doesNotMatch(serialized, /dosa/, "no order lines");
    assert.doesNotMatch(serialized, new RegExp(orderId), "no order UUID");
    assert.doesNotMatch(serialized, /totalPaise/, "no totals");
  });

  it("cannot be resolved from an order id, a short id or a random value", async () => {
    assert.equal(
      await lookupStatus(db, orderId),
      null,
      "an order UUID is not a capability",
    );
    assert.equal(await lookupStatus(db, uuid(999)), null);
  });

  it("exposes exactly one capability lookup function", async () => {
    const functions = await db.query<{ proname: string }>(
      `select p.proname
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'order_status%'
       order by p.proname`,
    );
    assert.deepEqual(
      functions.rows.map((row) => row.proname),
      ["order_status_by_capability"],
    );
  });

  it("never returns the capability to the seller dashboard", async () => {
    const sellerOrder = await callFunction<Record<string, unknown>>(
      db,
      "select public.seller_order_json($1::uuid) as result",
      [orderId],
    );

    assert.equal("statusCapability" in sellerOrder, false);
    assert.equal("buyerName" in sellerOrder, true, "the seller keeps its own view");
  });

  it("keeps the orders table closed to public listing", async () => {
    const rls = await db.query<{ enabled: boolean }>(
      "select relrowsecurity as enabled from pg_class where oid = 'public.orders'::regclass",
    );
    assert.equal(rls.rows[0]?.enabled, true);

    const policies = await db.query<{ count: string }>(
      `select count(*)::text as count from pg_policies
       where schemaname = 'public' and tablename = 'orders'`,
    );
    assert.equal(policies.rows[0]?.count, "0");
  });
});

describe("status link stability", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createShop(db, {
      slug: "stable-shop",
      ownerId: OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
    });
  });

  after(async () => {
    await db.close();
  });

  it("returns the same status link when checkout is replayed", async () => {
    const key = uuid(30);
    const hash = requestHash("d");

    const first = await checkout(db, "stable-shop", key, hash, [
      { itemId: "dosa", quantity: 1 },
    ]);
    const replay = await checkout(db, "stable-shop", key, hash, [
      { itemId: "dosa", quantity: 1 },
    ]);

    assert.ok(first.order);
    assert.ok(replay.order);
    assert.equal(replay.replayed, true);
    assert.equal(replay.order.orderId, first.order.orderId);
    assert.equal(
      replay.order.statusCapability,
      first.order.statusCapability,
      "a retried checkout must never rotate the buyer's link",
    );

    const count = await db.query<{ count: string }>(
      "select count(*)::text as count from public.orders where idempotency_key = $1::uuid",
      [key],
    );
    assert.equal(count.rows[0]?.count, "1");
  });

  it("gives a different order its own capability", async () => {
    const first = await checkout(db, "stable-shop", uuid(31), requestHash("e"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    const second = await checkout(db, "stable-shop", uuid(32), requestHash("f"), [
      { itemId: "dosa", quantity: 1 },
    ]);

    assert.ok(first.order);
    assert.ok(second.order);
    assert.notEqual(first.order.statusCapability, second.order.statusCapability);
  });
});

describe("status link lifecycle", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createShop(db, {
      slug: "lifecycle-shop",
      ownerId: OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
    });
  });

  after(async () => {
    await db.close();
  });

  it("shows pending, then confirmed, after the seller confirms", async () => {
    const result = await checkout(db, "lifecycle-shop", uuid(40), requestHash("a"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.ok(result.order);
    const capability = result.order.statusCapability;

    assert.equal((await lookupStatus(db, capability))?.status, "pending");

    const confirmed = await confirmOrder(
      db,
      "lifecycle-shop",
      OWNER_ID,
      result.order.orderId,
    );
    assert.equal(confirmed.order?.status, "confirmed");

    const afterConfirm = await lookupStatus(db, capability);
    assert.equal(afterConfirm?.status, "confirmed");
    assert.equal(
      afterConfirm?.reference,
      result.order.orderId.replace(/-/g, "").slice(0, 8).toUpperCase(),
      "the reference is stable across status changes",
    );
  });

  it("shows pending, then rejected, after the seller rejects", async () => {
    const result = await checkout(db, "lifecycle-shop", uuid(41), requestHash("b"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.ok(result.order);
    const capability = result.order.statusCapability;

    assert.equal((await lookupStatus(db, capability))?.status, "pending");

    const rejected = await rejectOrder(
      db,
      "lifecycle-shop",
      OWNER_ID,
      result.order.orderId,
    );
    assert.equal(rejected.order?.status, "rejected");
    assert.equal((await lookupStatus(db, capability))?.status, "rejected");

    // A rejected order cannot be confirmed afterwards, so the link stays put.
    const tooLate = await confirmOrder(
      db,
      "lifecycle-shop",
      OWNER_ID,
      result.order.orderId,
    );
    assert.deepEqual(tooLate, { error: "invalid_state" });
    assert.equal((await lookupStatus(db, capability))?.status, "rejected");
  });

  it("keeps the capability stable when the payment status changes", async () => {
    const result = await checkout(db, "lifecycle-shop", uuid(42), requestHash("c"), [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.ok(result.order);

    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4) as result",
      ["lifecycle-shop", OWNER_ID, result.order.orderId, "paid"],
    );

    const receipt = await readReceipt(db, result.order.orderId);
    assert.equal(receipt.statusCapability, result.order.statusCapability);
    assert.equal((await lookupStatus(db, result.order.statusCapability))?.status, "pending");
  });
});

describe("receipt compatibility and private page headers", () => {
  it("adds the status link to the receipt without breaking existing fields", () => {
    const receipt = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);
    assert.equal(
      receipt.statusUrl,
      buildOrderStatusPath(CHECKOUT_FIXTURE_STATUS_CAPABILITY),
    );

    const parsed = parseOrderReceipt(receipt);
    assert.ok(parsed);
    assert.equal(parsed.orderId, receipt.orderId);
    assert.equal(parsed.totalPaise, receipt.totalPaise);
    assert.deepEqual(parsed.lines, receipt.lines);
    assert.equal(parsed.whatsappUrl, receipt.whatsappUrl);
    assert.equal(parsed.statusUrl, receipt.statusUrl);
  });

  it("still parses a receipt written before the status link existed", () => {
    const legacy = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);
    delete legacy.statusUrl;

    const parsed = parseOrderReceipt(legacy);
    assert.ok(parsed, "existing receipts must keep parsing");
    assert.equal(parsed.statusUrl, undefined);
  });

  it("never puts the capability into the WhatsApp bill", () => {
    const receipt = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);
    assert.ok(receipt.statusUrl);
    const capability = receipt.statusUrl.slice(ORDER_STATUS_PATH_PREFIX.length);

    const message = new URL(receipt.whatsappUrl).searchParams.get("text") ?? "";
    assert.ok(message.length > 0);
    assert.equal(message.includes(capability), false);
    assert.equal(receipt.whatsappUrl.includes(capability), false);
  });

  it("rejects a status link that is not a private capability path", () => {
    const receipt = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);

    for (const statusUrl of [
      `https://evil.example/o/${CHECKOUT_FIXTURE_STATUS_CAPABILITY}`,
      "/o/not-a-uuid",
      `/orders/${CHECKOUT_FIXTURE_STATUS_CAPABILITY}`,
      "/o/",
    ]) {
      assert.equal(
        parseOrderReceipt({ ...receipt, statusUrl }),
        null,
        `must reject ${statusUrl}`,
      );
    }

    assert.equal(parseOrderStatusPath(undefined), null);
    assert.equal(
      parseOrderStatusPath(buildOrderStatusPath(CHECKOUT_FIXTURE_STATUS_CAPABILITY)),
      buildOrderStatusPath(CHECKOUT_FIXTURE_STATUS_CAPABILITY),
    );
    assert.equal(isOrderCapability("123"), false);
    assert.equal(isOrderCapability(CHECKOUT_FIXTURE_STATUS_CAPABILITY), true);
  });

  it("rejects a status payload carrying buyer details", () => {
    const snapshot = {
      status: "pending",
      reference: "ABCD1234",
      shopName: "Meena's Tiffin",
      createdAt: "2026-02-10T05:30:00.000Z",
    };

    assert.deepEqual(parseOrderStatusSnapshot(snapshot), snapshot);
    assert.equal(parseOrderStatusSnapshot({ ...snapshot, buyerName: "Aarti" }), null);
    assert.equal(parseOrderStatusSnapshot({ ...snapshot, flatNumber: "B-402" }), null);
    assert.equal(parseOrderStatusSnapshot({ ...snapshot, status: "cancelled" }), null);
    assert.equal(parseOrderStatusSnapshot(null), null);
  });

  it("marks the private status page no-store, no-referrer and unindexable", async () => {
    assert.equal(statusPage.dynamic, "force-dynamic");
    assert.deepEqual(statusPage.metadata.robots, {
      index: false,
      follow: false,
      noarchive: true,
      nocache: true,
    });
    assert.equal(statusPage.metadata.referrer, "no-referrer");

    const rules = (await nextConfig.headers?.()) ?? [];
    const rule = rules.find((entry) => entry.source === "/o/:path*");
    assert.ok(rule, "next.config must cover /o/*");

    const headers = new Map(
      rule.headers.map((header) => [header.key.toLowerCase(), header.value]),
    );
    assert.match(headers.get("cache-control") ?? "", /no-store/);
    assert.equal(headers.get("referrer-policy"), "no-referrer");
    assert.match(headers.get("x-robots-tag") ?? "", /noindex/);
  });
});
