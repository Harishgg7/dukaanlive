import type { CartLine, OrderReceipt } from "@/lib/contracts";
import { isSafeImageUrl } from "@/lib/validation";

export type SavedLastOrderLine = {
  itemId: string;
  name: string;
  quantity: number;
};

export type SavedLastOrder = {
  shopSlug: string;
  orderId: string;
  totalPaise: number;
  savedAt: string;
  lines: SavedLastOrderLine[];
};

export type BuyerProfile = {
  buyerName: string;
  flatNumber: string;
  buyerPhone: string;
};

const LAST_ORDER_PREFIX = "dukaanlive:last-order:";
const LEGACY_PROFILE_KEY = "dukaanlive:buyer-profile";
const BUYER_PROFILE_PREFIX = "dukaanlive:consented-buyer-profile:";

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getLastOrderStorageKey(shopSlug: string): string {
  return `${LAST_ORDER_PREFIX}${shopSlug}`;
}

export function saveLastOrder(shopSlug: string, receipt: OrderReceipt): void {
  const storage = getStorage();
  if (!storage || !shopSlug) return;

  const payload: SavedLastOrder = {
    shopSlug,
    orderId: receipt.orderId,
    totalPaise: receipt.totalPaise,
    savedAt: new Date().toISOString(),
    lines: receipt.lines.map((line) => ({
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
    })),
  };

  try {
    storage.setItem(getLastOrderStorageKey(shopSlug), JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function loadLastOrder(shopSlug: string): SavedLastOrder | null {
  const storage = getStorage();
  if (!storage || !shopSlug) return null;

  try {
    const raw = storage.getItem(getLastOrderStorageKey(shopSlug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const rec = parsed as Record<string, unknown>;
    if (rec.shopSlug !== shopSlug || !Array.isArray(rec.lines)) return null;

    const lines: SavedLastOrderLine[] = [];
    for (const entry of rec.lines) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        continue;
      }
      const line = entry as Record<string, unknown>;
      if (
        typeof line.itemId === "string" &&
        line.itemId.trim().length > 0 &&
        typeof line.name === "string" &&
        line.name.trim().length > 0 &&
        typeof line.quantity === "number" &&
        Number.isInteger(line.quantity) &&
        line.quantity > 0
      ) {
        lines.push({
          itemId: line.itemId,
          name: line.name,
          quantity: line.quantity,
        });
      }
    }

    if (lines.length === 0) return null;

    return {
      shopSlug,
      orderId: typeof rec.orderId === "string" ? rec.orderId : "",
      totalPaise:
        typeof rec.totalPaise === "number" && Number.isFinite(rec.totalPaise)
          ? rec.totalPaise
          : 0,
      savedAt: typeof rec.savedAt === "string" ? rec.savedAt : "",
      lines,
    };
  } catch {
    return null;
  }
}

export function saveBuyerProfile(shopSlug: string, profile: BuyerProfile): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const cleaned: BuyerProfile = {
      buyerName: profile.buyerName.trim(),
      flatNumber: profile.flatNumber.trim(),
      buyerPhone: profile.buyerPhone.trim(),
    };
    storage.setItem(BUYER_PROFILE_PREFIX + shopSlug, JSON.stringify(cleaned));
  } catch {
    // Ignore storage errors.
  }
}

export function loadBuyerProfile(shopSlug: string): BuyerProfile | null {
  const storage = getStorage();
  if (!storage) return null;

  try {
    // Older versions saved details before asking for consent.
    storage.removeItem(LEGACY_PROFILE_KEY);
    const raw = storage.getItem(BUYER_PROFILE_PREFIX + shopSlug);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const rec = parsed as Record<string, unknown>;
    return {
      buyerName: typeof rec.buyerName === "string" ? rec.buyerName : "",
      flatNumber: typeof rec.flatNumber === "string" ? rec.flatNumber : "",
      buyerPhone: typeof rec.buyerPhone === "string" ? rec.buyerPhone : "",
    };
  } catch {
    return null;
  }
}

export function clearBuyerProfile(shopSlug: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(LEGACY_PROFILE_KEY);
    storage.removeItem(BUYER_PROFILE_PREFIX + shopSlug);
  } catch {
    // Storage is unavailable.
  }
}

export function toSafeCartLines(lines: SavedLastOrderLine[]): CartLine[] {
  return lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity }));
}

export function hasRenderableImageUrl(imageUrl?: string): imageUrl is string {
  if (!imageUrl) return false;
  const trimmed = imageUrl.trim();
  return trimmed.length > 0 && isSafeImageUrl(trimmed);
}
