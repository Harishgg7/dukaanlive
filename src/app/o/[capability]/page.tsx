import type { Metadata } from "next";
import type { ReactElement } from "react";

import {
  OrderStatusView,
  type OrderStatusViewState,
} from "@/features/order-status/OrderStatusView";
import { getOrderStatusByCapability, getOrderUpiPayment } from "@/lib/db";
import {
  isAcceptedOrderStatus,
  isOrderCapability,
  ORDER_STATUS_REFERRER,
  ORDER_STATUS_ROBOTS,
} from "@/lib/orderStatus";

/**
 * GET /o/<capability>
 *
 * The buyer's private status page: no account, safe to reload, always rendered
 * fresh from the database. The capability is the only accepted key, so an order
 * UUID or a short id in this position simply resolves to "link not valid".
 *
 * `force-dynamic` keeps the response out of the build-time prerender and the
 * full route cache; `next.config.ts` adds `Cache-Control: no-store`,
 * `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex` for `/o/*`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order status · DukaanLive",
  description: "Private order status for a DukaanLive buyer.",
  robots: ORDER_STATUS_ROBOTS,
  referrer: ORDER_STATUS_REFERRER,
};

export default async function OrderStatusPage({
  params,
}: {
  params: Promise<{ capability: string }>;
}): Promise<ReactElement> {
  const { capability } = await params;

  if (!isOrderCapability(capability)) {
    return (
      <OrderStatusView capability={capability} state={{ kind: "invalid" }} />
    );
  }

  let state: OrderStatusViewState;
  try {
    const snapshot = await getOrderStatusByCapability(capability);
    if (!snapshot) {
      state = { kind: "invalid" };
    } else {
      // A payment lookup failure should not hide the order's status.
      const payment = isAcceptedOrderStatus(snapshot.status)
        ? await getOrderUpiPayment(capability).catch(() => null)
        : null;
      state = { kind: "ok", snapshot, payment };
    }
  } catch {
    // Unconfigured or unreachable database: never 500 a buyer holding a valid
    // link, and never log the capability.
    state = { kind: "unavailable" };
  }

  return <OrderStatusView capability={capability} state={state} />;
}
