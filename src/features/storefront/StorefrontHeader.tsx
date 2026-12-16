"use client";

import { useEffect, useState, type ReactElement } from "react";

import type { ShopMenu } from "@/lib/contracts";

import { TiffinCarrierArt, TiffinMark } from "./artwork";
import { shareShopLink } from "./shareLink";

type ShareState = "idle" | "copied" | "failed";

export function StorefrontTopBar({
  shopName,
}: {
  shopName: string | null;
}): ReactElement {
  const [shareState, setShareState] = useState<ShareState>("idle");

  useEffect(() => {
    if (shareState === "idle") return;
    const timer = window.setTimeout(() => setShareState("idle"), 2600);
    return () => window.clearTimeout(timer);
  }, [shareState]);

  async function handleShare() {
    setShareState("idle");
    const outcome = await shareShopLink({
      url: window.location.href,
      title: shopName ? `${shopName} on DukaanLive` : "DukaanLive menu",
    });
    if (outcome === "copied") setShareState("copied");
    if (outcome === "failed") setShareState("failed");
  }

  const label =
    shareState === "copied"
      ? "Link copied"
      : shareState === "failed"
        ? "Copy failed"
        : "Share";

  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-cream/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand/15 bg-brand-soft">
            <TiffinMark className="h-7 w-7" />
          </span>
          <span className="font-serif text-base font-semibold tracking-tight text-ink sm:text-lg">
            Dukaan<span className="text-brand">Live</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleShare()}
          aria-label={
            shareState === "copied"
              ? "Menu link copied to clipboard"
              : "Share this menu link"
          }
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-card px-3 py-2 text-sm font-semibold text-ink transition hover:border-brand/35 hover:text-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-cream active:scale-[0.98]"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="18" cy="5" r="2.6" />
            <circle cx="6" cy="12" r="2.6" />
            <circle cx="18" cy="19" r="2.6" />
            <path d="M8.3 10.8 15.7 6.6M8.3 13.2l7.4 4.2" strokeLinecap="round" />
          </svg>
          <span aria-live="polite" className="min-w-[4.5rem] text-left">
            {label}
          </span>
        </button>
      </div>
    </header>
  );
}

export function ShopBanner({ menu }: { menu: ShopMenu }): ReactElement {
  const dishCount = menu.items.length;
  const countLabel =
    dishCount === 0
      ? "No items listed right now"
      : `${dishCount} ${dishCount === 1 ? "item" : "items"} on today's menu`;
  const orderHours = menu.orderHours?.trim();
  const isPaused = menu.isOpen === false;
  const pausedReason = menu.pausedReason?.trim();

  return (
    <div className="space-y-3">
      <section
        aria-labelledby="shop-name"
        className="relative isolate overflow-hidden rounded-[1.75rem] border border-brand/10 bg-brand-soft"
        style={{
          backgroundImage:
            "radial-gradient(130% 150% at 100% 0%, color-mix(in srgb, var(--color-brand) 24%, var(--color-brand-soft)) 0%, var(--color-brand-soft) 58%, color-mix(in srgb, var(--color-cream) 55%, var(--color-brand-soft)) 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              "radial-gradient(rgba(140, 63, 5, 0.18) 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        />
        <div className="relative flex items-center gap-3 px-5 py-6 sm:gap-6 sm:px-8 sm:py-8">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-brand-strong">
                Neighbourhood food shop
              </p>
              {isPaused ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
                  Paused
                </span>
              ) : menu.isOpen === true ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  Open for orders
                </span>
              ) : null}
            </div>
            <h1
              id="shop-name"
              className="mt-2 break-words font-serif text-[2.1rem] font-semibold leading-[1.05] tracking-tight text-ink sm:text-5xl"
            >
              {menu.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <p className="text-sm font-medium text-ink-muted">{countLabel}</p>
              {orderHours ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-card/85 px-3 py-1 text-xs font-medium text-ink">
                  <svg
                    viewBox="0 0 20 20"
                    className="h-3.5 w-3.5 text-brand-strong"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <circle cx="10" cy="10" r="7.5" />
                    <path d="M10 6v4l2.5 1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Hours: {orderHours}</span>
                </span>
              ) : null}
            </div>
          </div>
          <TiffinCarrierArt className="h-28 w-28 shrink-0 drop-shadow-[0_10px_18px_rgba(140,63,5,0.16)] sm:h-44 sm:w-44" />
        </div>
      </section>

      {isPaused ? (
        <div
          role="status"
          data-testid="shop-paused-banner"
          className="flex items-start gap-3 rounded-card border border-warning/35 bg-warning-soft px-4 py-3.5 text-ink shadow-sm sm:px-5"
        >
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-warning/25 bg-card text-warning"
          >
            <svg
              viewBox="0 0 20 20"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M8 5.5v9M12 5.5v9" strokeLinecap="round" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-warning">
              Shop is currently paused / closed for orders
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-ink">
              {pausedReason
                ? pausedReason
                : "You can browse today's menu below, and ordering will resume once the shop reopens."}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
