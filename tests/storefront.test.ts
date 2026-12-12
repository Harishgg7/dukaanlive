import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ShopItem } from "../src/lib/contracts";
import {
  MAX_LINE_QUANTITY,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
} from "../src/lib/validation";
import {
  fetchShopMenu,
  parseShopMenu,
} from "../src/features/storefront/storefrontApi";
import {
  cartCount,
  cartSubtotalPaise,
  initialStorefrontState,
  itemLimit,
  quantityOf,
  storefrontReducer,
  type StorefrontState,
} from "../src/features/storefront/storefrontState";

function dish(
  overrides: Partial<ShopItem> & Pick<ShopItem, "id" | "name">,
): ShopItem {
  return {
    description: "",
    pricePaise: 5000,
    stock: 8,
    soldOut: false,
    ...overrides,
  };
}

function addTimes(
  state: StorefrontState,
  item: ShopItem,
  times: number,
): StorefrontState {
  let next = state;
  for (let index = 0; index < times; index += 1) {
    next = storefrontReducer(next, { type: "add", item });
  }
  return next;
}

function emptyState(): StorefrontState {
  return { ...initialStorefrontState, cart: [], notice: null, priceChangedIds: [] };
}

describe("storefront cart rules", () => {
  it("caps a line at live stock and at the shared per-line limit", () => {
    const lemonRice = dish({
      id: "lemon-rice",
      name: "Lemon Rice",
      pricePaise: 6000,
      stock: 8,
    });
    let state = addTimes(emptyState(), lemonRice, 12);

    assert.equal(quantityOf(state.cart, "lemon-rice"), 8);
    assert.match(state.notice ?? "", /Only 8 portions of Lemon Rice left today/);

    const dosa = dish({ id: "dosa", name: "Dosa", stock: 50 });
    state = addTimes(emptyState(), dosa, 20);

    assert.equal(quantityOf(state.cart, "dosa"), MAX_LINE_QUANTITY);
    assert.match(state.notice ?? "", /up to 10 of Dosa/);
  });

  it("never lets rapid increments pass the total order quantity", () => {
    let state = emptyState();
    state = addTimes(state, dish({ id: "lemon-rice", name: "Lemon Rice", stock: 50 }), 10);
    state = addTimes(state, dish({ id: "dosa", name: "Dosa", stock: 50 }), 10);

    assert.equal(cartCount(state.cart), MAX_ORDER_QUANTITY);

    state = addTimes(state, dish({ id: "idli", name: "Idli", stock: 50 }), 5);

    assert.equal(cartCount(state.cart), MAX_ORDER_QUANTITY);
    assert.equal(quantityOf(state.cart, "idli"), 0);
    assert.match(state.notice ?? "", /limited to 20 portions/);
  });

  it("caps the number of distinct lines at the shared order limit", () => {
    let state = emptyState();
    for (let index = 0; index < MAX_ORDER_LINES; index += 1) {
      state = addTimes(
        state,
        dish({ id: `dish-${index}`, name: `Dish ${index}`, stock: 5 }),
        1,
      );
    }

    assert.equal(state.cart.length, MAX_ORDER_LINES);

    state = addTimes(state, dish({ id: "one-more", name: "One More", stock: 5 }), 1);

    assert.equal(state.cart.length, MAX_ORDER_LINES);
    assert.equal(quantityOf(state.cart, "one-more"), 0);
    assert.match(state.notice ?? "", /10 different dishes/);
  });

  it("decrements and removes a line at zero", () => {
    const idli = dish({ id: "idli", name: "Idli", stock: 5 });
    let state = addTimes(emptyState(), idli, 2);

    state = storefrontReducer(state, { type: "remove", item: idli });
    assert.equal(quantityOf(state.cart, "idli"), 1);

    state = storefrontReducer(state, { type: "remove", item: idli });
    assert.deepEqual(state.cart, []);

    state = storefrontReducer(state, { type: "remove", item: idli });
    assert.deepEqual(state.cart, []);
  });

  it("treats sold-out and zero-stock dishes as unavailable", () => {
    assert.equal(itemLimit(dish({ id: "a", name: "A", soldOut: true })), 0);
    assert.equal(itemLimit(dish({ id: "b", name: "B", stock: 0 })), 0);
    assert.equal(itemLimit(dish({ id: "c", name: "C", stock: 12 })), MAX_LINE_QUANTITY);

    const state = addTimes(
      emptyState(),
      dish({ id: "dosa", name: "Dosa", soldOut: true }),
      1,
    );
    assert.deepEqual(state.cart, []);
    assert.match(state.notice ?? "", /Dosa is sold out/);
  });
});

