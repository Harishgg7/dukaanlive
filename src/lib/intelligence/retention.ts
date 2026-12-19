import { isAcceptedOrderStatus } from "@/lib/orderStatus";
import type {
  CustomerRetentionRow,
  RetentionPredictorSummary,
  SellerOrder,
} from "@/lib/contracts";

const MS_PER_DAY = 86_400_000;

function customerKeyForOrder(order: SellerOrder): string {
  const phone = order.buyerPhone?.trim();
  if (phone && phone.length > 0) return phone;
  return `name:${order.buyerName.trim().toLowerCase()}|flat:${order.flatNumber.trim().toLowerCase()}`;
}

/**
 * Analyzes purchase history to identify declining repeat cadence and inactive
 * customers, while transparently indicating insufficient historical data.
 */
export function computeRetentionInsights(
  orders: SellerOrder[],
  inactiveThresholdDays: number,
  now: Date = new Date(),
): RetentionPredictorSummary {
  const nowMs = now.getTime();
  const validOrders = orders.filter((order) => {
    if (!isAcceptedOrderStatus(order.status)) return false;
    const ts = Date.parse(order.createdAt);
    return Number.isFinite(ts) && ts <= nowMs;
  });
  const grouped = new Map<
    string,
    {
      buyerName: string;
      buyerPhone: string;
      flatNumber: string;
      lastTs: number;
      timestamps: number[];
      totalSpentPaise: number;
    }
  >();

  for (const order of validOrders) {
    const key = customerKeyForOrder(order);
    const ts = Date.parse(order.createdAt);

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        buyerName: order.buyerName,
        buyerPhone: order.buyerPhone?.trim() ?? "",
        flatNumber: order.flatNumber,
        lastTs: ts,
        timestamps: [ts],
        totalSpentPaise: order.totalPaise,
      });
      continue;
    }

    existing.timestamps.push(ts);
    existing.totalSpentPaise += order.totalPaise;
    const trimmedPhone = order.buyerPhone?.trim() ?? "";
    if (ts >= existing.lastTs) {
      existing.lastTs = ts;
      existing.buyerName = order.buyerName;
      existing.flatNumber = order.flatNumber;
      if (trimmedPhone.length > 0) {
        existing.buyerPhone = trimmedPhone;
      }
    } else if (trimmedPhone.length > 0 && !existing.buyerPhone) {
      existing.buyerPhone = trimmedPhone;
    }
  }

  const customers: CustomerRetentionRow[] = [];
  for (const [customerKey, data] of grouped.entries()) {
    const sorted = [...data.timestamps].sort((a, b) => a - b);
    const lastTs = sorted[sorted.length - 1] ?? nowMs;
    const daysSinceLastOrder = Math.max(
      0,
      Math.floor((nowMs - lastTs) / MS_PER_DAY),
    );

    let averageGapDays: number | null = null;
    if (sorted.length >= 2) {
      let gapSum = 0;
      for (let idx = 1; idx < sorted.length; idx += 1) {
        const cur = sorted[idx] ?? lastTs;
        const prev = sorted[idx - 1] ?? lastTs;
        gapSum += Math.max(0, (cur - prev) / MS_PER_DAY);
      }
      averageGapDays = Number((gapSum / (sorted.length - 1)).toFixed(1));
    }

    let status: CustomerRetentionRow["status"] = "active";
    let recommendedOffer = "Send a thank-you note and highlight today's specials.";

    if (daysSinceLastOrder >= inactiveThresholdDays) {
      status = "inactive";
      recommendedOffer =
        sorted.length >= 2
          ? `Inactive ${daysSinceLastOrder}d — share a comeback loyalty reward or combo.`
          : `First-time buyer inactive ${daysSinceLastOrder}d — nudge with a repeat-order message.`;
    } else if (
      sorted.length >= 2 &&
      averageGapDays !== null &&
      daysSinceLastOrder > Math.max(3, averageGapDays * 1.5)
    ) {
      status = "declining";
      recommendedOffer = `Usually orders every ~${averageGapDays}d (now ${daysSinceLastOrder}d). Offer bonus loyalty points on next order.`;
    } else if (sorted.length === 1) {
      status = "new";
      recommendedOffer =
        "New customer — encourage a second order with loyalty points or a sampler.";
    }

    customers.push({
      customerKey,
      buyerName: data.buyerName,
      buyerPhone: data.buyerPhone,
      flatNumber: data.flatNumber,
      orderCount: sorted.length,
      totalSpentPaise: data.totalSpentPaise,
      lastOrderAt: new Date(lastTs).toISOString(),
      daysSinceLastOrder,
      averageGapDays,
      status,
      recommendedOffer,
    });
  }

  customers.sort((a, b) => {
    const rank = { inactive: 0, declining: 1, new: 2, active: 3 };
    const diff = rank[a.status] - rank[b.status];
    return diff !== 0 ? diff : b.daysSinceLastOrder - a.daysSinceLastOrder;
  });

  const repeatCustomers = customers.filter((c) => c.orderCount >= 2).length;
  const decliningCount = customers.filter((c) => c.status === "declining").length;
  const inactiveCount = customers.filter((c) => c.status === "inactive").length;
  const hasSufficientData = validOrders.length >= 3 && repeatCustomers >= 1;

  const dataNote = hasSufficientData
    ? `Analyzed ${validOrders.length} orders across ${customers.length} customers (${repeatCustomers} repeat).`
    : `Insufficient historical order depth (${validOrders.length} orders, ${repeatCustomers} repeat customers). Insights improve as repeat orders accumulate.`;

  return {
    inactiveThresholdDays,
    totalCustomers: customers.length,
    repeatCustomers,
    decliningCount,
    inactiveCount,
    hasSufficientData,
    dataNote,
    customers,
  };
}
