"use client";

import { useId, useState, type FormEvent } from "react";

import { SPEECH_LANGUAGES, useSpeechRecognition } from "@/features/menu-input/useSpeechRecognition";
import type { DietaryTag, ShopMenu } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  DIETARY_TAGS,
  MAX_CATEGORY,
  MAX_IMAGE_URL,
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_NAME,
  MAX_PRICE_PAISE,
  MAX_PROPOSAL_TEXT,
  MAX_STOCK,
  MIN_PRICE_PAISE,
  isSafeImageUrl,
} from "@/lib/validation";

import { addShopProduct, fillProductDraft } from "./api";
import { compressImageFileToDataUri } from "./imageUpload";
import {
  addProductToMenuFixture,
  dietaryLabel,
  formatRupeesInput,
  parseOptionalCostPaise,
  parseRupeesToPaise,
  parseStockInput,
} from "./menuDraft";

export type AddProductPanelProps = {
  menu: ShopMenu;
  isFixtureMode?: boolean;
  /** Set when adding is not safe right now (e.g. unpublished draft changes). */
  disabledReason: string | null;
  onAdded: (menu: ShopMenu) => void;
};

const SUGGESTED_CATEGORIES = [
  "Tiffin",
  "Rice & Mains",
  "Snacks",
  "Sweets",
  "Bakery",
  "Beverages",
];

/**
 * Adds one product to the seller's catalog.
 *
 * The server generates the item id and bumps the menu revision inside the
 * per-shop lock, so the form only sends the values the seller typed and then
 * replaces the local menu with the server's response.
 */
