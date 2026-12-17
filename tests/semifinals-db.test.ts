import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import {
  callFunction,
  createShop,
  createTestDatabase,
  createUser,
  OTHER_OWNER_ID,
  OWNER_EMAIL,
  OWNER_ID,
  readRevision,
  requestHash,
} from "./support/pglite";

type MenuV2Item = {
  id: string;
  name: string;
  description: string;
  pricePaise: number;
  stock: number;
  soldOut: boolean;
  category: string;
  dietary: "veg" | "egg" | "non_veg";
  imageUrl: string;
  archived: boolean;
  position: number;
};

type MenuV2 = {
  slug: string;
  name: string;
  revision: number;
  isOpen: boolean;
  pausedReason: string;
  orderHours: string;
  categories: string[];
  items: MenuV2Item[];
};

type ShopSettingsJson = {
  name: string;
  phone: string;
  upiId: string | null;
  isOpen: boolean;
  pausedReason: string;
  orderHours: string;
};

type SettingsRpcResult = {
  settings?: ShopSettingsJson;
  menu?: MenuV2;
  error?: string;
};

type CheckoutV2Result = {
  replayed?: boolean;
  shopName?: string;
  shopPhone?: string;
  shopUpiId?: string | null;
  pausedReason?: string;
  order?: {
    orderId: string;
    totalPaise: number;
    statusCapability?: string;
    fulfillmentType?: string;
    pickupSlot?: string;
    buyerNote?: string;
    upiId?: string;
    lines: Array<{
      itemId: string;
      name: string;
      quantity: number;
      unitPricePaise: number;
    }>;
  };
  error?: string;
  itemId?: string;
};

type SellerOrderJson = {
  orderId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  fulfillmentType: string;
  pickupSlot: string;
  buyerNote: string;
  buyerPhone: string;
};

type AddItemV2Result = {
  itemId?: string;
  menu?: MenuV2;
  error?: string;
  field?: string;
};

type CatalogUpdateResult = {
  menu?: MenuV2;
  error?: string;
  revision?: number;
  itemId?: string;
};

type TemplateJson = {
  id: string;
  name: string;
  itemsSnapshot: Array<{
    itemId: string;
    name: string;
    pricePaise: number;
    stock: number;
    soldOut: boolean;
    category: string;
    dietary: string;
  }>;
  createdAt: string;
};

type SaveTemplateResult = {
  template?: TemplateJson;
  error?: string;
};

type ApplyTemplateResult = {
  menu?: MenuV2;
  appliedCount?: number;
  error?: string;
};

type DeleteTemplateResult = {
  deleted?: boolean;
  templateId?: string;
  error?: string;
};

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

