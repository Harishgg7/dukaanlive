import type {
  SupplierComparisonSummary,
  SupplierPriceEntry,
  SupplierProductComparison,
  SupplierQuoteComparison,
  SupplierRecord,
} from "@/lib/contracts";
import { normalizeLookupKey } from "@/lib/validation";

/**
 * Compares real seller-entered supplier quotes by product, highlighting the
 * cheapest available supplier, price differences, and full quote history.
 * Never invents supplier prices.
 */
export function computeSupplierComparisons(
  suppliers: SupplierRecord[],
  entries: SupplierPriceEntry[],
): SupplierComparisonSummary {
  const grouped = new Map<string, SupplierPriceEntry[]>();

  for (const entry of entries) {
    const key = entry.normalizedProduct || normalizeLookupKey(entry.productName);
    const list = grouped.get(key) ?? [];
    list.push(entry);
    grouped.set(key, list);
  }

  const comparisons: SupplierProductComparison[] = [];

  for (const [normalizedProduct, productEntries] of grouped.entries()) {
    const sortedHistory = [...productEntries].sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt),
    );
    const latestBySupplier = new Map<string, SupplierPriceEntry>();
    for (const entry of sortedHistory) {
      if (!latestBySupplier.has(entry.supplierId)) {
        latestBySupplier.set(entry.supplierId, entry);
      }
    }

    const latestQuotes = Array.from(latestBySupplier.values()).sort(
      (a, b) => a.unitPricePaise - b.unitPricePaise,
    );
    const cheapest = latestQuotes[0];
    if (!cheapest) continue;

    const highest = latestQuotes[latestQuotes.length - 1] ?? cheapest;
    const quotes: SupplierQuoteComparison[] = latestQuotes.map((quote) => {
      const delta = quote.unitPricePaise - cheapest.unitPricePaise;
      const deltaPercent =
        cheapest.unitPricePaise > 0
          ? Number(((delta / cheapest.unitPricePaise) * 100).toFixed(1))
          : 0;
      return {
        supplierId: quote.supplierId,
        supplierName: quote.supplierName,
        unitPricePaise: quote.unitPricePaise,
        unitLabel: quote.unitLabel,
        recordedAt: quote.recordedAt,
        deltaFromCheapestPaise: delta,
        deltaPercent,
        isCheapest: quote.supplierId === cheapest.supplierId,
      };
    });

    comparisons.push({
      normalizedProduct,
      productName: sortedHistory[0]?.productName ?? cheapest.productName,
      itemId: sortedHistory.find((entry) => entry.itemId)?.itemId ?? null,
      cheapestSupplierId: cheapest.supplierId,
      cheapestSupplierName: cheapest.supplierName,
      cheapestPricePaise: cheapest.unitPricePaise,
      highestPricePaise: highest.unitPricePaise,
      potentialSavingsPaise: Math.max(
        0,
        highest.unitPricePaise - cheapest.unitPricePaise,
      ),
      quotes,
      history: sortedHistory,
    });
  }

  comparisons.sort((a, b) => b.potentialSavingsPaise - a.potentialSavingsPaise);

  const recentHistory = [...entries]
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    .slice(0, 30);

  return {
    suppliers,
    comparisons,
    recentHistory,
  };
}
