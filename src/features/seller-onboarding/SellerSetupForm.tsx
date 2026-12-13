"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, type FormEvent } from "react";

import { signOutAction } from "@/app/seller/sign-in/actions";
import { createShopAction } from "@/app/seller/setup/actions";
import type { SetupFieldErrors, SetupState } from "@/app/seller/setup/types";
import { TiffinMark } from "@/features/storefront/artwork";
import {
  MAX_SHOP_NAME,
  isE164Phone,
  isShopSlug,
  normalizeShopSlug,
  suggestShopSlug,
} from "@/lib/validation";

const initialState: SetupState = null;

export function SellerSetupForm() {
  const [state, formAction, pending] = useActionState(createShopAction, initialState);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [phone, setPhone] = useState("");
  const [localErrors, setLocalErrors] = useState<SetupFieldErrors>({});

  const [editedSinceSubmit, setEditedSinceSubmit] = useState(false);

  // A new server result replaces whatever the seller dismissed while editing.
  useEffect(() => {
    setEditedSinceSubmit(false);
  }, [state]);

  const serverFieldErrors =
    state?.status === "error" && !editedSinceSubmit ? state.fieldErrors : undefined;
  const errors: SetupFieldErrors = {
    ...serverFieldErrors,
    ...localErrors,
  };

  function handleNameChange(value: string) {
    setName(value);
    setEditedSinceSubmit(true);
    setLocalErrors((previous) => ({ ...previous, name: undefined }));
    if (!slugEdited) {
      setSlug(suggestShopSlug(value));
      setLocalErrors((previous) => ({ ...previous, slug: undefined }));
    }
  }

  function handleSlugChange(value: string) {
    setSlugEdited(true);
    setSlug(normalizeShopSlug(value));
    setEditedSinceSubmit(true);
    setLocalErrors((previous) => ({ ...previous, slug: undefined }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const nextErrors: SetupFieldErrors = {};
    const trimmedName = name.trim();

    if (trimmedName.length === 0 || trimmedName.length > MAX_SHOP_NAME) {
      nextErrors.name = `Enter a business name of up to ${MAX_SHOP_NAME} characters.`;
    }
    if (!isShopSlug(slug)) {
      nextErrors.slug = "Use 1–40 lowercase letters, numbers or dashes.";
    }
    if (!isE164Phone(phone.trim().replace(/[\s().-]/g, ""))) {
      nextErrors.phone = "Use the full number including the country code.";
    }

    if (Object.keys(nextErrors).length > 0) {
      event.preventDefault();
      setLocalErrors(nextErrors);
      return;
    }

    setLocalErrors({});
  }

  return (
    <main className="min-h-dvh bg-cream text-ink">
      <div className="mx-auto w-full max-w-lg px-4 py-6 sm:px-6 sm:py-10">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2.5 rounded-control text-sm font-semibold text-ink-muted transition hover:text-brand-strong"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand/15 bg-brand-soft">
            <TiffinMark className="h-6 w-6" />
          </span>
          ← Back to DukaanLive
        </Link>

        <div className="surface mt-6 w-full p-6 sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-strong">
            One last step
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink">
            Set up your shop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            You are signed in. Add your business details and we will create your
            public shop page. You can add products straight after.
          </p>

          <form action={formAction} onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="name" className="block text-sm font-medium">
                Business name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required
                maxLength={MAX_SHOP_NAME}
                autoComplete="organization"
                value={name}
                onChange={(event) => handleNameChange(event.target.value)}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "name-error" : undefined}
                placeholder="Meena's Tiffin"
                className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
              />
              {errors.name ? (
                <p id="name-error" className="mt-1.5 text-xs font-medium text-danger">
                  {errors.name}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-ink-muted">
                  The name buyers see at the top of your shop page.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="slug" className="block text-sm font-medium">
                Shop link
              </label>
              <div className="mt-1.5 flex items-center rounded-control border border-line bg-cream transition-colors focus-within:border-brand/50">
                <span className="pl-3 text-sm font-medium text-ink-muted" aria-hidden="true">
                  /s/
                </span>
                <input
                  id="slug"
                  name="slug"
                  type="text"
                  required
                  maxLength={40}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={slug}
                  onChange={(event) => handleSlugChange(event.target.value)}
                  aria-invalid={Boolean(errors.slug)}
                  aria-describedby={errors.slug ? "slug-error" : "slug-help"}
                  placeholder="meenas-tiffin"
                  className="min-h-12 w-full rounded-control bg-transparent px-1.5 pr-3 text-base text-ink focus:outline-none"
                />
              </div>
              {errors.slug ? (
                <p id="slug-error" className="mt-1.5 text-xs font-medium text-danger">
                  {errors.slug}
                </p>
              ) : (
                <p id="slug-help" className="mt-1.5 text-xs text-ink-muted">
                  Lowercase letters, numbers and dashes only. Your shop opens at{" "}
                  <span className="font-mono text-[11px] text-ink">
                    /s/{slug || "your-shop"}
                  </span>
                  . Choose carefully: shared links and printed QR codes keep this
                  address.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="phone" className="block text-sm font-medium">
                WhatsApp number
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                required
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value);
                  setEditedSinceSubmit(true);
                  setLocalErrors((previous) => ({ ...previous, phone: undefined }));
                }}
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={errors.phone ? "phone-error" : "phone-help"}
                placeholder="+919876543210"
                className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
              />
              {errors.phone ? (
                <p id="phone-error" className="mt-1.5 text-xs font-medium text-danger">
                  {errors.phone}
                </p>
              ) : (
                <p id="phone-help" className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  Include the country code, for example +919876543210. Buyers
                  prepare an order message addressed to this number. It is never
                  shown on your public shop page.
                </p>
              )}
            </div>

            <div aria-live="polite">
              {state?.status === "error" && !editedSinceSubmit ? (
                <p
                  role="alert"
                  className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger"
                >
                  {state.message}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={pending}
              className="min-h-12 w-full rounded-control bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Creating your shop…" : "Create my shop"}
            </button>
          </form>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line/80 pt-4">
            <p className="text-xs leading-relaxed text-ink-muted">
              Already created a shop with this account? It opens straight away.
            </p>
            <form action={signOutAction}>
              <button
                type="submit"
                className="min-h-9 rounded-control px-2 text-xs font-semibold text-ink-muted underline decoration-line underline-offset-4 transition hover:text-brand-strong"
              >
                Use a different account
              </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}
