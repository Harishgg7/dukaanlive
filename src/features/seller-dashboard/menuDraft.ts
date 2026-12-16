import type {
  MenuChange,
  MenuProposal,
  SellerOrder,
  SellerShop,
  ShopItem,
  ShopMenu,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  MAX_PRICE_PAISE,
  MAX_PROPOSAL_CHANGES,
  MAX_STOCK,
  MIN_PRICE_PAISE,
  validateProposalAgainstMenu,
  type SellerOrderPatch,
} from "@/lib/validation";

import type {
  ChangedItemSummary,
  DraftEvaluation,
  ItemFieldErrors,
  MenuDraftMap,
  MenuItemDraft,
} from "./types";

/** Formats integer paise as a clean rupee string for editable inputs (e.g. "60.00" or "65"). */
export function formatRupeesInput(pricePaise: number): string {
  const whole = Math.floor(pricePaise / 100);
  const paise = pricePaise % 100;
  return paise === 0 ? String(whole) : `${whole}.${String(paise).padStart(2, "0")}`;
}

/**
 * Parses a user-entered rupee string (up to 2 decimal places) into integer paise.
 * Returns null if the string is malformed or out of bounds.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [wholePart, fracPart = ""] = trimmed.split(".");
  if (wholePart === undefined) return null;

  const whole = Number.parseInt(wholePart, 10);
  const paise = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  if (!Number.isFinite(whole) || !Number.isFinite(paise)) return null;

  const totalPaise = whole * 100 + paise;
  if (
    !Number.isInteger(totalPaise) ||
    totalPaise < MIN_PRICE_PAISE ||
    totalPaise > MAX_PRICE_PAISE
  ) {
    return null;
  }
  return totalPaise;
}

/** Parses a non-negative integer stock input within [0, MAX_STOCK]. */
export function parseStockInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_STOCK) {
    return null;
  }
  return parsed;
}

export function createItemDraft(item: ShopItem): MenuItemDraft {
  return {
    priceInput: formatRupeesInput(item.pricePaise),
    stockInput: String(item.stock),
    soldOut: item.soldOut,
    hasProposalPrice: false,
    hasProposalStock: false,
    hasProposalSoldOut: false,
  };
}

export function createInitialDrafts(menu: ShopMenu): MenuDraftMap {
  const drafts: MenuDraftMap = {};
  for (const item of menu.items) {
    drafts[item.id] = createItemDraft(item);
  }
  return drafts;
}

/** Apply a stock refresh to fields the seller has left untouched. */
export function rebaseMenuDrafts(
  previous: ShopMenu,
  next: ShopMenu,
  current: MenuDraftMap,
): MenuDraftMap {
  const previousItems = new Map(previous.items.map((item) => [item.id, item]));
  const drafts = createInitialDrafts(next);

  for (const item of next.items) {
    const previousItem = previousItems.get(item.id);
    const draft = current[item.id];
    const fresh = drafts[item.id];
    if (!previousItem || !draft || !fresh) continue;

    if (parseRupeesToPaise(draft.priceInput) !== previousItem.pricePaise) {
      fresh.priceInput = draft.priceInput;
      fresh.hasProposalPrice = draft.hasProposalPrice;
    }
    if (parseStockInput(draft.stockInput) !== previousItem.stock) {
      fresh.stockInput = draft.stockInput;
      fresh.hasProposalStock = draft.hasProposalStock;
    }
    if (draft.soldOut !== previousItem.soldOut) {
      fresh.soldOut = draft.soldOut;
      fresh.hasProposalSoldOut = draft.hasProposalSoldOut;
    }
  }

  return drafts;
}

export type ApplyProposalResult =
  | { ok: true; drafts: MenuDraftMap; appliedCount: number }
  | { ok: false; error: "stale_revision" | "unknown_item" };

/**
 * Loads an incoming MenuProposal into the editable draft map without mutating
 * the published menu. Existing manual edits on untouched items/fields stay intact.
 */
