"use client";

import { useId, useState } from "react";

import { useSpeechRecognition } from "@/features/menu-input/useSpeechRecognition";
import type {
  BatchProductDraft,
  DietaryTag,
  ShopMenu,
} from "@/lib/contracts";
import { FIXTURE_BATCH_PRODUCT_DRAFT } from "@/lib/fixtures";
import {
  DIETARY_TAGS,
  MAX_CATEGORY,
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_NAME,
  MAX_PROPOSAL_TEXT,
} from "@/lib/validation";

import { addShopProduct, draftCatalogBatch, sellerResultMessage } from "./api";
import { compressImageFileToDataUri } from "./imageUpload";
import {
  addProductToMenuFixture,
  dietaryLabel,
  formatRupeesInput,
  parseRupeesToPaise,
  parseStockInput,
} from "./menuDraft";

export type BatchCatalogPanelProps = {
  menu: ShopMenu;
  isFixtureMode: boolean;
  disabledReason: string | null;
  onAdded: (menu: ShopMenu) => void;
};

type EditableBatchRow = {
  key: string;
  selected: boolean;
  name: string;
  description: string;
  priceInput: string;
  stockInput: string;
  category: string;
  dietary: DietaryTag;
};

function toEditableRows(draft: BatchProductDraft): EditableBatchRow[] {
  return draft.map((item, idx) => ({
    key: `${Date.now()}-${idx}-${item.name}`,
    selected: true,
    name: item.name,
    description: item.description ?? "",
    priceInput: formatRupeesInput(item.pricePaise),
    stockInput: String(item.stock),
    category: item.category ?? "",
    dietary: item.dietary ?? "veg",
  }));
}

