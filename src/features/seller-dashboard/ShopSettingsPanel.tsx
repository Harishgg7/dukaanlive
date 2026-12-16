"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import type { ShopSettings, ShopSettingsUpdate } from "@/lib/contracts";
import {
  MAX_ORDER_HOURS,
  MAX_PAUSED_REASON,
  MAX_SHOP_NAME,
  MAX_UPI_ID,
  isE164Phone,
  isValidUpiId,
  normalizePhone,
} from "@/lib/validation";

export type ShopSettingsPanelProps = {
  shopSlug: string;
  settings: ShopSettings;
  saving: boolean;
  error: string | null;
  onSave: (patch: ShopSettingsUpdate) => Promise<boolean>;
  onClose: () => void;
};

export function ShopSettingsPanel({
  shopSlug,
  settings,
  saving,
  error,
  onSave,
  onClose,
}: ShopSettingsPanelProps) {
  const titleId = useId();
  const nameId = useId();
  const phoneId = useId();
  const upiId = useId();
  const pausedReasonId = useId();
  const orderHoursId = useId();

  const [name, setName] = useState(settings.name);
  const [phone, setPhone] = useState(settings.phone);
  const [upiInput, setUpiInput] = useState(settings.upiId ?? "");
  const [isOpen, setIsOpen] = useState(settings.isOpen);
  const [pausedReason, setPausedReason] = useState(settings.pausedReason);
  const [orderHours, setOrderHours] = useState(settings.orderHours);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const trimmedName = name.trim();
    const normalizedPhone = normalizePhone(phone);
    const trimmedUpi = upiInput.trim();
    const trimmedReason = pausedReason.trim();
    const trimmedHours = orderHours.trim();

    if (trimmedName.length === 0 || trimmedName.length > MAX_SHOP_NAME) {
      setFieldError(`Shop name must be 1–${MAX_SHOP_NAME} characters.`);
      return;
    }
    if (!isE164Phone(normalizedPhone)) {
      setFieldError("WhatsApp number must include country code, e.g. +919876543210.");
      return;
    }
    if (trimmedUpi.length > 0 && !isValidUpiId(trimmedUpi)) {
      setFieldError("Enter a valid UPI ID like meena.tiffin@okaxis, or clear it.");
      return;
    }
    if (trimmedReason.length > MAX_PAUSED_REASON) {
      setFieldError(`Paused message must be under ${MAX_PAUSED_REASON} characters.`);
      return;
    }
    if (trimmedHours.length > MAX_ORDER_HOURS) {
      setFieldError(`Order hours must be under ${MAX_ORDER_HOURS} characters.`);
      return;
    }

    setFieldError(null);

    const patch: ShopSettingsUpdate = {};
    if (trimmedName !== settings.name) patch.name = trimmedName;
    if (normalizedPhone !== settings.phone) patch.phone = normalizedPhone;
    const nextUpi = trimmedUpi.length > 0 ? trimmedUpi : null;
    if (nextUpi !== settings.upiId) patch.upiId = nextUpi;
    if (isOpen !== settings.isOpen) patch.isOpen = isOpen;
    if (trimmedReason !== settings.pausedReason) patch.pausedReason = trimmedReason;
    if (trimmedHours !== settings.orderHours) patch.orderHours = trimmedHours;

    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }

    const saved = await onSave(patch);
    if (saved) {
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#30180F]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E8D5B9] bg-[#FFFDF9] p-6 shadow-[0_24px_60px_-20px_rgba(48,24,15,0.45)] sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]">
              /s/{shopSlug}
            </p>
            <h2
              id={titleId}
              className="mt-0.5 font-serif text-xl font-semibold text-[#30180F]"
            >
              Shop settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close shop settings"
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-xs font-semibold text-[#68412D] hover:bg-[#E8D5B9]/50 hover:text-[#30180F] disabled:opacity-50"
          >
            Close
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <div className="rounded-2xl border border-[#E8D5B9] bg-[#FFF6E9] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#30180F]">
                  Storefront status
                </p>
                <p className="text-[11px] text-[#68412D]">
                  Pause orders anytime without losing your menu.
                </p>
              </div>
              <div
                className="inline-flex rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] p-1"
                role="group"
                aria-label="Shop open status"
              >
                <button
                  type="button"
                  disabled={saving}
                  aria-pressed={isOpen}
                  onClick={() => setIsOpen(true)}
                  className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    isOpen
                      ? "bg-[#30180F] text-[#FFF6E9]"
                      : "text-[#68412D] hover:text-[#30180F]"
                  }`}
                >
                  Open
                </button>
                <button
                  type="button"
                  disabled={saving}
                  aria-pressed={!isOpen}
                  onClick={() => setIsOpen(false)}
                  className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    !isOpen
                      ? "bg-[#C47756] text-[#FFF6E9]"
                      : "text-[#68412D] hover:text-[#30180F]"
                  }`}
                >
                  Paused
                </button>
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor={pausedReasonId}
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
              >
                Paused note <span className="normal-case">(shown when paused)</span>
              </label>
              <input
                id={pausedReasonId}
                type="text"
                maxLength={MAX_PAUSED_REASON}
                value={pausedReason}
                disabled={saving}
                onChange={(event) => setPausedReason(event.target.value)}
                placeholder="Back at 5:30 PM for evening snacks"
                className="mt-1 min-h-11 w-full rounded-xl border border-[#E8D5B9] bg-[#FFFDF9] px-3 text-sm text-[#30180F] focus:border-[#C58B45] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={nameId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Shop name
            </label>
            <input
              id={nameId}
              type="text"
              required
              maxLength={MAX_SHOP_NAME}
              value={name}
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm font-medium text-[#30180F] focus:border-[#C58B45] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={phoneId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              WhatsApp number
            </label>
            <input
              id={phoneId}
              type="tel"
              required
              inputMode="tel"
              value={phone}
              disabled={saving}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+919876543210"
              className="mt-1 min-h-11 w-full rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm font-medium text-[#30180F] focus:border-[#C58B45] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={upiId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              UPI ID <span className="normal-case">(for buyer QR checkout)</span>
            </label>
            <input
              id={upiId}
              type="text"
              maxLength={MAX_UPI_ID}
              value={upiInput}
              disabled={saving}
              onChange={(event) => setUpiInput(event.target.value)}
              placeholder="meena.tiffin@okaxis"
              className="mt-1 min-h-11 w-full rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm font-medium text-[#30180F] focus:border-[#C58B45] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={orderHoursId}
              className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#68412D]"
            >
              Order hours
            </label>
            <input
              id={orderHoursId}
              type="text"
              maxLength={MAX_ORDER_HOURS}
              value={orderHours}
              disabled={saving}
              onChange={(event) => setOrderHours(event.target.value)}
              placeholder="7:30 AM – 10:30 AM, 5:30 PM – 8:30 PM"
              className="mt-1 min-h-11 w-full rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3 text-sm text-[#30180F] focus:border-[#C58B45] focus:outline-none"
            />
          </div>

          {fieldError || error ? (
            <p
              role="alert"
              className="rounded-2xl border border-[#C47756]/60 bg-[#C47756]/14 px-3.5 py-2.5 text-xs font-medium text-[#30180F]"
            >
              {fieldError ?? error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-11 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] px-4 text-sm font-semibold text-[#68412D] hover:bg-[#E8D5B9]/40 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 rounded-2xl bg-[#30180F] px-5 text-sm font-semibold text-[#FFF6E9] shadow-xs hover:bg-[#68412D] disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save settings"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
