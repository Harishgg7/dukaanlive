"use client";

import { useEffect, useState, type ReactElement } from "react";

import { parseOrderRequest } from "@/lib/validation";

import { Checkout } from "./Checkout";
import {
  buildFixtureOrderReceipt,
  CHECKOUT_FIXTURE_CART,
  CHECKOUT_FIXTURE_ITEMS,
  CHECKOUT_FIXTURE_SHOP_SLUG,
} from "./checkoutFixtures";

type SandboxMode = "live" | "fixture-success" | "fixture-503" | "fixture-409-stock";

/**
 * Isolated preview harness for `Checkout`.
 *
 * Clearly separates fictional fixture responses from production `Checkout`
 * behavior. Used only in local previews and UI verification when the backend
 * endpoint is unavailable.
 */
export function CheckoutPreview(): ReactElement {
  const [mode, setMode] = useState<SandboxMode>("live");
  const [emptyCart, setEmptyCart] = useState(false);
  const [statusLog, setStatusLog] = useState<string[]>([]);
  const [checkoutKey, setCheckoutKey] = useState(0);

  useEffect(() => {
    if (mode === "live") return;

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (!url.includes("/api/shops/") || !url.endsWith("/orders")) {
        return originalFetch(input, init);
      }

      await new Promise((resolve) => window.setTimeout(resolve, 450));

      const rawBody = typeof init?.body === "string" ? init.body : "{}";
      const parsedBody: unknown = JSON.parse(rawBody);
      const parsedOrder = parseOrderRequest(parsedBody);
      const idempotencyKey = parsedOrder.ok
        ? parsedOrder.value.idempotencyKey
        : "invalid";

      setStatusLog((prev) => [
        `POST ${url} (${mode}) · key=${idempotencyKey.slice(0, 8)}…`,
        ...prev.slice(0, 4),
      ]);

      if (mode === "fixture-503") {
        return new Response(JSON.stringify({ error: "supabase_unconfigured" }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }

      if (mode === "fixture-409-stock") {
        return new Response(JSON.stringify({ error: "insufficient_stock" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        });
      }

      if (!parsedOrder.ok) {
        return new Response(JSON.stringify({ error: parsedOrder.error }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }

      const receipt = buildFixtureOrderReceipt(parsedOrder.value);
      return new Response(JSON.stringify(receipt), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [mode]);

  return (
    <div>
      <div className="border-b border-line bg-[#f4ecde] px-4 py-2.5 text-xs text-ink">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-[#12402b] px-2 py-0.5 font-semibold text-white">
              Checkout Sandbox
            </span>
            <label className="flex items-center gap-1.5 font-medium">
              <span>Endpoint mode:</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as SandboxMode)}
                className="rounded-lg border border-line bg-white px-2 py-1 text-xs"
              >
                <option value="live">Live API (real network)</option>
                <option value="fixture-success">Fixture Receipt (offline demo)</option>
                <option value="fixture-503">Fixture 503 (service unavailable)</option>
                <option value="fixture-409-stock">Fixture 409 (insufficient stock)</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 font-medium">
              <input
                type="checkbox"
                checked={emptyCart}
                onChange={(e) => setEmptyCart(e.target.checked)}
              />
              Empty cart
            </label>
            <button
              type="button"
              onClick={() => {
                setCheckoutKey((k) => k + 1);
                setStatusLog([]);
              }}
              className="rounded-lg border border-line bg-white px-2.5 py-1 font-semibold hover:bg-cream"
            >
              Reset state
            </button>
          </div>
          {statusLog[0] ? (
            <span className="font-mono text-[11px] text-ink-muted">
              {statusLog[0]}
            </span>
          ) : null}
        </div>
      </div>

      <Checkout
        key={checkoutKey}
        shopSlug={CHECKOUT_FIXTURE_SHOP_SLUG}
        items={CHECKOUT_FIXTURE_ITEMS}
        cart={emptyCart ? [] : CHECKOUT_FIXTURE_CART}
        onBack={() =>
          setStatusLog((prev) => ["onBack() called", ...prev.slice(0, 4)])
        }
        onComplete={() =>
          setStatusLog((prev) => [
            "onComplete() called after buyer acknowledgement",
            ...prev.slice(0, 4),
          ])
        }
      />
    </div>
  );
}
