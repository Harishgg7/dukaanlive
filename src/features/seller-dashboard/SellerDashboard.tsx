"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { signOutAction } from "@/app/seller/sign-in/actions";
import type {
  MenuProposal,
  PaymentStatus,
  SellerOrder,
  SellerShop,
  ShopMenu,
} from "@/lib/contracts";
import { getFixtureSellerShop } from "@/lib/fixtures";

import {
  fetchSellerShop,
  patchSellerOrder,
  publishMenuProposal,
} from "./api";
import {
  applyOrderPatchToFixture,
  applyProposalToDrafts,
  applyProposalToMenuFixture,
  createInitialDrafts,
  createItemDraft,
  evaluateDrafts,
  rebaseMenuDrafts,
} from "./menuDraft";
import { MenuReviewPanel } from "./MenuReviewPanel";
import { OrdersPanel } from "./OrdersPanel";
import { StorefrontShareCard } from "./StorefrontShareCard";
import { useSellerOrderPoller } from "./useOrderPoller";
import type {
  ConflictAlert,
  DashboardMode,
  DashboardTab,
  MenuDraftMap,
  MenuItemDraft,
} from "./types";

export function SellerDashboard() {
  const [mode, setMode] = useState<DashboardMode>("loading");
  const [shop, setShop] = useState<SellerShop | null>(null);
  const [drafts, setDrafts] = useState<MenuDraftMap>({});
  const [activeTab, setActiveTab] = useState<DashboardTab>("menu");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [proposalNotice, setProposalNotice] = useState<string | null>(null);
  const [publishSuccess, setPublishSuccess] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictAlert | null>(null);

  const [busyOrderIds, setBusyOrderIds] = useState<
    Record<string, "confirm" | "reject" | "payment" | undefined>
  >({});
  const [orderErrors, setOrderErrors] = useState<
    Record<string, string | undefined>
  >({});

  // Discards a seller-dashboard response that a newer load has superseded.
  const loadSeqRef = useRef(0);

  const loadShop = useCallback(
    async (options?: {
      isRefresh?: boolean;
      silent?: boolean;
      preserveDrafts?: boolean;
    }) => {
      const isRefresh = options?.isRefresh ?? false;
      const silent = options?.silent ?? false;
      const preserveDrafts = options?.preserveDrafts ?? false;

      if (isRefresh && !silent) {
        setRefreshing(true);
      } else if (!isRefresh) {
        setMode("loading");
      }

      if (!silent) {
        setLoadError(null);
      }

      const requestSeq = loadSeqRef.current + 1;
      loadSeqRef.current = requestSeq;

      const result = await fetchSellerShop();

      // A newer load started while this one was in flight: drop the stale
      // response so an older snapshot can never overwrite a newer one.
      if (loadSeqRef.current !== requestSeq) return;

      if (result.kind === "ok") {
        setMode("live");
        setShop((previous) => {
          const prevRevision = previous?.menu.revision;
          const nextMenu = result.data.menu;
          if (previous && preserveDrafts) {
            setDrafts((current) => rebaseMenuDrafts(previous.menu, nextMenu, current));
          } else if (!previous || prevRevision !== nextMenu.revision || isRefresh) {
            setDrafts(createInitialDrafts(nextMenu));
          }
          return previous && preserveDrafts
            ? { ...previous, menu: nextMenu }
            : result.data;
        });
        if (isRefresh && !silent) {
          setConflict(null);
          setOrderErrors({});
          setPublishError(null);
        }
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else if (result.kind === "fixture_fallback") {
        const fixture = getFixtureSellerShop();
        setMode("fixture");
        setShop(fixture);
        setDrafts(createInitialDrafts(fixture.menu));
        if (isRefresh && !silent) {
          setConflict(null);
          setOrderErrors({});
          setPublishError(null);
          setProposalNotice(null);
          setPublishSuccess(null);
        }
      } else if (!silent) {
        setLoadError(result.message);
        if (!isRefresh) {
          setMode("error");
        }
      }

      if (isRefresh && !silent) {
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadShop();
  }, [loadShop]);

  const handlePolledOrders = useCallback((orders: SellerOrder[]) => {
    // Orders only: the menu and every unsaved draft stay exactly as they are.
    setShop((previous) => (previous ? { ...previous, orders } : previous));
  }, []);

  const handlePolledAuthFailure = useCallback(() => {
    setMode("unauthenticated");
  }, []);

  const handleOrdersRefreshError = useCallback((message: string) => {
    setLoadError(message);
  }, []);

  /**
   * Background order polling.
   *
   * Active only on the Orders tab of a live dashboard. The poller refreshes on
   * entry and on visibility return, pauses while the browser tab is hidden,
   * never overlaps a request, and discards anything overtaken by a
   * confirm/reject/payment mutation or by unmount.
   */
  const { refreshOrders, beginOrderMutation } = useSellerOrderPoller({
    ordersTabActive: activeTab === "orders" && mode === "live",
    onOrders: handlePolledOrders,
    onUnauthenticated: handlePolledAuthFailure,
    onManualError: handleOrdersRefreshError,
  });

  const refreshOrdersManually = useCallback(async () => {
    setRefreshing(true);
    setLoadError(null);
    try {
      await refreshOrders({ manual: true });
    } finally {
      setRefreshing(false);
    }
  }, [refreshOrders]);

  const evaluation = useMemo(() => {
    if (!shop) {
      return {
        proposal: null,
        fieldErrors: {},
        hasErrors: false,
        changedItems: [],
        tooManyChanges: false,
      };
    }
    return evaluateDrafts(shop.menu, drafts);
  }, [shop, drafts]);

  const pendingOrderCount = useMemo(() => {
    if (!shop) return 0;
    return shop.orders.filter((order) => order.status === "pending").length;
  }, [shop]);

  const activeDishCount = useMemo(() => {
    if (!shop) return 0;
    return shop.menu.items.filter((item) => !item.soldOut && item.stock > 0).length;
  }, [shop]);

  function handleEnterFixturePreview() {
    const fixture = getFixtureSellerShop();
    setMode("fixture");
    setShop(fixture);
    setDrafts(createInitialDrafts(fixture.menu));
    setLoadError(null);
    setConflict(null);
  }

  function handleProposal(proposal: MenuProposal) {
    if (!shop) return;
    setPublishSuccess(null);
    setPublishError(null);

    const applied = applyProposalToDrafts(shop.menu, drafts, proposal);
    if (!applied.ok) {
      setProposalNotice(null);
      if (applied.error === "stale_revision") {
        setConflict({
          title: "Menu changed since this draft was created",
          message: `The draft targeted revision ${proposal.revision}, but the published menu is at revision ${shop.menu.revision}. Refresh the menu before making changes.`,
          source: "menu",
        });
      } else {
        setPublishError(
          "The proposed change referenced an unknown menu item. Refresh the menu and try again.",
        );
      }
      return;
    }

    setConflict(null);
    setDrafts(applied.drafts);
    setProposalNotice(
      `Loaded ${applied.appliedCount} proposed ${
        applied.appliedCount === 1 ? "change" : "changes"
      } into review. Edit if needed, then press Publish.`,
    );
  }

  function handleUpdateItemDraft(itemId: string, patch: Partial<MenuItemDraft>) {
    if (!shop) return;
    setPublishSuccess(null);
    setPublishError(null);
    setDrafts((previous) => {
      const item = shop.menu.items.find((entry) => entry.id === itemId);
      const current = previous[itemId] ?? (item ? createItemDraft(item) : undefined);
      if (!current) return previous;
      return {
        ...previous,
        [itemId]: { ...current, ...patch },
      };
    });
  }

  function handleResetItemDraft(itemId: string) {
    if (!shop) return;
    const item = shop.menu.items.find((entry) => entry.id === itemId);
    if (!item) return;
    setPublishError(null);
    setDrafts((previous) => ({
      ...previous,
      [itemId]: createItemDraft(item),
    }));
  }

  function handleDiscardAllDrafts() {
    if (!shop) return;
    setDrafts(createInitialDrafts(shop.menu));
    setProposalNotice(null);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);
  }

  /**
   * A new product bumps the menu revision on the server, so replace the menu
   * and rebuild every draft from it. Adding is only offered while there are no
   * unpublished draft changes, so nothing the seller typed is discarded.
   */
  function handleProductAdded(menu: ShopMenu) {
    setShop((previous) => (previous ? { ...previous, menu } : previous));
    setDrafts(createInitialDrafts(menu));
    setProposalNotice(null);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);
  }

  async function handlePublish() {
    if (!shop || !evaluation.proposal) return;

    setPublishing(true);
    setPublishError(null);
    setPublishSuccess(null);
    setConflict(null);

    if (mode === "fixture") {
      const outcome = applyProposalToMenuFixture(shop.menu, evaluation.proposal);
      if (!outcome.ok) {
        setConflict({
          title: "Stale menu conflict",
          message:
            "The menu changed before your edits could be published. Refresh to load the latest menu.",
          source: "menu",
        });
      } else {
        setShop((previous) =>
          previous ? { ...previous, menu: outcome.menu } : previous,
        );
        setDrafts(createInitialDrafts(outcome.menu));
        setProposalNotice(null);
        setPublishSuccess(
          `Published menu updates (Revision ${outcome.menu.revision} · Fixture mode).`,
        );
      }
      setPublishing(false);
      return;
    }

    const result = await publishMenuProposal(shop.menu.slug, evaluation.proposal);

    if (result.kind === "ok") {
      setShop((previous) =>
        previous ? { ...previous, menu: result.data } : previous,
      );
      setDrafts(createInitialDrafts(result.data));
      setProposalNotice(null);
      setPublishSuccess(
        `Menu published successfully (Revision ${result.data.revision}).`,
      );
    } else if (result.kind === "unauthenticated") {
      setMode("unauthenticated");
    } else if (result.kind === "conflict") {
      setConflict({
        title: "Stale menu conflict",
        message: result.message,
        source: "menu",
      });
    } else if (result.kind === "fixture_fallback") {
      setPublishError(
        "The live publish endpoint is not configured yet. Refresh to switch to fixture mode.",
      );
    } else if (result.kind === "no_shop") {
      setMode("no_shop");
    } else {
      setPublishError(result.message);
    }

    setPublishing(false);
  }

  function replaceOrderInState(updatedOrder: SellerOrder) {
    setShop((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        orders: previous.orders.map((order) =>
          order.orderId === updatedOrder.orderId ? updatedOrder : order,
        ),
      };
    });
  }

  async function handleOrderAction(orderId: string, action: "confirm" | "reject") {
    if (!shop) return;

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: action }));
    setOrderErrors((previous) => ({ ...previous, [orderId]: undefined }));
    setConflict(null);

    // Pause background polling for the whole mutation and drop anything that
    // was already in flight, so a pre-mutation snapshot cannot revert it.
    const endMutation = beginOrderMutation();

    try {
      if (mode === "fixture") {
        const outcome = applyOrderPatchToFixture(shop, orderId, { action });
        if (!outcome.ok) {
          const message =
            outcome.code === "insufficient_stock"
              ? "Not enough stock left to confirm this order. Refresh or update stock on the Menu tab."
              : outcome.code === "invalid_state"
                ? "This order status cannot be changed anymore. Refresh orders to see the latest state."
                : "Order could not be found.";
          setOrderErrors((previous) => ({ ...previous, [orderId]: message }));
          setConflict({
            title:
              outcome.code === "insufficient_stock"
                ? "Stock conflict"
                : "Order conflict",
            message,
            source: "order",
            orderId,
          });
        } else {
          setShop(outcome.shop);
          if (action === "confirm" && evaluation.changedItems.length === 0) {
            setDrafts(createInitialDrafts(outcome.shop.menu));
          }
        }
        return;
      }

      const result = await patchSellerOrder(shop.menu.slug, orderId, { action });

      if (result.kind === "ok") {
        replaceOrderInState(result.data);
        // Confirming an order decrements stock and bumps menu revision on the
        // server. This silent sync keeps the seller's unsaved drafts intact.
        if (action === "confirm") {
          void loadShop({
            isRefresh: true,
            silent: true,
            preserveDrafts: true,
          });
        }
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "conflict") {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
        setConflict({
          title:
            result.code === "insufficient_stock"
              ? "Stock conflict"
              : "Order state conflict",
          message: result.message,
          source: "order",
          orderId,
        });
      } else if (result.kind === "fixture_fallback") {
        setOrderErrors((previous) => ({
          ...previous,
          [orderId]:
            "Live order endpoint is not configured yet. Refresh to use fixture mode.",
        }));
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
      }
    } finally {
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
      endMutation();
    }
  }

  async function handlePaymentChange(
    orderId: string,
    paymentStatus: PaymentStatus,
  ) {
    if (!shop) return;

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: "payment" }));
    setOrderErrors((previous) => ({ ...previous, [orderId]: undefined }));

    const endMutation = beginOrderMutation();

    try {
      if (mode === "fixture") {
        const outcome = applyOrderPatchToFixture(shop, orderId, { paymentStatus });
        if (!outcome.ok) {
          setOrderErrors((previous) => ({
            ...previous,
            [orderId]: "Could not update payment status in fixture mode.",
          }));
        } else {
          setShop(outcome.shop);
        }
        return;
      }

      const result = await patchSellerOrder(shop.menu.slug, orderId, {
        paymentStatus,
      });

      if (result.kind === "ok") {
        replaceOrderInState(result.data);
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
      } else if (result.kind === "conflict") {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
        setConflict({
          title: "Order conflict",
          message: result.message,
          source: "order",
          orderId,
        });
      } else if (result.kind === "fixture_fallback") {
        setOrderErrors((previous) => ({
          ...previous,
          [orderId]:
            "Live order endpoint is not configured yet. Refresh to use fixture mode.",
        }));
      } else if (result.kind === "no_shop") {
        setMode("no_shop");
      } else {
        setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
      }
    } finally {
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
      endMutation();
    }
  }

  if (mode === "loading") {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-6 sm:px-6">
        <div
          className="space-y-4 rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-6 shadow-[0_14px_38px_-18px_rgba(48,24,15,0.22)]"
          aria-busy="true"
        >
          <div className="h-3.5 w-32 animate-pulse rounded-full bg-[#E8D5B9]" />
          <div className="h-8 w-52 animate-pulse rounded-xl bg-[#E8D5B9]/70" />
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <div className="h-12 animate-pulse rounded-2xl bg-[#E8D5B9]/60" />
            <div className="h-12 animate-pulse rounded-2xl bg-[#E8D5B9]/60" />
          </div>
          <div className="h-36 animate-pulse rounded-2xl bg-[#FFF6E9]" />
        </div>
      </main>
    );
  }

  if (mode === "unauthenticated") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Sign in required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#68412D]">
            Sign in with your shop owner account to review daily menu updates
            and manage incoming neighbour orders.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/seller/sign-in"
              className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-[#30180F] px-6 py-3 text-sm font-semibold text-[#FFF6E9] no-underline shadow-sm transition-colors hover:bg-[#68412D]"
            >
              Go to seller sign in
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (mode === "no_shop") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Set up your shop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#68412D]">
            This account is signed in but does not have a shop yet. Add your
            business name, shop link and WhatsApp number to start selling.
          </p>
          <Link
            href="/seller/setup"
            className="mt-6 inline-flex min-h-12 items-center justify-center rounded-2xl bg-[#30180F] px-6 py-3 text-sm font-semibold text-[#FFF6E9] no-underline shadow-sm transition-colors hover:bg-[#68412D]"
          >
            Set up my shop
          </Link>
        </section>
      </main>
    );
  }

  if (mode === "error" || !shop) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="w-full rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-7 shadow-[0_18px_48px_-20px_rgba(48,24,15,0.24)]">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive · Seller Console
          </p>
          <h1 className="mt-2.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]">
            Could not load dashboard
          </h1>
          <p
            role="alert"
            className="mt-3 rounded-2xl border border-[#C47756]/40 bg-[#C47756]/12 px-4 py-3 text-sm font-medium text-[#30180F]"
          >
            {loadError ?? "An unexpected error occurred."}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void loadShop()}
              className="min-h-12 rounded-2xl bg-[#30180F] px-5 py-2.5 text-sm font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D]"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleEnterFixturePreview}
              className="min-h-12 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-5 py-2.5 text-sm font-semibold text-[#68412D] transition-colors hover:bg-[#E8D5B9]/40"
            >
              Preview with fixtures
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-4 sm:px-6 sm:pt-7">
      <header className="overflow-hidden rounded-3xl border border-[#68412D]/20 bg-[#30180F] text-[#FFF6E9] shadow-[0_20px_48px_-20px_rgba(48,24,15,0.48)]">
        <div className="px-5 pb-5 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2 w-2 rounded-full bg-[#C58B45]"
                  aria-hidden="true"
                />
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
                  DukaanLive Seller
                </p>
              </div>
              <h1 className="mt-1.5 truncate font-serif text-2xl font-semibold tracking-tight text-[#FFF6E9]">
                {shop.menu.name}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#E8D5B9]">
                <span className="font-mono text-[11px] opacity-90">
                  /s/{shop.menu.slug}
                </span>
                <span aria-hidden="true" className="text-[#C58B45]">
                  •
                </span>
                <span className="rounded-full border border-[#C58B45]/40 bg-[#68412D]/50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FFF6E9]">
                  Rev {shop.menu.revision}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  activeTab === "orders"
                    ? void refreshOrdersManually()
                    : void loadShop({ isRefresh: true })
                }
                disabled={refreshing}
                className="min-h-10 rounded-xl border border-[#E8D5B9]/25 bg-[#68412D]/60 px-3.5 py-1.5 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D] active:scale-[0.98] disabled:opacity-50"
              >
                {refreshing ? "Syncing…" : "Refresh"}
              </button>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="min-h-10 rounded-xl border border-[#E8D5B9]/20 bg-transparent px-3 py-1.5 text-xs font-medium text-[#E8D5B9] transition-colors hover:border-[#E8D5B9]/40 hover:text-[#FFF6E9]"
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl border border-[#E8D5B9]/15 bg-[#68412D]/35 p-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Available
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#FFF6E9]">
                {activeDishCount}/{shop.menu.items.length}
              </p>
            </div>
            <div className="border-x border-[#E8D5B9]/15 px-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Pending
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#C58B45]">
                {pendingOrderCount}
              </p>
            </div>
            <div className="pl-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]/80">
                Orders
              </p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-[#FFF6E9]">
                {shop.orders.length}
              </p>
            </div>
          </div>
        </div>

        {mode === "fixture" ? (
          <div className="border-t border-[#E8D5B9]/15 bg-[#68412D]/60 px-5 py-2.5 text-xs text-[#E8D5B9]">
            <span className="font-semibold text-[#C58B45]">Fixture mode:</span>{" "}
            Backend endpoints or credentials are not connected yet. Edits stay
            in this browser session.
          </div>
        ) : null}
      </header>

      <StorefrontShareCard slug={shop.menu.slug} name={shop.menu.name} />

      {loadError ? (
        <p
          role="alert"
          className="mt-3 rounded-2xl border border-[#C47756]/50 bg-[#C47756]/15 px-4 py-3 text-xs font-medium text-[#30180F]"
        >
          {loadError}
        </p>
      ) : null}

      <nav
        aria-label="Dashboard sections"
        className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E8D5B9] bg-[#E8D5B9]/55 p-1.5 shadow-xs"
      >
        <button
          type="button"
          aria-current={activeTab === "menu" ? "page" : undefined}
          onClick={() => setActiveTab("menu")}
          className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
            activeTab === "menu"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Menu</span>
          {evaluation.changedItems.length > 0 ? (
            <span className="rounded-full bg-[#C58B45] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#30180F]">
              {evaluation.changedItems.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-current={activeTab === "orders" ? "page" : undefined}
          onClick={() => setActiveTab("orders")}
          className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
            activeTab === "orders"
              ? "bg-[#FFFDF9] text-[#30180F] shadow-sm ring-1 ring-[#30180F]/8"
              : "text-[#68412D] hover:text-[#30180F]"
          }`}
        >
          <span>Orders</span>
          {pendingOrderCount > 0 ? (
            <span className="rounded-full bg-[#C47756] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#FFF6E9]">
              {pendingOrderCount}
            </span>
          ) : null}
        </button>
      </nav>

      <div className="mt-5">
        {activeTab === "menu" ? (
          <MenuReviewPanel
            menu={shop.menu}
            drafts={drafts}
            evaluation={evaluation}
            isFixtureMode={mode === "fixture"}
            publishing={publishing}
            refreshing={refreshing}
            proposalNotice={proposalNotice}
            publishSuccess={publishSuccess}
            publishError={publishError}
            conflict={conflict?.source === "menu" ? conflict : null}
            onProposal={handleProposal}
            onUpdateItemDraft={handleUpdateItemDraft}
            onResetItemDraft={handleResetItemDraft}
            onDiscardAllDrafts={handleDiscardAllDrafts}
            onPublish={() => void handlePublish()}
            onRefresh={() => void loadShop({ isRefresh: true })}
            onProductAdded={handleProductAdded}
          />
        ) : (
          <OrdersPanel
            orders={shop.orders}
            busyOrderIds={busyOrderIds}
            orderErrors={orderErrors}
            conflict={conflict?.source === "order" ? conflict : null}
            refreshing={refreshing}
            onOrderAction={(orderId, action) =>
              void handleOrderAction(orderId, action)
            }
            onPaymentChange={(orderId, paymentStatus) =>
              void handlePaymentChange(orderId, paymentStatus)
            }
            onRefresh={() => void loadShop({ isRefresh: true })}
            onRefreshOrders={() => void refreshOrdersManually()}
          />
        )}
      </div>
    </main>
  );
}
