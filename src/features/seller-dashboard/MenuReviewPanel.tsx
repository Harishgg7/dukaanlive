"use client";

import { useId, useState } from "react";

import { MenuInput } from "@/features/menu-input/MenuInput";
import type {
  DietaryTag,
  MenuProposal,
  MenuTemplate,
  ShopItem,
  ShopMenu,
} from "@/lib/contracts";
import { getFixtureProposal } from "@/lib/fixtures";
import { formatPaise } from "@/lib/money";
import {
  DIETARY_TAGS,
  MAX_CATALOG_CHANGES,
  MAX_CATEGORY,
  MAX_IMAGE_URL,
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_NAME,
  MAX_PROPOSAL_CHANGES,
  MAX_STOCK,
  isSafeImageUrl,
} from "@/lib/validation";

import { AddProductPanel } from "./AddProductPanel";
import { BatchCatalogPanel } from "./BatchCatalogPanel";
import { TemplatesPanel } from "./TemplatesPanel";
import { compressImageFileToDataUri } from "./imageUpload";
import {
  createItemDraft,
  dietaryLabel,
  formatRupeesInput,
  parseRupeesToPaise,
  parseStockInput,
} from "./menuDraft";
import type {
  ConflictAlert,
  DraftEvaluation,
  ItemFieldErrors,
  MenuDraftMap,
  MenuItemDraft,
} from "./types";

export type MenuReviewPanelProps = {
  menu: ShopMenu;
  templates: MenuTemplate[];
  drafts: MenuDraftMap;
  orderIds: string[];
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
  onReorderItems: (nextOrderIds: string[]) => void;
  onResetItemDraft: (itemId: string) => void;
  onDiscardAllDrafts: () => void;
  onPublish: () => void;
  onRefresh: () => void;
  onProductAdded: (menu: ShopMenu) => void;
  onTemplatesChange: (templates: MenuTemplate[]) => void;
};

function DietaryBadge({ dietary }: { dietary: DietaryTag }) {
  const dotClass =
    dietary === "veg"
      ? "bg-emerald-600 border-emerald-700"
      : dietary === "egg"
        ? "bg-amber-500 border-amber-700"
        : "bg-[#B93829] border-[#8A2217]";
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#E8D5B9] bg-[#FFF6E9] px-2 py-0.5 text-[10px] font-semibold text-[#30180F]">
      <span
        aria-hidden="true"
        className={`inline-block h-2 w-2 rounded-full border ${dotClass}`}
      />
      {dietaryLabel(dietary)}
    </span>
  );
}

