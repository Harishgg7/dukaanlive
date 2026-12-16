import type { CartLine, DietaryTag, ShopItem, ShopMenu } from "@/lib/contracts";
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
  | { type: "repeatOrder"; lines: CartLine[]; items: ShopItem[] }
  | { type: "dismissNotice" }
  | { type: "clear" };

export const initialStorefrontState: StorefrontState = {
  cart: [],
  notice: null,
  priceChangedIds: [],
};

/** Highest quantity a single item may reach: its stock, capped by the API limit. */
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

export type MatchedOrderLines = {
  cart: CartLine[];
  matchedLabels: string[];
  skippedNames: string[];
  adjustedNames: string[];
};

/**
 * Matches saved cart lines against live menu items, clamping to live stock
 * and shared cart limits so "Repeat last order" always produces a valid cart.
 */
export function matchLinesToMenu(
  lines: CartLine[],
  items: ShopItem[],
): MatchedOrderLines {
  const byId = new Map(items.map((item) => [item.id, item]));
  const cart: CartLine[] = [];
  const matchedLabels: string[] = [];
  const skippedNames: string[] = [];
  const adjustedNames: string[] = [];
  let total = 0;

  for (const line of lines) {
    const item = byId.get(line.itemId);
    if (!item) {
      skippedNames.push(readableName(line.itemId));
      continue;
    }

    const limit = itemLimit(item);
    if (limit === 0 || cart.length >= MAX_ORDER_LINES) {
      skippedNames.push(item.name);
      continue;
    }

    const quantity = Math.min(
      Math.max(1, Math.floor(line.quantity)),
      limit,
      MAX_ORDER_QUANTITY - total,
    );
    if (quantity <= 0) {
      skippedNames.push(item.name);
      continue;
    }

    if (quantity < line.quantity) {
      adjustedNames.push(item.name);
    }

    cart.push({ itemId: item.id, quantity });
    matchedLabels.push(`${quantity} × ${item.name}`);
    total += quantity;
  }

  return { cart, matchedLabels, skippedNames, adjustedNames };
}

/**
 * Merges the cart with a freshly fetched menu: drops items that disappeared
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
    notes.push(`Adjusted ${joinNames(reduced)} to today's available stock.`);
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
              ? `Only ${limit} ${limit === 1 ? "item" : "items"} of ${action.item.name} left today.`
              : `You can add up to ${MAX_LINE_QUANTITY} of ${action.item.name} per order.`,
        };
      }
      if (cartCount(state.cart) >= MAX_ORDER_QUANTITY) {
        return {
          ...state,
          notice: `Orders are limited to ${MAX_ORDER_QUANTITY} items in total.`,
        };
      }
      if (current === 0 && state.cart.length >= MAX_ORDER_LINES) {
        return {
          ...state,
          notice: `Orders are limited to ${MAX_ORDER_LINES} different items.`,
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

    case "repeatOrder": {
      const matched = matchLinesToMenu(action.lines, action.items);
      if (matched.cart.length === 0) {
        return {
          ...state,
          notice: "Items from your last order are currently sold out.",
        };
      }
      const notice =
        matched.skippedNames.length > 0 || matched.adjustedNames.length > 0
          ? "Added available items from your last order (some items were unavailable or trimmed to live stock)."
          : "Added your last order to the basket.";
      return {
        cart: matched.cart,
        notice,
        priceChangedIds: [],
      };
    }

    case "dismissNotice":
      return { ...state, notice: null };

    case "clear":
      return initialStorefrontState;

    default:
      return state;
  }
}

export type DietaryFilter = "all" | DietaryTag;

/**
 * Derives unique ordered category labels from `menu.categories` and item
 * `category` fields, ignoring blank values.
 */
export function deriveMenuCategories(menu: Pick<ShopMenu, "items" | "categories">): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const raw of menu.categories ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  for (const item of menu.items) {
    const trimmed = item.category?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  return result;
}

/** Filters menu items by search text, selected category, and dietary tag. */
export function filterMenuItems(
  items: ShopItem[],
  filters: {
    query: string;
    category: string;
    dietary: DietaryFilter;
  },
): ShopItem[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const normalizedCategory = filters.category.trim().toLowerCase();
  const hasCategoryFilter =
    normalizedCategory.length > 0 && normalizedCategory !== "all";

  return items.filter((item) => {
    if (hasCategoryFilter) {
      const itemCategory = item.category?.trim().toLowerCase() ?? "";
      if (itemCategory !== normalizedCategory) return false;
    }

    if (filters.dietary !== "all") {
      if (item.dietary !== filters.dietary) return false;
    }

    if (normalizedQuery.length > 0) {
      const haystack = [item.name, item.description, item.category ?? ""]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) return false;
    }

    return true;
  });
}
