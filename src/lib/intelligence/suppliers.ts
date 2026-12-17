import type {
  SupplierComparisonSummary,
  SupplierPriceEntry,
  SupplierProductComparison,
  SupplierQuoteComparison,
  SupplierRecord,
} from "@/lib/contracts";
import { normalizeLookupKey } from "@/lib/validation";

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Compares real seller-entered supplier quotes by product and unit,
 * highlighting the cheapest available supplier, price differences, and full
 * quote history. Never invents supplier prices.
 */
export function computeSupplierComparisons(
  suppliers: SupplierRecord[],
  entries: SupplierPriceEntry[],
): SupplierComparisonSummary {
  const grouped = new Map<
    string,
    { normalizedProduct: string; entries: SupplierPriceEntry[] }
  >();

  for (const entry of entries) {
    const normalizedProduct =
      entry.normalizedProduct || normalizeLookupKey(entry.productName);
    const normalizedUnit =
      normalizeLookupKey(entry.unitLabel || "unit") || "unit";
    const key = `${normalizedProduct}::${normalizedUnit}`;
    const existing = grouped.get(key) ?? { normalizedProduct, entries: [] };
    existing.entries.push(entry);
    grouped.set(key, existing);
  }

  const comparisons: SupplierProductComparison[] = [];

  for (const { normalizedProduct, entries: productEntries } of grouped.values()) {
    const sortedHistory = [...productEntries].sort(
      (a, b) => parseTimestampMs(b.recordedAt) - parseTimestampMs(a.recordedAt),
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
    .sort(
      (a, b) => parseTimestampMs(b.recordedAt) - parseTimestampMs(a.recordedAt),
    )
    .slice(0, 30);

  return {
    suppliers,
    comparisons,
    recentHistory,
  };
}
