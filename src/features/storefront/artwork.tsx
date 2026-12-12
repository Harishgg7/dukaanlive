import type { ReactElement } from "react";

/** Small illustrated stacked-tiffin mark used in the storefront top bar. */
export function TiffinMark({
  className = "",
}: {
  className?: string;
}): ReactElement {
  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 13c0-6 16-6 16 0"
        fill="none"
        stroke="#8c3f05"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <ellipse cx="20" cy="8.5" rx="4.2" ry="1.7" fill="#8c3f05" />
      <rect x="10" y="12" width="20" height="7" rx="2.6" fill="#d99a4e" />
      <rect x="7.5" y="18.5" width="25" height="8" rx="2.8" fill="#c97f31" />
      <rect x="5.5" y="26" width="29" height="9" rx="3" fill="#b4530a" />
      <path d="M10 15.2h20" stroke="#fbe3bd" strokeWidth="1.1" opacity=".55" />
      <path d="M10 21.4h20" stroke="#fbe3bd" strokeWidth="1.1" opacity=".45" />
      <path d="M9 29.4h22" stroke="#fbe3bd" strokeWidth="1.1" opacity=".4" />
      <circle cx="20" cy="31" r="1.1" fill="#fde7cf" opacity=".85" />
    </svg>
  );
}

/**
 * Original banner illustration: a traditional stacked brass tiffin carrier
 * finished with a marigold and leafy garnish. Drawn as vectors so it stays
 * crisp on every screen and needs no external image.
 */
