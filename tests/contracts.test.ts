import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MenuProposal, OrderRequest } from "@/lib/contracts";
import {
  FIXTURE_MENU,
  FIXTURE_ORDER_REQUEST,
  FIXTURE_PROPOSAL,
  FIXTURE_SELLER_SHOP,
  FIXTURE_SHOP_SLUG,
  getFixtureMenu,
  getFixtureProposal,
  getFixtureSellerShop,
} from "@/lib/fixtures";
import { formatPaise } from "@/lib/money";
import {
  canonicalOrderRequestJson,
  isShopSlug,
  isUuid,
  MAX_PROPOSAL_TEXT,
  parseMenuProposal,
  parseOrderRequest,
  parseProposalText,
  parseSellerOrderPatch,
  validateProposalAgainstMenu,
} from "@/lib/validation";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

function orderRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...FIXTURE_ORDER_REQUEST, ...overrides };
}

function proposal(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...FIXTURE_PROPOSAL, ...overrides };
}

describe("order request validation", () => {
  it("accepts the fixture request and trims text fields", () => {
    const parsed = parseOrderRequest(
      orderRequest({ buyerName: "  Aarti Sharma  ", flatNumber: " B-402 " }),
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.buyerName, "Aarti Sharma");
    assert.equal(parsed.value.flatNumber, "B-402");
    assert.equal(parsed.value.items.length, 2);
  });

  it("rejects non-objects, bad keys, empty or duplicate items", () => {
    assert.deepEqual(parseOrderRequest(null), { ok: false, error: "body_must_be_object" });
    assert.deepEqual(parseOrderRequest(orderRequest({ idempotencyKey: "not-a-uuid" })), {
      ok: false,
      error: "idempotency_key_invalid",
    });
    assert.deepEqual(parseOrderRequest(orderRequest({ items: [] })), {
      ok: false,
      error: "items_invalid",
    });
    assert.deepEqual(
      parseOrderRequest(
        orderRequest({
          items: Array.from({ length: 11 }, (_, index) => ({
            itemId: `item-${index}`,
            quantity: 1,
          })),
        }),
      ),
      { ok: false, error: "items_invalid" },
    );
    assert.deepEqual(
      parseOrderRequest(
        orderRequest({
          items: [
            { itemId: "dosa", quantity: 1 },
            { itemId: "dosa", quantity: 2 },
          ],
        }),
      ),
      { ok: false, error: "items_invalid" },
    );
  });

  it("enforces quantity, buyer and payment limits", () => {
    assert.deepEqual(
      parseOrderRequest(orderRequest({ items: [{ itemId: "dosa", quantity: 0 }] })),
      { ok: false, error: "quantity_invalid" },
    );
    assert.deepEqual(
      parseOrderRequest(orderRequest({ items: [{ itemId: "dosa", quantity: 11 }] })),
      { ok: false, error: "quantity_invalid" },
    );
    assert.deepEqual(
      parseOrderRequest(
        orderRequest({
          items: [
            { itemId: "dosa", quantity: 7 },
            { itemId: "lemon-rice", quantity: 7 },
            { itemId: "idli", quantity: 7 },
          ],
        }),
      ),
      { ok: false, error: "quantity_invalid" },
    );
    assert.deepEqual(parseOrderRequest(orderRequest({ buyerName: "   " })), {
      ok: false,
      error: "buyer_name_invalid",
    });
    assert.deepEqual(parseOrderRequest(orderRequest({ buyerName: "a".repeat(61) })), {
      ok: false,
      error: "buyer_name_invalid",
    });
    assert.deepEqual(parseOrderRequest(orderRequest({ flatNumber: "a".repeat(21) })), {
      ok: false,
      error: "flat_number_invalid",
    });
    assert.deepEqual(parseOrderRequest(orderRequest({ paymentMethod: "card" })), {
      ok: false,
      error: "payment_method_invalid",
    });
  });

  it("canonicalises line order but not content", () => {
    const base: OrderRequest = FIXTURE_ORDER_REQUEST;
    const reordered: OrderRequest = { ...base, items: [...base.items].reverse() };
    const changed: OrderRequest = {
      ...base,
      items: [{ itemId: "lemon-rice", quantity: 3 }],
    };
    assert.equal(canonicalOrderRequestJson(base), canonicalOrderRequestJson(reordered));
    assert.notEqual(canonicalOrderRequestJson(base), canonicalOrderRequestJson(changed));
  });
});