function parseLocalFixtureBatchText(rawText: string): BatchProductDraft {
  const lines = rawText
    .split(/[\n,;]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const parsed: BatchProductDraft = [];
  for (const line of lines) {
    const priceMatch = line.match(/(?:₹|rs\.?|rupees)?\s*(\d+(?:\.\d{1,2})?)/i);
    if (!priceMatch || priceMatch.index === undefined) continue;
    const priceRupees = Number.parseFloat(priceMatch[1] ?? "0");
    if (!Number.isFinite(priceRupees) || priceRupees < 1 || priceRupees > 10000) {
      continue;
    }

    const namePart = line
      .slice(0, priceMatch.index)
      .replace(/[-–:]+$/, "")
      .trim()
      .slice(0, MAX_ITEM_NAME);
    if (!namePart) continue;

    const rest = line.slice(priceMatch.index + priceMatch[0].length);
    const stockMatch = rest.match(/(\d+)/);
    const stock = stockMatch
      ? Math.min(10000, Math.max(0, Number.parseInt(stockMatch[1] ?? "10", 10)))
      : 10;

    parsed.push({
      name: namePart,
      pricePaise: Math.round(priceRupees * 100),
      stock,
      dietary: /chicken|mutton|fish|prawn/i.test(namePart)
        ? "non_veg"
        : /egg/i.test(namePart)
          ? "egg"
          : "veg",
    });
  }

  return parsed.length > 0 ? parsed : structuredClone(FIXTURE_BATCH_PRODUCT_DRAFT);
}

export function BatchCatalogPanel({
  menu,
  isFixtureMode,
  disabledReason,
  onAdded,
}: BatchCatalogPanelProps) {
  const headingId = useId();
  const noteId = useId();
  const fileId = useId();

  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [rows, setRows] = useState<EditableBatchRow[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const speech = useSpeechRecognition((transcript) => {
    setText((previous) => {
      const merged =
        previous.trim().length > 0 ? `${previous.trim()} ${transcript}` : transcript;
      return merged.slice(0, MAX_PROPOSAL_TEXT);
    });
  });

  const blocked = disabledReason !== null;
  const selectedRows = rows.filter((row) => row.selected);

  async function handlePhotoUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    const result = await compressImageFileToDataUri(file, { maxDimension: 1024 });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setImageDataUrl(result.dataUrl);
  }

  async function handleExtract() {
    const trimmed = text.trim();
    if (trimmed.length === 0 && !imageDataUrl) {
      setError("Speak/type a list of dishes or upload a menu board photo first.");
      return;
    }

    setExtracting(true);
    setError(null);
    setNotice(null);

    if (isFixtureMode) {
      const mockDraft = trimmed
        ? parseLocalFixtureBatchText(trimmed)
        : structuredClone(FIXTURE_BATCH_PRODUCT_DRAFT);
      setRows(toEditableRows(mockDraft));
      setNotice(
        `Extracted ${mockDraft.length} dishes (fixture preview). Review and edit below before adding.`,
      );
      setExtracting(false);
      return;
    }

    const result = await draftCatalogBatch(menu.slug, {
      ...(trimmed.length > 0 ? { text: trimmed } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
    });

    if (result.kind === "ok") {
      setRows(toEditableRows(result.data));
      setNotice(
        `Extracted ${result.data.length} dishes. Review prices and stock, then add selected items.`,
      );
    } else if (result.kind === "fixture_fallback") {
      const fallback = trimmed
        ? parseLocalFixtureBatchText(trimmed)
        : structuredClone(FIXTURE_BATCH_PRODUCT_DRAFT);
      setRows(toEditableRows(fallback));
      setNotice(
        `Loaded ${fallback.length} sample extracted dishes (preview fallback). Review and edit below.`,
      );
    } else {
      setError(sellerResultMessage(result));
    }

    setExtracting(false);
  }

  async function handleAddSelected() {
    if (blocked || saving || selectedRows.length === 0) return;

    const validated: Array<{
      row: EditableBatchRow;
      name: string;
      description: string;
      pricePaise: number;
      stock: number;
      category: string;
    }> = [];

    for (const row of selectedRows) {
      const name = row.name.trim();
      const description = row.description.trim();
      const category = row.category.trim();
      const pricePaise = parseRupeesToPaise(row.priceInput);
      const stock = parseStockInput(row.stockInput);

      if (!name || name.length > MAX_ITEM_NAME) {
        setError(`Check item name "${row.name || "(blank)"}".`);
        return;
      }
      if (description.length > MAX_ITEM_DESCRIPTION) {
        setError(`Description too long for "${name}".`);
        return;
      }
      if (category.length > MAX_CATEGORY) {
        setError(`Category too long for "${name}".`);
        return;
      }
      if (pricePaise === null) {
        setError(`Enter a valid rupee price for "${name}".`);
        return;
      }
      if (stock === null) {
        setError(`Enter a valid stock quantity for "${name}".`);
        return;
      }

      validated.push({
        row,
        name,
        description,
        pricePaise,
        stock,
        category,
      });
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    if (isFixtureMode) {
      let currentMenu = menu;
      for (const entry of validated) {
        currentMenu = addProductToMenuFixture(currentMenu, {
          name: entry.name,
          description: entry.description,
          pricePaise: entry.pricePaise,
          stock: entry.stock,
          category: entry.category,
          dietary: entry.row.dietary,
        });
      }
      onAdded(currentMenu);
      setRows([]);
      setText("");
      setImageDataUrl("");
      setNotice(`Added ${validated.length} dishes to your menu (fixture mode).`);
      setSaving(false);
      return;
    }

    let latestMenu = menu;
    let addedCount = 0;
    const addedKeys = new Set<string>();

    for (const entry of validated) {
      const result = await addShopProduct(menu.slug, {
        name: entry.name,
        description: entry.description,
        pricePaise: entry.pricePaise,
        stock: entry.stock,
        category: entry.category,
        dietary: entry.row.dietary,
      });

      if (result.kind === "ok") {
        latestMenu = result.data;
        addedCount += 1;
        addedKeys.add(entry.row.key);
      } else {
        if (addedCount > 0) {
          onAdded(latestMenu);
          setRows((prev) => prev.filter((r) => !addedKeys.has(r.key)));
        }
        setError(
          `Added ${addedCount} of ${validated.length} items. Failed on "${entry.name}": ${sellerResultMessage(result)}`,
        );
        setSaving(false);
        return;
      }
    }

    onAdded(latestMenu);
    setRows([]);
    setText("");
    setImageDataUrl("");
    setNotice(`Added ${addedCount} dishes to your catalog.`);
    setSaving(false);
  }

  function updateRow(key: string, patch: Partial<EditableBatchRow>) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_10px_28px_-18px_rgba(48,24,15,0.22)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
            Quick Import
          </p>
          <h2
            id={headingId}
            className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-[#30180F]"
          >
            Batch voice or snap-a-menu import
          </h2>
          <p className="mt-0.5 text-xs text-[#68412D]">
            Speak multiple dishes at once or snap a photo of your handwritten
            menu board.
          </p>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/50"
        >
          {expanded ? "Hide import" : "Import multiple dishes"}
        </button>
      </div>

      {expanded ? (
        <div className="mt-4 space-y-4 border-t border-[#E8D5B9]/70 pt-4">
          {disabledReason ? (
            <p
              role="status"
              className="rounded-2xl border border-[#C58B45]/50 bg-[#C58B45]/15 px-3.5 py-2.5 text-xs font-medium text-[#30180F]"
            >
              {disabledReason}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5">
              <label
                htmlFor={noteId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Voice or multi-line list
              </label>
              <textarea
                id={noteId}
                rows={3}
                maxLength={MAX_PROPOSAL_TEXT}
                value={text}
                disabled={blocked || extracting || saving}
                onChange={(event) =>
                  setText(event.target.value.slice(0, MAX_PROPOSAL_TEXT))
                }
                placeholder="Idli Sambar ₹45 10 plates, Filter Coffee ₹30 15 cups, Masala Vada ₹25"
                className="mt-1.5 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 py-2 text-xs text-[#30180F] focus:border-[#C58B45] focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={speech.listening ? speech.stop : speech.start}
                  disabled={
                    blocked || extracting || saving || speech.support !== "available"
                  }
                  className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/40 disabled:opacity-45"
                >
                  {speech.phase === "starting"
                    ? "Starting mic…"
                    : speech.listening
                      ? "Stop listening"
                      : "Speak list"}
                </button>
                {speech.interim ? (
                  <span className="text-xs italic text-[#68412D]">
                    {speech.interim}
                  </span>
                ) : null}
              </div>
              {speech.error ? (
                <p className="mt-1.5 text-xs text-[#C47756]">{speech.error}</p>
              ) : null}
            </div>

            <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5">
              <label
                htmlFor={fileId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Snap a menu board photo
              </label>
              <p className="mt-1 text-xs text-[#68412D]">
                Upload or take a photo of a handwritten menu or printed card.
              </p>
              <input
                id={fileId}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={blocked || extracting || saving}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  void handlePhotoUpload(file);
                  event.target.value = "";
                }}
                className="mt-2.5 block w-full text-xs text-[#68412D] file:mr-3 file:rounded-xl file:border file:border-[#E8D5B9] file:bg-[#FFFDF9] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#30180F]"
              />
              {imageDataUrl ? (
                <div className="mt-2.5 flex items-center gap-3">
                  <img
                    src={imageDataUrl}
                    alt="Uploaded menu board preview"
                    className="h-14 w-14 rounded-xl border border-[#E8D5B9] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setImageDataUrl("")}
                    className="text-xs font-semibold text-[#C47756] underline"
                  >
                    Remove photo
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExtract()}
              disabled={blocked || extracting || saving || (!text.trim() && !imageDataUrl)}
              className="min-h-10 rounded-xl bg-[#C58B45] px-4 text-xs font-semibold text-[#30180F] hover:bg-[#C58B45]/85 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {extracting ? "Extracting dishes…" : "Extract dishes"}
            </button>
            {rows.length > 0 ? (
              <button
                type="button"
                onClick={() => setRows([])}
                disabled={saving}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3.5 text-xs font-semibold text-[#68412D]"
              >
                Clear preview
              </button>
            ) : null}
          </div>

          {notice ? (
            <p className="rounded-2xl border border-[#C58B45]/60 bg-[#C58B45]/16 px-3.5 py-2.5 text-xs font-medium text-[#30180F]">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p
              role="alert"
              className="rounded-2xl border border-[#C47756]/60 bg-[#C47756]/14 px-3.5 py-2.5 text-xs font-medium text-[#30180F]"
            >
              {error}
            </p>
          ) : null}

          {rows.length > 0 ? (
            <div className="space-y-3 rounded-2xl border border-[#C58B45]/50 bg-[#FFF6E9] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#30180F]">
                  Preview ({selectedRows.length} of {rows.length} selected)
                </p>
              </div>

              <ul className="space-y-2.5">
                {rows.map((row) => (
                  <li
                    key={row.key}
                    className="rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] p-3 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        aria-label={`Select ${row.name}`}
                        onChange={(event) =>
                          updateRow(row.key, { selected: event.target.checked })
                        }
                        className="h-4 w-4 accent-[#30180F]"
                      />
                      <input
                        type="text"
                        value={row.name}
                        maxLength={MAX_ITEM_NAME}
                        onChange={(event) =>
                          updateRow(row.key, { name: event.target.value })
                        }
                        placeholder="Dish name"
                        className="min-h-9 flex-1 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 font-semibold text-[#30180F]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) => prev.filter((r) => r.key !== row.key))
                        }
                        className="text-[11px] font-semibold text-[#C47756] hover:underline"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.priceInput}
                        onChange={(event) =>
                          updateRow(row.key, { priceInput: event.target.value })
                        }
                        aria-label={`Price in rupees for ${row.name}`}
                        placeholder="Price ₹"
                        className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 tabular-nums text-[#30180F]"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={row.stockInput}
                        onChange={(event) =>
                          updateRow(row.key, { stockInput: event.target.value })
                        }
                        aria-label={`Stock for ${row.name}`}
                        placeholder="Stock"
                        className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 tabular-nums text-[#30180F]"
                      />
                      <input
                        type="text"
                        maxLength={MAX_CATEGORY}
                        value={row.category}
                        onChange={(event) =>
                          updateRow(row.key, { category: event.target.value })
                        }
                        aria-label={`Category for ${row.name}`}
                        placeholder="Category"
                        className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-2.5 text-[#30180F]"
                      />
                      <select
                        value={row.dietary}
                        onChange={(event) =>
                          updateRow(row.key, {
                            dietary: event.target.value as DietaryTag,
                          })
                        }
                        aria-label={`Dietary tag for ${row.name}`}
                        className="min-h-9 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-2 text-[#30180F]"
                      >
                        {DIETARY_TAGS.map((tag) => (
                          <option key={tag} value={tag}>
                            {dietaryLabel(tag)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={blocked || saving || selectedRows.length === 0}
                  onClick={() => void handleAddSelected()}
                  className="min-h-11 rounded-2xl bg-[#30180F] px-5 text-xs font-semibold text-[#FFF6E9] hover:bg-[#68412D] disabled:opacity-45"
                >
                  {saving
                    ? "Adding dishes…"
                    : `Add ${selectedRows.length} selected ${
                        selectedRows.length === 1 ? "item" : "items"
                      }`}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
