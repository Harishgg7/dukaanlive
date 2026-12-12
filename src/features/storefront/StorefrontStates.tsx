import Link from "next/link";
import type { ReactElement } from "react";

import { TiffinMark } from "./artwork";

export function StorefrontSkeleton(): ReactElement {
  return (
    <main
      className="mx-auto w-full max-w-3xl px-4 pt-4 pb-16 sm:px-6 sm:pt-6"
      aria-busy="true"
    >
      <p role="status" className="sr-only">
        Loading today&apos;s menu…
      </p>
      <div className="h-44 animate-pulse rounded-[1.75rem] bg-brand-soft/80 sm:h-56" />
      <div className="mt-8 flex items-center justify-between gap-4">
        <div className="h-7 w-40 animate-pulse rounded-full bg-line" />
        <div className="h-10 w-24 animate-pulse rounded-full bg-line/70" />
      </div>
      <div className="mt-5 overflow-hidden rounded-card border border-line bg-card">
        {[0, 1].map((row) => (
          <div
            key={row}
            className="flex gap-4 border-b border-line p-4 last:border-b-0 sm:p-5"
          >
            <div className="h-24 w-24 shrink-0 animate-pulse rounded-2xl bg-line/70" />
            <div className="flex-1 space-y-3 py-1">
              <div className="h-4 w-2/3 animate-pulse rounded-full bg-line" />
              <div className="h-3 w-full animate-pulse rounded-full bg-line/70" />
              <div className="h-3 w-1/2 animate-pulse rounded-full bg-line/60" />
              <div className="h-9 w-24 animate-pulse rounded-full bg-line/70" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}

export function StorefrontNotFound({
  shopSlug,
}: {
  shopSlug: string;
}): ReactElement {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-14 sm:px-6 sm:py-20">
      <div className="rounded-[1.5rem] border border-line bg-card px-6 py-10 text-center shadow-card sm:px-10">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/15 bg-brand-soft">
          <TiffinMark className="h-9 w-9 opacity-80" />
        </span>
        <h1 className="mt-5 font-serif text-3xl font-semibold tracking-tight text-ink">
          This kitchen isn&apos;t here
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          No shop was found at{" "}
          <code className="break-all rounded bg-cream px-1.5 py-0.5 text-ink">
            /s/{shopSlug}
          </code>
          . Check the link you were sent, or ask the kitchen for a fresh one.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-5 text-sm font-semibold text-cream transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          Go to DukaanLive
        </Link>
      </div>
    </main>
  );
}

export function StorefrontError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): ReactElement {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-14 sm:px-6 sm:py-20">
      <div
        role="alert"
        className="rounded-[1.5rem] border border-line bg-card px-6 py-10 text-center shadow-card sm:px-10"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-warning/20 bg-warning-soft text-warning">
          <svg
            viewBox="0 0 24 24"
            className="h-7 w-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path
              d="M12 8v5m0 3h.01M10.3 4.3 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <h1 className="mt-5 font-serif text-3xl font-semibold tracking-tight text-ink">
          We couldn&apos;t load this menu
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-5 text-sm font-semibold text-cream transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
