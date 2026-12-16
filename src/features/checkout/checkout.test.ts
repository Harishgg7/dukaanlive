import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FIXTURE_MENU, FIXTURE_ORDER_REQUEST } from "@/lib/fixtures";
import { isUuid, MAX_BUYER_NAME, MAX_FLAT_NUMBER, parseOrderRequest } from "@/lib/validation";

import {
  buildFixtureOrderReceipt,
  CHECKOUT_FIXTURE_CART,
  CHECKOUT_FIXTURE_ITEMS,
  CHECKOUT_FIXTURE_SHOP_SLUG,
} from "./checkoutFixtures";
import {
  buildCartSummary,
  buildOrderSignature,
  buildValidatedOrderRequest,
  formatShortOrderId,
  generateIdempotencyKey,
  mapCheckoutApiError,
  mapNetworkError,
  normalizeBuyerPhoneInput,
  parseOrderReceipt,
  validateCheckoutFields,
} from "./checkoutUtils";

describe("checkout idempotency & request building", () => {
  it("generates valid unique UUID v4 idempotency keys", () => {
    const keyA = generateIdempotencyKey();
    const keyB = generateIdempotencyKey();
    assert.equal(isUuid(keyA), true);
    assert.equal(isUuid(keyB), true);
    assert.notEqual(keyA, keyB);
  });

  it("produces identical signatures for retries and distinct signatures on edits", () => {
    const base = buildOrderSignature({
      shopSlug: "meenas-tiffin",
      items: [
        { itemId: "lemon-rice", quantity: 2 },
        { itemId: "dosa", quantity: 1 },
      ],
      buyerName: "  Aarti Sharma ",
      flatNumber: "B-402 ",
      paymentMethod: "upi",
    });

    const reorderedSame = buildOrderSignature({
      shopSlug: "meenas-tiffin",
      items: [
        { itemId: "dosa", quantity: 1 },
        { itemId: "lemon-rice", quantity: 2 },
      ],
      buyerName: "Aarti Sharma",
      flatNumber: "B-402",
      paymentMethod: "upi",
    });

    const changedPayment = buildOrderSignature({
      shopSlug: "meenas-tiffin",
      items: [
        { itemId: "lemon-rice", quantity: 2 },
        { itemId: "dosa", quantity: 1 },
      ],
      buyerName: "Aarti Sharma",
      flatNumber: "B-402",
      paymentMethod: "cod",
    });

    assert.equal(base, reorderedSame);
    assert.notEqual(base, changedPayment);
  });

  it("builds a contract-compliant OrderRequest", () => {
    const key = generateIdempotencyKey();
    const built = buildValidatedOrderRequest({
      idempotencyKey: key,
      items: CHECKOUT_FIXTURE_CART,
      buyerName: "  Aarti Sharma ",
      flatNumber: " B-402 ",
      paymentMethod: "upi",
    });

    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(built.value.idempotencyKey, key);
    assert.equal(built.value.buyerName, "Aarti Sharma");
    assert.equal(built.value.flatNumber, "B-402");
    assert.equal(built.value.paymentMethod, "upi");
    assert.deepEqual(built.value.items, [
      { itemId: "lemon-rice", quantity: 2 },
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.equal(parseOrderRequest(built.value).ok, true);
  });
});

describe("cart summary & validation", () => {
  it("computes accurate INR subtotal in paise from shop items and cart", () => {
    const summary = buildCartSummary(CHECKOUT_FIXTURE_ITEMS, CHECKOUT_FIXTURE_CART);
    assert.equal(summary.estimatedSubtotalPaise, 17000);
    assert.equal(summary.totalQuantity, 3);
    assert.equal(summary.cartBlockingReason, null);
    assert.equal(summary.lines.length, 2);
  });

  it("flags empty cart, sold-out items, and over-stock quantities", () => {
    const empty = buildCartSummary(CHECKOUT_FIXTURE_ITEMS, []);
    assert.ok(empty.cartBlockingReason);

    const soldOutItems = FIXTURE_MENU.items.map((item) =>
      item.id === "dosa" ? { ...item, soldOut: true, stock: 0 } : item,
    );
    const soldOutSummary = buildCartSummary(soldOutItems, [
      { itemId: "dosa", quantity: 1 },
    ]);
    assert.equal(soldOutSummary.hasUnavailableItems, true);
    assert.ok(soldOutSummary.cartBlockingReason);

    const overStock = buildCartSummary(CHECKOUT_FIXTURE_ITEMS, [
      { itemId: "dosa", quantity: 9 },
    ]);
    assert.equal(overStock.hasUnavailableItems, true);
    assert.ok(overStock.cartBlockingReason);
  });

  it("validates required buyer fields, payment method, and length bounds", () => {
    const summary = buildCartSummary(CHECKOUT_FIXTURE_ITEMS, CHECKOUT_FIXTURE_CART);

    const missingFields = validateCheckoutFields({
      shopSlug: CHECKOUT_FIXTURE_SHOP_SLUG,
      buyerName: "   ",
      flatNumber: "",
      paymentMethod: null,
      summary,
    });
    assert.equal(missingFields.valid, false);
    assert.ok(missingFields.errors.buyerName);
    assert.ok(missingFields.errors.flatNumber);
    assert.ok(missingFields.errors.paymentMethod);

    const tooLong = validateCheckoutFields({
      shopSlug: CHECKOUT_FIXTURE_SHOP_SLUG,
      buyerName: "A".repeat(MAX_BUYER_NAME + 1),
      flatNumber: "1".repeat(MAX_FLAT_NUMBER + 1),
      paymentMethod: "cod",
      summary,
    });
    assert.equal(tooLong.valid, false);
    assert.ok(tooLong.errors.buyerName);
    assert.ok(tooLong.errors.flatNumber);

    const valid = validateCheckoutFields({
      shopSlug: CHECKOUT_FIXTURE_SHOP_SLUG,
      buyerName: "Aarti Sharma",
      flatNumber: "B-402",
      paymentMethod: "cod",
      summary,
    });
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.errors, {});
  });
});

describe("API error handling & receipt parsing", () => {
  it("maps 409 insufficient_stock, 409 idempotency_conflict, 503, and network errors", () => {
    const stockErr = mapCheckoutApiError(409, "insufficient_stock");
    assert.equal(stockErr.suggestBackToMenu, true);
    assert.equal(stockErr.canRetry, false);

    const conflictErr = mapCheckoutApiError(409, "idempotency_conflict");
    assert.equal(conflictErr.shouldRotateKey, true);
    assert.equal(conflictErr.canRetry, true);

    const unavailableErr = mapCheckoutApiError(503, "supabase_unconfigured");
    assert.equal(unavailableErr.canRetry, true);
    assert.equal(unavailableErr.shouldRotateKey, false);

    const netErr = mapNetworkError();
    assert.equal(netErr.canRetry, true);
    assert.equal(netErr.shouldRotateKey, false);
  });

  it("parses valid server OrderReceipt and rejects unsafe URLs", () => {
    const fixtureReceipt = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);
    const parsed = parseOrderReceipt(fixtureReceipt);
    assert.ok(parsed);
    assert.equal(parsed.orderId, fixtureReceipt.orderId);
    assert.equal(parsed.totalPaise, 17000);
    assert.equal(formatShortOrderId(parsed.orderId), "7F8E9A1B");

    const unsafeUrl = parseOrderReceipt({
      ...fixtureReceipt,
      whatsappUrl: "javascript:alert(1)",
    });
    assert.equal(unsafeUrl, null);

    const missingTotal = parseOrderReceipt({
      orderId: "abc-123",
      lines: fixtureReceipt.lines,
      whatsappUrl: fixtureReceipt.whatsappUrl,
    });
    assert.equal(missingTotal, null);
  });

  it("handles pickup fulfillment, optional phone normalization, shop_closed, rate_limited, and UPI receipt fields", () => {
    assert.equal(normalizeBuyerPhoneInput("98765 43210"), "+919876543210");
    assert.equal(normalizeBuyerPhoneInput("09876543210"), "+919876543210");
    assert.equal(normalizeBuyerPhoneInput("+12025550142"), "+12025550142");
    assert.equal(normalizeBuyerPhoneInput("   "), "");

    const summary = buildCartSummary(CHECKOUT_FIXTURE_ITEMS, CHECKOUT_FIXTURE_CART);
    const pickupValid = validateCheckoutFields({
      shopSlug: CHECKOUT_FIXTURE_SHOP_SLUG,
      buyerName: "Aarti Sharma",
      flatNumber: "",
      fulfillmentType: "pickup",
      pickupSlot: "In 15 mins",
      buyerNote: "Less spicy",
      buyerPhone: "9876543210",
      paymentMethod: "upi",
      summary,
    });
    assert.equal(pickupValid.valid, true);

    const pausedCheck = validateCheckoutFields({
      shopSlug: CHECKOUT_FIXTURE_SHOP_SLUG,
      buyerName: "Aarti Sharma",
      flatNumber: "B-402",
      paymentMethod: "cod",
      summary,
      isOpen: false,
    });
    assert.equal(pausedCheck.valid, false);
    assert.ok(pausedCheck.errors.cart);

    const key = generateIdempotencyKey();
    const pickupOrder = buildValidatedOrderRequest({
      idempotencyKey: key,
      items: CHECKOUT_FIXTURE_CART,
      buyerName: "Aarti Sharma",
      flatNumber: "",
      fulfillmentType: "pickup",
      pickupSlot: "In 15 mins",
      buyerNote: "Less spicy",
      buyerPhone: "9876543210",
      paymentMethod: "upi",
    });
    assert.equal(pickupOrder.ok, true);
    if (pickupOrder.ok) {
      assert.equal(pickupOrder.value.flatNumber, "Pickup");
      assert.equal(pickupOrder.value.fulfillmentType, "pickup");
      assert.equal(pickupOrder.value.pickupSlot, "In 15 mins");
      assert.equal(pickupOrder.value.buyerNote, "Less spicy");
      assert.equal(pickupOrder.value.buyerPhone, "+919876543210");
    }

    const closedErr = mapCheckoutApiError(409, "shop_closed");
    assert.equal(closedErr.canRetry, false);
    assert.equal(closedErr.suggestBackToMenu, true);

    const rateErr = mapCheckoutApiError(429, "rate_limited");
    assert.equal(rateErr.canRetry, true);
    assert.equal(rateErr.shouldRotateKey, false);

    const baseReceipt = buildFixtureOrderReceipt(FIXTURE_ORDER_REQUEST);
    const upiReceipt = parseOrderReceipt({
      ...baseReceipt,
      upiId: "meena.tiffin@okaxis",
      upiUri: "upi://pay?pa=meena.tiffin%40okaxis&pn=Meena&am=170.00&cu=INR",
      fulfillmentType: "pickup",
      pickupSlot: "In 15 mins",
      buyerNote: "Less spicy",
    });
    assert.ok(upiReceipt);
    assert.equal(upiReceipt.upiId, "meena.tiffin@okaxis");
    assert.match(upiReceipt.upiUri ?? "", /^upi:\/\/pay\?/);
    assert.equal(upiReceipt.fulfillmentType, "pickup");
    assert.equal(upiReceipt.pickupSlot, "In 15 mins");
    assert.equal(upiReceipt.buyerNote, "Less spicy");
  });
});
