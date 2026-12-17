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
import { startMockSupabase, type MockSupabase } from "./support/mock-supabase";
import { confirmOrder, setOrderPaymentStatus } from "../src/lib/db";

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

  it("does not mint extra points on repeated paid -> unpaid -> paid -> unpaid -> paid toggles after partial spend", async () => {
    const phone = "+919800002222";

    // Order A: ₹120 (2x Dosa) -> confirm + paid -> earns 12 pts
    const orderA = await callFunction<{ order?: { orderId: string } }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 0
      ) as result`,
      [
        "bi-shop",
        uuid(10),
        requestHash("10"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Vikram",
        "B-10",
        "upi",
        "delivery",
        "",
        "",
        phone,
      ],
    );
    const orderAId = orderA.order?.orderId;
    assert.ok(orderAId);
    await callFunction(db, "select public.confirm_order($1, $2::uuid, $3::uuid) as result", [
      "bi-shop",
      OWNER_ID,
      orderAId,
    ]);
    await callFunction(
      db,
      "select public.set_order_payment_status($1, $2::uuid, $3::uuid, 'paid') as result",
      ["bi-shop", OWNER_ID, orderAId],
    );

    // Spend 10 points on Order B -> balance drops from 12 to 2
    const orderB = await callFunction<{ order?: { orderId: string } }>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 10
      ) as result`,
      [
        "bi-shop",
        uuid(11),
        requestHash("11"),
        JSON.stringify([{ itemId: "dosa", quantity: 1 }]),
        "Vikram",
        "B-10",
        "cod",
        "delivery",
        "",
        "",
        phone,
      ],
    );
    assert.ok(orderB.order?.orderId);

    // Toggle Order A: paid -> unpaid -> paid -> unpaid -> paid
    for (const status of ["unpaid", "paid", "unpaid", "paid"] as const) {
      await callFunction(
        db,
        "select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4) as result",
        ["bi-shop", OWNER_ID, orderAId, status],
      );
    }

    const acct = await db.query<{ points_balance: number }>(
      "select points_balance from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = $2",
      [shopId, phone],
    );
    assert.equal(acct.rows[0]?.points_balance, 2);

    const ordRow = await db.query<{
      loyalty_points_earned: number;
      loyalty_unrecovered_points: number;
    }>(
      "select loyalty_points_earned, loyalty_unrecovered_points from public.orders where id = $1",
      [orderAId],
    );
    assert.equal(ordRow.rows[0]?.loyalty_points_earned, 2);
    assert.equal(ordRow.rows[0]?.loyalty_unrecovered_points, 10);
  });

  it("caps p_redeem_points to minimum covering v_subtotal and never overwrites existing account metadata on unauthenticated checkout", async () => {
    const phone = "+919800003333";

    // Seed account with 50 points and canonical buyer_name / flat_number
    await db.query(
      `insert into public.customer_loyalty_accounts (
        shop_id, customer_phone, buyer_name, flat_number, points_balance, lifetime_earned
      ) values ($1, $2, 'Meera Original', 'T-402', 50, 50)`,
      [shopId, phone],
    );

    // Update point value to 300 paise/pt; Idli costs 4000 paise -> ceil(4000/300) = 14 pts max useful
    await callFunction(
      db,
      "select public.update_bi_settings($1, $2::uuid, $3::jsonb) as result",
      ["bi-shop", OWNER_ID, JSON.stringify({ loyaltyPointValuePaise: 300 })],
    );

    try {
      // Request p_redeem_points = 40 with spoofed buyer_name and flat_number
      const res = await callFunction<{
        error?: string;
        order?: {
          orderId: string;
          totalPaise: number;
          loyaltyPointsRedeemed?: number;
          loyaltyDiscountPaise?: number;
        };
      }>(
        db,
        `select public.checkout_order_v3(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 40
        ) as result`,
        [
          "bi-shop",
          uuid(12),
          requestHash("12"),
          JSON.stringify([{ itemId: "idli", quantity: 1 }]),
          "Spoofed Name",
          "Z-999",
          "upi",
          "delivery",
          "",
          "",
          phone,
        ],
      );
      assert.equal(res.error, undefined);
      assert.equal(res.order?.totalPaise, 0);
      assert.equal(res.order?.loyaltyPointsRedeemed, 14);
      assert.equal(res.order?.loyaltyDiscountPaise, 4000);

      // Balance must be 50 - 14 = 36 (excess 26 points NOT burned) and metadata preserved
      let acct = await db.query<{
        points_balance: number;
        buyer_name: string;
        flat_number: string;
      }>(
        "select points_balance, buyer_name, flat_number from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = $2",
        [shopId, phone],
      );
      assert.equal(acct.rows[0]?.points_balance, 36);
      assert.equal(acct.rows[0]?.buyer_name, "Meera Original");
      assert.equal(acct.rows[0]?.flat_number, "T-402");

      // Unauthenticated checkout with 0 redeemed points also must not overwrite buyer_name / flat_number
      await callFunction(
        db,
        `select public.checkout_order_v3(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 0
        ) as result`,
        [
          "bi-shop",
          uuid(13),
          requestHash("13"),
          JSON.stringify([{ itemId: "dosa", quantity: 1 }]),
          "Another Spoof",
          "X-001",
          "cod",
          "delivery",
          "",
          "",
          phone,
        ],
      );
      acct = await db.query<{
        points_balance: number;
        buyer_name: string;
        flat_number: string;
      }>(
        "select points_balance, buyer_name, flat_number from public.customer_loyalty_accounts where shop_id = $1 and customer_phone = $2",
        [shopId, phone],
      );
      assert.equal(acct.rows[0]?.buyer_name, "Meera Original");
      assert.equal(acct.rows[0]?.flat_number, "T-402");
    } finally {
      // Restore default pointValuePaise
      await callFunction(
        db,
        "select public.update_bi_settings($1, $2::uuid, $3::jsonb) as result",
        ["bi-shop", OWNER_ID, JSON.stringify({ loyaltyPointValuePaise: 100 })],
      );
    }
  });

  it("preserves unitCostPaise, loyaltyPointsRedeemed, loyaltyDiscountPaise, and loyaltyPointsEarned through confirmOrder and setOrderPaymentStatus", async () => {
    const savedEnv = {
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    };
    const mockSb: MockSupabase = await startMockSupabase(db);
    process.env.NEXT_PUBLIC_SUPABASE_URL = mockSb.url;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = mockSb.publishableKey;
    process.env.SUPABASE_SECRET_KEY = mockSb.secretKey;

    try {
      const phone = "+919800004444";
      await db.query(
        `insert into public.customer_loyalty_accounts (
          shop_id, customer_phone, buyer_name, flat_number, points_balance, lifetime_earned
        ) values ($1, $2, 'Kavya', 'C-5', 20, 20)`,
        [shopId, phone],
      );

      // 2x Dosa = ₹120 (unitCostPaise 2200), redeem 10 pts (₹10 off) -> total ₹110 -> earns 11 pts on paid
      const placed = await callFunction<{ order?: { orderId: string } }>(
        db,
        `select public.checkout_order_v3(
          $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 10
        ) as result`,
        [
          "bi-shop",
          uuid(14),
          requestHash("14"),
          JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
          "Kavya",
          "C-5",
          "upi",
          "delivery",
          "",
          "",
          phone,
        ],
      );
      const orderId = placed.order?.orderId;
      assert.ok(orderId);

      const confirmed = await confirmOrder("bi-shop", OWNER_ID, orderId);
      assert.equal(confirmed.status, "ok");
      assert.equal(confirmed.order.lines[0]?.unitCostPaise, 2200);
      assert.equal(confirmed.order.loyaltyPointsRedeemed, 10);
      assert.equal(confirmed.order.loyaltyDiscountPaise, 1000);
      assert.equal(confirmed.order.loyaltyPointsEarned, undefined);

      const paid = await setOrderPaymentStatus("bi-shop", OWNER_ID, orderId, "paid");
      assert.equal(paid.status, "ok");
      assert.equal(paid.order.lines[0]?.unitCostPaise, 2200);
      assert.equal(paid.order.loyaltyPointsRedeemed, 10);
      assert.equal(paid.order.loyaltyDiscountPaise, 1000);
      assert.equal(paid.order.loyaltyPointsEarned, 11);
    } finally {
      await mockSb.close();
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
