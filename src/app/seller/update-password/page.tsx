"use client";

import Link from "next/link";
import { useActionState } from "react";

import { TiffinMark } from "@/features/storefront/artwork";

import { updatePasswordAction } from "./actions";
import type { UpdatePasswordState } from "./types";

const initialState: UpdatePasswordState = null;

export default function SellerUpdatePasswordPage() {
  const [state, formAction, pending] = useActionState(
    updatePasswordAction,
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
            Choose a new password
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Your reset link signed you in for this one change. Pick a password
            you have not used here before; your email stays the same.
          </p>

          <form action={formAction} className="mt-6 space-y-4">
            <div>
              <label htmlFor="password" className="block text-sm font-medium">
                New password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="confirmPassword"
                className="block text-sm font-medium"
              >
                Confirm new password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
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
              {pending ? "Saving…" : "Save new password"}
            </button>
          </form>

          <p className="mt-6 border-t border-line/80 pt-4 text-xs leading-relaxed text-ink-muted">
            Link expired?{" "}
            <Link
              href="/seller/forgot-password"
              className="font-semibold text-brand-strong underline decoration-brand/40 underline-offset-4"
            >
              Request a new reset email
            </Link>
            .
          </p>
        </div>
      </div>
    </main>
  );
}
