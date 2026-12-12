"use client";

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { Checkout } from "@/features/checkout/Checkout";
import type { ShopMenu } from "@/lib/contracts";

import { BasketSummary, CartBar } from "./CartBar";
import { DishRow } from "./DishRow";
import { fetchShopMenu } from "./storefrontApi";
import { ShopBanner, StorefrontTopBar } from "./StorefrontHeader";
import {
  cartCount,
  cartSubtotalPaise,
  initialStorefrontState,
  quantityOf,
  storefrontReducer,
} from "./storefrontState";
import {
  StorefrontError,
  StorefrontNotFound,
  StorefrontSkeleton,
} from "./StorefrontStates";

type MenuView =
  | { status: "loading" }
  | { status: "ready"; menu: ShopMenu }
  | { status: "empty"; menu: ShopMenu }
  | { status: "not-found" }
  | { status: "error"; message: string };

const FOCUS_REFRESH_INTERVAL_MS = 1500;

/**
 * Public buyer storefront. Mounted once per shop slug so the cart can never
 * leak across two shops that reuse the same item IDs.
 */
export function Storefront({ shopSlug }: { shopSlug: string }): ReactElement {
  const [view, setView] = useState<MenuView>({ status: "loading" });
  const [state, dispatch] = useReducer(
    storefrontReducer,
    initialStorefrontState,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const busyRef = useRef(false);
  const sequenceRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const previousMenuRef = useRef<ShopMenu | null>(null);
  const checkoutOpenRef = useRef(false);
  const lastFocusRefreshRef = useRef(0);

  const loadMenu = useCallback(
    async (mode: "initial" | "refresh") => {
      if (busyRef.current) return;
      if (mode === "refresh" && checkoutOpenRef.current) return;

      busyRef.current = true;
      const sequence = sequenceRef.current + 1;
      sequenceRef.current = sequence;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (mode === "refresh") setIsRefreshing(true);
      setRefreshError(null);

      try {
        const result = await fetchShopMenu(shopSlug, controller.signal);
        if (sequence !== sequenceRef.current || controller.signal.aborted) {
          return;
        }
        // A checkout or receipt owns the screen: never mutate its cart.
        if (checkoutOpenRef.current) return;

        if (result.kind === "not-found") {
          setView({ status: "not-found" });
          return;
        }

        if (result.kind === "error") {
          setView((current) =>
            current.status === "ready" || current.status === "empty"
              ? current
              : { status: "error", message: result.message },
          );
          setRefreshError(result.message);
          return;
        }

        const previousMenu = previousMenuRef.current;
        dispatch({
          type: "menuLoaded",
          items: result.menu.items,
          previousItems: previousMenu?.items ?? null,
        });
        previousMenuRef.current = result.menu;
        setView(
          result.menu.items.length === 0
            ? { status: "empty", menu: result.menu }
            : { status: "ready", menu: result.menu },
        );
      } catch {
        if (sequence !== sequenceRef.current || controller.signal.aborted) {
          return;
        }
        if (checkoutOpenRef.current) return;
        const message =
          "We couldn't refresh the menu. Please check your connection and try again.";
        setView((current) =>
          current.status === "ready" || current.status === "empty"
            ? current
            : { status: "error", message },
        );
        setRefreshError(message);
      } finally {
        if (sequence === sequenceRef.current) {
          busyRef.current = false;
          setIsRefreshing(false);
        }
      }
    },
    [shopSlug],
  );

  useEffect(() => {
    void loadMenu("initial");
    return () => {
      sequenceRef.current += 1;
      abortRef.current?.abort();
      busyRef.current = false;
    };
  }, [loadMenu]);

  // Refresh when the buyer comes back to the tab, unless checkout owns the screen.
  useEffect(() => {
    function refreshOnReturn() {
      if (checkoutOpenRef.current) return;
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_REFRESH_INTERVAL_MS) return;
      lastFocusRefreshRef.current = now;
      void loadMenu("refresh");
    }

    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [loadMenu]);

  function openCheckout() {
    checkoutOpenRef.current = true;
    abortRef.current?.abort();
    sequenceRef.current += 1;
    busyRef.current = false;
    setIsRefreshing(false);
    setRefreshError(null);
    setCheckoutOpen(true);
  }

  function closeCheckout() {
    checkoutOpenRef.current = false;
    setCheckoutOpen(false);
  }

  function completeCheckout() {
    dispatch({ type: "clear" });
    checkoutOpenRef.current = false;
    setCheckoutOpen(false);
  }

  const retryInitial = useCallback(() => {
    setView({ status: "loading" });
    void loadMenu("initial");
  }, [loadMenu]);

  const items =
    view.status === "ready" || view.status === "empty" ? view.menu.items : [];
  const menuVisible = view.status === "ready" || view.status === "empty";
  const shopName = menuVisible ? view.menu.name : null;
  const count = cartCount(state.cart);
  const subtotalPaise = cartSubtotalPaise(state.cart, items);

  if (checkoutOpen) {
    return (
      <Checkout
        shopSlug={shopSlug}
        items={items}
        cart={state.cart}
        onBack={closeCheckout}
        onComplete={completeCheckout}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-cream text-ink">
      <StorefrontTopBar shopName={shopName} />

      {view.status === "loading" ? <StorefrontSkeleton /> : null}
      {view.status === "not-found" ? (
        <StorefrontNotFound shopSlug={shopSlug} />
      ) : null}
      {view.status === "error" ? (
        <StorefrontError message={view.message} onRetry={retryInitial} />
      ) : null}

      {menuVisible ? (
        <main className="mx-auto w-full max-w-3xl px-4 pb-28 sm:px-6 lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8 lg:pb-16">
          <div className="min-w-0 pt-4 sm:pt-6">
            <ShopBanner menu={view.menu} />

            <section aria-labelledby="menu-heading" className="mt-7 sm:mt-8">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="menu-heading"
                    className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
                  >
                    Today&apos;s menu
                  </h2>
                  <p className="mt-1 text-sm text-ink-muted">
                    {view.status === "empty"
                      ? "No dishes are listed right now."
                      : "Add a dish, then checkout when you're ready."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void loadMenu("refresh")}
                  disabled={isRefreshing}
                  aria-label="Refresh today's menu"
                  aria-busy={isRefreshing}
                  className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-sm font-semibold text-ink transition hover:border-brand/35 hover:text-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-cream disabled:cursor-wait disabled:opacity-60"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v6h-6" />
                  </svg>
                  <span className="hidden sm:inline">
                    {isRefreshing ? "Refreshing" : "Refresh"}
                  </span>
                </button>
              </div>

              {state.notice ? (
                <div
                  role="status"
                  className="mt-4 flex items-start gap-3 rounded-control border border-brand/20 bg-brand-soft/70 px-4 py-3"
                >
                  <p className="min-w-0 flex-1 text-sm leading-relaxed text-ink">
                    {state.notice}
                  </p>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: "dismissNotice" })}
                    aria-label="Dismiss basket update"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-brand/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      className="h-4 w-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M5 5l10 10M15 5 5 15" />
                    </svg>
                  </button>
                </div>
              ) : null}

              {refreshError ? (
                <div
                  role="alert"
                  className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-ink"
                >
                  <p className="min-w-0 flex-1 leading-relaxed">{refreshError}</p>
                  <button
                    type="button"
                    onClick={() => void loadMenu("refresh")}
                    disabled={isRefreshing}
                    className="inline-flex min-h-9 items-center rounded-full border border-warning/30 bg-card px-3.5 text-xs font-semibold text-warning transition hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning disabled:opacity-60"
                  >
                    Retry
                  </button>
                </div>
              ) : null}

              {view.status === "empty" ? (
                <div className="mt-5 rounded-card border border-line bg-card px-6 py-10 text-center">
                  <p className="font-serif text-xl font-semibold text-ink">
                    No dishes listed right now
                  </p>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
                    There&apos;s nothing to order at the moment. Refresh to check
                    again.
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadMenu("refresh")}
                    disabled={isRefreshing}
                    className="mt-4 inline-flex min-h-10 items-center rounded-control border border-line bg-cream px-4 text-sm font-semibold text-ink transition hover:border-brand/35 hover:text-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60"
                  >
                    {isRefreshing ? "Refreshing…" : "Refresh menu"}
                  </button>
                </div>
              ) : (
                <ul className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
                  {items.map((item) => (
                    <DishRow
                      key={item.id}
                      item={item}
                      quantity={quantityOf(state.cart, item.id)}
                      totalQuantity={count}
                      lineCount={state.cart.length}
                      priceChanged={state.priceChangedIds.includes(item.id)}
                      onAdd={() => dispatch({ type: "add", item })}
                      onRemove={() => dispatch({ type: "remove", item })}
                    />
                  ))}
                </ul>
              )}

              <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                Prices are in INR and follow today&apos;s menu.
              </p>
            </section>
          </div>

          <div className="hidden pt-6 lg:block">
            <BasketSummary
              items={items}
              cart={state.cart}
              count={count}
              subtotalPaise={subtotalPaise}
              onCheckout={openCheckout}
            />
          </div>
        </main>
      ) : null}

      {menuVisible && count > 0 ? (
        <CartBar
          count={count}
          subtotalPaise={subtotalPaise}
          onCheckout={openCheckout}
        />
      ) : null}
    </div>
  );
}
