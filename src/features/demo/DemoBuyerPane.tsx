"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { DishArtwork } from "@/features/checkout/DishArtwork";
import type {
  DietaryTag,
  FulfillmentType,
  OrderLine,
  OrderReceipt,
  PaymentMethod,
  SellerOrder,
  ShopItem,
  ShopMenu,
  ShopSettings,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import { buildUpiPaymentUri, renderQrSvg } from "@/lib/qr";
import {
  isValidUpiId,
  MAX_BUYER_NAME,
  MAX_BUYER_NOTE,
  MAX_FLAT_NUMBER,
  MAX_LINE_QUANTITY,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
} from "@/lib/validation";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

export type DemoBuyerPaneProps = {
  menu: ShopMenu;
  settings: ShopSettings;
  tagline: string;
  pickupSlots: readonly string[];
  cart: Record<string, number>;
  onChangeCart: (itemId: string, nextQuantity: number) => void;
  onPlaceOrder: (order: SellerOrder, receipt: OrderReceipt) => void;
  lastReceipt: OrderReceipt | null;
  onClearReceipt: () => void;
};

type DietaryFilter = "all" | DietaryTag;

function DietaryMark({ tag }: { tag?: DietaryTag }) {
  if (!tag) return null;
  const color =
    tag === "veg"
      ? "border-[#1c7a4a] text-[#1c7a4a]"
      : tag === "egg"
        ? "border-[#b4530a] text-[#b4530a]"
        : "border-[#a12a1f] text-[#a12a1f]";
  const dot =
    tag === "veg"
      ? "bg-[#1c7a4a]"
      : tag === "egg"
        ? "bg-[#b4530a]"
        : "bg-[#a12a1f]";
  const label = tag === "veg" ? "Veg" : tag === "egg" ? "Egg" : "Non-veg";

  return (
    <span
      title={label}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border ${color}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function itemLimit(item: ShopItem): number {
  if (item.soldOut || item.stock <= 0) return 0;
  return Math.min(item.stock, MAX_LINE_QUANTITY);
}

function generateOrderUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `demo-${Date.now().toString(16)}-4000-8000-000000000000`.slice(0, 36);
}

export function DemoBuyerPane({
  menu,
  settings,
  tagline,
  pickupSlots,
  cart,
  onChangeCart,
  onPlaceOrder,
  lastReceipt,
  onClearReceipt,
}: DemoBuyerPaneProps) {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedDietary, setSelectedDietary] = useState<DietaryFilter>("all");

  const [fulfillmentType, setFulfillmentType] =
    useState<FulfillmentType>("delivery");
  const [pickupSlot, setPickupSlot] = useState<string>(pickupSlots[0] ?? "");
  const [buyerName, setBuyerName] = useState("Priya Nair");
  const [flatNumber, setFlatNumber] = useState("C-304");
  const [buyerNote, setBuyerNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("upi");
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const searchId = useId();
  const buyerNameId = useId();
  const flatNumberId = useId();
  const pickupSlotId = useId();
  const buyerNoteId = useId();

  const hasValidUpi = Boolean(settings.upiId && isValidUpiId(settings.upiId));

  useEffect(() => {
    setSelectedCategory("all");
    setSelectedDietary("all");
    setSearch("");
    setPickupSlot(pickupSlots[0] ?? "");
    setCheckoutError(null);
  }, [menu.slug, pickupSlots]);

  useEffect(() => {
    if (!hasValidUpi && paymentMethod === "upi") {
      setPaymentMethod("cod");
    }
  }, [hasValidUpi, paymentMethod]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of menu.items) {
      if (item.category) set.add(item.category);
    }
    return ["all", ...set];
  }, [menu.items]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return menu.items.filter((item) => {
      if (item.archived) return false;
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (selectedDietary !== "all" && item.dietary !== selectedDietary) {
        return false;
      }
      if (query) {
        const haystack = `${item.name} ${item.description} ${item.category ?? ""}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [menu.items, search, selectedCategory, selectedDietary]);

  const cartEntries = useMemo(() => {
    const list: Array<{ item: ShopItem; quantity: number; lineTotalPaise: number }> = [];
    for (const item of menu.items) {
      const qty = cart[item.id] ?? 0;
      if (qty > 0 && itemLimit(item) > 0) {
        list.push({
          item,
          quantity: qty,
          lineTotalPaise: item.pricePaise * qty,
        });
      }
    }
    return list;
  }, [menu.items, cart]);

  const totalQuantity = cartEntries.reduce((sum, e) => sum + e.quantity, 0);
  const lineCount = cartEntries.length;
  const totalPaise = cartEntries.reduce((sum, e) => sum + e.lineTotalPaise, 0);
  const isShopOpen = menu.isOpen !== false;

  const receiptQrDataUri = useMemo(() => {
    if (!lastReceipt?.upiUri) return null;
    const svg = renderQrSvg(lastReceipt.upiUri, {
      size: 164,
      fg: "#241d16",
      bg: "#ffffff",
      ecLevel: "M",
    });
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }, [lastReceipt?.upiUri]);

  const whatsappMessagePreview = useMemo(() => {
    if (!lastReceipt?.whatsappUrl) return "";
    try {
      const parsed = new URL(lastReceipt.whatsappUrl);
      return parsed.searchParams.get("text") ?? "";
    } catch {
      return "";
    }
  }, [lastReceipt?.whatsappUrl]);

  function handleCheckoutSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isShopOpen) {
      setCheckoutError("This shop is currently paused. Reopen it on the left pane to place an order.");
      return;
    }
    if (cartEntries.length === 0) {
      setCheckoutError("Add at least one item from the menu first.");
      return;
    }

    const trimmedName = buyerName.trim();
    if (!trimmedName) {
      setCheckoutError("Enter buyer name.");
      return;
    }

    const resolvedFlat =
      fulfillmentType === "pickup"
        ? flatNumber.trim() || "Pickup"
        : flatNumber.trim();
    if (!resolvedFlat) {
      setCheckoutError("Enter flat or house number for delivery.");
      return;
    }

    const chosenMethod: PaymentMethod =
      paymentMethod === "upi" && hasValidUpi ? "upi" : "cod";

    const orderId = generateOrderUuid();
    const lines: OrderLine[] = cartEntries.map(({ item, quantity }) => ({
      itemId: item.id,
      name: item.name,
      quantity,
      unitPricePaise: item.pricePaise,
    }));

    const trimmedNote = buyerNote.trim() || undefined;
    const chosenSlot =
      fulfillmentType === "pickup" ? pickupSlot.trim() || undefined : undefined;

    const newOrder: SellerOrder = {
      orderId,
      totalPaise,
      lines,
      status: "pending",
      paymentMethod: chosenMethod,
      paymentStatus: "unpaid",
      buyerName: trimmedName,
      flatNumber: resolvedFlat,
      fulfillmentType,
      pickupSlot: chosenSlot,
      buyerNote: trimmedNote,
      createdAt: new Date().toISOString(),
    };

    const whatsappUrl = buildWhatsAppUrl({
      phone: settings.phone,
      shopName: menu.name,
      orderId,
      buyerName: trimmedName,
      flatNumber: resolvedFlat,
      paymentMethod: chosenMethod,
      lines,
      totalPaise,
      fulfillmentType,
      pickupSlot: chosenSlot,
      buyerNote: trimmedNote,
    });

    const upiUri =
      chosenMethod === "upi" && settings.upiId
        ? buildUpiPaymentUri({
            upiId: settings.upiId,
            shopName: menu.name,
            amountPaise: totalPaise,
            orderId,
          })
        : undefined;

    const receipt: OrderReceipt = {
      orderId,
      totalPaise,
      lines,
      whatsappUrl,
      upiUri,
      upiId: chosenMethod === "upi" ? (settings.upiId ?? undefined) : undefined,
      fulfillmentType,
      pickupSlot: chosenSlot,
      buyerNote: trimmedNote,
    };

    setCheckoutError(null);
    onPlaceOrder(newOrder, receipt);
  }

  return (
    <section
      aria-label="Buyer Storefront Simulator"
      className="flex flex-col gap-4 rounded-[1.5rem] border border-line bg-cream p-4 shadow-card sm:p-5"
    >
      {/* Buyer Storefront Header */}
      <div className="rounded-card border border-line bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-strong">
              Buyer Storefront · Live Preview
            </p>
            <h2 className="font-serif text-xl font-semibold text-ink">
              {menu.name}
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">{tagline}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                isShopOpen
                  ? "bg-success-soft text-success"
                  : "bg-warning-soft text-warning"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  isShopOpen ? "bg-success" : "bg-warning"
                }`}
              />
              {isShopOpen ? "Open for orders" : "Shop paused"}
            </span>
            <span className="text-[11px] text-ink-muted">
              Menu rev #{menu.revision}
            </span>
          </div>
        </div>

        {menu.orderHours ? (
          <p className="mt-2 text-xs text-ink-muted">
            Order hours: {menu.orderHours}
          </p>
        ) : null}

        {!isShopOpen ? (
          <div
            role="status"
            className="mt-3 rounded-control border border-warning/35 bg-warning-soft px-3 py-2.5 text-xs text-warning"
          >
            <p className="font-semibold">
              Orders are temporarily paused by the seller.
            </p>
            {menu.pausedReason ? (
              <p className="mt-0.5">&ldquo;{menu.pausedReason}&rdquo;</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Receipt View (after placing order) */}
      {lastReceipt ? (
        <div className="rounded-card border border-success/35 bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
            <div>
              <span className="inline-block rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
                Order Sent to Seller Queue
              </span>
              <h3 className="mt-1 font-serif text-lg font-semibold text-ink">
                Order #{lastReceipt.orderId.slice(0, 6).toUpperCase()} ·{" "}
                {formatPaise(lastReceipt.totalPaise)}
              </h3>
              <p className="text-xs text-ink-muted">
                {lastReceipt.fulfillmentType === "pickup"
                  ? `Self-Pickup${lastReceipt.pickupSlot ? ` · ${lastReceipt.pickupSlot}` : ""}`
                  : "Home / Gate Delivery"}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearReceipt}
              className="rounded-control border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand/40"
            >
              Order again
            </button>
          </div>

          {/* Order lines */}
          <ul className="space-y-1 text-xs">
            {lastReceipt.lines.map((line) => (
              <li
                key={line.itemId}
                className="flex items-center justify-between text-ink"
              >
                <span>
                  {line.quantity} × {line.name}
                </span>
                <span className="font-medium tabular-nums">
                  {formatPaise(line.unitPricePaise * line.quantity)}
                </span>
              </li>
            ))}
          </ul>

          {/* UPI QR Payment Block */}
          {lastReceipt.upiUri && receiptQrDataUri ? (
            <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-cream/70 p-3.5 sm:flex-row">
              <img
                src={receiptQrDataUri}
                alt="UPI payment QR code"
                width={128}
                height={128}
                className="h-32 w-32 shrink-0 rounded-lg border border-line bg-white p-1"
              />
              <div className="min-w-0 flex-1 space-y-1.5 text-center sm:text-left">
                <p className="text-xs font-semibold text-ink">
                  Pay {formatPaise(lastReceipt.totalPaise)} via UPI
                </p>
                {lastReceipt.upiId ? (
                  <p className="font-mono text-xs text-ink-muted break-all">
                    UPI ID: {lastReceipt.upiId}
                  </p>
                ) : null}
                <a
                  href={lastReceipt.upiUri}
                  className="inline-flex items-center rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong"
                >
                  Open UPI App
                </a>
                <p className="text-[11px] text-ink-muted">
                  Seller verifies &amp; clicks &ldquo;Mark Paid&rdquo; in the left pane.
                </p>
              </div>
            </div>
          ) : null}

          {/* WhatsApp Bill Preview */}
          <div className="rounded-card border border-line bg-[#f4f8f4] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-success">
                WhatsApp Bill Preview
              </p>
              <a
                href={lastReceipt.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-success underline"
              >
                Open wa.me draft ↗
              </a>
            </div>
            <pre className="whitespace-pre-wrap rounded-control border border-line bg-card p-2.5 font-sans text-xs leading-relaxed text-ink">
              {whatsappMessagePreview}
            </pre>
          </div>
        </div>
      ) : null}

      {/* Search + Category + Dietary Filters */}
      <div className="rounded-card border border-line bg-card p-3.5 space-y-2.5">
        <div>
          <label htmlFor={searchId} className="sr-only">
            Search menu
          </label>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dishes or items…"
            className="w-full rounded-control border border-line bg-cream px-3 py-2 text-xs text-ink placeholder:text-ink-muted/70"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Category Pills */}
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => {
              const active = cat === selectedCategory;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                    active
                      ? "border-brand bg-brand-soft font-semibold text-brand-strong"
                      : "border-line bg-cream text-ink-muted hover:border-brand/40"
                  }`}
                >
                  {cat === "all" ? "All items" : cat}
                </button>
              );
            })}
          </div>

          {/* Dietary Filter Pills */}
          <div className="flex flex-wrap gap-1" role="group" aria-label="Dietary filter">
            {(
              [
                { id: "all", label: "All" },
                { id: "veg", label: "Veg" },
                { id: "egg", label: "Egg" },
                { id: "non_veg", label: "Non-veg" },
              ] as const
            ).map((opt) => {
              const active = opt.id === selectedDietary;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedDietary(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                    active
                      ? "border-ink bg-ink font-semibold text-cream"
                      : "border-line bg-card text-ink-muted hover:border-ink/40"
                  }`}
                >
                  {opt.id !== "all" ? <DietaryMark tag={opt.id} /> : null}
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Menu Items */}
      <div className="rounded-card border border-line bg-card overflow-hidden">
        {filteredItems.length === 0 ? (
          <p className="p-6 text-center text-xs text-ink-muted">
            No menu items match the current search or filter.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {filteredItems.map((item) => {
              const qty = cart[item.id] ?? 0;
              const limit = itemLimit(item);
              const soldOut = limit === 0;
              const canAdd =
                isShopOpen &&
                !soldOut &&
                qty < limit &&
                totalQuantity < MAX_ORDER_QUANTITY &&
                (qty > 0 || lineCount < MAX_ORDER_LINES);

              return (
                <li key={item.id} className="flex gap-3 p-3.5">
                  <DishArtwork itemId={item.id} name={item.name} size="sm" />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <DietaryMark tag={item.dietary} />
                        <h3 className="font-serif text-base font-semibold text-ink truncate">
                          {item.name}
                        </h3>
                      </div>
                      <span className="font-serif text-base font-semibold tabular-nums text-ink">
                        {formatPaise(item.pricePaise)}
                      </span>
                    </div>

                    {item.description ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                        {item.description}
                      </p>
                    ) : null}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            soldOut
                              ? "text-danger"
                              : item.stock <= 4
                                ? "text-warning"
                                : "text-success"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              soldOut
                                ? "bg-danger"
                                : item.stock <= 4
                                  ? "bg-warning"
                                  : "bg-success"
                            }`}
                          />
                          {soldOut
                            ? "Sold out"
                            : item.stock <= 4
                              ? `Only ${item.stock} left`
                              : `${item.stock} available`}
                        </span>
                        {item.category ? (
                          <span className="rounded bg-cream px-1.5 py-0.5 text-[10px] text-ink-muted">
                            {item.category}
                          </span>
                        ) : null}
                      </div>

                      {soldOut ? null : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => onChangeCart(item.id, 1)}
                          disabled={!canAdd}
                          className="rounded-full bg-brand px-3.5 py-1 text-xs font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="inline-flex items-center rounded-full border border-line bg-cream p-0.5">
                          <button
                            type="button"
                            onClick={() => onChangeCart(item.id, qty - 1)}
                            aria-label={`Remove one ${item.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-ink hover:bg-brand-soft"
                          >
                            −
                          </button>
                          <span className="min-w-6 text-center text-xs font-semibold tabular-nums text-ink">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onChangeCart(item.id, qty + 1)}
                            disabled={!canAdd}
                            aria-label={`Add one ${item.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-ink hover:bg-brand-soft disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Cart & Checkout Simulator */}
      <form
        onSubmit={handleCheckoutSubmit}
        className="rounded-card border border-line bg-card p-4 space-y-3"
      >
        <div className="flex items-center justify-between border-b border-line pb-2.5">
          <h3 className="font-serif text-base font-semibold text-ink">
            Basket &amp; Checkout ({totalQuantity}{" "}
            {totalQuantity === 1 ? "item" : "items"})
          </h3>
          <span className="font-serif text-base font-semibold tabular-nums text-brand-strong">
            {formatPaise(totalPaise)}
          </span>
        </div>

        {cartEntries.length === 0 ? (
          <p className="text-xs text-ink-muted">
            Tap <strong>+ Add</strong> on any dish above to simulate a buyer checkout.
          </p>
        ) : (
          <ul className="space-y-1 text-xs">
            {cartEntries.map(({ item, quantity, lineTotalPaise }) => (
              <li key={item.id} className="flex items-center justify-between">
                <span className="text-ink">
                  {quantity} × {item.name}
                </span>
                <span className="font-medium tabular-nums text-ink">
                  {formatPaise(lineTotalPaise)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {/* Delivery vs Self-Pickup Toggle */}
        <div className="grid grid-cols-2 gap-2">
          {(["delivery", "pickup"] as const).map((mode) => {
            const active = fulfillmentType === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setFulfillmentType(mode)}
                aria-pressed={active}
                className={`rounded-control border py-2 text-xs font-semibold transition ${
                  active
                    ? "border-brand bg-brand-soft text-brand-strong"
                    : "border-line bg-cream text-ink-muted"
                }`}
              >
                {mode === "delivery" ? "Delivery to Flat" : "Self-Pickup"}
              </button>
            );
          })}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor={buyerNameId}
              className="block text-[11px] font-semibold text-ink"
            >
              Your name
            </label>
            <input
              id={buyerNameId}
              type="text"
              value={buyerName}
              maxLength={MAX_BUYER_NAME}
              onChange={(e) => setBuyerName(e.target.value)}
              className="mt-1 w-full rounded-control border border-line bg-cream px-2.5 py-1.5 text-xs text-ink"
            />
          </div>

          {fulfillmentType === "delivery" ? (
            <div>
              <label
                htmlFor={flatNumberId}
                className="block text-[11px] font-semibold text-ink"
              >
                Flat / House No.
              </label>
              <input
                id={flatNumberId}
                type="text"
                value={flatNumber}
                maxLength={MAX_FLAT_NUMBER}
                onChange={(e) => setFlatNumber(e.target.value)}
                className="mt-1 w-full rounded-control border border-line bg-cream px-2.5 py-1.5 text-xs text-ink"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor={pickupSlotId}
                className="block text-[11px] font-semibold text-ink"
              >
                Pickup time slot
              </label>
              <select
                id={pickupSlotId}
                value={pickupSlot}
                onChange={(e) => setPickupSlot(e.target.value)}
                className="mt-1 w-full rounded-control border border-line bg-cream px-2.5 py-1.5 text-xs text-ink"
              >
                {pickupSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor={buyerNoteId}
            className="block text-[11px] font-semibold text-ink"
          >
            Order note (optional)
          </label>
          <input
            id={buyerNoteId}
            type="text"
            value={buyerNote}
            maxLength={MAX_BUYER_NOTE}
            onChange={(e) => setBuyerNote(e.target.value)}
            placeholder="e.g. Ring bell twice / Less spicy"
            className="mt-1 w-full rounded-control border border-line bg-cream px-2.5 py-1.5 text-xs text-ink"
          />
        </div>

        {/* Payment Method */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-ink">
            Payment method
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!hasValidUpi}
              onClick={() => setPaymentMethod("upi")}
              aria-pressed={paymentMethod === "upi"}
              className={`rounded-control border px-2.5 py-2 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
                paymentMethod === "upi"
                  ? "border-brand bg-brand-soft font-semibold text-brand-strong"
                  : "border-line bg-cream text-ink-muted"
              }`}
            >
              <span className="block font-semibold">UPI QR / App</span>
              <span className="block truncate text-[10px]">
                {hasValidUpi ? settings.upiId : "No UPI configured"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod("cod")}
              aria-pressed={paymentMethod === "cod"}
              className={`rounded-control border px-2.5 py-2 text-left text-xs transition ${
                paymentMethod === "cod"
                  ? "border-brand bg-brand-soft font-semibold text-brand-strong"
                  : "border-line bg-cream text-ink-muted"
              }`}
            >
              <span className="block font-semibold">Cash on Delivery</span>
              <span className="block text-[10px]">Pay at doorstep / pickup</span>
            </button>
          </div>
        </div>

        {checkoutError ? (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-xs text-danger">
            {checkoutError}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={!isShopOpen || cartEntries.length === 0}
          className="w-full rounded-full bg-brand py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45"
        >
          {!isShopOpen
            ? "Shop is paused"
            : cartEntries.length === 0
              ? "Add items to place order"
              : `Place Order · ${formatPaise(totalPaise)}`}
        </button>
      </form>
    </section>
  );
}
