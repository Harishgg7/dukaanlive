import type { DashboardMode, DashboardTab } from "./types";

/**
 * Framework-free rules for the seller dashboard's two loaders.
 *
 * The dashboard used to rebuild `loadShop` whenever `loadIntelligence` changed,
 * and `loadIntelligence` changed whenever the shop, the mode or any fixture BI
 * state changed. A successful load therefore re-created `loadShop`, re-ran its
 * mount effect and fetched the shop again, forever. These helpers make the
 * trigger a primitive key and the race handling explicit, so the same rules can
 * be tested without a browser.
 */

export type IntelligenceTriggerInput = {
  shopSlug: string | null;
  mode: DashboardMode;
  activeTab: DashboardTab;
};

/**
 * A stable key for "should intelligence be recomputed?".
 *
 * It is deliberately built from primitives: two renders that differ only by
 * object identity (a polled orders array, a re-created callback) produce the
 * same key and must not trigger another load.
 */
export function intelligenceTriggerKey({
  shopSlug,
  mode,
  activeTab,
}: IntelligenceTriggerInput): string {
  return `${shopSlug ?? ""}|${mode}|${activeTab}`;
}

/**
 * Fixture mode recomputes locally on every relevant change; live mode only
 * loads intelligence for the tabs that show it.
 */
export function shouldLoadIntelligence({
  shopSlug,
  mode,
  activeTab,
}: IntelligenceTriggerInput): boolean {
  if (!shopSlug) return false;
  if (mode === "fixture") return true;
  if (mode !== "live") return false;
  return activeTab === "insights" || activeTab === "customers" || activeTab === "supply";
}

export type LoadGate = {
  /** Starts a load and returns its token. */
  begin: () => number;
  /** True only while `token` is still the newest started load. */
  isCurrent: (token: number) => boolean;
  /** Makes every in-flight token stale (used on unmount). */
  invalidate: () => void;
  readonly current: number;
};

/**
 * Monotonic token source. An older response can never overwrite a newer one,
 * and an unmounted dashboard drops everything that was still in flight.
 */
export function createLoadGate(): LoadGate {
  let seq = 0;
  return {
    begin() {
      seq += 1;
      return seq;
    },
    isCurrent(token) {
      return token === seq;
    },
    invalidate() {
      seq += 1;
    },
    get current() {
      return seq;
    },
  };
}
