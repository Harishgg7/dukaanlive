# DukaanLive

Voice-first storefronts and a seller console for small local businesses.
A buyer opens a shop link, builds a cart, and places an order; the seller gets
it on a dashboard, confirms or rejects it, and can change prices or stock by
typing or speaking a note. Menu changes are AI-drafted, always reviewed, and
only applied on an explicit publish.

This repository contains the **core workstream**: shared contracts and
fixtures, the Supabase schema, the HTTP API, the Adaption adapter, the
`MenuInput` component and seller sign-in. The storefront, checkout and seller
dashboard screens are built by the teammate workstreams against
[`docs/team-contracts.md`](docs/team-contracts.md).

## Stack

| Layer | Choice |
| --- | --- |
| App | Next.js 16.5.1 (App Router, `src/app`), React 19.3.1 |
| Language | TypeScript 5.9.3, `strict` plus `noUncheckedIndexedAccess` |
| Styling | Tailwind CSS 4.3.5 with shared CSS tokens in `src/app/globals.css` |
| Auth | Supabase Auth (email + password) with `@supabase/ssr` 0.12.7 |
| Database | Supabase Postgres, SQL migrations, integer paise |
| AI | Adaption AI chat completions (default model `glm-5.2`) |
| Tests | `node:test` + `tsx`, real portable Postgres via PGlite 0.6.3 |
| Hosting | Vercel (not deployed from this checkout) |

No Express, no Pages Router, no client-side database keys.

## Repository layout

```
src/app/                 routes: home, storefront, seller console, onboarding, /api
src/app/api/             public shop + order endpoints, seller endpoints
src/features/menu-input/ MenuInput (typed + browser voice) and speech hook
src/lib/                 contracts, fixtures, validation, Supabase clients, db, Adaption
src/proxy.ts             Next 16 Proxy: refreshes Supabase session cookies for /seller
supabase/migrations/     the production schema, functions and grants
supabase/seed.sql        fictional Meena's Tiffin demo data
tests/                   contract, HTTP-seam and PGlite database tests
docs/                    team contracts, Adaption notes, OxCode evidence
```

Reserved for teammates and intentionally empty here:

- `src/app/s/[shopSlug]/page.tsx`, `src/features/storefront/*` (teammate 2)
- `src/features/checkout/*` (teammate 3)
- `src/app/seller/page.tsx`, `src/features/seller-dashboard/*` (teammate 4)

## Quick start (no credentials needed)

```bash
npm.cmd install
npm.cmd run dev      # http://localhost:3000
```

`http://localhost:3000/` is a project index, `/seller/sign-in` is the seller
sign-in screen, and `@/lib/fixtures` provides Meena's Tiffin data so UI work
needs no Supabase project. Until Supabase is configured the API answers
`503 { "error": "supabase_unconfigured" }`.

Useful commands:

```bash
npm.cmd run typecheck   # tsc --noEmit (app + tests)
npm.cmd test            # node:test, PGlite, mock Adaption provider
npm.cmd run build       # next build
npm.cmd start           # serve the production build
```

## Environment variables

Copy `.env.example` to `.env.local`. Only names are documented here; values
come from your own accounts and are never committed.

| Name | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public | Supabase publishable key (older projects: anon key) |
| `SUPABASE_SECRET_KEY` | **server-only** | Supabase secret / `service_role` key for server route handlers |
| `NEXT_PUBLIC_SITE_URL` | public | Site origin used by seller same-origin write checks |
| `ADAPTION_API_KEY` | **server-only** | Bearer key for Adaption chat completions |
| `ADAPTION_MODEL` | **server-only** | Model name, default `glm-5.2` |
| `ADAPTION_API_URL` | **server-only** | Optional endpoint override for a local mock provider |
| `ADAPTION_TIMEOUT_MS` | **server-only** | Request timeout, default `15000` |
| `ADAPTION_EVIDENCE_LOG` | **server-only** | Opt-in evidence file name inside `outputs/`; empty = off |

