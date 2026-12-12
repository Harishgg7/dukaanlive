"use client";

import { useId } from "react";

import { MenuInput } from "@/features/menu-input/MenuInput";
import type { MenuProposal, ShopItem, ShopMenu } from "@/lib/contracts";
import { getFixtureProposal } from "@/lib/fixtures";
import { formatPaise } from "@/lib/money";
import { MAX_PROPOSAL_CHANGES, MAX_STOCK } from "@/lib/validation";

import { parseRupeesToPaise, parseStockInput } from "./menuDraft";
import type {
  ConflictAlert,
  DraftEvaluation,
  MenuDraftMap,
  MenuItemDraft,
} from "./types";

export type MenuReviewPanelProps = {
  menu: ShopMenu;
  drafts: MenuDraftMap;
  evaluation: DraftEvaluation;
  isFixtureMode: boolean;
  publishing: boolean;
  refreshing: boolean;
  proposalNotice: string | null;
  publishSuccess: string | null;
  publishError: string | null;
  conflict: ConflictAlert | null;
  onProposal: (proposal: MenuProposal) => void;
  onUpdateItemDraft: (itemId: string, patch: Partial<MenuItemDraft>) => void;
  onResetItemDraft: (itemId: string) => void;
  onDiscardAllDrafts: () => void;
  onPublish: () => void;
  onRefresh: () => void;
};

