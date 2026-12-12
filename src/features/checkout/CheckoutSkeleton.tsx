import type { ReactElement } from "react";

type CheckoutSkeletonProps = {
  label?: string;
};

/**
 * Polished loading skeleton shown during active order submission or hydration
 * transitions, preserving spatial stability across mobile and desktop viewports.
 */
export function CheckoutSkeleton({
  label = "Confirming your order with the kitchen…",
}: CheckoutSkeletonProps): ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[1.25rem] border border-[#dce6df] bg-gradient-to-br from-[#ffffff] via-[#f8fbf9] to-[#eef5f0] p-5 shadow-[0_8px_28px_rgba(18,64,43,0.08)]"
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#12402b]/10 text-[#12402b]">
          <svg
            className="h-5 w-5 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              stroke="currentColor"
              strokeOpacity="0.2"
              strokeWidth="2.5"
            />
            <path
              d="M21 12a9 9 0 0 0-9-9"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <div>
          <p className="text-sm font-semibold text-[#12402b]">{label}</p>
          <p className="text-xs text-ink-muted">
            Verifying live stock and locking your confirmation ID
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2.5" aria-hidden="true">
        <div className="h-3.5 w-3/4 animate-pulse rounded-full bg-[#12402b]/10" />
        <div className="h-3.5 w-1/2 animate-pulse rounded-full bg-[#12402b]/10" />
        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="h-10 animate-pulse rounded-xl bg-[#e7efe9]" />
          <div className="h-10 animate-pulse rounded-xl bg-[#e7efe9]" />
        </div>
      </div>
    </div>
  );
}