`NEXT_PUBLIC_SUPABASE_ANON_KEY` is accepted as a fallback name for the
publishable key. Server secrets are only read in modules marked `server-only`;
they never reach a client bundle.

## Supabase setup (exact steps)

1. Create a Supabase project in your own account (this checkout does not
   create cloud projects).
2. Apply the schema. Either run the Supabase CLI from the repo root:

   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```

   or open **SQL Editor** and run
   `supabase/migrations/20260210000000_core.sql` once.
3. Create the seller user in **Authentication → Users → Add user**:
   email `meena@example.com`, a password you choose, and confirm the email if
   email confirmation is enabled. (Or create the user through the Auth admin
   API with the same email.)
4. Run `supabase/seed.sql` in the SQL editor. It looks up that Auth user and
   inserts the fictional shop, two items and three orders. Re-running is safe;
   without the user it stops with a clear message instead of creating an
   ownerless shop.
5. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
   `SUPABASE_SECRET_KEY` and `NEXT_PUBLIC_SITE_URL` in `.env.local` (or in the
   Vercel project), then restart `npm.cmd run dev`.
6. Sign in at `http://localhost:3000/seller/sign-in` with the seeded seller
   email and password.

### Sign-in and sign-out method

- Sign-in: `/seller/sign-in` posts to the `signInAction` server action, which
  calls `supabase.auth.signInWithPassword` through the `@supabase/ssr` cookie
  client and redirects to `/seller` (teammate 4's dashboard). Only `/seller`
  paths are accepted as redirect targets.
- Sign-out: the `signOutAction` server action in
  `src/app/seller/sign-in/actions.ts` calls `supabase.auth.signOut()` and
  redirects back to `/seller/sign-in`. Teammate 4 imports it into the
  dashboard.
- Next.js server actions enforce their own Origin/Host CSRF check (see the
  installed Next docs on Server Actions security). Seller API writes
  additionally require a same-origin `Origin` header.
- Sessions are refreshed by `src/proxy.ts` (Next 16's Proxy, formerly
  middleware) for `/seller/*`; API routes refresh their own cookies.
- Sign-up: `/seller/sign-up` creates the account (see self-serve onboarding
  above). `/seller/sign-in` links to it, and an unconfirmed account gets a
  specific "email not confirmed" hint instead of a generic password error.

### Self-serve onboarding

A seller can open a shop without a manual database step:

1. `/seller/sign-up` creates the Supabase Auth account with email + password
   (`signUpAction`). Email confirmation stays enabled when the project requires
   it, and the form then shows a check-your-email state.
2. The confirmation link returns to the fixed same-origin `/auth/callback`
   route handler, which exchanges the PKCE code for a session and always ends
   at `/seller`. No caller-supplied `next` or `redirect_to` target is trusted.
3. `/seller` sends a signed-out visitor to sign-in, an account without a shop to
   `/seller/setup`, and a seller with a shop to the dashboard.
4. `/seller/setup` collects the business name, the lowercase shop link and an
   E.164 WhatsApp number, then calls the service-only `create_shop` RPC. The
   owner id comes only from the verified session. One shop per seller for this
   scope: a repeat submit returns the existing shop, and a link already taken by
   another seller is reported inline.
5. The dashboard adds products through `POST /api/seller/[shopSlug]/items`
   (service-only `add_shop_item`), shows the public `/s/<slug>` link with a share
   action, and explains the empty-shop state until the first product exists.

`/auth/callback` is a route handler and is deliberately outside the
`src/proxy.ts` matcher, which only refreshes sessions for `/seller/*`.

#### Supabase Auth settings for onboarding

| Setting | Value |
| --- | --- |
| Site URL | `http://localhost:3000` locally, `https://<your-domain>` in production |
| Redirect URLs (allowlist exactly these, no wildcards) | `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback` |
| Confirm email | Keep enabled for production; the app supports it and shows the check-your-email state. If it is disabled, `signUp` returns a session and the seller goes straight to `/seller`. |
| Custom SMTP | **Required for real sellers.** Supabase's built-in email service only delivers to project team members and is rate-limited. Until Auth → SMTP is configured, a seller on an ordinary email address sees an honest "this deployment cannot send your verification email yet" message at sign-up (the app never calls the address invalid). Configure SMTP so a tiffin kitchen, home baker or other local shop actually receives the confirmation link. |
| `NEXT_PUBLIC_SITE_URL` | Must be the same origin as the Site URL, because sign-up builds `emailRedirectTo` as `<NEXT_PUBLIC_SITE_URL>/auth/callback`. |

Confirmation uses the PKCE flow, so the code verifier lives in a cookie in the
browser that started sign-up: open the email link on that same device and
browser. A link opened elsewhere cannot finish the exchange; the callback then
redirects to `/seller/sign-in?notice=confirm_failed`, where the seller can sign
in with the password they just chose (confirmation itself may already have
succeeded). No code, token, password or email is logged.

### Multiple shops

`shops.owner_user_id` scopes every row. `GET /api/seller` returns the first
shop owned by the signed-in user only, and every mutating SQL function checks
`slug` **and** `owner_user_id` inside the transaction. Two shops may reuse item
ids such as `lemon-rice`; the primary key is `(shop_id, id)`.

## Database design

`supabase/migrations/20260210000000_core.sql` creates:

| Table | Notes |
| --- | --- |
| `shops` | slug, name, E.164 phone, owner, current menu `revision` |
| `shop_items` | PK `(shop_id, id)`, integer `price_paise`, `stock`, `sold_out`, position |
| `orders` | buyer name/flat, payment method/status, status, total paise, unique `(shop_id, idempotency_key)` and a request hash |
| `order_lines` | itemised snapshots: item id, name, quantity, unit price at purchase |

`20260211000000_seller_onboarding.sql` adds two service-role-only functions
without touching the existing ones: `create_shop` (per-seller advisory lock, one
shop per seller, a repeat submit returns the existing shop, a taken slug is
reported through the unique constraint) and `add_shop_item` (same per-shop lock
as publish/checkout, a generated unique item id, and a menu revision bump).

Security model:

- RLS is enabled on all four tables with no policies, so `anon` and
  `authenticated` read nothing.
- Table and function grants are revoked from `PUBLIC`, `anon` and
  `authenticated`; only `service_role` is granted. The Next.js server uses a
  service client **after** verifying the seller's Supabase claims.
- `src/lib/supabase/server.ts` (SSR cookie client) and
  `src/lib/supabase/service.ts` (secret key) are separate modules.
- Every mutation is a `security definer` SQL function with a pinned
  `search_path`, a single per-shop advisory lock
  (`pg_advisory_xact_lock(hashtextextended('dukaanlive:shop:' || slug, 0))`),
  and an ownership re-check inside the transaction.

Order lifecycle:

1. `POST /api/shops/[shopSlug]/orders` validates the request, prices every line
   from `shop_items`, and inserts a **pending** order. Stock is not moved.
2. `PATCH .../orders/[orderId] { action: "confirm" }` re-checks stock under the
   shop lock, decrements each item once, sets `sold_out` at zero, marks the
   order confirmed and bumps the menu revision. Retries return the same order
   without decrementing again; a rejected order cannot be confirmed.
3. `{ action: "reject" }` marks the order rejected, never moves stock, and is
   idempotent.
4. `{ paymentStatus: "paid" | "unpaid" }` updates payment only.
5. Two pending orders may race for the last portion; the second confirm gets
   `409 insufficient_stock` and stays pending, so stock never oversells.

Publishing:

- `POST /api/seller/[shopSlug]/publish` requires the current `revision`.
  Success applies only the fields present in each change and bumps the revision
  by one. A stale revision is `409` and writes nothing. Unknown items, unknown
  fields, empty patches, duplicate items and out-of-bounds values are rejected.

Idempotency:

- `idempotencyKey` is a UUID generated by checkout. The same key with the same
  canonical request returns the stored receipt (`replayed`). The same key with a
  different request is `409 idempotency_conflict`.

## HTTP API

All errors are `{ "error": string }`. Seller routes need a Supabase session and
same-origin writes.

| Method | Path | Body | Success |
| --- | --- | --- | --- |
| GET | `/api/shops/[shopSlug]` | – | `ShopMenu`, `Cache-Control: no-store` |
| POST | `/api/shops/[shopSlug]/orders` | `OrderRequest` | `OrderReceipt` (200 for new or replay) |
| GET | `/api/seller` | – | `SellerShop` (first owned shop) |
| POST | `/api/seller/[shopSlug]/proposals` | `{ text }` | `MenuProposal` draft |
| POST | `/api/seller/[shopSlug]/publish` | `MenuProposal` | `ShopMenu` |
| POST | `/api/seller/[shopSlug]/items` | `NewProductInput` | `ShopMenu` (201) |
| PATCH | `/api/seller/[shopSlug]/orders/[orderId]` | `{ action }` or `{ paymentStatus }` | `SellerOrder` |

Statuses: `400` validation, `401` unauthenticated, `404` unknown or not owned,
`409` stale revision / stock / state / idempotency conflict, `503` missing or
unavailable service (including AI), `403` cross-origin seller write (an addition
beyond the enumerated statuses).

Limits: 16 KiB JSON body, 1–10 distinct order lines, 1–10 per line, 20 total
quantity, buyer name 1–60 chars, flat 1–20 chars, proposal text 1–500 chars,
1–20 changes, price 100–1,000,000 paise, stock 0–10,000. The same numbers live
in `src/lib/validation.ts` and are enforced again in SQL.

WhatsApp: `OrderReceipt.whatsappUrl` is a `https://wa.me/<shop phone>?text=...`
click-to-chat link containing the itemised bill, name, flat and payment method.
It is returned only in the private checkout response, never stored on the order,
never shown publicly, and never sent automatically. The seeded phone number is
the NANP reserved fiction number `+12025550142`.

## Adaption AI

See [`docs/adaption.md`](docs/adaption.md) for the full contract. In short:

- `POST https://api.prod.adaptionlabs.ai/api/v1/chat/completions`, bearer key,
  `response_format: { type: "json_object" }`, default model `glm-5.2`, 15 s
  timeout.
- The adapter is server-only (`src/lib/adaption.ts`). It validates the output
  with the same parser the API uses: strict patch keys, existing item ids, the
  current revision, integer bounds. Anything else is `503 menu_ai_invalid`.
- No write happens before the seller reviews and publishes.
- An opt-in evidence log can record the completion id/model (sanitised) and
  patch metadata in `outputs/`; it never records transcripts or buyer data.

## Privacy and logging

- No buyer name, flat, phone, transcript or secret is logged. Route errors log
  only an error class name.
- The public menu contains no order data. The seller API returns only the
  signed-in owner's shop.
- `work/`, `outputs/` and real `.env*` files are git-ignored; `.env.example`
  documents names only.

## Tests

```bash
npm.cmd test
```

84 tests across 23 suites:

- `tests/contracts.test.ts` — request/proposal parsers, limits, fixtures,
  money formatting and the WhatsApp bill.
- `tests/http.test.ts` — same-origin checks and bounded JSON bodies.
- `tests/adaption.test.ts` — a local HTTP server imitates Adaption: request
  shape, auth header, model, `json_object`, valid draft, unknown ids, stale
  revision, loose patches, malformed output, provider failure, timeout, missing
  key, and the opt-in evidence log (including no evidence for rejected output).
- `tests/database.test.ts` — real Postgres via PGlite using the production
  migration and a test-only bootstrap for the Supabase `auth` schema/roles:
  RLS and grants, anon denial, checkout replay and idempotency conflicts,
  missing/sold-out/over-stock lines, confirm once + retry, reject never moving
  stock, no oversell under competing confirms, publish/stale-revision/ownership/
  bounds, multi-shop isolation, and `supabase/seed.sql` matching the fixtures.
- `tests/onboarding.test.ts` — onboarding validation (slug normalisation, E.164
  phone, product bounds) plus real Postgres checks for `create_shop` and
  `add_shop_item`: one shop per seller, repeat submits, a slug taken by another
  seller, compatibility with pre-existing shops, generated item ids, revision
  bumps, owner scoping, grants, and a public menu with no seller phone number.
- `tests/signup-errors.test.ts` — sign-up error wording: a restricted recipient or
  a failed confirmation send is reported as an email delivery gap this
  deployment cannot bridge yet, never as an invalid address, alongside the
  existing account, rate-limit, closed-signup, weak-password and fallback
  mappings.

The PGlite bootstrap lives in `tests/support/supabase-bootstrap.sql`; it is
never applied to a hosted project. Tests use only fake credentials and a local
mock provider.

## Opt-in production smoke test

`scripts/production-smoke.mjs` drives the deployed API end to end against a
throwaway fictional shop. It is **not** part of `npm.cmd test`: one run makes
real requests to the production deployment, one real Adaption call and real
database writes, so run it deliberately.

`.env.local` must hold the production project's `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (the secret key
creates and deletes the throwaway seller). The script refuses to start unless
`NEXT_PUBLIC_SUPABASE_URL` is the production project URL, and the deployment
itself needs `ADAPTION_API_KEY`, or the draft step answers `503`.