function MenuItemEditorCard({
  item,
  draft,
  priceError,
  stockError,
  disabled,
  onUpdate,
  onReset,
}: {
  item: ShopItem;
  draft: MenuItemDraft;
  priceError?: string;
  stockError?: string;
  disabled: boolean;
  onUpdate: (patch: Partial<MenuItemDraft>) => void;
  onReset: () => void;
}) {
  const priceId = useId();
  const stockId = useId();

  const parsedPrice = parseRupeesToPaise(draft.priceInput);
  const parsedStock = parseStockInput(draft.stockInput);
  const priceChanged = parsedPrice !== null && parsedPrice !== item.pricePaise;
  const stockChanged = parsedStock !== null && parsedStock !== item.stock;
  const soldOutChanged = draft.soldOut !== item.soldOut;
  const hasChanges = priceChanged || stockChanged || soldOutChanged;

  function stepStock(delta: number) {
    const base = parsedStock ?? item.stock;
    const next = Math.min(MAX_STOCK, Math.max(0, base + delta));
    onUpdate({
      stockInput: String(next),
      hasProposalStock: false,
    });
  }

  return (
    <li
      className={`surface p-4 transition-colors ${
        hasChanges ? "border-brand/60 ring-1 ring-brand/20" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink">{item.name}</h3>
            {hasChanges ? (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-strong">
                Draft edit
              </span>
            ) : null}
          </div>
          {item.description ? (
            <p className="mt-1 text-sm text-ink-muted">{item.description}</p>
          ) : null}
        </div>

        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
            item.soldOut
              ? "bg-danger-soft text-danger"
              : "bg-success-soft text-success"
          }`}
        >
          {item.soldOut ? "Sold out" : "Published"}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-control bg-cream px-3 py-2 text-xs text-ink-muted">
        <span>
          Current price:{" "}
          <strong className="font-semibold text-ink">
            {formatPaise(item.pricePaise)}
          </strong>
        </span>
        <span>
          Current stock:{" "}
          <strong className="font-semibold text-ink">{item.stock}</strong>
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={priceId} className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Price (₹)
            </label>
            {priceChanged ? (
              <span className="text-xs font-semibold text-brand-strong">
                {draft.hasProposalPrice ? "From draft" : "Edited"}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center rounded-control border border-line bg-cream focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
            <span className="pl-3 text-sm font-semibold text-ink-muted" aria-hidden="true">
              ₹
            </span>
            <input
              id={priceId}
              type="text"
              inputMode="decimal"
              value={draft.priceInput}
              disabled={disabled}
              onChange={(event) =>
                onUpdate({
                  priceInput: event.target.value,
                  hasProposalPrice: false,
                })
              }
              aria-invalid={Boolean(priceError)}
              className="min-h-11 w-full bg-transparent px-2 py-2 text-sm font-semibold text-ink focus:outline-none disabled:opacity-60"
            />
            {parsedPrice !== null ? (
              <span className="pr-3 text-xs text-ink-muted">
                {formatPaise(parsedPrice)}
              </span>
            ) : null}
          </div>
          {priceError ? (
            <p className="mt-1 text-xs font-medium text-danger">{priceError}</p>
          ) : null}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={stockId} className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Stock
            </label>
            {stockChanged ? (
              <span className="text-xs font-semibold text-brand-strong">
                {draft.hasProposalStock ? "From draft" : "Edited"}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled || (parsedStock ?? item.stock) <= 0}
              onClick={() => stepStock(-1)}
              aria-label={`Decrease ${item.name} stock`}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-control border border-line bg-cream text-lg font-semibold text-ink hover:bg-brand-soft/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              −
            </button>
            <input
              id={stockId}
              type="text"
              inputMode="numeric"
              value={draft.stockInput}
              disabled={disabled}
              onChange={(event) =>
                onUpdate({
                  stockInput: event.target.value,
                  hasProposalStock: false,
                })
              }
              aria-invalid={Boolean(stockError)}
              className="min-h-11 w-full rounded-control border border-line bg-cream px-3 py-2 text-center text-sm font-semibold text-ink disabled:opacity-60"
            />
            <button
              type="button"
              disabled={disabled || (parsedStock ?? item.stock) >= MAX_STOCK}
              onClick={() => stepStock(1)}
              aria-label={`Increase ${item.name} stock`}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-control border border-line bg-cream text-lg font-semibold text-ink hover:bg-brand-soft/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              +
            </button>
          </div>
          {stockError ? (
            <p className="mt-1 text-xs font-medium text-danger">{stockError}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Availability
          </span>
          {soldOutChanged ? (
            <span className="text-xs font-semibold text-brand-strong">
              {draft.hasProposalSoldOut ? "From draft" : "Edited"}
            </span>
          ) : null}
        </div>

        <div className="inline-flex rounded-control border border-line bg-cream p-0.5" role="group" aria-label={`${item.name} availability`}>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!draft.soldOut}
            onClick={() =>
              onUpdate({ soldOut: false, hasProposalSoldOut: false })
            }
            className={`min-h-10 rounded-[0.45rem] px-3 py-1.5 text-xs font-semibold transition-colors ${
              !draft.soldOut
                ? "bg-success text-white shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Available
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={draft.soldOut}
            onClick={() =>
              onUpdate({ soldOut: true, hasProposalSoldOut: false })
            }
            className={`min-h-10 rounded-[0.45rem] px-3 py-1.5 text-xs font-semibold transition-colors ${
              draft.soldOut
                ? "bg-danger text-white shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Sold out
          </button>
        </div>
      </div>

      {hasChanges ? (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            disabled={disabled}
            onClick={onReset}
            className="text-xs font-semibold text-ink-muted underline hover:text-ink disabled:opacity-50"
          >
            Reset {item.name}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function MenuReviewPanel({
  menu,
  drafts,
  evaluation,
  isFixtureMode,
  publishing,
  refreshing,
  proposalNotice,
  publishSuccess,
  publishError,
  conflict,
  onProposal,
  onUpdateItemDraft,
  onResetItemDraft,
  onDiscardAllDrafts,
  onPublish,
  onRefresh,
}: MenuReviewPanelProps) {
  const headingId = useId();
  const hasDraftChanges = evaluation.changedItems.length > 0;
  const canPublish = Boolean(evaluation.proposal) && !publishing && !refreshing;

  function loadFixtureDraft() {
    const sample = getFixtureProposal();
    onProposal({ ...sample, revision: menu.revision });
  }

  return (
    <div className="space-y-4">
      {conflict ? (
        <div
          role="alert"
          className="surface border-warning/50 bg-warning-soft p-4"
        >
          <p className="text-sm font-semibold text-ink">{conflict.title}</p>
          <p className="mt-1 text-sm text-ink-muted">{conflict.message}</p>
          <div className="mt-3">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-10 rounded-control bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh menu"}
            </button>
          </div>
        </div>
      ) : null}

      {publishSuccess ? (
        <p
          aria-live="polite"
          className="rounded-control border border-success/30 bg-success-soft px-4 py-3 text-sm font-medium text-success"
        >
          {publishSuccess}
        </p>
      ) : null}

      {proposalNotice ? (
        <p
          aria-live="polite"
          className="rounded-control border border-brand/30 bg-brand-soft/60 px-4 py-3 text-sm font-medium text-brand-strong"
        >
          {proposalNotice}
        </p>
      ) : null}

      {publishError ? (
        <div
          role="alert"
          className="rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          <p className="font-medium">{publishError}</p>
        </div>
      ) : null}

      <MenuInput shopSlug={menu.slug} onProposal={onProposal} />

      {isFixtureMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-card px-4 py-2.5 text-xs text-ink-muted">
          <span>Want to preview an AI draft without Adaption credentials?</span>
          <button
            type="button"
            onClick={loadFixtureDraft}
            className="font-semibold text-brand-strong underline"
          >
            Load sample draft
          </button>
        </div>
      ) : null}

      <section aria-labelledby={headingId} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id={headingId} className="text-lg font-semibold text-ink">
              Published menu
            </h2>
            <p className="text-xs text-ink-muted">
              {menu.items.length} {menu.items.length === 1 ? "item" : "items"} · Revision{" "}
              {menu.revision}
            </p>
          </div>

          {hasDraftChanges ? (
            <button
              type="button"
              onClick={onDiscardAllDrafts}
              disabled={publishing}
              className="min-h-10 rounded-control border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink hover:bg-cream disabled:opacity-50"
            >
              Discard draft
            </button>
          ) : null}
        </div>

        {hasDraftChanges ? (
          <div className="surface border-brand/40 bg-brand-soft/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">
                Ready to publish ({evaluation.changedItems.length}{" "}
                {evaluation.changedItems.length === 1 ? "item" : "items"})
              </h3>
              <span className="text-xs font-medium text-ink-muted">
                Targets rev {menu.revision}
              </span>
            </div>

            <ul className="mt-2.5 space-y-1.5 text-sm">
              {evaluation.changedItems.map((entry) => (
                <li
                  key={entry.itemId}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-control bg-card/80 px-3 py-2"
                >
                  <span className="font-semibold text-ink">{entry.itemName}</span>
                  <span className="text-xs text-ink-muted">
                    {entry.details.join(" · ")}
                  </span>
                </li>
              ))}
            </ul>

            {evaluation.tooManyChanges ? (
              <p role="alert" className="mt-3 text-xs font-medium text-danger">
                You can publish at most {MAX_PROPOSAL_CHANGES} item changes at once.
              </p>
            ) : null}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={onDiscardAllDrafts}
                disabled={publishing}
                className="min-h-11 rounded-control border border-line bg-card px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
              >
                Cancel edits
              </button>
              <button
                type="button"
                onClick={onPublish}
                disabled={!canPublish}
                className="min-h-11 rounded-control bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishing
                  ? "Publishing…"
                  : `Publish ${evaluation.changedItems.length} ${
                      evaluation.changedItems.length === 1 ? "change" : "changes"
                    }`}
              </button>
            </div>
          </div>
        ) : null}

        {menu.items.length === 0 ? (
          <div className="surface p-6 text-center text-sm text-ink-muted">
            No menu items are published for this shop yet.
          </div>
        ) : (
          <ul className="space-y-3">
            {menu.items.map((item) => {
              const draft = drafts[item.id] ?? {
                priceInput: String(item.pricePaise / 100),
                stockInput: String(item.stock),
                soldOut: item.soldOut,
                hasProposalPrice: false,
                hasProposalStock: false,
                hasProposalSoldOut: false,
              };
              const errors = evaluation.fieldErrors[item.id];
              return (
                <MenuItemEditorCard
                  key={item.id}
                  item={item}
                  draft={draft}
                  priceError={errors?.price}
                  stockError={errors?.stock}
                  disabled={publishing}
                  onUpdate={(patch) => onUpdateItemDraft(item.id, patch)}
                  onReset={() => onResetItemDraft(item.id)}
                />
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
