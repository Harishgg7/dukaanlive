import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import type {
  BatchProductDraft,
  MenuTemplate,
  OrderReceipt,
  ShopMenu,
  ShopSettings,
} from "@/lib/contracts";
import { resetRateLimit } from "@/lib/rateLimit";

import { startMockAdaption, type MockProvider } from "./support/mock-adaption";
import {
  runWithSellerSession,
  startMockSupabase,
  type MockSupabase,
} from "./support/mock-supabase";
import {
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_EMAIL,
  OWNER_ID,
} from "./support/pglite";

const ORIGIN = "http://localhost:3000";
const SHOP_SLUG = "http-tiffin";
const VALID_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "ADAPTION_API_KEY",
  "ADAPTION_MODEL",
  "ADAPTION_IMAGE_MODEL",
  "ADAPTION_API_URL",
  "NEXT_PUBLIC_SITE_URL",
] as const;

const originalEnv = new Map<string, string | undefined>();

let db: PGlite;
let supabase: MockSupabase;
let adaption: MockProvider;

let postOrders: typeof import("@/app/api/shops/[shopSlug]/orders/route").POST;
let getSettings: typeof import("@/app/api/seller/[shopSlug]/settings/route").GET;
let patchSettings: typeof import("@/app/api/seller/[shopSlug]/settings/route").PATCH;
let patchCatalog: typeof import("@/app/api/seller/[shopSlug]/catalog/route").PATCH;
let getTemplates: typeof import("@/app/api/seller/[shopSlug]/templates/route").GET;
let postTemplates: typeof import("@/app/api/seller/[shopSlug]/templates/route").POST;
let postApplyTemplate: typeof import("@/app/api/seller/[shopSlug]/templates/[templateId]/route").POST;
let deleteTemplate: typeof import("@/app/api/seller/[shopSlug]/templates/[templateId]/route").DELETE;
let postCatalogDraft: typeof import("@/app/api/seller/[shopSlug]/catalog-draft/route").POST;

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function jsonRequest(
  path: string,
  method: string,
  body?: unknown,
  options: { origin?: string | null; ip?: string } = {},
): Request {
  const headers = new Headers({
    "content-type": "application/json",
    "x-forwarded-for": options.ip ?? "198.51.100.10",
  });
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? ORIGIN);
  }
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

before(async () => {
  for (const key of ENV_KEYS) originalEnv.set(key, process.env[key]);

  db = await createTestDatabase();
  await createUser(db, OWNER_ID, OWNER_EMAIL);
  await createUser(db, OTHER_OWNER_ID, "other@example.com");
  await createShop(db, {
    slug: SHOP_SLUG,
    name: "Meena HTTP Kitchen",
    phone: "+919876543210",
    ownerId: OWNER_ID,
    revision: 1,
    items: [
      { id: "lemon-rice", name: "Lemon Rice", pricePaise: 6000, stock: 8 },
      { id: "dosa", name: "Dosa", pricePaise: 5000, stock: 6 },
    ],
  });

  supabase = await startMockSupabase(db);
  adaption = await startMockAdaption();

  process.env.NEXT_PUBLIC_SUPABASE_URL = supabase.url;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = supabase.publishableKey;
  process.env.SUPABASE_SECRET_KEY = supabase.secretKey;
  process.env.ADAPTION_API_KEY = "test-key-not-a-real-credential";
  process.env.ADAPTION_MODEL = "glm-5.2";
  delete process.env.ADAPTION_IMAGE_MODEL;
  process.env.ADAPTION_API_URL = adaption.url;
  delete process.env.NEXT_PUBLIC_SITE_URL;

  ({ POST: postOrders } = await import("@/app/api/shops/[shopSlug]/orders/route"));
  ({ GET: getSettings, PATCH: patchSettings } = await import(
    "@/app/api/seller/[shopSlug]/settings/route"
  ));
  ({ PATCH: patchCatalog } = await import("@/app/api/seller/[shopSlug]/catalog/route"));
  ({ GET: getTemplates, POST: postTemplates } = await import(
    "@/app/api/seller/[shopSlug]/templates/route"
  ));
  ({ POST: postApplyTemplate, DELETE: deleteTemplate } = await import(
    "@/app/api/seller/[shopSlug]/templates/[templateId]/route"
  ));
  ({ POST: postCatalogDraft } = await import(
    "@/app/api/seller/[shopSlug]/catalog-draft/route"
  ));
});

