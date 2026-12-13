import { cloneElement, type ReactElement } from "react";
import { ImageResponse } from "next/og";

import { TiffinMark } from "@/features/storefront/artwork";

/** Home-screen icon for iOS: the same amber tiffin mark on warm cream. */
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const BACKGROUND = "#fbf7f0";
const MARK_SIZE = 116;

// TiffinMark only accepts a className, so take the <svg> it returns and give
// that element the explicit size ImageResponse needs.
const mark = cloneElement(
  TiffinMark({ className: "" }) as ReactElement<{
    width?: number;
    height?: number;
  }>,
  { width: MARK_SIZE, height: MARK_SIZE },
);

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BACKGROUND,
        }}
      >
        {mark}
      </div>
    ),
    { ...size },
  );
}
