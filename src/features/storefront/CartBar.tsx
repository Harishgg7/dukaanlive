"use client";

import { useId, type ReactElement } from "react";

import type { CartLine, ShopItem } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";

type CartBarProps = {
  count: number;
  subtotalPaise: number;
  shopPaused?: boolean;
  onCheckout: () => void;
};

/** Mobile cart bar: always within thumb reach once the basket has items. */
export function CartBar({
  count,
  subtotalPaise,
  shopPaused = false,
  onCheckout,
}: CartBarProps): ReactElement {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/90 bg-cream/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(36,29,22,0.08)] backdrop-blur-md lg:hidden">
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
            {shopPaused ? "Shop paused" : "Estimated total"}
          </p>
          <p className="mt-0.5 flex items-baseline gap-2">
            <span className="font-serif text-xl font-semibold tabular-nums text-ink">
              {formatPaise(subtotalPaise)}
            </span>
            <span className="text-xs font-medium text-ink-muted">
              {count} {count === 1 ? "item" : "items"}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onCheckout}
          disabled={shopPaused}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-cream shadow-[0_6px_16px_rgba(180,83,10,0.26)] transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-cream active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {shopPaused ? "Orders paused" : "Checkout"}
          {shopPaused ? null : <span aria-hidden="true">→</span>}
        </button>
      </div>
    </div>
  );
}

type BasketSummaryProps = {
  items: ShopItem[];
  cart: CartLine[];
  count: number;
  subtotalPaise: number;
  shopPaused?: boolean;
  onCheckout: () => void;
};

/** Desktop order summary: sticky beside the menu while the basket is populated. */
export function BasketSummary({
  items,
  cart,
  count,
  subtotalPaise,
  shopPaused = false,
  onCheckout,
}: BasketSummaryProps): ReactElement {
  const headingId = useId();
  const byId = new Map(items.map((item) => [item.id, item]));

  return (
    <aside
      aria-labelledby={headingId}
      className={count > 0 ? "sticky top-24" : ""}
    >
      <div className="rounded-card border border-line bg-card p-5 shadow-card">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id={headingId} className="font-serif text-lg font-semibold text-ink">
            Your basket
          </h2>
          <span className="text-xs font-medium tabular-nums text-ink-muted">
            {count} {count === 1 ? "item" : "items"}
          </span>
        </div>

        {count === 0 ? (
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            Nothing added yet. Choose an item from today&apos;s menu.
          </p>
        ) : (
          <>
            <ul className="mt-3 space-y-2.5 border-t border-line pt-3">
              {cart.map((line) => {
                const item = byId.get(line.itemId);
                if (!item) return null;
                return (
                  <li
                    key={line.itemId}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0 text-ink">
                      {item.name}{" "}
                      <span className="text-ink-muted">× {line.quantity}</span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-ink">
                      {formatPaise(item.pricePaise * line.quantity)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3">
              <span className="text-sm font-semibold text-ink">
                Estimated total
              </span>
              <span className="font-serif text-xl font-semibold tabular-nums text-ink">
                {formatPaise(subtotalPaise)}
              </span>
            </div>

            <button
              type="button"
              onClick={onCheckout}
              disabled={shopPaused}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-brand px-5 text-sm font-semibold text-cream shadow-[0_6px_16px_rgba(180,83,10,0.24)] transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-card active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {shopPaused ? "Shop paused" : "Checkout"}
              {shopPaused ? null : <span aria-hidden="true">→</span>}
            </button>
            {shopPaused ? (
              <p className="mt-2 text-center text-xs text-warning">
                Ordering is paused right now.
              </p>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
