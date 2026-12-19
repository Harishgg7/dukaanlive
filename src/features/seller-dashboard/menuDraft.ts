import type {
  CatalogUpdateInput,
  DietaryTag,
  MenuChange,
  MenuProposal,
  MenuTemplate,
  NewProductInput,
  SellerOrder,
  SellerShop,
  ShopItem,
  ShopMenu,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  MAX_CATALOG_CHANGES,
  MAX_CATEGORY,
  MAX_ITEM_DESCRIPTION,
  MAX_ITEM_NAME,
  MAX_PRICE_PAISE,
  MAX_PROPOSAL_CHANGES,
  MAX_STOCK,
  MIN_PRICE_PAISE,
  isSafeImageUrl,
  normalizeShopSlug,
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

export function dietaryLabel(dietary: DietaryTag): string {
  switch (dietary) {
    case "veg":
      return "Veg";
    case "egg":
      return "Egg";
    case "non_veg":
      return "Non-veg";
  }
}

export function parseOptionalCostPaise(
  raw: string,
): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return { ok: false };
  const [wholePart, fracPart = ""] = trimmed.split(".");
  if (wholePart === undefined) return { ok: false };
  const whole = Number.parseInt(wholePart, 10);
  const paise = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  const totalPaise = whole * 100 + paise;
  if (!Number.isInteger(totalPaise) || totalPaise < 0 || totalPaise > MAX_PRICE_PAISE) {
    return { ok: false };
  }
  return { ok: true, value: totalPaise };
}

export function createItemDraft(item: ShopItem): MenuItemDraft {
  return {
    priceInput: formatRupeesInput(item.pricePaise),
    costPriceInput:
      typeof item.costPricePaise === "number"
        ? formatRupeesInput(item.costPricePaise)
        : "",
    stockInput: String(item.stock),
    soldOut: item.soldOut,
    nameInput: item.name,
    descriptionInput: item.description,
    categoryInput: item.category ?? "",
    dietary: item.dietary ?? "veg",
    imageUrlInput: item.imageUrl ?? "",
    archived: item.archived ?? false,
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

export function sanitizeOrderIds(menu: ShopMenu, orderIds?: string[]): string[] {
  const validIds = new Set(menu.items.map((item) => item.id));
  if (!orderIds || orderIds.length === 0) {
    return menu.items.map((item) => item.id);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of orderIds) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const item of menu.items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      result.push(item.id);
    }
  }
  return result;
}

export function haveOrderIdsChanged(menu: ShopMenu, orderIds: string[]): boolean {
  if (orderIds.length !== menu.items.length) return false;
  return menu.items.some((item, index) => orderIds[index] !== item.id);
}

/**
 * Reconciles incoming menu updates (e.g. after order confirmation or silent
 * refresh) while preserving any unpublished draft edits and custom item order.
 */
