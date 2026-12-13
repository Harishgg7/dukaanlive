import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import {
  MAX_ITEM_DESCRIPTION,
  isE164Phone,
  normalizeShopSlug,
  parseNewProductInput,
  parseShopSetupInput,
  suggestShopSlug,
} from "@/lib/validation";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_ID,
  readItems,
  readRevision,
} from "./support/pglite";

/**
 * Self-serve onboarding: the two additive, service-role-only RPCs and the
 * shared onboarding validators. Runs against real Postgres (PGlite) with the
 * production migrations applied unchanged.
 */

const THIRD_OWNER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

type ShopResult = {
  status?: string;
  slug?: string;
  error?: string;
  field?: string;
};

type MenuItem = {
  id: string;
  name: string;
  description: string;
  pricePaise: number;
  stock: number;
  soldOut: boolean;
};

type ItemResult = {
  itemId?: string;
  menu?: { slug: string; name: string; revision: number; items: MenuItem[] };
  error?: string;
  field?: string;
};

function createShopRpc(
  db: PGlite,
  owner: string,
  name: string,
  slug: string,
  phone: string,
): Promise<ShopResult> {
  return callFunction<ShopResult>(
    db,
    "select public.create_shop($1::uuid, $2, $3, $4) as result",
    [owner, name, slug, phone],
  );
}

function addItemRpc(
  db: PGlite,
  slug: string,
  owner: string,
  name: string,
  description: string,
  pricePaise: number,
  stock: number,
): Promise<ItemResult> {
  return callFunction<ItemResult>(
    db,
    "select public.add_shop_item($1, $2::uuid, $3, $4, $5, $6) as result",
    [slug, owner, name, description, pricePaise, stock],
  );
}

async function countShops(db: PGlite, owner: string): Promise<number> {
  const result = await db.query<{ count: number }>(
    "select count(*)::int as count from public.shops where owner_user_id = $1",
    [owner],
  );
  return result.rows[0]?.count ?? 0;
}

async function shopId(db: PGlite, slug: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    "select id from public.shops where slug = $1",
    [slug],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error(`shop ${slug} not found`);
  return id;
}

describe("onboarding validation", () => {
  it("normalises a shop link from the business name", () => {
    assert.equal(suggestShopSlug("Meena's Tiffin!"), "meena-s-tiffin");
    assert.equal(suggestShopSlug("  Home Bakes & Cakes  "), "home-bakes-cakes");
    assert.equal(normalizeShopSlug("---"), "");
    assert.equal(normalizeShopSlug("A".repeat(60)).length, 40);
    assert.equal(normalizeShopSlug("Cake--Corner--"), "cake-corner");
  });

  it("accepts E.164 numbers only", () => {
    assert.equal(isE164Phone("+919876543210"), true);
    assert.equal(isE164Phone("+12025550142"), true);
    assert.equal(isE164Phone("9876543210"), false);
    assert.equal(isE164Phone("+0123456789"), false);
    assert.equal(isE164Phone("+91 98765 43210"), false);
  });

  it("validates and trims shop setup input", () => {
    const parsed = parseShopSetupInput({
      name: "  Meena's Tiffin  ",
      slug: "Meenas Tiffin",
      phone: "+91 98765 43210",
    });
    assert.deepEqual(parsed, {
      ok: true,
      value: {
        name: "Meena's Tiffin",
        slug: "meenas-tiffin",
        phone: "+919876543210",
      },
    });

    assert.deepEqual(parseShopSetupInput({ name: "", slug: "ok-shop", phone: "+919876543210" }), {
      ok: false,
      error: "name_invalid",
    });
    assert.deepEqual(parseShopSetupInput({ name: "Shop", slug: "-", phone: "+919876543210" }), {
      ok: false,
      error: "slug_invalid",
    });
    assert.deepEqual(parseShopSetupInput({ name: "Shop", slug: "shop", phone: "9876543210" }), {
      ok: false,
      error: "phone_invalid",
    });
  });

  it("validates a new product within the documented ranges", () => {
    assert.deepEqual(
      parseNewProductInput({ name: " Chocolate Cake ", pricePaise: 45050, stock: 12 }),
      {
        ok: true,
        value: { name: "Chocolate Cake", description: "", pricePaise: 45050, stock: 12 },
      },
    );

    for (const body of [
      { name: "", pricePaise: 100, stock: 1 },
      { name: "Cake", pricePaise: 99, stock: 1 },
      { name: "Cake", pricePaise: 1_000_001, stock: 1 },
      { name: "Cake", pricePaise: 100.5, stock: 1 },
      { name: "Cake", pricePaise: 100, stock: -1 },
      { name: "Cake", pricePaise: 100, stock: 10_001 },
      { name: "Cake", pricePaise: 100, stock: 1, description: "x".repeat(MAX_ITEM_DESCRIPTION + 1) },
    ]) {
      const parsed = parseNewProductInput(body);
      assert.equal(parsed.ok, false, JSON.stringify(body));
    }
  });
});