describe("storefront cart reconciliation", () => {
  it("drops removed and sold-out dishes, trims stock and reports price changes", () => {
    const previousItems = [
      dish({ id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 8 }),
      dish({ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6 }),
      dish({ id: "idli", name: "Idli", pricePaise: 4000, stock: 4 }),
    ];
    const nextItems = [
      dish({ id: "lemon-rice", name: "Lemon Rice", pricePaise: 6500, stock: 2 }),
      dish({ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6, soldOut: true }),
    ];
    const state = storefrontReducer(
      {
        cart: [
          { itemId: "lemon-rice", quantity: 5 },
          { itemId: "dosa", quantity: 2 },
          { itemId: "idli", quantity: 1 },
        ],
        notice: null,
        priceChangedIds: [],
      },
      { type: "menuLoaded", items: nextItems, previousItems },
    );

    assert.deepEqual(state.cart, [{ itemId: "lemon-rice", quantity: 2 }]);
    assert.deepEqual(state.priceChangedIds, ["lemon-rice"]);
    assert.match(state.notice ?? "", /^Menu updated\./);
    assert.match(state.notice ?? "", /Dosa and Idli are no longer available/);
    assert.match(state.notice ?? "", /Adjusted Lemon Rice/);
    assert.match(state.notice ?? "", /Lemon Rice is now ₹65\.00/);
    assert.equal(cartSubtotalPaise(state.cart, nextItems), 13000);
  });

  it("leaves an unchanged cart alone and clears the old notice", () => {
    const menu = [dish({ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6 })];
    const state = storefrontReducer(
      {
        cart: [{ itemId: "dosa", quantity: 2 }],
        notice: "old notice",
        priceChangedIds: ["dosa"],
      },
      { type: "menuLoaded", items: menu, previousItems: menu },
    );

    assert.deepEqual(state.cart, [{ itemId: "dosa", quantity: 2 }]);
    assert.equal(state.notice, null);
    assert.deepEqual(state.priceChangedIds, []);
  });

  it("removes a cart line whose dish disappeared from the live menu", () => {
    const state = storefrontReducer(
      {
        cart: [{ itemId: "ghost-item", quantity: 1 }],
        notice: null,
        priceChangedIds: [],
      },
      { type: "menuLoaded", items: [], previousItems: [] },
    );

    assert.deepEqual(state.cart, []);
    assert.match(state.notice ?? "", /ghost item is no longer available/);
  });

  it("clears the cart and notices only when checkout completes", () => {
    const state = storefrontReducer(
      {
        cart: [{ itemId: "dosa", quantity: 1 }],
        notice: "Menu updated.",
        priceChangedIds: ["dosa"],
      },
      { type: "clear" },
    );

    assert.deepEqual(state, initialStorefrontState);
  });
});

describe("storefront live menu parsing", () => {
  const payload = {
    slug: "meenas-tiffin",
    name: "Meena's Tiffin",
    revision: 3,
    items: [
      {
        id: "lemon-rice",
        name: "Lemon Rice",
        description: "Tangy lemon rice with peanuts and curry leaves.",
        pricePaise: 6000,
        stock: 8,
        soldOut: false,
      },
    ],
  };

  it("accepts a valid ShopMenu payload without inventing fields", () => {
    assert.deepEqual(parseShopMenu(payload), payload);
  });

  it("rejects malformed payloads instead of falling back to fixtures", () => {
    assert.equal(parseShopMenu(null), null);
    assert.equal(parseShopMenu({ ...payload, items: null }), null);
    assert.equal(parseShopMenu({ ...payload, revision: 0 }), null);
    assert.equal(
      parseShopMenu({
        ...payload,
        items: [{ ...payload.items[0], soldOut: "no" }],
      }),
      null,
    );
    assert.equal(
      parseShopMenu({
        ...payload,
        items: [{ ...payload.items[0], stock: -1 }],
      }),
      null,
    );
    assert.equal(
      parseShopMenu({
        ...payload,
        items: [payload.items[0], payload.items[0]],
      }),
      null,
    );
  });
});

type FetchCall = { url: string; init?: RequestInit };

async function withFetch(
  respond: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  run: (calls: FetchCall[]) => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const calls: FetchCall[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond(input, init);
  }) as typeof fetch;

  try {
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe("storefront menu request", () => {
  const payload = {
    slug: "meenas-tiffin",
    name: "Meena's Tiffin",
    revision: 3,
    items: [
      {
        id: "lemon-rice",
        name: "Lemon Rice",
        description: "Tangy lemon rice with peanuts and curry leaves.",
        pricePaise: 6000,
        stock: 8,
        soldOut: false,
      },
    ],
  };

  it("calls the public shop endpoint with no-store caching", async () => {
    await withFetch(
      async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      async (calls) => {
        const result = await fetchShopMenu("meenas-tiffin");

        assert.equal(result.kind, "ok");
        if (result.kind === "ok") {
          assert.equal(result.menu.name, "Meena's Tiffin");
          assert.equal(result.menu.items.length, 1);
        }
        assert.equal(calls[0]?.url, "/api/shops/meenas-tiffin");
        assert.equal(calls[0]?.init?.cache, "no-store");
      },
    );
  });

  it("separates an unknown shop from a retryable service error", async () => {
    await withFetch(
      async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 }),
      async () => {
        const result = await fetchShopMenu("missing-shop");
        assert.equal(result.kind, "not-found");
      },
    );

    await withFetch(
      async () =>
        new Response(JSON.stringify({ error: "supabase_unconfigured" }), {
          status: 503,
        }),
      async () => {
        const result = await fetchShopMenu("meenas-tiffin");
        assert.equal(result.kind, "error");
        if (result.kind === "error") {
          assert.match(result.message, /temporarily unavailable/);
        }
      },
    );
  });

  it("reports network and malformed responses as retryable errors", async () => {
    await withFetch(
      async () => {
        throw new TypeError("offline");
      },
      async () => {
        const result = await fetchShopMenu("meenas-tiffin");
        assert.equal(result.kind, "error");
        if (result.kind === "error") {
          assert.match(result.message, /couldn't reach this kitchen/);
        }
      },
    );

    await withFetch(
      async () => new Response(JSON.stringify({ slug: "meenas-tiffin" }), { status: 200 }),
      async () => {
        const result = await fetchShopMenu("meenas-tiffin");
        assert.equal(result.kind, "error");
      },
    );
  });

  it("propagates an abort so stale responses are ignored by the caller", async () => {
    const controller = new AbortController();
    controller.abort();

    await withFetch(
      async () => {
        throw new DOMException("Aborted", "AbortError");
      },
      async () => {
        await assert.rejects(
          () => fetchShopMenu("meenas-tiffin", controller.signal),
          /Aborted/,
        );
      },
    );
  });
});
