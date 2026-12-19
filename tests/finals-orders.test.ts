import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OWNER_ID,
  OWNER_EMAIL,
  readItems,
  readRevision,
  requestHash,
} from "./support/pglite";

/**
 * Finals order-lifecycle regressions on real Postgres (PGlite):
 *
 *   * pending -> confirmed -> ready_for_pickup -> completed
 *   * reject only from pending
 *   * stock moves exactly once, on confirmation
 *   * payment stays independent of fulfilment state
 *   * UPI payment details for every accepted unpaid state
 *   * loyalty redemption needs a capability that proves phone ownership
 *   * orders written before the finals migration keep working after it
 */

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");
const FINALS_MIGRATION = "20260215000000_finals_order_lifecycle.sql";
const SHOP_SLUG = "finals-tiffin";
const BUYER_PHONE = "+12025550143";

type Json = Record<string, unknown>;

type OrderResult = {
  order?: { orderId: string; status: string; paymentStatus: string; totalPaise: number };
  changed?: boolean;
  error?: string;
};

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function migrationNames(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

async function createDatabaseWithoutFinals(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(
    readFileSync(join(ROOT, "tests", "support", "supabase-bootstrap.sql"), "utf8"),
  );
  for (const name of migrationNames()) {
    if (name === FINALS_MIGRATION) continue;
    await db.exec(readFileSync(join(MIGRATIONS_DIR, name), "utf8"));
  }
  return db;
}

async function applyFinalsMigration(db: PGlite): Promise<void> {
  await db.exec(readFileSync(join(MIGRATIONS_DIR, FINALS_MIGRATION), "utf8"));
}

async function checkout(
  db: PGlite,
  key: string,
  overrides: { buyerPhone?: string; items?: unknown; paymentMethod?: string } = {},
): Promise<{ order?: { orderId: string; statusCapability: string; totalPaise: number }; error?: string }> {
  return callFunction(
    db,
    `select public.checkout_order_v2(
       $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
     ) as result`,
    [
      SHOP_SLUG,
      key,
      requestHash("a"),
      JSON.stringify(overrides.items ?? [{ itemId: "lemon-rice", quantity: 2 }]),
      "Aarti Sharma",
      "B-402",
      overrides.paymentMethod ?? "cod",
      "delivery",
      "",
      "",
      overrides.buyerPhone ?? "",
    ],
  );
}

async function checkoutWithLoyalty(
  db: PGlite,
  key: string,
  capability: string | null,
  phone: string,
  redeemPoints: number,
  verifiedPhone: string | null = BUYER_PHONE,
): Promise<{ order?: { orderId: string; totalPaise: number }; error?: string }> {
  return callFunction(
    db,
    `select public.checkout_order_v4(
       $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, $13, $14::uuid, $15
     ) as result`,
    [
      SHOP_SLUG,
      key,
      requestHash("b"),
      JSON.stringify([{ itemId: "lemon-rice", quantity: 1 }]),
      "Aarti Sharma",
      "B-402",
      "upi",
      "delivery",
      "",
      "",
      phone,
      null,
      redeemPoints,
      capability,
      verifiedPhone,
    ],
  );
}

function confirm(db: PGlite, orderId: string): Promise<OrderResult> {
  return callFunction(db, "select public.confirm_order($1, $2::uuid, $3::uuid) as result", [
    SHOP_SLUG,
    OWNER_ID,
    orderId,
  ]);
}

function reject(db: PGlite, orderId: string): Promise<OrderResult> {
  return callFunction(db, "select public.reject_order($1, $2::uuid, $3::uuid) as result", [
    SHOP_SLUG,
    OWNER_ID,
    orderId,
  ]);
}

function advance(db: PGlite, orderId: string, target: string): Promise<OrderResult> {
  return callFunction(
    db,
    "select public.advance_order_status($1, $2::uuid, $3::uuid, $4) as result",
    [SHOP_SLUG, OWNER_ID, orderId, target],
  );
}

function setPayment(db: PGlite, orderId: string, status: string): Promise<OrderResult> {
  return callFunction(
    db,
    "select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4) as result",
    [SHOP_SLUG, OWNER_ID, orderId, status],
  );
}

describe("finals order lifecycle", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    shopId = await createShop(db, {
      slug: SHOP_SLUG,
      ownerId: OWNER_ID,
      items: [
        { id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 20 },
        { id: "dosa", name: "Dosa", pricePaise: 5000, stock: 20 },
      ],
    });
    await db.query(
      `update public.shops
       set upi_id = 'meena@upi',
           loyalty_enabled = true,
           loyalty_points_per_100_inr = 5,
           loyalty_point_value_paise = 100
       where id = $1`,
      [shopId],
    );
  });

  after(async () => {
    await db.close();
  });

  it("moves pending -> confirmed -> ready_for_pickup -> completed and deducts stock once", async () => {
    const created = await checkout(db, uuid(1));
    const orderId = created.order?.orderId;
    assert.ok(orderId);

    const before = await readItems(db, shopId);
    const stockBefore = before.find((item) => item.id === "lemon-rice")?.stock;
    assert.equal(stockBefore, 20);

    const confirmed = await confirm(db, orderId);
    assert.equal(confirmed.order?.status, "confirmed");
    assert.equal(confirmed.changed, true);

    const afterConfirm = await readItems(db, shopId);
    assert.equal(afterConfirm.find((item) => item.id === "lemon-rice")?.stock, 18);

    // Idempotent: a retried confirm never deducts again.
    const retried = await confirm(db, orderId);
    assert.equal(retried.changed, false);
    assert.equal(retried.order?.status, "confirmed");
    const afterRetry = await readItems(db, shopId);
    assert.equal(afterRetry.find((item) => item.id === "lemon-rice")?.stock, 18);

    const ready = await advance(db, orderId, "ready_for_pickup");
    assert.equal(ready.order?.status, "ready_for_pickup");
    assert.equal(ready.changed, true);

    const completed = await advance(db, orderId, "completed");
    assert.equal(completed.order?.status, "completed");

    // Neither later transition touches stock or the menu revision.
    const afterCompleted = await readItems(db, shopId);
    assert.equal(afterCompleted.find((item) => item.id === "lemon-rice")?.stock, 18);
    const revision = await readRevision(db, shopId);
    assert.equal(revision, 2); // one checkout-free bump from the single confirm

    // A confirm after completion must not deduct a third time.
    const lateConfirm = await confirm(db, orderId);
    assert.equal(lateConfirm.error, "invalid_state");
  });

  it("rejects only from pending and never moves stock", async () => {
    const first = await checkout(db, uuid(2));
    const firstId = first.order?.orderId;
    assert.ok(firstId);

    const stockBefore = (await readItems(db, shopId)).find(
      (item) => item.id === "lemon-rice",
    )?.stock;

    const rejected = await reject(db, firstId);
    assert.equal(rejected.order?.status, "rejected");

    const rejectedAgain = await reject(db, firstId);
    assert.equal(rejectedAgain.changed, false);
    assert.equal(
      (await readItems(db, shopId)).find((item) => item.id === "lemon-rice")?.stock,
      stockBefore,
    );

    // An accepted order can never be rejected.
    const second = await checkout(db, uuid(3));
    const secondId = second.order?.orderId;
    assert.ok(secondId);
    assert.equal((await confirm(db, secondId)).order?.status, "confirmed");
    assert.equal((await reject(db, secondId)).error, "invalid_state");

    // Neither can a completed one.
    await advance(db, secondId, "ready_for_pickup");
    await advance(db, secondId, "completed");
    assert.equal((await reject(db, secondId)).error, "invalid_state");
  });

  it("keeps payment independent and offers UPI for every accepted unpaid state", async () => {
    const created = await checkout(db, uuid(4));
    const orderId = created.order?.orderId;
    assert.ok(orderId);
    await confirm(db, orderId);

    // Pending and rejected orders expose no payment instructions.
    const pendingOrder = await checkout(db, uuid(5));
    const pendingId = pendingOrder.order?.orderId;
    assert.ok(pendingId);
    const pendingUpi = await callFunction<Json | null>(
      db,
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [pendingOrder.order?.statusCapability],
    );
    assert.equal(pendingUpi, null);

    const paid = await setPayment(db, orderId, "paid");
    assert.equal(paid.order?.paymentStatus, "paid");
    assert.equal(paid.order?.status, "confirmed");

    // Paying first, then advancing, keeps the payment.
    await advance(db, orderId, "ready_for_pickup");
    const afterReady = await setPayment(db, orderId, "paid");
    assert.equal(afterReady.order?.status, "ready_for_pickup");
    assert.equal(afterReady.order?.paymentStatus, "paid");

    // An unpaid accepted order still gets UPI instructions at every state.
    const unpaid = await checkout(db, uuid(6), { paymentMethod: "upi" });
    const unpaidId = unpaid.order?.orderId;
    assert.ok(unpaidId);
    await confirm(db, unpaidId);
    const confirmedUpi = await callFunction<Json | null>(
      db,
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [unpaid.order?.statusCapability],
    );
    assert.equal(confirmedUpi?.upiId, "meena@upi");
    assert.equal(confirmedUpi?.amountPaise, 12000);

    await advance(db, unpaidId, "ready_for_pickup");
    const readyUpi = await callFunction<Json | null>(
      db,
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [unpaid.order?.statusCapability],
    );
    assert.equal(readyUpi?.upiId, "meena@upi");

    await advance(db, unpaidId, "completed");
    const completedUpi = await callFunction<Json | null>(
      db,
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [unpaid.order?.statusCapability],
    );
    assert.equal(completedUpi?.upiId, "meena@upi");
  });

  it("refuses loyalty redemption without a capability that proves ownership", async () => {
    const own = await checkout(db, uuid(7), { buyerPhone: BUYER_PHONE });
    const ownId = own.order?.orderId;
    const ownCapability = own.order?.statusCapability;
    assert.ok(ownId);
    assert.ok(ownCapability);

    const other = await checkout(db, uuid(8), { buyerPhone: "+12025550199" });
    const otherCapability = other.order?.statusCapability;
    assert.ok(otherCapability);

    await db.query(
      `insert into public.customer_loyalty_accounts
         (shop_id, customer_phone, buyer_name, flat_number, points_balance)
       values ($1, $2, 'Aarti Sharma', 'B-402', 100)
       on conflict (shop_id, customer_phone) do update
         set points_balance = 100`,
      [shopId, BUYER_PHONE],
    );

    // No capability: a typed phone number cannot spend the balance.
    const missing = await checkoutWithLoyalty(db, uuid(9), null, BUYER_PHONE, 30);
    assert.equal(missing.error, "loyalty_capability_required");

    // A capability that belongs to a different phone cannot spend it either.
    const stolen = await checkoutWithLoyalty(
      db,
      uuid(10),
      otherCapability,
      BUYER_PHONE,
      30,
    );
    assert.equal(stolen.error, "loyalty_capability_invalid");

    // Even an attacker-created receipt under the victim phone cannot authorize points.
    const forged = await checkoutWithLoyalty(db, uuid(998), ownCapability, BUYER_PHONE, 30, null);
    assert.equal(forged.error, "loyalty_phone_verification_required");
    const mismatched = await checkoutWithLoyalty(db, uuid(997), ownCapability, BUYER_PHONE, 30, "+12025550199");
    assert.equal(mismatched.error, "loyalty_phone_verification_required");
    const hidden = await callFunction<Json | null>(db,
      "select public.loyalty_status_by_capability($1, $2::uuid) as result", [SHOP_SLUG, ownCapability]);
    assert.equal(hidden, null);

    // The buyer's own receipt capability works and deducts the points.
    const redeemed = await checkoutWithLoyalty(
      db,
      uuid(11),
      ownCapability,
      BUYER_PHONE,
      30,
    );
    assert.ok(redeemed.order?.orderId);
    assert.equal(redeemed.order?.totalPaise, 6000 - 30 * 100);

    const balance = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = $2",
      [shopId, BUYER_PHONE],
    );
    assert.equal(balance.rows[0]?.points_balance, 70);
  });

  it("exposes a balance only through the buyer's own capability", async () => {
    const own = await checkout(db, uuid(12), { buyerPhone: BUYER_PHONE });
    const capability = own.order?.statusCapability;
    assert.ok(capability);

    const snapshot = await callFunction<Json | null>(
      db,
      "select public.loyalty_status_by_capability($1, $2::uuid, $3) as result",
      [SHOP_SLUG, capability, BUYER_PHONE],
    );
    assert.equal(snapshot?.pointsBalance, 70);

    // A capability from another shop, or a random UUID, reveals nothing.
    const stranger = await callFunction<Json | null>(
      db,
      "select public.loyalty_status_by_capability($1, $2::uuid) as result",
      ["some-other-shop", capability],
    );
    assert.equal(stranger, null);

    const random = await callFunction<Json | null>(
      db,
      "select public.loyalty_status_by_capability($1, $2::uuid) as result",
      [SHOP_SLUG, uuid(999)],
    );
    assert.equal(random, null);
  });

  it("keeps guest checkout working with no phone and no loyalty", async () => {
    const guest = await checkout(db, uuid(13));
    assert.ok(guest.order?.orderId);
    assert.equal(guest.order?.totalPaise, 12000);

    const guestRow = await db.query<{ buyer_phone: string; loyalty_points_redeemed: number }>(
      "select buyer_phone, loyalty_points_redeemed from public.orders where id = $1",
      [guest.order?.orderId],
    );
    assert.equal(guestRow.rows[0]?.buyer_phone, "");
    assert.equal(guestRow.rows[0]?.loyalty_points_redeemed, 0);
  });
});

