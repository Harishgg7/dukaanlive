import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import {
  runWithSellerSession,
  startMockSupabase,
  type MockSupabase,
} from "./support/mock-supabase";
import { startMockAdaption, type MockProvider } from "./support/mock-adaption";
import {
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_EMAIL,
  OWNER_ID,
} from "./support/pglite";
import { resetRateLimit } from "../src/lib/rateLimit";
import type { AiCoachSnapshot, SellerIntelligencePayload } from "../src/lib/contracts";

import { GET as getIntelligence, PATCH as patchIntelligence } from "../src/app/api/seller/[shopSlug]/intelligence/route";
import { POST as postCoach } from "../src/app/api/seller/[shopSlug]/coach/route";
import { DELETE as deleteExpense, GET as getExpenses, POST as postExpense } from "../src/app/api/seller/[shopSlug]/expenses/route";
import { PATCH as patchDemand } from "../src/app/api/seller/[shopSlug]/demand/route";
import { POST as postSupplier } from "../src/app/api/seller/[shopSlug]/suppliers/route";
import { PATCH as patchLoyalty, POST as postLoyalty } from "../src/app/api/seller/[shopSlug]/loyalty/route";
import { POST as postPublicDemand } from "../src/app/api/shops/[shopSlug]/demand/route";
import { GET as getPublicLoyalty } from "../src/app/api/shops/[shopSlug]/loyalty/route";
import { POST as postPublicOrder } from "../src/app/api/shops/[shopSlug]/orders/route";
import { PATCH as patchSellerOrder } from "../src/app/api/seller/[shopSlug]/orders/[orderId]/route";
import { POST as postSellerItem } from "../src/app/api/seller/[shopSlug]/items/route";