after(async () => {
  resetRateLimit();
  await adaption.close();
  await supabase.close();
  await db.close();

  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

beforeEach(() => {
  resetRateLimit();
});

describe("seller settings HTTP routes", () => {
  it("enforces auth and same-origin, and updates upiId, isOpen, pausedReason, orderHours", async () => {
    const unauth = await runWithSellerSession(null, () =>
      getSettings(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/settings`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(unauth.status, 401);
    assert.deepEqual(await unauth.json(), { error: "unauthenticated" });

    const crossOrigin = await runWithSellerSession(OWNER_ID, () =>
      patchSettings(
        jsonRequest(
          `/api/seller/${SHOP_SLUG}/settings`,
          "PATCH",
          { isOpen: false },
          { origin: "https://evil.example" },
        ),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(crossOrigin.status, 403);
    assert.deepEqual(await crossOrigin.json(), { error: "cross_origin" });

    const invalidUpi = await runWithSellerSession(OWNER_ID, () =>
      patchSettings(
        jsonRequest(`/api/seller/${SHOP_SLUG}/settings`, "PATCH", {
          upiId: "bad-vpa",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(invalidUpi.status, 400);
    assert.deepEqual(await invalidUpi.json(), { error: "upi_id_invalid" });

    const updated = await runWithSellerSession(OWNER_ID, () =>
      patchSettings(
        jsonRequest(`/api/seller/${SHOP_SLUG}/settings`, "PATCH", {
          upiId: "meena.http@okicici",
          isOpen: true,
          pausedReason: "",
          orderHours: "8 AM - 8 PM",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(updated.status, 200);
    const settingsBody = (await updated.json()) as ShopSettings;
    assert.equal(settingsBody.upiId, "meena.http@okicici");
    assert.equal(settingsBody.isOpen, true);
    assert.equal(settingsBody.orderHours, "8 AM - 8 PM");

    const fetched = await runWithSellerSession(OWNER_ID, () =>
      getSettings(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/settings`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(fetched.status, 200);
    assert.deepEqual(await fetched.json(), settingsBody);
  });
});

describe("public checkout HTTP route (UPI, paused shop, rate limit)", () => {
  it("keeps payment instructions off checkout receipts and gates them on confirmed unpaid UPI", async () => {
    const upiKey = uuid(201);
    const upiPayload = {
      idempotencyKey: upiKey,
      items: [{ itemId: "lemon-rice", quantity: 2 }],
      buyerName: "Aarti Sharma",
      flatNumber: "",
      paymentMethod: "upi",
      fulfillmentType: "pickup",
      pickupSlot: "7:00 PM - 7:30 PM",
      buyerNote: "Extra lemon wedge",
      buyerPhone: "+91 98765 43210",
    };

    const res = await postOrders(
      jsonRequest(`/api/shops/${SHOP_SLUG}/orders`, "POST", upiPayload, {
        ip: "203.0.113.1",
      }),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(res.status, 200);

    const receipt = (await res.json()) as OrderReceipt;
    assert.equal(receipt.totalPaise, 12000);
    assert.equal(receipt.upiId, undefined);
    assert.equal(receipt.upiUri, undefined);
    const capability = receipt.statusUrl?.split("/").at(-1);
    assert.ok(capability);
    const readPayment = async (token: string) => {
      const { rows } = await db.query<{ payment: unknown }>(
        "select public.order_upi_payment_by_capability($1::uuid) as payment",
        [token],
      );
      return rows[0]?.payment;
    };
    assert.equal(await readPayment(capability), null);
    assert.equal(await readPayment(receipt.orderId), null);
    await db.query("select public.confirm_order($1, $2::uuid, $3::uuid)", [SHOP_SLUG, OWNER_ID, receipt.orderId]);
    assert.deepEqual(await readPayment(capability), { upiId: "meena.http@okicici", amountPaise: 12000 });
    await db.query("select public.set_order_payment_status($1, $2::uuid, $3::uuid, $4)", [SHOP_SLUG, OWNER_ID, receipt.orderId, "paid"]);
    assert.equal(await readPayment(capability), null);
    assert.equal(receipt.fulfillmentType, "pickup");
    assert.equal(receipt.pickupSlot, "7:00 PM - 7:30 PM");
    assert.equal(receipt.buyerNote, "Extra lemon wedge");

    const waText = new URL(receipt.whatsappUrl).searchParams.get("text") ?? "";
    assert.match(waText, /Pickup: 7:00 PM - 7:30 PM/);
    assert.match(waText, /Phone: \+919876543210/);
    assert.match(waText, /Note: Extra lemon wedge/);

    const codRes = await postOrders(
      jsonRequest(
        `/api/shops/${SHOP_SLUG}/orders`,
        "POST",
        {
          idempotencyKey: uuid(202),
          items: [{ itemId: "dosa", quantity: 1 }],
          buyerName: "Rahul",
          flatNumber: "B-12",
          paymentMethod: "cod",
        },
        { ip: "203.0.113.1" },
      ),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(codRes.status, 200);
    const codReceipt = (await codRes.json()) as OrderReceipt;
    assert.equal(codReceipt.upiId, undefined);
    assert.equal(codReceipt.upiUri, undefined);
  });

  it("returns 409 shop_closed when paused while replaying an earlier order succeeds", async () => {
    await runWithSellerSession(OWNER_ID, () =>
      patchSettings(
        jsonRequest(`/api/seller/${SHOP_SLUG}/settings`, "PATCH", {
          isOpen: false,
          pausedReason: "Sold out for lunch",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );

    try {
      const blocked = await postOrders(
        jsonRequest(
          `/api/shops/${SHOP_SLUG}/orders`,
          "POST",
          {
            idempotencyKey: uuid(203),
            items: [{ itemId: "dosa", quantity: 1 }],
            buyerName: "Late Buyer",
            flatNumber: "C-4",
            paymentMethod: "cod",
          },
          { ip: "203.0.113.2" },
        ),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      );
      assert.equal(blocked.status, 409);
      assert.deepEqual(await blocked.json(), { error: "shop_closed" });

      // Idempotent replay of uuid(201) placed before pausing still returns 200
      const replay = await postOrders(
        jsonRequest(
          `/api/shops/${SHOP_SLUG}/orders`,
          "POST",
          {
            idempotencyKey: uuid(201),
            items: [{ itemId: "lemon-rice", quantity: 2 }],
            buyerName: "Aarti Sharma",
            flatNumber: "",
            paymentMethod: "upi",
            fulfillmentType: "pickup",
            pickupSlot: "7:00 PM - 7:30 PM",
            buyerNote: "Extra lemon wedge",
            buyerPhone: "+91 98765 43210",
          },
          { ip: "203.0.113.2" },
        ),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      );
      assert.equal(replay.status, 200);
      const receipt = (await replay.json()) as OrderReceipt;
      assert.equal(receipt.upiId, undefined);
      assert.equal(receipt.upiUri, undefined);
    } finally {
      await runWithSellerSession(OWNER_ID, () =>
        patchSettings(
          jsonRequest(`/api/seller/${SHOP_SLUG}/settings`, "PATCH", {
            isOpen: true,
            pausedReason: "",
          }),
          { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
        ),
      );
    }
  });

  it("returns 429 rate_limited with Retry-After after 20 requests per shop+IP", async () => {
    const ip = "203.0.113.99";
    for (let i = 0; i < 20; i += 1) {
      const res = await postOrders(
        jsonRequest(
          `/api/shops/${SHOP_SLUG}/orders`,
          "POST",
          { invalid: true },
          { ip },
        ),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      );
      assert.equal(res.status, 400);
    }

    const limited = await postOrders(
      jsonRequest(
        `/api/shops/${SHOP_SLUG}/orders`,
        "POST",
        { invalid: true },
        { ip },
      ),
      { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
    );
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.deepEqual(await limited.json(), { error: "rate_limited" });
  });
});

describe("seller catalog and templates HTTP routes", () => {
  it("updates catalog metadata, reorders, archives/restores, and checks stale revisions", async () => {
    // Get current revision from a settings update or DB query
    const revRow = await db.query<{ revision: number }>(
      "select revision from public.shops where slug = $1",
      [SHOP_SLUG],
    );
    const currentRevision = revRow.rows[0]!.revision;

    const patchRes = await runWithSellerSession(OWNER_ID, () =>
      patchCatalog(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog`, "PATCH", {
          revision: currentRevision,
          changes: [
            {
              itemId: "lemon-rice",
              name: "Tangy Lemon Rice",
              category: "Rice Bowls",
              dietary: "veg",
              imageUrl: VALID_PNG_DATA_URI,
              pricePaise: 6500,
            },
            {
              itemId: "dosa",
              archived: true,
            },
          ],
          reorderIds: ["dosa", "lemon-rice"],
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(patchRes.status, 200);
    const menu = (await patchRes.json()) as ShopMenu;
    assert.equal(menu.revision, currentRevision + 1);
    assert.deepEqual(
      menu.items.map((item) => item.id),
      ["dosa", "lemon-rice"],
    );
    assert.equal(menu.items[1]?.name, "Tangy Lemon Rice");
    assert.equal(menu.items[1]?.category, "Rice Bowls");
    assert.equal(menu.items[1]?.imageUrl, VALID_PNG_DATA_URI);
    assert.equal(menu.items[0]?.archived, true);

    const staleRes = await runWithSellerSession(OWNER_ID, () =>
      patchCatalog(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog`, "PATCH", {
          revision: currentRevision,
          changes: [{ itemId: "dosa", archived: false }],
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(staleRes.status, 409);
    assert.deepEqual(await staleRes.json(), { error: "stale_revision" });

    // Restore dosa for downstream tests
    const restoreRes = await runWithSellerSession(OWNER_ID, () =>
      patchCatalog(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog`, "PATCH", {
          revision: currentRevision + 1,
          changes: [{ itemId: "dosa", archived: false }],
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(restoreRes.status, 200);
  });

  it("saves, lists, applies and deletes menu templates", async () => {
    const saveRes = await runWithSellerSession(OWNER_ID, () =>
      postTemplates(
        jsonRequest(`/api/seller/${SHOP_SLUG}/templates`, "POST", {
          name: "Friday Special",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(saveRes.status, 201);
    const saved = (await saveRes.json()) as {
      template: MenuTemplate;
      templates: MenuTemplate[];
    };
    assert.equal(saved.template.name, "Friday Special");
    assert.equal(saved.templates.length, 1);

    const listRes = await runWithSellerSession(OWNER_ID, () =>
      getTemplates(new Request(`${ORIGIN}/api/seller/${SHOP_SLUG}/templates`), {
        params: Promise.resolve({ shopSlug: SHOP_SLUG }),
      }),
    );
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { templates: MenuTemplate[] };
    assert.equal(listed.templates[0]?.id, saved.template.id);

    // Mutate dosa price, then apply template to restore 5000
    const revRow = await db.query<{ revision: number }>(
      "select revision from public.shops where slug = $1",
      [SHOP_SLUG],
    );
    await runWithSellerSession(OWNER_ID, () =>
      patchCatalog(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog`, "PATCH", {
          revision: revRow.rows[0]!.revision,
          changes: [{ itemId: "dosa", pricePaise: 9900 }],
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );

    const applyRes = await runWithSellerSession(OWNER_ID, () =>
      postApplyTemplate(
        jsonRequest(
          `/api/seller/${SHOP_SLUG}/templates/${saved.template.id}`,
          "POST",
          {},
        ),
        {
          params: Promise.resolve({
            shopSlug: SHOP_SLUG,
            templateId: saved.template.id,
          }),
        },
      ),
    );
    assert.equal(applyRes.status, 200);
    const applied = (await applyRes.json()) as { menu: ShopMenu };
    assert.equal(
      applied.menu.items.find((item) => item.id === "dosa")?.pricePaise,
      5000,
    );

    const badId = await runWithSellerSession(OWNER_ID, () =>
      deleteTemplate(
        jsonRequest(`/api/seller/${SHOP_SLUG}/templates/not-a-uuid`, "DELETE"),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG, templateId: "not-a-uuid" }) },
      ),
    );
    assert.equal(badId.status, 400);
    assert.deepEqual(await badId.json(), { error: "template_id_invalid" });

    const delRes = await runWithSellerSession(OWNER_ID, () =>
      deleteTemplate(
        jsonRequest(
          `/api/seller/${SHOP_SLUG}/templates/${saved.template.id}`,
          "DELETE",
        ),
        {
          params: Promise.resolve({
            shopSlug: SHOP_SLUG,
            templateId: saved.template.id,
          }),
        },
      ),
    );
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { templates: [] });

    const delMissing = await runWithSellerSession(OWNER_ID, () =>
      deleteTemplate(
        jsonRequest(
          `/api/seller/${SHOP_SLUG}/templates/${saved.template.id}`,
          "DELETE",
        ),
        {
          params: Promise.resolve({
            shopSlug: SHOP_SLUG,
            templateId: saved.template.id,
          }),
        },
      ),
    );
    assert.equal(delMissing.status, 404);
  });
});

describe("seller catalog-draft HTTP route (mock Adaption text, imageDataUrl, rate limit)", () => {
  it("extracts a batch draft from text and from multimodal imageDataUrl", async () => {
    const mockItems: BatchProductDraft = [
      {
        name: "Idli Sambar",
        pricePaise: 4000,
        stock: 15,
        category: "Tiffin",
        dietary: "veg",
      },
      {
        name: "Egg Dosa",
        pricePaise: 7000,
        stock: 8,
        category: "Tiffin",
        dietary: "egg",
      },
    ];
    adaption.respondWith({
      status: 200,
      body: {
        id: "chatcmpl-batch-1",
        model: "glm-5.2",
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: JSON.stringify({ items: mockItems }),
            },
          },
        ],
      },
    });

    const textRes = await runWithSellerSession(OWNER_ID, () =>
      postCatalogDraft(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {
          text: "Idli Sambar 40 rupaye 15 plate, Egg Dosa 70 rs 8 plate",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(textRes.status, 200);
    assert.deepEqual(await textRes.json(), mockItems);

    const textReqBody = adaption.requests.at(-1)?.body as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
    };
    assert.equal(typeof textReqBody.messages[1]?.content, "string");
    assert.equal(textReqBody.model, "glm-5.2");

    // Multimodal imageDataUrl request
    const imageRes = await runWithSellerSession(OWNER_ID, () =>
      postCatalogDraft(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {
          imageDataUrl: VALID_PNG_DATA_URI,
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(imageRes.status, 200);
    assert.deepEqual(await imageRes.json(), mockItems);

    const imageReqBody = adaption.requests.at(-1)?.body as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
    };
    assert.equal(imageReqBody.model, "glm-5.3-flash");
    assert.ok(Array.isArray(imageReqBody.messages[1]?.content));
    const parts = imageReqBody.messages[1]!.content as Array<{
      type: string;
      image_url?: { url: string };
    }>;
    assert.equal(parts[0]?.type, "text");
    assert.equal(parts[1]?.type, "image_url");
    assert.equal(parts[1]?.image_url?.url, VALID_PNG_DATA_URI);
  });

  it("rejects empty inputs, unsafe image URLs, and enforces 20 req/min rate limit", async () => {
    const emptyRes = await runWithSellerSession(OWNER_ID, () =>
      postCatalogDraft(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {}),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(emptyRes.status, 400);
    assert.deepEqual(await emptyRes.json(), { error: "draft_input_empty" });

    const badImgRes = await runWithSellerSession(OWNER_ID, () =>
      postCatalogDraft(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {
          imageDataUrl: "http://insecure.example.com/menu.png",
        }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(badImgRes.status, 400);
    assert.deepEqual(await badImgRes.json(), { error: "image_url_invalid" });

    resetRateLimit();
    const ip = "203.0.113.55";
    for (let i = 0; i < 20; i += 1) {
      const res = await runWithSellerSession(OWNER_ID, () =>
        postCatalogDraft(
          jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {}, { ip }),
          { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
        ),
      );
      assert.equal(res.status, 400);
    }

    const limited = await runWithSellerSession(OWNER_ID, () =>
      postCatalogDraft(
        jsonRequest(`/api/seller/${SHOP_SLUG}/catalog-draft`, "POST", {}, { ip }),
        { params: Promise.resolve({ shopSlug: SHOP_SLUG }) },
      ),
    );
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.deepEqual(await limited.json(), { error: "rate_limited" });
  });
});
