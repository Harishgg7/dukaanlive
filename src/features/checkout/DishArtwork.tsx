import type { ReactElement } from "react";

type DishArtworkProps = {
  itemId: string;
  name: string;
  size?: "sm" | "md";
};

function resolveDishVariant(
  itemId: string,
  name: string,
): "lemon-rice" | "dosa" | "idli" | "chai" | "tiffin" {
  const key = `${itemId} ${name}`.toLowerCase();
  if (key.includes("lemon") || key.includes("rice") || key.includes("pulao") || key.includes("biryani")) {
    return "lemon-rice";
  }
  if (key.includes("dosa") || key.includes("uttapam") || key.includes("pesarattu")) {
    return "dosa";
  }
  if (key.includes("idli") || key.includes("vada") || key.includes("pongal") || key.includes("upma")) {
    return "idli";
  }
  if (key.includes("chai") || key.includes("coffee") || key.includes("tea")) {
    return "chai";
  }
  return "tiffin";
}

/**
 * Artisanal culinary vector artwork for tiffin dishes.
 * Ensures crisp high-DPI food visuals without external image dependencies.
 */
export function DishArtwork({
  itemId,
  name,
  size = "md",
}: DishArtworkProps): ReactElement {
  const variant = resolveDishVariant(itemId, name);
  const dimensions = size === "sm" ? "h-12 w-12 rounded-xl" : "h-16 w-16 rounded-2xl";

  return (
    <div
      aria-hidden="true"
      className={`relative shrink-0 overflow-hidden border border-[#e3d8c6] bg-gradient-to-br from-[#fdf9f2] via-[#f6ecdc] to-[#ecdec8] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ${dimensions}`}
    >
      {variant === "lemon-rice" && (
        <svg viewBox="0 0 64 64" className="h-full w-full">
          <circle cx="32" cy="34" r="22" fill="#12402b" opacity="0.12" />
          <circle cx="32" cy="33" r="20" fill="#fffdf9" stroke="#d8cbb6" strokeWidth="1.5" />
          <circle cx="32" cy="33" r="15.5" fill="#f3c64f" />
          <ellipse cx="27" cy="29" rx="6" ry="3.5" fill="#fae078" opacity="0.7" />
          {/* Roasted peanuts */}
          <ellipse cx="26" cy="34" rx="2.3" ry="1.5" transform="rotate(-25 26 34)" fill="#a8642a" />
          <ellipse cx="37" cy="29" rx="2.2" ry="1.4" transform="rotate(20 37 29)" fill="#a8642a" />
          <ellipse cx="35" cy="39" rx="2.1" ry="1.4" transform="rotate(-12 35 39)" fill="#95531f" />
          {/* Curry leaves */}
          <path d="M28 24c3-2 7-1 8 2-3 2-6 1-8-2z" fill="#1b5e3f" />
          <path d="M38 34c3-1 5 1 5 4-3 1-5-1-5-4z" fill="#12402b" />
          {/* Mustard seeds & lemon wedge */}
          <circle cx="31" cy="32" r="0.9" fill="#3a2818" />
          <circle cx="24" cy="38" r="0.9" fill="#3a2818" />
          <circle cx="40" cy="33" r="0.9" fill="#3a2818" />
          <path d="M43 18a7 7 0 0 1-7 7l-1-7h8z" fill="#f8d849" stroke="#e4b825" strokeWidth="1" />
        </svg>
      )}

      {variant === "dosa" && (
        <svg viewBox="0 0 64 64" className="h-full w-full">
          {/* Banana leaf backdrop */}
          <rect x="10" y="14" width="44" height="36" rx="14" fill="#1b5e3f" opacity="0.9" />
          <path d="M12 32h40" stroke="#2d7a55" strokeWidth="1.2" opacity="0.7" />
          {/* Crisp folded dosa */}
          <path
            d="M15 41L32 17l17 24c-6 3-28 3-34 0z"
            fill="#d9923b"
            stroke="#b66f1e"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M21 38l11-16 11 16c-4 1.5-18 1.5-22 0z"
            fill="#eab05b"
            opacity="0.75"
          />
          {/* Chutney bowls */}
          <circle cx="23" cy="43" r="5.5" fill="#fbf7f0" stroke="#d8cbb6" strokeWidth="1" />
          <circle cx="23" cy="43" r="4" fill="#f5efe2" />
          <circle cx="41" cy="43" r="5.5" fill="#fbf7f0" stroke="#d8cbb6" strokeWidth="1" />
          <circle cx="41" cy="43" r="4" fill="#c95a22" />
        </svg>
      )}

      {variant === "idli" && (
        <svg viewBox="0 0 64 64" className="h-full w-full">
          <rect x="9" y="16" width="46" height="34" rx="15" fill="#185437" opacity="0.9" />
          <circle cx="24" cy="30" r="8.5" fill="#fffdf8" stroke="#e2d7c5" strokeWidth="1.2" />
          <circle cx="24" cy="30" r="5.5" fill="#faf5eb" />
          <circle cx="40" cy="30" r="8.5" fill="#fffdf8" stroke="#e2d7c5" strokeWidth="1.2" />
          <circle cx="40" cy="30" r="5.5" fill="#faf5eb" />
          <circle cx="32" cy="41" r="6" fill="#d46b27" stroke="#fbf7f0" strokeWidth="1.4" />
        </svg>
      )}

      {variant === "chai" && (
        <svg viewBox="0 0 64 64" className="h-full w-full">
          <ellipse cx="32" cy="47" rx="16" ry="5" fill="#c69c53" stroke="#9f7734" strokeWidth="1.2" />
          <path
            d="M21 25h22l-3 20c-.4 2.5-15.6 2.5-16 0l-3-20z"
            fill="#d9af62"
            stroke="#9f7734"
            strokeWidth="1.3"
          />
          <ellipse cx="32" cy="25" rx="11" ry="3.2" fill="#9c5a2d" />
          <path d="M27 18c0-3 2-3 2-6M33 19c0-3 2-3 2-6M38 18c0-2.5 1.5-2.5 1.5-5" stroke="#12402b" strokeWidth="1.5" strokeLinecap="round" opacity="0.45" fill="none" />
        </svg>
      )}

      {variant === "tiffin" && (
        <svg viewBox="0 0 64 64" className="h-full w-full">
          <circle cx="32" cy="34" r="20" fill="#12402b" opacity="0.1" />
          <circle cx="32" cy="34" r="18.5" fill="#fffdf9" stroke="#d5c6b0" strokeWidth="1.5" />
          <circle cx="32" cy="34" r="14" fill="#f4ebdc" />
          {/* Inner katori bowls */}
          <circle cx="25" cy="29" r="5" fill="#e89d3c" stroke="#fffdf9" strokeWidth="1.3" />
          <circle cx="39" cy="29" r="5" fill="#1b5e3f" stroke="#fffdf9" strokeWidth="1.3" />
          <circle cx="32" cy="40" r="5.5" fill="#f7eedb" stroke="#d8cbb6" strokeWidth="1.2" />
        </svg>
      )}
    </div>
  );
}
