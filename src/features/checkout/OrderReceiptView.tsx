"use client";

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { formatPaise } from "@/lib/money";
import { renderQrSvg } from "@/lib/qr";

import { saveLastOrder } from "./buyerStorage";
import type { CheckoutReceiptSnapshot } from "./checkoutTypes";
import { formatShortOrderId, formatShopTitle } from "./checkoutUtils";
import { DishArtwork } from "./DishArtwork";

type OrderReceiptViewProps = {
  shopSlug: string;
  snapshot: CheckoutReceiptSnapshot;
  onAcknowledge: () => void;
};

/**
 * Private saved-order receipt screen.
 *
 * Stays mounted until the buyer explicitly acknowledges the saved order.
 * Displays the authoritative server total, itemized bill, short order ID,
 * optional UPI QR/deep link, and the manual WhatsApp click-to-chat button.
 */
export function OrderReceiptView({
  shopSlug,
  snapshot,
  onAcknowledge,
}: OrderReceiptViewProps): ReactElement {
  const { receipt, buyerName, flatNumber, paymentMethod, estimatedSubtotalPaise } =
    snapshot;
  const shortOrderId = formatShortOrderId(receipt.orderId);
  const shopName = formatShopTitle(shopSlug);
  const totalDiffersFromEstimate =
    receipt.totalPaise !== estimatedSubtotalPaise && estimatedSubtotalPaise > 0;
  const fulfillmentType = receipt.fulfillmentType ?? snapshot.fulfillmentType ?? "delivery";
  const pickupSlot = receipt.pickupSlot ?? snapshot.pickupSlot;
  const buyerNote = receipt.buyerNote ?? snapshot.buyerNote;
  const amountFormatted = formatPaise(receipt.totalPaise);

  const [copiedId, setCopiedId] = useState(false);
  const [copiedUpiId, setCopiedUpiId] = useState(false);
  const [openedWhatsApp, setOpenedWhatsApp] = useState(false);
  const [copiedStatusLink, setCopiedStatusLink] = useState(false);
  const acknowledgedRef = useRef(false);

  useEffect(() => {
    saveLastOrder(shopSlug, receipt);
  }, [shopSlug, receipt]);

  const upiQrSvg = useMemo(() => {
    if (paymentMethod !== "upi" || !receipt.upiUri) return null;
    try {
      return renderQrSvg(receipt.upiUri, {
        size: 192,
        margin: 3,
        fg: "#12402b",
        bg: "#ffffff",
      });
    } catch {
      return null;
    }
  }, [paymentMethod, receipt.upiUri]);

  async function handleCopyOrderId() {
    try {
      await navigator.clipboard.writeText(shortOrderId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore silently.
    }
  }

  async function handleCopyUpiId() {
    if (!receipt.upiId) return;
    try {
      await navigator.clipboard.writeText(receipt.upiId);
      setCopiedUpiId(true);
      window.setTimeout(() => setCopiedUpiId(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore silently.
    }
  }

  async function handleCopyStatusLink() {
    const statusUrl = receipt.statusUrl;
    if (!statusUrl) return;
    try {
      const absolute = new URL(statusUrl, window.location.href).toString();
      await navigator.clipboard.writeText(absolute);
      setCopiedStatusLink(true);
      window.setTimeout(() => setCopiedStatusLink(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore silently.
    }
  }

  function handleDone() {
    if (acknowledgedRef.current) return;
    acknowledgedRef.current = true;
    onAcknowledge();
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#fbf7f0] via-[#f8f2e7] to-[#f2e9d9] pb-12 text-ink">
      <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
        {/* Top confirmation banner */}
        <header className="relative overflow-hidden rounded-[1.5rem] border border-[#c7dbce] bg-gradient-to-br from-[#12402b] via-[#154b32] to-[#0d301f] p-6 text-[#fbf7f0] shadow-[0_18px_45px_rgba(18,64,43,0.18)] sm:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#e6c47a]/15 blur-2xl"
          />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-[#e8f5ed]">
                <span className="h-2 w-2 rounded-full bg-[#6ee7a8]" aria-hidden="true" />
                Order saved · Awaiting shop confirmation
              </div>
              <h1 className="mt-3 font-serif text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Thank you, {buyerName}
              </h1>
              <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-[#d7e8dd]">
                Your order for <strong className="font-semibold text-white">{shopName}</strong> is saved.
                Send the pre-filled WhatsApp message below so the shop can confirm and prepare your order.
              </p>
            </div>

            <div className="shrink-0 rounded-2xl border border-white/15 bg-black/20 px-4 py-3 text-left backdrop-blur-sm sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#b9d7c5]">
                Order ID
              </p>
              <div className="mt-1 flex items-center gap-2 sm:justify-end">
                <span
                  data-testid="short-order-id"
                  className="font-mono text-lg font-bold tracking-wider text-white tabular-nums"
                >
                  #{shortOrderId}
                </span>
                <button
                  type="button"
                  onClick={handleCopyOrderId}
                  className="rounded-lg border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-[#e8f5ed] transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  aria-label={`Copy order ID ${shortOrderId}`}
                >
                  {copiedId ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-1 font-mono text-[10px] text-[#a7c8b4]">
                {receipt.orderId}
              </p>
            </div>
          </div>
        </header>

        {/* Primary WhatsApp Manual Send Card */}
        <section
          aria-labelledby="whatsapp-step-heading"
          className="mt-6 rounded-[1.35rem] border border-[#cfe0d5] bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.06)] sm:p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#12402b]">
                Next step · Manual send
              </p>
              <h2
                id="whatsapp-step-heading"
                className="font-serif text-xl font-semibold text-ink"
              >
                Send your bill on WhatsApp
              </h2>
              <p className="text-sm text-ink-muted">
                Nothing is sent automatically. Review the pre-filled message in WhatsApp and tap{" "}
                <strong className="font-semibold text-ink">Send</strong>.
              </p>
            </div>

            <a
              href={receipt.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpenedWhatsApp(true)}
              data-testid="open-whatsapp-button"
              className="inline-flex shrink-0 items-center justify-center gap-2.5 rounded-xl bg-[#12402b] px-5 py-3.5 text-sm font-semibold text-[#fbf7f0] shadow-[0_6px_18px_rgba(18,64,43,0.28)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#0c2e1f] active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12.04 2C6.51 2 2 6.48 2 12c0 1.95.56 3.77 1.53 5.31L2.2 22l4.84-1.27A9.97 9.97 0 0 0 12.04 22c5.52 0 10-4.48 10-10S17.56 2 12.04 2zm5.82 14.12c-.25.7-1.44 1.34-1.99 1.41-.51.07-1.15.1-1.86-.12-.43-.14-.98-.32-1.69-.62-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.38.79-.38.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.6.85 2.07.92 2.22.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.31.31-.13.61.18.3.78 1.29 1.68 2.09 1.16 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.08.13.08.73-.17 1.43z" />
              </svg>
              Open WhatsApp
              <span aria-hidden="true" className="text-[#a8d8bc]">
                ↗
              </span>
            </a>
          </div>

          {openedWhatsApp ? (
            <div
              role="status"
              className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#b9dcc7] bg-[#e9f5ee] px-4 py-2.5 text-sm text-[#12402b]"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.2 7.25a1 1 0 0 1-1.42.004L3.29 9.16a1 1 0 1 1 1.42-1.41l4.08 4.1 6.49-6.54a1 1 0 0 1 1.424-.02z"
                  clipRule="evenodd"
                />
              </svg>
              <span>
                WhatsApp draft opened in a new tab. Remember to press Send there, then tap Done below when ready.
              </span>
            </div>
          ) : null}
        </section>

        {/* UPI Payment Deep Link & QR Code */}
        {paymentMethod === "upi" && receipt.upiUri ? (
          <section
            aria-labelledby="upi-pay-heading"
            data-testid="upi-payment-card"
            className="mt-5 rounded-[1.35rem] border border-[#cfe0d5] bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.06)] sm:p-6"
          >
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#12402b]">
                  UPI payment
                </p>
                <h2
                  id="upi-pay-heading"
                  className="font-serif text-xl font-semibold text-ink"
                >
                  Scan QR or pay via UPI app
                </h2>
                <p className="text-sm text-ink-muted">
                  Pay{" "}
                  <strong className="font-semibold text-ink">
                    {amountFormatted}
                  </strong>{" "}
                  directly to {shopName} once your order is confirmed.
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={receipt.upiUri}
                    data-testid="upi-pay-button"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#12402b] px-4 py-2.5 text-sm font-semibold text-[#fbf7f0] shadow-[0_6px_18px_rgba(18,64,43,0.22)] transition hover:bg-[#0c2e1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2"
                  >
                    Pay {amountFormatted} via UPI app
                    <span aria-hidden="true">↗</span>
                  </a>

                  {receipt.upiId ? (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-line bg-cream px-3 py-2 text-xs">
                      <span className="font-mono font-semibold text-ink">
                        {receipt.upiId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyUpiId()}
                        aria-label={`Copy UPI ID ${receipt.upiId}`}
                        className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-[#12402b] transition hover:border-[#12402b]/40"
                      >
                        {copiedUpiId ? "Copied" : "Copy"}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              {upiQrSvg ? (
                <div
                  className="shrink-0 self-center rounded-2xl border border-line bg-white p-2.5 shadow-sm"
                  aria-label={`UPI payment QR code for ${amountFormatted}`}
                  dangerouslySetInnerHTML={{ __html: upiQrSvg }}
                />
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Private buyer status link. Never sent to WhatsApp. */}
        {receipt.statusUrl ? (
          <section
            aria-labelledby="status-link-heading"
            className="mt-5 rounded-[1.35rem] border border-[#cfe0d5] bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.05)] sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#12402b]">
                  Private link
                </p>
                <h2
                  id="status-link-heading"
                  className="font-serif text-xl font-semibold text-ink"
                >
                  Track this order
                </h2>
                <p className="text-sm text-ink-muted">
                  No sign-in needed. This link shows only the current status
                  and stays valid if you refresh it. Keep it private — anyone
                  holding it can see this order&apos;s status.
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <a
                  href={receipt.statusUrl}
                  rel="noreferrer"
                  data-testid="order-status-link"
                  className="inline-flex items-center justify-center rounded-xl border border-[#12402b] bg-transparent px-5 py-3 text-sm font-semibold text-[#12402b] no-underline transition hover:bg-[#12402b] hover:text-[#fbf7f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2"
                >
                  View status
                </a>
                <button
                  type="button"
                  onClick={handleCopyStatusLink}
                  data-testid="copy-order-status-link"
                  className="inline-flex items-center justify-center rounded-xl border border-line bg-cream/60 px-4 py-3 text-sm font-semibold text-ink transition hover:border-[#12402b]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
                >
                  {copiedStatusLink ? "Copied" : "Copy link"}
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* Authoritative Saved-Order Bill */}
        <section
          aria-labelledby="saved-bill-heading"
          className="mt-5 rounded-[1.35rem] border border-line bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.05)] sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div>
              <h2
                id="saved-bill-heading"
                className="font-serif text-xl font-semibold text-ink"
              >
                Itemized bill
              </h2>
              <p className="text-xs text-ink-muted">
                Authoritative prices confirmed by {shopName}
              </p>
            </div>
            <span className="inline-flex items-center rounded-full border border-[#d9ccb8] bg-cream px-3 py-1 text-xs font-semibold text-ink">
              {paymentMethod === "upi" ? "GPay / UPI" : "Cash on Delivery"}
            </span>
          </div>

          {/* Delivery / Pickup summary pills */}
          <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-cream/70 p-3.5 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                Resident
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-ink">{buyerName}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                {fulfillmentType === "pickup" ? "Fulfillment" : "Delivery flat"}
              </dt>
              <dd className="mt-0.5 text-sm font-semibold text-ink">
                {fulfillmentType === "pickup"
                  ? pickupSlot
                    ? `Self-pickup · ${pickupSlot}`
                    : "Self-pickup"
                  : flatNumber}
              </dd>
            </div>
            {buyerNote ? (
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  Order note
                </dt>
                <dd className="mt-0.5 text-sm text-ink">{buyerNote}</dd>
              </div>
            ) : null}
          </dl>

          {totalDiffersFromEstimate ? (
            <p className="mt-4 rounded-xl border border-[#ebd7b0] bg-warning-soft px-3.5 py-2.5 text-xs text-warning">
              Menu prices updated slightly right before your order was saved. The authoritative total below reflects live shop pricing.
            </p>
          ) : null}

          <ul className="mt-4 divide-y divide-line">
            {receipt.lines.map((line) => (
              <li
                key={line.itemId}
                className="flex items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <DishArtwork itemId={line.itemId} name={line.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {line.name}
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {line.quantity} × {formatPaise(line.unitPricePaise)}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                  {formatPaise(line.unitPricePaise * line.quantity)}
                </p>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
            <div>
              <p className="text-sm font-semibold text-ink">Confirmed order total</p>
              <p className="text-xs text-ink-muted">
                {paymentMethod === "upi"
                  ? "Settle via GPay / UPI after shop confirms"
                  : "Pay in cash upon delivery"}
              </p>
            </div>
            <p
              data-testid="receipt-total"
              className="font-serif text-2xl font-semibold text-[#12402b] tabular-nums"
            >
              {formatPaise(receipt.totalPaise)}
            </p>
          </div>
        </section>

        {/* Explicit buyer acknowledgement */}
        <footer className="mt-6 flex flex-col items-center justify-between gap-3 rounded-[1.25rem] border border-line bg-card/80 p-4 sm:flex-row sm:px-6">
          <p className="text-xs text-ink-muted">
            Keep this screen open until you&apos;ve opened WhatsApp or noted your{" "}
            <strong className="font-semibold text-ink">#{shortOrderId}</strong> order ID.
          </p>
          <button
            type="button"
            onClick={handleDone}
            data-testid="acknowledge-order-button"
            className="w-full shrink-0 rounded-xl border border-[#12402b] bg-transparent px-5 py-2.5 text-sm font-semibold text-[#12402b] transition hover:bg-[#12402b] hover:text-[#fbf7f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2 sm:w-auto"
          >
            Done · Back to storefront
          </button>
        </footer>
      </div>
    </div>
  );
}
