import { isAcceptedOrderStatus } from "@/lib/orderStatus";
import type {
  SellerOrder,
  ShopItem,
  UnsoldStockItem,
  UnsoldStockSummary,
} from "@/lib/contracts";

const LOOKBACK_DAYS = 30;
const MS_PER_DAY = 86_400_000;

/**
 * Identifies slow-moving, excess, or dead stock using real confirmed orders
 * over the past 30 days and tracked restock/creation timestamps.
 */
export function computeUnsoldStock(
  items: ShopItem[],
  orders: SellerOrder[],
  now: Date = new Date(),
): UnsoldStockSummary {
  const nowMs = now.getTime();
  const cutoffMs = nowMs - LOOKBACK_DAYS * MS_PER_DAY;
  const unitsSoldByItem = new Map<string, number>();

  for (const order of orders) {
    if (!isAcceptedOrderStatus(order.status)) continue;
    const orderMs = Date.parse(order.createdAt);
    if (!Number.isFinite(orderMs) || orderMs < cutoffMs || orderMs > nowMs) continue;

    for (const line of order.lines) {
      unitsSoldByItem.set(
        line.itemId,
        (unitsSoldByItem.get(line.itemId) ?? 0) + line.quantity,
      );
    }
  }

  const analyzed: UnsoldStockItem[] = items
    .filter((item) => !item.archived && item.stock > 0 && !item.soldOut)
    .map((item) => {
      const unitsSold30d = unitsSoldByItem.get(item.id) ?? 0;
      const rawDailyVelocity = unitsSold30d / LOOKBACK_DAYS;
      const dailyVelocity = Number(rawDailyVelocity.toFixed(2));
      const estimatedDaysOfSupply =
        rawDailyVelocity > 0 ? Math.round(item.stock / rawDailyVelocity) : null;

      let inventoryAgeDays: number | null = null;
      let ageSource: UnsoldStockItem["ageSource"] = "unknown";
      const restockMs = item.lastRestockedAt
        ? Date.parse(item.lastRestockedAt)
        : Number.NaN;
      const createdMs = item.createdAt ? Date.parse(item.createdAt) : Number.NaN;

      if (Number.isFinite(restockMs)) {
        inventoryAgeDays = Math.max(
          0,
          Math.floor((nowMs - restockMs) / MS_PER_DAY),
        );
        ageSource = "restocked";
      } else if (Number.isFinite(createdMs)) {
        inventoryAgeDays = Math.max(
          0,
          Math.floor((nowMs - createdMs) / MS_PER_DAY),
        );
        ageSource = "created";
      }

      const isNewlyStockedUnsold =
        inventoryAgeDays !== null && inventoryAgeDays < 7 && unitsSold30d === 0;

      let status: UnsoldStockItem["status"] = "healthy";
      let suggestion = "Stock matches current demand pace.";

      if (isNewlyStockedUnsold) {
        status = "healthy";
        suggestion = "Newly stocked (< 7 days) — monitoring initial demand.";
      } else if (unitsSold30d === 0 && item.stock >= 5) {
        status = "dead_stock";
        suggestion =
          "Zero confirmed sales in 30 days. Feature as a daily special, bundle with a bestseller, or run a margin-safe discount.";
      } else if (
        (estimatedDaysOfSupply !== null && estimatedDaysOfSupply > 21) ||
        (unitsSold30d <= 2 && item.stock >= 8)
      ) {
        status = "excess";
        suggestion =
          "Excess stock relative to recent sales. Consider smaller prep batches or a targeted combo offer.";
      } else if (
        (estimatedDaysOfSupply !== null && estimatedDaysOfSupply > 12) ||
        (unitsSold30d === 0 && item.stock > 0)
      ) {
        status = "slow_moving";
        suggestion =
          "Moving slowly. Promote on your storefront top slot or pair with fast-moving items.";
      }

      return {
        itemId: item.id,
        name: item.name,
        stock: item.stock,
        pricePaise: item.pricePaise,
        unitsSold30d,
        dailyVelocity,
        estimatedDaysOfSupply,
        inventoryAgeDays,
        ageSource,
        status,
        suggestion,
      };
    })
    .sort((a, b) => {
      const rank = { dead_stock: 0, excess: 1, slow_moving: 2, healthy: 3 };
      const diff = rank[a.status] - rank[b.status];
      return diff !== 0 ? diff : b.stock - a.stock;
    });

  const slowMovingItems = analyzed.filter((item) => item.status !== "healthy");
  const excessStockUnits = slowMovingItems.reduce(
    (sum, item) => sum + item.stock,
    0,
  );

  return {
    lookbackDays: LOOKBACK_DAYS,
    slowMovingCount: slowMovingItems.length,
    excessStockUnits,
    items: analyzed,
  };
}