const VALID_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("semifinals schema authorization and grants", () => {
  let db: PGlite;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
  });

  after(async () => {
    await db.close();
  });

  it("locks down menu_templates and new v2 RPCs to service_role only", async () => {
    const rls = await db.query<{ enabled: boolean }>(
      "select relrowsecurity as enabled from pg_class where oid = 'public.menu_templates'::regclass",
    );
    assert.equal(rls.rows[0]?.enabled, true);

    const tablePrivs = await db.query<{
      anon: boolean;
      authenticated: boolean;
      service: boolean;
    }>(
      `select has_table_privilege('anon', 'public.menu_templates', 'select') as anon,
              has_table_privilege('authenticated', 'public.menu_templates', 'select') as authenticated,
              has_table_privilege('service_role', 'public.menu_templates', 'select') as service`,
    );
    assert.equal(tablePrivs.rows[0]?.anon, false);
    assert.equal(tablePrivs.rows[0]?.authenticated, false);
    assert.equal(tablePrivs.rows[0]?.service, true);

    const signatures = [
      "public.menu_json_v2(uuid,boolean)",
      "public.seller_shop_settings_json(uuid)",
      "public.checkout_order_v2(text,uuid,text,jsonb,text,text,text,text,text,text,text)",
      "public.add_shop_item_v2(text,uuid,text,text,integer,integer,text,text,text)",
      "public.update_shop_settings(text,uuid,jsonb)",
      "public.update_shop_items_catalog(text,uuid,integer,jsonb,jsonb)",
      "public.publish_menu_v2(text,uuid,integer,jsonb,jsonb)",
      "public.save_menu_template(text,uuid,text)",
      "public.apply_menu_template(text,uuid,uuid)",
      "public.delete_menu_template(text,uuid,uuid)",
    ];

    for (const sig of signatures) {
      const privs = await db.query<{
        anon: boolean;
        authenticated: boolean;
        service: boolean;
      }>(
        `select has_function_privilege('anon', $1, 'execute') as anon,
                has_function_privilege('authenticated', $1, 'execute') as authenticated,
                has_function_privilege('service_role', $1, 'execute') as service`,
        [sig],
      );
      assert.equal(privs.rows[0]?.anon, false, `anon must not execute ${sig}`);
      assert.equal(
        privs.rows[0]?.authenticated,
        false,
        `authenticated must not execute ${sig}`,
      );
      assert.equal(privs.rows[0]?.service, true, `service_role must execute ${sig}`);
    }
  });
});

describe("update_shop_settings and menu_json_v2", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    shopId = await createShop(db, {
      slug: "settings-shop",
      name: "Settings Kitchen",
      phone: "+919811112222",
      ownerId: OWNER_ID,
      revision: 1,
      items: [
        { id: "idli", name: "Idli", pricePaise: 4000, stock: 10 },
        { id: "vada", name: "Vada", pricePaise: 3000, stock: 8 },
      ],
    });
    await db.query(
      "update public.shop_items set category = 'Breakfast', archived = false where shop_id = $1 and id = 'idli'",
      [shopId],
    );
    await db.query(
      "update public.shop_items set category = 'Evening Only', archived = true where shop_id = $1 and id = 'vada'",
      [shopId],
    );
  });

  after(async () => {
    await db.close();
  });

  it("updates upiId, isOpen, pausedReason and orderHours and bumps revision", async () => {
    const res = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      [
        "settings-shop",
        OWNER_ID,
        JSON.stringify({
          upiId: "meena.kitchen@okicici",
          isOpen: false,
          pausedReason: "Preparing fresh evening batch",
          orderHours: "7 AM - 11 AM, 5 PM - 8 PM",
        }),
      ],
    );

    assert.equal(res.error, undefined);
    assert.deepEqual(res.settings, {
      name: "Settings Kitchen",
      phone: "+919811112222",
      upiId: "meena.kitchen@okicici",
      isOpen: false,
      pausedReason: "Preparing fresh evening batch",
      orderHours: "7 AM - 11 AM, 5 PM - 8 PM",
    });
    assert.equal(await readRevision(db, shopId), 2);
  });

  it("projects public menu_json_v2 without archived items, phone or upiId", async () => {
    const publicMenu = await callFunction<MenuV2>(
      db,
      "select public.menu_json_v2($1::uuid, false) as result",
      [shopId],
    );

    assert.equal(publicMenu.slug, "settings-shop");
    assert.equal(publicMenu.isOpen, false);
    assert.equal(publicMenu.pausedReason, "Preparing fresh evening batch");
    assert.equal(publicMenu.orderHours, "7 AM - 11 AM, 5 PM - 8 PM");
    assert.deepEqual(publicMenu.categories, ["Breakfast"]);
    assert.deepEqual(
      publicMenu.items.map((item) => item.id),
      ["idli"],
    );

    const serialized = JSON.stringify(publicMenu);
    assert.equal("phone" in publicMenu, false);
    assert.equal("upiId" in publicMenu, false);
    assert.equal(serialized.includes("+919811112222"), false);
    assert.equal(serialized.includes("meena.kitchen@okicici"), false);

    // Seller projection includes archived items, while still keeping settings separate
    const sellerMenu = await callFunction<MenuV2>(
      db,
      "select public.menu_json_v2($1::uuid, true) as result",
      [shopId],
    );
    assert.deepEqual(
      sellerMenu.items.map((item) => item.id),
      ["idli", "vada"],
    );
    assert.equal(sellerMenu.items[1]?.archived, true);

    const settings = await callFunction<ShopSettingsJson>(
      db,
      "select public.seller_shop_settings_json($1::uuid) as result",
      [shopId],
    );
    assert.equal(settings.phone, "+919811112222");
    assert.equal(settings.upiId, "meena.kitchen@okicici");
  });

  it("clears upiId with null/empty string and rejects invalid settings or foreign owners", async () => {
    const invalidUpi = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["settings-shop", OWNER_ID, JSON.stringify({ upiId: "not-a-vpa" })],
    );
    assert.equal(invalidUpi.error, "upi_id_invalid");

    const unknownField = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["settings-shop", OWNER_ID, JSON.stringify({ slug: "hacked" })],
    );
    assert.equal(unknownField.error, "unknown_field");

    const empty = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["settings-shop", OWNER_ID, JSON.stringify({})],
    );
    assert.equal(empty.error, "settings_empty");

    const foreign = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["settings-shop", OTHER_OWNER_ID, JSON.stringify({ isOpen: true })],
    );
    assert.deepEqual(foreign, { error: "not_found" });

    const cleared = await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["settings-shop", OWNER_ID, JSON.stringify({ upiId: "" })],
    );
    assert.equal(cleared.settings?.upiId, null);
  });
});

