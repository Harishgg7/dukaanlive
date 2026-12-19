import { isAcceptedOrderStatus } from "@/lib/orderStatus";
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
  const confirmedOrders = orders.filter((order) => isAcceptedOrderStatus(order.status));

  let totalRevenuePaise = 0;
  let loyaltyDiscountGivenPaise = 0;
  let rawLineRevenue = 0;
  let knownCostRawRevenuePaise = 0;
  let knownCostRevenuePaise = 0;
  let knownCogsPaise = 0;
  let knownCostLineCount = 0;
  let totalUnitsSold = 0;
  let knownCostUnitsTotal = 0;

  type ItemAccum = {
    itemId: string;
    name: string;
    unitsSold: number;
    revenuePaise: number;
    knownCostUnits: number;
    knownCostPaiseTotal: number;
    latestKnownUnitCost: number | null;
    latestKnownCostTs: number;
  };

  const byItem = new Map<string, ItemAccum>();

  for (const order of confirmedOrders) {
    totalRevenuePaise += order.totalPaise;
    const orderDiscount = Math.max(0, order.loyaltyDiscountPaise ?? 0);
    loyaltyDiscountGivenPaise += orderDiscount;

    const orderTs = Date.parse(order.createdAt);
    const validOrderTs = Number.isFinite(orderTs);
    const lineRawRevenues = order.lines.map(
      (line) => line.unitPricePaise * line.quantity,
    );
    const orderRawRevenue = lineRawRevenues.reduce((sum, rev) => sum + rev, 0);
    const allocatableDiscount = Math.min(orderRawRevenue, orderDiscount);

    // Allocate the order's loyalty discount proportionally across its lines
    // using largest-remainder integer paise so line net revenues sum exactly.
    const lineDiscounts = new Array<number>(order.lines.length).fill(0);
    if (orderRawRevenue > 0 && allocatableDiscount > 0) {
      let assigned = 0;
      const remainders = lineRawRevenues.map((lineRaw, idx) => {
        const numerator = allocatableDiscount * lineRaw;
        const base = Math.floor(numerator / orderRawRevenue);
        lineDiscounts[idx] = base;
        assigned += base;
        return { idx, rem: numerator % orderRawRevenue };
      });
      const leftover = allocatableDiscount - assigned;
      if (leftover > 0) {
        remainders.sort((a, b) => b.rem - a.rem || a.idx - b.idx);
        for (let i = 0; i < leftover && i < remainders.length; i += 1) {
          const targetIdx = remainders[i]?.idx;
          if (targetIdx !== undefined) {
            lineDiscounts[targetIdx] = (lineDiscounts[targetIdx] ?? 0) + 1;
          }
        }
      }
    }

    for (let idx = 0; idx < order.lines.length; idx += 1) {
      const line = order.lines[idx]!;
      const catalogItem = itemById.get(line.itemId);
      const unitCost =
        typeof line.unitCostPaise === "number"
          ? line.unitCostPaise
          : typeof catalogItem?.costPricePaise === "number"
            ? catalogItem.costPricePaise
            : null;

      const lineRawRevenue = lineRawRevenues[idx] ?? 0;
      const lineNetRevenue = Math.max(
        0,
        lineRawRevenue - (lineDiscounts[idx] ?? 0),
      );
      rawLineRevenue += lineRawRevenue;
      totalUnitsSold += line.quantity;

      const existing = byItem.get(line.itemId) ?? {
        itemId: line.itemId,
        name: catalogItem?.name ?? line.name,
        unitsSold: 0,
        revenuePaise: 0,
        knownCostUnits: 0,
        knownCostPaiseTotal: 0,
        latestKnownUnitCost: null,
        latestKnownCostTs: Number.NEGATIVE_INFINITY,
      };

      existing.unitsSold += line.quantity;
      existing.revenuePaise += lineNetRevenue;

      if (unitCost !== null) {
        knownCostLineCount += 1;
        knownCostUnitsTotal += line.quantity;
        existing.knownCostUnits += line.quantity;
        existing.knownCostPaiseTotal += unitCost * line.quantity;
        // Orders are ordered newest-first (created_at desc); also handle
        // unordered timestamps by preferring chronologically newer orders.
        if (
          existing.latestKnownUnitCost === null ||
          (validOrderTs && orderTs > existing.latestKnownCostTs)
        ) {
          existing.latestKnownUnitCost = unitCost;
          if (validOrderTs) existing.latestKnownCostTs = orderTs;
        }
        knownCostRawRevenuePaise += lineRawRevenue;
        knownCostRevenuePaise += lineNetRevenue;
        knownCogsPaise += unitCost * line.quantity;
      }

      byItem.set(line.itemId, existing);
    }
  }

  const totalExpensesPaise = expenses.reduce(
    (sum, expense) => sum + expense.amountPaise,
    0,
  );

  const activeItems = items.filter((item) => !item.archived);
  const hasAnyCostCoverage = knownCostLineCount > 0;
  const knownCoverageRatio =
    rawLineRevenue > 0
      ? knownCostRawRevenuePaise / rawLineRevenue
      : totalUnitsSold > 0
        ? knownCostUnitsTotal / totalUnitsSold
        : activeItems.length > 0
          ? activeItems.filter((item) => typeof item.costPricePaise === "number")
              .length / activeItems.length
          : 0;
  const costCoveragePercent = Math.round(knownCoverageRatio * 100);

  const adjustedKnownRevenue = knownCostRevenuePaise;
  const grossProfitPaise = hasAnyCostCoverage
    ? adjustedKnownRevenue - knownCogsPaise
    : null;
  // Allocate operating expenses proportionally to cost-covered sales share so
  // partial cost entry does not subtract 100% of shop expenses from a tiny slice.
  const allocatedExpensesPaise = Math.round(
    totalExpensesPaise * knownCoverageRatio,
  );
  const netProfitPaise =
    grossProfitPaise !== null ? grossProfitPaise - allocatedExpensesPaise : null;

  const grossMarginPercent =
    grossProfitPaise !== null && adjustedKnownRevenue > 0
      ? Number(((grossProfitPaise / adjustedKnownRevenue) * 100).toFixed(1))
      : null;

  const netMarginPercent =
    netProfitPaise !== null && adjustedKnownRevenue > 0
      ? Number(((netProfitPaise / adjustedKnownRevenue) * 100).toFixed(1))
      : null;

  const itemsMissingCost = activeItems
    .filter((item) => typeof item.costPricePaise !== "number")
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
