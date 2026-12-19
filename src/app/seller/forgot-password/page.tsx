"use client";

import Link from "next/link";
import { useActionState } from "react";

import { TiffinMark } from "@/features/storefront/artwork";

import { requestPasswordResetAction } from "./actions";
import type { ForgotPasswordState } from "./types";

const initialState: ForgotPasswordState = null;

export default function SellerForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(
    requestPasswordResetAction,
    initialState,
  );

  return (
    <main className="min-h-dvh bg-cream text-ink">
      <div className="mx-auto w-full max-w-md px-4 py-6 sm:px-6 sm:py-10">
        <Link
          href="/seller/sign-in"
          className="inline-flex min-h-11 items-center gap-2.5 rounded-control text-sm font-semibold text-ink-muted transition hover:text-brand-strong"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand/15 bg-brand-soft">
            <TiffinMark className="h-6 w-6" />
          </span>
          ← Back to sign in
        </Link>

        <div className="surface mt-6 w-full p-6 sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-strong">
            Seller console
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink">
            Reset your password
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Enter the email you sign in with. If it belongs to a seller account,
            Supabase will email a one-time link to set a new password.
          </p>

          {state?.status === "sent" ? (
            <div
              role="status"
              className="mt-4 rounded-control border border-success/30 bg-success-soft px-3 py-2 text-sm text-ink"
            >
              <p className="font-semibold">Check your email</p>
              <p className="mt-1 leading-relaxed">
                We asked Supabase to send a reset link to {state.email}. Open it
                in this browser, then choose a new password. The link expires,
                and the old password keeps working until you change it.
              </p>
            </div>
          ) : null}

          <form action={formAction} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
              />
            </div>

            {state?.status === "error" ? (
              <p
                role="alert"
                className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger"
              >
                {state.message}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={pending}
              className="min-h-12 w-full rounded-control bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Sending…" : "Send reset link"}
            </button>
          </form>

          <p className="mt-6 border-t border-line/80 pt-4 text-xs leading-relaxed text-ink-muted">
            Remembered it?{" "}
            <Link
              href="/seller/sign-in"
              className="font-semibold text-brand-strong underline decoration-brand/40 underline-offset-4"
            >
              Sign in
            </Link>
            .
          </p>
        </div>
      </div>
    </main>
  );
}
