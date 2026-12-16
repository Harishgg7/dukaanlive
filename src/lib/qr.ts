/**
 * Pure-TypeScript QR code generator (ISO/IEC 18004, Versions 1–10, Byte mode)
 * and UPI payment URI builder.
 *
 * CLIENT-SAFE, zero external npm dependencies, deterministic output.
 */

export type QrErrorCorrectionLevel = "L" | "M" | "Q" | "H";

export type QrMatrix = {
  version: number;
  size: number;
  modules: boolean[][];
};

export type QrSvgOptions = {
  size?: number;
  margin?: number;
  fg?: string;
  bg?: string;
  ecLevel?: QrErrorCorrectionLevel;
};

export type UpiPaymentUriInput = {
  upiId: string;
  shopName: string;
  amountPaise: number;
  orderId?: string;
  note?: string;
};

/**
 * Builds an NPCI-compatible `upi://pay?...` deep link for QR codes and mobile
 * UPI apps. Amounts are converted from integer paise to INR with 2 decimals.
 */
export function buildUpiPaymentUri(input: UpiPaymentUriInput): string {
  const upiId = input.upiId.trim();
  const safePaise = Math.max(0, Math.round(input.amountPaise));
  const amountInr = (safePaise / 100).toFixed(2);
  const shopName = input.shopName.trim().slice(0, 60) || "DukaanLive";
  const orderRef = input.orderId ? input.orderId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 12) : "";
  const note =
    input.note?.trim().slice(0, 60) ||
    (orderRef ? `Order ${orderRef.slice(0, 8)} - ${shopName}` : `Order - ${shopName}`);

  const params = new URLSearchParams({
    pa: upiId,
    pn: shopName,
    am: amountInr,
    cu: "INR",
    tn: note,
  });
  if (orderRef) {
    params.set("tr", orderRef);
  }
  return `upi://pay?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// ISO/IEC 18004 tables (Versions 1..10)
// ---------------------------------------------------------------------------

type BlockSpec = readonly [
  ecPerBlock: number,
  g1Blocks: number,
  g1Data: number,
  g2Blocks: number,
  g2Data: number,
];

const EC_BITS: Record<QrErrorCorrectionLevel, number> = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
};

// Indexed by version 1..10
const VERSION_SPECS: Record<number, Record<QrErrorCorrectionLevel, BlockSpec>> = {
  1: {
    L: [7, 1, 19, 0, 0],
    M: [10, 1, 16, 0, 0],
    Q: [13, 1, 13, 0, 0],
    H: [17, 1, 9, 0, 0],
  },
  2: {
    L: [10, 1, 34, 0, 0],
    M: [16, 1, 28, 0, 0],
    Q: [22, 1, 22, 0, 0],
    H: [28, 1, 16, 0, 0],
  },
  3: {
    L: [15, 1, 55, 0, 0],
    M: [26, 1, 44, 0, 0],
    Q: [18, 2, 17, 0, 0],
    H: [22, 2, 13, 0, 0],
  },
  4: {
    L: [20, 1, 80, 0, 0],
    M: [18, 2, 32, 0, 0],
    Q: [26, 2, 24, 0, 0],
    H: [16, 4, 9, 0, 0],
  },
  5: {
    L: [26, 1, 108, 0, 0],
    M: [24, 2, 43, 0, 0],
    Q: [18, 2, 15, 2, 16],
    H: [22, 2, 11, 2, 12],
  },
  6: {
    L: [18, 2, 68, 0, 0],
    M: [16, 4, 27, 0, 0],
    Q: [24, 4, 19, 0, 0],
    H: [28, 4, 15, 0, 0],
  },
  7: {
    L: [20, 2, 78, 0, 0],
    M: [18, 4, 31, 0, 0],
    Q: [18, 2, 14, 4, 15],
    H: [26, 4, 13, 1, 14],
  },
  8: {
    L: [24, 2, 97, 0, 0],
    M: [22, 2, 38, 2, 39],
    Q: [22, 4, 18, 2, 19],
    H: [26, 4, 14, 2, 15],
  },
  9: {
    L: [30, 2, 116, 0, 0],
    M: [22, 3, 36, 2, 37],
    Q: [20, 4, 16, 4, 17],
    H: [24, 4, 12, 4, 13],
  },
  10: {
    L: [18, 2, 68, 2, 69],
    M: [26, 4, 43, 1, 44],
    Q: [24, 6, 19, 2, 20],
    H: [28, 6, 15, 2, 16],
  },
};

const ALIGNMENT_CENTERS: Record<number, readonly number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

// GF(256) log / antilog tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const buffer = new Uint8Array(data.length + ecCount);
  buffer.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const lead = buffer[i]!;
    if (lead === 0) continue;
    for (let j = 1; j < gen.length; j += 1) {
      buffer[i + j] = buffer[i + j]! ^ gfMul(gen[j]!, lead);
    }
  }
  return buffer.slice(data.length);
}

function chooseVersion(byteLength: number, ecLevel: QrErrorCorrectionLevel): number {
  for (let version = 1; version <= 10; version += 1) {
    const spec = VERSION_SPECS[version]![ecLevel];
    const totalDataCodewords = spec[1] * spec[2] + spec[3] * spec[4];
    const countBits = version < 10 ? 8 : 16;
    const availableBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8);
    if (byteLength <= availableBytes) return version;
  }
  throw new Error(`qr_payload_too_long_${byteLength}`);
}

function buildCodewords(
  bytes: Uint8Array,
  version: number,
  ecLevel: QrErrorCorrectionLevel,
): number[] {
  const spec = VERSION_SPECS[version]![ecLevel];
  const [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = spec;
  const totalDataCodewords = g1Blocks * g1Data + g2Blocks * g2Data;
  const totalBits = totalDataCodewords * 8;

  const bits: number[] = [];
  const pushBits = (value: number, width: number): void => {
    for (let i = width - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + byte length
  pushBits(0b0100, 4);
  pushBits(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  // Terminator (up to 4 zero bits)
  const terminator = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = new Uint8Array(totalDataCodewords);
  let cwIndex = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | bits[i + b]!;
    }
    dataCodewords[cwIndex++] = val;
  }

  // Pad bytes alternating 0xEC, 0x11
  let padByte = 0xec;
  while (cwIndex < totalDataCodewords) {
    dataCodewords[cwIndex++] = padByte;
    padByte = padByte === 0xec ? 0x11 : 0xec;
  }

  // Split into RS blocks
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < g1Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEcc(block, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEcc(block, ecPerBlock));
  }

  // Interleave data codewords, then EC codewords
  const result: number[] = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) result.push(block[col]!);
    }
  }
  for (let col = 0; col < ecPerBlock; col += 1) {
    for (const ec of ecBlocks) {
      result.push(ec[col]!);
    }
  }
  return result;
}

function createGrid(size: number): { modules: boolean[][]; isFunction: boolean[][] } {
  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  return { modules, isFunction };
}

function setFunctionModule(
  modules: boolean[][],
  isFunction: boolean[][],
  r: number,
  c: number,
  dark: boolean,
): void {
  modules[r]![c] = dark;
  isFunction[r]![c] = true;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  topRow: number,
  leftCol: number,
): void {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = topRow + dr;
      const c = leftCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunctionModule(modules, isFunction, r, c, inOuter && (onBorder || inCenter));
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunctionModule(modules, isFunction, centerRow + dr, centerCol + dc, dark);
    }
  }
}

function bchRemainder(value: number, poly: number, polyDegree: number): number {
  let rem = value;
  for (let shift = 17; shift >= polyDegree; shift -= 1) {
    if ((rem >>> shift) & 1) {
      rem ^= poly << (shift - polyDegree);
    }
  }
  return rem;
}

function computeFormatBits(ecLevel: QrErrorCorrectionLevel, maskId: number): number {
  const data = (EC_BITS[ecLevel] << 3) | maskId;
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x537 << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  const rem = bchRemainder(version << 12, 0x1f25, 12);
  return (version << 12) | rem;
}

function placeFunctionPatterns(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number,
): void {
  const size = modules.length;

  // 3 Finder patterns + 1-module separators
  drawFinderPattern(modules, isFunction, size, 0, 0);
  drawFinderPattern(modules, isFunction, size, 0, size - 7);
  drawFinderPattern(modules, isFunction, size, size - 7, 0);

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  for (const r of centers) {
    for (const c of centers) {
      const overlapsTopLeft = r <= 8 && c <= 8;
      const overlapsTopRight = r <= 8 && c >= size - 8;
      const overlapsBottomLeft = r >= size - 8 && c <= 8;
      if (!overlapsTopLeft && !overlapsTopRight && !overlapsBottomLeft) {
        drawAlignmentPattern(modules, isFunction, r, c);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i <= size - 9; i += 1) {
    const dark = i % 2 === 0;
    if (!isFunction[6]![i]) setFunctionModule(modules, isFunction, 6, i, dark);
    if (!isFunction[i]![6]) setFunctionModule(modules, isFunction, i, 6, dark);
  }

  // Dark module
  setFunctionModule(modules, isFunction, size - 8, 8, true);

  // Reserve format info coordinates (dummy values replaced during masking)
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunctionModule(modules, isFunction, 8, i, false);
      setFunctionModule(modules, isFunction, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(modules, isFunction, 8, size - 1 - i, false);
    if (i < 7) {
      setFunctionModule(modules, isFunction, size - 1 - i, 8, false);
    }
  }

  // Version info (versions >= 7)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let k = 0; k < 18; k += 1) {
      const bit = ((vBits >>> k) & 1) === 1;
      const a = size - 11 + (k % 3);
      const b = Math.floor(k / 3);
      setFunctionModule(modules, isFunction, a, b, bit);
      setFunctionModule(modules, isFunction, b, a, bit);
    }
  }
}

function drawFormatInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  ecLevel: QrErrorCorrectionLevel,
  maskId: number,
): void {
  const size = modules.length;
  const fmt = computeFormatBits(ecLevel, maskId);

  // Top-left around finder: bit 0 at (0,8) up to bit 14 at (8,0)
  for (let i = 0; i <= 5; i += 1) {
    setFunctionModule(modules, isFunction, i, 8, ((fmt >>> i) & 1) === 1);
  }
  setFunctionModule(modules, isFunction, 7, 8, ((fmt >>> 6) & 1) === 1);
  setFunctionModule(modules, isFunction, 8, 8, ((fmt >>> 7) & 1) === 1);
  setFunctionModule(modules, isFunction, 8, 7, ((fmt >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i += 1) {
    setFunctionModule(modules, isFunction, 8, 14 - i, ((fmt >>> i) & 1) === 1);
  }

  // Top-right & bottom-left split
  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(modules, isFunction, 8, size - 1 - i, ((fmt >>> i) & 1) === 1);
  }
  for (let i = 8; i < 15; i += 1) {
    setFunctionModule(
      modules,
      isFunction,
      size - 15 + i,
      8,
      ((fmt >>> i) & 1) === 1,
    );
  }
}

function placeDataCodewords(
  modules: boolean[][],
  isFunction: boolean[][],
  codewords: number[],
): void {
  const size = modules.length;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = rightCol - dc;
        if (isFunction[r]![c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const cw = codewords[bitIndex >>> 3]!;
          dark = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        modules[r]![c] = dark;
      }
    }
    upward = !upward;
  }
}

function maskCondition(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function applyMask(
  modules: boolean[][],
  isFunction: boolean[][],
  maskId: number,
): boolean[][] {
  const size = modules.length;
  const out: boolean[][] = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (__, c) => {
      const v = modules[r]![c]!;
      return !isFunction[r]![c] && maskCondition(maskId, r, c) ? !v : v;
    }),
  );
  return out;
}

function penaltyLineRuns(line: boolean[]): number {
  let score = 0;
  let runLen = 1;
  for (let i = 1; i < line.length; i += 1) {
    if (line[i] === line[i - 1]) {
      runLen += 1;
    } else {
      if (runLen >= 5) score += 3 + (runLen - 5);
      runLen = 1;
    }
  }
  if (runLen >= 5) score += 3 + (runLen - 5);
  return score;
}

function countFinderPatterns(line: boolean[]): number {
  // Pattern 1:1:3:1:1 with 4 light modules on either side
  let count = 0;
  const n = line.length;
  for (let i = 0; i <= n - 11; i += 1) {
    const a =
      !line[i] &&
      !line[i + 1] &&
      !line[i + 2] &&
      !line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      line[i + 7] &&
      line[i + 8] &&
      !line[i + 9] &&
      line[i + 10];
    const b =
      line[i] &&
      !line[i + 1] &&
      line[i + 2] &&
      line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      !line[i + 7] &&
      !line[i + 8] &&
      !line[i + 9] &&
      !line[i + 10];
    if (a || b) count += 1;
  }
  return count * 40;
}

function computePenalty(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // N1 + N3 on rows and columns
  for (let r = 0; r < size; r += 1) {
    const row = modules[r]!;
    penalty += penaltyLineRuns(row);
    penalty += countFinderPatterns(row);
  }
  for (let c = 0; c < size; c += 1) {
    const col: boolean[] = Array.from({ length: size }, (_, r) => modules[r]![c]!);
    penalty += penaltyLineRuns(col);
    penalty += countFinderPatterns(col);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r]![c];
      if (
        v === modules[r]![c + 1] &&
        v === modules[r + 1]![c] &&
        v === modules[r + 1]![c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // N4: dark ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r]![c]) dark += 1;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * Generates a scannable ISO/IEC 18004 QR matrix (Versions 1–10, Byte mode)
 * for any UTF-8 string (e.g. `upi://pay?...` or `https://.../s/slug`).
 */