function DishAvatar({
  name,
  imageUrl,
  soldOut,
}: {
  name: string;
  imageUrl?: string;
  soldOut: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const validSrc = imageUrl && isSafeImageUrl(imageUrl) && !imgFailed ? imageUrl : "";

  if (validSrc) {
    return (
      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]">
        <img
          src={validSrc}
          alt={name}
          onError={() => setImgFailed(true)}
          className={`h-full w-full object-cover ${soldOut ? "opacity-60 grayscale" : ""}`}
        />
      </div>
    );
  }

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
  errors,
  canMoveUp,
  canMoveDown,
  disabled,
  onUpdate,
  onMove,
  onReset,
}: {
  item: ShopItem;
  draft: MenuItemDraft;
  errors?: ItemFieldErrors;
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled: boolean;
  onUpdate: (patch: Partial<MenuItemDraft>) => void;
  onMove: (direction: "up" | "down") => void;
  onReset: () => void;
}) {
  const priceId = useId();
  const costPriceId = useId();
  const stockId = useId();
  const nameId = useId();
  const descId = useId();
  const catId = useId();
  const imgUrlId = useId();
  const imgFileId = useId();

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const parsedPrice = parseRupeesToPaise(draft.priceInput);
  const parsedStock = parseStockInput(draft.stockInput);
  const priceChanged = parsedPrice !== null && parsedPrice !== item.pricePaise;
  const stockChanged = parsedStock !== null && parsedStock !== item.stock;
  const soldOutChanged = draft.soldOut !== item.soldOut;
  const baseCostStr =
    typeof item.costPricePaise === "number"
      ? formatRupeesInput(item.costPricePaise)
      : "";
  const metadataChanged =
    draft.nameInput.trim() !== item.name ||
    draft.descriptionInput.trim() !== item.description ||
    draft.categoryInput.trim() !== (item.category ?? "") ||
    draft.dietary !== (item.dietary ?? "veg") ||
    draft.imageUrlInput.trim() !== (item.imageUrl ?? "") ||
    draft.archived !== (item.archived ?? false) ||
    draft.costPriceInput.trim() !== baseCostStr;

  const hasChanges = priceChanged || stockChanged || soldOutChanged || metadataChanged;

  function stepStock(delta: number) {
    const base = parsedStock ?? item.stock;
    const next = Math.min(MAX_STOCK, Math.max(0, base + delta));
    onUpdate({
      stockInput: String(next),
      hasProposalStock: false,
    });
  }

  async function handlePhotoUpload(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    const result = await compressImageFileToDataUri(file, { maxDimension: 520 });
    if (!result.ok) {
      setUploadError(result.error);
      return;
    }
    onUpdate({ imageUrlInput: result.dataUrl });
  }

  return (
    <li
      className={`rounded-3xl border bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)] transition-all ${
        draft.archived
          ? "border-[#E8D5B9] bg-[#FFF6E9]/70 opacity-85"
          : hasChanges
            ? "border-[#C58B45] ring-2 ring-[#C58B45]/20"
            : "border-[#E8D5B9]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <DishAvatar
            name={draft.nameInput || item.name}
            imageUrl={draft.imageUrlInput}
            soldOut={draft.soldOut}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="font-serif text-lg font-semibold tracking-tight text-[#30180F]">
                {draft.nameInput.trim() || item.name}
              </h3>
              <DietaryBadge dietary={draft.dietary} />
              {draft.categoryInput.trim() ? (
                <span className="rounded-full border border-[#E8D5B9] bg-[#FFFDF9] px-2 py-0.5 text-[10px] font-semibold text-[#68412D]">
                  {draft.categoryInput.trim()}
                </span>
              ) : null}
              {hasChanges ? (
                <span className="rounded-full bg-[#C58B45]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#30180F]">
                  Draft edit
                </span>
              ) : null}
              {draft.archived ? (
                <span className="rounded-full bg-[#C47756]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#30180F]">
                  Archived
                </span>
              ) : null}
            </div>
            {draft.descriptionInput.trim() ? (
              <p className="mt-1 text-sm leading-relaxed text-[#68412D]">
                {draft.descriptionInput.trim()}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              item.soldOut
                ? "border-[#C47756]/40 bg-[#C47756]/15 text-[#30180F]"
                : "border-[#C58B45]/45 bg-[#C58B45]/18 text-[#30180F]"
            }`}
          >
            {item.soldOut ? "Sold out" : "Published"}
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={disabled || !canMoveUp}
              onClick={() => onMove("up")}
              aria-label={`Move ${item.name} up`}
              title="Move up"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/60 disabled:cursor-not-allowed disabled:opacity-35"
            >
              ↑
            </button>
            <button
              type="button"
              disabled={disabled || !canMoveDown}
              onClick={() => onMove("down")}
              aria-label={`Move ${item.name} down`}
              title="Move down"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8D5B9] bg-[#FFF6E9] text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/60 disabled:cursor-not-allowed disabled:opacity-35"
            >
              ↓
            </button>
          </div>
        </div>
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
              aria-invalid={Boolean(errors?.price)}
              className="min-h-12 w-full bg-transparent px-2 py-2 text-sm font-semibold tabular-nums text-[#30180F] focus:outline-none disabled:opacity-60"
            />
            {parsedPrice !== null ? (
              <span className="pr-3.5 text-xs font-medium tabular-nums text-[#68412D]">
                {formatPaise(parsedPrice)}
              </span>
            ) : null}
          </div>
          {errors?.price ? (
            <p className="mt-1.5 text-xs font-medium text-[#C47756]">
              {errors.price}
            </p>
          ) : null}

          <div className="mt-2.5">
            <label
              htmlFor={costPriceId}
              className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Purchase cost (₹) · seller-only
            </label>
            <div className="mt-1 flex items-center rounded-xl border border-[#E8D5B9] bg-[#FFF6E9]/80 focus-within:border-[#C58B45]">
              <span className="pl-3 text-xs font-semibold text-[#68412D]" aria-hidden="true">
                ₹
              </span>
              <input
                id={costPriceId}
                type="text"
                inputMode="decimal"
                placeholder="Not set"
                value={draft.costPriceInput}
                disabled={disabled}
                onChange={(event) =>
                  onUpdate({ costPriceInput: event.target.value })
                }
                aria-invalid={Boolean(errors?.costPrice)}
                className="min-h-9 w-full bg-transparent px-2 py-1 text-xs font-semibold tabular-nums text-[#30180F] focus:outline-none disabled:opacity-60"
              />
            </div>
            {errors?.costPrice ? (
              <p className="mt-1 text-xs font-medium text-[#C47756]">
                {errors.costPrice}
              </p>
            ) : null}
          </div>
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
              aria-invalid={Boolean(errors?.stock)}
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
          {errors?.stock ? (
            <p className="mt-1.5 text-xs font-medium text-[#C47756]">
              {errors.stock}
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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8D5B9]/60 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/50 disabled:opacity-50"
          >
            {detailsOpen ? "Hide dish details" : "Edit details & photo"}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onUpdate({ archived: !draft.archived })}
            className={`min-h-9 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
              draft.archived
                ? "border-[#C58B45] bg-[#C58B45]/20 text-[#30180F]"
                : "border-[#E8D5B9] bg-[#FFFDF9] text-[#68412D] hover:border-[#C47756] hover:text-[#30180F]"
            }`}
          >
            {draft.archived ? "Restore item" : "Archive"}
          </button>
        </div>

        {hasChanges ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onReset}
            className="text-xs font-semibold text-[#68412D] underline decoration-[#C58B45]/60 underline-offset-4 hover:text-[#30180F] disabled:opacity-50"
          >
            Reset {item.name}
          </button>
        ) : null}
      </div>

      {detailsOpen ? (
        <div className="mt-3 space-y-3 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5 text-xs">
          <div>
            <label
              htmlFor={nameId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Dish name
            </label>
            <input
              id={nameId}
              type="text"
              maxLength={MAX_ITEM_NAME}
              value={draft.nameInput}
              disabled={disabled}
              onChange={(event) => onUpdate({ nameInput: event.target.value })}
              className="mt-1 min-h-10 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 font-medium text-[#30180F]"
            />
            {errors?.name ? (
              <p className="mt-1 text-xs text-[#C47756]">{errors.name}</p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={descId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Description
            </label>
            <textarea
              id={descId}
              rows={2}
              maxLength={MAX_ITEM_DESCRIPTION}
              value={draft.descriptionInput}
              disabled={disabled}
              onChange={(event) =>
                onUpdate({ descriptionInput: event.target.value })
              }
              className="mt-1 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 py-2 text-[#30180F]"
            />
            {errors?.description ? (
              <p className="mt-1 text-xs text-[#C47756]">{errors.description}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={catId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Category
              </label>
              <input
                id={catId}
                type="text"
                maxLength={MAX_CATEGORY}
                value={draft.categoryInput}
                disabled={disabled}
                onChange={(event) =>
                  onUpdate({ categoryInput: event.target.value })
                }
                placeholder="Tiffin"
                className="mt-1 min-h-10 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-[#30180F]"
              />
              {errors?.category ? (
                <p className="mt-1 text-xs text-[#C47756]">{errors.category}</p>
              ) : null}
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
                Dietary tag
              </span>
              <div
                className="mt-1 grid grid-cols-3 gap-1 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] p-1"
                role="group"
                aria-label={`Dietary tag for ${item.name}`}
              >
                {DIETARY_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    disabled={disabled}
                    aria-pressed={draft.dietary === tag}
                    onClick={() => onUpdate({ dietary: tag })}
                    className={`min-h-8 rounded-lg px-2 text-[11px] font-semibold ${
                      draft.dietary === tag
                        ? "bg-[#30180F] text-[#FFF6E9]"
                        : "text-[#68412D]"
                    }`}
                  >
                    {dietaryLabel(tag)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={imgFileId} className="block font-medium text-[#68412D]">
                Upload photo
              </label>
              <input
                id={imgFileId}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={disabled}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  void handlePhotoUpload(file);
                  event.target.value = "";
                }}
                className="mt-1 block w-full text-xs text-[#68412D] file:mr-2 file:rounded-lg file:border file:border-[#E8D5B9] file:bg-[#FFFDF9] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#30180F]"
              />
            </div>

            <div>
              <label htmlFor={imgUrlId} className="block font-medium text-[#68412D]">
                Or https:// image URL
              </label>
              <input
                id={imgUrlId}
                type="url"
                maxLength={MAX_IMAGE_URL}
                disabled={disabled}
                value={
                  draft.imageUrlInput.startsWith("data:") ? "" : draft.imageUrlInput
                }
                onChange={(event) => {
                  setUploadError(null);
                  onUpdate({ imageUrlInput: event.target.value });
                }}
                placeholder="https://..."
                className="mt-1 min-h-9 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-[#30180F]"
              />
            </div>
          </div>

          {uploadError || errors?.imageUrl ? (
            <p className="text-xs font-medium text-[#C47756]">
              {uploadError ?? errors?.imageUrl}
            </p>
          ) : null}

          {draft.imageUrlInput ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setUploadError(null);
                  onUpdate({ imageUrlInput: "" });
                }}
                className="text-xs font-semibold text-[#C47756] underline"
              >
                Remove photo
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function MenuReviewPanel({
  menu,
  templates,
  drafts,
  orderIds,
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
  onReorderItems,
  onResetItemDraft,
  onDiscardAllDrafts,
  onPublish,
  onRefresh,
  onProductAdded,
  onTemplatesChange,
}: MenuReviewPanelProps) {
  const headingId = useId();
  const [showArchived, setShowArchived] = useState(false);

  const hasDraftChanges = evaluation.changedItems.length > 0;
  const canPublish =
    Boolean(evaluation.proposal || evaluation.catalogUpdate) &&
    !publishing &&
    !refreshing;

  const addProductBlockedReason = publishing
    ? "Publishing your changes. Add a product once that finishes."
    : hasDraftChanges
      ? "You have unpublished menu changes. Publish or discard them first, so adding a product cannot make your draft stale."
      : null;

  const itemById = new Map(menu.items.map((item) => [item.id, item]));
  const orderedItems: ShopItem[] = [];
  const seen = new Set<string>();
  for (const id of orderIds) {
    const item = itemById.get(id);
    if (item && !seen.has(id)) {
      seen.add(id);
      orderedItems.push(item);
    }
  }
  for (const item of menu.items) {
    if (!seen.has(item.id)) orderedItems.push(item);
  }

  const archivedCount = orderedItems.filter(
    (item) => drafts[item.id]?.archived ?? item.archived ?? false,
  ).length;

  const visibleItems = showArchived
    ? orderedItems
    : orderedItems.filter(
        (item) => !(drafts[item.id]?.archived ?? item.archived ?? false),
      );

  const maxChangesAllowed = evaluation.hasMetadataChanges
    ? MAX_CATALOG_CHANGES
    : MAX_PROPOSAL_CHANGES;

  function loadFixtureDraft() {
    const sample = getFixtureProposal();
    onProposal({ ...sample, revision: menu.revision });
  }

  function moveVisibleItem(itemId: string, direction: "up" | "down") {
    const visibleIndex = visibleItems.findIndex((entry) => entry.id === itemId);
    if (visibleIndex === -1) return;
    const neighborIndex = direction === "up" ? visibleIndex - 1 : visibleIndex + 1;
    const neighbor = visibleItems[neighborIndex];
    if (!neighbor) return;

    const baseOrder = orderedItems.map((entry) => entry.id);
    const aIdx = baseOrder.indexOf(itemId);
    const bIdx = baseOrder.indexOf(neighbor.id);
    if (aIdx === -1 || bIdx === -1) return;

    const nextOrder = [...baseOrder];
    nextOrder[aIdx] = neighbor.id;
    nextOrder[bIdx] = itemId;
    onReorderItems(nextOrder);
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
        menu={menu}
        isFixtureMode={isFixtureMode}
        disabledReason={addProductBlockedReason}
        onAdded={onProductAdded}
      />

      <BatchCatalogPanel
        menu={menu}
        isFixtureMode={isFixtureMode}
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

      <TemplatesPanel
        menu={menu}
        templates={templates}
        isFixtureMode={isFixtureMode}
        hasDraftChanges={hasDraftChanges}
        onTemplatesChange={onTemplatesChange}
        onMenuApplied={onProductAdded}
      />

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
              {menu.items.length - archivedCount}{" "}
              {menu.items.length - archivedCount === 1 ? "active item" : "active items"} ·
              Revision {menu.revision}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {archivedCount > 0 ? (
              <button
                type="button"
                aria-pressed={showArchived}
                onClick={() => setShowArchived((prev) => !prev)}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs font-semibold text-[#68412D] hover:bg-[#E8D5B9]/40"
              >
                {showArchived
                  ? `Hide archived (${archivedCount})`
                  : `Show archived (${archivedCount})`}
              </button>
            ) : null}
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
                  {evaluation.changedItems.length === 1 ? "update" : "updates"})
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
                You can publish at most {maxChangesAllowed} item changes at once.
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
                      evaluation.changedItems.length === 1 ? "change" : "changes"
                    }`}
              </button>
            </div>
          </div>
        ) : null}

        {visibleItems.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#C58B45]/50 bg-[#FFFDF9] p-7 text-center">
            <p className="font-serif text-lg font-semibold text-[#30180F]">
              {menu.items.length === 0
                ? "Your shop is live but empty"
                : "All items are archived"}
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[#68412D]">
              {menu.items.length === 0 ? (
                <>
                  Add your first product above. Buyers see it on{" "}
                  <span className="font-mono text-xs">/s/{menu.slug}</span> as
                  soon as it is saved.
                </>
              ) : (
                "Click Show archived above to restore items to your menu."
              )}
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
            {visibleItems.map((item, idx) => {
              const draft = drafts[item.id] ?? createItemDraft(item);
              const errors = evaluation.fieldErrors[item.id];
              return (
                <MenuItemEditorCard
                  key={item.id}
                  item={item}
                  draft={draft}
                  errors={errors}
                  canMoveUp={idx > 0}
                  canMoveDown={idx < visibleItems.length - 1}
                  disabled={publishing}
                  onUpdate={(patch) => onUpdateItemDraft(item.id, patch)}
                  onMove={(direction) => moveVisibleItem(item.id, direction)}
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
