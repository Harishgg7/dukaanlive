import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeBusinessHealthScore,
  computeCustomerDemandSummary,
  computeDiscountRecommendations,
  computeFestivalDemand,
  computeProfitAnalysis,
  computeRetentionInsights,
  computeSupplierComparisons,
  computeUnsoldStock,
} from "../src/lib/intelligence";
import {
  parseBiSettingsUpdate,
  parseDemandRequestInput,
  parseExpenseInput,
  parseLoyaltyRewardInput,
  parseSupplierInput,
  parseSupplierPriceInput,
} from "../src/lib/validation";
import type {
  DemandRequestRecord,
  SellerOrder,
  ShopExpense,
  ShopItem,
  SupplierPriceEntry,
  SupplierRecord,
} from "../src/lib/contracts";

const NOW = new Date("2026-12-17T12:00:00.000Z");

describe("BI validation parsers", () => {
  it("validates BI settings, expenses, demand, suppliers, and loyalty rewards strictly", () => {
    assert.equal(parseBiSettingsUpdate({ minProfitMarginBps: 2000 }).ok, true);
    assert.equal(parseBiSettingsUpdate({ minProfitMarginBps: 9500 }).ok, false);
    assert.equal(parseBiSettingsUpdate({ retentionInactiveDays: 0 }).ok, false);
    assert.equal(parseBiSettingsUpdate({ unknown: 1 }).ok, false);

    assert.equal(
      parseExpenseInput({
        title: "Cooking Gas",
        category: "Utilities",
        amountPaise: 95000,
        incurredOn: "2026-12-15",
      }).ok,
      true,
    );
    assert.equal(
      parseExpenseInput({ title: "", amountPaise: 0 }).ok,
      false,
    );

    assert.equal(
      parseDemandRequestInput({
        itemName: "Ragi Dosa",
        buyerNote: "Morning breakfast",
        buyerPhone: "+91 98765 43210",
      }).ok,
      true,
    );
    assert.equal(parseDemandRequestInput({ itemName: "  " }).ok, false);

    assert.equal(
      parseSupplierInput({ name: "Fresh Mart", phone: "+919800001111" }).ok,
      true,
    );
    assert.equal(
      parseSupplierPriceInput({
        supplierId: "11111111-1111-4111-8111-111111111111",
        productName: "Rice Flour",
        unitPricePaise: 4200,
        unitLabel: "kg",
      }).ok,
      true,
    );
    assert.equal(
      parseLoyaltyRewardInput({
        title: "₹25 Off",
        pointsCost: 25,
        discountPaise: 2500,
        minOrderPaise: 10000,
      }).ok,
      true,
    );
  });
});