export function generateQrMatrix(
  text: string,
  ecLevel: QrErrorCorrectionLevel = "M",
): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length, ecLevel);
  const size = version * 4 + 17;

  const { modules, isFunction } = createGrid(size);
  placeFunctionPatterns(modules, isFunction, version);
  const codewords = buildCodewords(bytes, version, ecLevel);
  placeDataCodewords(modules, isFunction, codewords);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = modules;

  for (let maskId = 0; maskId < 8; maskId += 1) {
    const masked = applyMask(modules, isFunction, maskId);
    drawFormatInfo(masked, isFunction, ecLevel, maskId);
    const penalty = computePenalty(masked);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = maskId;
      bestModules = masked;
    }
  }

  // Ensure bestMask format bits are drawn (already drawn in masked copy)
  void bestMask;
  return { version, size, modules: bestModules };
}

function escapeAttr(value: string): string {
  return value.replace(/[^#a-zA-Z0-9(),.% -]/g, "");
}

/** Renders a crisp SVG QR code with a single combined `<path>` for dark modules. */
export function renderQrSvg(text: string, options: QrSvgOptions = {}): string {
  const ecLevel = options.ecLevel ?? "M";
  const margin = Math.max(0, Math.floor(options.margin ?? 4));
  const pxSize = Math.max(64, Math.floor(options.size ?? 240));
  const fg = escapeAttr(options.fg ?? "#111827") || "#111827";
  const bg = escapeAttr(options.bg ?? "#ffffff") || "#ffffff";

  const { size, modules } = generateQrMatrix(text, ecLevel);
  const viewSize = size + margin * 2;
  const parts: string[] = [];

  for (let r = 0; r < size; r += 1) {
    let c = 0;
    while (c < size) {
      if (!modules[r]![c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < size && modules[r]![c]) c += 1;
      const width = c - start;
      parts.push(`M${start + margin},${r + margin}h${width}v1h-${width}z`);
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code">`,
    `<rect width="${viewSize}" height="${viewSize}" fill="${bg}"/>`,
    `<path d="${parts.join("")}" fill="${fg}"/>`,
    `</svg>`,
  ].join("");
}

/** Renders an SVG data URI suitable for `<img src={...} />`. */
export function renderQrDataUri(text: string, options: QrSvgOptions = {}): string {
  const svg = renderQrSvg(text, options);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