```bash
node --env-file=.env.local scripts/production-smoke.mjs --run-live
```

Without `--run-live` it prints usage and exits `2` before reading credentials or
touching the network.

One run uses only fictional data:

1. Creates and signs in `dukaanlive-smoke-<random>@example.com`, then creates the
   shop `smoke-bakery-<random>`: "Fictional Smoke Bakery", phone `+12025550142`.
2. Adds "Chocolate Brownie" (₹120.00, stock 11) and "Lemon Tart" (₹150.00,
   stock 4).
3. Requests a live Adaption draft (brownie ₹130.00 and stock 8, tart sold out),
   checks that the draft wrote nothing, then publishes it.
4. Places one ₹260.00 UPI order for "Synthetic Smoke Buyer", flat `QA-204`,
   checks the `wa.me` bill, replays the same idempotency key and asserts the
   replay returns the same order.
5. Confirms the order twice: stock moves exactly once (8 → 6), payment stays
   unpaid, and the public menu exposes neither the buyer name nor the shop
   phone.
6. Deletes the shop (items and orders cascade) and the seller account in
   `finally`, printing whether cleanup succeeded.

A failing run still cleans up and exits non-zero; if cleanup itself fails, the
shop slug is printed so the leftover shop and seller can be removed by hand.

## Deployment notes (Vercel)

