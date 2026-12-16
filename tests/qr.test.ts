import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildUpiPaymentUri,
  generateQrMatrix,
  renderQrDataUri,
  renderQrSvg,
  type QrErrorCorrectionLevel,
} from "@/lib/qr";

function assertFinderPattern(
  modules: boolean[][],
  topRow: number,
  leftCol: number,
): void {
  const size = modules.length;
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = topRow + dr;
      const c = leftCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;

      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      const expected = inOuter && (onBorder || inCenter);

      assert.equal(
        modules[r]?.[c],
        expected,
        `finder module mismatch at (${r}, ${c}) for origin (${topRow}, ${leftCol})`,
      );
    }
  }
}

describe("UPI payment URI builder", () => {
  it("builds an NPCI upi://pay URI with paise converted to 2-decimal INR", () => {
    const uri = buildUpiPaymentUri({
      upiId: "  meena.kitchen@okicici  ",
      shopName: "Meena's Tiffin",
      amountPaise: 17050,
      orderId: "11111111-1111-4111-8111-111111111111",
    });

    assert.ok(uri.startsWith("upi://pay?"));
    const parsed = new URL(uri);
    assert.equal(parsed.protocol, "upi:");
    assert.equal(parsed.searchParams.get("pa"), "meena.kitchen@okicici");
    assert.equal(parsed.searchParams.get("pn"), "Meena's Tiffin");
    assert.equal(parsed.searchParams.get("am"), "170.50");
    assert.equal(parsed.searchParams.get("cu"), "INR");
    assert.equal(parsed.searchParams.get("tr"), "11111111-111");
    assert.equal(parsed.searchParams.get("tn"), "Order 11111111 - Meena's Tiffin");
  });

  it("handles omitted orderId, custom note, blank shopName, and negative amounts", () => {
    const uri = buildUpiPaymentUri({
      upiId: "shop@upi",
      shopName: "   ",
      amountPaise: -250,
      note: "  Lunch box  ",
    });
    const parsed = new URL(uri);
    assert.equal(parsed.searchParams.get("pn"), "DukaanLive");
    assert.equal(parsed.searchParams.get("am"), "0.00");
    assert.equal(parsed.searchParams.get("tn"), "Lunch box");
    assert.equal(parsed.searchParams.get("tr"), null);

    const noOrderNoNote = buildUpiPaymentUri({
      upiId: "shop@upi",
      shopName: "Asha Bakery",
      amountPaise: 500,
    });
    const parsed2 = new URL(noOrderNoNote);
    assert.equal(parsed2.searchParams.get("am"), "5.00");
    assert.equal(parsed2.searchParams.get("tn"), "Order - Asha Bakery");
    assert.equal(parsed2.searchParams.get("tr"), null);
  });

  it("sanitizes orderId characters and caps long names/notes", () => {
    const uri = buildUpiPaymentUri({
      upiId: "vendor@ybl",
      shopName: "S".repeat(80),
      amountPaise: 1234,
      orderId: "ord_#12!34-567890",
      note: "N".repeat(80),
    });
    const parsed = new URL(uri);
    assert.equal(parsed.searchParams.get("pn")?.length, 60);
    assert.equal(parsed.searchParams.get("tn")?.length, 60);
    assert.equal(parsed.searchParams.get("tr"), "ord1234-5678");
  });
});

