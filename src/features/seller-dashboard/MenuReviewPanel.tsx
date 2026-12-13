"use client";

import { useId } from "react";

import { MenuInput } from "@/features/menu-input/MenuInput";
import type { MenuProposal, ShopItem, ShopMenu } from "@/lib/contracts";
import { getFixtureProposal } from "@/lib/fixtures";
import { formatPaise } from "@/lib/money";
import { MAX_PROPOSAL_CHANGES, MAX_STOCK } from "@/lib/validation";

import { AddProductPanel } from "./AddProductPanel";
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
  onProductAdded: (menu: ShopMenu) => void;
};

function DishMonogram({ name, soldOut }: { name: string; soldOut: boolean }) {
  const initial = name.trim().charAt(0).toUpperCase() || "D";
  return (
    <div
      aria-hidden="true"
      className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border transition-colors ${
        soldOut
          ? "border-[#C47756]/40 bg-[#C47756]/12 text-[#68412D]"
          : "border-[#E8D5B9] bg-gradient-to-br from-[#FFF6E9] to-[#E8D5B9]/70 text-[#30180F]"
      }`}
    >
      <span className="font-serif text-lg font-semibold">{initial}</span>
      <span
        className={`absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-[#FFFDF9] ${
          soldOut ? "bg-[#C47756]" : "bg-[#C58B45]"
        }`}
      />
    </div>
  );
}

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
      className={`rounded-3xl border bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)] transition-all ${
        hasChanges
          ? "border-[#C58B45] ring-2 ring-[#C58B45]/20"
          : "border-[#E8D5B9]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <DishMonogram name={item.name} soldOut={item.soldOut} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-semibold tracking-tight text-[#30180F]">
                {item.name}
              </h3>
              {hasChanges ? (
                <span className="rounded-full bg-[#C58B45]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#30180F]">
                  Draft edit
                </span>
              ) : null}
            </div>
            {item.description ? (
              <p className="mt-1 text-sm leading-relaxed text-[#68412D]">
                {item.description}
              </p>
            ) : null}
          </div>
        </div>

        <span
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
            item.soldOut
              ? "border-[#C47756]/40 bg-[#C47756]/15 text-[#30180F]"
              : "border-[#C58B45]/45 bg-[#C58B45]/18 text-[#30180F]"
          }`}
        >
          {item.soldOut ? "Sold out" : "Published"}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9]/80 bg-[#FFF6E9] px-3.5 py-2.5 text-xs text-[#68412D]">
        <span>
          Live price{" "}
          <strong className="ml-1 font-semibold tabular-nums text-[#30180F]">
            {formatPaise(item.pricePaise)}
          </strong>
        </span>
        <span className="h-3 w-px bg-[#E8D5B9]" aria-hidden="true" />
        <span>
          Live stock{" "}
          <strong className="ml-1 font-semibold tabular-nums text-[#30180F]">
            {item.stock}
          </strong>
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={priceId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Price (₹)
            </label>
            {priceChanged ? (
              <span className="text-[11px] font-semibold text-[#C58B45]">
                {draft.hasProposalPrice ? "From draft" : "Edited"}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] transition-colors focus-within:border-[#C58B45] focus-within:ring-2 focus-within:ring-[#C58B45]/25">
            <span
              className="pl-3.5 text-sm font-semibold text-[#68412D]"
              aria-hidden="true"
            >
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
              className="min-h-12 w-full bg-transparent px-2 py-2 text-sm font-semibold tabular-nums text-[#30180F] focus:outline-none disabled:opacity-60"
            />
            {parsedPrice !== null ? (
              <span className="pr-3.5 text-xs font-medium tabular-nums text-[#68412D]">
                {formatPaise(parsedPrice)}
              </span>
            ) : null}
          </div>
          {priceError ? (
            <p className="mt-1.5 text-xs font-medium text-[#C47756]">
              {priceError}
            </p>
          ) : null}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={stockId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Stock available
            </label>
            {stockChanged ? (
              <span className="text-[11px] font-semibold text-[#C58B45]">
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
              className="flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] text-lg font-semibold text-[#30180F] transition-all hover:bg-[#E8D5B9]/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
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
              className="min-h-12 w-full rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 py-2 text-center text-sm font-semibold tabular-nums text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25 disabled:opacity-60"
            />
            <button
              type="button"
              disabled={disabled || (parsedStock ?? item.stock) >= MAX_STOCK}
              onClick={() => stepStock(1)}
              aria-label={`Increase ${item.name} stock`}
              className="flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] text-lg font-semibold text-[#30180F] transition-all hover:bg-[#E8D5B9]/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              +
            </button>
          </div>
          {stockError ? (
            <p className="mt-1.5 text-xs font-medium text-[#C47756]">
              {stockError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8D5B9]/70 pt-3.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
            Availability
          </span>
          {soldOutChanged ? (
            <span className="text-[11px] font-semibold text-[#C58B45]">
              {draft.hasProposalSoldOut ? "From draft" : "Edited"}
            </span>
          ) : null}
        </div>

        <div
          className="inline-flex rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-1"
          role="group"
          aria-label={`${item.name} availability`}
        >
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!draft.soldOut}
            onClick={() =>
              onUpdate({ soldOut: false, hasProposalSoldOut: false })
            }
            className={`min-h-10 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
              !draft.soldOut
                ? "bg-[#30180F] text-[#FFF6E9] shadow-xs"
                : "text-[#68412D] hover:text-[#30180F]"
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
            className={`min-h-10 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
              draft.soldOut
                ? "bg-[#C47756] text-[#FFF6E9] shadow-xs"
                : "text-[#68412D] hover:text-[#30180F]"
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
            className="text-xs font-semibold text-[#68412D] underline decoration-[#C58B45]/60 underline-offset-4 hover:text-[#30180F] disabled:opacity-50"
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
  onProductAdded,
}: MenuReviewPanelProps) {
  const headingId = useId();
  const hasDraftChanges = evaluation.changedItems.length > 0;
  const canPublish = Boolean(evaluation.proposal) && !publishing && !refreshing;
  const addProductBlockedReason = isFixtureMode
    ? "Adding products needs the live backend. This preview cannot save."
    : publishing
      ? "Publishing your changes. Add a product once that finishes."
      : hasDraftChanges
        ? "You have unpublished menu changes. Publish or discard them first, so adding a product cannot make your draft stale."
        : null;

  function loadFixtureDraft() {
    const sample = getFixtureProposal();
    onProposal({ ...sample, revision: menu.revision });
  }

  return (
    <div className="space-y-5">
      {conflict ? (
        <div
          role="alert"
          className="rounded-3xl border border-[#C47756] bg-[#C47756]/12 p-5 shadow-xs"
        >
          <p className="font-serif text-base font-semibold text-[#30180F]">
            {conflict.title}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[#68412D]">
            {conflict.message}
          </p>
          <div className="mt-3.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-11 rounded-2xl bg-[#30180F] px-4 py-2 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D] disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh menu"}
            </button>
          </div>
        </div>
      ) : null}

      {publishSuccess ? (
        <p
          aria-live="polite"
          className="rounded-2xl border border-[#C58B45]/60 bg-[#C58B45]/18 px-4 py-3 text-sm font-medium text-[#30180F]"
        >
          {publishSuccess}
        </p>
      ) : null}

      {proposalNotice ? (
        <p
          aria-live="polite"
          className="rounded-2xl border border-[#E8D5B9] bg-[#E8D5B9]/55 px-4 py-3 text-sm font-medium text-[#30180F]"
        >
          {proposalNotice}
        </p>
      ) : null}

      {publishError ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#C47756]/60 bg-[#C47756]/14 px-4 py-3 text-sm text-[#30180F]"
        >
          <p className="font-medium">{publishError}</p>
        </div>
      ) : null}

      <AddProductPanel
        shopSlug={menu.slug}
        disabledReason={addProductBlockedReason}
        onAdded={onProductAdded}
      />

      <div className="rounded-3xl border border-[#E8D5B9] bg-[#E8D5B9]/30 p-1.5">
        <MenuInput shopSlug={menu.slug} onProposal={onProposal} />
      </div>

      {isFixtureMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] px-4 py-3 text-xs text-[#68412D]">
          <span>Preview an AI draft without Adaption credentials</span>
          <button
            type="button"
            onClick={loadFixtureDraft}
            className="font-semibold text-[#30180F] underline decoration-[#C58B45] decoration-2 underline-offset-4 hover:text-[#68412D]"
          >
            Load sample draft
          </button>
        </div>
      ) : null}

      <section aria-labelledby={headingId} className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Your catalog
            </p>
            <h2
              id={headingId}
              className="mt-0.5 font-serif text-xl font-semibold tracking-tight text-[#30180F]"
            >
              Published menu
            </h2>
            <p className="text-xs text-[#68412D]">
              {menu.items.length} {menu.items.length === 1 ? "item" : "items"} ·
              Revision {menu.revision}
            </p>
          </div>

          {hasDraftChanges ? (
            <button
              type="button"
              onClick={onDiscardAllDrafts}
              disabled={publishing}
              className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 py-1.5 text-xs font-semibold text-[#68412D] transition-colors hover:bg-[#E8D5B9]/40 hover:text-[#30180F] disabled:opacity-50"
            >
              Discard draft
            </button>
          ) : null}
        </div>

        {hasDraftChanges ? (
          <div className="rounded-3xl border border-[#C58B45] bg-gradient-to-br from-[#FFFDF9] via-[#FFF6E9] to-[#E8D5B9]/65 p-5 shadow-[0_14px_34px_-18px_rgba(48,24,15,0.28)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full bg-[#C58B45]"
                  aria-hidden="true"
                />
                <h3 className="font-serif text-base font-semibold text-[#30180F]">
                  Ready to publish ({evaluation.changedItems.length}{" "}
                  {evaluation.changedItems.length === 1 ? "item" : "items"})
                </h3>
              </div>
              <span className="rounded-full border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#68412D]">
                Targets rev {menu.revision}
              </span>
            </div>

            <ul className="mt-3 space-y-2 text-sm">
              {evaluation.changedItems.map((entry) => (
                <li
                  key={entry.itemId}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-2xl border border-[#E8D5B9]/80 bg-[#FFFDF9]/90 px-3.5 py-2.5"
                >
                  <span className="font-serif font-semibold text-[#30180F]">
                    {entry.itemName}
                  </span>
                  <span className="text-xs font-medium tabular-nums text-[#68412D]">
                    {entry.details.join(" · ")}
                  </span>
                </li>
              ))}
            </ul>

            {evaluation.tooManyChanges ? (
              <p
                role="alert"
                className="mt-3 text-xs font-semibold text-[#C47756]"
              >
                You can publish at most {MAX_PROPOSAL_CHANGES} item changes at
                once.
              </p>
            ) : null}

            <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={onDiscardAllDrafts}
                disabled={publishing}
                className="min-h-12 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] px-4 py-2.5 text-sm font-semibold text-[#68412D] transition-colors hover:bg-[#E8D5B9]/40 hover:text-[#30180F] disabled:opacity-50"
              >
                Cancel edits
              </button>
              <button
                type="button"
                onClick={onPublish}
                disabled={!canPublish}
                className="min-h-12 rounded-2xl bg-[#30180F] px-6 py-2.5 text-sm font-semibold text-[#FFF6E9] shadow-sm transition-all hover:bg-[#68412D] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {publishing
                  ? "Publishing…"
                  : `Publish ${evaluation.changedItems.length} ${
                      evaluation.changedItems.length === 1
                        ? "change"
                        : "changes"
                    }`}
              </button>
            </div>
          </div>
        ) : null}

        {menu.items.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#C58B45]/50 bg-[#FFFDF9] p-7 text-center">
            <p className="font-serif text-lg font-semibold text-[#30180F]">
              Your shop is live but empty
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[#68412D]">
              Add your first product above. Buyers see it on{" "}
              <span className="font-mono text-xs">/s/{menu.slug}</span> as soon as
              it is saved.
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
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