describe("Smart Profit Analyzer", () => {
  it("never invents missing costs and accurately computes gross/net profit when costs are present", () => {
    const items: ShopItem[] = [
      {
        id: "dosa",
        name: "Dosa",
        description: "",
        pricePaise: 6000,
        costPricePaise: 2500,
        stock: 10,
        soldOut: false,
      },
      {
        id: "coffee",
        name: "Filter Coffee",
        description: "",
        pricePaise: 3000,
        stock: 10,
        soldOut: false,
      },
    ];

    const ordersNoCost: SellerOrder[] = [
      {
        orderId: "o1",
        totalPaise: 3000,
        lines: [{ itemId: "coffee", name: "Filter Coffee", quantity: 1, unitPricePaise: 3000 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "A",
        flatNumber: "1",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];

    const withoutCost = computeProfitAnalysis(items, ordersNoCost, []);
    assert.equal(withoutCost.grossProfitPaise, null);
    assert.equal(withoutCost.netProfitPaise, null);
    assert.equal(withoutCost.costCoveragePercent, 0);
    assert.equal(withoutCost.itemsMissingCost.length, 1);

    const ordersWithCost: SellerOrder[] = [
      {
        orderId: "o2",
        totalPaise: 12000,
        lines: [
          {
            itemId: "dosa",
            name: "Dosa",
            quantity: 2,
            unitPricePaise: 6000,
            unitCostPaise: 2500,
          },
        ],
        status: "confirmed",
        paymentMethod: "cod",
        paymentStatus: "paid",
        buyerName: "B",
        flatNumber: "2",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];
    const expenses: ShopExpense[] = [
      {
        id: "e1",
        title: "Gas",
        category: "Fuel",
        amountPaise: 1500,
        incurredOn: "2026-12-16",
        notes: "",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];

    const withCost = computeProfitAnalysis(items, ordersWithCost, expenses);
    assert.equal(withCost.totalRevenuePaise, 12000);
    assert.equal(withCost.knownCogsPaise, 5000);
    assert.equal(withCost.grossProfitPaise, 7000);
    assert.equal(withCost.totalExpensesPaise, 1500);
    assert.equal(withCost.netProfitPaise, 5500);
    assert.equal(withCost.costCoveragePercent, 100);
  });
});

describe("Unsold Stock & AI Discount Optimizer", () => {
  it("flags dead/slow stock and blocks discounts below configured minimum profit margin", () => {
    const items: ShopItem[] = [
      {
        id: "slow-cake",
        name: "Plum Cake",
        description: "",
        pricePaise: 10000,
        costPricePaise: 5000,
        stock: 10,
        soldOut: false,
        lastRestockedAt: "2026-11-25T10:00:00.000Z",
      },
      {
        id: "thin-margin",
        name: "Thin Margin Snack",
        description: "",
        pricePaise: 10000,
        costPricePaise: 8300, // 17% margin vs 15% floor -> < 5% discount headroom
        stock: 8,
        soldOut: false,
      },
      {
        id: "no-cost",
        name: "Mystery Item",
        description: "",
        pricePaise: 8000,
        stock: 6,
        soldOut: false,
      },
    ];

    const unsold = computeUnsoldStock(items, [], NOW);
    assert.equal(unsold.slowMovingCount, 3);
    assert.equal(unsold.items[0]?.inventoryAgeDays, 22);
    assert.equal(unsold.items[0]?.ageSource, "restocked");

    const discounts = computeDiscountRecommendations(items, unsold, 1500);
    const cake = discounts.recommendations.find((r) => r.itemId === "slow-cake");
    const thin = discounts.recommendations.find((r) => r.itemId === "thin-margin");
    const noCost = discounts.recommendations.find((r) => r.itemId === "no-cost");

    assert.equal(cake?.status, "recommended");
    assert.equal(cake?.recommendedDiscountPct, 20);
    assert.equal(cake?.expectedSellingPricePaise, 8000);
    assert.equal(cake?.estimatedUnitProfitPaise, 3000);
    assert.ok((cake?.estimatedMarginPercent ?? 0) >= 15);

    assert.equal(thin?.status, "blocked_min_margin");
    assert.equal(thin?.recommendedDiscountPct, 0);

    assert.equal(noCost?.status, "missing_cost");
  });
});

describe("Customer Retention, Demand, Suppliers, Festival & Health Score", () => {
  it("detects declining and inactive customers and flags insufficient data honestly", () => {
    const orders: SellerOrder[] = [
      {
        orderId: "1",
        totalPaise: 6000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Aarti",
        flatNumber: "B-1",
        buyerPhone: "+919811111111",
        createdAt: "2026-11-10T10:00:00.000Z",
      },
      {
        orderId: "2",
        totalPaise: 6000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Rahul",
        flatNumber: "A-2",
        buyerPhone: "+919822222222",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      {
        orderId: "3",
        totalPaise: 6000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Rahul",
        flatNumber: "A-2",
        buyerPhone: "+919822222222",
        createdAt: "2026-12-05T10:00:00.000Z", // 4-day avg gap; 12 days since -> declining!
      },
    ];

    const retention = computeRetentionInsights(orders, 14, NOW);
    assert.equal(retention.hasSufficientData, true);
    assert.equal(retention.inactiveCount, 1);
    assert.equal(retention.decliningCount, 1);

    const lowData = computeRetentionInsights(orders.slice(0, 1), 14, NOW);
    assert.equal(lowData.hasSufficientData, false);
  });

  it("compares real supplier quotes without inventing prices and groups demand requests", () => {
    const suppliers: SupplierRecord[] = [
      { id: "s1", name: "Wholesale Mandi", phone: "", notes: "", createdAt: "" },
      { id: "s2", name: "Local Depot", phone: "", notes: "", createdAt: "" },
    ];
    const entries: SupplierPriceEntry[] = [
      {
        id: "p1",
        supplierId: "s1",
        supplierName: "Wholesale Mandi",
        itemId: null,
        productName: "Basmati Rice",
        normalizedProduct: "basmati rice",
        unitPricePaise: 9000,
        unitLabel: "kg",
        notes: "",
        recordedAt: "2026-12-10T10:00:00.000Z",
      },
      {
        id: "p2",
        supplierId: "s2",
        supplierName: "Local Depot",
        itemId: null,
        productName: "Basmati Rice",
        normalizedProduct: "basmati rice",
        unitPricePaise: 10500,
        unitLabel: "kg",
        notes: "",
        recordedAt: "2026-12-11T10:00:00.000Z",
      },
    ];
    const comp = computeSupplierComparisons(suppliers, entries);
    assert.equal(comp.comparisons[0]?.cheapestSupplierName, "Wholesale Mandi");
    assert.equal(comp.comparisons[0]?.potentialSavingsPaise, 1500);

    const demandRows: DemandRequestRecord[] = [
      {
        id: "d1",
        itemName: "Ragi Dosa",
        normalizedName: "ragi dosa",
        buyerNote: "Morning",
        buyerPhone: "",
        status: "open",
        createdAt: "2026-12-16T08:00:00.000Z",
      },
      {
        id: "d2",
        itemName: "Ragi  Dosa",
        normalizedName: "ragi dosa",
        buyerNote: "",
        buyerPhone: "",
        status: "open",
        createdAt: "2026-12-17T08:00:00.000Z",
      },
    ];
    const demandSummary = computeCustomerDemandSummary(demandRows, []);
    assert.equal(demandSummary.insights[0]?.totalRequests, 2);
    assert.equal(demandSummary.insights[0]?.openRequests, 2);
  });

  it("refuses to invent festival stock forecasts when historical orders are insufficient", () => {
    const items: ShopItem[] = [
      {
        id: "cake",
        name: "Christmas Cake",
        description: "",
        pricePaise: 25000,
        stock: 5,
        soldOut: false,
        category: "Bakery",
      },
    ];
    const lowHistory = computeFestivalDemand(items, [], NOW);
    assert.equal(lowHistory.hasSufficientHistory, false);
    assert.equal(lowHistory.suggestions[0]?.recommendedStockQty, null);
    assert.equal(
      lowHistory.suggestions[0]?.predictionStatus,
      "insufficient_historical_data",
    );

    // Health score produces 4 pillars summing to overallScore
    const profit = computeProfitAnalysis(items, [], []);
    const unsold = computeUnsoldStock(items, [], NOW);
    const retention = computeRetentionInsights([], 14, NOW);
    const health = computeBusinessHealthScore({
      items,
      orders: [],
      profit,
      unsoldStock: unsold,
      retention,
      minProfitMarginBps: 1500,
      now: NOW,
    });
    assert.equal(health.pillars.length, 4);
    assert.equal(
      health.overallScore,
      health.pillars.reduce((sum, p) => sum + p.score, 0),
    );
  });
});

describe("BI math edge-case regressions", () => {
  it("profit: picks newest unitCostPaise, handles 0-paise loyalty-covered cost, scales partial-coverage expenses, and allocates product discounts", () => {
    const items: ShopItem[] = [
      { id: "a", name: "Item A", description: "", pricePaise: 6000, stock: 10, soldOut: false },
      { id: "b", name: "Item B", description: "", pricePaise: 4000, stock: 10, soldOut: false },
    ];

    // Newest-first vs unordered timestamps: newest order's unitCostPaise (1800) must win for latestKnownUnitCost
    const multiCostOrders: SellerOrder[] = [
      {
        orderId: "older",
        totalPaise: 6000,
        lines: [{ itemId: "a", name: "Item A", quantity: 1, unitPricePaise: 6000, unitCostPaise: 1000 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "A",
        flatNumber: "1",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      {
        orderId: "newer",
        totalPaise: 6000,
        lines: [{ itemId: "a", name: "Item A", quantity: 1, unitPricePaise: 6000, unitCostPaise: 1800 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "B",
        flatNumber: "2",
        createdAt: "2026-12-15T10:00:00.000Z",
      },
    ];
    const newestProfit = computeProfitAnalysis(items, multiCostOrders, []);
    assert.equal(newestProfit.productProfitability.find((p) => p.itemId === "a")?.costPricePaise, 1800);

    // 0-paise loyalty-covered order still records COGS and negative gross profit
    const zeroRevenueOrder: SellerOrder[] = [
      {
        orderId: "free",
        totalPaise: 0,
        loyaltyDiscountPaise: 6000,
        lines: [{ itemId: "a", name: "Item A", quantity: 1, unitPricePaise: 6000, unitCostPaise: 2500 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "C",
        flatNumber: "3",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];
    const zeroProfit = computeProfitAnalysis(items, zeroRevenueOrder, []);
    assert.equal(zeroProfit.knownCostRevenuePaise, 0);
    assert.equal(zeroProfit.knownCogsPaise, 2500);
    assert.equal(zeroProfit.grossProfitPaise, -2500);
    assert.equal(zeroProfit.costCoveragePercent, 100);
    assert.equal(zeroProfit.grossMarginPercent, null);
    assert.equal(zeroProfit.netMarginPercent, null);

    // Partial coverage (50% of raw revenue) scales expenses proportionally & discount allocates across lines
    const partialOrders: SellerOrder[] = [
      {
        orderId: "mix",
        totalPaise: 9000,
        loyaltyDiscountPaise: 1000, // 600 allocated to a, 400 allocated to b
        lines: [
          { itemId: "a", name: "Item A", quantity: 1, unitPricePaise: 6000, unitCostPaise: 2000 },
          { itemId: "b", name: "Item B", quantity: 1, unitPricePaise: 4000 }, // missing cost
        ],
        status: "confirmed",
        paymentMethod: "cod",
        paymentStatus: "paid",
        buyerName: "D",
        flatNumber: "4",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];
    const partialExpenses: ShopExpense[] = [
      { id: "e1", title: "Rent", category: "Fixed", amountPaise: 3000, incurredOn: "2026-12-16", notes: "", createdAt: "" },
    ];
    const partialProfit = computeProfitAnalysis(items, partialOrders, partialExpenses);
    assert.equal(partialProfit.costCoveragePercent, 60); // 6000 / 10000
    assert.equal(partialProfit.knownCostRevenuePaise, 5400); // 6000 - 600
    assert.equal(partialProfit.knownCogsPaise, 2000);
    assert.equal(partialProfit.grossProfitPaise, 3400);
    assert.equal(partialProfit.netProfitPaise, 3400 - 1800); // 3000 * 0.6 = 1800
    assert.equal(partialProfit.productProfitability.find((p) => p.itemId === "a")?.revenuePaise, 5400);
    assert.equal(partialProfit.productProfitability.find((p) => p.itemId === "b")?.revenuePaise, 3600);
  });

  it("stock: ignores future orders, computes days of supply from unrounded velocity, and does not flag <7d restocked items as dead_stock", () => {
    const items: ShopItem[] = [
      {
        id: "slow-item",
        name: "Slow Item",
        description: "",
        pricePaise: 5000,
        stock: 10,
        soldOut: false,
        lastRestockedAt: "2026-11-01T10:00:00.000Z",
      },
      {
        id: "fresh-item",
        name: "Fresh Item",
        description: "",
        pricePaise: 5000,
        stock: 12,
        soldOut: false,
        lastRestockedAt: "2026-12-14T12:00:00.000Z", // 3 days before NOW
      },
    ];
    const orders: SellerOrder[] = [
      {
        orderId: "past-1",
        totalPaise: 5000,
        lines: [{ itemId: "slow-item", name: "Slow Item", quantity: 1, unitPricePaise: 5000 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "A",
        flatNumber: "1",
        createdAt: "2026-12-10T10:00:00.000Z",
      },
      {
        orderId: "future-1",
        totalPaise: 5000,
        lines: [{ itemId: "fresh-item", name: "Fresh Item", quantity: 5, unitPricePaise: 5000 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "B",
        flatNumber: "2",
        createdAt: "2026-12-20T10:00:00.000Z", // after NOW -> ignored
      },
    ];

    const summary = computeUnsoldStock(items, orders, NOW);
    const slow = summary.items.find((i) => i.itemId === "slow-item");
    const fresh = summary.items.find((i) => i.itemId === "fresh-item");

    // 1 / 30 = 0.0333... -> rounded dailyVelocity = 0.03, but days of supply uses unrounded -> 10 / (1/30) = 300 (not 333)
    assert.equal(slow?.dailyVelocity, 0.03);
    assert.equal(slow?.estimatedDaysOfSupply, 300);

    // Future order ignored (unitsSold30d === 0), and <7d age keeps status healthy (not dead_stock)
    assert.equal(fresh?.unitsSold30d, 0);
    assert.equal(fresh?.inventoryAgeDays, 3);
    assert.equal(fresh?.status, "healthy");
  });

  it("discounts: avoids IEEE-754 floor off-by-one for 290/1000 -> 29% and 570/1000 -> 57%", () => {
    const items: ShopItem[] = [
      {
        id: "d29",
        name: "Discount 29",
        description: "",
        pricePaise: 1000,
        costPricePaise: 710, // (1000 - 710) = 290 -> 29%
        minMarginBps: 0,
        stock: 10,
        soldOut: false,
      },
      {
        id: "d57",
        name: "Discount 57",
        description: "",
        pricePaise: 1000,
        costPricePaise: 430, // (1000 - 430) = 570 -> 57%
        minMarginBps: 0,
        stock: 10,
        soldOut: false,
      },
    ];
    const unsold = computeUnsoldStock(items, [], NOW);
    const rec = computeDiscountRecommendations(items, unsold, 0);
    assert.equal(rec.recommendations.find((r) => r.itemId === "d29")?.maxSafeDiscountPct, 29);
    assert.equal(rec.recommendations.find((r) => r.itemId === "d57")?.maxSafeDiscountPct, 57);
  });

  it("festival: uses IST 00:00-05:29 day boundary, includes idle tail in span, and avoids Math.max(stock, ...) inflation", () => {
    const items: ShopItem[] = [
      {
        id: "laddu",
        name: "Besan Laddu",
        description: "",
        pricePaise: 10000,
        stock: 100,
        soldOut: false,
        category: "Snacks",
      },
    ];

    // 2026-12-24T18:45:00Z is 2026-12-25T00:15:00+05:30 (Christmas Day in IST!)
    const istChristmasMidnight = new Date("2026-12-24T18:45:00.000Z");
    const istRes = computeFestivalDemand(items, [], istChristmasMidnight);
    const xmas = istRes.upcomingFestivals.find((f) => f.id === "christmas-2026");
    assert.equal(xmas?.daysAway, 0);

    // 10 orders placed 25..20 days before NOW (idle tail of 20 days up to NOW)
    const orders: SellerOrder[] = Array.from({ length: 10 }, (_, idx) => ({
      orderId: `f-${idx}`,
      totalPaise: 20000,
      lines: [{ itemId: "laddu", name: "Besan Laddu", quantity: 2, unitPricePaise: 10000 }],
      status: "confirmed" as const,
      paymentMethod: "upi" as const,
      paymentStatus: "paid" as const,
      buyerName: "Buyer",
      flatNumber: "A-1",
      createdAt: new Date(NOW.getTime() - (25 - (idx % 5)) * 86_400_000).toISOString(),
    }));

    // At 2026-12-17, next festival is Christmas (categoryFocus includes Snacks -> 1.35 uplift)
    const forecast = computeFestivalDemand(items, orders, NOW);
    assert.equal(forecast.hasSufficientHistory, true);
    assert.equal(forecast.historySpanDays, 25); // includes idle tail up to NOW
    const laddu = forecast.suggestions[0]!;
    assert.equal(laddu.historicalAvgDailyUnits, Number((20 / 25).toFixed(2))); // 0.8
    // ceil(0.8 * 3 * 1.35) = ceil(3.24) = 4, NOT inflated to stock (100)
    assert.equal(laddu.recommendedStockQty, 4);
    assert.equal(laddu.additionalUnitsNeeded, 0);
  });

  it("health: covers confirmedOrderCount === 0 cost baseline, inStockCount === 0, all-pending orders, and 100%-discounted cost-covered order", () => {
    const costedItems: ShopItem[] = [
      { id: "dosa", name: "Dosa", description: "", pricePaise: 6000, costPricePaise: 2500, stock: 5, soldOut: false },
    ];
    const zeroOrderHealth = computeBusinessHealthScore({
      items: costedItems,
      orders: [],
      profit: computeProfitAnalysis(costedItems, [], []),
      unsoldStock: computeUnsoldStock(costedItems, [], NOW),
      retention: computeRetentionInsights([], 14, NOW),
      minProfitMarginBps: 1500,
      now: NOW,
    });
    const profZero = zeroOrderHealth.pillars.find((p) => p.id === "profitability");
    assert.equal(profZero?.score, 8);
    assert.equal(profZero?.status, "incomplete_data");

    const outOfStockItems: ShopItem[] = [
      { id: "dosa", name: "Dosa", description: "", pricePaise: 6000, costPricePaise: 2500, stock: 0, soldOut: true },
    ];
    const pendingOrders: SellerOrder[] = [
      {
        orderId: "pend-1",
        totalPaise: 6000,
        lines: [{ itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 6000, unitCostPaise: 2500 }],
        status: "pending",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        buyerName: "A",
        flatNumber: "1",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];
    const outAndPendingHealth = computeBusinessHealthScore({
      items: outOfStockItems,
      orders: pendingOrders,
      profit: computeProfitAnalysis(outOfStockItems, pendingOrders, []),
      unsoldStock: computeUnsoldStock(outOfStockItems, pendingOrders, NOW),
      retention: computeRetentionInsights(pendingOrders, 14, NOW),
      minProfitMarginBps: 1500,
      now: NOW,
    });
    assert.equal(outAndPendingHealth.pillars.find((p) => p.id === "inventory")?.score, 0);
    assert.equal(outAndPendingHealth.pillars.find((p) => p.id === "sales")?.score, 5);
    assert.equal(outAndPendingHealth.pillars.find((p) => p.id === "sales")?.status, "incomplete_data");

    // 100%-discounted cost-covered order (netMarginPercent === null, costCoveragePercent === 100)
    const freeCostOrders: SellerOrder[] = [
      {
        orderId: "free-1",
        totalPaise: 0,
        loyaltyDiscountPaise: 6000,
        lines: [{ itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 6000, unitCostPaise: 2500 }],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "A",
        flatNumber: "1",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ];
    const freeHealth = computeBusinessHealthScore({
      items: costedItems,
      orders: freeCostOrders,
      profit: computeProfitAnalysis(costedItems, freeCostOrders, []),
      unsoldStock: computeUnsoldStock(costedItems, freeCostOrders, NOW),
      retention: computeRetentionInsights(freeCostOrders, 14, NOW),
      minProfitMarginBps: 1500,
      now: NOW,
    });
    const profFree = freeHealth.pillars.find((p) => p.id === "profitability");
    assert.equal(profFree?.score, 5);
    assert.equal(profFree?.status, "needs_attention");
  });

  it("retention: ignores pending and future orders, keeps <1d same-day gap, and picks latest chronological buyerName", () => {
    const orders: SellerOrder[] = [
      {
        orderId: "r-new",
        totalPaise: 6000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Priya Latest",
        flatNumber: "B-202",
        buyerPhone: "+919855551111",
        createdAt: "2026-12-13T12:00:00.000Z",
      },
      // Older order appearing later in array must NOT overwrite buyerName/flatNumber
      {
        orderId: "r-old",
        totalPaise: 4000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Priya Old",
        flatNumber: "A-101",
        buyerPhone: "+919855551111",
        createdAt: "2026-12-13T00:00:00.000Z", // 0.5 day gap (< 1 day)
      },
      {
        orderId: "r-pending",
        totalPaise: 9000,
        lines: [],
        status: "pending",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        buyerName: "Pending Ghost",
        flatNumber: "C-1",
        buyerPhone: "+919855552222",
        createdAt: "2026-12-16T10:00:00.000Z",
      },
      {
        orderId: "r-future",
        totalPaise: 9000,
        lines: [],
        status: "confirmed",
        paymentMethod: "upi",
        paymentStatus: "paid",
        buyerName: "Future Ghost",
        flatNumber: "C-2",
        buyerPhone: "+919855553333",
        createdAt: "2026-12-20T10:00:00.000Z",
      },
    ];

    const summary = computeRetentionInsights(orders, 14, NOW);
    assert.equal(summary.totalCustomers, 1);
    const cust = summary.customers[0]!;
    assert.equal(cust.buyerName, "Priya Latest");
    assert.equal(cust.flatNumber, "B-202");
    assert.equal(cust.orderCount, 2);
    assert.equal(cust.averageGapDays, 0.5);
  });

  it("suppliers: separates incompatible unitLabel quotes and sorts using Date.parse across timezone offsets", () => {
    const suppliers: SupplierRecord[] = [
      { id: "s1", name: "Alpha Mart", phone: "", notes: "", createdAt: "" },
      { id: "s2", name: "Beta Mart", phone: "", notes: "", createdAt: "" },
    ];
    const entries: SupplierPriceEntry[] = [
      {
        id: "q1",
        supplierId: "s1",
        supplierName: "Alpha Mart",
        itemId: null,
        productName: "Cooking Oil",
        normalizedProduct: "cooking oil",
        unitPricePaise: 15000,
        unitLabel: "L",
        notes: "",
        // 10:00+05:30 is 04:30Z (chronologically older than 08:00Z despite string >)
        recordedAt: "2026-12-10T10:00:00+05:30",
      },
      {
        id: "q2",
        supplierId: "s1",
        supplierName: "Alpha Mart",
        itemId: null,
        productName: "Cooking Oil",
        normalizedProduct: "cooking oil",
        unitPricePaise: 16500,
        unitLabel: "L",
        notes: "",
        recordedAt: "2026-12-10T08:00:00.000Z",
      },
      {
        id: "q3",
        supplierId: "s2",
        supplierName: "Beta Mart",
        itemId: null,
        productName: "Cooking Oil",
        normalizedProduct: "cooking oil",
        unitPricePaise: 65000,
        unitLabel: "5L",
        notes: "",
        recordedAt: "2026-12-10T09:00:00.000Z",
      },
    ];

    const summary = computeSupplierComparisons(suppliers, entries);
    // Incompatible unit labels ("L" vs "5L") must produce 2 separate comparisons
    assert.equal(summary.comparisons.length, 2);
    const perLitre = summary.comparisons.find((c) => c.quotes[0]?.unitLabel === "L");
    assert.equal(perLitre?.cheapestPricePaise, 16500); // 08:00Z is newer than 10:00+05:30
    assert.equal(perLitre?.history[0]?.id, "q2");
    assert.equal(perLitre?.potentialSavingsPaise, 0);
  });
});
