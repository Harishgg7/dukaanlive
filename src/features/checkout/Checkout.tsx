"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";

import type {
  FulfillmentType,
  PaymentMethod,
  PublicLoyaltyStatus,
} from "@/lib/contracts";
import { formatPaise } from "@/lib/money";
import {
  isE164Phone,
  MAX_BUYER_NAME,
  MAX_BUYER_NOTE,
  MAX_FLAT_NUMBER,
  MAX_PICKUP_SLOT,
} from "@/lib/validation";

import { clearBuyerProfile, loadBuyerProfile, saveBuyerProfile } from "./buyerStorage";
import { CheckoutSkeleton } from "./CheckoutSkeleton";
import type {
  CheckoutFieldErrors,
  CheckoutProps,
  CheckoutReceiptSnapshot,
  CheckoutSubmissionError,
} from "./checkoutTypes";
import {
  buildCartSummary,
  buildOrderSignature,
  buildValidatedOrderRequest,
  extractApiErrorCode,
  formatShopTitle,
  generateIdempotencyKey,
  mapCheckoutApiError,
  mapNetworkError,
  normalizeBuyerPhoneInput,
  parseOrderReceipt,
  validateCheckoutFields,
} from "./checkoutUtils";
import { DishThumbnail } from "./DishThumbnail";
import { OrderReceiptView } from "./OrderReceiptView";

const PICKUP_SLOT_PRESETS = [
  "In 15 mins",
  "In 30 mins",
  "Today 1:00 PM",
  "Today 7:30 PM",
] as const;

/**
 * Buyer Checkout feature for DukaanLive.
 *
 * Collects buyer name, delivery flat number, and payment method (`upi` | `cod`),
 * submits idempotently to `POST /api/shops/[shopSlug]/orders`, preserves state on
 * errors, and keeps the authoritative saved-order receipt visible until buyer
 * acknowledgement (`onComplete`).
 */
