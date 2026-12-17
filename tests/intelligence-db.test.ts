import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_EMAIL,
  OWNER_ID,
  readRevision,
  requestHash,
} from "./support/pglite";

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

describe("business intelligence schema, RLS and RPCs", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    shopId = await createShop(db, {
      slug: "bi-shop",
      name: "BI Kitchen",
      phone: "+919822223333",
      ownerId: OWNER_ID,
      items: [
        { id: "dosa", name: "Dosa", pricePaise: 6000, stock: 10 },
        { id: "idli", name: "Idli", pricePaise: 4000, stock: 5 },
      ],
    });
  });

  after(async () => {
    await db.close();
  });

  it("locks down all new BI tables from anon and authenticated", async () => {
    const tables = [
      "shop_expenses",
      "demand_requests",
      "suppliers",
      "supplier_prices",
      "customer_loyalty_accounts",
      "loyalty_rewards",
      "loyalty_transactions",
      "ai_coach_snapshots",
    ];

    for (const table of tables) {
      const rls = await db.query<{ rowsecurity: boolean }>(
        "select rowsecurity from pg_tables where schemaname = 'public' and tablename = $1",
        [table],
      );
      assert.equal(rls.rows[0]?.rowsecurity, true, `${table} must enable RLS`);

      for (const role of ["anon", "authenticated"]) {
        const priv = await db.query<{ can_select: boolean }>(
          `select has_table_privilege($1, $2, 'select') as can_select`,
          [role, `public.${table}`],
        );
        assert.equal(
          priv.rows[0]?.can_select,
          false,
          `${role} must not select ${table}`,
        );
      }
    }
  });

  it("stores item costPricePaise privately and tracks restock timestamps", async () => {
    const added = await callFunction<{ itemId?: string; menu?: { items: Array<Record<string, unknown>> } }>(
      db,
      `select public.add_shop_item_v3(
        $1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10
      ) as result`,
      ["bi-shop", OWNER_ID, "Masala Chai", "Hot tea", 2500, 12, "Beverages", "veg", "", 900],
    );
    assert.ok(added.itemId);
    const sellerChai = added.menu?.items.find((i) => i.id === added.itemId);
    assert.equal(sellerChai?.costPricePaise, 900);
    assert.ok(typeof sellerChai?.lastRestockedAt === "string");

    // Public projection must NEVER expose costPricePaise or minMarginBps
    const publicMenu = await callFunction<{ items: Array<Record<string, unknown>> }>(
      db,
      "select public.menu_json_v2($1::uuid, false) as result",
      [shopId],
    );
    const publicChai = publicMenu.items.find((i) => i.id === added.itemId);
    assert.ok(publicChai);
    assert.equal("costPricePaise" in publicChai, false);
    assert.equal("minMarginBps" in publicChai, false);

    // Update costPricePaise and increase stock via update_shop_items_catalog
    const rev = await readRevision(db, shopId);
    const updated = await callFunction<{ menu?: { items: Array<Record<string, unknown>> } }>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, null) as result",
      [
        "bi-shop",
        OWNER_ID,
        rev,
        JSON.stringify([{ itemId: "dosa", costPricePaise: 2200, minMarginBps: 2000, stock: 15 }]),
      ],
    );
    const updatedDosa = updated.menu?.items.find((i) => i.id === "dosa");
    assert.equal(updatedDosa?.costPricePaise, 2200);
    assert.equal(updatedDosa?.minMarginBps, 2000);
    assert.ok(typeof updatedDosa?.lastRestockedAt === "string");
  });

  it("snapshots unit_cost_paise, awards loyalty on paid+confirmed orders, and redeems rewards safely", async () => {
    // Configure BI settings
    const bi = await callFunction<{ biSettings?: Record<string, unknown> }>(
      db,
      "select public.update_bi_settings($1, $2::uuid, $3::jsonb) as result",
      [
        "bi-shop",
        OWNER_ID,
        JSON.stringify({
          minProfitMarginBps: 1800,
          retentionInactiveDays: 10,
          loyaltyEnabled: true,
          loyaltyPointsPer100Inr: 10,
          loyaltyPointValuePaise: 100,
        }),
      ],
    );
    assert.deepEqual(bi.biSettings, {
      minProfitMarginBps: 1800,
      retentionInactiveDays: 10,
      loyaltyEnabled: true,
      loyaltyPointsPer100Inr: 10,
      loyaltyPointValuePaise: 100,
    });

    // Foreign owner cannot update BI settings
    const foreignBi = await callFunction<{ error?: string }>(
      db,
      "select public.update_bi_settings($1, $2::uuid, $3::jsonb) as result",
      ["bi-shop", OTHER_OWNER_ID, JSON.stringify({ retentionInactiveDays: 7 })],
    );
    assert.equal(foreignBi.error, "not_found");

    // Create a loyalty reward: 10 pts => ₹20 off (2000 paise) on orders >= ₹100
    const rewardRes = await db.query<{ id: string }>(
      `insert into public.loyalty_rewards (shop_id, title, points_cost, discount_paise, min_order_paise)
       values ($1, '₹20 Loyalty Off', 10, 2000, 10000)
       returning id`,
      [shopId],
    );
    const rewardId = rewardRes.rows[0]?.id;
    assert.ok(rewardId);

    // Order 1: ₹120 (2x Dosa) by +919800001111
    const order1 = await callFunction<{ order?: { orderId: string; totalPaise: number } }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 0
      ) as result`,
      [
        "bi-shop",
        uuid(1),
        requestHash("1"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Ananya",
        "A-12",
        "upi",
        "delivery",
        "",
        "",
        "+919800001111",
      ],
    );
    const order1Id = order1.order?.orderId;
    assert.ok(order1Id);
    assert.equal(order1.order?.totalPaise, 12000);

    // Verify unit_cost_paise snapshot
    const lineSnap = await db.query<{ unit_cost_paise: number | null }>(
      "select unit_cost_paise from public.order_lines where order_id = $1 and item_id = 'dosa'",
      [order1Id],
    );
    assert.equal(lineSnap.rows[0]?.unit_cost_paise, 2200);

    // Confirm order1 -> unpaid yet -> 0 points earned
    await callFunction(
      db,
      "select public.confirm_order($1, $2::uuid, $3::uuid) as result",
      ["bi-shop", OWNER_ID, order1Id],
    );
    let acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 0);

    // Mark order1 paid -> earns (12000 * 10) / 10000 = 12 points!
    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, 'paid') as result",
      ["bi-shop", OWNER_ID, order1Id],
    );
    // Calling paid again must NOT double-award points
    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, 'paid') as result",
      ["bi-shop", OWNER_ID, order1Id],
    );
    acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 12);

    // Order 2: redeem the 10-point reward on ₹120 order -> total ₹100 (10000 paise), balance becomes 2
    const order2 = await callFunction<{
      error?: string;
      order?: { orderId: string; totalPaise: number; loyaltyDiscountPaise?: number; loyaltyPointsRedeemed?: number };
    }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, 0
      ) as result`,
      [
        "bi-shop",
        uuid(2),
        requestHash("2"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Ananya",
        "A-12",
        "cod",
        "delivery",
        "",
        "",
        "+919800001111",
        rewardId,
      ],
    );
    assert.equal(order2.error, undefined);
    assert.equal(order2.order?.totalPaise, 10000);
    assert.equal(order2.order?.loyaltyDiscountPaise, 2000);
    assert.equal(order2.order?.loyaltyPointsRedeemed, 10);

    acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 2);

    // Order 3: insufficient points to redeem reward again
    const order3 = await callFunction<{ error?: string }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, 0
      ) as result`,
      [
        "bi-shop",
        uuid(3),
        requestHash("3"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Ananya",
        "A-12",
        "cod",
        "delivery",
        "",
        "",
        "+919800001111",
        rewardId,
      ],
    );
    assert.equal(order3.error, "insufficient_loyalty_points");

    // Rejecting order2 must refund its 10 redeemed points cleanly (and repeat reject must not double-refund)
    const rej1 = await callFunction<{ order?: { status: string }; changed?: boolean }>(
      db,
      "select public.reject_order($1, $2::uuid, $3::uuid) as result",
      ["bi-shop", OWNER_ID, order2.order?.orderId],
    );
    assert.equal(rej1.order?.status, "rejected");
    assert.equal(rej1.changed, true);

    await callFunction(
      db,
      "select public.reject_order($1, $2::uuid, $3::uuid) as result",
      ["bi-shop", OWNER_ID, order2.order?.orderId],
    );
    acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 12);

    // Unpaid reversal & re-paid re-awarding when points were partially spent must not mint free points:
    // Balance is 12; redeem 10 on order4 (balance=2), confirm+keep paid, then mark order1 unpaid (only 2 recoverable -> unrecovered=10)
    const order4 = await callFunction<{ order?: { orderId: string } }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::uuid, 0
      ) as result`,
      [
        "bi-shop",
        uuid(4),
        requestHash("4"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Ananya",
        "A-12",
        "cod",
        "delivery",
        "",
        "",
        "+919800001111",
        rewardId,
      ],
    );
    assert.ok(order4.order?.orderId);

    // Balance is now 2. Mark order1 unpaid -> reverses only 2 (unrecovered=10).
    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, 'unpaid') as result",
      ["bi-shop", OWNER_ID, order1Id],
    );
    acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 0);

    // Re-marking order1 paid only restores the 2 points actually reversed, not another 12!
    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, 'paid') as result",
      ["bi-shop", OWNER_ID, order1Id],
    );
    acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = '+919800001111'",
      [shopId],
    );
    assert.equal(acct.rows[0]?.points_balance, 2);
  });
});