export function applyProposalToDrafts(
  menu: ShopMenu,
  currentDrafts: MenuDraftMap,
  proposal: MenuProposal,
): ApplyProposalResult {
  const valid = validateProposalAgainstMenu(proposal, menu);
  if (!valid.ok) {
    return {
      ok: false,
      error: valid.error === "stale_revision" ? "stale_revision" : "unknown_item",
    };
  }

  const nextDrafts: MenuDraftMap = {};
  for (const item of menu.items) {
    nextDrafts[item.id] = { ...(currentDrafts[item.id] ?? createItemDraft(item)) };
  }

  for (const change of valid.value.changes) {
    const existing = nextDrafts[change.itemId];
    if (!existing) continue;

    if (change.pricePaise !== undefined) {
      existing.priceInput = formatRupeesInput(change.pricePaise);
      existing.hasProposalPrice = true;
    }
    if (change.stock !== undefined) {
      existing.stockInput = String(change.stock);
      existing.hasProposalStock = true;
    }
    if (change.soldOut !== undefined) {
      existing.soldOut = change.soldOut;
      existing.hasProposalSoldOut = true;
    }
  }

  return {
    ok: true,
    drafts: nextDrafts,
    appliedCount: valid.value.changes.length,
  };
}

/** Evaluates all item drafts against the published menu to build a strict MenuProposal. */
export function evaluateDrafts(menu: ShopMenu, drafts: MenuDraftMap): DraftEvaluation {
  const fieldErrors: Record<string, ItemFieldErrors> = {};
  const changes: MenuChange[] = [];
  const changedItems: ChangedItemSummary[] = [];
  let hasErrors = false;

  for (const item of menu.items) {
    const draft = drafts[item.id] ?? createItemDraft(item);
    const errors: ItemFieldErrors = {};

    const parsedPrice = parseRupeesToPaise(draft.priceInput);
    if (parsedPrice === null) {
      errors.price = `Enter ₹${(MIN_PRICE_PAISE / 100).toFixed(0)}–₹${(MAX_PRICE_PAISE / 100).toLocaleString("en-IN")} (max 2 decimals).`;
      hasErrors = true;
    }

    const parsedStock = parseStockInput(draft.stockInput);
    if (parsedStock === null) {
      errors.stock = `Enter a whole number from 0 to ${MAX_STOCK.toLocaleString("en-IN")}.`;
      hasErrors = true;
    }

    if (errors.price || errors.stock) {
      fieldErrors[item.id] = errors;
    }

    const change: MenuChange = { itemId: item.id };
    const details: string[] = [];

    if (parsedPrice !== null && parsedPrice !== item.pricePaise) {
      change.pricePaise = parsedPrice;
      details.push(`Price ${formatPaise(item.pricePaise)} → ${formatPaise(parsedPrice)}`);
    }

    if (parsedStock !== null && parsedStock !== item.stock) {
      change.stock = parsedStock;
      details.push(`Stock ${item.stock} → ${parsedStock}`);
    }

    if (draft.soldOut !== item.soldOut) {
      change.soldOut = draft.soldOut;
      details.push(draft.soldOut ? "Available → Sold out" : "Sold out → Available");
    }

    if (details.length > 0) {
      changes.push(change);
      changedItems.push({
        itemId: item.id,
        itemName: item.name,
        details,
      });
    }
  }

  const tooManyChanges = changes.length > MAX_PROPOSAL_CHANGES;
  const canPublish = !hasErrors && !tooManyChanges && changes.length > 0;

  return {
    proposal: canPublish ? { revision: menu.revision, changes } : null,
    fieldErrors,
    hasErrors,
    changedItems,
    tooManyChanges,
  };
}

/**
 * Fixture-mode simulation of POST /api/seller/[shopSlug]/publish.
 * Mirrors SQL behaviour: requires current revision, applies changes, bumps revision by 1.
 */
