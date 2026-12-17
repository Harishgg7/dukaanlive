"use client";

import { useEffect, useState } from "react";

import type { SellerIntelligencePayload } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";

export type InsightsPanelProps = {
  intelligence: SellerIntelligencePayload | null;
  loading: boolean;
  error: string | null;
  generatingCoach: boolean;
  savingMargin: boolean;
  onRefreshIntelligence: () => void;
  onGenerateCoach: () => void;
  onUpdateMinMarginBps: (minProfitMarginBps: number) => Promise<void>;
  onApplyDiscountDraft: (itemId: string, newPricePaise: number) => void;
  onNavigateTab: (tab: "menu" | "supply") => void;
};

function statusBadge(
  status: "strong" | "fair" | "needs_attention" | "incomplete_data",
): string {
  switch (status) {
    case "strong":
      return "border-emerald-700/25 bg-emerald-50 text-emerald-900";
    case "fair":
      return "border-[#C58B45]/50 bg-[#C58B45]/15 text-[#30180F]";
    case "needs_attention":
      return "border-[#C47756]/55 bg-[#C47756]/18 text-[#8A2217]";
    case "incomplete_data":
      return "border-[#E8D5B9] bg-[#FFF6E9] text-[#68412D]";
  }
}

export function InsightsPanel({
  intelligence,
  loading,
  error,
  generatingCoach,
  savingMargin,
  onRefreshIntelligence,
  onGenerateCoach,
  onUpdateMinMarginBps,
  onApplyDiscountDraft,
  onNavigateTab,
}: InsightsPanelProps) {
  const savedMarginBps = intelligence?.biSettings.minProfitMarginBps;
  const [marginInput, setMarginInput] = useState<string>(() =>
    savedMarginBps !== undefined ? (savedMarginBps / 100).toFixed(1) : "",
  );
  const [marginError, setMarginError] = useState<string | null>(null);
  const [appliedDiscounts, setAppliedDiscounts] = useState<Record<string, boolean>>({});
  const [showFormula, setShowFormula] = useState(false);

  useEffect(() => {
    if (savedMarginBps !== undefined) {
      setMarginInput((savedMarginBps / 100).toFixed(1));
      setMarginError(null);
    }
  }, [savedMarginBps]);

  if (loading && !intelligence) {
    return (
      <section className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9]" />
        <div className="h-44 animate-pulse rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9]" />
      </section>
    );
  }

  if (error && !intelligence) {
    return (
      <section className="rounded-3xl border border-[#C47756]/55 bg-[#FFFDF9] p-6 text-center">
        <p className="font-serif text-lg font-semibold text-[#30180F]">
          Could not load business insights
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

  const { healthScore, coach, profit, unsoldStock, discounts, festival, biSettings } =
    intelligence;

  const currentMarginPct = (biSettings.minProfitMarginBps / 100).toFixed(1);

  return (
    <section className="space-y-5" aria-label="Business Intelligence Hub">
      {intelligence.isSampleData ? (
        <div className="rounded-2xl border border-[#C58B45]/50 bg-[#C58B45]/12 px-4 py-2.5 text-xs text-[#30180F]">
          <strong className="font-semibold">Sample / Demo data:</strong> Showing
          calculations from local fixture orders. Connect Supabase to track real
          shop performance.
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

      {/* 10. Business Health Score */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Shop Pulse
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Business Health Score
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              Weighted score across sales, profitability, inventory, and retention.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-2xl border border-[#30180F]/15 bg-[#30180F] px-4 py-2.5 text-center text-[#FFF6E9]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8D5B9]">
                {healthScore.grade}
              </p>
              <p className="font-serif text-2xl font-bold tabular-nums">
                {healthScore.overallScore}
                <span className="text-sm font-normal text-[#E8D5B9]">/100</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshIntelligence}
              disabled={loading}
              className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#68412D] hover:bg-[#E8D5B9]/40 disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {healthScore.pillars.map((pillar) => {
            const pct = Math.round((pillar.score / pillar.maxScore) * 100);
            return (
              <div
                key={pillar.id}
                className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#30180F]">
                    {pillar.label}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${statusBadge(
                      pillar.status,
                    )}`}
                  >
                    {pillar.score}/{pillar.maxScore}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8D5B9]">
                  <div
                    className="h-full rounded-full bg-[#30180F] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#68412D]">
                  {pillar.detail}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowFormula((v) => !v)}
            className="text-xs font-semibold text-[#68412D] underline underline-offset-4 hover:text-[#30180F]"
          >
            {showFormula ? "Hide score calculation" : "How is this score calculated?"}
          </button>
        </div>

        {showFormula ? (
          <p className="mt-2 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5 py-2.5 text-xs leading-relaxed text-[#68412D]">
            {healthScore.formulaExplanation}
          </p>
        ) : null}

        {healthScore.actionableSuggestions.length > 0 ? (
          <div className="mt-4 rounded-2xl border border-[#C58B45]/40 bg-[#C58B45]/10 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
              Next actions to lift your score
            </p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#30180F]">
              {healthScore.actionableSuggestions.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </article>

      {/* 1. AI Business Coach */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Daily Guidance
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              AI Business Coach
            </h2>
          </div>

          <button
            type="button"
            disabled={generatingCoach}
            onClick={onGenerateCoach}
            className="min-h-10 rounded-xl bg-[#30180F] px-4 py-2 text-xs font-semibold text-[#FFF6E9] transition hover:bg-[#68412D] disabled:opacity-50"
          >
            {generatingCoach ? "Generating…" : "Generate daily brief"}
          </button>
        </div>

        {!coach ? (
          <div className="mt-4 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-4 text-xs text-[#68412D]">
            No daily coaching brief generated yet. Click{" "}
            <strong className="text-[#30180F]">Generate daily brief</strong> to
            analyze your shop&apos;s real orders, stock, and demand requests.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                  coach.source === "adaption_ai"
                    ? "border-emerald-700/25 bg-emerald-50 text-emerald-900"
                    : "border-[#C58B45]/50 bg-[#C58B45]/15 text-[#30180F]"
                }`}
              >
                {coach.source === "adaption_ai"
                  ? "Adaption AI generated"
                  : "Rule-based summary (AI unavailable)"}
              </span>
              {coach.aiUnavailableReason ? (
                <span className="text-[11px] text-[#68412D]">
                  Reason: {coach.aiUnavailableReason}
                </span>
              ) : null}
            </div>

            <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-4">
              <p className="font-serif text-base font-semibold text-[#30180F]">
                {coach.payload.headline}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#68412D]">
                {coach.payload.dailySummary}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-800">
                  Promote
                </p>
                {coach.payload.itemsToPromote.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[#68412D]">No promotion picks yet.</p>
                ) : (
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#30180F]">
                    {coach.payload.itemsToPromote.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8A2217]">
                  Watch / Improve
                </p>
                {coach.payload.underperformingItems.length === 0 ? (
                  <p className="mt-1.5 text-xs text-[#68412D]">
                    No underperforming items flagged.
                  </p>
                ) : (
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#30180F]">
                    {coach.payload.underperformingItems.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
                  Operational Actions
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#30180F]">
                  {coach.payload.operationalActions.map((item, idx) => (
                    <li key={`${idx}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </article>

      {/* 5. Smart Profit Analyzer */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Margins &amp; Expenses
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Smart Profit Analyzer
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              Calculated strictly from confirmed orders, entered purchase costs, and logged expenses.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("supply")}
            className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/40"
          >
            Log expenses →
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Confirmed Revenue ({profit.confirmedOrderCount})
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {formatPaise(profit.totalRevenuePaise)}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Operating Expenses
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {formatPaise(profit.totalExpensesPaise)}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Gross Profit
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {profit.grossProfitPaise !== null
                ? formatPaise(profit.grossProfitPaise)
                : "Needs cost data"}
            </p>
            {profit.grossMarginPercent !== null ? (
              <p className="text-[11px] text-[#68412D]">
                {profit.grossMarginPercent}% margin
              </p>
            ) : null}
          </div>
          <div className="rounded-2xl border border-[#C58B45]/45 bg-[#C58B45]/12 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
              Net Profit
            </p>
            <p className="mt-1 font-serif text-lg font-semibold tabular-nums text-[#30180F]">
              {profit.netProfitPaise !== null
                ? formatPaise(profit.netProfitPaise)
                : "Needs cost data"}
            </p>
            {profit.netMarginPercent !== null ? (
              <p className="text-[11px] text-[#68412D]">
                {profit.netMarginPercent}% net margin
              </p>
            ) : null}
          </div>
        </div>

        {profit.itemsMissingCost.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C47756]/45 bg-[#C47756]/12 px-3.5 py-2.5 text-xs text-[#30180F]">
            <span>
              <strong>Cost coverage {profit.costCoveragePercent}%:</strong>{" "}
              {profit.itemsMissingCost.length} item(s) lack purchase cost (
              {profit.itemsMissingCost
                .slice(0, 3)
                .map((i) => i.name)
                .join(", ")}
              {profit.itemsMissingCost.length > 3 ? "…" : ""}). Costs are never guessed.
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab("menu")}
              className="rounded-lg bg-[#30180F] px-2.5 py-1 text-[11px] font-semibold text-[#FFF6E9]"
            >
              Add costs in Menu
            </button>
          </div>
        ) : null}

        {profit.productProfitability.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E8D5B9] text-[10px] font-semibold uppercase tracking-wider text-[#68412D]">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Sold</th>
                  <th className="py-2 pr-3">Revenue</th>
                  <th className="py-2 pr-3">Unit Cost</th>
                  <th className="py-2">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8D5B9]/60">
                {profit.productProfitability.map((row) => (
                  <tr key={row.itemId}>
                    <td className="py-2 pr-3 font-medium text-[#30180F]">{row.name}</td>
                    <td className="py-2 pr-3 tabular-nums text-[#68412D]">{row.unitsSold}</td>
                    <td className="py-2 pr-3 tabular-nums text-[#30180F]">
                      {formatPaise(row.revenuePaise)}
                    </td>
                    <td className="py-2 pr-3 tabular-nums text-[#68412D]">
                      {row.costPricePaise !== null
                        ? formatPaise(row.costPricePaise)
                        : "Not set"}
                    </td>
                    <td className="py-2 tabular-nums font-semibold text-[#30180F]">
                      {row.grossProfitPaise !== null
                        ? `${formatPaise(row.grossProfitPaise)} (${row.marginPercent}%)`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#68412D]">
            Confirm orders to view product-wise revenue and profitability.
          </p>
        )}
      </article>

      {/* 3. Unsold Stock Intelligence + 6. AI Discount Optimizer */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Inventory &amp; Margin-Safe Markdowns
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Unsold Stock &amp; Discount Optimizer
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              {unsoldStock.slowMovingCount} slow-moving / excess item(s) ·{" "}
              {unsoldStock.excessStockUnits} units · Margin floor: {currentMarginPct}%
            </p>
          </div>

          <div className="flex flex-col items-end gap-1">
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = marginInput.trim();
                if (trimmed === "") {
                  setMarginError("Enter a minimum margin between 0% and 90%.");
                  return;
                }
                const parsed = Number(trimmed);
                if (!Number.isFinite(parsed) || parsed < 0 || parsed > 90) {
                  setMarginError("Enter a minimum margin between 0% and 90%.");
                  return;
                }
                setMarginError(null);
                void onUpdateMinMarginBps(Math.round(parsed * 100));
              }}
              className="flex items-center gap-2"
            >
              <label className="text-[11px] font-semibold text-[#68412D]">
                Min margin %
                <input
                  type="number"
                  min={0}
                  max={90}
                  step="0.5"
                  value={marginInput}
                  onChange={(e) => {
                    setMarginInput(e.target.value);
                    if (marginError) setMarginError(null);
                  }}
                  className="ml-1.5 w-16 rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] px-2 py-1 text-xs font-semibold text-[#30180F]"
                />
              </label>
              <button
                type="submit"
                disabled={savingMargin}
                className="min-h-8 rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/50 disabled:opacity-50"
              >
                {savingMargin ? "Saving…" : "Save"}
              </button>
            </form>
            {marginError ? (
              <p role="alert" className="text-xs font-medium text-[#8A2217]">
                {marginError}
              </p>
            ) : null}
          </div>
        </div>

        {unsoldStock.items.length === 0 ? (
          <p className="mt-4 text-xs text-[#68412D]">
            No active in-stock items to analyze right now.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {discounts.recommendations.map((rec) => {
              const stockItem = unsoldStock.items.find((u) => u.itemId === rec.itemId);
              const applied = appliedDiscounts[rec.itemId];
              return (
                <div
                  key={rec.itemId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[#30180F]">
                        {rec.name}
                      </span>
                      <span className="rounded-full border border-[#E8D5B9] bg-[#FFFDF9] px-2 py-0.5 text-[10px] font-semibold text-[#68412D]">
                        Stock: {rec.stock} · 30d sold: {rec.unitsSold30d}
                      </span>
                      {stockItem && stockItem.inventoryAgeDays !== null ? (
                        <span className="rounded-full border border-[#E8D5B9] bg-[#FFFDF9] px-2 py-0.5 text-[10px] text-[#68412D]">
                          {stockItem.ageSource === "restocked" ? "Restocked" : "Added"}{" "}
                          {stockItem.inventoryAgeDays}d ago
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-[#68412D]">{rec.reason}</p>
                    {rec.status === "recommended" ? (
                      <p className="mt-1 text-xs font-semibold text-[#30180F]">
                        Suggest {rec.recommendedDiscountPct}% off:{" "}
                        {formatPaise(rec.currentPricePaise)} →{" "}
                        {formatPaise(rec.expectedSellingPricePaise)} (est. profit{" "}
                        {rec.estimatedUnitProfitPaise !== null
                          ? formatPaise(rec.estimatedUnitProfitPaise)
                          : "—"}
                        /unit, {rec.estimatedMarginPercent}% margin)
                      </p>
                    ) : null}
                  </div>

                  {rec.status === "recommended" ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyDiscountDraft(rec.itemId, rec.expectedSellingPricePaise);
                          setAppliedDiscounts((prev) => ({ ...prev, [rec.itemId]: true }));
                        }}
                        className="min-h-9 shrink-0 rounded-xl bg-[#30180F] px-3 py-1.5 text-xs font-semibold text-[#FFF6E9] hover:bg-[#68412D]"
                      >
                        {applied ? "Drafted in Menu ✓" : "Apply as draft"}
                      </button>
                      {applied ? (
                        <button
                          type="button"
                          onClick={() => onNavigateTab("menu")}
                          className="min-h-9 shrink-0 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/40"
                        >
                          Publish in Menu →
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </article>

      {/* 9. Festival Demand Intelligence */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
          Seasonal Readiness
        </p>
        <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
          Festival Demand Intelligence
        </h2>
        <p className="mt-1 text-xs text-[#68412D]">{festival.historyNotice}</p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {festival.upcomingFestivals.map((event) => (
            <div
              key={event.id}
              className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-serif text-base font-semibold text-[#30180F]">
                  {event.name}
                </p>
                <span className="rounded-full bg-[#30180F] px-2.5 py-0.5 text-[10px] font-semibold text-[#FFF6E9]">
                  {event.daysAway === 0 ? "Today" : `In ${event.daysAway}d`}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] font-medium text-[#68412D]">
                {event.date} · Focus: {event.categoryFocus.join(", ")}
              </p>
              <p className="mt-1.5 text-xs text-[#30180F]">{event.prepGuidance}</p>
            </div>
          ))}
        </div>

        {festival.suggestions.length > 0 ? (
          <div className="mt-4 space-y-2">
            {festival.suggestions.slice(0, 6).map((item) => (
              <div
                key={item.itemId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#30180F]">
                    {item.name}{" "}
                    <span className="font-normal text-[#68412D]">
                      (Current stock: {item.currentStock})
                    </span>
                  </p>
                  <p className="mt-0.5 text-[#68412D]">{item.rationale}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    item.predictionStatus === "data_backed"
                      ? "bg-[#30180F] text-[#FFF6E9]"
                      : "border border-[#E8D5B9] bg-[#FFF6E9] text-[#68412D]"
                  }`}
                >
                  {item.recommendedStockQty !== null
                    ? `Target stock: ${item.recommendedStockQty}${
                        item.additionalUnitsNeeded && item.additionalUnitsNeeded > 0
                          ? ` (+${item.additionalUnitsNeeded})`
                          : ""
                      }`
                    : "History needed"}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </article>
    </section>
  );
}