describe("finals migration upgrade", () => {
  let db: PGlite;

  before(async () => {
    db = await createDatabaseWithoutFinals();
  });

  after(async () => {
    await db.close();
  });

  it("keeps orders written before the migration valid and advanceable", async () => {
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    const shopId = await createShop(db, {
      slug: SHOP_SLUG,
      ownerId: OWNER_ID,
      items: [{ id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 10 }],
    });

    const legacy = await checkout(db, uuid(21));
    const legacyId = legacy.order?.orderId;
    assert.ok(legacyId);

    const legacyRow = await db.query<{ status: string }>(
      "select status from public.orders where id = $1",
      [legacyId],
    );
    assert.equal(legacyRow.rows[0]?.status, "pending");

    await applyFinalsMigration(db);

    const afterUpgrade = await db.query<{ status: string; total_paise: number }>(
      "select status, total_paise from public.orders where id = $1",
      [legacyId],
    );
    assert.equal(afterUpgrade.rows[0]?.status, "pending");
    assert.equal(afterUpgrade.rows[0]?.total_paise, 12000);

    // The pre-migration order still walks the new lifecycle.
    const confirmed = await confirm(db, legacyId);
    assert.equal(confirmed.order?.status, "confirmed");
    assert.equal(
      (await readItems(db, shopId)).find((item) => item.id === "lemon-rice")?.stock,
      8,
    );

    assert.equal((await advance(db, legacyId, "ready_for_pickup")).order?.status, "ready_for_pickup");
    assert.equal((await advance(db, legacyId, "completed")).order?.status, "completed");
  });
});
