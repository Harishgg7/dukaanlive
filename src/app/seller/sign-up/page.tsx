"use client";

import Link from "next/link";
import { useActionState } from "react";

import { TiffinMark } from "@/features/storefront/artwork";
import { MIN_PASSWORD } from "@/lib/validation";

import { signUpAction } from "./actions";
import type { SignUpState } from "./types";

const initialState: SignUpState = null;

export default function SellerSignUpPage() {
  const [state, formAction, pending] = useActionState(signUpAction, initialState);
  const fieldErrors = state?.status === "error" ? state.fieldErrors : undefined;

  return (
    <main className="min-h-dvh bg-cream text-ink">
      <div className="mx-auto w-full max-w-md px-4 py-6 sm:px-6 sm:py-10">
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
            Seller onboarding
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink">
            Open your shop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            For tiffin kitchens, home bakers and other small local businesses.
            Create an account, then add your business name, shop link and
            WhatsApp number.
          </p>

          {state?.status === "verify-email" ? (
            <div
              role="status"
              className="mt-6 rounded-control border border-brand/20 bg-brand-soft/70 px-4 py-4"
            >
              <h2 className="font-serif text-lg font-semibold text-ink">
                Check your email
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink">
                We sent a confirmation link to{" "}
                <strong className="break-all font-semibold">{state.email}</strong>.
                Open it to finish creating your account.
              </p>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-muted">
                <li>
                  Open the link in this same browser on this device. The sign-up
                  confirmation is tied to a code saved here, so a link opened
                  somewhere else cannot finish sign-in.
                </li>
                <li>
                  If the link opened on another device, confirm the email there and
                  then sign in here with your email and password.
                </li>
                <li>Nothing after a minute? Check spam, then try signing in.</li>
              </ul>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  href="/seller/sign-in"
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-strong"
                >
                  Go to sign in
                </Link>
                <a
                  href="/seller/sign-up"
                  className="inline-flex min-h-11 items-center justify-center rounded-control border border-line bg-card px-4 text-sm font-semibold text-ink transition hover:border-brand/30 hover:text-brand-strong"
                >
                  Use a different email
                </a>
              </div>
            </div>
          ) : (
            <form action={formAction} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="email" className="block text-sm font-medium">
                  Email
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  aria-invalid={Boolean(fieldErrors?.email)}
                  aria-describedby={fieldErrors?.email ? "email-error" : undefined}
                  className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
                />
                {fieldErrors?.email ? (
                  <p id="email-error" className="mt-1.5 text-xs font-medium text-danger">
                    {fieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium">
                  Password
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD}
                  aria-invalid={Boolean(fieldErrors?.password)}
                  aria-describedby={
                    fieldErrors?.password ? "password-error" : "password-help"
                  }
                  className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
                />
                <p id="password-help" className="mt-1.5 text-xs text-ink-muted">
                  At least {MIN_PASSWORD} characters.
                </p>
                {fieldErrors?.password ? (
                  <p
                    id="password-error"
                    className="mt-1.5 text-xs font-medium text-danger"
                  >
                    {fieldErrors.password}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium">
                  Confirm password
                </label>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD}
                  aria-invalid={Boolean(fieldErrors?.confirmPassword)}
                  aria-describedby={
                    fieldErrors?.confirmPassword ? "confirm-password-error" : undefined
                  }
                  className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
                />
                {fieldErrors?.confirmPassword ? (
                  <p
                    id="confirm-password-error"
                    className="mt-1.5 text-xs font-medium text-danger"
                  >
                    {fieldErrors.confirmPassword}
                  </p>
                ) : null}
              </div>

              <div aria-live="polite">
                {state?.status === "error" ? (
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
                {pending ? "Creating your account…" : "Create seller account"}
              </button>

              <p className="text-xs leading-relaxed text-ink-muted">
                Your WhatsApp number is only used for the order message buyers
                prepare. It is never shown on your public shop page.
              </p>
            </form>
          )}

          <p className="mt-6 border-t border-line/80 pt-4 text-sm text-ink-muted">
            Already have a shop?{" "}
            <Link
              href="/seller/sign-in"
              className="font-semibold text-brand-strong underline decoration-brand/40 underline-offset-4"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
