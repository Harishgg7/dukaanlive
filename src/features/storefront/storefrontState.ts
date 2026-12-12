import type { CartLine, ShopItem } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  MAX_LINE_QUANTITY,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
} from "@/lib/validation";

/**
 * Cart rules for the public storefront. Every limit comes from the shared
 * validation module so the buyer UI can never build a cart the order API
 * would reject.
 */
export type StorefrontState = {
  cart: CartLine[];
  notice: string | null;
  priceChangedIds: string[];
};

export type StorefrontAction =
  | { type: "add"; item: ShopItem }
  | { type: "remove"; item: ShopItem }
  | {
      type: "menuLoaded";
      items: ShopItem[];
      previousItems: ShopItem[] | null;
    }
  | { type: "dismissNotice" }
  | { type: "clear" };

export const initialStorefrontState: StorefrontState = {
  cart: [],
  notice: null,
  priceChangedIds: [],
};

/** Highest quantity a single dish may reach: its stock, capped by the API limit. */
export function itemLimit(item: ShopItem): number {
  if (item.soldOut || item.stock <= 0) return 0;
  return Math.min(item.stock, MAX_LINE_QUANTITY);
}

export function quantityOf(cart: CartLine[], itemId: string): number {
  for (const line of cart) {
    if (line.itemId === itemId) return line.quantity;
  }
  return 0;
}

export function cartCount(cart: CartLine[]): number {
  return cart.reduce((total, line) => total + line.quantity, 0);
}

export function cartSubtotalPaise(cart: CartLine[], items: ShopItem[]): number {
  const byId = new Map(items.map((item) => [item.id, item]));
  return cart.reduce((total, line) => {
    const item = byId.get(line.itemId);
    return item ? total + item.pricePaise * line.quantity : total;
  }, 0);
}

function withQuantity(
  cart: CartLine[],
  itemId: string,
  quantity: number,
): CartLine[] {
  if (quantity <= 0) return cart.filter((line) => line.itemId !== itemId);
  if (cart.some((line) => line.itemId === itemId)) {
    return cart.map((line) =>
      line.itemId === itemId ? { ...line, quantity } : line,
    );
  }
  return [...cart, { itemId, quantity }];
}

function readableName(value: string): string {
  return value.replace(/-/g, " ");
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/**
 * Merges the cart with a freshly fetched menu: drops dishes that disappeared
 * or sold out, trims quantities to live stock and shared limits, and reports
 * price changes so the buyer sees what moved.
 */
function reconcileCart(
  state: StorefrontState,
  items: ShopItem[],
  previousItems: ShopItem[] | null,
): StorefrontState {
  const byId = new Map(items.map((item) => [item.id, item]));
  const previousById = new Map(
    (previousItems ?? []).map((item) => [item.id, item]),
  );

  const cart: CartLine[] = [];
  const removed: string[] = [];
  const reduced: string[] = [];
  const priceChanges: string[] = [];
  const priceChangedIds: string[] = [];
  let total = 0;

  for (const line of state.cart) {
    const item = byId.get(line.itemId);
    if (!item) {
      removed.push(
        previousById.get(line.itemId)?.name ?? readableName(line.itemId),
      );
      continue;
    }

    const limit = itemLimit(item);
    if (limit === 0) {
      removed.push(item.name);
      continue;
    }
    if (cart.length >= MAX_ORDER_LINES) {
      removed.push(item.name);
      continue;
    }

    const quantity = Math.min(
      line.quantity,
      limit,
      MAX_ORDER_QUANTITY - total,
    );
    if (quantity <= 0) {
      removed.push(item.name);
      continue;
    }
    if (quantity < line.quantity) reduced.push(item.name);

    cart.push({ itemId: item.id, quantity });
    total += quantity;

    const previous = previousById.get(item.id);
    if (previous && previous.pricePaise !== item.pricePaise) {
      priceChangedIds.push(item.id);
      priceChanges.push(`${item.name} is now ${formatPaise(item.pricePaise)}`);
    }
  }

  const notes: string[] = [];
  if (removed.length > 0) {
    notes.push(`${joinNames(removed)} ${removed.length === 1 ? "is" : "are"} no longer available.`);
  }
  if (reduced.length > 0) {
    notes.push(`Adjusted ${joinNames(reduced)} to today's available portions.`);
  }
  if (priceChanges.length > 0) {
    notes.push(priceChanges.join(" "));
  }

  return {
    cart,
    notice: notes.length > 0 ? `Menu updated. ${notes.join(" ")}` : null,
    priceChangedIds,
  };
}

export function storefrontReducer(
  state: StorefrontState,
  action: StorefrontAction,
): StorefrontState {
  switch (action.type) {
    case "add": {
      const limit = itemLimit(action.item);
      const current = quantityOf(state.cart, action.item.id);

      if (limit === 0) {
        return { ...state, notice: `${action.item.name} is sold out.` };
      }
      if (current >= limit) {
        return {
          ...state,
          notice:
            limit < MAX_LINE_QUANTITY
              ? `Only ${limit} ${limit === 1 ? "portion" : "portions"} of ${action.item.name} left today.`
              : `You can add up to ${MAX_LINE_QUANTITY} of ${action.item.name} per order.`,
        };
      }
      if (cartCount(state.cart) >= MAX_ORDER_QUANTITY) {
        return {
          ...state,
          notice: `Orders are limited to ${MAX_ORDER_QUANTITY} portions in total.`,
        };
      }
      if (current === 0 && state.cart.length >= MAX_ORDER_LINES) {
        return {
          ...state,
          notice: `Orders are limited to ${MAX_ORDER_LINES} different dishes.`,
        };
      }

      return {
        ...state,
        cart: withQuantity(state.cart, action.item.id, current + 1),
        notice: null,
      };
    }

    case "remove": {
      const current = quantityOf(state.cart, action.item.id);
      if (current <= 0) return state;
      return {
        ...state,
        cart: withQuantity(state.cart, action.item.id, current - 1),
        notice: null,
      };
    }

    case "menuLoaded":
      return reconcileCart(state, action.items, action.previousItems);

    case "dismissNotice":
      return { ...state, notice: null };

    case "clear":
      return initialStorefrontState;

    default:
      return state;
  }
}
