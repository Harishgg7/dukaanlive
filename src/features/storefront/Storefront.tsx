"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactElement,
} from "react";

import {
  loadLastOrder,
  toSafeCartLines,
  type SavedLastOrder,
} from "@/features/checkout/buyerStorage";
import { Checkout } from "@/features/checkout/Checkout";
import type { ShopMenu } from "@/lib/contracts";

import { BasketSummary, CartBar } from "./CartBar";
import { DemandRequestCard } from "./DemandRequestCard";
import { DishRow } from "./DishRow";
import { fetchShopMenu } from "./storefrontApi";
import { ShopBanner, StorefrontTopBar } from "./StorefrontHeader";
import {
  cartCount,
  cartSubtotalPaise,
  deriveMenuCategories,
  filterMenuItems,
  initialStorefrontState,
  matchLinesToMenu,
  quantityOf,
  storefrontReducer,
  type DietaryFilter,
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
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedDietary, setSelectedDietary] = useState<DietaryFilter>("all");
  const [lastOrder, setLastOrder] = useState<SavedLastOrder | null>(null);
  const [repeatDismissed, setRepeatDismissed] = useState(false);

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

  useEffect(() => {
    setLastOrder(loadLastOrder(shopSlug));
    setRepeatDismissed(false);
  }, [shopSlug]);

  function openCheckout() {
    if (view.status === "ready" && view.menu.isOpen === false) return;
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
    setLastOrder(loadLastOrder(shopSlug));
    setRepeatDismissed(false);
    void loadMenu("refresh");
  }

  const retryInitial = useCallback(() => {
    setView({ status: "loading" });
    void loadMenu("initial");
  }, [loadMenu]);

  const items = useMemo(
    () =>
      view.status === "ready" || view.status === "empty" ? view.menu.items : [],
    [view],
  );
  const menuVisible = view.status === "ready" || view.status === "empty";
  const activeMenu = menuVisible ? view.menu : null;
  const shopName = activeMenu ? activeMenu.name : null;
  const shopPaused = activeMenu?.isOpen === false;
  const count = cartCount(state.cart);
  const subtotalPaise = cartSubtotalPaise(state.cart, items);

  const categories = useMemo(
    () => (activeMenu ? deriveMenuCategories(activeMenu) : []),
    [activeMenu],
  );
  const hasDietaryTags = useMemo(
    () => items.some((item) => item.dietary !== undefined),
    [items],
  );
  const showFilters =
    items.length > 3 || categories.length > 0 || hasDietaryTags;
  const effectiveCategory =
    selectedCategory === "all" ||
    categories.some((cat) => cat.toLowerCase() === selectedCategory.toLowerCase())
      ? selectedCategory
      : "all";

  const filteredItems = useMemo(
    () =>
      filterMenuItems(items, {
        query: searchQuery,
        category: effectiveCategory,
        dietary: selectedDietary,
      }),
    [items, searchQuery, effectiveCategory, selectedDietary],
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    effectiveCategory !== "all" ||
    selectedDietary !== "all";

  const matchedLastOrder = useMemo(() => {
    if (!lastOrder || items.length === 0) return null;
    const matched = matchLinesToMenu(toSafeCartLines(lastOrder.lines), items);
    return matched.cart.length > 0 ? matched : null;
  }, [lastOrder, items]);

  if (checkoutOpen) {
    return (
      <Checkout
        shopSlug={shopSlug}
        items={items}
        cart={state.cart}
        isOpen={!shopPaused}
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
                  {view.status === "empty" ? (
                    <p className="mt-1 text-sm text-ink-muted">
                      No items are listed right now.
                    </p>
                  ) : null}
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

              {view.status === "ready" &&
              matchedLastOrder &&
              !repeatDismissed ? (
                <div
                  data-testid="repeat-last-order-banner"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-brand/25 bg-brand-soft/65 px-4 py-3.5 shadow-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-strong">
                      Welcome back
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">
                      Repeat last order
                    </p>
                    <p className="mt-0.5 truncate text-xs text-ink-muted">
                      {matchedLastOrder.matchedLabels.join(", ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={shopPaused}
                      onClick={() => {
                        if (!lastOrder) return;
                        dispatch({
                          type: "repeatOrder",
                          lines: toSafeCartLines(lastOrder.lines),
                          items,
                        });
                        setRepeatDismissed(true);
                      }}
                      className="inline-flex min-h-9 items-center rounded-full bg-brand px-4 text-xs font-semibold text-cream shadow-sm transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {shopPaused ? "Shop paused" : "Repeat last order"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRepeatDismissed(true)}
                      aria-label="Dismiss repeat last order"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-brand/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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
                </div>
              ) : null}

              {view.status === "ready" && showFilters ? (
                <div className="mt-5 space-y-3" aria-label="Filter menu">
                  <div className="relative">
                    <svg
                      viewBox="0 0 20 20"
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <circle cx="8.5" cy="8.5" r="5.5" />
                      <path d="m13 13 4 4" strokeLinecap="round" />
                    </svg>
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Search dishes, ingredients, or category…"
                      aria-label="Search menu items"
                      className="w-full rounded-control border border-line bg-card py-2.5 pr-10 pl-10 text-sm text-ink placeholder:text-ink-muted/75 transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted transition hover:bg-cream hover:text-ink"
                      >
                        <svg
                          viewBox="0 0 20 20"
                          className="h-3.5 w-3.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M5 5l10 10M15 5 5 15" />
                        </svg>
                      </button>
                    ) : null}
                  </div>

                  {categories.length > 0 || hasDietaryTags ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {categories.length > 0 ? (
                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          role="group"
                          aria-label="Filter by category"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedCategory("all")}
                            aria-pressed={effectiveCategory === "all"}
                            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                              effectiveCategory === "all"
                                ? "border-brand bg-brand text-cream"
                                : "border-line bg-card text-ink hover:border-brand/40"
                            }`}
                          >
                            All
                          </button>
                          {categories.map((category) => {
                            const active =
                              effectiveCategory.toLowerCase() ===
                              category.toLowerCase();
                            return (
                              <button
                                key={category}
                                type="button"
                                onClick={() => setSelectedCategory(category)}
                                aria-pressed={active}
                                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                                  active
                                    ? "border-brand bg-brand text-cream"
                                    : "border-line bg-card text-ink hover:border-brand/40"
                                }`}
                              >
                                {category}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}

                      {hasDietaryTags ? (
                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          role="group"
                          aria-label="Filter by dietary preference"
                        >
                          {(
                            [
                              { value: "all", label: "All", dot: null },
                              {
                                value: "veg",
                                label: "Veg",
                                dot: "bg-[#1c7a4a]",
                              },
                              {
                                value: "egg",
                                label: "Egg",
                                dot: "bg-[#d97706]",
                              },
                              {
                                value: "non_veg",
                                label: "Non-veg",
                                dot: "bg-[#a12a1f]",
                              },
                            ] as const
                          ).map((option) => {
                            const active = selectedDietary === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                onClick={() =>
                                  setSelectedDietary(option.value)
                                }
                                aria-pressed={active}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                                  active
                                    ? "border-ink bg-ink text-cream"
                                    : "border-line bg-card text-ink hover:border-ink/35"
                                }`}
                              >
                                {option.dot ? (
                                  <span
                                    aria-hidden="true"
                                    className={`h-2 w-2 rounded-full ${option.dot}`}
                                  />
                                ) : null}
                                {option.label}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {view.status === "empty" ? (
                <div className="mt-5 rounded-card border border-line bg-card px-6 py-10 text-center">
                  <p className="font-serif text-xl font-semibold text-ink">
                    This shop is getting ready
                  </p>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
                    The seller has not added products yet. Refresh to check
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
              ) : filteredItems.length === 0 ? (
                <div className="mt-5 rounded-card border border-line bg-card px-6 py-9 text-center">
                  <p className="font-serif text-lg font-semibold text-ink">
                    No dishes match your filter
                  </p>
                  <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-muted">
                    Try clearing the search or switching category and dietary
                    filters.
                  </p>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedCategory("all");
                        setSelectedDietary("all");
                      }}
                      className="mt-4 inline-flex min-h-9 items-center rounded-full border border-line bg-cream px-4 text-xs font-semibold text-ink transition hover:border-brand/40 hover:text-brand-strong"
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
                  {filteredItems.map((item) => (
                    <DishRow
                      key={item.id}
                      item={item}
                      quantity={quantityOf(state.cart, item.id)}
                      totalQuantity={count}
                      lineCount={state.cart.length}
                      priceChanged={state.priceChangedIds.includes(item.id)}
                      shopPaused={shopPaused}
                      onAdd={() => dispatch({ type: "add", item })}
                      onRemove={() => dispatch({ type: "remove", item })}
                    />
                  ))}
                </ul>
              )}

              <DemandRequestCard
                shopSlug={shopSlug}
                initialQuery={
                  filteredItems.length === 0 ? searchQuery.trim() : ""
                }
              />
            </section>
          </div>

          <div className="hidden pt-6 lg:block">
            <BasketSummary
              items={items}
              cart={state.cart}
              count={count}
              subtotalPaise={subtotalPaise}
              shopPaused={shopPaused}
              onCheckout={openCheckout}
            />
          </div>
        </main>
      ) : null}

      {menuVisible && count > 0 ? (
        <CartBar
          count={count}
          subtotalPaise={subtotalPaise}
          shopPaused={shopPaused}
          onCheckout={openCheckout}
        />
      ) : null}
    </div>
  );
}
