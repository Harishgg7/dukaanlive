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
  /** Reloads orders only, leaving the menu and any unsaved drafts untouched. */
  onRefreshOrders: () => void;
  /** Full shop reload, used to recover from a menu or stock conflict. */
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
      return "border border-[#C58B45]/55 bg-[#C58B45]/20 text-[#30180F]";
    case "confirmed":
      return "border border-[#30180F] bg-[#30180F] text-[#FFF6E9]";
    case "rejected":
      return "border border-[#C47756]/55 bg-[#C47756]/18 text-[#30180F]";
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
      className={`rounded-3xl border bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)] transition-all ${
        order.status === "pending"
          ? "border-[#C58B45] ring-1 ring-[#C58B45]/25"
          : "border-[#E8D5B9]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif text-lg font-semibold tracking-tight text-[#30180F]">
              {order.buyerName}
            </h3>
            <span className="rounded-full border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 py-0.5 text-xs font-semibold text-[#30180F]">
              Flat {order.flatNumber}
            </span>
          </div>
          <p className="mt-1 text-xs font-medium text-[#68412D]">
            <span className="font-mono">#{shortId}</span> ·{" "}
            {formatOrderTime(order.createdAt)}
          </p>
        </div>

        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusPillStyle(
            order.status,
          )}`}
        >
          {statusLabel(order.status)}
        </span>
      </div>

      <ul className="mt-4 divide-y divide-[#E8D5B9]/70 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5">
        {order.lines.map((line) => (
          <li
            key={line.itemId}
            className="flex items-center justify-between gap-3 py-2.5 text-sm"
          >
            <span className="text-[#30180F]">
              <strong className="font-semibold tabular-nums">
                {line.quantity}×
              </strong>{" "}
              <span className="font-medium">{line.name}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-[#68412D]">
              {formatPaise(line.unitPricePaise * line.quantity)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3.5 flex items-center justify-between gap-2 px-0.5 text-sm">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#68412D]">
          Method
          <strong className="rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#30180F]">
            {order.paymentMethod}
          </strong>
        </span>
        <span className="font-serif text-lg font-semibold tabular-nums text-[#30180F]">
          {formatPaise(order.totalPaise)}
        </span>
      </div>

      {order.status === "pending" ? (
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[#E8D5B9]/80 pt-4">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "confirm")}
            className="min-h-12 rounded-2xl bg-[#30180F] px-4 py-2.5 text-sm font-semibold text-[#FFF6E9] shadow-xs transition-all hover:bg-[#68412D] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyState === "confirm" ? "Confirming…" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "reject")}
            className="min-h-12 rounded-2xl border border-[#C47756]/60 bg-[#C47756]/12 px-4 py-2.5 text-sm font-semibold text-[#30180F] transition-all hover:bg-[#C47756]/22 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyState === "reject" ? "Rejecting…" : "Reject"}
          </button>
        </div>
      ) : null}

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8D5B9]/80 pt-3.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
            Payment
          </span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              order.paymentStatus === "paid"
                ? "border-[#C58B45]/50 bg-[#C58B45]/22 text-[#30180F]"
                : "border-[#E8D5B9] bg-[#E8D5B9]/65 text-[#68412D]"
            }`}
          >
            {order.paymentStatus === "paid" ? "Paid" : "Unpaid"}
          </span>
        </div>

        <div
          className="inline-flex rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-1"
          role="group"
          aria-label={`Payment status for ${order.buyerName}`}
        >
          <button
            type="button"
            disabled={isBusy || order.paymentStatus === "unpaid"}
            aria-pressed={order.paymentStatus === "unpaid"}
            onClick={() => onPaymentChange(order.orderId, "unpaid")}
            className={`min-h-10 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
              order.paymentStatus === "unpaid"
                ? "bg-[#68412D] text-[#FFF6E9] shadow-xs"
                : "text-[#68412D] hover:text-[#30180F]"
            } disabled:cursor-default`}
          >
            Unpaid
          </button>
          <button
            type="button"
            disabled={isBusy || order.paymentStatus === "paid"}
            aria-pressed={order.paymentStatus === "paid"}
            onClick={() => onPaymentChange(order.orderId, "paid")}
            className={`min-h-10 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
              order.paymentStatus === "paid"
                ? "bg-[#C58B45] text-[#30180F] shadow-xs"
                : "text-[#68412D] hover:text-[#30180F]"
            } disabled:cursor-default`}
          >
            Paid
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-3.5 rounded-2xl border border-[#C47756] bg-[#C47756]/14 px-3.5 py-3 text-xs text-[#30180F]"
        >
          <p className="font-medium leading-relaxed">{errorMessage}</p>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="mt-2 font-semibold text-[#30180F] underline decoration-[#C58B45] decoration-2 underline-offset-4 disabled:opacity-50"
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
  onRefreshOrders,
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
          className="rounded-3xl border border-[#C47756] bg-[#C47756]/12 p-5 shadow-xs"
        >
          <p className="font-serif text-base font-semibold text-[#30180F]">
            {conflict.title}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[#68412D]">
            {conflict.message}
          </p>
          <div className="mt-3.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-11 rounded-2xl bg-[#30180F] px-4 py-2 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D] disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh orders & menu"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
            Neighbourhood Queue
          </p>
          <h2
            id={headingId}
            className="mt-0.5 font-serif text-xl font-semibold tracking-tight text-[#30180F]"
          >
            Customer orders
          </h2>
          <p className="text-xs text-[#68412D]">
            {counts.pending} pending · {counts.unpaid} awaiting payment
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshOrders}
          disabled={refreshing}
          className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 py-1.5 text-xs font-semibold text-[#68412D] transition-colors hover:bg-[#E8D5B9]/40 hover:text-[#30180F] disabled:opacity-50"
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
              className={`min-h-10 shrink-0 rounded-full border px-4 py-1.5 text-xs font-semibold tabular-nums transition-all ${
                active
                  ? "border-[#30180F] bg-[#30180F] text-[#FFF6E9] shadow-xs"
                  : "border-[#E8D5B9] bg-[#FFFDF9] text-[#68412D] hover:border-[#C58B45] hover:text-[#30180F]"
              }`}
            >
              {item.label} ({item.count})
            </button>
          );
        })}
      </div>

      {visibleOrders.length === 0 ? (
        <div className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 text-center text-sm text-[#68412D]">
          No {filter === "all" ? "" : `${filter} `}orders right now.
        </div>
      ) : (
        <ul className="space-y-4">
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
