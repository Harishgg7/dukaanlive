import type {
  MenuChange,
  NewProductInput,
  ShopItem,
  ShopMenu,
} from "@/lib/contracts";
import {
  MAX_ITEM_NAME,
  MAX_PRICE_PAISE,
  MAX_STOCK,
  MIN_PRICE_PAISE,
} from "@/lib/validation";

export type DemoParseResult = {
  changes: MenuChange[];
  newItems: NewProductInput[];
  unmatchedClauses: string[];
};

const ALIAS_NORMALIZATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdosai\b/gi, "dosa"],
  [/\bidly\b/gi, "idli"],
  [/\broopai\b/gi, "rupees"],
  [/\brupaye\b/gi, "rupees"],
  [/\brupai\b/gi, "rupees"],
  [/\brupiya\b/gi, "rupees"],
];

const SOLD_OUT_PATTERN =
  /\b(sold\s*out|out\s*of\s*stock|khatam|khatm|finished|unavailable|band|illai|illa|mudinjiduchu|no\s*stock|stock\s*zero|0\s*left)\b/i;

const BACK_IN_STOCK_PATTERN =
  /\b(back\s*in\s*stock|available\s*again|available\s*now|restocked|chalu|aa\s*gaya)\b/i;

const STOCK_UNIT_PATTERN =
  /\b(stock|left|plate|plates|pcs|pc|pieces|piece|cup|cups|packet|packets|pack|packs|box|boxes|qty|quantity|available|bache|bacche|remaining)\b/i;

const CURRENCY_PATTERN =
  /(?:₹|rs\.?|inr|rupees?|price|rate|cost)/i;

const NEW_ITEM_PREFIX = /^(?:add|new|create)\s+/i;

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "now",
  "today",
  "aaj",
  "for",
  "at",
  "only",
  "pcs",
  "pc",
  "pack",
  "of",
  "and",
  "aur",
  "with",
]);