describe("checkout_order_v2 pickup, UPI, paused shop and idempotency", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    shopId = await createShop(db, {
      slug: "pickup-shop",
      name: "Pickup Kitchen",
      phone: "+919800001111",
      ownerId: OWNER_ID,
      revision: 1,
      items: [
        { id: "dosa", name: "Masala Dosa", pricePaise: 7000, stock: 5 },
        { id: "archived-dish", name: "Old Dish", pricePaise: 5000, stock: 5 },
      ],
    });
    await db.query(
      "update public.shop_items set archived = true where shop_id = $1 and id = 'archived-dish'",
      [shopId],
    );
    await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      ["pickup-shop", OWNER_ID, JSON.stringify({ upiId: "pickup.shop@ybl", isOpen: true })],
    );
  });

  after(async () => {
    await db.close();
  });

  it("places a pickup UPI order without exposing UPI ID on unconfirmed receipt and reveals it only via capability after confirmation", async () => {
    const key = uuid(101);
    const hash = requestHash("1");
    const res = await callFunction<CheckoutV2Result>(
      db,
      `select public.checkout_order_v2(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
      ) as result`,
      [
        "pickup-shop",
        key,
        hash,
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Priya Nair",
        "Pickup",
        "upi",
        "pickup",
        "6:30 PM - 7:00 PM",
        "Less spicy chutney please",
        "+919876543210",
      ],
    );

    assert.equal(res.error, undefined);
    assert.equal(res.replayed, false);
    assert.equal("shopUpiId" in res, false);
    assert.equal(res.shopUpiId, undefined);
    assert.equal(res.order?.totalPaise, 14000);
    assert.equal(res.order?.fulfillmentType, "pickup");
    assert.equal(res.order?.pickupSlot, "6:30 PM - 7:00 PM");
    assert.equal(res.order?.buyerNote, "Less spicy chutney please");
    assert.equal("upiId" in (res.order ?? {}), false);
    assert.equal(res.order?.upiId, undefined);
    assert.ok(res.order?.statusCapability);

    // Direct order_receipt_json and checkout_order_v3 also omit UPI IDs on unconfirmed orders
    const directReceipt = await callFunction<Record<string, unknown>>(
      db,
      "select public.order_receipt_json($1::uuid) as result",
      [res.order?.orderId],
    );
    assert.equal("upiId" in directReceipt, false);
    assert.equal("shopUpiId" in directReceipt, false);

    const v3Unconfirmed = await callFunction<CheckoutV2Result>(
      db,
      `select public.checkout_order_v3(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, null, 0
      ) as result`,
      [
        "pickup-shop",
        uuid(104),
        requestHash("4"),
        JSON.stringify([{ itemId: "dosa", quantity: 1 }]),
        "Kiran",
        "Pickup",
        "upi",
        "pickup",
        "7:00 PM - 7:30 PM",
        "",
        "+919876543211",
      ],
    );
    assert.equal(v3Unconfirmed.error, undefined);
    assert.equal("shopUpiId" in v3Unconfirmed, false);
    assert.equal("upiId" in (v3Unconfirmed.order ?? {}), false);

    // Unconfirmed order must NOT expose UPI payment details via capability (or orderId)
    const beforeConfirmPayment = await db.query<{ result: unknown }>(
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [res.order?.statusCapability],
    );
    assert.equal(beforeConfirmPayment.rows[0]?.result, null);

    const byOrderId = await db.query<{ result: unknown }>(
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [res.order?.orderId],
    );
    assert.equal(byOrderId.rows[0]?.result, null);

    // Seller confirm reveals UPI payment instructions via capability (while receipt still omits it)
    await callFunction(
      db,
      "select public.confirm_order($1, $2::uuid, $3::uuid) as result",
      ["pickup-shop", OWNER_ID, res.order?.orderId],
    );
    const afterConfirmPayment = await db.query<{ result: unknown }>(
      "select public.order_upi_payment_by_capability($1::uuid) as result",
      [res.order?.statusCapability],
    );
    assert.deepEqual(afterConfirmPayment.rows[0]?.result, {
      upiId: "pickup.shop@ybl",
      amountPaise: 14000,
    });

    const sellerOrder = await callFunction<SellerOrderJson>(
      db,
      "select public.seller_order_json($1::uuid) as result",
      [res.order?.orderId],
    );
    assert.equal(sellerOrder.fulfillmentType, "pickup");
    assert.equal(sellerOrder.pickupSlot, "6:30 PM - 7:00 PM");
    assert.equal(sellerOrder.buyerNote, "Less spicy chutney please");
    assert.equal(sellerOrder.buyerPhone, "+919876543210");
  });

  it("rejects archived items during checkout", async () => {
    const res = await callFunction<CheckoutV2Result>(
      db,
      `select public.checkout_order_v2(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
      ) as result`,
      [
        "pickup-shop",
        uuid(102),
        requestHash("2"),
        JSON.stringify([{ itemId: "archived-dish", quantity: 1 }]),
        "Buyer",
        "A-1",
        "cod",
        "delivery",
        "",
        "",
        "",
      ],
    );
    assert.deepEqual(res, { error: "unknown_item", itemId: "archived-dish" });
  });

  it("rejects new checkouts when paused while replaying an earlier order succeeds", async () => {
    await callFunction<SettingsRpcResult>(
      db,
      "select public.update_shop_settings($1, $2::uuid, $3::jsonb) as result",
      [
        "pickup-shop",
        OWNER_ID,
        JSON.stringify({ isOpen: false, pausedReason: "Kitchen closed for lunch break" }),
      ],
    );

    const blocked = await callFunction<CheckoutV2Result>(
      db,
      `select public.checkout_order_v2(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
      ) as result`,
      [
        "pickup-shop",
        uuid(103),
        requestHash("3"),
        JSON.stringify([{ itemId: "dosa", quantity: 1 }]),
        "New Buyer",
        "C-101",
        "upi",
        "delivery",
        "",
        "",
        "",
      ],
    );
    assert.deepEqual(blocked, {
      error: "shop_paused",
      pausedReason: "Kitchen closed for lunch break",
    });

    // Idempotent replay of uuid(101) placed before pausing still succeeds!
    const replay = await callFunction<CheckoutV2Result>(
      db,
      `select public.checkout_order_v2(
        $1, $2::uuid, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11
      ) as result`,
      [
        "pickup-shop",
        uuid(101),
        requestHash("1"),
        JSON.stringify([{ itemId: "dosa", quantity: 2 }]),
        "Priya Nair",
        "Pickup",
        "upi",
        "pickup",
        "6:30 PM - 7:00 PM",
        "Less spicy chutney please",
        "+919876543210",
      ],
    );
    assert.equal(replay.error, undefined);
    assert.equal(replay.replayed, true);
    assert.equal("shopUpiId" in replay, false);
    assert.equal(replay.shopUpiId, undefined);
    assert.equal("upiId" in (replay.order ?? {}), false);
    assert.equal(replay.order?.upiId, undefined);
    assert.equal(replay.order?.totalPaise, 14000);
  });
});

