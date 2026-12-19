import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SellerOrder } from "@/lib/contracts";
import { computeProfitAnalysis } from "@/lib/intelligence/profit";
import { computeUnsoldStock } from "@/lib/intelligence/stock";
import { ACCEPTED_ORDER_STATUSES } from "@/lib/orderStatus";

function order(
  orderId: string,
  status: SellerOrder["status"],
  totalPaise: number,
  createdAt: string,
): SellerOrder {
  return {
    orderId,
    totalPaise,
    lines: [
      {
        itemId: "lemon-rice",
        name: "Lemon Rice",
        quantity: 1,
        unitPricePaise: totalPaise,
      },
    ],
    status,
    paymentMethod: "upi",
    paymentStatus: "unpaid",
    buyerName: "Aarti Sharma",
    flatNumber: "B-402",
    createdAt,
  };
}

/**
 * Money must follow acceptance, not the older three-state model: an order the
 * shop accepted and then marked ready or completed is real revenue, while a
 * pending or rejected order is not.
 */
describe("financial totals for every accepted order state", () => {
  const items = [
    {
      id: "lemon-rice",
      name: "Lemon Rice",
      description: "",
      pricePaise: 6000,
      stock: 4,
      soldOut: false,
    },
  ];

  const orders: SellerOrder[] = [
    order("o-pending", "pending", 6000, "2026-02-10T09:00:00.000Z"),
    order("o-confirmed", "confirmed", 6000, "2026-02-10T10:00:00.000Z"),
    order("o-ready", "ready_for_pickup", 6000, "2026-02-10T11:00:00.000Z"),
    order("o-completed", "completed", 6000, "2026-02-10T12:00:00.000Z"),
    order("o-rejected", "rejected", 6000, "2026-02-10T13:00:00.000Z"),
  ];

  it("counts confirmed, ready and completed revenue only", () => {
    const profit = computeProfitAnalysis(items, orders, []);

    assert.equal(profit.confirmedOrderCount, 3);
    assert.equal(profit.totalRevenuePaise, 18000);
  });

  it("counts accepted-state units as sold stock movement", () => {
    const unsold = computeUnsoldStock(items, orders, new Date("2026-02-11T00:00:00.000Z"));
    const row = unsold.items.find((item) => item.itemId === "lemon-rice");

    assert.ok(row);
    assert.equal(row.unitsSold30d, 3);
  });

  it("lists exactly the three accepted statuses", () => {
    assert.deepEqual([...ACCEPTED_ORDER_STATUSES], [
      "confirmed",
      "ready_for_pickup",
      "completed",
    ]);
  });
});