describe("create_shop", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, "baker@example.com");
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    await createUser(db, THIRD_OWNER_ID, "existing@example.com");
  });

  after(async () => {
    await db.close();
  });

  it("creates exactly one shop owned by the verified account", async () => {
    const result = await createShopRpc(
      db,
      OWNER_ID,
      "  Sweet Corner  ",
      "sweet-corner",
      "+919876543210",
    );

    assert.deepEqual(result, { status: "created", slug: "sweet-corner" });

    const shop = await db.query<{
      name: string;
      phone: string;
      revision: number;
      owner_user_id: string;
    }>(
      "select name, phone, revision, owner_user_id from public.shops where slug = $1",
      ["sweet-corner"],
    );
    assert.equal(shop.rows[0]?.name, "Sweet Corner");
    assert.equal(shop.rows[0]?.phone, "+919876543210");
    assert.equal(shop.rows[0]?.revision, 1);
    assert.equal(shop.rows[0]?.owner_user_id, OWNER_ID);
    assert.equal(await countShops(db, OWNER_ID), 1);
  });

  it("returns the existing shop on a repeat submit and creates no second one", async () => {
    const result = await createShopRpc(
      db,
      OWNER_ID,
      "Sweet Corner Again",
      "sweet-corner-two",
      "+919876543211",
    );

    assert.deepEqual(result, { status: "existing", slug: "sweet-corner" });
    assert.equal(await countShops(db, OWNER_ID), 1);
  });

  it("reports a link owned by another seller without writing anything", async () => {
    const result = await createShopRpc(
      db,
      OTHER_OWNER_ID,
      "Sweet Corner Copy",
      "sweet-corner",
      "+919876543212",
    );

    assert.deepEqual(result, { status: "slug_taken" });
    assert.equal(await countShops(db, OTHER_OWNER_ID), 0);
  });

  it("treats a shop created before onboarding as the seller's shop", async () => {
    await createShop(db, {
      slug: "legacy-tiffin",
      name: "Legacy Tiffin",
      ownerId: THIRD_OWNER_ID,
      items: [{ id: "dosa", name: "Dosa", pricePaise: 5000, stock: 5 }],
    });

    const result = await createShopRpc(
      db,
      THIRD_OWNER_ID,
      "Legacy Tiffin Renamed",
      "legacy-tiffin-two",
      "+919876543213",
    );

    assert.deepEqual(result, { status: "existing", slug: "legacy-tiffin" });
    assert.equal(await countShops(db, THIRD_OWNER_ID), 1);
    // The pre-existing shop and its items are untouched.
    assert.equal((await readItems(db, await shopId(db, "legacy-tiffin"))).length, 1);
  });

  it("rejects invalid details before writing", async () => {
    const invalidSlug = await createShopRpc(
      db,
      OTHER_OWNER_ID,
      "Bad Link",
      "Not A Slug",
      "+919876543214",
    );
    assert.equal(invalidSlug.error, "validation");
    assert.equal(invalidSlug.field, "slug");

    const invalidPhone = await createShopRpc(
      db,
      OTHER_OWNER_ID,
      "Bad Phone",
      "bad-phone",
      "98765",
    );
    assert.equal(invalidPhone.error, "validation");
    assert.equal(invalidPhone.field, "phone");

    const invalidName = await createShopRpc(
      db,
      OTHER_OWNER_ID,
      "   ",
      "empty-name",
      "+919876543214",
    );
    assert.equal(invalidName.error, "validation");
    assert.equal(invalidName.field, "name");

    assert.equal(await countShops(db, OTHER_OWNER_ID), 0);
  });

  it("is executable only by service_role", async () => {
    const privileges = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(
      `select has_function_privilege('anon', 'public.create_shop(uuid,text,text,text)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.create_shop(uuid,text,text,text)', 'execute') as authenticated,
              has_function_privilege('service_role', 'public.create_shop(uuid,text,text,text)', 'execute') as service`,
    );
    assert.equal(privileges.rows[0]?.anon, false);
    assert.equal(privileges.rows[0]?.authenticated, false);
    assert.equal(privileges.rows[0]?.service, true);

    await db.exec("set role anon");
    try {
      await assert.rejects(() =>
        db.query("select public.create_shop($1::uuid, $2, $3, $4)", [
          OTHER_OWNER_ID,
          "Anon Shop",
          "anon-shop",
          "+919876543215",
        ]),
      );
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("add_shop_item", () => {
  let db: PGlite;
  let sweetCornerId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, "baker@example.com");
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    await createShopRpc(db, OWNER_ID, "Sweet Corner", "sweet-corner", "+919876543210");
    sweetCornerId = await shopId(db, "sweet-corner");
  });

  after(async () => {
    await db.close();
  });

  it("adds a product with a generated id and bumps the revision", async () => {
    const result = await addItemRpc(
      db,
      "sweet-corner",
      OWNER_ID,
      "Chocolate Cake",
      "Egg-free, 500 g",
      45050,
      12,
    );

    assert.equal(result.error, undefined);
    assert.match(
      result.itemId ?? "",
      /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/,
      "item id must satisfy the shop_items id constraint",
    );
    assert.equal(result.menu?.revision, 2);

    const item = result.menu?.items.find((entry) => entry.id === result.itemId);
    assert.deepEqual(item, {
      id: result.itemId,
      name: "Chocolate Cake",
      description: "Egg-free, 500 g",
      pricePaise: 45050,
      stock: 12,
      soldOut: false,
    });
    assert.equal(await readRevision(db, sweetCornerId), 2);
  });

  it("gives a second product with the same name its own id", async () => {
    const first = await addItemRpc(
      db,
      "sweet-corner",
      OWNER_ID,
      "Chocolate Cake",
      "",
      45050,
      5,
    );
    const second = await addItemRpc(
      db,
      "sweet-corner",
      OWNER_ID,
      "Chocolate Cake",
      "",
      47000,
      3,
    );

    assert.notEqual(first.itemId, second.itemId);
    assert.equal(second.menu?.items.length, 3);
    assert.equal(second.menu?.revision, 4);
  });

  it("saves zero stock as sold out", async () => {
    const result = await addItemRpc(
      db,
      "sweet-corner",
      OWNER_ID,
      "Veg Puff",
      "Ready at 5 pm",
      2500,
      0,
    );

    const item = result.menu?.items.find((entry) => entry.id === result.itemId);
    assert.equal(item?.soldOut, true);
    assert.equal(item?.stock, 0);
  });

  it("keeps the public menu JSON free of the seller phone number", async () => {
    const result = await db.query<{ menu: Record<string, unknown> }>(
      "select public.menu_json($1::uuid) as menu",
      [sweetCornerId],
    );
    const menu = result.rows[0]?.menu;
    assert.ok(menu);
    assert.deepEqual(Object.keys(menu).sort(), ["items", "name", "revision", "slug"]);
    assert.equal(JSON.stringify(menu).includes("+919876543210"), false);
  });

  it("refuses a shop the caller does not own", async () => {
    const before = await readItems(db, sweetCornerId);
    const result = await addItemRpc(
      db,
      "sweet-corner",
      OTHER_OWNER_ID,
      "Stolen Cake",
      "",
      10000,
      1,
    );

    assert.deepEqual(result, { error: "not_found" });
    assert.deepEqual(await readItems(db, sweetCornerId), before);
  });

  it("rejects out-of-range values and writes nothing", async () => {
    const revisionBefore = await readRevision(db, sweetCornerId);
    const countBefore = (await readItems(db, sweetCornerId)).length;

    for (const [name, pricePaise, stock] of [
      ["", 100, 1],
      ["Cake", 99, 1],
      ["Cake", 1_000_001, 1],
      ["Cake", 100, -1],
      ["Cake", 100, 10_001],
    ] as Array<[string, number, number]>) {
      const result = await addItemRpc(db, "sweet-corner", OWNER_ID, name, "", pricePaise, stock);
      assert.equal(result.error, "validation", `${name}/${pricePaise}/${stock}`);
    }

    const longDescription = await addItemRpc(
      db,
      "sweet-corner",
      OWNER_ID,
      "Cake",
      "x".repeat(MAX_ITEM_DESCRIPTION + 1),
      10000,
      1,
    );
    assert.equal(longDescription.error, "validation");
    assert.equal(longDescription.field, "description");

    assert.equal(await readRevision(db, sweetCornerId), revisionBefore);
    assert.equal((await readItems(db, sweetCornerId)).length, countBefore);
  });

  it("is executable only by service_role", async () => {
    const privileges = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(
      `select has_function_privilege('anon', 'public.add_shop_item(text,uuid,text,text,integer,integer)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.add_shop_item(text,uuid,text,text,integer,integer)', 'execute') as authenticated,
              has_function_privilege('service_role', 'public.add_shop_item(text,uuid,text,text,integer,integer)', 'execute') as service`,
    );
    assert.equal(privileges.rows[0]?.anon, false);
    assert.equal(privileges.rows[0]?.authenticated, false);
    assert.equal(privileges.rows[0]?.service, true);

    await db.exec("set role authenticated");
    try {
      await assert.rejects(() =>
        db.query("select public.add_shop_item($1, $2::uuid, $3, $4, $5, $6)", [
          "sweet-corner",
          OWNER_ID,
          "Cake",
          "",
          10000,
          1,
        ]),
      );
    } finally {
      await db.exec("reset role");
    }
  });
});
