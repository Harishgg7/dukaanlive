# DukaanLive team contracts

Core owns this document. Everything here is stable for the teammate workstreams:
you can build the storefront, checkout and dashboard against it while core
finishes the database, API and Adaption integration.

Last updated by core in the foundation commit.

## Ownership

| Area | Owner | Paths |
| --- | --- | --- |
| Storefront | Teammate 2 | `src/app/s/[shopSlug]/page.tsx`, `src/features/storefront/*` |
| Checkout | Teammate 3 | `src/features/checkout/*` |
| Seller dashboard | Teammate 4 | `src/app/seller/page.tsx`, `src/features/seller-dashboard/*` |
| Core | Core | `src/app/api/*`, `src/app/seller/sign-in/*`, `src/lib/*`, `src/features/menu-input/*`, `supabase/*`, `docs/*`, root configs |

Rules of engagement:

- Do not edit files outside your area. If a shared contract is wrong, say so in
  your hand-off instead of changing `src/lib/contracts.ts` yourself.
- Use **named exports** everywhere (`export function Checkout`, `export function MenuInput`).
- `src/app/s/` and `src/app/seller/` (except `sign-in`) are deliberately empty.
  The routes 404 until the owning teammate lands their screen.
- Menu create/edit of item names is out of this slice. Price, stock and
  sold-out changes are in scope; renaming or adding items is not.

## Shared types

`src/lib/contracts.ts` (client-safe, types only):

```ts
ShopItem      { id; name; description; pricePaise; stock; soldOut }
CartLine      { itemId; quantity }
ShopMenu      { slug; name; revision; items: ShopItem[] }
MenuChange    { itemId; pricePaise?; stock?; soldOut? }
MenuProposal  { revision; changes: MenuChange[] }
PaymentMethod "upi" | "cod"
OrderStatus   "pending" | "confirmed" | "ready_for_pickup" | "completed" | "rejected"
PaymentStatus "unpaid" | "paid"
OrderLine     { itemId; name; quantity; unitPricePaise }
OrderRequest  { idempotencyKey; items: CartLine[]; buyerName; flatNumber; paymentMethod }
OrderReceipt  { orderId; totalPaise; lines: OrderLine[]; whatsappUrl }
SellerOrder   { orderId; totalPaise; lines; status; paymentMethod; paymentStatus; buyerName; flatNumber; createdAt }
SellerShop    { menu: ShopMenu; orders: SellerOrder[] }
```

All money is **integer paise** (`6000` = ₹60.00). `createdAt` is an ISO-8601
string. Item IDs are stable inside a shop and may repeat in another shop
(`lemon-rice` in two shops are different rows); always scope by `shopSlug`.

Client-safe helpers: `src/lib/validation.ts` (limits + parsers),
`src/lib/money.ts` (`formatPaise`).

## Fixtures (no credentials needed)

```ts
import {
  FIXTURE_MENU,        // Meena's Tiffin, revision 3, lemon-rice + dosa
  FIXTURE_SELLER_SHOP, // menu + 3 fictional orders (pending/confirmed/rejected)
  FIXTURE_PROPOSAL,    // safe draft: lemon-rice ₹65, dosa sold out
  FIXTURE_ORDER_REQUEST,
  getFixtureMenu,      // (slug) => ShopMenu | null, returns a fresh copy
  getFixtureSellerShop,
  getFixtureProposal,
} from "@/lib/fixtures";
```

Defaults: Meena's Tiffin (`meenas-tiffin`), Lemon Rice (`lemon-rice`,
6000 paise, 8 stock), Dosa (`dosa`, 5000 paise, 6 stock). The shop phone is the
NANP reserved fiction number `+12025550142`. Fixture order history is
illustrative; current stock does not replay past orders. `supabase/seed.sql`
mirrors these values so you can swap fixtures for the live API later.

## Component contracts

### `Checkout` — owned by teammate 3

`src/features/checkout/Checkout.tsx`

```ts
export function Checkout(props: {
  shopSlug: string;
  items: ShopItem[];
  cart: CartLine[];
  onBack: () => void;
  onComplete: () => void;
}): React.ReactElement
```

- `onBack` returns to the storefront without placing an order.
- `onComplete` fires **only after** the order is persisted (201/200 receipt from
  `POST /api/shops/[shopSlug]/orders`) **and** the receipt is displayed or
  explicitly acknowledged by the buyer. The parent should not unmount the
  receipt early; the receipt is the only place the WhatsApp link appears.
- The buyer can retry safely: reuse the same `idempotencyKey` for the same
  request. A changed request body with the same key is a 409.
- If the API is not configured, show the error and keep the cart intact.

Teammate 2 mounts `Checkout` from the storefront.

### `MenuInput` — owned by core

`src/features/menu-input/MenuInput.tsx`

```ts
export function MenuInput(props: {
  shopSlug: string;
  onProposal: (proposal: MenuProposal) => void;
}): React.ReactElement
```

- Client component. Owns typed text, the browser voice control and the
  `POST /api/seller/[shopSlug]/proposals` call.
- `onProposal` receives a **draft only**. Teammate 4 owns edit, review and
  publish; nothing is written until `POST .../publish` succeeds.
- Voice uses the browser's `SpeechRecognition`/`webkitSpeechRecognition` when
  available (feature-detected) and falls back to typed input. It does not claim
  Tamil, Hindi or mixed-language support; the UI labels it as browser voice
  input.
- When AI is unavailable the component reports it and keeps typed text intact.
  Manual editing must keep working with no AI key at all.
- Errors never include the transcript or buyer data in logs.

