"use client";

import { useEffect, useState, type FormEvent } from "react";

import type {
  BiSettingsUpdate,
  DemandRequestStatus,
  SellerIntelligencePayload,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import type { LoyaltyRewardInput } from "@/lib/validation";

export type CustomersGrowthPanelProps = {
  intelligence: SellerIntelligencePayload | null;
  loading: boolean;
  error: string | null;
  busyAction: boolean;
  onUpdateBiSettings: (patch: BiSettingsUpdate) => Promise<void>;
  onCreateLoyaltyReward: (input: LoyaltyRewardInput) => Promise<boolean>;
  onToggleLoyaltyReward: (rewardId: string, active: boolean) => Promise<void>;
  onUpdateDemandStatus: (
    normalizedName: string,
    status: DemandRequestStatus,
  ) => Promise<void>;
  onAddMissingItemShortcut: () => void;
  onRefreshIntelligence: () => void;
};

function retentionPillStyle(
  status: "active" | "declining" | "inactive" | "new",
): string {
  switch (status) {
    case "active":
      return "border-emerald-700/25 bg-emerald-50 text-emerald-900";
    case "new":
      return "border-[#C58B45]/50 bg-[#C58B45]/15 text-[#30180F]";
    case "declining":
      return "border-amber-700/35 bg-amber-50 text-amber-900";
    case "inactive":
      return "border-[#C47756]/55 bg-[#C47756]/18 text-[#8A2217]";
  }
}

export function CustomersGrowthPanel({
  intelligence,
  loading,
  error,
  busyAction,
  onUpdateBiSettings,
  onCreateLoyaltyReward,
  onToggleLoyaltyReward,
  onUpdateDemandStatus,
  onAddMissingItemShortcut,
  onRefreshIntelligence,
}: CustomersGrowthPanelProps) {
  const savedInactiveDays = intelligence?.biSettings.retentionInactiveDays;
  const savedPointsRate = intelligence?.biSettings.loyaltyPointsPer100Inr;

  const [inactiveDaysInput, setInactiveDaysInput] = useState(() =>
    savedInactiveDays !== undefined ? String(savedInactiveDays) : "",
  );
  const [inactiveDaysError, setInactiveDaysError] = useState<string | null>(null);
  const [pointsRateInput, setPointsRateInput] = useState(() =>
    savedPointsRate !== undefined ? String(savedPointsRate) : "",
  );
  const [pointsRateError, setPointsRateError] = useState<string | null>(null);
  const [rewardTitle, setRewardTitle] = useState("");
  const [rewardPoints, setRewardPoints] = useState("");
  const [rewardDiscountRupees, setRewardDiscountRupees] = useState("");
  const [rewardMinRupees, setRewardMinRupees] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (savedInactiveDays !== undefined) {
      setInactiveDaysInput(String(savedInactiveDays));
      setInactiveDaysError(null);
    }
  }, [savedInactiveDays]);

  useEffect(() => {
    if (savedPointsRate !== undefined) {
      setPointsRateInput(String(savedPointsRate));
      setPointsRateError(null);
    }
  }, [savedPointsRate]);

  if (loading && !intelligence) {
    return (
      <section className="space-y-4">
        <div className="h-40 animate-pulse rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9]" />
        <div className="h-40 animate-pulse rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9]" />
      </section>
    );
  }

  if (error && !intelligence) {
    return (
      <section className="rounded-3xl border border-[#C47756]/55 bg-[#FFFDF9] p-6 text-center">
        <p className="font-serif text-lg font-semibold text-[#30180F]">
          Could not load customer insights
        </p>
        <p className="mt-1 text-sm text-[#68412D]">{error}</p>
        <button
          type="button"
          onClick={onRefreshIntelligence}
          className="mt-4 min-h-10 rounded-xl bg-[#30180F] px-4 py-2 text-xs font-semibold text-[#FFF6E9]"
        >
          Retry
        </button>
      </section>
    );
  }

  if (!intelligence) return null;

  const { loyalty, retention, demand, biSettings } = intelligence;

  async function handleRewardSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const title = rewardTitle.trim();
    const rawPts = rewardPoints.trim();
    const pts = /^\d+$/.test(rawPts) ? Number(rawPts) : Number.NaN;
    const discRupees = Number.parseFloat(rewardDiscountRupees.trim());
    const minRupees = Number.parseFloat(rewardMinRupees.trim() || "0");

    if (!title || title.length > 80) {
      setFormError("Enter a reward title (1–80 characters).");
      return;
    }
    if (!Number.isInteger(pts) || pts < 1 || pts > 100_000) {
      setFormError("Points required must be a whole number (1–100,000).");
      return;
    }
    if (!Number.isFinite(discRupees) || discRupees < 1 || discRupees > 1000) {
      setFormError("Reward discount must be ₹1–₹1,000.");
      return;
    }
    if (!Number.isFinite(minRupees) || minRupees < 0 || minRupees > 10_000) {
      setFormError("Minimum order must be ₹0–₹10,000.");
      return;
    }

    const ok = await onCreateLoyaltyReward({
      title,
      description: "",
      pointsCost: pts,
      discountPaise: Math.round(discRupees * 100),
      minOrderPaise: Math.round(minRupees * 100),
    });
    if (ok) {
      setRewardTitle("");
      setRewardPoints("");
      setRewardDiscountRupees("");
      setRewardMinRupees("0");
    }
  }

  return (
    <section className="space-y-5" aria-label="Customers, Loyalty and Demand">
      {intelligence.isSampleData ? (
        <div className="rounded-2xl border border-[#C58B45]/50 bg-[#C58B45]/12 px-4 py-2.5 text-xs text-[#30180F]">
          <strong className="font-semibold">Sample / Demo data:</strong> Connect
          Supabase to persist real customer loyalty accounts and demand logs.
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-2xl border border-[#C47756]/50 bg-[#C47756]/15 px-4 py-2.5 text-xs font-medium text-[#30180F]"
        >
          {error}
        </p>
      ) : null}

      {/* 2. Customer Loyalty System */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Repeat Rewards
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Customer Loyalty System
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              Buyers earn points automatically when confirmed orders with phone numbers are marked paid, and redeem rewards at checkout.
            </p>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() =>
              void onUpdateBiSettings({
                loyaltyEnabled: !biSettings.loyaltyEnabled,
              })
            }
            className={`min-h-10 rounded-xl px-3.5 text-xs font-semibold transition ${
              biSettings.loyaltyEnabled
                ? "bg-[#30180F] text-[#FFF6E9]"
                : "border border-[#E8D5B9] bg-[#FFF6E9] text-[#68412D]"
            }`}
          >
            {biSettings.loyaltyEnabled ? "Loyalty Active ✓" : "Loyalty Paused"}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Outstanding Points
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {loyalty.totalPointsOutstanding}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Enrolled Buyers
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {loyalty.accounts.length}
            </p>
          </div>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = pointsRateInput.trim();
              if (!/^\d+$/.test(trimmed)) {
                setPointsRateError("Enter a whole number between 0 and 100.");
                return;
              }
              const rate = Number(trimmed);
              if (!Number.isInteger(rate) || rate < 0 || rate > 100) {
                setPointsRateError("Enter a whole number between 0 and 100.");
                return;
              }
              setPointsRateError(null);
              void onUpdateBiSettings({ loyaltyPointsPer100Inr: rate });
            }}
            className="col-span-2 flex flex-col gap-1.5 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3 sm:col-span-1"
          >
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                Pts / ₹100
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={pointsRateInput}
                  onChange={(e) => {
                    setPointsRateInput(e.target.value);
                    if (pointsRateError) setPointsRateError(null);
                  }}
                  className="mt-1 block w-16 rounded-lg border border-[#E8D5B9] bg-[#FFFDF9] px-2 py-1 text-xs font-semibold text-[#30180F]"
                />
              </label>
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-8 rounded-lg bg-[#30180F] px-2.5 text-[11px] font-semibold text-[#FFF6E9]"
              >
                Update
              </button>
            </div>
            {pointsRateError ? (
              <p role="alert" className="text-[11px] font-medium text-[#8A2217]">
                {pointsRateError}
              </p>
            ) : null}
          </form>
        </div>

        <form
          onSubmit={(e) => void handleRewardSubmit(e)}
          className="mt-4 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-4"
        >
          <p className="text-xs font-semibold text-[#30180F]">
            Create a redeemable reward offer
          </p>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Title (e.g. ₹20 Off)"
              value={rewardTitle}
              onChange={(e) => setRewardTitle(e.target.value)}
              className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
            />
            <input
              type="number"
              min={1}
              placeholder="Points cost (e.g. 20)"
              value={rewardPoints}
              onChange={(e) => setRewardPoints(e.target.value)}
              className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
            />
            <input
              type="number"
              min={1}
              step="1"
              placeholder="Discount ₹ (e.g. 20)"
              value={rewardDiscountRupees}
              onChange={(e) => setRewardDiscountRupees(e.target.value)}
              className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                step="1"
                placeholder="Min order ₹"
                value={rewardMinRupees}
                onChange={(e) => setRewardMinRupees(e.target.value)}
                className="min-h-10 w-24 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-10 flex-1 rounded-xl bg-[#30180F] px-3 text-xs font-semibold text-[#FFF6E9] disabled:opacity-50"
              >
                Add reward
              </button>
            </div>
          </div>
          {formError ? (
            <p className="mt-2 text-xs font-medium text-[#8A2217]">{formError}</p>
          ) : null}
        </form>

        {loyalty.rewards.length > 0 ? (
          <div className="mt-3 space-y-2">
            {loyalty.rewards.map((reward) => (
              <div
                key={reward.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#30180F]">{reward.title}</span>{" "}
                  <span className="text-[#68412D]">
                    · {reward.pointsCost} pts → {formatPaise(reward.discountPaise)} off
                    {reward.minOrderPaise > 0
                      ? ` (min order ${formatPaise(reward.minOrderPaise)})`
                      : ""}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    void onToggleLoyaltyReward(reward.id, !reward.active)
                  }
                  className={`min-h-8 rounded-lg px-2.5 text-[11px] font-semibold ${
                    reward.active
                      ? "bg-[#30180F] text-[#FFF6E9]"
                      : "border border-[#E8D5B9] bg-[#FFF6E9] text-[#68412D]"
                  }`}
                >
                  {reward.active ? "Active" : "Paused"}
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {loyalty.accounts.length > 0 ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/60 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#68412D]">
                Customer Balances
              </p>
              <ul className="mt-2 space-y-1.5 text-xs">
                {loyalty.accounts.slice(0, 6).map((acct) => (
                  <li key={acct.id} className="flex items-center justify-between">
                    <span className="text-[#30180F]">
                      {acct.buyerName || acct.customerPhone}{" "}
                      <span className="font-mono text-[10px] text-[#68412D]">
                        {acct.customerPhone}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums text-[#30180F]">
                      {acct.pointsBalance} pts
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/60 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#68412D]">
                Recent Loyalty History
              </p>
              {loyalty.transactions.length === 0 ? (
                <p className="mt-2 text-xs text-[#68412D]">No transactions yet.</p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {loyalty.transactions.slice(0, 6).map((tx) => (
                    <li key={tx.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#68412D]">
                        <strong className="text-[#30180F]">{tx.buyerName}:</strong>{" "}
                        {tx.reason}
                      </span>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          tx.deltaPoints > 0 ? "text-emerald-800" : "text-[#8A2217]"
                        }`}
                      >
                        {tx.deltaPoints > 0 ? `+${tx.deltaPoints}` : tx.deltaPoints}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#68412D]">
            Customer points accounts appear automatically when buyers place orders with a phone number and orders are marked paid.
          </p>
        )}
      </article>

      {/* 8. Customer Retention Predictor */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Repeat Purchase Cadence
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Customer Retention Predictor
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">{retention.dataNote}</p>
          </div>

          <div className="flex flex-col items-end gap-1">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = inactiveDaysInput.trim();
                if (!/^\d+$/.test(trimmed)) {
                  setInactiveDaysError("Enter a whole number between 1 and 365 days.");
                  return;
                }
                const days = Number(trimmed);
                if (!Number.isInteger(days) || days < 1 || days > 365) {
                  setInactiveDaysError("Enter a whole number between 1 and 365 days.");
                  return;
                }
                setInactiveDaysError(null);
                void onUpdateBiSettings({ retentionInactiveDays: days });
              }}
              className="flex items-center gap-2"
            >
              <label className="text-[11px] font-semibold text-[#68412D]">
                Inactive (days)
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={inactiveDaysInput}
                  onChange={(e) => {
                    setInactiveDaysInput(e.target.value);
                    if (inactiveDaysError) setInactiveDaysError(null);
                  }}
                  className="ml-1.5 w-16 rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] px-2 py-1 text-xs font-semibold text-[#30180F]"
                />
              </label>
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-8 rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 text-[11px] font-semibold text-[#30180F]"
              >
                Apply
              </button>
            </form>
            {inactiveDaysError ? (
              <p role="alert" className="text-xs font-medium text-[#8A2217]">
                {inactiveDaysError}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Total Buyers
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {retention.totalCustomers}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Repeat Buyers
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {retention.repeatCustomers}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Declining Pace
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-amber-900">
              {retention.decliningCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#C47756]/45 bg-[#C47756]/12 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Inactive (&ge;{retention.inactiveThresholdDays}d)
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#8A2217]">
              {retention.inactiveCount}
            </p>
          </div>
        </div>

        {retention.customers.length === 0 ? (
          <p className="mt-3 text-xs text-[#68412D]">
            No customer order history available yet.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {retention.customers.slice(0, 12).map((cust) => (
              <div
                key={cust.customerKey}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-3.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[#30180F]">
                      {cust.buyerName}
                    </span>
                    <span className="text-[#68412D]">· {cust.flatNumber}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${retentionPillStyle(
                        cust.status,
                      )}`}
                    >
                      {cust.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[#68412D]">
                    {cust.orderCount} order(s) · {formatPaise(cust.totalSpentPaise)} · Last order{" "}
                    {cust.daysSinceLastOrder}d ago
                    {cust.averageGapDays !== null
                      ? ` · Avg cadence: every ${cust.averageGapDays}d`
                      : ""}
                  </p>
                  <p className="mt-1 font-medium text-[#30180F]">
                    Offer: {cust.recommendedOffer}
                  </p>
                </div>

                {cust.buyerPhone ? (
                  <a
                    href={`https://wa.me/${cust.buyerPhone.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
                      `Hi ${cust.buyerName}, we miss having you! ${cust.recommendedOffer}`,
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 shrink-0 items-center rounded-xl border border-[#C58B45]/50 bg-[#FFFDF9] px-3 text-xs font-semibold text-[#30180F] no-underline hover:bg-[#E8D5B9]/40"
                  >
                    WhatsApp offer
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </article>

      {/* 4. Customer Demand Analysis */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Missing Item Signals
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Customer Demand Analysis
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              Items buyers asked for on your storefront that aren&apos;t on your menu yet ({demand.openRequests} open of {demand.totalRequests} total requests).
            </p>
          </div>
          <button
            type="button"
            onClick={onAddMissingItemShortcut}
            className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/40"
          >
            Add product in Menu →
          </button>
        </div>

        {demand.insights.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-4 text-xs text-[#68412D]">
            No unavailable product requests submitted yet. Buyers can request missing items directly from your public storefront.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {demand.insights.map((entry) => (
              <div
                key={entry.normalizedName}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-3.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[#30180F]">
                      {entry.displayName}
                    </span>
                    <span className="rounded-full bg-[#30180F] px-2.5 py-0.5 text-[10px] font-semibold text-[#FFF6E9]">
                      {entry.totalRequests} request{entry.totalRequests === 1 ? "" : "s"} ({entry.openRequests} open)
                    </span>
                    {entry.matchingCatalogItemId ? (
                      <span className="rounded-full border border-emerald-700/25 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                        In catalog
                      </span>
                    ) : null}
                  </div>
                  {entry.sampleNotes.length > 0 ? (
                    <p className="mt-1 text-[#68412D]">
                      Notes: &ldquo;{entry.sampleNotes.join(" · ")}&rdquo;
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {entry.openRequests > 0 ? (
                    <>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void onUpdateDemandStatus(entry.normalizedName, "stocked")
                        }
                        className="min-h-8 rounded-lg bg-[#30180F] px-2.5 text-[11px] font-semibold text-[#FFF6E9] disabled:opacity-50"
                      >
                        Mark stocked
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void onUpdateDemandStatus(entry.normalizedName, "dismissed")
                        }
                        className="min-h-8 rounded-lg border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-[11px] font-semibold text-[#68412D] disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        void onUpdateDemandStatus(entry.normalizedName, "open")
                      }
                      className="min-h-8 rounded-lg border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-[11px] font-semibold text-[#68412D]"
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
