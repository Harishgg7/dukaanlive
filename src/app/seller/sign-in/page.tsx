"use client";

import Link from "next/link";
import { useActionState } from "react";

import { TiffinMark } from "@/features/storefront/artwork";

import { signInAction } from "./actions";
import type { SignInState } from "./types";

const initialState: SignInState = null;

export default function SellerSignInPage() {
  const [state, formAction, pending] = useActionState(signInAction, initialState);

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
            Seller console
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink">
            Welcome back
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Sign in to see today&apos;s orders and publish menu updates for your
            kitchen.
          </p>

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

            <div>
              <label htmlFor="password" className="block text-sm font-medium">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="mt-1.5 min-h-12 w-full rounded-control border border-line bg-cream px-3 text-base text-ink"
              />
            </div>

            <div aria-live="polite">
              {state?.error ? (
                <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
                  {state.error}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={pending}
              className="min-h-12 w-full rounded-control bg-brand px-4 text-base font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 border-t border-line/80 pt-4 text-xs leading-relaxed text-ink-muted">
            No seller account yet? Ask your DukaanLive contact to set one up for
            your kitchen.
          </p>
        </div>
      </div>
    </main>
  );
}

