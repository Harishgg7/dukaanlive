"use client";

import { useId, useState, type FormEvent } from "react";

import type { ShopMenu } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_NAME,
  MAX_PRICE_PAISE,
  MAX_STOCK,
  MIN_PRICE_PAISE,
} from "@/lib/validation";

import { addShopProduct } from "./api";
import { parseRupeesToPaise, parseStockInput } from "./menuDraft";

export type AddProductPanelProps = {
  shopSlug: string;
  /** Set when adding is not safe right now (draft changes, fixture mode ...). */
  disabledReason: string | null;
  onAdded: (menu: ShopMenu) => void;
};

/**
 * Adds one product to the seller's catalog.
 *
 * The server generates the item id and bumps the menu revision inside the
 * per-shop lock, so the form only sends the values the seller typed and then
 * replaces the local menu with the server's response.
 */
export function AddProductPanel({
  shopSlug,
  disabledReason,
  onAdded,
}: AddProductPanelProps) {
  const nameId = useId();
  const descriptionId = useId();
  const priceId = useId();
  const stockId = useId();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [stockInput, setStockInput] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const pricePaise = parseRupeesToPaise(priceInput);
  const stock = parseStockInput(stockInput);
  const trimmedName = name.trim();
  const trimmedDescription = description.trim();

  const nameError =
    trimmedName.length === 0
      ? "Enter a product name."
      : trimmedName.length > MAX_ITEM_NAME
        ? `Use at most ${MAX_ITEM_NAME} characters.`
        : null;
  const descriptionError =
    trimmedDescription.length > MAX_ITEM_DESCRIPTION
      ? `Use at most ${MAX_ITEM_DESCRIPTION} characters.`
      : null;
  const priceError =
    priceInput.trim().length === 0
      ? "Enter a price in rupees."
      : pricePaise === null
        ? `Enter ₹${MIN_PRICE_PAISE / 100}–₹${(MAX_PRICE_PAISE / 100).toLocaleString("en-IN")} with at most 2 decimals.`
        : null;
  const stockError =
    stockInput.trim().length === 0
      ? "Enter the available stock."
      : stock === null
        ? `Enter a whole number from 0 to ${MAX_STOCK.toLocaleString("en-IN")}.`
        : null;

  const blocked = disabledReason !== null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || submitting) return;

    setShowErrors(true);
    setError(null);
    setSuccess(null);

    if (nameError || descriptionError || priceError || stockError) return;
    if (pricePaise === null || stock === null) return;

    setSubmitting(true);
    const result = await addShopProduct(shopSlug, {
      name: trimmedName,
      description: trimmedDescription,
      pricePaise,
      stock,
    });

    if (result.kind === "ok") {
      onAdded(result.data);
      setSuccess(
        `Added “${trimmedName}” to your catalog. Your shop is now at revision ${result.data.revision}.`,
      );
      setName("");
      setDescription("");
      setPriceInput("");
      setStockInput("");
      setShowErrors(false);
    } else if (result.kind === "unauthenticated") {
      setError("Your seller session expired. Sign in again to add products.");
    } else if (result.kind === "fixture_fallback") {
      setError("Adding products needs the live backend. This preview cannot save.");
    } else if (result.kind === "no_shop") {
      setError("This account has no shop yet. Finish shop setup first.");
    } else {
      setError(result.message);
    }

    setSubmitting(false);
  }

  return (
    <section
      aria-labelledby={`${nameId}-heading`}
      className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
            Catalog
          </p>
          <h2
            id={`${nameId}-heading`}
            className="mt-0.5 font-serif text-xl font-semibold tracking-tight text-[#30180F]"
          >
            Add a product
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#68412D]">
            New items appear on your shop link straight away. Price and stock
            changes to existing items are still made below.
          </p>
        </div>
      </div>

      {disabledReason ? (
        <p
          role="status"
          className="mt-3 rounded-2xl border border-[#C58B45]/50 bg-[#C58B45]/15 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#30180F]"
        >
          {disabledReason}
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
        <fieldset disabled={blocked || submitting} className="space-y-4">
          <div>
            <label
              htmlFor={nameId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Product name
            </label>
            <input
              id={nameId}
              name="productName"
              type="text"
              maxLength={MAX_ITEM_NAME}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(showErrors && nameError)}
              aria-describedby={showErrors && nameError ? `${nameId}-error` : undefined}
              placeholder="Chocolate cake"
              className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm font-medium text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25 disabled:opacity-60"
            />
            {showErrors && nameError ? (
              <p id={`${nameId}-error`} className="mt-1.5 text-xs font-medium text-[#C47756]">
                {nameError}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor={descriptionId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Description <span className="normal-case tracking-normal">(optional)</span>
            </label>
            <textarea
              id={descriptionId}
              name="productDescription"
              rows={2}
              maxLength={MAX_ITEM_DESCRIPTION}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              aria-invalid={Boolean(showErrors && descriptionError)}
              aria-describedby={`${descriptionId}-help`}
              placeholder="Egg-free, 500 g, ready by 6 pm"
              className="mt-1.5 w-full rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 py-2.5 text-sm text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25 disabled:opacity-60"
            />
            <p id={`${descriptionId}-help`} className="mt-1.5 text-xs text-[#68412D]">
              {trimmedDescription.length}/{MAX_ITEM_DESCRIPTION} characters
              {showErrors && descriptionError ? ` — ${descriptionError}` : ""}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={priceId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Price (₹)
              </label>
              <div className="mt-1.5 flex items-center rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] focus-within:border-[#C58B45] focus-within:ring-2 focus-within:ring-[#C58B45]/25">
                <span className="pl-3.5 text-sm font-semibold text-[#68412D]" aria-hidden="true">
                  ₹
                </span>
                <input
                  id={priceId}
                  name="productPrice"
                  type="text"
                  inputMode="decimal"
                  value={priceInput}
                  onChange={(event) => setPriceInput(event.target.value)}
                  aria-invalid={Boolean(showErrors && priceError)}
                  aria-describedby={
                    showErrors && priceError ? `${priceId}-error` : undefined
                  }
                  placeholder="450"
                  className="min-h-12 w-full bg-transparent px-2 py-2 text-sm font-semibold tabular-nums text-[#30180F] focus:outline-none disabled:opacity-60"
                />
                {pricePaise !== null ? (
                  <span className="pr-3.5 text-xs font-medium tabular-nums text-[#68412D]">
                    {formatPaise(pricePaise)}
                  </span>
                ) : null}
              </div>
              {showErrors && priceError ? (
                <p id={`${priceId}-error`} className="mt-1.5 text-xs font-medium text-[#C47756]">
                  {priceError}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor={stockId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Available stock
              </label>
              <input
                id={stockId}
                name="productStock"
                type="text"
                inputMode="numeric"
                value={stockInput}
                onChange={(event) => setStockInput(event.target.value)}
                aria-invalid={Boolean(showErrors && stockError)}
                aria-describedby={showErrors && stockError ? `${stockId}-error` : undefined}
                placeholder="12"
                className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-center text-sm font-semibold tabular-nums text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25 disabled:opacity-60"
              />
              {showErrors && stockError ? (
                <p id={`${stockId}-error`} className="mt-1.5 text-xs font-medium text-[#C47756]">
                  {stockError}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#68412D]">
                  Stock 0 is saved as sold out.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={blocked || submitting}
              className="min-h-11 rounded-2xl bg-[#30180F] px-5 py-2 text-sm font-semibold text-[#FFF6E9] shadow-sm transition-colors hover:bg-[#68412D] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? "Adding product…" : "Add product"}
            </button>
            <span className="text-xs text-[#68412D]">
              Price is stored in paise, so ₹450.50 stays exact.
            </span>
          </div>
        </fieldset>

        <div aria-live="polite">
          {success ? (
            <p className="rounded-2xl border border-[#C58B45]/60 bg-[#C58B45]/18 px-4 py-3 text-sm font-medium text-[#30180F]">
              {success}
            </p>
          ) : null}
          {error ? (
            <p
              role="alert"
              className="rounded-2xl border border-[#C47756]/60 bg-[#C47756]/14 px-4 py-3 text-sm text-[#30180F]"
            >
              {error}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
