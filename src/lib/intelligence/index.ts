import type {
  AiCoachSnapshot,
  AiCoachSuggestion,
  BiSettings,
  DemandRequestRecord,
  SellerIntelligencePayload,
  SellerLoyaltySummary,
  SellerOrder,
  ShopExpense,
  ShopItem,
  SupplierPriceEntry,
  SupplierRecord,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";

import { computeCustomerDemandSummary } from "./demand";
import { computeDiscountRecommendations } from "./discounts";
import { computeFestivalDemand } from "./festival";
import { computeBusinessHealthScore } from "./health";
import { computeProfitAnalysis } from "./profit";
import { computeRetentionInsights } from "./retention";
import { computeSupplierComparisons } from "./suppliers";
import { computeUnsoldStock } from "./stock";

export {
  computeBusinessHealthScore,
  computeCustomerDemandSummary,
  computeDiscountRecommendations,
  computeFestivalDemand,
  computeProfitAnalysis,
  computeRetentionInsights,
  computeSupplierComparisons,
  computeUnsoldStock,
};

export type ComputeSellerIntelligenceInput = {
  items: ShopItem[];
  orders: SellerOrder[];
  expenses: ShopExpense[];
  demandRequests: DemandRequestRecord[];
  suppliers: SupplierRecord[];
  supplierPrices: SupplierPriceEntry[];
  loyalty: SellerLoyaltySummary;
  biSettings: BiSettings;
  coach: AiCoachSnapshot | null;
  isSampleData?: boolean;
  now?: Date;
};

export function computeSellerIntelligence(
  input: ComputeSellerIntelligenceInput,
): SellerIntelligencePayload {
  const now = input.now ?? new Date();
  const profit = computeProfitAnalysis(
    input.items,
    input.orders,
    input.expenses,
  );
  const unsoldStock = computeUnsoldStock(input.items, input.orders, now);
  const discounts = computeDiscountRecommendations(
    input.items,
    unsoldStock,
    input.biSettings.minProfitMarginBps,
  );
  const demand = computeCustomerDemandSummary(
    input.demandRequests,
    input.items,
  );
  const suppliers = computeSupplierComparisons(
    input.suppliers,
    input.supplierPrices,
  );
  const retention = computeRetentionInsights(
    input.orders,
    input.biSettings.retentionInactiveDays,
    now,
  );
  const festival = computeFestivalDemand(input.items, input.orders, now);
  const healthScore = computeBusinessHealthScore({
    items: input.items,
    orders: input.orders,
    profit,
    unsoldStock,
    retention,
    minProfitMarginBps: input.biSettings.minProfitMarginBps,
    now,
  });

  return {
    generatedAt: now.toISOString(),
    isSampleData: Boolean(input.isSampleData),
    biSettings: input.biSettings,
    healthScore,
    coach: input.coach,
    profit,
    unsoldStock,
    discounts,
    demand,
    suppliers,
    retention,
    festival,
    loyalty: input.loyalty,
    expenses: input.expenses,
  };
}

/**
 * Deterministic rule-based coach summary used only as an explicitly labeled
 * fallback when Adaption AI is unconfigured or unavailable. Never presented as
 * an AI prediction.
 */
export function buildRuleBasedCoachSuggestion(
  payload: Omit<SellerIntelligencePayload, "coach">,
): AiCoachSuggestion {
  const topSeller = payload.profit.productProfitability[0];
  const itemsToPromote: string[] = [];
  if (topSeller) {
    itemsToPromote.push(
      `Feature "${topSeller.name}" (${topSeller.unitsSold} sold, ${formatPaise(topSeller.revenuePaise)} revenue) as a top pick.`,
    );
  }
  const firstOpenDemand = payload.demand.insights.find(
    (entry) => entry.openRequests > 0,
  );
  if (firstOpenDemand) {
    itemsToPromote.push(
      `Add "${firstOpenDemand.displayName}" — requested ${firstOpenDemand.openRequests} time(s) by buyers.`,
    );
  }

  const underperformingItems = payload.unsoldStock.items
    .filter((item) => item.status !== "healthy")
    .slice(0, 3)
    .map(
      (item) =>
        `${item.name}: ${item.stock} in stock, ${item.unitsSold30d} sold in 30d (${item.status.replace("_", " ")}).`,
    );

  const operationalActions: string[] = [
    ...payload.healthScore.actionableSuggestions.slice(0, 3),
  ];
  const topSaving = payload.suppliers.comparisons[0];
  if (topSaving && topSaving.potentialSavingsPaise > 0) {
    operationalActions.push(
      `Switch ${topSaving.productName} sourcing to ${topSaving.cheapestSupplierName} to save up to ${formatPaise(topSaving.potentialSavingsPaise)} per unit.`,
    );
  }
  if (operationalActions.length === 0) {
    operationalActions.push(
      "Keep item costs, stock counts, and order confirmations updated daily for sharper insights.",
    );
  }

  const headline =
    payload.healthScore.overallScore >= 75
      ? `Shop health ${payload.healthScore.overallScore}/100 (${payload.healthScore.grade}) — strong momentum`
      : `Shop health ${payload.healthScore.overallScore}/100 (${payload.healthScore.grade}) — ${payload.healthScore.actionableSuggestions.length || 1} focus area(s)`;

  const dailySummary = `Rule-based daily summary from ${payload.profit.confirmedOrderCount} confirmed orders (${formatPaise(payload.profit.totalRevenuePaise)} revenue). ${
    payload.profit.netProfitPaise !== null
      ? `Estimated net profit: ${formatPaise(payload.profit.netProfitPaise)}.`
      : "Add item purchase costs to unlock real net profit tracking."
  }`;

  return {
    headline,
    dailySummary,
    itemsToPromote,
    underperformingItems,
    operationalActions: operationalActions.slice(0, 5),
  };
}
