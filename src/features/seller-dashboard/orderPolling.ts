import type { SellerOrder } from "@/lib/contracts";

/**
 * Seller Orders tab refresh policy.
 *
 * The Orders tab must show what the shop's buyers just did, without ever
 * disturbing anything the seller is in the middle of:
 *
 *   * refresh immediately on entering Orders, and again when the browser tab
 *     becomes visible after being hidden;
 *   * poll on an interval only while Orders is the active section AND the
 *     browser tab is visible;
 *   * never overlap two background requests;
 *   * discard any response overtaken by a newer request, by a
 *     confirm/reject/payment mutation, or by unmount;
 *   * stay silent on background failures — no spinner, no error banner;
 *   * stop for good once the session is reported unauthenticated.
 *
 * This module is a framework-free state machine so the timing and race rules
 * can be tested directly. `useOrderPoller` wires it to React.
 */

/** How often the Orders tab re-reads orders while it is visible and active. */
export const ORDER_POLL_INTERVAL_MS = 20_000;

export type OrderRefreshOutcome =
  | { kind: "ok"; orders: SellerOrder[] }
  | { kind: "unauthenticated" }
  | { kind: "no_shop" }
  | { kind: "aborted" }
  | { kind: "error"; message: string };

export type OrderPollerTimers = {
  setInterval: (handler: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
};

export type OrderPollerOptions = {
  /** Performs one orders read. Must honour the abort signal. */
  loadOrders: (signal: AbortSignal) => Promise<OrderRefreshOutcome>;
  onOrders: (orders: SellerOrder[]) => void;
  onUnauthenticated: () => void;
  /** Only a manual refresh reports failures; background polls stay silent. */
  onError?: (message: string) => void;
  intervalMs?: number;
  timers?: OrderPollerTimers;
  createAbortController?: () => AbortController;
};

export type OrderPoller = {
  /** Called when the Orders tab becomes (or stops being) the active section. */
  setOrdersTabActive: (active: boolean) => void;
  /** Called on document `visibilitychange`. */
  setDocumentVisible: (visible: boolean) => void;
  /**
   * `manual: true` runs even when the tab is hidden or Orders is not active,
   * and reports failures through `onError`. Background refreshes are silent and
   * only run while the poll conditions hold.
   */
  refresh: (options?: { manual?: boolean }) => Promise<OrderRefreshOutcome | null>;
  /**
   * Marks an order mutation (confirm / reject / payment) as in flight. Returns
   * an idempotent release function. While any mutation is open, background
   * polling is paused and in-flight responses are discarded.
   */
  beginMutation: () => () => void;
  dispose: () => void;
  readonly isPolling: boolean;
  readonly isInFlight: boolean;
};

const DEFAULT_TIMERS: OrderPollerTimers = {
  setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
  clearInterval: (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>),
};

export function createOrderPoller(options: OrderPollerOptions): OrderPoller {
  const intervalMs = options.intervalMs ?? ORDER_POLL_INTERVAL_MS;
  const timers = options.timers ?? DEFAULT_TIMERS;
  const createAbortController =
    options.createAbortController ?? (() => new AbortController());

  let ordersTabActive = false;
  let documentVisible = true;
  let disposed = false;
  let stoppedByAuth = false;

  let timer: unknown = null;
  let inFlight: AbortController | null = null;
  let requestSeq = 0;
  let openMutations = 0;
  /** Bumped whenever a mutation starts or ends. */
  let mutationEpoch = 0;

  function shouldPoll(): boolean {
    return !disposed && !stoppedByAuth && ordersTabActive && documentVisible;
  }

  function startTimer() {
    if (timer !== null) return;
    timer = timers.setInterval(() => {
      void refresh();
    }, intervalMs);
  }

  function stopTimer() {
    if (timer === null) return;
    timers.clearInterval(timer);
    timer = null;
  }

  function cancelInFlight() {
    if (!inFlight) return;
    const controller = inFlight;
    inFlight = null;
    controller.abort();
  }

  function syncTimer() {
    if (shouldPoll()) {
      startTimer();
    } else {
      stopTimer();
    }
  }

  async function refresh(
    refreshOptions: { manual?: boolean } = {},
  ): Promise<OrderRefreshOutcome | null> {
    const manual = refreshOptions.manual === true;

    if (disposed || stoppedByAuth) return null;
    if (!manual && !shouldPoll()) return null;
    // A background read that lands while the seller is confirming an order
    // would carry pre-mutation state, so it is never even started.
    if (!manual && openMutations > 0) return null;

    if (manual) {
      // A manual refresh supersedes a background read instead of overlapping it.
      cancelInFlight();
    } else if (inFlight) {
      // One background request at a time.
      return null;
    }

    requestSeq += 1;
    const requestId = requestSeq;
    const epoch = mutationEpoch;
    const controller = createAbortController();
    inFlight = controller;

    let outcome: OrderRefreshOutcome;
    try {
      outcome = await options.loadOrders(controller.signal);
    } catch {
      outcome = { kind: "error", message: "Could not refresh orders." };
    } finally {
      if (inFlight === controller) inFlight = null;
    }

    // Unmounted, superseded by a newer request, or aborted (tab hidden, left
    // Orders, mutation started, unmount): drop the response entirely.
    if (
      disposed ||
      requestId !== requestSeq ||
      controller.signal.aborted ||
      outcome.kind === "aborted"
    ) {
      return null;
    }

    // A mutation started while this read was in flight: its snapshot may
    // predate the confirm/reject/payment that just landed.
    if (openMutations > 0 || epoch !== mutationEpoch) return null;

    if (outcome.kind === "ok") {
      options.onOrders(outcome.orders);
    } else if (outcome.kind === "unauthenticated") {
      stoppedByAuth = true;
      stopTimer();
      options.onUnauthenticated();
    } else if (manual) {
      options.onError?.(
        outcome.kind === "no_shop"
          ? "This account has no shop yet. Finish shop setup first."
          : outcome.message,
      );
    }

    return outcome;
  }

  function setOrdersTabActive(active: boolean) {
    if (disposed || stoppedByAuth) return;
    if (ordersTabActive === active) return;

    ordersTabActive = active;

    if (active && documentVisible) {
      syncTimer();
      void refresh();
      return;
    }

    // Leaving Orders stops the interval and drops any in-flight read.
    stopTimer();
    cancelInFlight();
  }

  function setDocumentVisible(visible: boolean) {
    if (disposed || stoppedByAuth) return;
    if (documentVisible === visible) return;

    documentVisible = visible;

    if (!visible) {
      // Hidden browser tab: no polling, and the in-flight read is stale.
      stopTimer();
      cancelInFlight();
      return;
    }

    if (ordersTabActive) {
      syncTimer();
      void refresh();
    }
  }

  function beginMutation(): () => void {
    openMutations += 1;
    mutationEpoch += 1;
    // Anything already in flight was read before the mutation.
    cancelInFlight();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      openMutations = Math.max(0, openMutations - 1);
      mutationEpoch += 1;
    };
  }

  function dispose() {
    disposed = true;
    stopTimer();
    cancelInFlight();
  }

  return {
    setOrdersTabActive,
    setDocumentVisible,
    refresh,
    beginMutation,
    dispose,
    get isPolling() {
      return timer !== null;
    },
    get isInFlight() {
      return inFlight !== null;
    },
  };
}
