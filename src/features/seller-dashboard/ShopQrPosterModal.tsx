"use client";

import { useEffect, useId, useMemo } from "react";

import { renderQrDataUri, renderQrSvg } from "@/lib/qr";

export type ShopQrPosterModalProps = {
  slug: string;
  name: string;
  orderHours?: string;
  onClose: () => void;
};

export function ShopQrPosterModal({
  slug,
  name,
  orderHours,
  onClose,
}: ShopQrPosterModalProps) {
  const titleId = useId();
  const path = `/s/${slug}`;
  const fullUrl =
    typeof window === "undefined" ? path : `${window.location.origin}${path}`;

  const { qrDataUri, qrSvgMarkup } = useMemo(() => {
    const svg = renderQrSvg(fullUrl, {
      size: 320,
      margin: 4,
      ecLevel: "M",
      fg: "#30180F",
      bg: "#FFFFFF",
    });
    const dataUri = renderQrDataUri(fullUrl, {
      size: 280,
      margin: 4,
      ecLevel: "M",
      fg: "#30180F",
      bg: "#FFFFFF",
    });
    return { qrDataUri: dataUri, qrSvgMarkup: svg };
  }, [fullUrl]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function handleDownloadSvg() {
    const blob = new Blob([qrSvgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `${slug}-qr.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#30180F]/60 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #shop-qr-poster-printable,
          #shop-qr-poster-printable * {
            visibility: visible !important;
          }
          #shop-qr-poster-printable {
            position: fixed !important;
            inset: 0 !important;
            margin: auto !important;
            width: 100% !important;
            max-width: 420px !important;
            height: fit-content !important;
            box-shadow: none !important;
            border: 2px solid #30180F !important;
          }
        }
      `}</style>

      <div className="w-full max-w-md space-y-3">
        <div
          id="shop-qr-poster-printable"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="rounded-3xl border-2 border-[#C58B45] bg-[#FFFDF9] p-6 text-center shadow-[0_24px_60px_-20px_rgba(48,24,15,0.5)]"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C58B45]">
            DukaanLive Neighbourhood Shop
          </p>
          <h2
            id={titleId}
            className="mt-1.5 font-serif text-2xl font-semibold tracking-tight text-[#30180F]"
          >
            {name}
          </h2>
          <p className="mt-1 text-sm font-medium text-[#68412D]">
            Scan to view today&apos;s menu &amp; order
          </p>

          <div className="mx-auto mt-5 inline-flex rounded-2xl border border-[#E8D5B9] bg-white p-3 shadow-xs">
            <img
              src={qrDataUri}
              alt={`QR code for ${name} (${path})`}
              width={240}
              height={240}
              className="h-56 w-56 sm:h-60 sm:w-60"
            />
          </div>

          {orderHours ? (
            <p className="mt-4 inline-block rounded-full border border-[#E8D5B9] bg-[#FFF6E9] px-3 py-1 text-xs font-semibold text-[#30180F]">
              Hours: {orderHours}
            </p>
          ) : null}

          <p className="mt-3 break-all font-mono text-xs text-[#68412D]">
            {fullUrl}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#E8D5B9] bg-[#FFFDF9] p-3 shadow-md">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-10 rounded-xl bg-[#30180F] px-4 text-xs font-semibold text-[#FFF6E9] hover:bg-[#68412D]"
          >
            Print poster
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-[#FFF6E9] px-4 text-xs font-semibold text-[#30180F] hover:bg-[#E8D5B9]/50"
          >
            Download SVG
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-xl border border-[#E8D5B9] bg-white px-4 text-xs font-semibold text-[#68412D] hover:text-[#30180F]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
