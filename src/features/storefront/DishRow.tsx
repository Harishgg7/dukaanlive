import type { ReactElement } from "react";

import { DishThumbnail } from "@/features/checkout/DishThumbnail";
import type { DietaryTag, ShopItem } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import { MAX_ORDER_LINES, MAX_ORDER_QUANTITY } from "@/lib/validation";

import { itemLimit } from "./storefrontState";

type DishRowProps = {
  item: ShopItem;
  quantity: number;
  totalQuantity: number;
  lineCount: number;
  priceChanged: boolean;
  shopPaused?: boolean;
  onAdd: () => void;
  onRemove: () => void;
};

const DIETARY_META: Record<
  DietaryTag,
  { label: string; border: string; fill: string; text: string }
> = {
  veg: {
    label: "Veg",
    border: "border-[#1c7a4a]",
    fill: "bg-[#1c7a4a]",
    text: "text-[#1c7a4a]",
  },
  egg: {
    label: "Egg",
    border: "border-[#b4530a]",
    fill: "bg-[#d97706]",
    text: "text-[#9a5b00]",
  },
  non_veg: {
    label: "Non-veg",
    border: "border-[#a12a1f]",
    fill: "bg-[#a12a1f]",
    text: "text-[#a12a1f]",
  },
};

export function DietaryBadge({ dietary }: { dietary: DietaryTag }): ReactElement {
  const meta = DIETARY_META[dietary];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${meta.text}`}
      title={meta.label}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border-[1.5px] bg-white ${meta.border}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${meta.fill}`} />
      </span>
      <span>{meta.label}</span>
    </span>
  );
}

export function DishRow({
  item,
  quantity,
  totalQuantity,
  lineCount,
  priceChanged,
  shopPaused = false,
  onAdd,
  onRemove,
}: DishRowProps): ReactElement {
  const limit = itemLimit(item);
  const soldOut = limit === 0;
  const lowStock = !soldOut && item.stock <= 4;
  const canAdd =
    !shopPaused &&
    !soldOut &&
    quantity < limit &&
    totalQuantity < MAX_ORDER_QUANTITY &&
    (quantity > 0 || lineCount < MAX_ORDER_LINES);

  const availability = soldOut
    ? "Sold out"
    : lowStock
      ? `Only ${item.stock} left`
      : "Available";
  const availabilityDot = soldOut
    ? "bg-danger"
    : lowStock
      ? "bg-warning"
      : "bg-success";

  return (
    <li className="flex gap-4 px-4 py-5 sm:gap-5 sm:px-6 sm:py-6">
      <div className="h-24 w-24 shrink-0 self-start overflow-hidden rounded-2xl [&>div]:h-full [&>div]:w-full sm:h-28 sm:w-28">
        <DishThumbnail
          itemId={item.id}
          name={item.name}
          imageUrl={item.imageUrl}
          fill
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {item.dietary ? <DietaryBadge dietary={item.dietary} /> : null}
            <h3 className="font-serif text-lg font-semibold leading-snug tracking-tight text-ink sm:text-xl">
              {item.name}
            </h3>
          </div>
          <p className="font-serif text-lg font-semibold tabular-nums text-ink sm:text-xl">
            {formatPaise(item.pricePaise)}
          </p>
        </div>

        {item.description ? (
          <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink-muted">
            {item.description}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${availabilityDot}`}
              />
              {availability}
            </span>
            {item.category?.trim() ? (
              <span className="rounded-full border border-line bg-cream px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                {item.category.trim()}
              </span>
            ) : null}
            {priceChanged ? (
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand">
                Price updated
              </span>
            ) : null}
          </div>

          {soldOut ? null : quantity === 0 ? (
            <button
              type="button"
              onClick={onAdd}
              disabled={!canAdd}
              aria-label={`Add ${item.name} to basket`}
              className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-sm font-semibold text-cream shadow-[0_5px_14px_rgba(180,83,10,0.24)] transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-card active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <svg
                viewBox="0 0 20 20"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M10 4v12M4 10h12" />
              </svg>
              Add
            </button>
          ) : (
            <div className="ml-auto flex items-center rounded-full border border-line bg-card p-1 shadow-[0_2px_8px_rgba(36,29,22,0.05)]">
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove one ${item.name} from basket`}
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand active:scale-95"
              >
                <svg
                  viewBox="0 0 20 20"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M4 10h12" />
                </svg>
              </button>
              <span className="relative min-w-6 text-center text-sm font-semibold tabular-nums text-ink">
                <span aria-hidden="true">{quantity}</span>
                <span className="sr-only" aria-live="polite" aria-atomic="true">
                  {item.name} quantity {quantity}
                </span>
              </span>
              <button
                type="button"
                onClick={onAdd}
                disabled={!canAdd}
                aria-label={`Add one more ${item.name} to basket`}
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <svg
                  viewBox="0 0 20 20"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M10 4v12M4 10h12" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
