"use client";

import { useId, useMemo, useState } from "react";

import type {
  OrderStatus,
  PaymentStatus,
  SellerOrder,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";

import type { ConflictAlert, OrderFilter } from "./types";

export type OrdersPanelProps = {
  orders: SellerOrder[];
  busyOrderIds: Record<string, "confirm" | "reject" | "payment" | undefined>;
  orderErrors: Record<string, string | undefined>;
  conflict: ConflictAlert | null;
  refreshing: boolean;
  onOrderAction: (orderId: string, action: "confirm" | "reject") => void;
  onPaymentChange: (orderId: string, paymentStatus: PaymentStatus) => void;
  onRefresh: () => void;
};

function formatOrderTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return iso;
  }
}

function statusPillStyle(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "bg-warning-soft text-warning";
    case "confirmed":
      return "bg-success-soft text-success";
    case "rejected":
      return "bg-danger-soft text-danger";
  }
}

function statusLabel(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "confirmed":
      return "Confirmed";
    case "rejected":
      return "Rejected";
  }
}

function sortOrders(orders: SellerOrder[]): SellerOrder[] {
  const rank = (status: OrderStatus) => (status === "pending" ? 0 : 1);
  return [...orders].sort((a, b) => {
    const statusDiff = rank(a.status) - rank(b.status);
    if (statusDiff !== 0) return statusDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function OrderCard({
  order,
  busyState,
  errorMessage,
  refreshing,
  onOrderAction,
  onPaymentChange,
  onRefresh,
}: {
  order: SellerOrder;
  busyState?: "confirm" | "reject" | "payment";
  errorMessage?: string;
  refreshing: boolean;
  onOrderAction: (orderId: string, action: "confirm" | "reject") => void;
  onPaymentChange: (orderId: string, paymentStatus: PaymentStatus) => void;
  onRefresh: () => void;
}) {
  const isBusy = Boolean(busyState);
  const shortId = order.orderId.slice(0, 8).toUpperCase();

  return (
    <li
      className={`surface p-4 ${
        order.status === "pending" ? "border-warning/50" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink">
              {order.buyerName}
            </h3>
            <span className="rounded-control bg-cream px-2 py-0.5 text-xs font-semibold text-ink">
              Flat {order.flatNumber}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            #{shortId} · {formatOrderTime(order.createdAt)}
          </p>
        </div>

        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusPillStyle(
            order.status,
          )}`}
        >
          {statusLabel(order.status)}
        </span>
      </div>

      <ul className="mt-3 divide-y divide-line rounded-control border border-line bg-cream/60 px-3">
        {order.lines.map((line) => (
          <li
            key={line.itemId}
            className="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <span className="text-ink">
              <strong className="font-semibold">{line.quantity}×</strong>{" "}
              {line.name}
            </span>
            <span className="shrink-0 font-medium text-ink-muted">
              {formatPaise(line.unitPricePaise * line.quantity)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between gap-2 text-sm">
        <span className="text-ink-muted">
          Method:{" "}
          <strong className="font-semibold uppercase text-ink">
            {order.paymentMethod}
          </strong>
        </span>
        <span className="text-base font-semibold text-ink">
          Total {formatPaise(order.totalPaise)}
        </span>
      </div>

      {order.status === "pending" ? (
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-line pt-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "confirm")}
            className="min-h-11 rounded-control bg-success px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {busyState === "confirm" ? "Confirming…" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "reject")}
            className="min-h-11 rounded-control border border-danger/40 bg-danger-soft/60 px-4 py-2.5 text-sm font-semibold text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-55"
          >
            {busyState === "reject" ? "Rejecting…" : "Reject"}
          </button>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Payment
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              order.paymentStatus === "paid"
                ? "bg-success-soft text-success"
                : "bg-warning-soft text-warning"
            }`}
          >
            {order.paymentStatus === "paid" ? "Paid" : "Unpaid"}
          </span>
        </div>

        <div
          className="inline-flex rounded-control border border-line bg-cream p-0.5"
          role="group"
          aria-label={`Payment status for ${order.buyerName}`}
        >
          <button
            type="button"
            disabled={isBusy || order.paymentStatus === "unpaid"}
            aria-pressed={order.paymentStatus === "unpaid"}
            onClick={() => onPaymentChange(order.orderId, "unpaid")}
            className={`min-h-10 rounded-[0.45rem] px-3 py-1.5 text-xs font-semibold transition-colors ${
              order.paymentStatus === "unpaid"
                ? "bg-warning text-white shadow-xs"
                : "text-ink-muted hover:text-ink"
            } disabled:cursor-default`}
          >
            Unpaid
          </button>
          <button
            type="button"
            disabled={isBusy || order.paymentStatus === "paid"}
            aria-pressed={order.paymentStatus === "paid"}
            onClick={() => onPaymentChange(order.orderId, "paid")}
            className={`min-h-10 rounded-[0.45rem] px-3 py-1.5 text-xs font-semibold transition-colors ${
              order.paymentStatus === "paid"
                ? "bg-success text-white shadow-xs"
                : "text-ink-muted hover:text-ink"
            } disabled:cursor-default`}
          >
            Paid
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-3 rounded-control border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs text-danger"
        >
          <p className="font-medium">{errorMessage}</p>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="mt-1.5 font-semibold text-ink underline disabled:opacity-50"
          >
            {refreshing ? "Refreshing…" : "Refresh orders & stock"}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function OrdersPanel({
  orders,
  busyOrderIds,
  orderErrors,
  conflict,
  refreshing,
  onOrderAction,
  onPaymentChange,
  onRefresh,
}: OrdersPanelProps) {
  const headingId = useId();
  const [filter, setFilter] = useState<OrderFilter>("all");

  const counts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let rejected = 0;
    let unpaid = 0;

    for (const order of orders) {
      if (order.status === "pending") pending += 1;
      else if (order.status === "confirmed") confirmed += 1;
      else if (order.status === "rejected") rejected += 1;
      if (order.paymentStatus === "unpaid" && order.status !== "rejected") {
        unpaid += 1;
      }
    }
    return { all: orders.length, pending, confirmed, rejected, unpaid };
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const sorted = sortOrders(orders);
    if (filter === "all") return sorted;
    return sorted.filter((order) => order.status === filter);
  }, [orders, filter]);

  const filters: { id: OrderFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "pending", label: "Pending", count: counts.pending },
    { id: "confirmed", label: "Confirmed", count: counts.confirmed },
    { id: "rejected", label: "Rejected", count: counts.rejected },
  ];

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      {conflict ? (
        <div
          role="alert"
          className="surface border-warning/50 bg-warning-soft p-4"
        >
          <p className="text-sm font-semibold text-ink">{conflict.title}</p>
          <p className="mt-1 text-sm text-ink-muted">{conflict.message}</p>
          <div className="mt-3">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-10 rounded-control bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh orders & menu"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id={headingId} className="text-lg font-semibold text-ink">
            Customer orders
          </h2>
          <p className="text-xs text-ink-muted">
            {counts.pending} pending · {counts.unpaid} awaiting payment
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="min-h-10 rounded-control border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink hover:bg-cream disabled:opacity-50"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <div
        className="flex gap-2 overflow-x-auto pb-1"
        role="group"
        aria-label="Filter orders by status"
      >
        {filters.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(item.id)}
              className={`min-h-10 shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-brand bg-brand text-white"
                  : "border-line bg-card text-ink-muted hover:text-ink"
              }`}
            >
              {item.label} ({item.count})
            </button>
          );
        })}
      </div>

      {visibleOrders.length === 0 ? (
        <div className="surface p-6 text-center text-sm text-ink-muted">
          No {filter === "all" ? "" : `${filter} `}orders right now.
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleOrders.map((order) => (
            <OrderCard
              key={order.orderId}
              order={order}
              busyState={busyOrderIds[order.orderId]}
              errorMessage={orderErrors[order.orderId]}
              refreshing={refreshing}
              onOrderAction={onOrderAction}
              onPaymentChange={onPaymentChange}
              onRefresh={onRefresh}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