export function reconcileDrafts(
  prevMenu: ShopMenu | null,
  nextMenu: ShopMenu,
  currentDrafts: MenuDraftMap,
  currentOrderIds: string[],
): { drafts: MenuDraftMap; orderIds: string[] } {
  if (!prevMenu) {
    return {
      drafts: createInitialDrafts(nextMenu),
      orderIds: nextMenu.items.map((item) => item.id),
    };
  }

  const prevById = new Map(prevMenu.items.map((item) => [item.id, item]));
  const nextDrafts: MenuDraftMap = {};

  for (const nextItem of nextMenu.items) {
    const prevItem = prevById.get(nextItem.id);
    const prevDraft = currentDrafts[nextItem.id];
    const freshNext = createItemDraft(nextItem);

    if (!prevItem || !prevDraft) {
      nextDrafts[nextItem.id] = freshNext;
      continue;
    }

    const freshPrev = createItemDraft(prevItem);
    const priceDirty = prevDraft.priceInput !== freshPrev.priceInput;
    const costDirty = prevDraft.costPriceInput !== freshPrev.costPriceInput;
    const stockDirty = prevDraft.stockInput !== freshPrev.stockInput;
    const soldOutDirty = prevDraft.soldOut !== freshPrev.soldOut;

    nextDrafts[nextItem.id] = {
      priceInput: priceDirty ? prevDraft.priceInput : freshNext.priceInput,
      costPriceInput: costDirty ? prevDraft.costPriceInput : freshNext.costPriceInput,
      stockInput: stockDirty ? prevDraft.stockInput : freshNext.stockInput,
      soldOut: soldOutDirty ? prevDraft.soldOut : freshNext.soldOut,
      nameInput:
        prevDraft.nameInput !== freshPrev.nameInput
          ? prevDraft.nameInput
          : freshNext.nameInput,
      descriptionInput:
        prevDraft.descriptionInput !== freshPrev.descriptionInput
          ? prevDraft.descriptionInput
          : freshNext.descriptionInput,
      categoryInput:
        prevDraft.categoryInput !== freshPrev.categoryInput
          ? prevDraft.categoryInput
          : freshNext.categoryInput,
      dietary:
        prevDraft.dietary !== freshPrev.dietary ? prevDraft.dietary : freshNext.dietary,
      imageUrlInput:
        prevDraft.imageUrlInput !== freshPrev.imageUrlInput
          ? prevDraft.imageUrlInput
          : freshNext.imageUrlInput,
      archived:
        prevDraft.archived !== freshPrev.archived ? prevDraft.archived : freshNext.archived,
      hasProposalPrice: priceDirty ? prevDraft.hasProposalPrice : false,
      hasProposalStock: stockDirty ? prevDraft.hasProposalStock : false,
      hasProposalSoldOut: soldOutDirty ? prevDraft.hasProposalSoldOut : false,
    };
  }

  const orderWasDirty = haveOrderIdsChanged(prevMenu, sanitizeOrderIds(prevMenu, currentOrderIds));
  const nextOrderIds = orderWasDirty
    ? sanitizeOrderIds(nextMenu, currentOrderIds)
    : nextMenu.items.map((item) => item.id);

  return { drafts: nextDrafts, orderIds: nextOrderIds };
}

