/**
 * Fictional, reusable fixtures for UI development and tests.
 *
 * CLIENT-SAFE: no credentials, no network, no Node built-ins. Teammates can
 * render storefront, checkout and dashboard screens against this data before
 * Supabase or Adaption are configured.
 *
 * Everything below is fictional: the shop, the residents and the phone number
 * (a NANP reserved-for-fiction number) do not refer to real people.
 */

import type {
  MenuProposal,
  OrderRequest,
  SellerOrder,
  SellerShop,
  ShopMenu,
} from "./contracts";

export const FIXTURE_SHOP_SLUG = "meenas-tiffin";
export const FIXTURE_SHOP_NAME = "Meena's Tiffin";
/** +1 202-555-0142 is reserved for fictional use. */
export const FIXTURE_SHOP_PHONE = "+12025550142";

/** Mirrors supabase/seed.sql so UI work can swap fixtures for the live API. */
export const FIXTURE_MENU: ShopMenu = {
  slug: FIXTURE_SHOP_SLUG,
  name: FIXTURE_SHOP_NAME,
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
    {
      id: "dosa",
      name: "Dosa",
      description: "Crisp dosa served with coconut chutney.",
      pricePaise: 5000,
      stock: 6,
      soldOut: false,
    },
  ],
};

/**
 * Illustrative order history. Current stock is whatever the seller last
 * published, so it does not need to equal a replay of these orders.
 */
export const FIXTURE_ORDERS: SellerOrder[] = [
  {
    orderId: "11111111-1111-4111-8111-111111111111",
    totalPaise: 17000,
    lines: [
      {
        itemId: "lemon-rice",
        name: "Lemon Rice",
        quantity: 2,
        unitPricePaise: 6000,
      },
      { itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 5000 },
    ],
    status: "pending",
    paymentMethod: "cod",
    paymentStatus: "unpaid",
    buyerName: "Aarti Sharma",
    flatNumber: "B-402",
    createdAt: "2026-02-10T05:30:00.000Z",
  },
  {
    orderId: "22222222-2222-4222-8222-222222222222",
    totalPaise: 5000,
    lines: [{ itemId: "dosa", name: "Dosa", quantity: 1, unitPricePaise: 5000 }],
    status: "confirmed",
    paymentMethod: "upi",
    paymentStatus: "paid",
    buyerName: "Rahul Verma",
    flatNumber: "A-101",
    createdAt: "2026-02-10T04:15:00.000Z",
  },
  {
    orderId: "33333333-3333-4333-8333-333333333333",
    totalPaise: 6000,
    lines: [
      {
        itemId: "lemon-rice",
        name: "Lemon Rice",
        quantity: 1,
        unitPricePaise: 6000,
      },
    ],
    status: "rejected",
    paymentMethod: "cod",
    paymentStatus: "unpaid",
    buyerName: "Farah Khan",
    flatNumber: "C-203",
    createdAt: "2026-02-09T12:45:00.000Z",
  },
];

export const FIXTURE_SELLER_SHOP: SellerShop = {
  menu: FIXTURE_MENU,
  orders: FIXTURE_ORDERS,
};

/** A safe draft for a dashboard's review/publish step. Never auto-applied. */
export const FIXTURE_PROPOSAL: MenuProposal = {
  revision: FIXTURE_MENU.revision,
  changes: [
    { itemId: "lemon-rice", pricePaise: 6500 },
    { itemId: "dosa", soldOut: true },
  ],
};

/** A valid request body for the checkout API, useful in tests and mocks. */
export const FIXTURE_ORDER_REQUEST: OrderRequest = {
  idempotencyKey: "44444444-4444-4444-8444-444444444444",
  items: [
    { itemId: "lemon-rice", quantity: 2 },
    { itemId: "dosa", quantity: 1 },
  ],
  buyerName: "Aarti Sharma",
  flatNumber: "B-402",
  paymentMethod: "cod",
};

function copy<T>(value: T): T {
  return structuredClone(value);
}

/** Returns a fresh copy so callers cannot mutate the shared fixture. */
export function getFixtureMenu(slug: string = FIXTURE_SHOP_SLUG): ShopMenu | null {
  return slug === FIXTURE_SHOP_SLUG ? copy(FIXTURE_MENU) : null;
}

/** Returns a fresh copy of the seller console fixture. */
export function getFixtureSellerShop(): SellerShop {
  return copy(FIXTURE_SELLER_SHOP);
}

/** Returns a fresh copy of the AI-draft fixture. */
export function getFixtureProposal(): MenuProposal {
  return copy(FIXTURE_PROPOSAL);
}