export function TiffinCarrierArt({
  className = "",
}: {
  className?: string;
}): ReactElement {
  return (
    <svg
      viewBox="0 0 240 240"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="tiffin-brass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4d3a1" />
          <stop offset="0.45" stopColor="#dc9d51" />
          <stop offset="1" stopColor="#a25c18" />
        </linearGradient>
        <linearGradient id="tiffin-brass-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde6c1" />
          <stop offset="1" stopColor="#d69a51" />
        </linearGradient>
        <linearGradient id="tiffin-leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#477650" />
          <stop offset="1" stopColor="#1f4430" />
        </linearGradient>
        <linearGradient id="tiffin-leaf-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6f9a63" />
          <stop offset="1" stopColor="#37613f" />
        </linearGradient>
        <radialGradient id="tiffin-marigold" cx="0.4" cy="0.35" r="0.85">
          <stop offset="0" stopColor="#f6b744" />
          <stop offset="1" stopColor="#cf6f12" />
        </radialGradient>
      </defs>

      {/* Grounded shadow and a banana-leaf base */}
      <ellipse cx="112" cy="215" rx="86" ry="13" fill="#241d16" opacity="0.13" />
      <path
        d="M32 207c32-13 118-13 156 0-34 11-120 11-156 0z"
        fill="#1f4430"
        opacity="0.18"
      />

      {/* Leafy garnish behind the carrier */}
      <path
        d="M168 203c11-27 32-43 56-47-1 25-17 46-42 57z"
        fill="url(#tiffin-leaf-light)"
      />
      <path
        d="M176 207c-3-26 6-47 27-61 9 23 1 48-19 63z"
        fill="url(#tiffin-leaf)"
      />
      <path
        d="M168 203c14-20 30-34 50-42M176 206c-1-20 7-38 21-51"
        fill="none"
        stroke="#163526"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.55"
      />

      {/* Steam */}
      <path
        d="M92 33c-7-8 5-13-1-23"
        fill="none"
        stroke="#a97c4c"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.4"
      />
      <path
        d="M124 35c7-8-5-13 1-23"
        fill="none"
        stroke="#a97c4c"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.35"
      />

      {/* Handle */}
      <path
        d="M75 60C75 16 143 16 143 60"
        fill="none"
        stroke="#8c4a12"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M81 58C83 24 135 24 137 58"
        fill="none"
        stroke="#f8dcae"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.65"
      />

      {/* Top tier and domed lid */}
      <path
        d="M60 68c0-16 21-25 49-25s49 9 49 25z"
        fill="url(#tiffin-brass-rim)"
        stroke="#8c4a12"
        strokeWidth="1.2"
        opacity="0.98"
      />
      <ellipse cx="109" cy="40" rx="11" ry="4.4" fill="#8c4a12" />
      <ellipse cx="106" cy="38.7" rx="4" ry="1.4" fill="#f4d3a1" opacity="0.75" />
      <rect x="56" y="68" width="106" height="42" rx="14" fill="url(#tiffin-brass)" />
      <rect x="52" y="63" width="114" height="12" rx="6" fill="url(#tiffin-brass-rim)" />
      <path d="M64 78h88" stroke="#fde6c1" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
      <path d="M64 101h88" stroke="#7d430f" strokeWidth="1.6" strokeLinecap="round" opacity="0.3" />

      {/* Middle tier */}
      <rect x="48" y="108" width="122" height="48" rx="15" fill="url(#tiffin-brass)" />
      <rect x="44" y="102" width="130" height="12" rx="6" fill="url(#tiffin-brass-rim)" />
      <path d="M58 117h102" stroke="#fde6c1" strokeWidth="2" strokeLinecap="round" opacity="0.45" />
      <path d="M58 146h102" stroke="#7d430f" strokeWidth="1.6" strokeLinecap="round" opacity="0.28" />

      {/* Bottom tier */}
      <rect x="42" y="152" width="134" height="54" rx="16" fill="url(#tiffin-brass)" />
      <rect x="38" y="146" width="142" height="13" rx="6.5" fill="url(#tiffin-brass-rim)" />
      <path d="M54 163h110" stroke="#fde6c1" strokeWidth="2" strokeLinecap="round" opacity="0.45" />
      <path d="M54 194h110" stroke="#7d430f" strokeWidth="1.8" strokeLinecap="round" opacity="0.3" />

      {/* Side clamps and rivets */}
      <rect x="32" y="82" width="10" height="114" rx="5" fill="#9a5514" />
      <rect x="176" y="82" width="10" height="114" rx="5" fill="#9a5514" />
      <path d="M34.5 88v102M179.5 88v102" stroke="#f4d3a1" strokeWidth="1.6" strokeLinecap="round" opacity="0.4" />
      <circle cx="37" cy="94" r="2" fill="#fde6c1" opacity="0.8" />
      <circle cx="37" cy="140" r="2" fill="#fde6c1" opacity="0.7" />
      <circle cx="37" cy="186" r="2" fill="#fde6c1" opacity="0.7" />
      <circle cx="181" cy="94" r="2" fill="#fde6c1" opacity="0.8" />
      <circle cx="181" cy="140" r="2" fill="#fde6c1" opacity="0.7" />
      <circle cx="181" cy="186" r="2" fill="#fde6c1" opacity="0.7" />

      {/* Floral garnish */}
      <path
        d="M182 203c8-18 20-31 38-38"
        fill="none"
        stroke="#1f4430"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M192 192c-9-2-15-8-17-17 10 0 17 6 19 15z"
        fill="url(#tiffin-leaf)"
      />
      <path
        d="M204 182c9-1 16-6 20-14-10-2-18 3-21 11z"
        fill="url(#tiffin-leaf-light)"
      />
      <g transform="translate(205 158)">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <ellipse
            key={angle}
            cx="0"
            cy="-9.5"
            rx="5"
            ry="8"
            fill="url(#tiffin-marigold)"
            transform={`rotate(${angle})`}
          />
        ))}
        <circle r="5" fill="#8c3f05" />
        <circle r="2.1" fill="#f6b744" opacity="0.8" />
      </g>
      <g transform="translate(227 183)">
        {[0, 60, 120, 180, 240, 300].map((angle) => (
          <ellipse
            key={angle}
            cx="0"
            cy="-6.5"
            rx="3.4"
            ry="5.6"
            fill="url(#tiffin-marigold)"
            transform={`rotate(${angle})`}
          />
        ))}
        <circle r="3.2" fill="#8c3f05" />
      </g>
      <circle cx="190" cy="145" r="3.6" fill="#d97a1c" />
      <path
        d="M190 148c-3-4-6-6-10-6 1 5 4 8 9 8z"
        fill="url(#tiffin-leaf-light)"
      />
    </svg>
  );
}
