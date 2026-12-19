import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createLoadGate,
  intelligenceTriggerKey,
  shouldLoadIntelligence,
} from "@/features/seller-dashboard/dashboardLoad";

/**
 * Regression tests for the seller dashboard feedback loop.
 *
 * The bug: `loadShop` depended on `loadIntelligence`, which depended on the
 * shop object, the mode and the fixture BI state. Every successful load called
 * `setShop`, which re-created both callbacks, which re-ran the mount effect and
 * fetched the shop again — forever.
 *
 * The fix makes the loaders identity-stable and keys the intelligence effect on
 * primitives. These tests pin the two properties that break the loop: an
 * unchanged shop/mode/tab must always produce the same trigger key, and a stale
 * response must never be applied.
 */
describe("seller dashboard load loop", () => {
  it("produces the same trigger key for a re-rendered shop object", () => {
    const first = intelligenceTriggerKey({
      shopSlug: "meenas-tiffin",
      mode: "live",
      activeTab: "insights",
    });
    const afterPolledOrders = intelligenceTriggerKey({
      shopSlug: "meenas-tiffin",
      mode: "live",
      activeTab: "insights",
    });

    assert.equal(first, afterPolledOrders);
  });

  it("changes the trigger key only when slug, mode or tab changes", () => {
    const base = {
      shopSlug: "meenas-tiffin",
      mode: "live" as const,
      activeTab: "insights" as const,
    };

    assert.notEqual(
      intelligenceTriggerKey(base),
      intelligenceTriggerKey({ ...base, activeTab: "orders" }),
    );
    assert.notEqual(
      intelligenceTriggerKey(base),
      intelligenceTriggerKey({ ...base, mode: "fixture" }),
    );
    assert.notEqual(
      intelligenceTriggerKey(base),
      intelligenceTriggerKey({ ...base, shopSlug: "other-shop" }),
    );
  });

  it("loads intelligence in fixture mode and on the live tabs that show it", () => {
    assert.equal(
      shouldLoadIntelligence({
        shopSlug: "meenas-tiffin",
        mode: "fixture",
        activeTab: "menu",
      }),
      true,
    );
    assert.equal(
      shouldLoadIntelligence({
        shopSlug: "meenas-tiffin",
        mode: "live",
        activeTab: "insights",
      }),
      true,
    );
    assert.equal(
      shouldLoadIntelligence({
        shopSlug: "meenas-tiffin",
        mode: "live",
        activeTab: "orders",
      }),
      false,
    );
    assert.equal(
      shouldLoadIntelligence({
        shopSlug: null,
        mode: "live",
        activeTab: "insights",
      }),
      false,
    );
  });

  it("discards a shop response overtaken by a newer load", async () => {
    const gate = createLoadGate();
    const first = gate.begin();
    const second = gate.begin();

    assert.equal(gate.isCurrent(first), false);
    assert.equal(gate.isCurrent(second), true);

    // Simulate the first request resolving after the second started.
    assert.equal(gate.isCurrent(first), false);
  });

  it("discards every in-flight response after unmount", () => {
    const gate = createLoadGate();
    const token = gate.begin();
    assert.equal(gate.isCurrent(token), true);

    gate.invalidate();
    assert.equal(gate.isCurrent(token), false);
  });
});
