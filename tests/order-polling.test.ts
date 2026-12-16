import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createOrderPoller,
  ORDER_POLL_INTERVAL_MS,
  type OrderRefreshOutcome,
} from "@/features/seller-dashboard/orderPolling";
import type { SellerOrder } from "@/lib/contracts";

/**
 * Focused tests for the Orders tab refresh policy: entry refresh, visibility
 * handling, no overlap, stale-response discarding, mutation races, auth stop
 * and unmount. The poller is driven directly with a controllable loader and
 * fake timers, so every rule is asserted without a browser or a server.
 */

type PendingCall = {
  signal: AbortSignal;
  resolve: (outcome: OrderRefreshOutcome) => void;
};

function order(
  orderId: string,
  status: SellerOrder["status"] = "pending",
): SellerOrder {
  return {
    orderId,
    totalPaise: 5000,
    lines: [{ itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 5000 }],
    status,
    paymentMethod: "cod",
    paymentStatus: "unpaid",
    buyerName: "Aarti Sharma",
    flatNumber: "B-402",
    createdAt: "2026-02-10T05:30:00.000Z",
  };
}

function createHarness() {
  const calls: PendingCall[] = [];
  const applied: SellerOrder[][] = [];
  const errors: string[] = [];
  const states = { authFailures: 0, intervalMs: 0 };

  let intervalHandler: (() => void) | null = null;

  const poller = createOrderPoller({
    loadOrders: (signal) =>
      new Promise<OrderRefreshOutcome>((resolve) => {
        calls.push({ signal, resolve });
      }),
    onOrders: (orders) => applied.push(orders),
    onUnauthenticated: () => {
      states.authFailures += 1;
    },
    onError: (message) => errors.push(message),
    intervalMs: 1000,
    timers: {
      setInterval: (handler, ms) => {
        intervalHandler = handler;
        states.intervalMs = ms;
        return "interval-handle";
      },
      clearInterval: () => {
        intervalHandler = null;
      },
    },
  });

  return {
    poller,
    calls,
    applied,
    errors,
    states,
    get intervalMs() {
      return states.intervalMs;
    },
    /** Fires the poll interval if one is still scheduled. */
    tick(): boolean {
      if (!intervalHandler) return false;
      intervalHandler();
      return true;
    },
  };
}

