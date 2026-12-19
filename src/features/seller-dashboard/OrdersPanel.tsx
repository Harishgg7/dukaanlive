"use client";

import { useId, useMemo, useState } from "react";

import { csvCell } from "./csv";

import type {
  OrderStatus,
  PaymentStatus,
  SellerOrder,
} from "@/lib/contracts";
import {
  ACCEPTED_ORDER_STATUSES,
  PREPARING_ORDER_STATUSES,
  isAcceptedOrderStatus,
  isPreparingOrderStatus,
} from "@/lib/orderStatus";
import { formatPaise } from "@/lib/money";

import type { ConflictAlert, OrderFilter } from "./types";

export type OrdersPanelProps = {
  shopSlug?: string;
  orders: SellerOrder[];
  busyOrderIds: Record<
    string,
    "confirm" | "reject" | "ready_for_pickup" | "complete" | "payment" | undefined
  >;
  orderErrors: Record<string, string | undefined>;
  conflict: ConflictAlert | null;
  refreshing: boolean;
  onOrderAction: (
    orderId: string,
    action: "confirm" | "reject" | "ready_for_pickup" | "complete",
  ) => void;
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
    case "ready_for_pickup":
      return "border border-[#12402b]/60 bg-[#e9f5ee] text-[#12402b]";
    case "completed":
      return "border border-[#30180F]/30 bg-[#E8D5B9]/60 text-[#30180F]";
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
    case "ready_for_pickup":
      return "Ready";
    case "completed":
      return "Completed";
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

function exportOrdersCsv(orders: SellerOrder[], shopSlug: string): void {
  const headers = [
    "Order ID",
    "Created At",
    "Status",
    "Fulfillment",
    "Pickup Slot",
    "Buyer Name",
    "Flat / Location",
    "Buyer Phone",
    "Buyer Note",
    "Items",
    "Payment Method",
    "Payment Status",
    "Total (INR)",
  ];

  const rows = orders.map((order) => {
    const itemsText = order.lines
      .map((line) => `${line.quantity}x ${line.name}`)
      .join("; ");
    const fulfillment =
      order.fulfillmentType === "pickup" ? "Self-pickup" : "Flat delivery";
    return [
      order.orderId,
      order.createdAt,
      order.status,
      fulfillment,
      order.pickupSlot ?? "",
      order.buyerName,
      order.flatNumber,
      order.buyerPhone ?? "",
      order.buyerNote ?? "",
      itemsText,
      order.paymentMethod.toUpperCase(),
      order.paymentStatus,
      (order.totalPaise / 100).toFixed(2),
    ]
      .map(csvCell)
      .join(",");
  });

  const csvContent = [headers.map(csvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `${shopSlug || "dukaanlive"}-orders-${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

function buildBuyerWhatsAppUrl(phone: string, order: SellerOrder): string {
  const digits = phone.replace(/[^0-9]/g, "");
  const shortId = order.orderId.slice(0, 8).toUpperCase();
  const message = `Hi ${order.buyerName}, update on your order #${shortId} (${formatPaise(order.totalPaise)}):`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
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
  busyState?: "confirm" | "reject" | "ready_for_pickup" | "complete" | "payment";
  errorMessage?: string;
  refreshing: boolean;
  onOrderAction: (
    orderId: string,
    action: "confirm" | "reject" | "ready_for_pickup" | "complete",
  ) => void;
  onPaymentChange: (orderId: string, paymentStatus: PaymentStatus) => void;
  onRefresh: () => void;
}) {
  const isBusy = Boolean(busyState);
  const shortId = order.orderId.slice(0, 8).toUpperCase();
  const isPickup = order.fulfillmentType === "pickup";
  const buyerPhone = order.buyerPhone?.trim() ?? "";
  const buyerNote = order.buyerNote?.trim() ?? "";
  const pickupSlot = order.pickupSlot?.trim() ?? "";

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
              {isPickup
                ? `Self-pickup${pickupSlot ? ` · ${pickupSlot}` : ""}`
                : `Flat delivery · ${order.flatNumber}`}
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

      {buyerNote || buyerPhone ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9]/80 bg-[#FFFDF9] px-3.5 py-2 text-xs text-[#68412D]">
          <div className="min-w-0 space-y-0.5">
            {buyerNote ? (
              <p className="break-words text-[#30180F]">
                <strong className="font-semibold">Note:</strong> {buyerNote}
              </p>
            ) : null}
            {buyerPhone ? (
              <p className="font-mono text-[11px] text-[#68412D]">
                Phone: {buyerPhone}
              </p>
            ) : null}
          </div>

          {buyerPhone ? (
            <a
              href={buildBuyerWhatsAppUrl(buyerPhone, order)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 shrink-0 items-center rounded-xl border border-[#C58B45]/50 bg-[#FFF6E9] px-3 text-xs font-semibold text-[#30180F] no-underline hover:bg-[#E8D5B9]/50"
            >
              WhatsApp buyer
            </a>
          ) : null}
        </div>
      ) : null}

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

      {order.status === "confirmed" ? (
        <div className="mt-4 border-t border-[#E8D5B9]/80 pt-4">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "ready_for_pickup")}
            className="min-h-12 w-full rounded-2xl bg-[#12402b] px-4 py-2.5 text-sm font-semibold text-[#FFF6E9] shadow-xs transition-all hover:bg-[#0d3020] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyState === "ready_for_pickup"
              ? "Updating…"
              : isPickup
                ? "Mark ready for pickup"
                : "Mark ready for delivery"}
          </button>
        </div>
      ) : null}

      {order.status === "ready_for_pickup" ? (
        <div className="mt-4 border-t border-[#E8D5B9]/80 pt-4">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOrderAction(order.orderId, "complete")}
            className="min-h-12 w-full rounded-2xl border border-[#12402b] bg-[#e9f5ee] px-4 py-2.5 text-sm font-semibold text-[#12402b] transition-all hover:bg-[#d8ecdf] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyState === "complete"
              ? "Completing…"
              : isPickup
                ? "Mark collected"
                : "Mark delivered"}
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
  shopSlug = "dukaanlive",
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
  const [includePendingPrep, setIncludePendingPrep] = useState(false);

  const counts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let ready = 0;
    let completed = 0;
    let rejected = 0;
    let unpaid = 0;

    for (const order of orders) {
      if (order.status === "pending") pending += 1;
      else if (order.status === "confirmed") confirmed += 1;
      else if (order.status === "ready_for_pickup") ready += 1;
      else if (order.status === "completed") completed += 1;
      else if (order.status === "rejected") rejected += 1;
      if (order.paymentStatus === "unpaid" && order.status !== "rejected") {
        unpaid += 1;
      }
    }
    return { all: orders.length, pending, confirmed, ready, completed, rejected, unpaid };
  }, [orders]);

  const kitchenPrep = useMemo(() => {
    const quantities = new Map<string, { itemId: string; name: string; quantity: number }>();
    let orderCount = 0;

    for (const order of orders) {
      const included =
        isPreparingOrderStatus(order.status) ||
        (includePendingPrep && order.status === "pending");
      if (!included) continue;
      orderCount += 1;

      for (const line of order.lines) {
        const existing = quantities.get(line.itemId);
        if (existing) {
          existing.quantity += line.quantity;
        } else {
          quantities.set(line.itemId, {
            itemId: line.itemId,
            name: line.name,
            quantity: line.quantity,
          });
        }
      }
    }

    const items = Array.from(quantities.values()).sort(
      (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name),
    );
    const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
    return { items, totalUnits, orderCount };
  }, [orders, includePendingPrep]);

  const settlement = useMemo(() => {
    let confirmedTotalPaise = 0;
    let confirmedCount = 0;
    let upiPaise = 0;
    let upiCount = 0;
    let codPaise = 0;
    let codCount = 0;
    let paidPaise = 0;
    let paidCount = 0;
    let unpaidPaise = 0;
    let unpaidCount = 0;

    for (const order of orders) {
      if (!isAcceptedOrderStatus(order.status)) continue;
      confirmedTotalPaise += order.totalPaise;
      confirmedCount += 1;

      if (order.paymentMethod === "upi") {
        upiPaise += order.totalPaise;
        upiCount += 1;
      } else {
        codPaise += order.totalPaise;
        codCount += 1;
      }

      if (order.paymentStatus === "paid") {
        paidPaise += order.totalPaise;
        paidCount += 1;
      } else {
        unpaidPaise += order.totalPaise;
        unpaidCount += 1;
      }
    }

    return {
      confirmedTotalPaise,
      confirmedCount,
      upiPaise,
      upiCount,
      codPaise,
      codCount,
      paidPaise,
      paidCount,
      unpaidPaise,
      unpaidCount,
    };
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
    { id: "ready_for_pickup", label: "Ready", count: counts.ready },
    { id: "completed", label: "Completed", count: counts.completed },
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C58B45]">
                Kitchen Prep
              </p>
              <h3 className="mt-0.5 font-serif text-base font-semibold text-[#30180F]">
                To Pack Now
              </h3>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 py-1 text-[11px] font-semibold text-[#30180F]">
              <input
                type="checkbox"
                checked={includePendingPrep}
                onChange={(event) => setIncludePendingPrep(event.target.checked)}
                className="h-3.5 w-3.5 accent-[#30180F]"
              />
              Include pending
            </label>
          </div>

          {kitchenPrep.items.length === 0 ? (
            <p className="mt-3 text-xs text-[#68412D]">
              No {includePendingPrep ? "active" : "confirmed"} orders to pack right now.
            </p>
          ) : (
            <>
              <ul className="mt-3 space-y-1.5 text-xs">
                {kitchenPrep.items.map((item) => (
                  <li
                    key={item.itemId}
                    className="flex items-center justify-between rounded-xl border border-[#E8D5B9]/80 bg-[#FFF6E9] px-3 py-1.5"
                  >
                    <span className="font-medium text-[#30180F]">{item.name}</span>
                    <strong className="font-semibold tabular-nums text-[#30180F]">
                      {item.quantity}×
                    </strong>
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 text-[11px] font-medium text-[#68412D]">
                {kitchenPrep.totalUnits} total{" "}
                {kitchenPrep.totalUnits === 1 ? "portion" : "portions"} across{" "}
                {kitchenPrep.orderCount}{" "}
                {kitchenPrep.orderCount === 1 ? "order" : "orders"}
              </p>
            </>
          )}
        </div>

        <div className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-4 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C58B45]">
                Daily Settlement
              </p>
              <h3 className="mt-0.5 font-serif text-base font-semibold text-[#30180F]">
                {formatPaise(settlement.confirmedTotalPaise)}
              </h3>
              <p className="text-[11px] text-[#68412D]">
                From {settlement.confirmedCount} confirmed{" "}
                {settlement.confirmedCount === 1 ? "order" : "orders"}
              </p>
            </div>
            <button
              type="button"
              disabled={orders.length === 0}
              onClick={() => exportOrdersCsv(orders, shopSlug)}
              className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/50 disabled:opacity-45"
            >
              Export CSV
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl border border-[#E8D5B9]/80 bg-[#FFF6E9] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                UPI ({settlement.upiCount})
              </p>
              <p className="mt-0.5 font-semibold tabular-nums text-[#30180F]">
                {formatPaise(settlement.upiPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E8D5B9]/80 bg-[#FFF6E9] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                COD ({settlement.codCount})
              </p>
              <p className="mt-0.5 font-semibold tabular-nums text-[#30180F]">
                {formatPaise(settlement.codPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-[#C58B45]/45 bg-[#C58B45]/12 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                Paid ({settlement.paidCount})
              </p>
              <p className="mt-0.5 font-semibold tabular-nums text-[#30180F]">
                {formatPaise(settlement.paidPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-[#C47756]/40 bg-[#C47756]/10 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                Unpaid ({settlement.unpaidCount})
              </p>
              <p className="mt-0.5 font-semibold tabular-nums text-[#30180F]">
                {formatPaise(settlement.unpaidPaise)}
              </p>
            </div>
          </div>
        </div>
      </div>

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
