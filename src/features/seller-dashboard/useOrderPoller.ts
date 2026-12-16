"use client";

import { useCallback, useEffect, useRef } from "react";

import type { SellerOrder } from "@/lib/contracts";

import { fetchSellerOrders } from "./api";
import {
  createOrderPoller,
  type OrderPoller,
  type OrderRefreshOutcome,
} from "./orderPolling";

export type UseOrderPollerOptions = {
  /**
   * True only while Orders is the active dashboard section on a live (non
   * fixture) dashboard.
   */
  ordersTabActive: boolean;
  onOrders: (orders: SellerOrder[]) => void;
  onUnauthenticated: () => void;
  onManualError: (message: string) => void;
};

/**
 * React binding for {@link createOrderPoller}.
 *
 * Owns the browser `visibilitychange` subscription and disposes the poller on
 * unmount, which aborts any in-flight request so a late response can never
 * update an unmounted dashboard.
 */
export function useSellerOrderPoller({
  ordersTabActive,
  onOrders,
  onUnauthenticated,
  onManualError,
}: UseOrderPollerOptions): {
  refreshOrders: (options?: {
    manual?: boolean;
  }) => Promise<OrderRefreshOutcome | null>;
  beginOrderMutation: () => () => void;
} {
  const callbacksRef = useRef({ onOrders, onUnauthenticated, onManualError });
  const pollerRef = useRef<OrderPoller | null>(null);

  useEffect(() => {
    callbacksRef.current = { onOrders, onUnauthenticated, onManualError };
  }, [onOrders, onUnauthenticated, onManualError]);

  useEffect(() => {
    const poller = createOrderPoller({
      loadOrders: (signal) => fetchSellerOrders(signal),
      onOrders: (orders) => callbacksRef.current.onOrders(orders),
      onUnauthenticated: () => callbacksRef.current.onUnauthenticated(),
      onError: (message) => callbacksRef.current.onManualError(message),
    });
    pollerRef.current = poller;

    const isDocumentVisible = () =>
      typeof document === "undefined" || document.visibilityState !== "hidden";

    const handleVisibilityChange = () => {
      poller.setDocumentVisible(isDocumentVisible());
    };

    poller.setDocumentVisible(isDocumentVisible());

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      poller.dispose();
      pollerRef.current = null;
    };
  }, []);

  useEffect(() => {
    pollerRef.current?.setOrdersTabActive(ordersTabActive);
  }, [ordersTabActive]);

  const refreshOrders = useCallback(
    (options?: { manual?: boolean }): Promise<OrderRefreshOutcome | null> =>
      pollerRef.current?.refresh(options) ?? Promise.resolve(null),
    [],
  );

  const beginOrderMutation = useCallback(
    (): (() => void) => pollerRef.current?.beginMutation() ?? (() => {}),
    [],
  );

  return { refreshOrders, beginOrderMutation };
}
