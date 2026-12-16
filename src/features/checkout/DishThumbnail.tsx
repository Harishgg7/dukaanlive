"use client";

import { useState, type ReactElement } from "react";

import { hasRenderableImageUrl } from "./buyerStorage";
import { DishArtwork } from "./DishArtwork";

type DishThumbnailProps = {
  itemId: string;
  name: string;
  imageUrl?: string;
  size?: "sm" | "md";
  fill?: boolean;
};

/**
 * Renders the dish photo when `imageUrl` is safe and loads cleanly,
 * falling back to `<DishArtwork />` if empty or on image load error.
 */
export function DishThumbnail({
  itemId,
  name,
  imageUrl,
  size = "md",
  fill = false,
}: DishThumbnailProps): ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = imageUrl?.trim();
  const canRenderImg =
    hasRenderableImageUrl(trimmedUrl) && failedUrl !== trimmedUrl;

  if (!canRenderImg) {
    return <DishArtwork itemId={itemId} name={name} size={size} />;
  }

  const dimensions = fill
    ? "h-full w-full rounded-2xl"
    : size === "sm"
      ? "h-12 w-12 rounded-xl"
      : "h-16 w-16 rounded-2xl";

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-[#e3d8c6] bg-cream ${dimensions}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={trimmedUrl}
        alt={name}
        loading="lazy"
        onError={() => setFailedUrl(trimmedUrl ?? null)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}
