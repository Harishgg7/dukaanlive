"use client";

import { useState, type FormEvent } from "react";

import type {
  SellerIntelligencePayload,
  ShopExpenseInput,
  ShopItem,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  isE164Phone,
  normalizePhone,
  type SupplierInput,
  type SupplierPriceInput,
} from "@/lib/validation";

function normalizeSupplierPhone(raw: string): string {
  const stripped = normalizePhone(raw);
  if (stripped.length === 0) return "";
  if (/^[6-9]\d{9}$/.test(stripped)) return `+91${stripped}`;
  const zeroPrefixed = /^0([6-9]\d{9})$/.exec(stripped);
  if (zeroPrefixed) return `+91${zeroPrefixed[1]}`;
  const codePrefixed = /^91([6-9]\d{9})$/.exec(stripped);
  if (codePrefixed) return `+91${codePrefixed[1]}`;
  return stripped;
}

export type CostsSuppliersPanelProps = {
  items: ShopItem[];
  intelligence: SellerIntelligencePayload | null;
  loading: boolean;
  error: string | null;
  busyAction: boolean;
  onCreateExpense: (input: ShopExpenseInput) => Promise<boolean>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onCreateSupplier: (input: SupplierInput) => Promise<boolean>;
  onRecordSupplierPrice: (input: SupplierPriceInput) => Promise<boolean>;
  onRefreshIntelligence: () => void;
};

