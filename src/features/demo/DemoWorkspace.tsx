"use client";

import Link from "next/link";
import { useState } from "react";

import { TiffinMark } from "@/features/storefront/artwork";
import type {
  OrderReceipt,
  PaymentStatus,
  SellerOrder,
  ShopMenu,
  ShopSettings,
} from "@/lib/contracts";
import { MAX_LINE_QUANTITY } from "@/lib/validation";

import { DemoBuyerPane } from "./DemoBuyerPane";
import {
  DEMO_SCENARIOS,
  getDemoScenarioCopy,
  type DemoScenario,
  type DemoScenarioId,
} from "./demoScenarios";
import { DemoSellerPane } from "./DemoSellerPane";

function reconcileCartWithMenu(
  prevCart: Record<string, number>,
  menu: ShopMenu,
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const item of menu.items) {
    const qty = prevCart[item.id] ?? 0;
    if (qty <= 0 || item.soldOut || item.stock <= 0) continue;
    next[item.id] = Math.min(qty, item.stock, MAX_LINE_QUANTITY);
  }
  return next;
}

export function DemoWorkspace() {
  const [scenarioId, setScenarioId] = useState<DemoScenarioId>("meenas-tiffin");
  const [scenario, setScenario] = useState<DemoScenario>(() =>
    getDemoScenarioCopy("meenas-tiffin"),
  );
  const [menu, setMenu] = useState<ShopMenu>(() => scenario.menu);
  const [settings, setSettings] = useState<ShopSettings>(() => scenario.settings);
  const [orders, setOrders] = useState<SellerOrder[]>(() => scenario.orders);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [lastReceipt, setLastReceipt] = useState<OrderReceipt | null>(null);
  const [mobilePane, setMobilePane] = useState<"seller" | "buyer">("seller");
  const [syncMessage, setSyncMessage] = useState<string>(
    "Live sync active · Changes in either pane update the other instantly",
  );

  function loadScenario(id: DemoScenarioId, reason: "switch" | "reset") {
    const fresh = getDemoScenarioCopy(id);
    setScenarioId(id);
    setScenario(fresh);
    setMenu(fresh.menu);
    setSettings(fresh.settings);
    setOrders(fresh.orders);
    setCart({});
    setLastReceipt(null);
    setSyncMessage(
      reason === "reset"
        ? `Reset ${fresh.label} to initial demo state.`
        : `Loaded ${fresh.label} sandbox.`,
    );
  }

  function handleToggleOpen(isOpen: boolean) {
    setMenu((prev) => ({ ...prev, isOpen }));
    setSettings((prev) => ({ ...prev, isOpen }));
    setSyncMessage(
      isOpen
        ? "Shop reopened — Buyer storefront is accepting orders."
        : "Shop paused — Buyer storefront updated immediately.",
    );
  }

  function handlePausedReasonChange(pausedReason: string) {
    setMenu((prev) => ({ ...prev, pausedReason }));
    setSettings((prev) => ({ ...prev, pausedReason }));
  }

  function handleUpiIdChange(upiId: string | null) {
    setSettings((prev) => ({ ...prev, upiId }));
    setSyncMessage(
      upiId
        ? `UPI ID updated to ${upiId} for buyer QR checkout.`
        : "UPI ID cleared — buyer checkout switched to COD only.",
    );
  }

  function handlePublishMenu(nextMenu: ShopMenu) {
    setMenu(nextMenu);
    setCart((prev) => reconcileCartWithMenu(prev, nextMenu));
    setSyncMessage(
      `Published revision #${nextMenu.revision} — Buyer menu updated live.`,
    );
  }

  function handleChangeCart(itemId: string, nextQuantity: number) {
    setCart((prev) => {
      const next = { ...prev };
      if (nextQuantity <= 0) {
        delete next[itemId];
      } else {
        next[itemId] = nextQuantity;
      }
      return next;
    });
  }

  function handlePlaceOrder(order: SellerOrder, receipt: OrderReceipt) {
    setOrders((prev) => [order, ...prev]);
    setCart({});
    setLastReceipt(receipt);
    setSyncMessage(
      `New order #${order.orderId.slice(0, 6).toUpperCase()} from ${order.buyerName} added to Seller Queue.`,
    );
  }

  function handleOrderAction(orderId: string, action: "confirm" | "reject") {
    const target = orders.find((o) => o.orderId === orderId);
    if (!target || target.status !== "pending") return;

    if (action === "reject") {
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === orderId ? { ...o, status: "rejected" } : o,
        ),
      );
      setSyncMessage(
        `Order #${orderId.slice(0, 6).toUpperCase()} rejected — stock unchanged.`,
      );
      return;
    }

    // Confirm: decrement stock on live menu & reconcile cart.
    const qtyByItem = new Map<string, number>();
    for (const line of target.lines) {
      qtyByItem.set(line.itemId, (qtyByItem.get(line.itemId) ?? 0) + line.quantity);
    }

    const updatedMenu: ShopMenu = {
      ...menu,
      revision: menu.revision + 1,
      items: menu.items.map((item) => {
        const orderedQty = qtyByItem.get(item.id) ?? 0;
        if (orderedQty === 0) return item;
        const nextStock = Math.max(0, item.stock - orderedQty);
        return {
          ...item,
          stock: nextStock,
          soldOut: nextStock === 0 ? true : item.soldOut,
        };
      }),
    };

    setOrders((prev) =>
      prev.map((o) =>
        o.orderId === orderId ? { ...o, status: "confirmed" } : o,
      ),
    );
    setMenu(updatedMenu);
    setCart((prev) => reconcileCartWithMenu(prev, updatedMenu));
    setSyncMessage(
      `Order #${orderId.slice(0, 6).toUpperCase()} confirmed — stock deducted & synced to Buyer storefront.`,
    );
  }

  function handlePaymentToggle(orderId: string, nextStatus: PaymentStatus) {
    setOrders((prev) =>
      prev.map((o) =>
        o.orderId === orderId ? { ...o, paymentStatus: nextStatus } : o,
      ),
    );
    setSyncMessage(
      `Order #${orderId.slice(0, 6).toUpperCase()} marked ${nextStatus}.`,
    );
  }

  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const cartCount = Object.values(cart).reduce((sum, n) => sum + n, 0);

  return (
    <div className="min-h-dvh bg-cream text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-cream/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2 rounded-control focus-visible:outline-none"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand/15 bg-brand-soft">
                <TiffinMark className="h-6 w-6" />
              </span>
              <span className="font-serif text-base font-semibold tracking-tight text-ink">
                Dukaan<span className="text-brand">Live</span>
              </span>
            </Link>
            <span className="hidden rounded-full border border-brand/25 bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-strong sm:inline-block">
              Interactive Split-Screen Sandbox
            </span>
          </div>

          {/* Scenario Switcher + Reset */}
          <div className="flex flex-wrap items-center gap-1.5">
            {DEMO_SCENARIOS.map((item) => {
              const active = item.id === scenarioId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => loadScenario(item.id, "switch")}
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border-brand bg-brand text-white shadow-sm"
                      : "border-line bg-card text-ink hover:border-brand/40"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => loadScenario(scenarioId, "reset")}
              className="rounded-full border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-ink/40 hover:text-ink"
            >
              Reset demo
            </button>
          </div>
        </div>

        {/* Live Sync Status + Mobile Pane Toggle */}
        <div className="border-t border-line/70 bg-card/70 px-4 py-2 sm:px-6">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-xs text-ink-muted">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-success"
              />
              <span>{syncMessage}</span>
            </p>

            <div className="flex items-center gap-1.5 lg:hidden">
              <button
                type="button"
                onClick={() => setMobilePane("seller")}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  mobilePane === "seller"
                    ? "bg-brand text-white"
                    : "border border-line bg-card text-ink-muted"
                }`}
              >
                Seller ({pendingCount} pending)
              </button>
              <button
                type="button"
                onClick={() => setMobilePane("buyer")}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  mobilePane === "buyer"
                    ? "bg-brand text-white"
                    : "border border-line bg-card text-ink-muted"
                }`}
              >
                Buyer ({cartCount} in cart)
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Split-Screen Workspace */}
      <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
        <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
          <div className={mobilePane === "seller" ? "block" : "hidden lg:block"}>
            <DemoSellerPane
              menu={menu}
              settings={settings}
              orders={orders}
              photoDraftSamples={scenario.photoDraftSamples}
              voiceExamples={scenario.voiceExamples}
              onToggleOpen={handleToggleOpen}
              onPausedReasonChange={handlePausedReasonChange}
              onUpiIdChange={handleUpiIdChange}
              onPublishMenu={handlePublishMenu}
              onOrderAction={handleOrderAction}
              onPaymentToggle={handlePaymentToggle}
            />
          </div>

          <div className={mobilePane === "buyer" ? "block" : "hidden lg:block"}>
            <DemoBuyerPane
              menu={menu}
              settings={settings}
              tagline={scenario.tagline}
              pickupSlots={scenario.pickupSlots}
              cart={cart}
              onChangeCart={handleChangeCart}
              onPlaceOrder={handlePlaceOrder}
              lastReceipt={lastReceipt}
              onClearReceipt={() => setLastReceipt(null)}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
