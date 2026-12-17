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