describe("add_shop_item_v2 and update_shop_items_catalog", () => {
  let db: PGlite;
  let shopId: string;
  let itemAId: string;
  let itemBId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    shopId = await createShop(db, {
      slug: "catalog-shop",
      name: "Catalog Shop",
      ownerId: OWNER_ID,
      revision: 1,
      items: [],
    });
  });

  after(async () => {
    await db.close();
  });

  it("adds items with category, dietary and safe imageUrl and rejects invalid metadata", async () => {
    const first = await callFunction<AddItemV2Result>(
      db,
      "select public.add_shop_item_v2($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9) as result",
      [
        "catalog-shop",
        OWNER_ID,
        "Egg Bhurji",
        "Spiced scrambled eggs",
        8500,
        6,
        "Breakfast",
        "egg",
        "https://cdn.example.com/egg-bhurji.jpg",
      ],
    );
    assert.equal(first.error, undefined);
    assert.ok(first.itemId);
    itemAId = first.itemId;
    assert.equal(first.menu?.revision, 2);

    const second = await callFunction<AddItemV2Result>(
      db,
      "select public.add_shop_item_v2($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9) as result",
      [
        "catalog-shop",
        OWNER_ID,
        "Chicken Roll",
        "",
        12000,
        4,
        "Rolls",
        "non_veg",
        VALID_PNG_DATA_URI,
      ],
    );
    assert.equal(second.error, undefined);
    assert.ok(second.itemId);
    itemBId = second.itemId;
    assert.equal(second.menu?.revision, 3);

    const added = second.menu?.items.find((i) => i.id === itemBId);
    assert.equal(added?.category, "Rolls");
    assert.equal(added?.dietary, "non_veg");
    assert.equal(added?.imageUrl, VALID_PNG_DATA_URI);

    const badDietary = await callFunction<AddItemV2Result>(
      db,
      "select public.add_shop_item_v2($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9) as result",
      ["catalog-shop", OWNER_ID, "Tea", "", 2000, 5, "", "vegan", ""],
    );
    assert.equal(badDietary.error, "validation");
    assert.equal(badDietary.field, "dietary");

    const badImage = await callFunction<AddItemV2Result>(
      db,
      "select public.add_shop_item_v2($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9) as result",
      [
        "catalog-shop",
        OWNER_ID,
        "Tea",
        "",
        2000,
        5,
        "",
        "veg",
        "http://insecure.example.com/a.jpg",
      ],
    );
    assert.equal(badImage.error, "validation");
    assert.equal(badImage.field, "imageUrl");
  });

  it("updates name, category, dietary, imageUrl, reorders, archives and restores", async () => {
    const updated = await callFunction<CatalogUpdateResult>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, $5::jsonb) as result",
      [
        "catalog-shop",
        OWNER_ID,
        3,
        JSON.stringify([
          {
            itemId: itemAId,
            name: "Masala Egg Bhurji",
            category: "Specials",
            dietary: "egg",
            imageUrl: VALID_PNG_DATA_URI,
            pricePaise: 9000,
          },
          {
            itemId: itemBId,
            archived: true,
          },
        ]),
        JSON.stringify([itemBId, itemAId]),
      ],
    );

    assert.equal(updated.error, undefined);
    assert.equal(updated.menu?.revision, 4);
    assert.deepEqual(
      updated.menu?.items.map((item) => item.id),
      [itemBId, itemAId],
    );

    const patchedA = updated.menu?.items.find((item) => item.id === itemAId);
    assert.equal(patchedA?.name, "Masala Egg Bhurji");
    assert.equal(patchedA?.category, "Specials");
    assert.equal(patchedA?.imageUrl, VALID_PNG_DATA_URI);
    assert.equal(patchedA?.pricePaise, 9000);
    assert.equal(patchedA?.position, 1);

    const archivedB = updated.menu?.items.find((item) => item.id === itemBId);
    assert.equal(archivedB?.archived, true);
    assert.equal(archivedB?.position, 0);

    // Public menu hides archived itemB
    const publicMenu = await callFunction<MenuV2>(
      db,
      "select public.menu_json_v2($1::uuid, false) as result",
      [shopId],
    );
    assert.deepEqual(
      publicMenu.items.map((item) => item.id),
      [itemAId],
    );

    // Restore itemB
    const restored = await callFunction<CatalogUpdateResult>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, null) as result",
      [
        "catalog-shop",
        OWNER_ID,
        4,
        JSON.stringify([{ itemId: itemBId, archived: false }]),
      ],
    );
    assert.equal(restored.error, undefined);
    assert.equal(restored.menu?.revision, 5);
    assert.equal(
      restored.menu?.items.find((item) => item.id === itemBId)?.archived,
      false,
    );
  });

  it("rejects stale revisions and foreign owners without mutating data", async () => {
    const stale = await callFunction<CatalogUpdateResult>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, null) as result",
      [
        "catalog-shop",
        OWNER_ID,
        4,
        JSON.stringify([{ itemId: itemAId, name: "Stale Name" }]),
      ],
    );
    assert.deepEqual(stale, { error: "stale_revision", revision: 5 });

    const foreign = await callFunction<CatalogUpdateResult>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, null) as result",
      [
        "catalog-shop",
        OTHER_OWNER_ID,
        5,
        JSON.stringify([{ itemId: itemAId, name: "Hijacked" }]),
      ],
    );
    assert.deepEqual(foreign, { error: "not_found" });
    assert.equal(await readRevision(db, shopId), 5);
  });
});

