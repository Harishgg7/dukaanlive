import type {
  CustomerDemandSummary,
  DemandInsightItem,
  DemandRequestRecord,
  ShopItem,
} from "@/lib/contracts";
import { normalizeLookupKey } from "@/lib/validation";

/**
 * Aggregates buyer-submitted unavailable product requests into recurring
 * customer demand insights for the shop owner.
 */
export function computeCustomerDemandSummary(
  requests: DemandRequestRecord[],
  items: ShopItem[],
): CustomerDemandSummary {
  const activeItemsByNorm = new Map(
    items
      .filter((item) => !item.archived)
      .map((item) => [normalizeLookupKey(item.name), item.id]),
  );

  const grouped = new Map<
    string,
    {
      displayName: string;
      totalRequests: number;
      openRequests: number;
      latestRequestedAt: string;
      sampleNotes: string[];
    }
  >();

  for (const req of requests) {
    const key = req.normalizedName || normalizeLookupKey(req.itemName);
    const existing = grouped.get(key) ?? {
      displayName: req.itemName,
      totalRequests: 0,
      openRequests: 0,
      latestRequestedAt: req.createdAt,
      sampleNotes: [],
    };

    existing.totalRequests += 1;
    if (req.status === "open") existing.openRequests += 1;
    if (req.createdAt > existing.latestRequestedAt) {
      existing.latestRequestedAt = req.createdAt;
      existing.displayName = req.itemName;
    }
    if (
      req.buyerNote.trim().length > 0 &&
      existing.sampleNotes.length < 3 &&
      !existing.sampleNotes.includes(req.buyerNote.trim())
    ) {
      existing.sampleNotes.push(req.buyerNote.trim());
    }

    grouped.set(key, existing);
  }

  const insights: DemandInsightItem[] = Array.from(grouped.entries())
    .map(([normalizedName, entry]) => ({
      normalizedName,
      displayName: entry.displayName,
      totalRequests: entry.totalRequests,
      openRequests: entry.openRequests,
      latestRequestedAt: entry.latestRequestedAt,
      sampleNotes: entry.sampleNotes,
      matchingCatalogItemId: activeItemsByNorm.get(normalizedName) ?? null,
    }))
    .sort((a, b) => {
      if (b.openRequests !== a.openRequests) {
        return b.openRequests - a.openRequests;
      }
      if (b.totalRequests !== a.totalRequests) {
        return b.totalRequests - a.totalRequests;
      }
      return b.latestRequestedAt.localeCompare(a.latestRequestedAt);
    });

  return {
    totalRequests: requests.length,
    openRequests: requests.filter((req) => req.status === "open").length,
    insights,
    recentRequests: requests.slice(0, 25),
  };
}