- Framework preset: Next.js. Build `npm run build`, install `npm install`.
- Set the environment variables from the table above in the Vercel project;
  `SUPABASE_SECRET_KEY`, `ADAPTION_API_KEY` and `ADAPTION_MODEL` are server-only.
- Set `NEXT_PUBLIC_SITE_URL` to the production origin so seller write checks
  accept it.
- Nothing was deployed or pushed from this checkout.

## Verification status

Verified locally in this checkout:

- `npm.cmd run typecheck` — clean.
- `npm.cmd test` — 79/79 passing, including PGlite database tests.
- `npm.cmd run build` — production build succeeds with all API routes.
- Next.js 16.5.1 local docs were read before writing app code
  (`app/api-reference/file-conventions/route.md`, `functions/cookies.md`,
  `app/guides/server-actions.md`, `app/getting-started/mutating-data.md`,
  `app/getting-started/proxy.md`, `file-conventions/dynamic-routes.md`,
  `app/guides/authentication.md`).
- Live Adaption completions against a fictional bakery menu returned valid
  price, stock and sold-out changes; the provider completion evidence is kept in
  the git-ignored `outputs/` log.

Pending, because no hosted credentials exist in this checkout:

- Hosted Supabase migration, seed and Auth sign-in against a real project.
- Browser voice input in real Chrome/Edge (feature detection and fallbacks are
  covered in code, not in an automated browser test).
- Vercel deployment.

See [`docs/oxcode-evidence.md`](docs/oxcode-evidence.md) for the recorded build
evidence and commit attribution.