describe("menu templates (save, apply, delete)", () => {
  let db: PGlite;
  let shopId: string;

  before(async () => {
    db = await createTestDatabase();
    await createUser(db, OWNER_ID, OWNER_EMAIL);
    await createUser(db, OTHER_OWNER_ID, "other@example.com");
    shopId = await createShop(db, {
      slug: "template-shop",
      name: "Template Kitchen",
      ownerId: OWNER_ID,
      revision: 1,
      items: [
        { id: "poha", name: "Poha", pricePaise: 4000, stock: 10 },
        { id: "chai", name: "Masala Chai", pricePaise: 2000, stock: 25 },
        { id: "old-item", name: "Old Item", pricePaise: 1000, stock: 5 },
      ],
    });
    await db.query(
      "update public.shop_items set category = 'Morning', dietary = 'veg' where shop_id = $1 and id = 'poha'",
      [shopId],
    );
    await db.query(
      "update public.shop_items set archived = true where shop_id = $1 and id = 'old-item'",
      [shopId],
    );
  });

  after(async () => {
    await db.close();
  });

  it("saves non-archived items, applies snapshot after edits, and deletes cleanly", async () => {
    const saved = await callFunction<SaveTemplateResult>(
      db,
      "select public.save_menu_template($1, $2::uuid, $3) as result",
      ["template-shop", OWNER_ID, "  Wednesday Breakfast  "],
    );
    assert.equal(saved.error, undefined);
    assert.ok(saved.template);
    const templateId = saved.template.id;
    assert.equal(saved.template.name, "Wednesday Breakfast");
    assert.deepEqual(
      saved.template.itemsSnapshot.map((i) => i.itemId),
      ["poha", "chai"],
    );

    // Mutate catalog prices/stock/soldOut
    const mutated = await callFunction<CatalogUpdateResult>(
      db,
      "select public.update_shop_items_catalog($1, $2::uuid, $3, $4::jsonb, null) as result",
      [
        "template-shop",
        OWNER_ID,
        1,
        JSON.stringify([
          { itemId: "poha", pricePaise: 5500, stock: 0, soldOut: true },
          { itemId: "chai", pricePaise: 2500, stock: 2 },
        ]),
      ],
    );
    assert.equal(mutated.menu?.revision, 2);

    // Apply saved template -> restores prices, stock, soldOut and bumps revision
    const applied = await callFunction<ApplyTemplateResult>(
      db,
      "select public.apply_menu_template($1, $2::uuid, $3::uuid) as result",
      ["template-shop", OWNER_ID, templateId],
    );
    assert.equal(applied.error, undefined);
    assert.equal(applied.appliedCount, 2);
    assert.equal(applied.menu?.revision, 3);

    const poha = applied.menu?.items.find((i) => i.id === "poha");
    assert.equal(poha?.pricePaise, 4000);
    assert.equal(poha?.stock, 10);
    assert.equal(poha?.soldOut, false);

    const chai = applied.menu?.items.find((i) => i.id === "chai");
    assert.equal(chai?.pricePaise, 2000);
    assert.equal(chai?.stock, 25);

    // Foreign owner cannot apply or delete
    const foreignApply = await callFunction<ApplyTemplateResult>(
      db,
      "select public.apply_menu_template($1, $2::uuid, $3::uuid) as result",
      ["template-shop", OTHER_OWNER_ID, templateId],
    );
    assert.deepEqual(foreignApply, { error: "not_found" });

    const foreignDelete = await callFunction<DeleteTemplateResult>(
      db,
      "select public.delete_menu_template($1, $2::uuid, $3::uuid) as result",
      ["template-shop", OTHER_OWNER_ID, templateId],
    );
    assert.deepEqual(foreignDelete, { error: "not_found" });

    // Owner deletes template
    const deleted = await callFunction<DeleteTemplateResult>(
      db,
      "select public.delete_menu_template($1, $2::uuid, $3::uuid) as result",
      ["template-shop", OWNER_ID, templateId],
    );
    assert.deepEqual(deleted, { deleted: true, templateId });

    // Deleting again returns not_found
    const deletedAgain = await callFunction<DeleteTemplateResult>(
      db,
      "select public.delete_menu_template($1, $2::uuid, $3::uuid) as result",
      ["template-shop", OWNER_ID, templateId],
    );
    assert.deepEqual(deletedAgain, { error: "not_found" });
  });

  it("enforces the 20-template cap per shop", async () => {
    for (let i = 1; i <= 20; i += 1) {
      const res = await callFunction<SaveTemplateResult>(
        db,
        "select public.save_menu_template($1, $2::uuid, $3) as result",
        ["template-shop", OWNER_ID, `Template ${i}`],
      );
      assert.equal(res.error, undefined);
    }

    const overflow = await callFunction<SaveTemplateResult>(
      db,
      "select public.save_menu_template($1, $2::uuid, $3) as result",
      ["template-shop", OWNER_ID, "Template 21"],
    );
    assert.deepEqual(overflow, { error: "too_many_templates" });
  });
});
