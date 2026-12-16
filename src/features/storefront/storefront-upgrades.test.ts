import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ShopItem, ShopMenu } from "@/lib/contracts";

import { parseShopMenu } from "./storefrontApi";
import {
  deriveMenuCategories,
  filterMenuItems,
  initialStorefrontState,
  matchLinesToMenu,
  storefrontReducer,
} from "./storefrontState";

const sampleItems: ShopItem[] = [
  {
    id: "lemon-rice",
    name: "Lemon Rice",
    description: "Tangy rice with peanuts",
    pricePaise: 6000,
    stock: 5,
    soldOut: false,
    category: "Rice",
    dietary: "veg",
  },
  {
    id: "egg-bhurji",
    name: "Egg Bhurji",
    description: "Spiced scrambled eggs",
    pricePaise: 7000,
    stock: 3,
    soldOut: false,
    category: "Mains",
    dietary: "egg",
  },
  {
    id: "chicken-curry",
    name: "Chicken Curry",
    description: "Homestyle gravy",
    pricePaise: 12000,
    stock: 0,
    soldOut: true,
    category: "Mains",
    dietary: "non_veg",
  },
];

describe("storefront menu parsing & filtering upgrades", () => {
  it("parses optional shop status, hours, categories, dietary, and safe imageUrl", () => {
    const parsed = parseShopMenu({
      slug: "meenas-tiffin",
      name: "Meena's Tiffin",
      revision: 4,
      isOpen: false,
      pausedReason: "Lunch prep break",
      orderHours: "7:30 AM - 10:30 AM",
      categories: ["Rice", "Mains"],
      items: [
        {
          ...sampleItems[0],
          imageUrl: "https://example.com/lemon-rice.jpg",
          position: 0,
        },
      ],
    });

    assert.ok(parsed);
    assert.equal(parsed.isOpen, false);
    assert.equal(parsed.pausedReason, "Lunch prep break");
    assert.equal(parsed.orderHours, "7:30 AM - 10:30 AM");
    assert.deepEqual(parsed.categories, ["Rice", "Mains"]);
    assert.equal(parsed.items[0]?.dietary, "veg");
    assert.equal(
      parsed.items[0]?.imageUrl,
      "https://example.com/lemon-rice.jpg",
    );
  });

  it("drops unsafe imageUrl schemes while preserving the menu item", () => {
    const parsed = parseShopMenu({
      slug: "meenas-tiffin",
      name: "Meena's Tiffin",
      revision: 4,
      items: [
        {
          ...sampleItems[0],
          imageUrl: "javascript:alert(1)",
        },
      ],
    });
    assert.ok(parsed);
    assert.equal(parsed.items[0]?.imageUrl, undefined);
  });

  it("derives ordered unique categories and filters by search, category, and dietary", () => {
    const menu: ShopMenu = {
      slug: "meenas-tiffin",
      name: "Meena's Tiffin",
      revision: 1,
      categories: ["Tiffin", "Rice"],
      items: sampleItems,
    };

    assert.deepEqual(deriveMenuCategories(menu), ["Tiffin", "Rice", "Mains"]);
    assert.equal(
      filterMenuItems(sampleItems, {
        query: "peanut",
        category: "all",
        dietary: "all",
      }).length,
      1,
    );
    assert.equal(
      filterMenuItems(sampleItems, {
        query: "",
        category: "Mains",
        dietary: "egg",
      })[0]?.id,
      "egg-bhurji",
    );
  });

  it("matches and restores repeatOrder lines within live stock", () => {
    const matched = matchLinesToMenu(
      [
        { itemId: "lemon-rice", quantity: 8 },
        { itemId: "chicken-curry", quantity: 1 },
      ],
      sampleItems,
    );
    assert.deepEqual(matched.cart, [{ itemId: "lemon-rice", quantity: 5 }]);
    assert.deepEqual(matched.adjustedNames, ["Lemon Rice"]);
    assert.deepEqual(matched.skippedNames, ["Chicken Curry"]);

    const next = storefrontReducer(initialStorefrontState, {
      type: "repeatOrder",
      lines: [
        { itemId: "lemon-rice", quantity: 2 },
        { itemId: "chicken-curry", quantity: 1 },
      ],
      items: sampleItems,
    });
    assert.deepEqual(next.cart, [{ itemId: "lemon-rice", quantity: 2 }]);
    assert.match(next.notice ?? "", /unavailable or trimmed/);
  });
});