/** Lets every pending microtask and promise callback run. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("orders polling schedule", () => {
  it("refreshes on entering Orders and stops when the section is left", async () => {
    const h = createHarness();
    assert.equal(h.calls.length, 0, "nothing is polled before Orders is opened");

    h.poller.setOrdersTabActive(true);
    assert.equal(h.calls.length, 1, "entering Orders refreshes immediately");
    assert.equal(h.poller.isPolling, true);
    assert.equal(h.intervalMs, 1000);

    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await settle();
    assert.equal(h.applied.length, 1);
    assert.equal(h.applied[0]?.[0]?.orderId, "a");

    h.poller.setOrdersTabActive(false);
    assert.equal(h.poller.isPolling, false);
    assert.equal(h.tick(), false, "the interval is cleared when leaving Orders");
  });

  it("polls on the interval only while Orders is visible and the tab is active", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await settle();

    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 2, "a visible interval tick refreshes");
    h.calls[1]!.resolve({ kind: "ok", orders: [order("a", "confirmed")] });
    await settle();
    assert.equal(h.applied.at(-1)?.[0]?.status, "confirmed");

    // Hidden browser tab: the interval stops and nothing is polled.
    h.poller.setDocumentVisible(false);
    assert.equal(h.poller.isPolling, false);
    assert.equal(h.tick(), false);
    assert.equal(h.calls.length, 2);

    // Returning to the tab refreshes at once and restarts the interval.
    h.poller.setDocumentVisible(true);
    assert.equal(h.calls.length, 3, "visibility return refreshes immediately");
    assert.equal(h.poller.isPolling, true);
  });

  it("drops the in-flight read when the browser tab is hidden", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    const pending = h.calls[0]!;

    h.poller.setDocumentVisible(false);
    assert.equal(pending.signal.aborted, true);

    pending.resolve({ kind: "ok", orders: [order("stale")] });
    await settle();
    assert.equal(h.applied.length, 0, "a hidden-tab response is discarded");
  });

  it("never overlaps two background requests", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    assert.equal(h.calls.length, 1);

    assert.equal(h.tick(), true);
    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 1, "a pending read is never duplicated");

    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await settle();

    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 2, "the next tick reads again once idle");
  });

  it("supersedes an in-flight background read on manual refresh", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    const background = h.calls[0]!;

    const manual = h.poller.refresh({ manual: true });
    assert.equal(background.signal.aborted, true);
    assert.equal(h.calls.length, 2);

    h.calls[1]!.resolve({ kind: "ok", orders: [order("a", "confirmed")] });
    await manual;

    background.resolve({ kind: "ok", orders: [order("a", "pending")] });
    await settle();

    assert.equal(h.applied.length, 1, "only the newer response is applied");
    assert.equal(h.applied[0]?.[0]?.status, "confirmed");
  });

  it("keeps background failures silent but reports manual ones", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    h.calls[0]!.resolve({ kind: "error", message: "offline" });
    await settle();

    assert.deepEqual(h.errors, [], "a background failure never surfaces");
    assert.equal(h.applied.length, 0);

    const manual = h.poller.refresh({ manual: true });
    h.calls[1]!.resolve({ kind: "error", message: "offline" });
    await manual;
    assert.deepEqual(h.errors, ["offline"]);
  });

  it("keeps manual refresh working outside the Orders tab", async () => {
    const h = createHarness();
    const manual = h.poller.refresh({ manual: true });
    assert.equal(h.calls.length, 1, "manual refresh does not need the Orders tab");

    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await manual;
    assert.equal(h.applied.length, 1);
    assert.equal(h.poller.isPolling, false, "manual refresh does not start polling");
  });
});

describe("orders polling races with order mutations", () => {
  it("discards a read overtaken by confirm/reject/payment", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    const pending = h.calls[0]!;

    const release = h.poller.beginMutation();
    assert.equal(
      pending.signal.aborted,
      true,
      "the pre-mutation read is cancelled",
    );

    pending.resolve({ kind: "ok", orders: [order("a", "pending")] });
    await settle();
    assert.equal(
      h.applied.length,
      0,
      "pre-mutation state must never overwrite the mutation result",
    );

    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 1, "no background read starts mid-mutation");

    release();
    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 2, "polling resumes once the mutation ends");
  });

  it("stays paused until every nested mutation is released", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await settle();

    const first = h.poller.beginMutation();
    const second = h.poller.beginMutation();

    first();
    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 1, "one open mutation still blocks polling");

    second();
    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 2);
  });

  it("ignores a repeated release of the same mutation", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    h.calls[0]!.resolve({ kind: "ok", orders: [order("a")] });
    await settle();

    const release = h.poller.beginMutation();
    release();
    release();

    assert.equal(h.tick(), true);
    assert.equal(h.calls.length, 2);
  });
});

describe("orders polling lifecycle", () => {
  it("stops polling once the session is reported unauthenticated", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    h.calls[0]!.resolve({ kind: "unauthenticated" });
    await settle();

    assert.equal(h.states.authFailures, 1);
    assert.equal(h.poller.isPolling, false);

    h.poller.setOrdersTabActive(false);
    h.poller.setOrdersTabActive(true);
    assert.equal(h.calls.length, 1, "no polling after the session expired");
    assert.equal(h.poller.isPolling, false);
  });

  it("cancels the in-flight read and stays quiet after unmount", async () => {
    const h = createHarness();
    h.poller.setOrdersTabActive(true);
    const pending = h.calls[0]!;

    h.poller.dispose();
    assert.equal(pending.signal.aborted, true);
    assert.equal(h.poller.isPolling, false);

    pending.resolve({ kind: "ok", orders: [order("late")] });
    await settle();
    assert.equal(h.applied.length, 0, "an unmounted dashboard is never updated");

    assert.equal(await h.poller.refresh({ manual: true }), null);
    assert.equal(h.calls.length, 1);
  });

  it("uses a conservative default interval", () => {
    assert.equal(ORDER_POLL_INTERVAL_MS >= 10_000, true);
    assert.equal(ORDER_POLL_INTERVAL_MS <= 60_000, true);
  });
});