function normalizeText(raw: string): string {
  let out = raw.trim();
  for (const [pattern, replacement] of ALIAS_NORMALIZATIONS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function stripParens(name: string): string {
  return name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

function itemKeywords(item: ShopItem): string[] {
  const cleanName = normalizeText(stripParens(item.name)).toLowerCase();
  const idPhrase = normalizeText(item.id.replace(/-/g, " ")).toLowerCase();
  const phrases = new Set<string>();
  if (cleanName) phrases.add(cleanName);
  if (idPhrase) phrases.add(idPhrase);

  const tokens = cleanName
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

  // Add multi-word sliding windows first, then single distinctive tokens.
  for (let i = 0; i < tokens.length - 1; i += 1) {
    phrases.add(`${tokens[i]} ${tokens[i + 1]}`);
  }
  for (const token of tokens) {
    phrases.add(token);
  }

  return [...phrases].sort((a, b) => b.length - a.length);
}

type ItemMatch = {
  item: ShopItem;
  index: number;
  length: number;
};

function findItemMatchesInClause(
  clauseLower: string,
  items: ShopItem[],
): ItemMatch[] {
  const matches: ItemMatch[] = [];

  for (const item of items) {
    const keywords = itemKeywords(item);
    let best: ItemMatch | null = null;
    for (const kw of keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`\\b${escaped}\\b`, "i");
      const match = regex.exec(clauseLower);
      if (match) {
        if (!best || kw.length > best.length) {
          best = { item, index: match.index, length: match[0].length };
        }
      }
    }
    if (best) {
      matches.push(best);
    }
  }

  // Sort by appearance position; if overlapping, keep longer match.
  matches.sort((a, b) => a.index - b.index || b.length - a.length);
  const deduped: ItemMatch[] = [];
  for (const m of matches) {
    const overlaps = deduped.some(
      (prev) => m.index < prev.index + prev.length && m.index + m.length > prev.index,
    );
    if (!overlaps) {
      deduped.push(m);
    }
  }
  return deduped;
}

function splitIntoSubClauses(rawText: string, items: ShopItem[]): string[] {
  const normalized = normalizeText(rawText);
  const primaryParts = normalized
    .split(/[.;,\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const part of primaryParts) {
    const matches = findItemMatchesInClause(part.toLowerCase(), items);
    if (matches.length <= 1) {
      result.push(part);
      continue;
    }

    // Multiple items mentioned in one sentence: slice at each item boundary.
    for (let i = 0; i < matches.length; i += 1) {
      const start = i === 0 ? 0 : matches[i]!.index;
      const end = i + 1 < matches.length ? matches[i + 1]!.index : part.length;
      const slice = part.slice(start, end).replace(/^(?:and|aur|&)\s+/i, "").trim();
      if (slice) result.push(slice);
    }
  }

  return result;
}

function clampPricePaise(rupees: number): number | null {
  const paise = Math.round(rupees * 100);
  if (!Number.isFinite(paise) || paise < MIN_PRICE_PAISE || paise > MAX_PRICE_PAISE) {
    return null;
  }
  return paise;
}

function clampStock(qty: number): number | null {
  const rounded = Math.round(qty);
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > MAX_STOCK) {
    return null;
  }
  return rounded;
}

function extractNumbers(clause: string, matchedItemText: string): {
  pricePaise?: number;
  stock?: number;
} {
  // Remove the matched item name so numbers like "3 pcs" or "5kg" inside the name aren't parsed as price/stock.
  const withoutName = clause
    .replace(matchedItemText, " ")
    .replace(/\s+/g, " ")
    .trim();

  const out: { pricePaise?: number; stock?: number } = {};
  const numberRegex = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/gi;

  const found: Array<{
    value: number;
    raw: string;
    before: string;
    after: string;
  }> = [];

  let m: RegExpExecArray | null;
  while ((m = numberRegex.exec(withoutName)) !== null) {
    const value = Number(m[1]);
    if (!Number.isFinite(value)) continue;
    const start = m.index;
    const end = m.index + m[0].length;
    found.push({
      value,
      raw: m[0],
      before: withoutName.slice(Math.max(0, start - 20), start),
      after: withoutName.slice(end, Math.min(withoutName.length, end + 24)),
    });
  }

  for (const num of found) {
    const hasCurrency =
      CURRENCY_PATTERN.test(num.raw) ||
      CURRENCY_PATTERN.test(num.after) ||
      /(?:₹|rs\.?|inr|price|rate|now|at)\s*$/i.test(num.before);

    const hasStockUnit =
      STOCK_UNIT_PATTERN.test(num.after) ||
      /(?:stock|qty|quantity|only)\s*$/i.test(num.before);

    if (hasStockUnit && !hasCurrency) {
      const stock = clampStock(num.value);
      if (stock !== null) out.stock = stock;
    } else if (hasCurrency) {
      const pricePaise = clampPricePaise(num.value);
      if (pricePaise !== null) out.pricePaise = pricePaise;
    } else if (out.pricePaise === undefined && !SOLD_OUT_PATTERN.test(withoutName)) {
      // Bare number like "lemon rice 70" -> treat as price in rupees.
      const pricePaise = clampPricePaise(num.value);
      if (pricePaise !== null) out.pricePaise = pricePaise;
    }
  }

  return out;
}

function tryParseNewItem(clause: string): NewProductInput | null {
  if (!NEW_ITEM_PREFIX.test(clause)) return null;
  const stripped = clause.replace(NEW_ITEM_PREFIX, "").trim();
  const firstNumberIdx = stripped.search(/(?:₹|rs\.?|inr|\d)/i);
  if (firstNumberIdx <= 0) return null;

  const rawName = stripped.slice(0, firstNumberIdx).replace(/\b(?:at|for|is)\s*$/i, "").trim();
  const name = rawName
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, MAX_ITEM_NAME);

  if (!name) return null;

  const rest = stripped.slice(firstNumberIdx);
  const nums = extractNumbers(rest, "");
  if (nums.pricePaise === undefined) return null;

  return {
    name,
    description: "Added via voice/text quick note.",
    pricePaise: nums.pricePaise,
    stock: nums.stock ?? 10,
    category: "Specials",
    dietary: "veg",
  };
}

/**
 * Parses English, Hinglish and Tanglish menu notes locally for the offline
 * `/demo` sandbox so judges can test voice/text updates with zero credentials.
 */
export function parseDemoMenuNote(
  text: string,
  menu: ShopMenu,
): DemoParseResult {
  const clauses = splitIntoSubClauses(text, menu.items);
  const changesById = new Map<string, MenuChange>();
  const newItems: NewProductInput[] = [];
  const unmatchedClauses: string[] = [];
  let lastMatchedItem: ShopItem | null = null;

  for (const clause of clauses) {
    const matches = findItemMatchesInClause(clause.toLowerCase(), menu.items);
    let targetItem: ShopItem | null = null;
    let matchedFragment = "";

    if (matches.length > 0) {
      const match = matches[0]!;
      targetItem = match.item;
      matchedFragment = clause.slice(match.index, match.index + match.length);
      lastMatchedItem = targetItem;
    } else {
      const maybeNew = tryParseNewItem(clause);
      if (maybeNew) {
        newItems.push(maybeNew);
        lastMatchedItem = null;
        continue;
      }
      // Support follow-up clauses like "Sourdough 170 rupees, 3 left"
      if (
        lastMatchedItem &&
        (STOCK_UNIT_PATTERN.test(clause) ||
          CURRENCY_PATTERN.test(clause) ||
          SOLD_OUT_PATTERN.test(clause) ||
          BACK_IN_STOCK_PATTERN.test(clause))
      ) {
        targetItem = lastMatchedItem;
      } else {
        unmatchedClauses.push(clause);
        continue;
      }
    }

    const nums = extractNumbers(clause, matchedFragment);
    const existing = changesById.get(targetItem.id) ?? { itemId: targetItem.id };
    let touched = false;

    if (nums.pricePaise !== undefined) {
      existing.pricePaise = nums.pricePaise;
      touched = true;
    }

    if (nums.stock !== undefined) {
      existing.stock = nums.stock;
      existing.soldOut = nums.stock === 0;
      touched = true;
    }

    if (SOLD_OUT_PATTERN.test(clause)) {
      existing.soldOut = true;
      touched = true;
    } else if (BACK_IN_STOCK_PATTERN.test(clause)) {
      existing.soldOut = false;
      if (existing.stock === undefined && targetItem.stock === 0) {
        existing.stock = 10;
      }
      touched = true;
    }

    if (touched) {
      changesById.set(targetItem.id, existing);
    } else {
      unmatchedClauses.push(clause);
    }
  }

  return {
    changes: [...changesById.values()],
    newItems,
    unmatchedClauses,
  };
}
