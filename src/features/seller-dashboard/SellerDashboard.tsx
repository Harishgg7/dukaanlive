"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { signOutAction } from "@/app/seller/sign-in/actions";
import type {
  MenuProposal,
  PaymentStatus,
  SellerOrder,
  SellerShop,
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
} from "./menuDraft";
import { MenuReviewPanel } from "./MenuReviewPanel";
import { OrdersPanel } from "./OrdersPanel";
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

  const loadShop = useCallback(
    async (options?: { isRefresh?: boolean; silent?: boolean }) => {
      const isRefresh = options?.isRefresh ?? false;
      const silent = options?.silent ?? false;

      if (isRefresh && !silent) {
        setRefreshing(true);
      } else if (!isRefresh) {
        setMode("loading");
      }

      if (!silent) {
        setLoadError(null);
      }

      const result = await fetchSellerShop();

      if (result.kind === "ok") {
        setMode("live");
        setShop((previous) => {
          const prevRevision = previous?.menu.revision;
          const nextMenu = result.data.menu;
          if (!previous || prevRevision !== nextMenu.revision || isRefresh) {
            setDrafts(createInitialDrafts(nextMenu));
          }
          return result.data;
        });
        if (isRefresh && !silent) {
          setConflict(null);
          setOrderErrors({});
          setPublishError(null);
        }
      } else if (result.kind === "unauthenticated") {
        setMode("unauthenticated");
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
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
      return;
    }

    const result = await patchSellerOrder(shop.menu.slug, orderId, { action });

    if (result.kind === "ok") {
      replaceOrderInState(result.data);
      // Confirming an order decrements stock and bumps menu revision on the server.
      if (action === "confirm") {
        void loadShop({ isRefresh: true, silent: true });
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
    } else {
      setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
    }

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
  }

  async function handlePaymentChange(
    orderId: string,
    paymentStatus: PaymentStatus,
  ) {
    if (!shop) return;

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: "payment" }));
    setOrderErrors((previous) => ({ ...previous, [orderId]: undefined }));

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
      setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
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
    } else {
      setOrderErrors((previous) => ({ ...previous, [orderId]: result.message }));
    }

    setBusyOrderIds((previous) => ({ ...previous, [orderId]: undefined }));
  }

  if (mode === "loading") {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-6">
        <div className="surface space-y-4 p-5" aria-busy="true">
          <div className="h-4 w-28 rounded bg-line" />
          <div className="h-7 w-48 rounded bg-line" />
          <div className="grid grid-cols-2 gap-2 pt-2">
            <div className="h-11 rounded-control bg-line" />
            <div className="h-11 rounded-control bg-line" />
          </div>
          <div className="h-32 rounded-control bg-cream" />
        </div>
      </main>
    );
  }

  if (mode === "unauthenticated") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="surface w-full p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
            DukaanLive Seller
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-ink">
            Sign in required
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            Sign in with your shop owner account to review menu changes and
            manage incoming orders.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/seller/sign-in"
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-5 py-2.5 text-sm font-semibold text-white no-underline hover:bg-brand-strong"
            >
              Go to seller sign in
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (mode === "error" || !shop) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4 py-10">
        <section className="surface w-full p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
            DukaanLive Seller
          </p>
          <h1 className="mt-2 text-xl font-semibold text-ink">
            Could not load seller dashboard
          </h1>
          <p role="alert" className="mt-2 text-sm text-danger">
            {loadError ?? "An unexpected error occurred."}
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void loadShop()}
              className="min-h-11 rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-white"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleEnterFixturePreview}
              className="min-h-11 rounded-control border border-line bg-card px-4 py-2.5 text-sm font-semibold text-ink"
            >
              Preview with fixtures
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-12 pt-4 sm:px-6 sm:pt-6">
      <header className="surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
              DukaanLive Seller
            </p>
            <h1 className="mt-1 truncate text-xl font-semibold text-ink">
              {shop.menu.name}
            </h1>
            <p className="mt-0.5 text-xs text-ink-muted">
              /{shop.menu.slug} · Rev {shop.menu.revision}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void loadShop({ isRefresh: true })}
              disabled={refreshing}
              className="min-h-10 rounded-control border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brand-soft/40 disabled:opacity-50"
            >
              {refreshing ? "Syncing…" : "Refresh"}
            </button>
            <form action={signOutAction}>
              <button
                type="submit"
                className="min-h-10 rounded-control border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>

        {mode === "fixture" ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">
            <span>
              <strong>Fixture mode:</strong> Backend endpoints or credentials
              are not connected yet. Changes stay in this browser session.
            </span>
          </div>
        ) : null}

        {loadError ? (
          <p
            role="alert"
            className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
          >
            {loadError}
          </p>
        ) : null}

        <nav
          aria-label="Dashboard sections"
          className="mt-4 grid grid-cols-2 gap-1.5 rounded-control border border-line bg-cream p-1"
        >
          <button
            type="button"
            aria-current={activeTab === "menu" ? "page" : undefined}
            onClick={() => setActiveTab("menu")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-[0.45rem] px-3 py-2 text-sm font-semibold transition-colors ${
              activeTab === "menu"
                ? "bg-card text-ink shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <span>Menu</span>
            {evaluation.changedItems.length > 0 ? (
              <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                {evaluation.changedItems.length}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-current={activeTab === "orders" ? "page" : undefined}
            onClick={() => setActiveTab("orders")}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-[0.45rem] px-3 py-2 text-sm font-semibold transition-colors ${
              activeTab === "orders"
                ? "bg-card text-ink shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <span>Orders</span>
            {pendingOrderCount > 0 ? (
              <span className="rounded-full bg-warning px-2 py-0.5 text-xs font-semibold text-white">
                {pendingOrderCount}
              </span>
            ) : null}
          </button>
        </nav>
      </header>

      <div className="mt-4">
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
          />
        )}
      </div>
    </main>
  );
}
