import type {
  ProfitAnalysisSummary,
  ProfitItemRow,
  SellerOrder,
  ShopExpense,
  ShopItem,
} from "@/lib/contracts";

/**
 * Computes Smart Profit Analysis strictly from real confirmed orders,
 * recorded item/line costs, and seller-entered expenses. Never invents costs.
 */
export function computeProfitAnalysis(
  items: ShopItem[],
  orders: SellerOrder[],
  expenses: ShopExpense[],
): ProfitAnalysisSummary {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const confirmedOrders = orders.filter((order) => order.status === "confirmed");

  let totalRevenuePaise = 0;
  let loyaltyDiscountGivenPaise = 0;
  let knownCostRevenuePaise = 0;
  let knownCogsPaise = 0;

  type ItemAccum = {
    itemId: string;
    name: string;
    unitsSold: number;
    revenuePaise: number;
    knownCostUnits: number;
    knownCostPaiseTotal: number;
    latestKnownUnitCost: number | null;
  };

  const byItem = new Map<string, ItemAccum>();

  for (const order of confirmedOrders) {
    totalRevenuePaise += order.totalPaise;
    loyaltyDiscountGivenPaise += order.loyaltyDiscountPaise ?? 0;

    for (const line of order.lines) {
      const catalogItem = itemById.get(line.itemId);
      const unitCost =
        typeof line.unitCostPaise === "number"
          ? line.unitCostPaise
          : typeof catalogItem?.costPricePaise === "number"
            ? catalogItem.costPricePaise
            : null;

      const lineRevenue = line.unitPricePaise * line.quantity;
      const existing = byItem.get(line.itemId) ?? {
        itemId: line.itemId,
        name: catalogItem?.name ?? line.name,
        unitsSold: 0,
        revenuePaise: 0,
        knownCostUnits: 0,
        knownCostPaiseTotal: 0,
        latestKnownUnitCost: null,
      };

      existing.unitsSold += line.quantity;
      existing.revenuePaise += lineRevenue;

      if (unitCost !== null) {
        existing.knownCostUnits += line.quantity;
        existing.knownCostPaiseTotal += unitCost * line.quantity;
        existing.latestKnownUnitCost = unitCost;
        knownCostRevenuePaise += lineRevenue;
        knownCogsPaise += unitCost * line.quantity;
      }

      byItem.set(line.itemId, existing);
    }
  }

  // Factor loyalty discounts into total net revenue when calculating shop gross profit.
  const totalExpensesPaise = expenses.reduce(
    (sum, expense) => sum + expense.amountPaise,
    0,
  );

  const rawLineRevenue = Array.from(byItem.values()).reduce(
    (sum, entry) => sum + entry.revenuePaise,
    0,
  );
  const costCoveragePercent =
    rawLineRevenue > 0
      ? Math.round((knownCostRevenuePaise / rawLineRevenue) * 100)
      : items.filter((item) => !item.archived).length > 0
        ? Math.round(
            (items.filter(
              (item) => !item.archived && typeof item.costPricePaise === "number",
            ).length /
              items.filter((item) => !item.archived).length) *
              100,
          )
        : 0;

  const hasAnyCostCoverage = knownCostRevenuePaise > 0;
  // Adjust known-cost gross profit proportionally for any loyalty discounts on confirmed orders.
  const discountRatio =
    rawLineRevenue > 0 ? loyaltyDiscountGivenPaise / rawLineRevenue : 0;
  const adjustedKnownRevenue = Math.max(
    0,
    Math.round(knownCostRevenuePaise * (1 - discountRatio)),
  );

  const grossProfitPaise = hasAnyCostCoverage
    ? adjustedKnownRevenue - knownCogsPaise
    : null;
  const netProfitPaise =
    grossProfitPaise !== null ? grossProfitPaise - totalExpensesPaise : null;

  const grossMarginPercent =
    grossProfitPaise !== null && adjustedKnownRevenue > 0
      ? Number(((grossProfitPaise / adjustedKnownRevenue) * 100).toFixed(1))
      : null;

  const netMarginPercent =
    netProfitPaise !== null && adjustedKnownRevenue > 0
      ? Number(((netProfitPaise / adjustedKnownRevenue) * 100).toFixed(1))
      : null;

  const itemsMissingCost = items
    .filter((item) => !item.archived && typeof item.costPricePaise !== "number")
    .map((item) => ({ itemId: item.id, name: item.name }));

  const productProfitability: ProfitItemRow[] = Array.from(byItem.values())
    .map((entry) => {
      const hasFullOrPartialCost = entry.knownCostUnits > 0;
      const cogsPaise = hasFullOrPartialCost ? entry.knownCostPaiseTotal : null;
      // Only compute per-item profit if all sold units have cost data.
      const hasCompleteItemCost = entry.knownCostUnits === entry.unitsSold;
      const itemProfit =
        hasCompleteItemCost && cogsPaise !== null
          ? entry.revenuePaise - cogsPaise
          : null;
      const marginPercent =
        itemProfit !== null && entry.revenuePaise > 0
          ? Number(((itemProfit / entry.revenuePaise) * 100).toFixed(1))
          : null;

      return {
        itemId: entry.itemId,
        name: entry.name,
        unitsSold: entry.unitsSold,
        revenuePaise: entry.revenuePaise,
        costPricePaise:
          itemById.get(entry.itemId)?.costPricePaise ??
          entry.latestKnownUnitCost,
        cogsPaise,
        grossProfitPaise: itemProfit,
        marginPercent,
        hasCostData: hasCompleteItemCost,
      };
    })
    .sort((a, b) => b.revenuePaise - a.revenuePaise);

  return {
    confirmedOrderCount: confirmedOrders.length,
    totalRevenuePaise,
    loyaltyDiscountGivenPaise,
    knownCostRevenuePaise,
    knownCogsPaise,
    totalExpensesPaise,
    grossProfitPaise,
    netProfitPaise,
    grossMarginPercent,
    netMarginPercent,
    costCoveragePercent,
    itemsMissingCost,
    productProfitability,
  };
}