export function applyProposalToMenuFixture(
  menu: ShopMenu,
  proposal: MenuProposal,
): { ok: true; menu: ShopMenu } | { ok: false; error: "stale_revision" | "unknown_item" } {
  const valid = validateProposalAgainstMenu(proposal, menu);
  if (!valid.ok) {
    return {
      ok: false,
      error: valid.error === "stale_revision" ? "stale_revision" : "unknown_item",
    };
  }

  const changeById = new Map(valid.value.changes.map((c) => [c.itemId, c]));
  const items = menu.items.map((item) => {
    const change = changeById.get(item.id);
    if (!change) return item;
    return {
      ...item,
      pricePaise: change.pricePaise ?? item.pricePaise,
      stock: change.stock ?? item.stock,
      soldOut: change.soldOut ?? item.soldOut,
    };
  });

  return {
    ok: true,
    menu: {
      ...menu,
      revision: menu.revision + 1,
      items,
    },
  };
}

/**
 * Fixture-mode simulation of PATCH /api/seller/[shopSlug]/orders/[orderId].
 * Mirrors SQL behaviour: confirm decrements stock, marks soldOut at 0, bumps revision;
 * rejects confirm on rejected orders or insufficient stock.
 */
export function applyOrderPatchToFixture(
  shop: SellerShop,
  orderId: string,
  patch: SellerOrderPatch,
):
  | { ok: true; shop: SellerShop; order: SellerOrder }
  | { ok: false; code: "not_found" | "invalid_state" | "insufficient_stock" } {
  const orderIndex = shop.orders.findIndex((o) => o.orderId === orderId);
  if (orderIndex === -1) {
    return { ok: false, code: "not_found" };
  }

  const currentOrder = shop.orders[orderIndex];
  if (!currentOrder) {
    return { ok: false, code: "not_found" };
  }

  if ("paymentStatus" in patch) {
    const updatedOrder: SellerOrder = {
      ...currentOrder,
      paymentStatus: patch.paymentStatus,
    };
    const nextOrders = shop.orders.map((o, idx) => (idx === orderIndex ? updatedOrder : o));
    return {
      ok: true,
      shop: { ...shop, orders: nextOrders },
      order: updatedOrder,
    };
  }

  if (patch.action === "reject") {
    if (currentOrder.status === "confirmed") {
      return { ok: false, code: "invalid_state" };
    }
    const updatedOrder: SellerOrder = { ...currentOrder, status: "rejected" };
    const nextOrders = shop.orders.map((o, idx) => (idx === orderIndex ? updatedOrder : o));
    return {
      ok: true,
      shop: { ...shop, orders: nextOrders },
      order: updatedOrder,
    };
  }

  // action === "confirm"
  if (currentOrder.status === "rejected") {
    return { ok: false, code: "invalid_state" };
  }
  if (currentOrder.status === "confirmed") {
    // Idempotent confirm in DB returns the order without decrementing again.
    return { ok: true, shop, order: currentOrder };
  }

  const itemById = new Map(shop.menu.items.map((item) => [item.id, item]));
  for (const line of currentOrder.lines) {
    const item = itemById.get(line.itemId);
    if (!item || item.soldOut || item.stock < line.quantity) {
      return { ok: false, code: "insufficient_stock" };
    }
  }

  const lineQtyById = new Map(currentOrder.lines.map((line) => [line.itemId, line.quantity]));
  const nextItems = shop.menu.items.map((item) => {
    const qty = lineQtyById.get(item.id);
    if (!qty) return item;
    const nextStock = Math.max(0, item.stock - qty);
    return {
      ...item,
      stock: nextStock,
      soldOut: nextStock === 0 ? true : item.soldOut,
    };
  });

  const updatedOrder: SellerOrder = { ...currentOrder, status: "confirmed" };
  const nextOrders = shop.orders.map((o, idx) => (idx === orderIndex ? updatedOrder : o));

  return {
    ok: true,
    shop: {
      menu: {
        ...shop.menu,
        revision: shop.menu.revision + 1,
        items: nextItems,
      },
      orders: nextOrders,
    },
    order: updatedOrder,
  };
}
