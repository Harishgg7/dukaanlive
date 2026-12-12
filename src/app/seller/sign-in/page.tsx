"use client";

import { useActionState } from "react";

import { signInAction } from "./actions";
import type { SignInState } from "./types";

const initialState: SignInState = null;

export default function SellerSignInPage() {
  const [state, formAction, pending] = useActionState(signInAction, initialState);

  return (
    <main className="page-shell flex min-h-dvh items-center py-12">
      <div className="surface mx-auto w-full max-w-md p-6 sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand">
          DukaanLive
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Seller sign in</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Use the email and password of the Supabase Auth user that owns your
          shop.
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
              className="mt-1 w-full rounded-control border border-line bg-cream px-3 py-2 text-sm"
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
              className="mt-1 w-full rounded-control border border-line bg-cream px-3 py-2 text-sm"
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
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-xs text-ink-muted">
          No seller account yet? Create the Auth user in your Supabase project,
          then run the seed SQL. The exact steps are in README.md.
        </p>
      </div>
    </main>
  );
}