describe("menu proposal validation", () => {
  it("accepts the fixture draft and rejects stale or unknown items", () => {
    const parsed = parseMenuProposal(FIXTURE_PROPOSAL);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    assert.deepEqual(validateProposalAgainstMenu(parsed.value, FIXTURE_MENU).ok, true);
    assert.deepEqual(
      validateProposalAgainstMenu(parsed.value, { ...FIXTURE_MENU, revision: 99 }),
      { ok: false, error: "stale_revision" },
    );
    assert.deepEqual(
      validateProposalAgainstMenu(
        { revision: FIXTURE_MENU.revision, changes: [{ itemId: "biryani", stock: 4 }] },
        FIXTURE_MENU,
      ),
      { ok: false, error: "unknown_item" },
    );
  });

  it("enforces strict patch shapes and bounds", () => {
    assert.deepEqual(parseMenuProposal(null), { ok: false, error: "proposal_invalid" });
    assert.deepEqual(parseMenuProposal(proposal({ revision: 0 })), {
      ok: false,
      error: "revision_invalid",
    });
    assert.deepEqual(parseMenuProposal(proposal({ changes: [] })), {
      ok: false,
      error: "changes_invalid",
    });
    assert.deepEqual(
      parseMenuProposal(
        proposal({
          changes: Array.from({ length: 21 }, (_, index) => ({
            itemId: `item-${index}`,
            stock: 1,
          })),
        }),
      ),
      { ok: false, error: "changes_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(
        proposal({
          changes: [
            { itemId: "dosa", stock: 1 },
            { itemId: "dosa", pricePaise: 5000 },
          ],
        }),
      ),
      { ok: false, error: "change_duplicate_item" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", name: "Masala Dosa" }] })),
      { ok: false, error: "change_unknown_field" },
    );
    assert.deepEqual(parseMenuProposal(proposal({ changes: [{ itemId: "dosa" }] })), {
      ok: false,
      error: "change_empty",
    });
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", pricePaise: 99 }] })),
      { ok: false, error: "change_price_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", pricePaise: 1_000_001 }] })),
      { ok: false, error: "change_price_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", pricePaise: 5000.5 }] })),
      { ok: false, error: "change_price_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", stock: -1 }] })),
      { ok: false, error: "change_stock_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", stock: 10_001 }] })),
      { ok: false, error: "change_stock_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "dosa", soldOut: "yes" }] })),
      { ok: false, error: "change_sold_out_invalid" },
    );
    assert.deepEqual(
      parseMenuProposal(proposal({ changes: [{ itemId: "", stock: 1 }] })),
      { ok: false, error: "change_item_invalid" },
    );
  });
});

describe("other parsers", () => {
  it("validates proposal text length", () => {
    assert.deepEqual(parseProposalText({ text: "   " }), {
      ok: false,
      error: "text_invalid",
    });
    assert.deepEqual(parseProposalText({ text: "a".repeat(MAX_PROPOSAL_TEXT + 1) }), {
      ok: false,
      error: "text_invalid",
    });
    assert.deepEqual(parseProposalText({ text: "  Dosa sold out  " }), {
      ok: true,
      value: { text: "Dosa sold out" },
    });
  });

  it("accepts exactly one seller order action", () => {
    assert.deepEqual(parseSellerOrderPatch({ action: "confirm" }), {
      ok: true,
      value: { action: "confirm" },
    });
    assert.deepEqual(parseSellerOrderPatch({ action: "reject" }), {
      ok: true,
      value: { action: "reject" },
    });
    assert.deepEqual(parseSellerOrderPatch({ paymentStatus: "paid" }), {
      ok: true,
      value: { paymentStatus: "paid" },
    });
    assert.deepEqual(parseSellerOrderPatch({}), { ok: false, error: "patch_invalid" });
    assert.deepEqual(
      parseSellerOrderPatch({ action: "confirm", paymentStatus: "paid" }),
      { ok: false, error: "patch_invalid" },
    );
    assert.deepEqual(parseSellerOrderPatch({ action: "cancel" }), {
      ok: false,
      error: "action_invalid",
    });
    assert.deepEqual(parseSellerOrderPatch({ paymentStatus: "refunded" }), {
      ok: false,
      error: "payment_status_invalid",
    });
  });

  it("validates slugs and UUIDs", () => {
    assert.equal(isShopSlug("meenas-tiffin"), true);
    assert.equal(isShopSlug("a"), true);
    assert.equal(isShopSlug("Meena"), false);
    assert.equal(isShopSlug("-leading"), false);
    assert.equal(isShopSlug("a".repeat(41)), false);
    assert.equal(isUuid(FIXTURE_ORDER_REQUEST.idempotencyKey), true);
    assert.equal(isUuid("123"), false);
  });
});