export function AddProductPanel({
  menu,
  isFixtureMode = false,
  disabledReason,
  onAdded,
}: AddProductPanelProps) {
  const nameId = useId();
  const descriptionId = useId();
  const priceId = useId();
  const costPriceId = useId();
  const stockId = useId();
  const categoryId = useId();
  const categoryListId = useId();
  const imageUrlId = useId();
  const imageFileId = useId();
  const noteId = useId();
  const speechHelpId = useId();

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [description, setDescription] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [costPriceInput, setCostPriceInput] = useState("");
  const [stockInput, setStockInput] = useState("");
  const [category, setCategory] = useState("");
  const [dietary, setDietary] = useState<DietaryTag>("veg");
  const [imageUrl, setImageUrl] = useState("");
  const [imageError, setImageError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [fillNotice, setFillNotice] = useState<string | null>(null);
  const [fillError, setFillError] = useState<string | null>(null);

  const [voiceLanguage, setVoiceLanguage] = useState("en-IN");
  const speech = useSpeechRecognition((transcript) => {
    setNote((previous) => {
      const merged =
        previous.trim().length > 0 ? `${previous.trim()} ${transcript}` : transcript;
      return merged.slice(0, MAX_PROPOSAL_TEXT);
    });
  }, { lang: voiceLanguage });

  const pricePaise = parseRupeesToPaise(priceInput);
  const parsedCost = parseOptionalCostPaise(costPriceInput);
  const stock = parseStockInput(stockInput);
  const trimmedName = name.trim();
  const trimmedDescription = description.trim();
  const trimmedCategory = category.trim();
  const trimmedImageUrl = imageUrl.trim();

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
  const categoryError =
    trimmedCategory.length > MAX_CATEGORY
      ? `Use at most ${MAX_CATEGORY} characters.`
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
  const urlValidationError =
    trimmedImageUrl.length > 0 && !isSafeImageUrl(trimmedImageUrl)
      ? "Use an https:// image URL or upload a photo under 250 KB."
      : null;

  const blocked = disabledReason !== null;

  const existingCategories = Array.from(
    new Set([
      ...menu.items
        .map((item) => item.category?.trim() ?? "")
        .filter((c) => c.length > 0),
      ...SUGGESTED_CATEGORIES,
    ]),
  );

  async function handlePhotoUpload(file: File | undefined) {
    if (!file) return;
    setImageError(null);
    const result = await compressImageFileToDataUri(file, { maxDimension: 520 });
    if (!result.ok) {
      setImageError(result.error);
      return;
    }
    setImageUrl(result.dataUrl);
  }

  function resetForm() {
    setName("");
    setDescription("");
    setPriceInput("");
    setCostPriceInput("");
    setStockInput("");
    setCategory("");
    setDietary("veg");
    setImageUrl("");
    setImageError(null);
    setNote("");
    setShowErrors(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || submitting || filling || speech.listening) return;

    setShowErrors(true);
    setError(null);
    setSuccess(null);
    setFillNotice(null);
    setFillError(null);

    if (
      nameError ||
      descriptionError ||
      categoryError ||
      priceError ||
      !parsedCost.ok ||
      stockError ||
      urlValidationError
    ) {
      return;
    }
    if (pricePaise === null || stock === null) return;

    const payload = {
      name: trimmedName,
      description: trimmedDescription,
      pricePaise,
      stock,
      ...(trimmedCategory.length > 0 ? { category: trimmedCategory } : {}),
      dietary,
      ...(trimmedImageUrl.length > 0 ? { imageUrl: trimmedImageUrl } : {}),
      ...(parsedCost.value !== null ? { costPricePaise: parsedCost.value } : {}),
    };

    if (isFixtureMode) {
      const nextMenu = addProductToMenuFixture(menu, payload);
      onAdded(nextMenu);
      setSuccess(
        `Added “${trimmedName}” to your catalog (Revision ${nextMenu.revision} · Fixture mode).`,
      );
      resetForm();
      return;
    }

    setSubmitting(true);
    const result = await addShopProduct(menu.slug, payload);

    if (result.kind === "ok") {
      onAdded(result.data);
      setSuccess(
        `Added “${trimmedName}” to your catalog. Your shop is now at revision ${result.data.revision}.`,
      );
      resetForm();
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

  async function handleFill() {
    const trimmedNote = note.trim();

    if (trimmedNote.length === 0) {
      setFillError(
        'Type or say the product, for example "Masala dosa, ₹65, 8 in stock".',
      );
      return;
    }
    if (blocked || filling || submitting || speech.listening) return;

    setFilling(true);
    setFillError(null);
    setFillNotice(null);
    setError(null);
    setSuccess(null);

    const result = await fillProductDraft(menu.slug, trimmedNote);

    if (result.kind === "ok") {
      const filled: string[] = [];
      if (result.data.name !== null) {
        setName(result.data.name);
        filled.push("name");
      }
      if (result.data.pricePaise !== null) {
        setPriceInput(formatRupeesInput(result.data.pricePaise));
        filled.push("price");
      }
      if (result.data.stock !== null) {
        setStockInput(String(result.data.stock));
        filled.push("stock");
      }
      setShowErrors(false);
      if (filled.length === 0) {
        setFillError(
          "No product details were found in that note. Type them in below, or rephrase and try again.",
        );
      } else {
        setFillNotice(
          `Filled the ${filled.join(", ")} from your note. Check and edit anything, then press Add product.`,
        );
      }
    } else if (result.kind === "unauthenticated") {
      setFillError(
        "Your seller session expired. Sign in again to fill product details.",
      );
    } else if (result.kind === "fixture_fallback") {
      setFillError(
        "Filling from a note needs the live backend. Type the details below or use Batch Import.",
      );
    } else if (result.kind === "no_shop") {
      setFillError("This account has no shop yet. Finish shop setup first.");
    } else {
      setFillError(result.message);
    }

    setFilling(false);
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
            New items appear on your shop link straight away. Existing items can
            be edited below.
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
        <fieldset disabled={blocked || submitting || filling} className="space-y-4">
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5">
            <label
              htmlFor={noteId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Describe the product{" "}
              <span className="normal-case tracking-normal">(type or speak)</span>
            </label>
            <label className="mt-2 block text-xs text-[#68412D]">
              Voice language
              <select value={voiceLanguage} onChange={event => setVoiceLanguage(event.target.value)} disabled={speech.listening} className="ml-2 rounded-lg border border-[#E8D5B9] bg-white p-2">
                {SPEECH_LANGUAGES.map(language => <option key={language.code} value={language.code}>{language.label}</option>)}
              </select>
            </label>
            <textarea
              id={noteId}
              name="productNote"
              rows={2}
              maxLength={MAX_PROPOSAL_TEXT}
              value={note}
              onChange={(event) =>
                setNote(event.target.value.slice(0, MAX_PROPOSAL_TEXT))
              }
              aria-describedby={`${noteId}-help`}
              placeholder="Masala dosa, ₹65, 8 in stock"
              className="mt-1.5 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 py-2 text-sm text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25 disabled:opacity-60"
            />

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleFill()}
                disabled={filling || speech.listening}
                className="min-h-10 rounded-xl bg-[#C58B45] px-3.5 py-1.5 text-xs font-semibold text-[#30180F] transition-colors hover:bg-[#C58B45]/80 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {filling ? "Reading your note…" : "Fill product details"}
              </button>
              <button
                type="button"
                onClick={speech.listening ? speech.stop : speech.start}
                disabled={speech.support !== "available" || filling}
                aria-pressed={speech.listening}
                aria-describedby={speechHelpId}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 py-1.5 text-xs font-semibold text-[#30180F] transition-colors hover:bg-[#E8D5B9]/40 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {speech.phase === "starting"
                  ? "Starting microphone…"
                  : speech.listening
                    ? "Stop listening"
                    : "Speak instead"}
              </button>
            </div>

            <p
              id={`${noteId}-help`}
              className="mt-1.5 text-xs leading-relaxed text-[#68412D]"
            >
              AI fills only the name, price and stock it can find. Anything it
              does not hear stays exactly as you typed it. Review before adding.
            </p>

            <p
              id={speechHelpId}
              aria-live="polite"
              className="mt-1 text-xs text-[#68412D]"
            >
              {speech.support === "checking"
                ? "Checking browser voice support…"
                : speech.support === "unavailable"
                  ? "Voice input is not available in this browser. Type the note instead."
                  : speech.phase === "starting"
                    ? "Starting microphone…"
                    : speech.phase === "listening"
                      ? "Listening — speak now."
                      : "Voice input uses your browser's speech recognition in the selected language. Audio is handled by the browser; DukaanLive does not store it."}
            </p>

            <p className="mt-2 text-xs text-[#68412D]">If browser speech misses your voice: click the text box and press Windows + H on Windows, or use your phone keyboard microphone. Review the text, then fill product details.</p>

            {speech.interim ? (
              <p aria-live="polite" className="mt-1 text-xs italic text-[#68412D]">
                Listening: {speech.interim}
              </p>
            ) : null}

            {speech.error ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl bg-[#C47756]/12 px-3 py-2">
                <p role="alert" className="text-xs text-[#30180F]">
                  {speech.error}
                </p>
                <button
                  type="button"
                  onClick={speech.start}
                  className="text-xs font-semibold text-[#30180F] underline"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={speech.clearError}
                  className="text-xs font-semibold text-[#68412D] underline"
                >
                  Dismiss
                </button>
              </div>
            ) : null}
          </div>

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
                htmlFor={categoryId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Category <span className="normal-case tracking-normal">(optional)</span>
              </label>
              <input
                id={categoryId}
                type="text"
                list={categoryListId}
                maxLength={MAX_CATEGORY}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="Tiffin"
                className="mt-1.5 min-h-11 w-full rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm text-[#30180F] focus:border-[#C58B45] focus:outline-none focus:ring-2 focus:ring-[#C58B45]/25"
              />
              <datalist id={categoryListId}>
                {existingCategories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
              {showErrors && categoryError ? (
                <p className="mt-1 text-xs font-medium text-[#C47756]">{categoryError}</p>
              ) : null}
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
                Dietary type
              </span>
              <div
                className="mt-1.5 grid grid-cols-3 gap-1 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-1"
                role="group"
                aria-label="Dietary type"
              >
                {DIETARY_TAGS.map((tag) => {
                  const active = dietary === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDietary(tag)}
                      className={`min-h-9 rounded-xl px-2 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-[#30180F] text-[#FFF6E9]"
                          : "text-[#68412D] hover:text-[#30180F]"
                      }`}
                    >
                      {dietaryLabel(tag)}
                    </button>
                  );
                })}
              </div>
            </div>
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
                htmlFor={costPriceId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Purchase cost (₹){" "}
                <span className="normal-case tracking-normal">(optional)</span>
              </label>
              <div className="mt-1.5 flex items-center rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] focus-within:border-[#C58B45] focus-within:ring-2 focus-within:ring-[#C58B45]/25">
                <span className="pl-3.5 text-sm font-semibold text-[#68412D]" aria-hidden="true">
                  ₹
                </span>
                <input
                  id={costPriceId}
                  name="productCostPrice"
                  type="text"
                  inputMode="decimal"
                  value={costPriceInput}
                  onChange={(event) => setCostPriceInput(event.target.value)}
                  placeholder="e.g. 220"
                  className="min-h-12 w-full bg-transparent px-2 py-2 text-sm font-semibold tabular-nums text-[#30180F] focus:outline-none disabled:opacity-60"
                />
              </div>
              {showErrors && !parsedCost.ok ? (
                <p className="mt-1.5 text-xs font-medium text-[#C47756]">
                  Enter a valid cost (₹0–₹10,000) or leave blank.
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#68412D]">
                  Used only in Smart Profit &amp; Discount Optimizer.
                </p>
              )}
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

          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]">
              Dish photo <span className="normal-case">(optional)</span>
            </p>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={imageFileId} className="block text-xs text-[#68412D]">
                  Upload photo (auto-resized under 250 KB)
                </label>
                <input
                  id={imageFileId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    void handlePhotoUpload(file);
                    event.target.value = "";
                  }}
                  className="mt-1 block w-full text-xs text-[#68412D] file:mr-2.5 file:rounded-xl file:border file:border-[#E8D5B9] file:bg-[#FFFDF9] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#30180F]"
                />
              </div>
              <div>
                <label htmlFor={imageUrlId} className="block text-xs text-[#68412D]">
                  Or paste an https:// image URL
                </label>
                <input
                  id={imageUrlId}
                  type="url"
                  maxLength={MAX_IMAGE_URL}
                  value={imageUrl.startsWith("data:") ? "" : imageUrl}
                  onChange={(event) => {
                    setImageError(null);
                    setImageUrl(event.target.value);
                  }}
                  placeholder="https://..."
                  className="mt-1 min-h-9 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
                />
              </div>
            </div>
            {imageError || (showErrors && urlValidationError) ? (
              <p className="mt-1.5 text-xs font-medium text-[#C47756]">
                {imageError ?? urlValidationError}
              </p>
            ) : null}
            {imageUrl && isSafeImageUrl(trimmedImageUrl) ? (
              <div className="mt-2.5 flex items-center gap-3">
                <img
                  src={trimmedImageUrl}
                  alt="Dish preview"
                  className="h-12 w-12 rounded-xl border border-[#E8D5B9] object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl("");
                    setImageError(null);
                  }}
                  className="text-xs font-semibold text-[#C47756] underline"
                >
                  Remove photo
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={blocked || submitting || filling || speech.listening}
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
          {fillNotice ? (
            <p className="rounded-2xl border border-[#C58B45]/60 bg-[#C58B45]/18 px-4 py-3 text-sm font-medium text-[#30180F]">
              {fillNotice}
            </p>
          ) : null}
          {fillError ? (
            <p
              role="alert"
              className="rounded-2xl border border-[#C47756]/60 bg-[#C47756]/14 px-4 py-3 text-sm text-[#30180F]"
            >
              {fillError}
            </p>
          ) : null}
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
