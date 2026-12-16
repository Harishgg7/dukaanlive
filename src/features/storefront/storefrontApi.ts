import type { ShopItem, ShopMenu } from "@/lib/contracts";
import { isDietaryTag, isSafeImageUrl } from "@/lib/validation";

/**
 * Live public menu access. There is deliberately no fixture fallback: if the
 * shop cannot answer, the buyer sees a retryable error instead of a menu
 * that may no longer be true.
 */
export type MenuFetchResult =
  | { kind: "ok"; menu: ShopMenu }
  | { kind: "not-found" }
  | { kind: "error"; message: string };

const RETRY_MESSAGE =
  "We couldn't load this menu just now. Please try again in a moment.";
const OFFLINE_MESSAGE =
  "We couldn't reach this shop. Check your connection and try again.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isIntAtLeast(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min;
}

function parseItem(value: unknown): ShopItem | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.name)) return null;
  if (typeof value.description !== "string") return null;
  if (!isIntAtLeast(value.pricePaise, 0) || !isIntAtLeast(value.stock, 0)) {
    return null;
  }
  if (typeof value.soldOut !== "boolean") return null;

  const item: ShopItem = {
    id: value.id,
    name: value.name,
    description: value.description,
    pricePaise: value.pricePaise,
    stock: value.stock,
    soldOut: value.soldOut,
  };

  if (typeof value.category === "string") {
    item.category = value.category;
  }
  if (isDietaryTag(value.dietary)) {
    item.dietary = value.dietary;
  }
  if (typeof value.imageUrl === "string") {
    const trimmedUrl = value.imageUrl.trim();
    if (isSafeImageUrl(trimmedUrl)) {
      item.imageUrl = trimmedUrl;
    }
  }
  if (typeof value.archived === "boolean") {
    item.archived = value.archived;
  }
  if (typeof value.position === "number" && Number.isInteger(value.position)) {
    item.position = value.position;
  }

  return item;
}

/** Strict read of the public `ShopMenu` wire shape. */
export function parseShopMenu(value: unknown): ShopMenu | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.slug) || !isNonEmptyString(value.name)) {
    return null;
  }
  if (!isIntAtLeast(value.revision, 1) || !Array.isArray(value.items)) {
    return null;
  }

  const items: ShopItem[] = [];
  const seen = new Set<string>();
  for (const rawItem of value.items) {
    const item = parseItem(rawItem);
    if (!item || seen.has(item.id)) return null;
    seen.add(item.id);
    items.push(item);
  }

  const menu: ShopMenu = {
    slug: value.slug,
    name: value.name,
    revision: value.revision,
    items,
  };

  if (typeof value.isOpen === "boolean") {
    menu.isOpen = value.isOpen;
  }
  if (typeof value.pausedReason === "string") {
    menu.pausedReason = value.pausedReason;
  }
  if (typeof value.orderHours === "string") {
    menu.orderHours = value.orderHours;
  }
  if (Array.isArray(value.categories)) {
    menu.categories = value.categories.filter(
      (entry): entry is string => typeof entry === "string",
    );
  }

  return menu;
}

export async function fetchShopMenu(
  shopSlug: string,
  signal?: AbortSignal,
): Promise<MenuFetchResult> {
  let response: Response;
  try {
    response = await fetch(`/api/shops/${encodeURIComponent(shopSlug)}`, {
      cache: "no-store",
      headers: { accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { kind: "error", message: OFFLINE_MESSAGE };
  }

  if (response.status === 404) return { kind: "not-found" };
  if (!response.ok) {
    return {
      kind: "error",
      message:
        response.status === 503
          ? "This shop's menu is temporarily unavailable. Please try again shortly."
          : RETRY_MESSAGE,
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { kind: "error", message: RETRY_MESSAGE };
  }

  const menu = parseShopMenu(payload);
  if (!menu) return { kind: "error", message: RETRY_MESSAGE };

  return { kind: "ok", menu };
}