describe("QR matrix generator", () => {
  it("produces version-sized square matrices with valid finder, timing and dark modules", () => {
    const shortMatrix = generateQrMatrix("https://dukaanlive.example/s/meena", "M");
    assert.ok(shortMatrix.version >= 1 && shortMatrix.version <= 10);
    assert.equal(shortMatrix.size, shortMatrix.version * 4 + 17);
    assert.equal(shortMatrix.modules.length, shortMatrix.size);
    for (const row of shortMatrix.modules) {
      assert.equal(row.length, shortMatrix.size);
    }

    assertFinderPattern(shortMatrix.modules, 0, 0);
    assertFinderPattern(shortMatrix.modules, 0, shortMatrix.size - 7);
    assertFinderPattern(shortMatrix.modules, shortMatrix.size - 7, 0);

    // Dark module at (size - 8, 8) per ISO/IEC 18004
    assert.equal(shortMatrix.modules[shortMatrix.size - 8]?.[8], true);

    // Timing patterns on row 6 and column 6
    for (let i = 8; i <= shortMatrix.size - 9; i += 1) {
      const expected = i % 2 === 0;
      assert.equal(shortMatrix.modules[6]?.[i], expected, `row timing at ${i}`);
      assert.equal(shortMatrix.modules[i]?.[6], expected, `col timing at ${i}`);
    }
  });

  it("selects Version 1 (21x21) for short payloads and scales up for longer UPI URIs", () => {
    const v1 = generateQrMatrix("HI", "L");
    assert.equal(v1.version, 1);
    assert.equal(v1.size, 21);

    const upiUri = buildUpiPaymentUri({
      upiId: "meena.kitchen@okicici",
      shopName: "Meena's Tiffin",
      amountPaise: 17000,
      orderId: "11111111-1111-4111-8111-111111111111",
    });
    const upiMatrix = generateQrMatrix(upiUri, "M");
    assert.ok(upiMatrix.version >= 4 && upiMatrix.version <= 10);
    assert.equal(upiMatrix.size, upiMatrix.version * 4 + 17);
    assertFinderPattern(upiMatrix.modules, 0, 0);
    assertFinderPattern(upiMatrix.modules, 0, upiMatrix.size - 7);
    assertFinderPattern(upiMatrix.modules, upiMatrix.size - 7, 0);
  });

  it("is strictly deterministic across invocations and supports all EC levels", () => {
    const payload = "upi://pay?pa=meena@okicici&pn=Meena&am=60.00&cu=INR";
    const levels: QrErrorCorrectionLevel[] = ["L", "M", "Q", "H"];

    for (const ec of levels) {
      const first = generateQrMatrix(payload, ec);
      const second = generateQrMatrix(payload, ec);
      assert.deepEqual(first, second);
    }

    const low = generateQrMatrix(payload, "L");
    const high = generateQrMatrix(payload, "H");
    assert.ok(high.version >= low.version);
  });

  it("rejects payloads exceeding Version 10 capacity", () => {
    assert.throws(
      () => generateQrMatrix("x".repeat(300), "M"),
      /qr_payload_too_long_300/,
    );
  });
});

describe("QR SVG and data URI rendering", () => {
  it("renders a crisp SVG with expected dimensions, viewBox, and combined path", () => {
    const text = "https://dukaanlive.example/s/meenas-tiffin";
    const matrix = generateQrMatrix(text, "Q");
    const svg = renderQrSvg(text, {
      size: 320,
      margin: 2,
      fg: "#1e293b",
      bg: "#fef3c7",
      ecLevel: "Q",
    });

    const expectedView = matrix.size + 4;
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.ok(svg.includes(`viewBox="0 0 ${expectedView} ${expectedView}"`));
    assert.ok(svg.includes('width="320" height="320"'));
    assert.ok(svg.includes('<rect width="' + expectedView + '" height="' + expectedView + '" fill="#fef3c7"/>'));
    assert.ok(svg.includes('<path d="M'));
    assert.ok(svg.includes('fill="#1e293b"/>'));
    assert.ok(svg.endsWith("</svg>"));

    // Deterministic output
    assert.equal(
      svg,
      renderQrSvg(text, {
        size: 320,
        margin: 2,
        fg: "#1e293b",
        bg: "#fef3c7",
        ecLevel: "Q",
      }),
    );
  });

  it("clamps minimum size/margin and strips unsafe attribute characters", () => {
    const svg = renderQrSvg("abc", {
      size: 10,
      margin: -5,
      fg: 'red"><script>',
      bg: '""',
    });
    const matrix = generateQrMatrix("abc", "M");
    assert.ok(svg.includes(`viewBox="0 0 ${matrix.size} ${matrix.size}"`));
    assert.ok(svg.includes('width="64" height="64"'));
    assert.equal(svg.includes("<script>"), false);
  });

  it("renders a valid UTF-8 SVG data URI matching renderQrSvg", () => {
    const payload = "upi://pay?pa=asha@ybl&pn=Asha&am=450.00&cu=INR";
    const options = { size: 200, margin: 3, ecLevel: "M" as const };
    const uri = renderQrDataUri(payload, options);

    assert.ok(uri.startsWith("data:image/svg+xml;utf8,"));
    const decoded = decodeURIComponent(uri.slice("data:image/svg+xml;utf8,".length));
    assert.equal(decoded, renderQrSvg(payload, options));
  });
});
