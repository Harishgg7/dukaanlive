"use client";

import { useState } from "react";

import { shareShopLink } from "@/features/storefront/shareLink";

import { ShopQrPosterModal } from "./ShopQrPosterModal";

/**
 * The seller's public shop link, with open, share, and printable QR poster actions.
 *
 * The link is a plain path so it works on any host; the absolute URL is built
 * only when the seller taps copy, share, or QR Poster, never during render.
 */
export function StorefrontShareCard({
  slug,
  name,
  orderHours,
}: {
  slug: string;
  name: string;
  orderHours?: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [showPoster, setShowPoster] = useState(false);
  const path = `/s/${slug}`;

  async function handleShare() {
    const url =
      typeof window === "undefined" ? path : `${window.location.origin}${path}`;
    const outcome = await shareShopLink({ url, title: `${name} · DukaanLive` });

    if (outcome === "shared") {
      setMessage("Share sheet opened.");
    } else if (outcome === "copied") {
      setMessage("Shop link copied.");
    } else if (outcome === "dismissed") {
      setMessage(null);
    } else {
      setMessage(`Copy this link: ${url}`);
    }
  }

  return (
    <>
      <section
        aria-labelledby="shop-link-heading"
        className="mt-4 rounded-3xl border border-[#E8D5B9] bg-[#FFFDF9] px-4 py-4 shadow-xs sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="shop-link-heading"
              className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C58B45]"
            >
              Your shop link
            </h2>
            <p className="mt-1 truncate font-mono text-sm text-[#30180F]">{path}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPoster(true)}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#C58B45]/60 bg-[#FFF6E9] px-3.5 text-xs font-semibold text-[#30180F] transition-colors hover:bg-[#E8D5B9]/50"
            >
              QR Poster
            </button>
            <a
              href={path}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-3.5 text-xs font-semibold text-[#68412D] no-underline transition-colors hover:bg-[#E8D5B9]/50 hover:text-[#30180F]"
            >
              Open shop
            </a>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#30180F] px-3.5 text-xs font-semibold text-[#FFF6E9] transition-colors hover:bg-[#68412D]"
            >
              Share or copy
            </button>
          </div>
        </div>

        <p aria-live="polite" className="mt-2 break-all text-xs text-[#68412D]">
          {message ??
            "Buyers order from this link. It never shows your WhatsApp number or any buyer details."}
        </p>
      </section>

      {showPoster ? (
        <ShopQrPosterModal
          slug={slug}
          name={name}
          orderHours={orderHours}
          onClose={() => setShowPoster(false)}
        />
      ) : null}
    </>
  );
}
