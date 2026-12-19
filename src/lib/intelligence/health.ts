import type {
  BusinessHealthScoreSummary,
  HealthPillar,
  ProfitAnalysisSummary,
  RetentionPredictorSummary,
  SellerOrder,
  ShopItem,
  UnsoldStockSummary,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import { isAcceptedOrderStatus } from "@/lib/orderStatus";

/**
 * Computes a transparent 0–100 Business Health Score across four equal
 * 25-point pillars: Sales Performance, Profitability, Inventory Health, and
 * Customer Retention.
 */
export function computeBusinessHealthScore(params: {
  items: ShopItem[];
  orders: SellerOrder[];
  profit: ProfitAnalysisSummary;
  unsoldStock: UnsoldStockSummary;
  retention: RetentionPredictorSummary;
  minProfitMarginBps: number;
  now?: Date;
}): BusinessHealthScoreSummary {
  const {
    items,
    orders,
    profit,
    unsoldStock,
    retention,
    minProfitMarginBps,
    now = new Date(),
  } = params;

  const suggestions: string[] = [];
  const activeItems = items.filter((item) => !item.archived);

  // 1. Sales Performance (25 pts): 14-day confirmed order volume + non-rejection rate
  const nowMs = now.getTime();
  const cutoff14d = nowMs - 14 * 86_400_000;
  const recentOrders = orders.filter((order) => {
    const ts = Date.parse(order.createdAt);
    return Number.isFinite(ts) && ts >= cutoff14d && ts <= nowMs;
  });
  const recentConfirmed = recentOrders.filter(
    (order) => isAcceptedOrderStatus(order.status),
  );
  const resolvedCount = orders.filter((o) => o.status !== "pending").length;
  const confirmedTotal = orders.filter((o) => isAcceptedOrderStatus(o.status)).length;

  let salesScore = 0;
  let salesStatus: HealthPillar["status"] = "incomplete_data";
  let salesDetail = "No orders recorded yet.";
  if (orders.length > 0) {
    const volumePts = Math.min(15, recentConfirmed.length * 3);
    if (resolvedCount === 0) {
      // Neutral acceptance points when all orders are still pending review.
      salesScore = Math.min(25, volumePts + 5);
      salesStatus = "incomplete_data";
      salesDetail = `${recentConfirmed.length} confirmed orders in 14d; All orders pending review.`;
    } else {
      const acceptanceRate = confirmedTotal / resolvedCount;
      const acceptPts = Math.round(acceptanceRate * 10);
      salesScore = Math.min(25, volumePts + acceptPts);
      salesStatus =
        salesScore >= 19
          ? "strong"
          : salesScore >= 12
            ? "fair"
            : "needs_attention";
      salesDetail = `${recentConfirmed.length} confirmed orders in 14d; ${Math.round(acceptanceRate * 100)}% acceptance rate.`;
    }
    if (recentConfirmed.length < 5) {
      suggestions.push(
        "Boost 14-day order volume by sharing your shop link & QR poster with regular buyers.",
      );
    }
  } else {
    suggestions.push(
      "Share your storefront link to record your first confirmed orders.",
    );
  }

  // 2. Profitability (25 pts): net/gross margin vs configured minProfitMarginBps
  let profitScore = 0;
  let profitStatus: HealthPillar["status"] = "incomplete_data";
  let profitDetail =
    "Missing item purchase costs — cannot verify profitability yet.";
  const targetMarginPct = minProfitMarginBps / 100;

  if (
    profit.confirmedOrderCount > 0 &&
    profit.grossProfitPaise !== null &&
    profit.costCoveragePercent > 0
  ) {
    if (profit.netMarginPercent !== null) {
      const margin = profit.netMarginPercent;
      if (margin >= targetMarginPct + 10) {
        profitScore = 25;
        profitStatus = "strong";
      } else if (margin >= targetMarginPct) {
        profitScore = 20;
        profitStatus = "strong";
      } else if (margin > 0) {
        profitScore = 13;
        profitStatus = "fair";
        suggestions.push(
          `Net margin (${margin}%) is below your ${targetMarginPct}% target. Review supplier quotes and operating expenses.`,
        );
      } else {
        profitScore = 5;
        profitStatus = "needs_attention";
        suggestions.push(
          `Net margin is negative (${margin}%). Trim expenses or adjust underpriced items.`,
        );
      }
      profitDetail = `${margin}% net margin across ${profit.costCoveragePercent}% cost-tracked revenue (target ${targetMarginPct}%).`;
    } else {
      // Cost-tracked orders with ₹0 net revenue (e.g., 100% loyalty-discounted).
      profitScore = 5;
      profitStatus = "needs_attention";
      profitDetail = `${formatPaise(0)} net revenue after discounts across ${profit.costCoveragePercent}% cost-tracked orders (COGS ${formatPaise(profit.knownCogsPaise)}).`;
      suggestions.push(
        "Confirmed orders yielded ₹0 net revenue after discounts while incurring product costs. Review discount limits.",
      );
    }
    if (profit.costCoveragePercent < 100 && profit.itemsMissingCost.length > 0) {
      suggestions.push(
        `Add purchase costs to the remaining ${profit.itemsMissingCost.length} catalog item(s) for 100% profit accuracy.`,
      );
    }
  } else if (profit.itemsMissingCost.length > 0) {
    profitScore = 4;
    profitStatus = "incomplete_data";
    profitDetail = `${profit.itemsMissingCost.length} catalog item(s) missing purchase cost.`;
    suggestions.push(
      "Enter purchase cost on your products so Smart Profit Analyzer can measure real margins.",
    );
  } else if (profit.confirmedOrderCount === 0 && activeItems.length > 0) {
    profitScore = 8;
    profitStatus = "incomplete_data";
    profitDetail =
      "Purchase costs are set — confirm orders to measure real margins.";
  }

  // 3. Inventory Health (25 pts): active items in stock & not slow-moving
  let inventoryScore = 0;
  let inventoryStatus: HealthPillar["status"] = "incomplete_data";
  let inventoryDetail = "Add products to track inventory health.";

  if (activeItems.length > 0) {
    const inStockCount = activeItems.filter(
      (item) => !item.soldOut && item.stock > 0,
    ).length;
    const availabilityRatio = inStockCount / activeItems.length;
    const slowRatio =
      inStockCount > 0 ? unsoldStock.slowMovingCount / inStockCount : 1;
    const availabilityPts = availabilityRatio * 15;
    const velocityPts =
      inStockCount > 0 ? (1 - Math.min(1, slowRatio)) * 10 : 0;

    inventoryScore = Math.max(
      0,
      Math.min(25, Math.round(availabilityPts + velocityPts)),
    );
    inventoryStatus =
      inventoryScore >= 19
        ? "strong"
        : inventoryScore >= 13
          ? "fair"
          : "needs_attention";
    inventoryDetail = `${inStockCount}/${activeItems.length} active items available; ${unsoldStock.slowMovingCount} slow-moving.`;

    if (unsoldStock.slowMovingCount > 0) {
      suggestions.push(
        `Clear ${unsoldStock.slowMovingCount} slow-moving item(s) using margin-safe discounts or daily specials.`,
      );
    }
    if (availabilityRatio < 0.7) {
      suggestions.push(
        "Several menu items are sold out — restock bestsellers or apply a fresh daily template.",
      );
    }
  }

  // 4. Customer Retention (25 pts): repeat ratio & active customer ratio
  let retentionScore = 0;
  let retentionStatus: HealthPillar["status"] = "incomplete_data";
  let retentionDetail = "Not enough repeat order history yet.";

  if (retention.totalCustomers > 0) {
    const repeatRatio = retention.repeatCustomers / retention.totalCustomers;
    const activeCount = Math.max(
      0,
      retention.totalCustomers - retention.inactiveCount,
    );
    const activeRatio = activeCount / retention.totalCustomers;

    retentionScore = Math.min(
      25,
      Math.round(repeatRatio * 15 + activeRatio * 10),
    );
    if (!retention.hasSufficientData) {
      retentionStatus = "incomplete_data";
      retentionDetail = retention.dataNote;
    } else {
      retentionStatus =
        retentionScore >= 18
          ? "strong"
          : retentionScore >= 12
            ? "fair"
            : "needs_attention";
      retentionDetail = `${retention.repeatCustomers}/${retention.totalCustomers} repeat buyers; ${retention.inactiveCount} inactive (>${retention.inactiveThresholdDays}d).`;
    }

    if (retention.inactiveCount > 0 || retention.decliningCount > 0) {
      suggestions.push(
        `Re-engage ${retention.inactiveCount + retention.decliningCount} inactive/declining customer(s) with loyalty rewards.`,
      );
    }
  }

  const pillars: HealthPillar[] = [
    {
      id: "sales",
      label: "Sales Performance",
      score: salesScore,
      maxScore: 25,
      weightPercent: 25,
      status: salesStatus,
      detail: salesDetail,
    },
    {
      id: "profitability",
      label: "Profitability",
      score: profitScore,
      maxScore: 25,
      weightPercent: 25,
      status: profitStatus,
      detail: profitDetail,
    },
    {
      id: "inventory",
      label: "Inventory Health",
      score: inventoryScore,
      maxScore: 25,
      weightPercent: 25,
      status: inventoryStatus,
      detail: inventoryDetail,
    },
    {
      id: "retention",
      label: "Customer Retention",
      score: retentionScore,
      maxScore: 25,
      weightPercent: 25,
      status: retentionStatus,
      detail: retentionDetail,
    },
  ];

  const overallScore = pillars.reduce((sum, pillar) => sum + pillar.score, 0);
  const grade: BusinessHealthScoreSummary["grade"] =
    overallScore >= 80
      ? "Excellent"
      : overallScore >= 60
        ? "Good"
        : overallScore >= 40
          ? "Needs Attention"
          : "Critical";

  const formulaExplanation =
    "Overall Score (0–100) = Sales Performance (25 pts: 14-day confirmed orders + acceptance rate) + Profitability (25 pts: net margin vs minimum margin target) + Inventory Health (25 pts: availability + low slow-moving stock) + Customer Retention (25 pts: repeat ratio + active buyer ratio).";

  return {
    overallScore,
    grade,
    formulaExplanation,
    pillars,
    actionableSuggestions: suggestions.slice(0, 5),
  };
}