export function Checkout({
  shopSlug,
  items,
  cart,
  onBack,
  onComplete,
  isOpen = true,
  onSubmitOverride,
}: CheckoutProps): ReactElement {
  const [buyerName, setBuyerName] = useState("");
  const [flatNumber, setFlatNumber] = useState("");
  const [fulfillmentType, setFulfillmentType] =
    useState<FulfillmentType>("delivery");
  const [pickupSlot, setPickupSlot] = useState<string>(PICKUP_SLOT_PRESETS[0]);
  const [isCustomSlot, setIsCustomSlot] = useState(false);
  const [buyerPhone, setBuyerPhone] = useState("");
  const [buyerNote, setBuyerNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("upi");

  const [touched, setTouched] = useState<{
    buyerName: boolean;
    flatNumber: boolean;
    pickupSlot: boolean;
    buyerPhone: boolean;
    buyerNote: boolean;
    paymentMethod: boolean;
  }>({
    buyerName: false,
    flatNumber: false,
    pickupSlot: false,
    buyerPhone: false,
    buyerNote: false,
    paymentMethod: false,
  });
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] =
    useState<CheckoutSubmissionError | null>(null);
  const [receiptSnapshot, setReceiptSnapshot] =
    useState<CheckoutReceiptSnapshot | null>(null);

  const inFlightRef = useRef(false);
  const idempotencyRecordRef = useRef<{ signature: string; key: string } | null>(
    null,
  );
  const [rememberBuyer, setRememberBuyer] = useState(false);
  const prefilledRef = useRef(false);
  const [loyaltyStatus, setLoyaltyStatus] =
    useState<PublicLoyaltyStatus | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [selectedRewardId, setSelectedRewardId] = useState<string>("");

  const buyerNameInputRef = useRef<HTMLInputElement>(null);
  const flatNumberInputRef = useRef<HTMLInputElement>(null);
  const buyerPhoneInputRef = useRef<HTMLInputElement>(null);
  const buyerNoteInputRef = useRef<HTMLTextAreaElement>(null);
  const pickupSlotInputRef = useRef<HTMLInputElement>(null);
  const upiRadioRef = useRef<HTMLInputElement>(null);

  const headingId = useId();
  const buyerNameId = useId();
  const buyerNameErrorId = useId();
  const flatNumberId = useId();
  const flatNumberErrorId = useId();
  const pickupSlotId = useId();
  const pickupSlotErrorId = useId();
  const buyerPhoneId = useId();
  const buyerPhoneErrorId = useId();
  const buyerNoteId = useId();
  const buyerNoteErrorId = useId();
  const paymentLegendId = useId();
  const paymentErrorId = useId();

  useEffect(() => {
    if (prefilledRef.current) return;
    prefilledRef.current = true;
    const saved = loadBuyerProfile(shopSlug);
    if (!saved) return;
    setRememberBuyer(true);
    if (saved.buyerName) setBuyerName((cur) => cur || saved.buyerName);
    if (saved.flatNumber && saved.flatNumber.toLowerCase() !== "pickup") {
      setFlatNumber((cur) => cur || saved.flatNumber);
    }
    if (saved.buyerPhone) setBuyerPhone((cur) => cur || saved.buyerPhone);
  }, [shopSlug]);

  const summary = useMemo(() => buildCartSummary(items, cart), [items, cart]);
  const shopName = useMemo(() => formatShopTitle(shopSlug), [shopSlug]);
  const effectiveFlatNumber =
    fulfillmentType === "pickup" ? "Pickup" : flatNumber;
  const effectivePickupSlot =
    fulfillmentType === "pickup" ? pickupSlot.trim() : "";

  const normalizedPhoneForLoyalty = useMemo(
    () => normalizeBuyerPhoneInput(buyerPhone),
    [buyerPhone],
  );

  useEffect(() => {
    setLoyaltyStatus(null);
    setSelectedRewardId("");
    setLoyaltyLoading(false);

    if (!isE164Phone(normalizedPhoneForLoyalty)) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoyaltyLoading(true);
      fetch(
        `/api/shops/${encodeURIComponent(shopSlug)}/loyalty?phone=${encodeURIComponent(normalizedPhoneForLoyalty)}`,
        { cache: "no-store", signal: controller.signal },
      )
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as PublicLoyaltyStatus;
        })
        .then((data) => {
          if (!controller.signal.aborted) {
            setLoyaltyStatus(data);
            if (!data) {
              setSelectedRewardId("");
            }
            setLoyaltyLoading(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLoyaltyStatus(null);
            setSelectedRewardId("");
            setLoyaltyLoading(false);
          }
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [shopSlug, normalizedPhoneForLoyalty]);

  const activeLoyaltyReward = useMemo(() => {
    if (!loyaltyStatus || !loyaltyStatus.loyaltyEnabled || !selectedRewardId) {
      return null;
    }
    const reward = loyaltyStatus.rewards.find((r) => r.id === selectedRewardId);
    if (!reward || !reward.active) return null;
    if (
      loyaltyStatus.pointsBalance < reward.pointsCost ||
      summary.estimatedSubtotalPaise < reward.minOrderPaise
    ) {
      return null;
    }
    return reward;
  }, [loyaltyStatus, selectedRewardId, summary.estimatedSubtotalPaise]);

  const loyaltyDiscountPaise = activeLoyaltyReward
    ? Math.min(summary.estimatedSubtotalPaise, activeLoyaltyReward.discountPaise)
    : 0;
  const estimatedAfterLoyaltyPaise = Math.max(
    0,
    summary.estimatedSubtotalPaise - loyaltyDiscountPaise,
  );

  const validation = useMemo(
    () =>
      validateCheckoutFields({
        shopSlug,
        buyerName,
        flatNumber: effectiveFlatNumber,
        paymentMethod,
        summary,
        fulfillmentType,
        pickupSlot: effectivePickupSlot,
        buyerNote,
        buyerPhone,
        isOpen,
      }),
    [
      shopSlug,
      buyerName,
      effectiveFlatNumber,
      paymentMethod,
      summary,
      fulfillmentType,
      effectivePickupSlot,
      buyerNote,
      buyerPhone,
      isOpen,
    ],
  );

  const visibleErrors: CheckoutFieldErrors = useMemo(() => {
    const next: CheckoutFieldErrors = {};
    if (validation.errors.cart) {
      next.cart = validation.errors.cart;
    }
    if ((submitAttempted || touched.buyerName) && validation.errors.buyerName) {
      next.buyerName = validation.errors.buyerName;
    }
    if (
      fulfillmentType !== "pickup" &&
      (submitAttempted || touched.flatNumber) &&
      validation.errors.flatNumber
    ) {
      next.flatNumber = validation.errors.flatNumber;
    }
    if (
      fulfillmentType === "pickup" &&
      (submitAttempted || touched.pickupSlot) &&
      validation.errors.pickupSlot
    ) {
      next.pickupSlot = validation.errors.pickupSlot;
    }
    if ((submitAttempted || touched.buyerPhone) && validation.errors.buyerPhone) {
      next.buyerPhone = validation.errors.buyerPhone;
    }
    if ((submitAttempted || touched.buyerNote) && validation.errors.buyerNote) {
      next.buyerNote = validation.errors.buyerNote;
    }
    if (
      (submitAttempted || touched.paymentMethod) &&
      validation.errors.paymentMethod
    ) {
      next.paymentMethod = validation.errors.paymentMethod;
    }
    return next;
  }, [submitAttempted, touched, validation.errors, fulfillmentType]);

  if (receiptSnapshot) {
    return (
      <OrderReceiptView
        shopSlug={shopSlug}
        snapshot={receiptSnapshot}
        onAcknowledge={onComplete}
      />
    );
  }

  function focusFirstInvalidField(errors: CheckoutFieldErrors) {
    if (errors.buyerName) {
      buyerNameInputRef.current?.focus();
      return;
    }
    if (errors.flatNumber) {
      flatNumberInputRef.current?.focus();
      return;
    }
    if (errors.pickupSlot) {
      pickupSlotInputRef.current?.focus();
      return;
    }
    if (errors.buyerPhone) {
      buyerPhoneInputRef.current?.focus();
      return;
    }
    if (errors.buyerNote) {
      buyerNoteInputRef.current?.focus();
      return;
    }
    if (errors.paymentMethod) {
      upiRadioRef.current?.focus();
    }
  }

  async function submitOrder() {
    if (inFlightRef.current) return;

    setSubmitAttempted(true);
    setTouched({
      buyerName: true,
      flatNumber: true,
      pickupSlot: true,
      buyerPhone: true,
      buyerNote: true,
      paymentMethod: true,
    });

    if (!validation.valid) {
      focusFirstInvalidField(validation.errors);
      return;
    }

    const signature = buildOrderSignature({
      shopSlug,
      items: summary.normalizedCart,
      buyerName,
      flatNumber: effectiveFlatNumber,
      paymentMethod,
      fulfillmentType,
      pickupSlot: effectivePickupSlot,
      buyerNote,
      buyerPhone,
      loyaltyRewardId: activeLoyaltyReward?.id,
    });

    const idempotencyKey =
      idempotencyRecordRef.current &&
      idempotencyRecordRef.current.signature === signature
        ? idempotencyRecordRef.current.key
        : generateIdempotencyKey();

    idempotencyRecordRef.current = { signature, key: idempotencyKey };

    const validatedPayload = buildValidatedOrderRequest({
      idempotencyKey,
      items: summary.normalizedCart,
      buyerName,
      flatNumber: effectiveFlatNumber,
      paymentMethod,
      fulfillmentType,
      pickupSlot: effectivePickupSlot,
      buyerNote,
      buyerPhone,
      loyaltyRewardId: activeLoyaltyReward?.id,
    });

    if (!validatedPayload.ok) {
      setSubmissionError(mapCheckoutApiError(400, validatedPayload.error));
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setSubmissionError(null);

    try {
      let receiptPayload: unknown;
      if (onSubmitOverride) {
        receiptPayload = await onSubmitOverride(validatedPayload.value);
      } else {
        const response = await fetch(
          `/api/shops/${encodeURIComponent(shopSlug)}/orders`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(validatedPayload.value),
          },
        );

        const payload: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          const mapped = mapCheckoutApiError(
            response.status,
            extractApiErrorCode(payload),
          );
          if (mapped.shouldRotateKey) {
            idempotencyRecordRef.current = null;
          }
          setSubmissionError(mapped);
          return;
        }
        receiptPayload = payload;
      }

      const receipt = parseOrderReceipt(receiptPayload);
      if (!receipt) {
        setSubmissionError(mapCheckoutApiError(500, "invalid_receipt"));
        return;
      }

      if (rememberBuyer) {
        saveBuyerProfile(shopSlug, {
          buyerName: validatedPayload.value.buyerName,
          flatNumber: fulfillmentType === "delivery" ? validatedPayload.value.flatNumber : flatNumber,
          buyerPhone: normalizeBuyerPhoneInput(buyerPhone),
        });
      }

      setReceiptSnapshot({
        receipt,
        buyerName: validatedPayload.value.buyerName,
        flatNumber: validatedPayload.value.flatNumber,
        paymentMethod: validatedPayload.value.paymentMethod,
        estimatedSubtotalPaise: summary.estimatedSubtotalPaise,
        fulfillmentType,
        pickupSlot: effectivePickupSlot || undefined,
        buyerNote: validatedPayload.value.buyerNote,
        buyerPhone: validatedPayload.value.buyerPhone,
      });
    } catch {
      setSubmissionError(mapNetworkError());
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitOrder();
  }

  // Empty cart state
  if (summary.lines.length === 0) {
    return (
      <section
        aria-labelledby={headingId}
        className="min-h-[100dvh] bg-gradient-to-b from-[#fbf7f0] via-[#f8f2e7] to-[#f2e9d9] px-4 py-10 text-ink sm:px-6"
      >
        <div className="mx-auto max-w-xl">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-ink shadow-sm transition hover:border-[#12402b]/40 hover:text-[#12402b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
          >
            <span aria-hidden="true">←</span>
            Back to {shopName || "menu"}
          </button>

          <div className="mt-8 rounded-[1.5rem] border border-line bg-card p-8 text-center shadow-[0_14px_40px_rgba(36,29,22,0.06)] sm:p-10">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#dce6df] bg-[#eef5f0] text-[#12402b]">
              <svg
                className="h-8 w-8"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 8h12l-1 11a2 2 0 0 1-2 1.8H9A2 2 0 0 1 7 19L6 8zm3-2a3 3 0 0 1 6 0v2H9V6z"
                />
              </svg>
            </div>
            <h1
              id={headingId}
              className="mt-5 font-serif text-2xl font-semibold tracking-tight text-ink"
            >
              Your basket is empty
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
              Add items from {shopName || "the shop"} to review your bill and place an order.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#12402b] px-6 py-3 text-sm font-semibold text-[#fbf7f0] shadow-[0_6px_18px_rgba(18,64,43,0.22)] transition hover:bg-[#0c2e1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2"
            >
              Browse menu
            </button>
          </div>
        </div>
      </section>
    );
  }

  const estimatedTotalFormatted = formatPaise(estimatedAfterLoyaltyPaise);
  const canPlaceOrder =
    !isSubmitting && !summary.cartBlockingReason && isOpen !== false;
  const ctaText = isSubmitting
    ? "Placing order…"
    : isOpen === false
      ? "Shop is paused"
      : submissionError
        ? `Retry order · ${estimatedTotalFormatted}`
        : `Place order · ${estimatedTotalFormatted}`;

  return (
    <section
      aria-labelledby={headingId}
      className="min-h-[100dvh] bg-gradient-to-b from-[#fbf7f0] via-[#f8f2e7] to-[#f2e9d9] pb-32 text-ink lg:pb-14"
    >
      <div className="mx-auto max-w-5xl px-4 pt-5 sm:px-6 sm:pt-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-6">
          <button
            type="button"
            onClick={onBack}
            disabled={isSubmitting}
            data-testid="checkout-back-button"
            className="inline-flex items-center gap-2 rounded-full border border-line bg-card/90 px-4 py-2 text-sm font-medium text-ink shadow-sm transition hover:border-[#12402b]/40 hover:text-[#12402b] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
          >
            <span aria-hidden="true">←</span>
            Back to menu
          </button>

          <div className="flex items-center gap-2 rounded-full border border-[#d6e3da] bg-[#eef5f0] px-3.5 py-1.5 text-xs font-semibold text-[#12402b]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#12402b]" aria-hidden="true" />
            Step 1 of 2 · Details &amp; payment
          </div>
        </header>

        {/* Page Title */}
        <div className="mb-7 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#12402b]">
            {shopName || shopSlug}
          </p>
          <h1
            id={headingId}
            className="mt-1.5 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl"
          >
            Complete your order
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Review your items, enter your flat details, and choose how you&apos;d like to pay.
            Your order is saved first—you&apos;ll send the WhatsApp bill manually on the next screen.
          </p>
        </div>

        <form noValidate onSubmit={handleFormSubmit}>
          <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start lg:gap-8">
            {/* Left column: Form, Payment, Errors */}
            <div className="space-y-6">
              {/* Cart blocking banner if menu stock changed or item unavailable */}
              {visibleErrors.cart ? (
                <div
                  role="alert"
                  className="rounded-[1.25rem] border border-[#eabfb9] bg-danger-soft p-4 text-danger shadow-sm"
                >
                  <p className="text-sm font-semibold">Basket needs an update</p>
                  <p className="mt-1 text-sm">{visibleErrors.cart}</p>
                  <button
                    type="button"
                    onClick={onBack}
                    disabled={isSubmitting}
                    className="mt-3 inline-flex items-center rounded-lg bg-danger px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                  >
                    Return to menu
                  </button>
                </div>
              ) : null}

              {/* Delivery / Pickup Details Card */}
              <div className="rounded-[1.35rem] border border-line bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.05)] sm:p-6">
                <div className="border-b border-line pb-4">
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    Order &amp; fulfillment details
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Shared only with {shopName || "the kitchen"} so your order reaches you smoothly.
                  </p>
                </div>

                {/* Fulfillment Type Toggle */}
                <div
                  role="group"
                  aria-label="Fulfillment method"
                  className="mt-5 grid grid-cols-2 gap-2 rounded-2xl border border-line bg-cream/70 p-1.5"
                >
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setFulfillmentType("delivery");
                      if (submissionError) setSubmissionError(null);
                    }}
                    aria-pressed={fulfillmentType === "delivery"}
                    className={`rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      fulfillmentType === "delivery"
                        ? "bg-[#12402b] text-[#fbf7f0] shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Flat delivery
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setFulfillmentType("pickup");
                      if (!pickupSlot.trim()) {
                        setPickupSlot(PICKUP_SLOT_PRESETS[0]);
                        setIsCustomSlot(false);
                      }
                      if (submissionError) setSubmissionError(null);
                    }}
                    aria-pressed={fulfillmentType === "pickup"}
                    className={`rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      fulfillmentType === "pickup"
                        ? "bg-[#12402b] text-[#fbf7f0] shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Self-pickup
                  </button>
                </div>

                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  {/* Buyer Name */}
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={buyerNameId}
                        className="text-sm font-semibold text-ink"
                      >
                        Your name
                      </label>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {buyerName.trim().length}/{MAX_BUYER_NAME}
                      </span>
                    </div>
                    <input
                      ref={buyerNameInputRef}
                      id={buyerNameId}
                      name="buyerName"
                      type="text"
                      autoComplete="name"
                      required
                      disabled={isSubmitting}
                      maxLength={MAX_BUYER_NAME}
                      value={buyerName}
                      onChange={(event) => {
                        setBuyerName(event.target.value);
                        if (submissionError) setSubmissionError(null);
                      }}
                      onBlur={() =>
                        setTouched((prev) => ({ ...prev, buyerName: true }))
                      }
                      aria-invalid={Boolean(visibleErrors.buyerName)}
                      aria-describedby={
                        visibleErrors.buyerName ? buyerNameErrorId : undefined
                      }
                      placeholder="e.g. Aarti Sharma"
                      className={`mt-2 w-full rounded-xl border bg-cream/65 px-3.5 py-3 text-sm text-ink placeholder:text-ink-muted/65 transition focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-65 ${
                        visibleErrors.buyerName
                          ? "border-danger focus:border-danger focus:ring-danger/25"
                          : "border-line hover:border-[#cbbba3] focus:border-[#12402b] focus:ring-[#12402b]/20"
                      }`}
                    />
                    {visibleErrors.buyerName ? (
                      <p
                        id={buyerNameErrorId}
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-danger"
                      >
                        {visibleErrors.buyerName}
                      </p>
                    ) : null}
                  </div>

                  {/* Flat Number (delivery) OR Pickup Slot (pickup) */}
                  {fulfillmentType === "delivery" ? (
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <label
                          htmlFor={flatNumberId}
                          className="text-sm font-semibold text-ink"
                        >
                          Flat / house number
                        </label>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {flatNumber.trim().length}/{MAX_FLAT_NUMBER}
                        </span>
                      </div>
                      <input
                        ref={flatNumberInputRef}
                        id={flatNumberId}
                        name="flatNumber"
                        type="text"
                        autoComplete="address-line2"
                        required
                        disabled={isSubmitting}
                        maxLength={MAX_FLAT_NUMBER}
                        value={flatNumber}
                        onChange={(event) => {
                          setFlatNumber(event.target.value);
                          if (submissionError) setSubmissionError(null);
                        }}
                        onBlur={() =>
                          setTouched((prev) => ({ ...prev, flatNumber: true }))
                        }
                        aria-invalid={Boolean(visibleErrors.flatNumber)}
                        aria-describedby={
                          visibleErrors.flatNumber
                            ? flatNumberErrorId
                            : undefined
                        }
                        placeholder="e.g. B-402"
                        className={`mt-2 w-full rounded-xl border bg-cream/65 px-3.5 py-3 text-sm text-ink placeholder:text-ink-muted/65 transition focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-65 ${
                          visibleErrors.flatNumber
                            ? "border-danger focus:border-danger focus:ring-danger/25"
                            : "border-line hover:border-[#cbbba3] focus:border-[#12402b] focus:ring-[#12402b]/20"
                        }`}
                      />
                      {visibleErrors.flatNumber ? (
                        <p
                          id={flatNumberErrorId}
                          role="alert"
                          className="mt-1.5 text-xs font-medium text-danger"
                        >
                          {visibleErrors.flatNumber}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">
                          Pickup slot
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          Optional
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {PICKUP_SLOT_PRESETS.map((slot) => {
                          const active = !isCustomSlot && pickupSlot === slot;
                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => {
                                setIsCustomSlot(false);
                                setPickupSlot(slot);
                                if (submissionError) setSubmissionError(null);
                              }}
                              aria-pressed={active}
                              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                                active
                                  ? "border-[#12402b] bg-[#12402b] text-[#fbf7f0]"
                                  : "border-line bg-cream/70 text-ink hover:border-[#12402b]/40"
                              }`}
                            >
                              {slot}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            setIsCustomSlot(true);
                            if (
                              PICKUP_SLOT_PRESETS.includes(
                                pickupSlot as (typeof PICKUP_SLOT_PRESETS)[number],
                              )
                            ) {
                              setPickupSlot("");
                            }
                            window.setTimeout(
                              () => pickupSlotInputRef.current?.focus(),
                              0,
                            );
                          }}
                          aria-pressed={isCustomSlot}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                            isCustomSlot
                              ? "border-[#12402b] bg-[#12402b] text-[#fbf7f0]"
                              : "border-line bg-cream/70 text-ink hover:border-[#12402b]/40"
                          }`}
                        >
                          Custom
                        </button>
                      </div>
                      {isCustomSlot ? (
                        <input
                          ref={pickupSlotInputRef}
                          id={pickupSlotId}
                          name="pickupSlot"
                          type="text"
                          disabled={isSubmitting}
                          maxLength={MAX_PICKUP_SLOT}
                          value={pickupSlot}
                          onChange={(event) => {
                            setPickupSlot(event.target.value);
                            if (submissionError) setSubmissionError(null);
                          }}
                          onBlur={() =>
                            setTouched((prev) => ({ ...prev, pickupSlot: true }))
                          }
                          aria-invalid={Boolean(visibleErrors.pickupSlot)}
                          aria-describedby={
                            visibleErrors.pickupSlot
                              ? pickupSlotErrorId
                              : undefined
                          }
                          placeholder="e.g. Today 6:15 PM"
                          className="mt-2 w-full rounded-xl border border-line bg-cream/65 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/65 transition focus:border-[#12402b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12402b]/20"
                        />
                      ) : null}
                      {visibleErrors.pickupSlot ? (
                        <p
                          id={pickupSlotErrorId}
                          role="alert"
                          className="mt-1.5 text-xs font-medium text-danger"
                        >
                          {visibleErrors.pickupSlot}
                        </p>
                      ) : null}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={rememberBuyer}
                        disabled={isSubmitting}
                        onChange={(event) => {
                          const remember = event.target.checked;
                          setRememberBuyer(remember);
                          if (!remember) clearBuyerProfile(shopSlug);
                        }}
                      />
                      Remember my details for this shop on this device
                    </label>
                    {rememberBuyer ? (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          clearBuyerProfile(shopSlug);
                          setRememberBuyer(false);
                          setBuyerName("");
                          setFlatNumber("");
                          setBuyerPhone("");
                        }}
                        className="underline"
                      >
                        Clear saved details
                      </button>
                    ) : null}
                  </div>

                  {/* Optional Buyer Phone */}
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={buyerPhoneId}
                        className="text-sm font-semibold text-ink"
                      >
                        Phone number
                      </label>
                      <span className="text-[11px] text-ink-muted">
                        Optional
                      </span>
                    </div>
                    <input
                      ref={buyerPhoneInputRef}
                      id={buyerPhoneId}
                      name="buyerPhone"
                      type="tel"
                      autoComplete="tel"
                      disabled={isSubmitting}
                      value={buyerPhone}
                      onChange={(event) => {
                        setBuyerPhone(event.target.value);
                        if (submissionError) setSubmissionError(null);
                      }}
                      onBlur={() =>
                        setTouched((prev) => ({ ...prev, buyerPhone: true }))
                      }
                      aria-invalid={Boolean(visibleErrors.buyerPhone)}
                      aria-describedby={
                        visibleErrors.buyerPhone ? buyerPhoneErrorId : undefined
                      }
                      placeholder="10-digit mobile or +91..."
                      className={`mt-2 w-full rounded-xl border bg-cream/65 px-3.5 py-3 text-sm text-ink placeholder:text-ink-muted/65 transition focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-65 ${
                        visibleErrors.buyerPhone
                          ? "border-danger focus:border-danger focus:ring-danger/25"
                          : "border-line hover:border-[#cbbba3] focus:border-[#12402b] focus:ring-[#12402b]/20"
                      }`}
                    />
                    {visibleErrors.buyerPhone ? (
                      <p
                        id={buyerPhoneErrorId}
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-danger"
                      >
                        {visibleErrors.buyerPhone}
                      </p>
                    ) : null}

                    {loyaltyLoading ? (
                      <p className="mt-2 text-xs text-ink-muted">
                        Checking loyalty points…
                      </p>
                    ) : loyaltyStatus && loyaltyStatus.loyaltyEnabled ? (
                      <div className="mt-2.5 rounded-xl border border-[#c7dbce] bg-[#eef5f0] p-3 text-xs text-[#12402b]">
                        <p className="font-semibold">
                          Loyalty balance: {loyaltyStatus.pointsBalance} pts · Verified phone ownership is required to view or redeem points.
                          {loyaltyStatus.pointsPer100Inr > 0
                            ? ` · Earn ${loyaltyStatus.pointsPer100Inr} pts/₹100`
                            : ""}
                        </p>
                        {loyaltyStatus.rewards.length > 0 ? (
                          <div className="mt-2 space-y-1.5">
                            {loyaltyStatus.rewards.map((reward) => {
                              const eligible =
                                loyaltyStatus.pointsBalance >= reward.pointsCost &&
                                summary.estimatedSubtotalPaise >=
                                  reward.minOrderPaise;
                              const checked = activeLoyaltyReward?.id === reward.id;
                              return (
                                <label
                                  key={reward.id}
                                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                                    eligible
                                      ? "cursor-pointer border-[#12402b]/25 bg-white"
                                      : "border-line bg-cream/60 opacity-60"
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      disabled={!eligible || isSubmitting}
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedRewardId(
                                          checked ? "" : reward.id,
                                        )
                                      }
                                    />
                                    <span className="font-medium text-ink">
                                      {reward.title} ({reward.pointsCost} pts)
                                    </span>
                                  </span>
                                  <span className="font-semibold">
                                    −{formatPaise(reward.discountPaise)}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Optional Order Note */}
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={buyerNoteId}
                        className="text-sm font-semibold text-ink"
                      >
                        Order note
                      </label>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {buyerNote.trim().length}/{MAX_BUYER_NOTE}
                      </span>
                    </div>
                    <textarea
                      ref={buyerNoteInputRef}
                      id={buyerNoteId}
                      name="buyerNote"
                      rows={2}
                      disabled={isSubmitting}
                      maxLength={MAX_BUYER_NOTE}
                      value={buyerNote}
                      onChange={(event) => {
                        setBuyerNote(event.target.value);
                        if (submissionError) setSubmissionError(null);
                      }}
                      onBlur={() =>
                        setTouched((prev) => ({ ...prev, buyerNote: true }))
                      }
                      aria-invalid={Boolean(visibleErrors.buyerNote)}
                      aria-describedby={
                        visibleErrors.buyerNote ? buyerNoteErrorId : undefined
                      }
                      placeholder="e.g. Less spicy, leave at security (optional)"
                      className={`mt-2 w-full resize-none rounded-xl border bg-cream/65 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/65 transition focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-65 ${
                        visibleErrors.buyerNote
                          ? "border-danger focus:border-danger focus:ring-danger/25"
                          : "border-line hover:border-[#cbbba3] focus:border-[#12402b] focus:ring-[#12402b]/20"
                      }`}
                    />
                    {visibleErrors.buyerNote ? (
                      <p
                        id={buyerNoteErrorId}
                        role="alert"
                        className="mt-1.5 text-xs font-medium text-danger"
                      >
                        {visibleErrors.buyerNote}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Payment Method Card */}
              <fieldset
                aria-labelledby={paymentLegendId}
                aria-describedby={
                  visibleErrors.paymentMethod ? paymentErrorId : undefined
                }
                disabled={isSubmitting}
                className="rounded-[1.35rem] border border-line bg-card p-5 shadow-[0_8px_28px_rgba(36,29,22,0.05)] sm:p-6"
              >
                <legend
                  id={paymentLegendId}
                  className="sr-only"
                >
                  Select payment method
                </legend>
                <div className="border-b border-line pb-4">
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    Payment method
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Choose how you prefer to settle once {shopName || "the shop"} confirms your order.
                  </p>
                </div>

                <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
                  {/* GPay / UPI */}
                  <label
                    className={`group relative flex cursor-pointer items-start gap-3.5 rounded-2xl border p-4 transition duration-200 ${
                      paymentMethod === "upi"
                        ? "border-[#12402b] bg-gradient-to-br from-[#f1f8f3] to-[#e6f2ea] shadow-[0_6px_18px_rgba(18,64,43,0.10)] ring-1 ring-[#12402b]"
                        : "border-line bg-cream/40 hover:border-[#12402b]/45 hover:bg-cream/80"
                    } ${isSubmitting ? "cursor-not-allowed opacity-65" : ""}`}
                  >
                    <input
                      ref={upiRadioRef}
                      type="radio"
                      name="paymentMethod"
                      value="upi"
                      checked={paymentMethod === "upi"}
                      onChange={() => {
                        setPaymentMethod("upi");
                        setTouched((prev) => ({ ...prev, paymentMethod: true }));
                        if (submissionError) setSubmissionError(null);
                      }}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                        paymentMethod === "upi"
                          ? "border-[#12402b]/20 bg-[#12402b] text-white"
                          : "border-line bg-white text-ink-muted group-hover:text-[#12402b]"
                      }`}
                    >
                      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <rect x="4" y="3" width="16" height="18" rx="3" />
                        <path d="M9 17h6M12 7v5m0 0-2-2m2 2 2-2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">
                          GPay / UPI
                        </span>
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                            paymentMethod === "upi"
                              ? "border-[#12402b] bg-[#12402b]"
                              : "border-[#b9ab97] bg-white"
                          }`}
                        >
                          {paymentMethod === "upi" ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          ) : null}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-ink-muted">
                        Pay via GPay, PhonePe, or any UPI app after confirmation.
                      </span>
                    </span>
                  </label>

                  {/* Cash on Delivery */}
                  <label
                    className={`group relative flex cursor-pointer items-start gap-3.5 rounded-2xl border p-4 transition duration-200 ${
                      paymentMethod === "cod"
                        ? "border-[#12402b] bg-gradient-to-br from-[#f1f8f3] to-[#e6f2ea] shadow-[0_6px_18px_rgba(18,64,43,0.10)] ring-1 ring-[#12402b]"
                        : "border-line bg-cream/40 hover:border-[#12402b]/45 hover:bg-cream/80"
                    } ${isSubmitting ? "cursor-not-allowed opacity-65" : ""}`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="cod"
                      checked={paymentMethod === "cod"}
                      onChange={() => {
                        setPaymentMethod("cod");
                        setTouched((prev) => ({ ...prev, paymentMethod: true }));
                        if (submissionError) setSubmissionError(null);
                      }}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                        paymentMethod === "cod"
                          ? "border-[#12402b]/20 bg-[#12402b] text-white"
                          : "border-line bg-white text-ink-muted group-hover:text-[#12402b]"
                      }`}
                    >
                      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <rect x="3" y="6" width="18" height="12" rx="2.5" />
                        <circle cx="12" cy="12" r="2.5" />
                        <path d="M7 12h.01M17 12h.01" strokeLinecap="round" />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">
                          Cash on Delivery
                        </span>
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                            paymentMethod === "cod"
                              ? "border-[#12402b] bg-[#12402b]"
                              : "border-[#b9ab97] bg-white"
                          }`}
                        >
                          {paymentMethod === "cod" ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          ) : null}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-ink-muted">
                        {fulfillmentType === "pickup"
                          ? "Pay in cash when you pick up your order."
                          : "Hand cash directly when your order arrives at your flat."}
                      </span>
                    </span>
                  </label>
                </div>

                {visibleErrors.paymentMethod ? (
                  <p
                    id={paymentErrorId}
                    role="alert"
                    className="mt-3 text-xs font-medium text-danger"
                  >
                    {visibleErrors.paymentMethod}
                  </p>
                ) : null}
              </fieldset>

              {/* Active loading skeleton */}
              {isSubmitting ? <CheckoutSkeleton /> : null}

              {/* Submission Error Banner (preserves form & cart + supports safe retry) */}
              {submissionError ? (
                <div
                  role="alert"
                  data-testid="checkout-error-banner"
                  className="rounded-[1.25rem] border border-[#eabfb9] bg-danger-soft p-5 text-danger shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <svg
                      className="mt-0.5 h-5 w-5 shrink-0"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm-.75-11.5a.75.75 0 0 1 1.5 0v4.25a.75.75 0 0 1-1.5 0V6.5zm.75 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{submissionError.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-ink">
                        {submissionError.message}
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2.5">
                        {submissionError.canRetry ? (
                          <button
                            type="submit"
                            disabled={isSubmitting}
                            data-testid="retry-order-button"
                            className="inline-flex items-center rounded-xl bg-[#12402b] px-4 py-2 text-xs font-semibold text-[#fbf7f0] transition hover:bg-[#0c2e1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
                          >
                            Try again safely
                          </button>
                        ) : null}
                        {submissionError.suggestBackToMenu ? (
                          <button
                            type="button"
                            onClick={onBack}
                            disabled={isSubmitting}
                            className="inline-flex items-center rounded-xl border border-danger/30 bg-white px-4 py-2 text-xs font-semibold text-danger transition hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                          >
                            Back to menu
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Right column: Order Summary & Desktop Primary CTA */}
            <aside className="lg:sticky lg:top-8">
              <div className="rounded-[1.35rem] border border-line bg-card p-5 shadow-[0_10px_32px_rgba(36,29,22,0.06)] sm:p-6">
                <div className="flex items-baseline justify-between gap-2 border-b border-line pb-4">
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-ink">
                      Your basket
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {summary.totalQuantity}{" "}
                      {summary.totalQuantity === 1 ? "item" : "items"} from{" "}
                      {shopName || shopSlug}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onBack}
                    disabled={isSubmitting}
                    className="text-xs font-semibold text-[#12402b] underline decoration-[#12402b]/40 underline-offset-4 transition hover:text-[#0c2e1f] disabled:opacity-50"
                  >
                    Edit items
                  </button>
                </div>

                <ul className="mt-4 divide-y divide-line">
                  {summary.lines.map((line) => (
                    <li
                      key={line.itemId}
                      className="flex items-start justify-between gap-3.5 py-3.5 first:pt-1 last:pb-1"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <DishThumbnail
                          itemId={line.itemId}
                          name={line.name}
                          imageUrl={line.imageUrl}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-ink">
                              {line.name}
                            </p>
                            <span className="inline-flex items-center rounded-full border border-[#d6e3da] bg-[#eef5f0] px-2 py-0.5 text-[11px] font-semibold text-[#12402b] tabular-nums">
                              × {line.quantity}
                            </span>
                          </div>
                          {line.description ? (
                            <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                              {line.description}
                            </p>
                          ) : null}
                          <p className="mt-1 text-xs text-ink-muted tabular-nums">
                            {line.missingFromMenu
                              ? "Unavailable"
                              : `${formatPaise(line.unitPricePaise)} each`}
                          </p>
                          {line.exceedsStock && !line.missingFromMenu ? (
                            <p className="mt-1 inline-block rounded-md bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">
                              {line.soldOut || line.stock <= 0
                                ? "Sold out"
                                : `Only ${line.stock} left`}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                        {line.missingFromMenu ? "—" : formatPaise(line.lineTotalPaise)}
                      </p>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 space-y-2 border-t border-line pt-4">
                  {loyaltyDiscountPaise > 0 ? (
                    <div className="flex items-baseline justify-between gap-3 text-xs font-semibold text-[#12402b]">
                      <span>Loyalty reward discount</span>
                      <span className="tabular-nums">
                        −{formatPaise(loyaltyDiscountPaise)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold text-ink">
                      Estimated total
                    </span>
                    <span
                      data-testid="estimated-subtotal"
                      className="font-serif text-2xl font-semibold text-[#12402b] tabular-nums"
                    >
                      {estimatedTotalFormatted}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Final bill is confirmed by the shop using live menu prices when saved.
                  </p>
                </div>

                {/* Desktop CTA */}
                <div className="mt-5 hidden lg:block">
                  <button
                    type="submit"
                    disabled={!canPlaceOrder}
                    data-testid="place-order-desktop"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#12402b] px-5 py-3.5 text-sm font-semibold text-[#fbf7f0] shadow-[0_8px_22px_rgba(18,64,43,0.24)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#0c2e1f] active:translate-y-0 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b] focus-visible:ring-offset-2"
                  >
                    {isSubmitting ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                        />
                        <span>Placing order…</span>
                      </>
                    ) : (
                      <span>{ctaText}</span>
                    )}
                  </button>
                  <p className="mt-3 text-center text-[11px] text-ink-muted">
                    Protected by duplicate-order prevention · Safe retry enabled
                  </p>
                </div>
              </div>
            </aside>
          </div>

          {/* Mobile Sticky Bottom Checkout CTA */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/90 bg-cream/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(36,29,22,0.09)] backdrop-blur-md lg:hidden">
            <div className="mx-auto flex max-w-2xl items-center gap-3">
              <div className="min-w-0 shrink-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Est. total
                </p>
                <p className="font-serif text-lg font-semibold text-[#12402b] tabular-nums">
                  {estimatedTotalFormatted}
                </p>
              </div>
              <button
                type="submit"
                disabled={!canPlaceOrder}
                data-testid="place-order-mobile"
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#12402b] px-4 py-3.5 text-sm font-semibold text-[#fbf7f0] shadow-[0_6px_18px_rgba(18,64,43,0.26)] transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12402b]"
              >
                  {isSubmitting ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      />
                      <span>Placing order…</span>
                    </>
                  ) : (
                    <span>
                      {isOpen === false
                        ? "Shop paused"
                        : submissionError
                          ? "Try again"
                          : "Place order"}
                    </span>
                  )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
