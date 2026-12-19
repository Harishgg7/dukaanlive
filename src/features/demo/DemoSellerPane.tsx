"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import {
  SPEECH_LANGUAGES,
  useSpeechRecognition,
} from "@/features/menu-input/useSpeechRecognition";
import type {
  BatchProductDraftItem,
  MenuChange,
  NewProductInput,
  OrderStatus,
  PaymentStatus,
  SellerOrder,
  ShopMenu,
  ShopSettings,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import { isAcceptedOrderStatus } from "@/lib/orderStatus";
import { renderQrSvg } from "@/lib/qr";
import {
  isValidUpiId,
  MAX_PAUSED_REASON,
  MAX_PRICE_PAISE,
  MAX_PROPOSAL_TEXT,
  MAX_STOCK,
  MIN_PRICE_PAISE,
  normalizeShopSlug,
} from "@/lib/validation";

import { parseDemoMenuNote } from "./demoParser";
import type { DemoVoiceExample } from "./demoScenarios";

export type StagedDraft = {
  changes: Record<string, MenuChange>;
  newItems: NewProductInput[];
};

export type DemoSellerPaneProps = {
  menu: ShopMenu;
  settings: ShopSettings;
  orders: SellerOrder[];
  photoDraftSamples: readonly BatchProductDraftItem[];
  voiceExamples: readonly DemoVoiceExample[];
  onToggleOpen: (isOpen: boolean) => void;
  onPausedReasonChange: (reason: string) => void;
  onUpiIdChange: (upiId: string | null) => void;
  onPublishMenu: (nextMenu: ShopMenu) => void;
  onOrderAction: (orderId: string, action: "confirm" | "reject") => void;
  onPaymentToggle: (orderId: string, nextStatus: PaymentStatus) => void;
};

function orderStatusBadge(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "border-[#C58B45]/60 bg-warning-soft text-warning";
    case "confirmed":
      return "border-success/30 bg-success-soft text-success";
    case "ready_for_pickup":
      return "border-success/60 bg-success-soft text-success";
    case "completed":
      return "border-ink/20 bg-cream text-ink";
    case "rejected":
      return "border-danger/30 bg-danger-soft text-danger";
  }
}