export function CostsSuppliersPanel({
  items,
  intelligence,
  loading,
  error,
  busyAction,
  onCreateExpense,
  onDeleteExpense,
  onCreateSupplier,
  onRecordSupplierPrice,
  onRefreshIntelligence,
}: CostsSuppliersPanelProps) {
  const [expTitle, setExpTitle] = useState("");
  const [expCategory, setExpCategory] = useState("Ingredients");
  const [expAmountRupees, setExpAmountRupees] = useState("");
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expError, setExpError] = useState<string | null>(null);

  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supError, setSupError] = useState<string | null>(null);

  const [quoteSupplierId, setQuoteSupplierId] = useState("");
  const [quoteItemId, setQuoteItemId] = useState("");
  const [quoteProductName, setQuoteProductName] = useState("");
  const [quotePriceRupees, setQuotePriceRupees] = useState("");
  const [quoteUnitLabel, setQuoteUnitLabel] = useState("kg");
  const [quoteError, setQuoteError] = useState<string | null>(null);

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
          Could not load costs &amp; suppliers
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

  const { expenses, suppliers } = intelligence;
  const activeSuppliers = suppliers.suppliers;
  const selectedSupplierId =
    quoteSupplierId && activeSuppliers.some((s) => s.id === quoteSupplierId)
      ? quoteSupplierId
      : (activeSuppliers[0]?.id ?? "");

  async function handleExpenseSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExpError(null);
    const title = expTitle.trim();
    const rawAmount = expAmountRupees.trim();
    const rupees = rawAmount ? Number(rawAmount) : Number.NaN;
    if (!title || title.length > 80) {
      setExpError("Enter an expense title (1–80 chars).");
      return;
    }
    const amountPaise = Math.round(rupees * 100);
    if (
      !Number.isFinite(rupees) ||
      rupees <= 0 ||
      rupees > 100_000 ||
      amountPaise < 1
    ) {
      setExpError("Enter a valid amount between ₹0.01 and ₹1,00,000.");
      return;
    }
    const ok = await onCreateExpense({
      title,
      category: expCategory.trim() || "General",
      amountPaise,
      incurredOn: expDate,
    });
    if (ok) {
      setExpTitle("");
      setExpAmountRupees("");
    }
  }

  async function handleSupplierSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSupError(null);
    const name = supName.trim();
    if (!name || name.length > 80) {
      setSupError("Enter a supplier name (1–80 chars).");
      return;
    }
    const phone = normalizeSupplierPhone(supPhone);
    if (phone.length > 0 && !isE164Phone(phone)) {
      setSupError(
        "Enter a valid 10-digit Indian mobile or E.164 phone (e.g. +919876543210), or leave blank.",
      );
      return;
    }
    const ok = await onCreateSupplier({
      name,
      phone,
      notes: "",
    });
    if (ok) {
      setSupName("");
      setSupPhone("");
    }
  }

  async function handleQuoteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuoteError(null);
    if (!selectedSupplierId) {
      setQuoteError("Add a supplier first.");
      return;
    }
    const productName = quoteProductName.trim();
    const rawPrice = quotePriceRupees.trim();
    const rupees = rawPrice ? Number(rawPrice) : Number.NaN;
    if (!productName) {
      setQuoteError("Enter the ingredient or product name.");
      return;
    }
    const unitPricePaise = Math.round(rupees * 100);
    if (
      !Number.isFinite(rupees) ||
      rupees <= 0 ||
      rupees > 100_000 ||
      unitPricePaise < 1
    ) {
      setQuoteError("Enter a valid price between ₹0.01 and ₹1,00,000.");
      return;
    }
    const ok = await onRecordSupplierPrice({
      supplierId: selectedSupplierId,
      itemId: quoteItemId || null,
      productName,
      unitPricePaise,
      unitLabel: quoteUnitLabel.trim() || "unit",
      notes: "",
    });
    if (ok) {
      setQuotePriceRupees("");
    }
  }

  return (
    <section className="space-y-5" aria-label="Expenses and Supplier Comparisons">
      {intelligence.isSampleData ? (
        <div className="rounded-2xl border border-[#C58B45]/50 bg-[#C58B45]/12 px-4 py-2.5 text-xs text-[#30180F]">
          <strong className="font-semibold">Sample / Demo data:</strong> Connect
          Supabase to persist real operating expenses and supplier quotes.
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

      {/* 5b. Operating Expenses */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              Profitability Inputs
            </p>
            <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
              Operating Expenses
            </h2>
            <p className="mt-1 text-xs text-[#68412D]">
              Record real gas, packaging, delivery, or utility expenses to compute true net profit.
            </p>
          </div>
          <span className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5 py-2 text-xs font-semibold text-[#30180F]">
            Total: {formatPaise(intelligence.profit.totalExpensesPaise)}
          </span>
        </div>

        <form
          noValidate
          onSubmit={(e) => void handleExpenseSubmit(e)}
          className="mt-4 grid gap-2.5 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            placeholder="Expense title (e.g. LPG Cylinder)"
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F] sm:col-span-2"
          />
          <input
            type="text"
            placeholder="Category"
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
          />
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Amount ₹"
            value={expAmountRupees}
            onChange={(e) => setExpAmountRupees(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
          />
          <div className="flex gap-2">
            <input
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
              className="min-h-10 min-w-0 flex-1 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2 text-xs text-[#30180F]"
            />
            <button
              type="submit"
              disabled={busyAction}
              className="min-h-10 shrink-0 rounded-xl bg-[#30180F] px-3 text-xs font-semibold text-[#FFF6E9] disabled:opacity-50"
            >
              Add
            </button>
          </div>
          {expError ? (
            <p className="text-xs font-medium text-[#8A2217] sm:col-span-5">
              {expError}
            </p>
          ) : null}
        </form>

        {expenses.length === 0 ? (
          <p className="mt-3 text-xs text-[#68412D]">
            No operating expenses logged yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[#E8D5B9]/70 rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/45 px-3.5">
            {expenses.map((expense) => (
              <li
                key={expense.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#30180F]">{expense.title}</span>{" "}
                  <span className="text-[#68412D]">
                    · {expense.category} · {expense.incurredOn}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums text-[#30180F]">
                    {formatPaise(expense.amountPaise)}
                  </span>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void onDeleteExpense(expense.id)}
                    className="text-[11px] font-semibold text-[#8A2217] hover:underline disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </article>

      {/* 7. Supplier Price Comparison */}
      <article className="rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-5 shadow-[0_12px_30px_-20px_rgba(48,24,15,0.22)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
          Sourcing Intelligence
        </p>
        <h2 className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]">
          Supplier Price Comparison
        </h2>
        <p className="mt-1 text-xs text-[#68412D]">
          Store real supplier quotes for your raw materials or products to spot the cheapest supplier and track price history. Prices are never invented.
        </p>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <form
            onSubmit={(e) => void handleSupplierSubmit(e)}
            className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-4"
          >
            <p className="text-xs font-semibold text-[#30180F]">1. Add supplier</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Supplier name (e.g. KR Market)"
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                className="min-h-10 min-w-[10rem] flex-1 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
              />
              <input
                type="tel"
                placeholder="Phone (optional, +91...)"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                className="min-h-10 w-40 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-10 rounded-xl bg-[#30180F] px-3.5 text-xs font-semibold text-[#FFF6E9] disabled:opacity-50"
              >
                Save supplier
              </button>
            </div>
            {supError ? (
              <p className="mt-2 text-xs font-medium text-[#8A2217]">{supError}</p>
            ) : null}
          </form>

          <form
            noValidate
            onSubmit={(e) => void handleQuoteSubmit(e)}
            className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/70 p-4"
          >
            <p className="text-xs font-semibold text-[#30180F]">
              2. Log supplier quote
            </p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              <select
                value={selectedSupplierId}
                onChange={(e) => setQuoteSupplierId(e.target.value)}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
              >
                {activeSuppliers.length === 0 ? (
                  <option value="">Add a supplier first</option>
                ) : (
                  activeSuppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))
                )}
              </select>
              <select
                value={quoteItemId}
                onChange={(e) => {
                  const id = e.target.value;
                  setQuoteItemId(id);
                  const matched = items.find((i) => i.id === id);
                  if (matched && !quoteProductName.trim()) {
                    setQuoteProductName(matched.name);
                  }
                }}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
              >
                <option value="">Optional: link menu item</option>
                {items
                  .filter((i) => !i.archived)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
              <input
                type="text"
                placeholder="Product / ingredient (e.g. Rice Flour)"
                value={quoteProductName}
                onChange={(e) => setQuoteProductName(e.target.value)}
                className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-xs text-[#30180F]"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="Price ₹"
                  value={quotePriceRupees}
                  onChange={(e) => setQuotePriceRupees(e.target.value)}
                  className="min-h-10 w-24 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
                />
                <input
                  type="text"
                  placeholder="Unit (kg)"
                  value={quoteUnitLabel}
                  onChange={(e) => setQuoteUnitLabel(e.target.value)}
                  className="min-h-10 w-20 rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-2.5 text-xs text-[#30180F]"
                />
                <button
                  type="submit"
                  disabled={busyAction || activeSuppliers.length === 0}
                  className="min-h-10 flex-1 rounded-xl bg-[#30180F] px-3 text-xs font-semibold text-[#FFF6E9] disabled:opacity-50"
                >
                  Save quote
                </button>
              </div>
            </div>
            {quoteError ? (
              <p className="mt-2 text-xs font-medium text-[#8A2217]">{quoteError}</p>
            ) : null}
          </form>
        </div>

        {suppliers.comparisons.length === 0 ? (
          <p className="mt-4 text-xs text-[#68412D]">
            No supplier prices logged yet. Add at least two suppliers for an item to compare prices and savings.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {suppliers.comparisons.map((comp) => (
              <div
                key={comp.normalizedProduct}
                className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9]/65 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-serif text-base font-semibold text-[#30180F]">
                      {comp.productName}
                    </span>{" "}
                    <span className="rounded-full border border-emerald-700/25 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                      Cheapest: {comp.cheapestSupplierName} ({formatPaise(comp.cheapestPricePaise)})
                    </span>
                  </div>
                  {comp.potentialSavingsPaise > 0 ? (
                    <span className="font-semibold text-[#30180F]">
                      Save up to {formatPaise(comp.potentialSavingsPaise)} / quote
                    </span>
                  ) : null}
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {comp.quotes.map((quote) => (
                    <div
                      key={quote.supplierId}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                        quote.isCheapest
                          ? "border-emerald-700/30 bg-[#FFFDF9]"
                          : "border-[#E8D5B9] bg-[#FFFDF9]/80"
                      }`}
                    >
                      <span className="font-semibold text-[#30180F]">
                        {quote.supplierName}
                      </span>
                      <span className="tabular-nums text-[#30180F]">
                        {formatPaise(quote.unitPricePaise)} / {quote.unitLabel}{" "}
                        {!quote.isCheapest ? (
                          <span className="text-[#8A2217]">
                            (+{formatPaise(quote.deltaFromCheapestPaise)}, +{quote.deltaPercent}%)
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>

                {comp.history.length > 1 ? (
                  <details className="mt-2.5">
                    <summary className="cursor-pointer text-[11px] font-semibold text-[#68412D]">
                      Price comparison history ({comp.history.length} entries)
                    </summary>
                    <ul className="mt-1.5 space-y-1 pl-2 text-[11px] text-[#68412D]">
                      {comp.history.slice(0, 8).map((h) => (
                        <li key={h.id}>
                          {h.recordedAt.slice(0, 10)} · {h.supplierName}:{" "}
                          <strong className="text-[#30180F]">
                            {formatPaise(h.unitPricePaise)}/{h.unitLabel}
                          </strong>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