/** Apply a stock refresh to fields the seller has left untouched. */
export function rebaseMenuDrafts(
  previous: ShopMenu,
  next: ShopMenu,
  current: MenuDraftMap,
): MenuDraftMap {
  return reconcileDrafts(previous, next, current, []).drafts;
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

/** Evaluates all item drafts against the published menu to build a MenuProposal or CatalogUpdateInput. */
export function evaluateDrafts(
  menu: ShopMenu,
  drafts: MenuDraftMap,
  draftOrderIds?: string[],
): DraftEvaluation {
  const fieldErrors: Record<string, ItemFieldErrors> = {};
  const proposalChanges: MenuChange[] = [];
  const catalogChanges: MenuChange[] = [];
  const changedItems: ChangedItemSummary[] = [];
  let hasErrors = false;
  let hasMetadataChanges = false;

  const sanitizedOrder = sanitizeOrderIds(menu, draftOrderIds);
  const orderChanged = haveOrderIdsChanged(menu, sanitizedOrder);
  if (orderChanged) {
    hasMetadataChanges = true;
  }

  for (const item of menu.items) {
    const draft = drafts[item.id] ?? createItemDraft(item);
    const errors: ItemFieldErrors = {};

    const parsedPrice = parseRupeesToPaise(draft.priceInput);
    if (parsedPrice === null) {
      errors.price = `Enter ₹${(MIN_PRICE_PAISE / 100).toFixed(0)}–₹${(MAX_PRICE_PAISE / 100).toLocaleString("en-IN")} (max 2 decimals).`;
      hasErrors = true;
    }

    const parsedCost = parseOptionalCostPaise(draft.costPriceInput);
    if (!parsedCost.ok) {
      errors.costPrice = `Enter ₹0–₹${(MAX_PRICE_PAISE / 100).toLocaleString("en-IN")} or leave blank.`;
      hasErrors = true;
    }

    const parsedStock = parseStockInput(draft.stockInput);
    if (parsedStock === null) {
      errors.stock = `Enter a whole number from 0 to ${MAX_STOCK.toLocaleString("en-IN")}.`;
      hasErrors = true;
    }

    const trimmedName = draft.nameInput.trim();
    if (trimmedName.length === 0 || trimmedName.length > MAX_ITEM_NAME) {
      errors.name = `Enter a dish name of 1–${MAX_ITEM_NAME} characters.`;
      hasErrors = true;
    }

    const trimmedDescription = draft.descriptionInput.trim();
    if (trimmedDescription.length > MAX_ITEM_DESCRIPTION) {
      errors.description = `Keep description under ${MAX_ITEM_DESCRIPTION} characters.`;
      hasErrors = true;
    }

    const trimmedCategory = draft.categoryInput.trim();
    if (trimmedCategory.length > MAX_CATEGORY) {
      errors.category = `Keep category under ${MAX_CATEGORY} characters.`;
      hasErrors = true;
    }

    const trimmedImageUrl = draft.imageUrlInput.trim();
    if (!isSafeImageUrl(trimmedImageUrl)) {
      errors.imageUrl = "Use an https:// image URL or upload a photo under 250 KB.";
      hasErrors = true;
    }

    if (
      errors.price ||
      errors.costPrice ||
      errors.stock ||
      errors.name ||
      errors.description ||
      errors.category ||
      errors.imageUrl
    ) {
      fieldErrors[item.id] = errors;
    }

    const proposalChange: MenuChange = { itemId: item.id };
    const catalogChange: MenuChange = { itemId: item.id };
    const details: string[] = [];
    let itemProposalCount = 0;
    let itemCatalogCount = 0;

    if (trimmedName.length > 0 && trimmedName.length <= MAX_ITEM_NAME && trimmedName !== item.name) {
      catalogChange.name = trimmedName;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(`Name → “${trimmedName}”`);
    }

    if (
      trimmedDescription.length <= MAX_ITEM_DESCRIPTION &&
      trimmedDescription !== item.description
    ) {
      catalogChange.description = trimmedDescription;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push("Description updated");
    }

    const baseCategory = item.category ?? "";
    if (trimmedCategory.length <= MAX_CATEGORY && trimmedCategory !== baseCategory) {
      catalogChange.category = trimmedCategory;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(trimmedCategory ? `Category → ${trimmedCategory}` : "Category cleared");
    }

    const baseDietary: DietaryTag = item.dietary ?? "veg";
    if (draft.dietary !== baseDietary) {
      catalogChange.dietary = draft.dietary;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(`Dietary → ${dietaryLabel(draft.dietary)}`);
    }

    const baseImageUrl = item.imageUrl ?? "";
    if (isSafeImageUrl(trimmedImageUrl) && trimmedImageUrl !== baseImageUrl) {
      catalogChange.imageUrl = trimmedImageUrl;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(trimmedImageUrl ? "Photo updated" : "Photo removed");
    }

    const baseArchived = item.archived ?? false;
    if (draft.archived !== baseArchived) {
      catalogChange.archived = draft.archived;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(draft.archived ? "Archived" : "Restored");
    }

    if (parsedPrice !== null && parsedPrice !== item.pricePaise) {
      proposalChange.pricePaise = parsedPrice;
      catalogChange.pricePaise = parsedPrice;
      itemProposalCount += 1;
      itemCatalogCount += 1;
      details.push(`Price ${formatPaise(item.pricePaise)} → ${formatPaise(parsedPrice)}`);
    }

    const baseCost = typeof item.costPricePaise === "number" ? item.costPricePaise : null;
    if (parsedCost.ok && parsedCost.value !== baseCost) {
      catalogChange.costPricePaise = parsedCost.value;
      itemCatalogCount += 1;
      hasMetadataChanges = true;
      details.push(
        parsedCost.value !== null
          ? `Cost → ${formatPaise(parsedCost.value)}`
          : "Cost cleared",
      );
    }

    if (parsedStock !== null && parsedStock !== item.stock) {
      proposalChange.stock = parsedStock;
      catalogChange.stock = parsedStock;
      itemProposalCount += 1;
      itemCatalogCount += 1;
      details.push(`Stock ${item.stock} → ${parsedStock}`);
    }

    if (draft.soldOut !== item.soldOut) {
      proposalChange.soldOut = draft.soldOut;
      catalogChange.soldOut = draft.soldOut;
      itemProposalCount += 1;
      itemCatalogCount += 1;
      details.push(draft.soldOut ? "Available → Sold out" : "Sold out → Available");
    }

    if (itemProposalCount > 0) {
      proposalChanges.push(proposalChange);
    }
    if (itemCatalogCount > 0) {
      catalogChanges.push(catalogChange);
    }
    if (details.length > 0) {
      changedItems.push({
        itemId: item.id,
        itemName: trimmedName || item.name,
        details,
      });
    }
  }

  if (orderChanged) {
    changedItems.push({
      itemId: "__reorder__",
      itemName: "Catalog order",
      details: ["Menu item order updated"],
    });
  }

  const maxChanges = hasMetadataChanges ? MAX_CATALOG_CHANGES : MAX_PROPOSAL_CHANGES;
  const activeCount = hasMetadataChanges ? catalogChanges.length : proposalChanges.length;
  const tooManyChanges = activeCount > maxChanges;

  const canPublishProposal =
    !hasErrors && !hasMetadataChanges && !tooManyChanges && proposalChanges.length > 0;
  const canPublishCatalog =
    !hasErrors &&
    hasMetadataChanges &&
    !tooManyChanges &&
    (catalogChanges.length > 0 || orderChanged);

  return {
    proposal: canPublishProposal ? { revision: menu.revision, changes: proposalChanges } : null,
    catalogUpdate: canPublishCatalog
      ? {
          revision: menu.revision,
          changes: catalogChanges,
          ...(orderChanged ? { reorderIds: sanitizedOrder } : {}),
        }
      : null,
    hasMetadataChanges,
    orderChanged,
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
      costPricePaise:
        change.costPricePaise !== undefined
          ? change.costPricePaise
          : item.costPricePaise,
      minMarginBps:
        change.minMarginBps !== undefined
          ? change.minMarginBps
          : item.minMarginBps,
      stock: change.stock ?? item.stock,
      lastRestockedAt:
        change.stock !== undefined && change.stock > item.stock
          ? new Date().toISOString()
          : item.lastRestockedAt,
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
 * Fixture-mode simulation of PATCH /api/seller/[shopSlug]/catalog.
 */
export function applyCatalogUpdateToMenuFixture(
  menu: ShopMenu,
  update: CatalogUpdateInput,
): { ok: true; menu: ShopMenu } | { ok: false; error: "stale_revision" | "unknown_item" } {
  if (update.revision !== menu.revision) {
    return { ok: false, error: "stale_revision" };
  }

  const knownIds = new Set(menu.items.map((item) => item.id));
  for (const change of update.changes) {
    if (!knownIds.has(change.itemId)) return { ok: false, error: "unknown_item" };
  }
  if (update.reorderIds) {
    for (const id of update.reorderIds) {
      if (!knownIds.has(id)) return { ok: false, error: "unknown_item" };
    }
  }

  const changeById = new Map(update.changes.map((c) => [c.itemId, c]));
  let items = menu.items.map((item) => {
    const change = changeById.get(item.id);
    if (!change) return item;
    return {
      ...item,
      name: change.name ?? item.name,
      description: change.description ?? item.description,
      pricePaise: change.pricePaise ?? item.pricePaise,
      costPricePaise:
        change.costPricePaise !== undefined
          ? change.costPricePaise
          : item.costPricePaise,
      minMarginBps:
        change.minMarginBps !== undefined
          ? change.minMarginBps
          : item.minMarginBps,
      stock: change.stock ?? item.stock,
      lastRestockedAt:
        change.stock !== undefined && change.stock > item.stock
          ? new Date().toISOString()
          : item.lastRestockedAt,
      soldOut: change.soldOut ?? item.soldOut,
      category: change.category !== undefined ? change.category : item.category,
      dietary: change.dietary ?? item.dietary,
      imageUrl: change.imageUrl !== undefined ? change.imageUrl : item.imageUrl,
      archived: change.archived !== undefined ? change.archived : item.archived,
      position: change.position !== undefined ? change.position : item.position,
    };
  });

  if (update.reorderIds && update.reorderIds.length > 0) {
    const byId = new Map(items.map((item) => [item.id, item]));
    const reordered: ShopItem[] = [];
    const seen = new Set<string>();
    for (const id of update.reorderIds) {
      const item = byId.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        reordered.push(item);
      }
    }
    for (const item of items) {
      if (!seen.has(item.id)) {
        reordered.push(item);
      }
    }
    items = reordered.map((item, index) => ({ ...item, position: index }));
  }

  const categories = Array.from(
    new Set(
      items
        .filter((item) => !item.archived && item.category && item.category.trim().length > 0)
        .map((item) => item.category!.trim()),
    ),
  );

  return {
    ok: true,
    menu: {
      ...menu,
      revision: menu.revision + 1,
      categories,
      items,
    },
  };
}

/** Fixture-mode simulation of adding a product (returns new ShopMenu). */
export function addProductToMenuFixture(
  menu: ShopMenu,
  input: NewProductInput,
): ShopMenu {
  const baseSlug = normalizeShopSlug(input.name) || "item";
  const existingIds = new Set(menu.items.map((item) => item.id));
  let itemId = baseSlug;
  let counter = 2;
  while (existingIds.has(itemId)) {
    itemId = `${baseSlug.slice(0, 35)}-${counter}`;
    counter += 1;
  }

  const nextItem: ShopItem = {
    id: itemId,
    name: input.name.trim(),
    description: input.description.trim(),
    pricePaise: input.pricePaise,
    ...(typeof input.costPricePaise === "number"
      ? { costPricePaise: input.costPricePaise }
      : {}),
    stock: input.stock,
    soldOut: input.stock === 0,
    category: input.category?.trim() ?? "",
    dietary: input.dietary ?? "veg",
    imageUrl: input.imageUrl?.trim() ?? "",
    archived: false,
    position: menu.items.length,
    createdAt: new Date().toISOString(),
    ...(input.stock > 0 ? { lastRestockedAt: new Date().toISOString() } : {}),
  };

  const items = [...menu.items, nextItem];
  const categories = Array.from(
    new Set(
      items
        .filter((item) => !item.archived && item.category && item.category.trim().length > 0)
        .map((item) => item.category!.trim()),
    ),
  );

  return {
    ...menu,
    revision: menu.revision + 1,
    categories,
    items,
  };
}

/** Fixture-mode simulation of applying a MenuTemplate. */
export function applyTemplateToMenuFixture(
  menu: ShopMenu,
  template: MenuTemplate,
): ShopMenu {
  const byId = new Map(template.itemsSnapshot.map((entry) => [entry.itemId, entry]));
  const items = menu.items.map((item) => {
    const snap = byId.get(item.id);
    if (!snap) return item;
    return {
      ...item,
      pricePaise: snap.pricePaise,
      stock: snap.stock,
      soldOut: snap.soldOut,
    };
  });
  return {
    ...menu,
    revision: menu.revision + 1,
    items,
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
    // Only a pending order can be rejected; an accepted one cannot be undone.
    if (currentOrder.status === "rejected") {
      return { ok: true, shop, order: currentOrder };
    }
    if (currentOrder.status !== "pending") {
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

  if (patch.action === "ready_for_pickup" || patch.action === "complete") {
    const target: SellerOrder["status"] =
      patch.action === "complete" ? "completed" : "ready_for_pickup";
    if (currentOrder.status === target) {
      return { ok: true, shop, order: currentOrder };
    }
    const allowedFrom =
      target === "completed" ? "ready_for_pickup" : "confirmed";
    if (currentOrder.status !== allowedFrom) {
      return { ok: false, code: "invalid_state" };
    }
    const updatedOrder: SellerOrder = { ...currentOrder, status: target };
    const nextOrders = shop.orders.map((o, idx) => (idx === orderIndex ? updatedOrder : o));
    // Fulfilment progress never moves stock or the menu revision.
    return {
      ok: true,
      shop: { ...shop, orders: nextOrders },
      order: updatedOrder,
    };
  }

  // action === "confirm"
  if (currentOrder.status === "confirmed") {
    // Idempotent confirm in DB returns the order without decrementing again.
    return { ok: true, shop, order: currentOrder };
  }
  if (currentOrder.status !== "pending") {
    // rejected, ready_for_pickup or completed: stock must never move twice.
    return { ok: false, code: "invalid_state" };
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
      ...shop,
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