function uniqueSlugForNewItem(name: string, existingIds: Set<string>): string {
  const base = normalizeShopSlug(name) || "special-item";
  if (!existingIds.has(base)) return base;
  let counter = 2;
  while (existingIds.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export function DemoSellerPane({
  menu,
  settings,
  orders,
  photoDraftSamples,
  voiceExamples,
  onToggleOpen,
  onPausedReasonChange,
  onUpiIdChange,
  onPublishMenu,
  onOrderAction,
  onPaymentToggle,
}: DemoSellerPaneProps) {
  const [noteText, setNoteText] = useState("");
  const [selectedLang, setSelectedLang] = useState<string>("en-IN");
  const [staged, setStaged] = useState<StagedDraft>({ changes: {}, newItems: [] });
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  const [upiDraft, setUpiDraft] = useState(settings.upiId ?? "");
  const [upiError, setUpiError] = useState<string | null>(null);
  const [showQrPoster, setShowQrPoster] = useState(false);

  const noteId = useId();
  const upiIdInputId = useId();
  const pausedReasonId = useId();

  // Keep UPI input synced when scenario switches or resets.
  useEffect(() => {
    setUpiDraft(settings.upiId ?? "");
    setUpiError(null);
    setStaged({ changes: {}, newItems: [] });
    setNoteText("");
    setDraftNotice(null);
    setDraftError(null);
    setPublishNotice(null);
  }, [menu.slug, settings.upiId]);

  const speech = useSpeechRecognition(
    (transcript) => {
      setNoteText((prev) => {
        const merged = prev.trim().length > 0 ? `${prev.trim()} ${transcript}` : transcript;
        return merged.slice(0, MAX_PROPOSAL_TEXT);
      });
    },
    { lang: selectedLang },
  );

  const posterQrDataUri = useMemo(() => {
    if (!showQrPoster) return null;
    const svg = renderQrSvg(`https://dukaanlive.app/s/${menu.slug}`, {
      size: 168,
      fg: "#241d16",
      bg: "#ffffff",
      ecLevel: "M",
    });
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }, [showQrPoster, menu.slug]);

  const stagedChangeList = Object.values(staged.changes);
  const hasStagedDrafts = stagedChangeList.length > 0 || staged.newItems.length > 0;

  const kitchenPrepTally = useMemo(() => {
    const counts = new Map<string, { name: string; quantity: number }>();
    for (const order of orders) {
      if (order.status !== "confirmed") continue;
      for (const line of order.lines) {
        const existing = counts.get(line.itemId);
        if (existing) {
          existing.quantity += line.quantity;
        } else {
          counts.set(line.itemId, { name: line.name, quantity: line.quantity });
        }
      }
    }
    return [...counts.values()];
  }, [orders]);

  const revenueSummary = useMemo(() => {
    let upiPaidPaise = 0;
    let upiPendingPaise = 0;
    let codTotalPaise = 0;
    let confirmedCount = 0;
    let pendingCount = 0;

    for (const order of orders) {
      if (order.status === "pending") pendingCount += 1;
      if (isAcceptedOrderStatus(order.status)) confirmedCount += 1;
      if (!isAcceptedOrderStatus(order.status)) continue;

      if (order.paymentMethod === "upi") {
        if (order.paymentStatus === "paid") {
          upiPaidPaise += order.totalPaise;
        } else {
          upiPendingPaise += order.totalPaise;
        }
      } else {
        codTotalPaise += order.totalPaise;
      }
    }

    return {
      upiPaidPaise,
      upiPendingPaise,
      codTotalPaise,
      totalActivePaise: upiPaidPaise + upiPendingPaise + codTotalPaise,
      confirmedCount,
      pendingCount,
    };
  }, [orders]);

  const sortedOrders = useMemo(() => {
    const rank = (status: OrderStatus) =>
      status === "pending" ? 0 : status === "confirmed" ? 1 : 2;
    return [...orders].sort(
      (a, b) => rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt),
    );
  }, [orders]);

  function handleParseNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) {
      setDraftError("Type, speak, or tap an example phrase first.");
      return;
    }

    const parsed = parseDemoMenuNote(trimmed, menu);
    if (parsed.changes.length === 0 && parsed.newItems.length === 0) {
      setDraftError(
        "Could not match an item or change. Try naming a dish with a price, stock, or 'sold out'.",
      );
      setDraftNotice(null);
      return;
    }

    setStaged((prev) => {
      const nextChanges = { ...prev.changes };
      for (const ch of parsed.changes) {
        nextChanges[ch.itemId] = {
          ...nextChanges[ch.itemId],
          ...ch,
        };
      }
      const existingNewNames = new Set(prev.newItems.map((i) => i.name.toLowerCase()));
      const additions = parsed.newItems.filter(
        (i) => !existingNewNames.has(i.name.toLowerCase()),
      );
      return {
        changes: nextChanges,
        newItems: [...prev.newItems, ...additions],
      };
    });

    setDraftError(null);
    setPublishNotice(null);
    const totalCount = parsed.changes.length + parsed.newItems.length;
    setDraftNotice(
      `Drafted ${totalCount} ${totalCount === 1 ? "update" : "updates"} below. Review & Publish to push live.`,
    );
  }

  function handleSnapMenuPhoto() {
    setStaged((prev) => {
      const existingNames = new Set([
        ...menu.items.map((item) => item.name.toLowerCase()),
        ...prev.newItems.map((item) => item.name.toLowerCase()),
      ]);
      const freshSamples: NewProductInput[] = photoDraftSamples
        .filter((sample) => !existingNames.has(sample.name.toLowerCase()))
        .map((sample) => ({
          name: sample.name,
          description: sample.description ?? "Scanned from today's menu board.",
          pricePaise: sample.pricePaise,
          stock: sample.stock,
          category: sample.category,
          dietary: sample.dietary,
        }));

      return {
        ...prev,
        newItems: [...prev.newItems, ...freshSamples],
      };
    });
    setDraftError(null);
    setPublishNotice(null);
    setDraftNotice(
      `Menu photo scanned: drafted ${photoDraftSamples.length} dishes for your review.`,
    );
  }

  function stageManualChange(itemId: string, patch: Partial<MenuChange>) {
    setStaged((prev) => ({
      ...prev,
      changes: {
        ...prev.changes,
        [itemId]: {
          ...prev.changes[itemId],
          itemId,
          ...patch,
        },
      },
    }));
    setPublishNotice(null);
  }

  function removeStagedChange(itemId: string) {
    setStaged((prev) => {
      const next = { ...prev.changes };
      delete next[itemId];
      return { ...prev, changes: next };
    });
  }

  function removeStagedNewItem(index: number) {
    setStaged((prev) => ({
      ...prev,
      newItems: prev.newItems.filter((_, i) => i !== index),
    }));
  }

  function handlePublish() {
    if (!hasStagedDrafts) return;

    const existingIds = new Set(menu.items.map((i) => i.id));
    const updatedItems = menu.items.map((item) => {
      const patch = staged.changes[item.id];
      if (!patch) return item;
      const nextStock = patch.stock !== undefined ? patch.stock : item.stock;
      const nextSoldOut =
        patch.soldOut !== undefined
          ? patch.soldOut
          : patch.stock !== undefined
            ? patch.stock === 0
            : item.soldOut;
      return {
        ...item,
        pricePaise: patch.pricePaise ?? item.pricePaise,
        stock: nextStock,
        soldOut: nextSoldOut,
      };
    });

    const appendedItems = staged.newItems.map((newItem) => {
      const id = uniqueSlugForNewItem(newItem.name, existingIds);
      existingIds.add(id);
      return {
        id,
        name: newItem.name,
        description: newItem.description,
        pricePaise: newItem.pricePaise,
        stock: newItem.stock,
        soldOut: newItem.stock === 0,
        category: newItem.category ?? "Specials",
        dietary: newItem.dietary ?? "veg",
      };
    });

    const nextCategories = Array.from(
      new Set([
        ...(menu.categories ?? []),
        ...appendedItems.map((i) => i.category).filter(Boolean),
      ]),
    );

    const nextRevision = menu.revision + 1;
    onPublishMenu({
      ...menu,
      revision: nextRevision,
      categories: nextCategories,
      items: [...updatedItems, ...appendedItems],
    });

    setStaged({ changes: {}, newItems: [] });
    setNoteText("");
    setDraftNotice(null);
    setDraftError(null);
    setPublishNotice(
      `Published revision #${nextRevision} — Buyer storefront synced immediately.`,
    );
  }

  function handleSaveUpi(value: string) {
    setUpiDraft(value);
    const trimmed = value.trim();
    if (trimmed === "") {
      setUpiError(null);
      onUpiIdChange(null);
      return;
    }
    if (!isValidUpiId(trimmed)) {
      setUpiError("Enter a valid UPI ID (e.g. name@okaxis)");
      return;
    }
    setUpiError(null);
    onUpiIdChange(trimmed);
  }

  return (
    <section
      aria-label="Seller Console Simulator"
      className="flex flex-col gap-4 rounded-[1.5rem] border border-line bg-card/90 p-4 shadow-card sm:p-5"
    >
      {/* Pane Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-strong">
            Seller Console
          </p>
          <h2 className="font-serif text-xl font-semibold text-ink">
            {menu.name}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-line bg-cream px-2.5 py-1 text-xs font-medium text-ink-muted">
            Rev #{menu.revision}
          </span>
          <button
            type="button"
            onClick={() => onToggleOpen(!menu.isOpen)}
            aria-pressed={menu.isOpen}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              menu.isOpen
                ? "border-success/30 bg-success-soft text-success"
                : "border-warning/40 bg-warning-soft text-warning"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                menu.isOpen ? "bg-success" : "bg-warning"
              }`}
            />
            {menu.isOpen ? "Shop Open" : "Shop Paused"}
          </button>
        </div>
      </div>

      {/* Shop Settings: Pause Reason, UPI ID & QR Poster */}
      <div className="rounded-card border border-line bg-cream/65 p-3.5 space-y-3">
        {!menu.isOpen ? (
          <div>
            <label
              htmlFor={pausedReasonId}
              className="block text-xs font-semibold text-ink"
            >
              Pause reason shown to buyers
            </label>
            <input
              id={pausedReasonId}
              type="text"
              value={settings.pausedReason}
              maxLength={MAX_PAUSED_REASON}
              onChange={(e) => onPausedReasonChange(e.target.value)}
              placeholder="e.g. Kitchen break until 5:30 PM"
              className="mt-1 w-full rounded-control border border-line bg-card px-3 py-1.5 text-xs text-ink"
            />
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <label
              htmlFor={upiIdInputId}
              className="block text-xs font-semibold text-ink"
            >
              Shop UPI ID (for buyer QR checkout)
            </label>
            <input
              id={upiIdInputId}
              type="text"
              value={upiDraft}
              onChange={(e) => handleSaveUpi(e.target.value)}
              placeholder="meena.tiffin@okaxis"
              className="mt-1 w-full rounded-control border border-line bg-card px-3 py-1.5 font-mono text-xs text-ink"
            />
            {upiError ? (
              <p className="mt-1 text-[11px] text-danger">{upiError}</p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setShowQrPoster((v) => !v)}
            className="inline-flex h-8 items-center justify-center rounded-control border border-line bg-card px-3 text-xs font-semibold text-ink transition hover:border-brand/40 hover:text-brand-strong"
          >
            {showQrPoster ? "Hide QR Poster" : "Printable QR Poster"}
          </button>
        </div>

        {showQrPoster && posterQrDataUri ? (
          <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-brand/35 bg-card p-4 text-center sm:flex-row sm:text-left">
            <img
              src={posterQrDataUri}
              alt={`Storefront QR code for ${menu.name}`}
              width={128}
              height={128}
              className="h-32 w-32 shrink-0 rounded-lg border border-line bg-white p-1"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-strong">
                Scan to Order · {menu.name}
              </p>
              <p className="font-mono text-xs text-ink-muted break-all">
                https://dukaanlive.app/s/{menu.slug}
              </p>
              {settings.orderHours ? (
                <p className="text-xs text-ink-muted">
                  Hours: {settings.orderHours}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong"
              >
                Print poster
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Voice / Text Quick-Note + Snap Menu Photo */}
      <div className="rounded-card border border-line bg-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Voice / Text Quick-Note
            </h3>
            <p className="text-xs text-ink-muted">
              Speak or type updates in English, Hinglish, or regional phrases.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSnapMenuPhoto}
            className="inline-flex items-center gap-1.5 rounded-full border border-brand/35 bg-brand-soft px-3 py-1.5 text-xs font-semibold text-brand-strong transition hover:bg-brand hover:text-white"
          >
            <svg
              viewBox="0 0 20 20"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7a2 2 0 0 1 2-2h2l1.2-1.6A1.5 1.5 0 0 1 9.4 3h1.2a1.5 1.5 0 0 1 1.2.4L13 5h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
              <circle cx="10" cy="11" r="2.8" />
            </svg>
            Snap Menu Photo
          </button>
        </div>

        {/* Multilingual Voice Language Pills */}
        <div className="flex flex-wrap gap-1">
          {SPEECH_LANGUAGES.map((lang) => {
            const active = lang.code === selectedLang;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => setSelectedLang(lang.code)}
                aria-pressed={active}
                disabled={speech.listening}
                className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                  active
                    ? "border-brand bg-brand-soft font-semibold text-brand-strong"
                    : "border-line bg-cream text-ink-muted hover:border-brand/40"
                }`}
              >
                {lang.nativeLabel}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleParseNote} className="space-y-2.5">
          <label htmlFor={noteId} className="sr-only">
            Menu change note
          </label>
          <textarea
            id={noteId}
            rows={2}
            value={noteText}
            maxLength={MAX_PROPOSAL_TEXT}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="e.g. Lemon rice 70, Aaj dosa 70 rupaye aur 12 plate, Idli sold out"
            className="w-full rounded-control border border-line bg-cream px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70"
          />

          {/* Quick Tap-to-try Examples */}
          <div className="flex flex-wrap gap-1.5">
            {voiceExamples.map((ex) => (
              <button
                key={ex.text}
                type="button"
                onClick={() => {
                  setNoteText(ex.text);
                  setSelectedLang(ex.lang);
                  setDraftError(null);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-cream px-2.5 py-1 text-[11px] text-ink transition hover:border-brand/50 hover:bg-brand-soft/60"
              >
                <span className="rounded bg-card px-1 text-[10px] font-semibold text-brand-strong">
                  {ex.badge}
                </span>
                <span>{ex.text}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="rounded-control bg-brand px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-brand-strong"
            >
              Parse Update
            </button>
            <button
              type="button"
              onClick={speech.listening ? speech.stop : speech.start}
              disabled={speech.support !== "available"}
              className="rounded-control border border-line bg-card px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {speech.phase === "starting"
                ? "Starting mic…"
                : speech.listening
                  ? "Stop mic"
                  : "Speak note"}
            </button>
            <span className="text-[11px] text-ink-muted">
              {speech.support === "unavailable"
                ? "Browser mic unavailable — use keyboard mic or tap examples."
                : speech.listening
                  ? "Listening…"
                  : `Offline sandbox parser`}
            </span>
          </div>

          {speech.interim ? (
            <p className="text-xs italic text-ink-muted">
              Hearing: {speech.interim}
            </p>
          ) : null}
          {speech.error ? (
            <p className="rounded-control bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
              {speech.error}
            </p>
          ) : null}
          {draftError ? (
            <p className="rounded-control bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
              {draftError}
            </p>
          ) : null}
          {draftNotice ? (
            <p className="rounded-control bg-success-soft px-2.5 py-1.5 text-xs text-success">
              {draftNotice}
            </p>
          ) : null}
        </form>
      </div>

      {/* Review & Publish Panel + Quick Menu Controls */}
      <div className="rounded-card border border-line bg-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            Catalog Review &amp; Publish
          </h3>
          <button
            type="button"
            onClick={handlePublish}
            disabled={!hasStagedDrafts}
            className="rounded-full bg-brand px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45"
          >
            {hasStagedDrafts
              ? `Review & Publish (${stagedChangeList.length + staged.newItems.length})`
              : "No pending edits"}
          </button>
        </div>

        {publishNotice ? (
          <p className="rounded-control bg-success-soft px-3 py-2 text-xs font-medium text-success">
            {publishNotice}
          </p>
        ) : null}

        {/* Staged New Items (from Snap Menu Photo or voice) */}
        {staged.newItems.length > 0 ? (
          <div className="space-y-1.5 rounded-control border border-brand/25 bg-brand-soft/40 p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-strong">
              Drafted new dishes (ready to publish)
            </p>
            <ul className="space-y-1.5">
              {staged.newItems.map((item, idx) => (
                <li
                  key={`${item.name}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-card px-2.5 py-1.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-ink">{item.name}</span>{" "}
                    <span className="text-ink-muted">
                      · {formatPaise(item.pricePaise)} · {item.stock} stock
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeStagedNewItem(idx)}
                    className="text-[11px] font-semibold text-danger hover:underline"
                  >
                    Discard
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Existing Items Quick Editor */}
        <ul className="divide-y divide-line">
          {menu.items.map((item) => {
            const patch = staged.changes[item.id];
            const effectivePricePaise = patch?.pricePaise ?? item.pricePaise;
            const effectiveStock = patch?.stock ?? item.stock;
            const effectiveSoldOut = patch?.soldOut ?? item.soldOut;
            const isDirty = Boolean(patch);

            return (
              <li
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-2 py-2 text-xs ${
                  isDirty ? "bg-brand-soft/25 px-2 -mx-2 rounded-control" : ""
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-ink truncate">
                      {item.name}
                    </span>
                    {isDirty ? (
                      <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-strong">
                        Staged
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Live: {formatPaise(item.pricePaise)} · {item.stock} stock
                    {item.soldOut ? " (Sold out)" : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                    ₹
                    <input
                      type="number"
                      min={MIN_PRICE_PAISE / 100}
                      max={MAX_PRICE_PAISE / 100}
                      step="1"
                      aria-label={`${item.name} price in rupees`}
                      value={Math.round(effectivePricePaise / 100)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 1 && val <= 10000) {
                          stageManualChange(item.id, {
                            pricePaise: Math.round(val * 100),
                          });
                        }
                      }}
                      className="w-14 rounded border border-line bg-cream px-1.5 py-1 text-xs tabular-nums text-ink"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                    Qty
                    <input
                      type="number"
                      min={0}
                      max={MAX_STOCK}
                      aria-label={`${item.name} stock`}
                      value={effectiveStock}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isInteger(val) && val >= 0 && val <= MAX_STOCK) {
                          stageManualChange(item.id, {
                            stock: val,
                            soldOut: val === 0,
                          });
                        }
                      }}
                      className="w-12 rounded border border-line bg-cream px-1.5 py-1 text-xs tabular-nums text-ink"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      stageManualChange(item.id, { soldOut: !effectiveSoldOut })
                    }
                    className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                      effectiveSoldOut
                        ? "border-danger/30 bg-danger-soft text-danger"
                        : "border-line bg-cream text-ink-muted"
                    }`}
                  >
                    {effectiveSoldOut ? "Sold out" : "In stock"}
                  </button>
                  {isDirty ? (
                    <button
                      type="button"
                      onClick={() => removeStagedChange(item.id)}
                      className="text-[11px] text-ink-muted underline"
                    >
                      Undo
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Kitchen Prep + Daily Revenue Summary */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-card border border-line bg-cream/70 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-strong">
            Kitchen Prep · To Pack Now
          </p>
          {kitchenPrepTally.length === 0 ? (
            <p className="mt-1.5 text-xs text-ink-muted">
              Confirm a pending order to populate the kitchen packing tally.
            </p>
          ) : (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {kitchenPrepTally.map((entry) => (
                <li
                  key={entry.name}
                  className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-ink"
                >
                  {entry.quantity} × {entry.name}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-card border border-line bg-cream/70 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-strong">
            Daily Revenue Summary
          </p>
          <p className="mt-1 font-serif text-lg font-semibold text-ink">
            {formatPaise(revenueSummary.totalActivePaise)}
          </p>
          <p className="text-[11px] text-ink-muted">
            UPI Paid: {formatPaise(revenueSummary.upiPaidPaise)} · UPI Due:{" "}
            {formatPaise(revenueSummary.upiPendingPaise)} · COD:{" "}
            {formatPaise(revenueSummary.codTotalPaise)}
          </p>
        </div>
      </div>

      {/* Live Orders Queue */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">
            Live Orders Queue ({orders.length})
          </h3>
          {revenueSummary.pendingCount > 0 ? (
            <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">
              {revenueSummary.pendingCount} pending
            </span>
          ) : null}
        </div>

        <ul className="space-y-2.5">
          {sortedOrders.map((order) => (
            <li
              key={order.orderId}
              className={`rounded-card border bg-card p-3 text-xs transition ${
                order.status === "pending"
                  ? "border-[#C58B45] ring-1 ring-[#C58B45]/20"
                  : "border-line"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-serif text-sm font-semibold text-ink">
                      {order.buyerName}
                    </span>
                    <span className="rounded-full border border-line bg-cream px-2 py-0.5 text-[11px] font-medium text-ink">
                      {order.fulfillmentType === "pickup"
                        ? `Self-Pickup${order.pickupSlot ? ` · ${order.pickupSlot}` : ""}`
                        : `Flat ${order.flatNumber}`}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">
                      #{order.orderId.slice(0, 6).toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-1 text-ink-muted">
                    {order.lines
                      .map((l) => `${l.quantity} × ${l.name}`)
                      .join(", ")}
                  </p>
                  {order.buyerNote ? (
                    <p className="mt-0.5 italic text-ink-muted">
                      Note: &ldquo;{order.buyerNote}&rdquo;
                    </p>
                  ) : null}
                </div>

                <div className="text-right">
                  <p className="font-serif text-sm font-semibold text-ink tabular-nums">
                    {formatPaise(order.totalPaise)}
                  </p>
                  <div className="mt-1 flex flex-wrap justify-end gap-1">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${orderStatusBadge(
                        order.status,
                      )}`}
                    >
                      {order.status}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        order.paymentStatus === "paid"
                          ? "bg-success-soft text-success"
                          : "bg-cream text-ink-muted border border-line"
                      }`}
                    >
                      {order.paymentMethod.toUpperCase()} · {order.paymentStatus}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line/70 pt-2">
                {order.status === "pending" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onOrderAction(order.orderId, "confirm")}
                      className="rounded-control bg-success px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
                    >
                      Confirm &amp; deduct stock
                    </button>
                    <button
                      type="button"
                      onClick={() => onOrderAction(order.orderId, "reject")}
                      className="rounded-control border border-danger/35 bg-danger-soft px-3 py-1 text-xs font-semibold text-danger hover:opacity-90"
                    >
                      Reject
                    </button>
                  </>
                ) : null}

                {order.status !== "rejected" ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPaymentToggle(
                        order.orderId,
                        order.paymentStatus === "paid" ? "unpaid" : "paid",
                      )
                    }
                    className="rounded-control border border-line bg-cream px-2.5 py-1 text-xs font-semibold text-ink hover:border-brand/40"
                  >
                    {order.paymentStatus === "paid" ? "Mark Unpaid" : "Mark Paid"}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
