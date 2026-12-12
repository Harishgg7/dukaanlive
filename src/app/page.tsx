/**
 * Root placeholder for the DukaanLive core workstream.
 *
 * This is intentionally a project index, not product UI: the storefront,
 * checkout and seller dashboard screens belong to the teammate workstreams
 * (see docs/team-contracts.md). Replace or extend this page without worrying
 * about core contracts.
 */

const surfaces = [
  {
    title: "Storefront",
    owner: "Teammate 2",
    path: "src/app/s/[shopSlug]/page.tsx · src/features/storefront/*",
    detail: "Public menu for /s/meenas-tiffin, mounts the Checkout contract.",
  },
  {
    title: "Checkout",
    owner: "Teammate 3",
    path: "src/features/checkout/Checkout.tsx",
    detail: "Cart, buyer details, order persistence and the private receipt.",
  },
  {
    title: "Seller dashboard",
    owner: "Teammate 4",
    path: "src/app/seller/page.tsx · src/features/seller-dashboard/*",
    detail: "Orders, MenuInput review, manual edits and explicit publish.",
  },
  {
    title: "Core platform",
    owner: "Core (this workstream)",
    path: "src/app/api · src/lib · supabase · src/features/menu-input",
    detail: "Contracts, fixtures, Supabase schema, API routes and the Adaption adapter.",
  },
] as const;

const endpoints = [
  "GET  /api/shops/[shopSlug]",
  "POST /api/shops/[shopSlug]/orders",
  "GET  /api/seller",
  "POST /api/seller/[shopSlug]/proposals",
  "POST /api/seller/[shopSlug]/publish",
  "PATCH /api/seller/[shopSlug]/orders/[orderId]",
] as const;

export default function HomePage() {
  return (
    <main className="page-shell py-12">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand">
        DukaanLive
      </p>
      <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
        Core platform placeholder
      </h1>
      <p className="mt-4 max-w-2xl text-ink-muted">
        The shared contracts, fictional fixtures, Supabase schema and HTTP API
        are in place. Product screens are owned by the teammate workstreams and
        are mounted on the routes listed below.
      </p>

      <section aria-labelledby="surfaces" className="mt-10">
        <h2 id="surfaces" className="text-xl font-semibold">
          Workstream map
        </h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {surfaces.map((surface) => (
            <li key={surface.title} className="surface p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {surface.owner}
              </p>
              <h3 className="mt-1 text-lg font-semibold">{surface.title}</h3>
              <p className="mt-2 text-sm text-ink-muted">{surface.detail}</p>
              <code className="mt-3 block break-words rounded-control bg-cream px-3 py-2 text-xs text-ink-muted">
                {surface.path}
              </code>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="http" className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="surface p-5">
          <h2 id="http" className="text-xl font-semibold">
            HTTP contract
          </h2>
          <ul className="mt-3 space-y-2 font-mono text-xs text-ink-muted">
            {endpoints.map((endpoint) => (
              <li key={endpoint} className="break-words">
                {endpoint}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-ink-muted">
            Errors are <code>{`{ error: string }`}</code>. Statuses: 400, 401,
            404, 409, 503. Seller writes are same-origin only.
          </p>
        </div>

        <div className="surface p-5">
          <h2 className="text-xl font-semibold">Fixtures without credentials</h2>
          <p className="mt-3 text-sm text-ink-muted">
            Import <code>@/lib/fixtures</code> for Meena&apos;s Tiffin
            (<code>meenas-tiffin</code>), Lemon Rice (₹60.00, 8 in stock), Dosa
            (₹50.00, 6 in stock) and three fictional orders. Types live in{" "}
            <code>@/lib/contracts</code>.
          </p>
          <p className="mt-3 text-sm text-ink-muted">
            Seller sign-in: <code>/seller/sign-in</code> (Supabase Auth email +
            password). Setup steps are in <code>README.md</code>.
          </p>
        </div>
      </section>
    </main>
  );
}
