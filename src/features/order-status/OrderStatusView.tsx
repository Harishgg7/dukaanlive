"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { OrderStatus, OrderStatusSnapshot } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import { buildUpiPaymentUri, renderQrSvg } from "@/lib/qr";
import { isValidUpiId } from "@/lib/validation";
import { buildOrderStatusPath } from "@/lib/orderStatus";

/**
 * Private buyer status screen.
 *
 * Rendered on the server from a capability lookup. It deliberately receives
 * the status snapshot and, for confirmed unpaid UPI orders, payment details.
 */
export type OrderStatusViewState =
  | { kind: "ok"; snapshot: OrderStatusSnapshot; payment: { upiId: string; amountPaise: number } | null }
  | { kind: "invalid" }
  | { kind: "unavailable" };

function statusPillClass(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "border border-[#ebd7b0] bg-[#fdf5e4] text-[#7a5417]";
    case "confirmed":
      return "border border-[#b9dcc7] bg-[#e9f5ee] text-[#12402b]";
    case "ready_for_pickup":
      return "border border-[#12402b] bg-[#d8ecdf] text-[#12402b]";
    case "completed":
      return "border border-[#12402b]/30 bg-[#eef5f0] text-[#12402b]";
    case "rejected":
      return "border border-[#eabfb9] bg-[#fbeae7] text-[#8a3524]";
  }
}

function statusLabel(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "Waiting for the shop";
    case "confirmed":
      return "Confirmed";
    case "ready_for_pickup":
      return "Ready for pickup";
    case "completed":
      return "Completed";
    case "rejected":
      return "Not accepted";
  }
}

function statusDetail(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "The shop has received this order and has not confirmed it yet. Reload this page to see the latest status.";
    case "confirmed":
      return "The shop accepted this order and is preparing it. Reload this page if anything changes.";
    case "ready_for_pickup":
      return "Your order is ready. Collect it from the shop, or hand over to the delivery partner if you chose delivery.";
    case "completed":
      return "This order is complete. Thank you for ordering from the shop.";
    case "rejected":
      return "The shop could not accept this order. Contact the shop directly if you need the reason.";
  }
}

function formatPlacedAt(iso: string): string {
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

function ConfirmedUpiPayment({ upiId, amountPaise, shopName, reference }: {
  upiId: string;
  amountPaise: number;
  shopName: string;
  reference: string;
}) {
  const qrCaptionId = useId();
  const [copiedUpiId, setCopiedUpiId] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!isValidUpiId(upiId)) return null;
  const uri = buildUpiPaymentUri({ upiId, shopName, amountPaise, orderId: reference });
  const amount = formatPaise(amountPaise);
  let qr: string | null = null;
  try {
    qr = renderQrSvg(uri, { size: 192, margin: 3 });
  } catch {
    // The payment link remains available if the QR cannot be rendered.
  }

  async function handleCopyUpiId() {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpiId(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUpiId(false);
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore silently.
    }
  }

  return (
    <section aria-labelledby="upi-heading" className="mt-5 space-y-3 rounded-2xl border border-line bg-card p-5">
      <h2 id="upi-heading" className="font-serif text-xl font-semibold">UPI payment</h2>
      <p className="text-sm text-ink-muted">Pay {amount} directly to {shopName}.</p>
      {qr ? (
        <div className="space-y-2">
          <div
            aria-describedby={qrCaptionId}
            className="inline-block overflow-hidden rounded-xl border border-line bg-white p-2"
            dangerouslySetInnerHTML={{ __html: qr }}
          />
          <p id={qrCaptionId} className="text-xs text-ink-muted">
            Scan this UPI QR code with any UPI app to pay {amount}.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-cream/70 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
            UPI ID
          </p>
          <p
            data-testid="upi-id-value"
            className="mt-0.5 break-all font-mono text-sm font-semibold text-ink"
          >
            {upiId}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyUpiId()}
          data-testid="copy-upi-id-button"
          className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-[#12402b]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#12402b] transition hover:bg-[#eef5f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
        >
          {copiedUpiId ? "Copied" : "Copy UPI ID"}
        </button>
      </div>
      <a href={uri} rel="noreferrer" data-testid="upi-pay-button" className="inline-flex min-h-11 items-center rounded-lg bg-[#12402b] px-4 text-sm font-semibold text-white">
        Pay {amount} via UPI
      </a>
    </section>
  );
}

export function OrderStatusView({
  state,
  capability,
}: {
  state: OrderStatusViewState;
  capability: string;
}) {
  const refreshHref = buildOrderStatusPath(capability);

  return (
    <main className="min-h-[100dvh] bg-gradient-to-b from-[#fbf7f0] via-[#f8f2e7] to-[#f2e9d9] px-4 py-10 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-lg">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#12402b]">
          DukaanLive · Private status
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {state.kind === "ok" ? "Your order status" : "Order status"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          This link is private. Keep it to yourself: anyone who has it can see
          this order&apos;s status. No sign-in is needed.
        </p>

        {state.kind === "ok" ? (
          <section
            aria-labelledby="order-status-heading"
            className="mt-6 rounded-[1.35rem] border border-line bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.06)] sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  {state.snapshot.shopName}
                </p>
                <h2
                  id="order-status-heading"
                  className="mt-1 font-serif text-xl font-semibold text-ink"
                >
                  #{state.snapshot.reference}
                </h2>
              </div>
              <span
                data-testid="buyer-order-status"
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${statusPillClass(
                  state.snapshot.status,
                )}`}
              >
                {statusLabel(state.snapshot.status)}
              </span>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-ink">
              {statusDetail(state.snapshot.status)}
            </p>

            <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-cream/70 p-3.5 sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  Placed
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-ink">
                  {formatPlacedAt(state.snapshot.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  Reference
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">
                  #{state.snapshot.reference}
                </dd>
              </div>
            </dl>

            <a
              href={refreshHref}
              rel="noreferrer"
              data-testid="refresh-order-status"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl border border-[#12402b] bg-transparent px-5 py-2.5 text-sm font-semibold text-[#12402b] no-underline transition hover:bg-[#12402b] hover:text-[#fbf7f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2"
            >
              Check again
            </a>
          </section>
        ) : null}

        {state.kind === "ok" && state.payment ? (
          <ConfirmedUpiPayment {...state.payment} shopName={state.snapshot.shopName} reference={state.snapshot.reference} />
        ) : null}

        {state.kind === "invalid" ? (
          <section
            role="alert"
            className="mt-6 rounded-[1.35rem] border border-[#eabfb9] bg-danger-soft p-5 text-danger shadow-sm"
          >
            <p className="text-sm font-semibold">This status link is not valid</p>
            <p className="mt-1 text-sm leading-relaxed">
              The link may be incomplete or mistyped. Use the exact link saved
              on your order receipt, or contact the shop you ordered from.
            </p>
          </section>
        ) : null}

        {state.kind === "unavailable" ? (
          <section
            role="alert"
            className="mt-6 rounded-[1.35rem] border border-[#ebd7b0] bg-warning-soft p-5 text-warning shadow-sm"
          >
            <p className="text-sm font-semibold">Status is temporarily unavailable</p>
            <p className="mt-1 text-sm leading-relaxed">
              The shop&apos;s order service is not answering right now. Your
              order is unaffected — reload this page in a moment.
            </p>
            <a
              href={refreshHref}
              rel="noreferrer"
              className="mt-3 inline-flex items-center rounded-lg bg-[#12402b] px-3.5 py-1.5 text-xs font-semibold text-white no-underline transition hover:opacity-90"
            >
              Try again
            </a>
          </section>
        ) : null}
      </div>
    </main>
  );
}
