import type { Metadata } from "next";
import Link from "next/link";
import type { ReactElement } from "react";

import { TiffinCarrierArt, TiffinMark } from "@/features/storefront/artwork";

export const metadata: Metadata = {
  title: "DukaanLive · Neighbourhood shops, ordered simply",
  description:
    "Open a shop link for your tiffin kitchen, home bakes or other small local business. Buyers order in a minute, and sellers update their catalogue by voice or text.",
};

function MicIcon(): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </svg>
  );
}

function SplitScreenIcon(): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M12 4v16" />
    </svg>
  );
}

function ArrowIcon(): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}

export default function HomePage(): ReactElement {
  return (
    <div className="min-h-dvh bg-cream text-ink">
      <header className="border-b border-line/70">
        <div className="mx-auto flex min-h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="flex min-h-11 items-center gap-2 rounded-control focus-visible:outline-none"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand/15 bg-brand-soft">
              <TiffinMark className="h-6 w-6" />
            </span>
            <span className="font-serif text-base font-semibold tracking-tight text-ink">
              Dukaan<span className="text-brand">Live</span>
            </span>
          </Link>

          <Link
            href="/seller/sign-in"
            className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-ink underline decoration-line decoration-1 underline-offset-4 transition hover:text-brand-strong hover:decoration-brand/40"
          >
            Seller sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-10 sm:px-6 sm:pb-14">
        <section
          aria-labelledby="hero-title"
          className="grid gap-7 pt-7 sm:pt-10 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:items-center lg:gap-12 lg:pt-16"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-strong">
              For small local businesses
            </p>
            <h1
              id="hero-title"
              className="mt-3 font-serif text-[2.4rem] font-semibold leading-[1.02] tracking-[-0.02em] text-ink sm:text-6xl lg:text-[4.2rem]"
            >
              Your shop,{" "}
              <em className="italic text-brand-strong">
                open for orders.
              </em>
            </h1>
            <p className="mt-5 max-w-md text-[0.975rem] leading-relaxed text-ink-muted sm:text-lg">
              Tiffin kitchens, home bakers and other local shops: create a shop
              link, add what is available today, and take orders without an app.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:mt-8 sm:max-w-md">
              <div className="flex flex-col gap-2">
                <Link
                  href="/seller/sign-up"
                  className="group inline-flex min-h-[3.25rem] w-full items-center justify-between gap-3 rounded-full bg-brand px-5 py-3.5 text-base font-semibold text-white shadow-card transition hover:bg-brand-strong active:scale-[0.99]"
                >
                  <span>Create your shop</span>
                  <ArrowIcon />
                </Link>

                <p className="text-xs leading-relaxed text-ink-muted">
                  Add products, share your link, and take orders on WhatsApp.
                </p>
              </div>

              <Link
                href="/demo"
                className="group inline-flex min-h-[3.25rem] w-full items-center justify-between gap-3 rounded-control border border-brand/35 bg-brand-soft/70 px-4 py-3 transition hover:border-brand hover:bg-brand-soft"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                    <SplitScreenIcon />
                  </span>
                  <span className="min-w-0 text-left">
                    <span className="block text-sm font-semibold text-ink group-hover:text-brand-strong">
                      Try live split-screen demo
                    </span>
                    <span className="block text-xs text-ink-muted">
                      Seller console + buyer storefront · No sign-in required
                    </span>
                  </span>
                </span>
                <ArrowIcon />
              </Link>

              <Link
                href="/s/meenas-tiffin"
                className="group inline-flex min-h-[3rem] w-full items-center gap-3 rounded-control border border-line bg-card px-4 py-3 transition hover:border-brand/30 hover:text-brand-strong"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-strong">
                  <MicIcon />
                </span>
                <span className="min-w-0 text-left">
                  <span className="block text-sm font-semibold text-ink group-hover:text-brand-strong">
                    See a fictional example shop
                  </span>
                  <span className="block text-xs text-ink-muted">
                    Storefront · Meena&apos;s Tiffin
                  </span>
                </span>
              </Link>

              <p className="text-xs leading-relaxed text-ink-muted">
                A fictional example with sample details; its WhatsApp number
                cannot receive messages.
              </p>
            </div>
          </div>

          <div
            className="relative isolate overflow-hidden rounded-[1.75rem] border border-brand/10 bg-brand-soft"
            style={{
              backgroundImage:
                "radial-gradient(125% 120% at 100% 0%, color-mix(in srgb, var(--color-brand) 16%, var(--color-brand-soft)) 0%, var(--color-brand-soft) 56%, color-mix(in srgb, var(--color-cream) 45%, var(--color-brand-soft)) 100%)",
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-60"
              style={{
                backgroundImage:
                  "radial-gradient(rgba(140, 63, 5, 0.16) 1px, transparent 1px)",
                backgroundSize: "16px 16px",
              }}
            />
            <div className="relative flex flex-col items-center px-5 pb-5 pt-6 sm:px-7 sm:pb-7 sm:pt-8">
              <TiffinCarrierArt className="h-40 w-40 drop-shadow-[0_14px_22px_rgba(140,63,5,0.18)] sm:h-52 sm:w-52 lg:h-60 lg:w-60" />
              <div className="mt-4 w-full border-t border-brand/15 pt-4 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-strong">
                  Fictional demo shop
                </p>
                <p className="mt-1 font-serif text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  Meena&apos;s Tiffin
                </p>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="how-it-works"
          className="mt-12 border-t border-line/80 pt-8 sm:mt-16 lg:mt-20"
        >
          <h2
            id="how-it-works"
            className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
          >
            How ordering works
          </h2>
          <div className="mt-6 grid gap-7 sm:grid-cols-2 sm:gap-10">
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-strong">
                For buyers
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted sm:text-base">
                Pick a shop, add what is available today, and review the
                WhatsApp draft before you send it.
              </p>
            </div>
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-strong">
                For sellers
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted sm:text-base">
                Add a product, or speak and type what changed. You review every
                line, then publish it to your shop.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