Teammate 4 mounts `MenuInput` in the dashboard.

## HTTP API

Base: same origin. Error bodies are always `{ "error": string }`.

| Method | Path | Body | Success |
| --- | --- | --- | --- |
| GET | `/api/shops/[shopSlug]` | – | `ShopMenu` |
| POST | `/api/shops/[shopSlug]/orders` | `OrderRequest` | `OrderReceipt` (200, new or replay) |
| GET | `/api/seller` | – | `SellerShop` for the first owned shop |
| POST | `/api/seller/[shopSlug]/proposals` | `{ text: string }` | `MenuProposal` |
| POST | `/api/seller/[shopSlug]/publish` | `MenuProposal` | `ShopMenu` |
| POST | `/api/seller/[shopSlug]/items` | `{ name; description?; pricePaise; stock }` | `ShopMenu` (201) |
| PATCH | `/api/seller/[shopSlug]/orders/[orderId]` | `{ action: "confirm" \| "reject" \| "ready_for_pickup" \| "complete" }` or `{ paymentStatus: "paid" \| "unpaid" }` | `SellerOrder` |

Statuses:

- `400` validation: malformed JSON, bad UUID, too many lines/quantity, text too
  long, invalid proposal shape or bounds.
- `401` unauthenticated: no valid Supabase session on a seller route.
- `404` unknown shop, order, or a shop the signed-in user does not own. An
  inaccessible shop is indistinguishable from a missing one.
- `409` business state: stale menu revision, insufficient/out-of-stock item,
  mismatched idempotency key, confirming/rejecting an order in the wrong state.
- `503` missing service: Supabase or Adaption is not configured/unavailable.
- `403` cross-origin seller write (addition beyond the enumerated statuses; the
  seller routes require a same-origin `Origin` header).

The public menu is always fresh (`Cache-Control: no-store`). Checkout receipts
are private: `whatsappUrl` appears only in the buyer's order response, never on
the public menu or the seller API.

### Limits

| Limit | Value |
| --- | --- |
| Request body | 16 KiB |
| Order lines | 1–10 distinct items |
| Quantity per line | 1–10 |
| Total quantity per order | 20 |
| Buyer name | 1–60 chars |
| Flat number | 1–20 chars |
| Proposal text | 1–500 chars |
| Proposal changes | 1–20 |
| Price | 100–1,000,000 paise |
| Stock | 0–10,000 |
| Seller orders returned | 50 most recent |

## Database behaviour you can rely on

- Checkout creates a **pending** order and does not move stock. Totals come
  from stored prices, never from the client.
- The lifecycle is `pending -> confirmed -> ready_for_pickup -> completed`, and
  `pending -> rejected`. Only `confirm` moves stock (once); `ready_for_pickup`
  and `completed` change fulfilment state only. Payment is independent, and an
  accepted unpaid UPI order keeps its payment details at every accepted state.
- Loyalty: a balance is only readable with the buyer's receipt capability
  (`GET /api/shops/[shopSlug]/loyalty?capability=<uuid>`), and redeeming points
  requires that capability plus a matching phone verified by Supabase Auth (server-side getUser). A typed phone number
  alone never reads or spends a balance; guest checkout is unaffected.
- Confirm re-checks stock under a per-shop Postgres advisory lock, decrements
  each item once, marks sold-out at zero, bumps the shop `revision` and returns
  the order. Retrying confirm does not decrement again; confirming a rejected
  order is a 409.
- Reject never moves stock and is idempotent for an already rejected order.
- Two pending orders can race for the last portion; the second confirm gets a
  409 and the order stays pending, so stock never oversells.
- Publishing requires the current `revision`. Success bumps it by one; a stale
  revision is a 409 and nothing is written.
- Ownership is checked in the same transaction as the mutation, using the
  verified Supabase user id.

## Auth

- Seller sign-in: `/seller/sign-in`, email + password via Supabase Auth server
  actions. Sign-out action: `signOutAction` from
  `src/app/seller/sign-in/actions.ts` (teammate 4 can import it).
- The API validates the session with `supabase.auth.getClaims()` using the
  installed `@supabase/ssr` cookie adapter, then uses a separate server-only
  service client for database work. The browser never sees the secret key.
- Seller screens should call the API with `credentials: "same-origin"`.

## Self-serve onboarding (added after the foundation commit)

`src/lib/contracts.ts` is unchanged. The onboarding surface is additive:

| Route | Kind | Purpose |
| --- | --- | --- |
| `/seller/sign-up` | public page + server action | Supabase email/password sign-up, check-your-email state |
| `/auth/callback` | route handler | fixed same-origin PKCE exchange, always ends at `/seller` |
| `/seller/setup` | authenticated page + server action | business name, shop link and E.164 WhatsApp number for an account with no shop |

- `/seller` redirects a signed-out visitor to `/seller/sign-in`, an account
  without a shop to `/seller/setup`, and a seller with a shop to the dashboard.
- The owner id comes only from the verified session. `create_shop` and
  `add_shop_item` are service-role-only RPCs in
  `supabase/migrations/20260211000000_seller_onboarding.sql`; both keep the
  existing per-shop advisory-lock and ownership rules, and `add_shop_item`
  bumps the menu revision exactly like publish.
- Adding a product is offered only while there are no unpublished draft
  changes, so a revision bump can never silently discard a seller's edits.

## Local development

```bash
npm.cmd install
npm.cmd run dev        # http://localhost:3000
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

Fixtures work with no `.env.local`. The live API needs Supabase values; see
`README.md`. Without them the API answers `503 { "error": "supabase_unconfigured" }`
and the UI should stay usable.
