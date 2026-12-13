import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const origin = "https://dukaanlive.vercel.app";
const supabaseOrigin = "https://hsphaarpypohotgjjrtt.supabase.co";
const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY } = process.env;

if (process.argv.length !== 3 || process.argv[2] !== "--run-live") {
  console.error("Usage: node --env-file=.env.local scripts/production-smoke.mjs --run-live");
  process.exit(2);
}
if (NEXT_PUBLIC_SUPABASE_URL !== supabaseOrigin || !NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || !SUPABASE_SECRET_KEY) {
  console.error("Expected the DukaanLive production Supabase URL and both server-side test credentials.");
  process.exit(2);
}

const admin = createClient(supabaseOrigin, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const cookies = new Map();
const seller = createServerClient(supabaseOrigin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  cookies: {
    getAll: () => [...cookies.values()],
    setAll: (nextCookies) => {
      for (const { name, value, options } of nextCookies) {
        if (options?.maxAge === 0) cookies.delete(name);
        else cookies.set(name, { name, value });
      }
    },
  },
});

const id = randomBytes(8).toString("hex");
const slug = "smoke-bakery-" + id;
const shopPath = "/api/shops/" + slug;
const sellerPath = "/api/seller/" + slug;
let ownerId;
let stage = "create disposable seller";

async function get(path, status = 200) {
  return request(path, { status });
}

async function request(path, { method = "GET", body, status = 200, authenticated = false } = {}) {
  const headers = { origin };
  if (body) headers["content-type"] = "application/json";
  if (authenticated) {
    headers.cookie = [...cookies.values()].map(({ name, value }) => name + "=" + value).join("; ");
  }
  const response = await fetch(origin + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (response.status !== status) throw new Error(method + " " + path + " returned HTTP " + response.status);
  return response.json();
}

const item = (menu, name) => {
  const found = menu.items.find((entry) => entry.name === name);
  assert.ok(found);
  return found;
};

try {
  const email = "dukaanlive-smoke-" + id + "@example.com";
  const password = randomUUID() + "aB2!";
  const { data: account, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!createError && account.user?.id);
  ownerId = account.user.id;
  stage = "sign in and create shop";
  const { error: signInError } = await seller.auth.signInWithPassword({ email, password });
  assert.ok(!signInError && cookies.size > 0);
  const { data: shop, error: shopError } = await admin.rpc("create_shop", {
    p_owner_user_id: ownerId, p_name: "Fictional Smoke Bakery", p_slug: slug, p_phone: "+12025550142",
  });
  assert.ok(!shopError && shop?.status === "created" && shop.slug === slug);

  stage = "add products and request Adaption draft";
  for (const product of [
    { name: "Chocolate Brownie", pricePaise: 12000, stock: 11 },
    { name: "Lemon Tart", pricePaise: 15000, stock: 4 },
  ]) {
    await request(sellerPath + "/items", { method: "POST", body: product, status: 201, authenticated: true });
  }
  const initial = await get(shopPath);
  const brownie = item(initial, "Chocolate Brownie");
  const tart = item(initial, "Lemon Tart");
  const draft = await request(sellerPath + "/proposals", {
    method: "POST", authenticated: true,
    body: { text: "Set Chocolate Brownie price to 130 rupees and stock to 8. Mark Lemon Tart sold out." },
  });
  assert.equal(draft.revision, initial.revision);
  assert.equal(draft.changes.length, 2);
  const brownieChange = draft.changes.find((change) => change.itemId === brownie.id);
  assert.equal(brownieChange?.pricePaise, 13000);
  assert.equal(brownieChange?.stock, 8);
  assert.equal(draft.changes.find((change) => change.itemId === tart.id)?.soldOut, true);
  assert.deepEqual(await get(shopPath), initial);

  stage = "publish reviewed draft";
  await request(sellerPath + "/publish", { method: "POST", body: draft, authenticated: true });
  const published = await get(shopPath);
  assert.equal(item(published, brownie.name).pricePaise, 13000);
  assert.equal(item(published, brownie.name).stock, 8);
  assert.equal(item(published, tart.name).soldOut, true);

  stage = "order and review WhatsApp draft";
  const checkout = {
    idempotencyKey: randomUUID(),
    items: [{ itemId: brownie.id, quantity: 2 }],
    buyerName: "Synthetic Smoke Buyer",
    flatNumber: "QA-204",
    paymentMethod: "upi",
  };
  const ordersPath = shopPath + "/orders";
  const receipt = await request(ordersPath, { method: "POST", body: checkout, status: 200 });
  assert.equal(receipt.totalPaise, 26000);
  const whatsapp = new URL(receipt.whatsappUrl);
  assert.equal(whatsapp.origin, "https://wa.me");
  assert.equal(whatsapp.pathname, "/12025550142");
  const bill = whatsapp.searchParams.get("text");
  for (const fragment of [brownie.name, "260.00", checkout.flatNumber, receipt.orderId.slice(0, 8)]) {
    assert.ok(bill?.includes(fragment));
  }
  const replay = await request(ordersPath, { method: "POST", body: checkout });
  assert.equal(replay.orderId, receipt.orderId);
  const lookupOrder = async () => (await request("/api/seller", { authenticated: true })).orders.find(
    (order) => order.orderId === receipt.orderId,
  );
  assert.equal((await lookupOrder())?.status, "pending");
  assert.equal(item(await get(shopPath), brownie.name).stock, 8);

  stage = "confirm order twice and verify persisted state";
  for (let i = 0; i < 2; i++) {
    await request(sellerPath + "/orders/" + receipt.orderId, {
      method: "PATCH", authenticated: true, body: { action: "confirm" },
    });
  }
  const confirmed = await lookupOrder();
  assert.equal(confirmed?.status, "confirmed");
  assert.equal(confirmed?.paymentStatus, "unpaid");
  const latest = await get(shopPath);
  assert.equal(item(latest, brownie.name).stock, 6);
  assert.equal(item(latest, tart.name).soldOut, true);
  assert.ok(!JSON.stringify(latest).includes(checkout.buyerName));
  assert.ok(!JSON.stringify(latest).includes("12025550142"));
  await get("/api/seller", 401);
  console.log("Production smoke passed. Adaption draft, publication, ₹260 WhatsApp draft, order replay, one stock decrement (8 to 6), and unpaid status verified.");
} catch {
  console.error("Production smoke failed during " + stage + ".");
  process.exitCode = 1;
} finally {
  if (ownerId) {
    const { error: cleanupShopError } = await admin.from("shops").delete().eq("slug", slug).eq("owner_user_id", ownerId);
    const { error: cleanupAccountError } = cleanupShopError ? { error: null } : await admin.auth.admin.deleteUser(ownerId);
    if (cleanupShopError || cleanupAccountError) {
      console.error("Could not clean up the disposable fixture " + slug + ".");
      process.exitCode = 1;
    } else {
      console.log("Disposable shop and seller cleaned up.");
    }
  }
}