const ORIGIN = "http://127.0.0.1:3000";
const SHOP_SLUG = "bi-http-shop";

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function jsonRequest(path: string, method: string, body: unknown, origin = ORIGIN): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      origin,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("Business Intelligence & Loyalty HTTP routes", () => {
  let db: PGlite;
  let mockSb: MockSupabase;
  let mockAi: MockProvider;
  let savedEnv: Record<string, string | undefined>;

  before(async () => {
    resetRateLimit();
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    await createShop(db, {
      slug: SHOP_SLUG,
      name: "BI HTTP Kitchen",
      phone: "+919800009999",
      ownerId: OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 6000, stock: 12 }],
    });

    mockSb = await startMockSupabase(db);
    mockAi = await startMockAdaption();

    savedEnv = {
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      ADAPTION_API_KEY: process.env.ADAPTION_API_KEY,
      ADAPTION_API_URL: process.env.ADAPTION_API_URL,
    };

    process.env.NEXT_PUBLIC_SUPABASE_URL = mockSb.url;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = mockSb.publishableKey;
    process.env.SUPABASE_SECRET_KEY = mockSb.secretKey;
    process.env.NEXT_PUBLIC_SITE_URL = ORIGIN;
    process.env.ADAPTION_API_KEY = "test-adaption-key";
    process.env.ADAPTION_API_URL = mockAi.url;
  });

  after(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await mockAi.close();
    await mockSb.close();
    await db.close();
  });

  it("enforces seller auth, cross-origin protection, and ownership across BI routes", async () => {
    const unauth = await runWithSellerSession(null, () =>
      getIntelligence(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/intelligence`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(unauth.status, 401);

    const crossOrigin = await runWithSellerSession(OWNER_ID, () =>
      patchIntelligence(
        jsonRequest(
          `/api/seller/${SHOP_SLUG}/intelligence`,
          "PATCH",
          { retentionInactiveDays: 7 },
          "https://evil.example",
        ),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(crossOrigin.status, 403);

    const foreign = await runWithSellerSession(OTHER_OWNER_ID, () =>
      getIntelligence(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/intelligence`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(foreign.status, 404);
  });

  it("supports end-to-end expenses, suppliers, demand, loyalty, profit, and AI coach + honest fallback", async () => {
    // 1. Add item with costPricePaise
    const addRes = await runWithSellerSession(OWNER_ID, () =>
      postSellerItem(
        jsonRequest(`/api/seller/${SHOP_SLUG}/items`, "POST", {
          name: "Filter Coffee",
          description: "Fresh decoction coffee",
          pricePaise: 4000,
          costPricePaise: 1500,
          stock: 20,
          category: "Beverages",
          dietary: "veg",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(addRes.status, 201);
    const addBody = (await addRes.json()) as { items: Array<{ id: string; costPricePaise?: number }> };
    const coffee = addBody.items.find((i) => i.id.startsWith("filter-coffee"));
    assert.equal(coffee?.costPricePaise, 1500);

    // 2. Add & list operating expense
    const expRes = await runWithSellerSession(OWNER_ID, () =>
      postExpense(
        jsonRequest(`/api/seller/${SHOP_SLUG}/expenses`, "POST", {
          title: "Milk & Gas",
          category: "Ingredients",
          amountPaise: 1000,
          incurredOn: "2026-12-17",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(expRes.status, 201);
    const expList = await runWithSellerSession(OWNER_ID, () =>
      getExpenses(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/expenses`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(expList.status, 200);

    // 3. Supplier & two quotes
    const s1Res = await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "supplier",
          name: "Mandi Fresh",
          phone: "+919800001111",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(s1Res.status, 201);
    const s1 = ((await s1Res.json()) as { supplier: { id: string } }).supplier;

    const s2Res = await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "supplier",
          name: "City Wholesale",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    const s2 = ((await s2Res.json()) as { supplier: { id: string } }).supplier;

    await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "price",
          supplierId: s1.id,
          productName: "Coffee Powder",
          unitPricePaise: 32000,
          unitLabel: "kg",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "price",
          supplierId: s2.id,
          productName: "Coffee Powder",
          unitPricePaise: 36000,
          unitLabel: "kg",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );

    // 4. Buyer demand request + seller status update
    const demandRes = await postPublicDemand(
      jsonRequest(`/api/shops/${SHOP_SLUG}/demand`, "POST", {
        itemName: "Ragi Dosa",
        buyerNote: "Would love this on weekends",
      }),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(demandRes.status, 201);

    const demandPatchRes = await runWithSellerSession(OWNER_ID, () =>
      patchDemand(
        jsonRequest(`/api/seller/${SHOP_SLUG}/demand`, "PATCH", {
          normalizedName: "ragi dosa",
          status: "stocked",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(demandPatchRes.status, 200);

    // 5. Loyalty reward + checkout + confirm + paid + points lookup
    const rewardRes = await runWithSellerSession(OWNER_ID, () =>
      postLoyalty(
        jsonRequest(`/api/seller/${SHOP_SLUG}/loyalty`, "POST", {
          title: "₹10 Off",
          pointsCost: 2,
          discountPaise: 1000,
          minOrderPaise: 4000,
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(rewardRes.status, 201);

    const orderRes = await postPublicOrder(
      jsonRequest(`/api/shops/${SHOP_SLUG}/orders`, "POST", {
        idempotencyKey: uuid(101),
        items: [{ itemId: coffee!.id, quantity: 3 }], // ₹120 => earns 6 pts at 5/100
        buyerName: "Priya",
        flatNumber: "C-12",
        paymentMethod: "upi",
        buyerPhone: "+919877776666",
      }),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(orderRes.status, 200);
    const receipt = (await orderRes.json()) as {
      orderId: string;
      statusUrl?: string;
    };

    await runWithSellerSession(OWNER_ID, () =>
      patchSellerOrder(
        jsonRequest(`/api/seller/${SHOP_SLUG}/orders/${receipt.orderId}`, "PATCH", {
          action: "confirm",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG, orderId: receipt.orderId }) },
      ),
    );
    await runWithSellerSession(OWNER_ID, () =>
      patchSellerOrder(
        jsonRequest(`/api/seller/${SHOP_SLUG}/orders/${receipt.orderId}`, "PATCH", {
          paymentStatus: "paid",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG, orderId: receipt.orderId }) },
      ),
    );

    const loyaltyLookup = await getPublicLoyalty(
      new Request(`${ORIGIN}/api/shops/${SHOP_SLUG}/loyalty?phone=%2B919877776666`),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(loyaltyLookup.status, 200);

    // A phone number on its own must never expose a balance.
    const phoneBody = (await loyaltyLookup.json()) as {
      pointsBalance: number;
      rewards: Array<{ id: string }>;
    };
    assert.equal(phoneBody.pointsBalance, 0);
    assert.equal(phoneBody.rewards.length, 1);

    // Only the buyer's own receipt capability reads that buyer's balance.
    const capability = receipt.statusUrl?.split("/o/")[1] ?? "";
    assert.equal(capability.length > 0, true);
    const capabilityLookup = await getPublicLoyalty(
      new Request(
        `${ORIGIN}/api/shops/${SHOP_SLUG}/loyalty?capability=${capability}`,
      ),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(capabilityLookup.status, 200);
    const loyaltyBody = (await capabilityLookup.json()) as Record<string, unknown> & {
      pointsBalance: number;
      rewards: Array<{ id: string }>;
    };
    assert.equal(loyaltyBody.pointsBalance, 0);
    assert.equal(loyaltyBody.rewards.length, 1);
    assert.equal("buyerName" in loyaltyBody, false);
    const forgedRedemption = await postPublicOrder(
      jsonRequest(`/api/shops/${SHOP_SLUG}/orders`, "POST", {
        idempotencyKey: uuid(199), items: [{ itemId: coffee!.id, quantity: 1 }],
        buyerName: "Attacker", flatNumber: "X-1", paymentMethod: "cod",
        buyerPhone: "+919877776666", redeemPoints: 1, loyaltyCapability: capability,
        verifiedPhone: "+919877776666",
      }), { params: Promise.resolve({ shopSlug: SHOP_SLUG }) });
    assert.ok([400, 409].includes(forgedRedemption.status));


    // Unknown itemId on supplier quote must be rejected with 400 unknown_item
    const badSupplierQuote = await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "price",
          supplierId: s1.id,
          itemId: "non-existent-item",
          productName: "Ghost Item",
          unitPricePaise: 5000,
          unitLabel: "kg",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(badSupplierQuote.status, 400);

    // 6. Toggle loyalty reward off
    const toggleRes = await runWithSellerSession(OWNER_ID, () =>
      patchLoyalty(
        jsonRequest(`/api/seller/${SHOP_SLUG}/loyalty`, "PATCH", {
          rewardId: loyaltyBody.rewards[0]!.id,
          active: false,
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(toggleRes.status, 200);

    // 7. Adaption AI Coach -> adaption_ai
    mockAi.respondWith({
      status: 200,
      body: {
        id: "coach-test-1",
        model: "glm-5.2",
        choices: [
          {
            message: {
              content: JSON.stringify({
                headline: "Filter Coffee is driving strong 62.5% gross margin",
                dailySummary:
                  "3 units sold with ₹120 revenue and ₹65 net profit after ₹10 expenses.",
                itemsToPromote: ["Filter Coffee"],
                underperformingItems: ["Dosa (0 sold)"],
                operationalActions: ["Add cost price for Dosa"],
              }),
            },
          },
        ],
      },
    });
    const aiCoachRes = await runWithSellerSession(OWNER_ID, () =>
      postCoach(
        jsonRequest(`/api/seller/${SHOP_SLUG}/coach`, "POST", {}),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(aiCoachRes.status, 200);
    const aiCoachBody = (await aiCoachRes.json()) as { snapshot: AiCoachSnapshot };
    assert.equal(aiCoachBody.snapshot.source, "adaption_ai");

    // 8. Honest rule-based fallback when Adaption key is absent
    delete process.env.ADAPTION_API_KEY;
    const fallbackCoachRes = await runWithSellerSession(OWNER_ID, () =>
      postCoach(
        jsonRequest(`/api/seller/${SHOP_SLUG}/coach`, "POST", {}),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(fallbackCoachRes.status, 200);
    const fallbackBody = (await fallbackCoachRes.json()) as { snapshot: AiCoachSnapshot };
    assert.equal(fallbackBody.snapshot.source, "rule_based");
    assert.equal(fallbackBody.snapshot.aiUnavailableReason, "menu_ai_unconfigured");

    // 9. Aggregate intelligence check
    const intelRes = await runWithSellerSession(OWNER_ID, () =>
      getIntelligence(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/intelligence`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(intelRes.status, 200);
    const intel = (await intelRes.json()) as SellerIntelligencePayload;
    assert.equal(intel.profit.totalRevenuePaise, 12000);
    assert.equal(intel.profit.knownCogsPaise, 4500);
    assert.equal(intel.profit.totalExpensesPaise, 1000);
    assert.equal(intel.profit.netProfitPaise, 6500);
    assert.equal(intel.suppliers.comparisons[0]?.cheapestSupplierName, "Mandi Fresh");
    assert.equal(intel.suppliers.comparisons[0]?.potentialSavingsPaise, 4000);
    assert.equal(intel.demand.insights[0]?.totalRequests, 1);
    assert.equal(intel.festival.hasSufficientHistory, false);
    assert.equal(intel.loyalty.totalPointsOutstanding, 6);
    assert.equal(intel.coach?.source, "rule_based");
    assert.equal(intel.coach?.aiUnavailableReason, "menu_ai_unconfigured");

    // 10. Delete expense
    const expRow = (await expRes.json()) as { expense: { id: string } };
    const delExp = await runWithSellerSession(OWNER_ID, () =>
      deleteExpense(
        new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/expenses?id=${expRow.expense.id}`, {
          method: "DELETE",
          headers: { origin: ORIGIN },
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(delExp.status, 200);
  });

  it("handles disabled loyalty lookup, invalid expense calendar dates, and case-insensitive supplier updates", async () => {
    // 1. Impossible calendar date returns 400 expense_date_invalid
    const badDateRes = await runWithSellerSession(OWNER_ID, () =>
      postExpense(
        jsonRequest(`/api/seller/${SHOP_SLUG}/expenses`, "POST", {
          title: "Leap Misdate",
          category: "Misc",
          amountPaise: 500,
          incurredOn: "2026-02-30",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(badDateRes.status, 400);
    assert.deepEqual(await badDateRes.json(), { error: "expense_date_invalid" });

    // 2. Updating an existing supplier by case/whitespace returns 200
    const supplierUpdateRes = await runWithSellerSession(OWNER_ID, () =>
      postSupplier(
        jsonRequest(`/api/seller/${SHOP_SLUG}/suppliers`, "POST", {
          kind: "supplier",
          name: "  mandi   fresh  ",
          phone: "+919800001199",
          notes: "Updated contact",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(supplierUpdateRes.status, 200);
    const updatedSupplierBody = (await supplierUpdateRes.json()) as {
      supplier: { phone: string; notes: string };
    };
    assert.equal(updatedSupplierBody.supplier.phone, "+919800001199");
    assert.equal(updatedSupplierBody.supplier.notes, "Updated contact");

    // 3. Disable loyalty -> GET /api/shops/[shopSlug]/loyalty returns pointsBalance: 0 and rewards: []
    const disableRes = await runWithSellerSession(OWNER_ID, () =>
      patchIntelligence(
        jsonRequest(`/api/seller/${SHOP_SLUG}/intelligence`, "PATCH", {
          loyaltyEnabled: false,
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(disableRes.status, 200);

    const disabledLoyaltyRes = await getPublicLoyalty(
      new Request(`${ORIGIN}/api/shops/${SHOP_SLUG}/loyalty?phone=%2B919877776666`),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(disabledLoyaltyRes.status, 200);
    const disabledLoyaltyBody = (await disabledLoyaltyRes.json()) as {
      loyaltyEnabled: boolean;
      pointsBalance: number;
      rewards: unknown[];
    };
    assert.equal(disabledLoyaltyBody.loyaltyEnabled, false);
    assert.equal(disabledLoyaltyBody.pointsBalance, 0);
    assert.deepEqual(disabledLoyaltyBody.rewards, []);
  });
});