describe("fixtures", () => {
  it("describes Meena's Tiffin exactly as specified", () => {
    assert.equal(FIXTURE_MENU.slug, FIXTURE_SHOP_SLUG);
    assert.equal(FIXTURE_MENU.slug, "meenas-tiffin");
    assert.equal(FIXTURE_MENU.name, "Meena's Tiffin");
    assert.equal(FIXTURE_MENU.revision, 3);

    const lemonRice = FIXTURE_MENU.items.find((item) => item.id === "lemon-rice");
    const dosa = FIXTURE_MENU.items.find((item) => item.id === "dosa");
    assert.deepEqual(
      { price: lemonRice?.pricePaise, stock: lemonRice?.stock },
      { price: 6000, stock: 8 },
    );
    assert.deepEqual({ price: dosa?.pricePaise, stock: dosa?.stock }, { price: 5000, stock: 6 });

    assert.equal(FIXTURE_SELLER_SHOP.orders.length, 3);
    assert.deepEqual(
      FIXTURE_SELLER_SHOP.orders.map((order) => order.status).sort(),
      ["confirmed", "pending", "rejected"],
    );
    assert.equal(parseOrderRequest(FIXTURE_ORDER_REQUEST).ok, true);
    assert.equal(
      parseMenuProposal(getFixtureProposal()).ok &&
        validateProposalAgainstMenu(getFixtureProposal(), FIXTURE_MENU).ok,
      true,
    );
  });

  it("returns independent copies and unknown shops as null", () => {
    const menu = getFixtureMenu("meenas-tiffin");
    assert.ok(menu);
    menu.items[0]!.stock = 999;
    assert.equal(FIXTURE_MENU.items[0]?.stock, 8);
    assert.equal(getFixtureMenu("someone-else"), null);

    const sellerShop = getFixtureSellerShop();
    sellerShop.orders[0]!.status = "confirmed";
    assert.equal(FIXTURE_SELLER_SHOP.orders[0]?.status, "pending");
  });
});

describe("formatting and WhatsApp receipt", () => {
  it("formats integer paise", () => {
    assert.equal(formatPaise(6000), "₹60.00");
    assert.equal(formatPaise(0), "₹0.00");
    assert.equal(formatPaise(123456), "₹1,234.56");
    assert.equal(formatPaise(-250), "-₹2.50");
  });

  it("builds a click-to-chat link with the itemised bill", () => {
    const receipt = FIXTURE_SELLER_SHOP.orders[0]!;
    const url = buildWhatsAppUrl({
      phone: "+12025550142",
      shopName: "Meena's Tiffin",
      orderId: receipt.orderId,
      buyerName: receipt.buyerName,
      flatNumber: receipt.flatNumber,
      paymentMethod: "cod",
      lines: receipt.lines,
      totalPaise: receipt.totalPaise,
    });

    const parsed = new URL(url);
    assert.equal(parsed.protocol, "https:");
    assert.equal(parsed.host, "wa.me");
    assert.equal(parsed.pathname, "/12025550142");

    const message = parsed.searchParams.get("text") ?? "";
    assert.match(message, /2 × Lemon Rice — ₹120\.00/);
    assert.match(message, /1 × Dosa — ₹50\.00/);
    assert.match(message, /Total: ₹170\.00/);
    assert.match(message, /Name: Aarti Sharma/);
    assert.match(message, /Flat: B-402/);
    assert.match(message, /Payment: Cash on delivery/);
    assert.doesNotMatch(message, /auto-?send/i);
  });

  it("labels UPI payments", () => {
    const url = buildWhatsAppUrl({
      phone: "+12025550142",
      shopName: "Meena's Tiffin",
      orderId: "22222222-2222-4222-8222-222222222222",
      buyerName: "Rahul Verma",
      flatNumber: "A-101",
      paymentMethod: "upi",
      lines: FIXTURE_SELLER_SHOP.orders[1]!.lines,
      totalPaise: 5000,
    });
    assert.match(new URL(url).searchParams.get("text") ?? "", /Payment: UPI/);
  });
});
