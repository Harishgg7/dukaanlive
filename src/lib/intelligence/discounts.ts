import type {
  DiscountOptimizerSummary,
  DiscountRecommendation,
  ShopItem,
  UnsoldStockSummary,
} from "@/lib/contracts";
import { MIN_PRICE_PAISE } from "@/lib/validation";

const CANDIDATE_DISCOUNTS = [25, 20, 15, 10, 5] as const;

/**
 * Recommends profit-protected discounts based on real cost price, configured
 * minimum margin, stock level, and 30-day sales demand.
 */
export function computeDiscountRecommendations(
  items: ShopItem[],
  unsoldStock: UnsoldStockSummary,
  defaultMinMarginBps: number,
): DiscountOptimizerSummary {
  const stockByItemId = new Map(
    unsoldStock.items.map((entry) => [entry.itemId, entry]),
  );

  const recommendations: DiscountRecommendation[] = items
    .filter((item) => !item.archived && item.stock > 0 && !item.soldOut)
    .map((item): DiscountRecommendation => {
      const stockInfo = stockByItemId.get(item.id);
      const unitsSold30d = stockInfo?.unitsSold30d ?? 0;
      const minMarginBps = item.minMarginBps ?? defaultMinMarginBps;
      const costPrice =
        typeof item.costPricePaise === "number" ? item.costPricePaise : null;

      if (costPrice === null) {
        return {
          itemId: item.id,
          name: item.name,
          currentPricePaise: item.pricePaise,
          costPricePaise: null,
          minMarginBps,
          stock: item.stock,
          unitsSold30d,
          status: "missing_cost",
          recommendedDiscountPct: 0,
          expectedSellingPricePaise: item.pricePaise,
          estimatedUnitProfitPaise: null,
          estimatedMarginPercent: null,
          maxSafeDiscountPct: null,
          reason:
            "Add purchase cost on this item to unlock profit-safe discount calculations.",
        };
      }

      // Enforce margin on selling price: (P - C) / P >= minMarginBps / 10000
      const marginDenominator = Math.max(1, 10_000 - minMarginBps);
      const minAllowedPricePaise = Math.max(
        MIN_PRICE_PAISE,
        Math.ceil((costPrice * 10_000) / marginDenominator),
      );

      const maxSafeDiscountPct =
        item.pricePaise > 0
          ? Math.max(
              0,
              Math.floor(
                ((item.pricePaise - minAllowedPricePaise) * 100) /
                  item.pricePaise,
              ),
            )
          : 0;
      const currentUnitProfit = item.pricePaise - costPrice;
      const currentMarginPct =
        item.pricePaise > 0
          ? Number(((currentUnitProfit / item.pricePaise) * 100).toFixed(1))
          : 0;

      const stockStatus = stockInfo?.status ?? "healthy";
      if (stockStatus === "healthy") {
        return {
          itemId: item.id,
          name: item.name,
          currentPricePaise: item.pricePaise,
          costPricePaise: costPrice,
          minMarginBps,
          stock: item.stock,
          unitsSold30d,
          status: "healthy_demand",
          recommendedDiscountPct: 0,
          expectedSellingPricePaise: item.pricePaise,
          estimatedUnitProfitPaise: currentUnitProfit,
          estimatedMarginPercent: currentMarginPct,
          maxSafeDiscountPct,
          reason: "Demand is healthy — no discount needed to preserve full margin.",
        };
      }

      if (maxSafeDiscountPct < 5) {
        return {
          itemId: item.id,
          name: item.name,
          currentPricePaise: item.pricePaise,
          costPricePaise: costPrice,
          minMarginBps,
          stock: item.stock,
          unitsSold30d,
          status: "blocked_min_margin",
          recommendedDiscountPct: 0,
          expectedSellingPricePaise: item.pricePaise,
          estimatedUnitProfitPaise: currentUnitProfit,
          estimatedMarginPercent: currentMarginPct,
          maxSafeDiscountPct,
          reason: `Discount blocked: current margin (${currentMarginPct}%) has less than 5% headroom above your ${(minMarginBps / 100).toFixed(1)}% minimum margin floor.`,
        };
      }

      const targetPct =
        stockStatus === "dead_stock"
          ? 20
          : stockStatus === "excess"
            ? 15
            : 10;

      const chosenPct =
        CANDIDATE_DISCOUNTS.find(
          (pct) => pct <= targetPct && pct <= maxSafeDiscountPct,
        ) ?? Math.min(maxSafeDiscountPct, 5);

      const discountedRaw = Math.round(
        (item.pricePaise * (100 - chosenPct)) / 100,
      );
      const expectedSellingPricePaise = Math.max(
        minAllowedPricePaise,
        discountedRaw,
      );
      const estimatedUnitProfitPaise = expectedSellingPricePaise - costPrice;
      const estimatedMarginPercent =
        expectedSellingPricePaise > 0
          ? Number(
              (
                (estimatedUnitProfitPaise / expectedSellingPricePaise) *
                100
              ).toFixed(1),
            )
          : 0;

      return {
        itemId: item.id,
        name: item.name,
        currentPricePaise: item.pricePaise,
        costPricePaise: costPrice,
        minMarginBps,
        stock: item.stock,
        unitsSold30d,
        status: "recommended",
        recommendedDiscountPct: chosenPct,
        expectedSellingPricePaise,
        estimatedUnitProfitPaise,
        estimatedMarginPercent,
        maxSafeDiscountPct,
        reason: `${stockStatus === "dead_stock" ? "No sales in 30 days" : "Slow-moving stock"} (${item.stock} units). ${chosenPct}% off stays above your ${(minMarginBps / 100).toFixed(1)}% margin floor.`,
      };
    })
    .sort((a, b) => {
      const rank = {
        recommended: 0,
        blocked_min_margin: 1,
        missing_cost: 2,
        healthy_demand: 3,
      };
      return rank[a.status] - rank[b.status];
    });

  return {
    defaultMinMarginBps,
    recommendations,
  };
}
