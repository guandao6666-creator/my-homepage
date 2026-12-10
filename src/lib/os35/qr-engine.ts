/**
 * Guandao OS 1.6 · 纯离线 ISO/IEC 18004 二维码编码引擎（零外部依赖）
 *
 * 支持：
 * - UTF-8 字节模式（完美支持中文、URL、Wi-Fi 配置、vCard 名片）
 * - Version 1 ~ 10（21×21 至 57×57，最高容纳 271 UTF-8 字节）
 * - 四档纠错等级：L (7%) / M (15%) / Q (25%) / H (30%)
 * - 完整 GF(256) Reed-Solomon 纠错码、8 套掩膜自动惩罚评估、BCH 格式与 Golay 版本校验位
 * - 输出布尔矩阵与独立 SVG 矢量图字符串
 */

export type QrEccLevel = "L" | "M" | "Q" | "H";

export interface QrMatrix {
  version: number;
  size: number;
  ecc: QrEccLevel;
  modules: boolean[][];
}

// [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
type EccSpec = readonly [number, number, number, number, number];

const ECC_TABLE: Record<number, Record<QrEccLevel, EccSpec>> = {
  1: { L: [7, 1, 19, 0, 0], M: [10, 1, 16, 0, 0], Q: [13, 1, 13, 0, 0], H: [17, 1, 9, 0, 0] },
  2: { L: [10, 1, 34, 0, 0], M: [16, 1, 28, 0, 0], Q: [22, 1, 22, 0, 0], H: [28, 1, 16, 0, 0] },
  3: { L: [15, 1, 55, 0, 0], M: [26, 1, 44, 0, 0], Q: [18, 2, 17, 0, 0], H: [22, 2, 13, 0, 0] },
  4: { L: [20, 1, 80, 0, 0], M: [18, 2, 32, 0, 0], Q: [26, 2, 24, 0, 0], H: [16, 4, 9, 0, 0] },
  5: { L: [26, 1, 108, 0, 0], M: [24, 2, 43, 0, 0], Q: [18, 2, 15, 2, 16], H: [22, 2, 11, 2, 12] },
  6: { L: [18, 2, 68, 0, 0], M: [16, 4, 27, 0, 0], Q: [24, 4, 19, 0, 0], H: [28, 4, 15, 0, 0] },
  7: { L: [20, 2, 78, 0, 0], M: [18, 4, 31, 0, 0], Q: [18, 2, 14, 4, 15], H: [26, 4, 13, 1, 14] },
  8: { L: [24, 2, 97, 0, 0], M: [22, 2, 38, 2, 39], Q: [22, 4, 18, 2, 19], H: [26, 4, 14, 2, 15] },
  9: { L: [30, 2, 116, 0, 0], M: [22, 3, 36, 2, 37], Q: [20, 4, 16, 4, 17], H: [24, 4, 12, 4, 13] },
  10: { L: [18, 2, 68, 2, 69], M: [26, 4, 43, 1, 44], Q: [24, 6, 19, 2, 20], H: [28, 6, 15, 2, 16] },
};

const ALIGNMENT_POS: Record<number, number[]> = {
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

const ECC_FORMAT_BITS: Record<QrEccLevel, number> = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
};

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function bchFormatBits(ecc: QrEccLevel, mask: number): number {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function golayVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function selectVersion(byteLen: number, ecc: QrEccLevel): number {
  for (let v = 1; v <= 10; v++) {
    const [, g1b, g1d, g2b, g2d] = ECC_TABLE[v][ecc];
    const totalDataBytes = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= totalDataBytes * 8) return v;
  }
  throw new Error("内容超出离线二维码最大容量（建议精简文本或降低纠错等级至 L）");
}

function buildCodewords(bytes: Uint8Array, version: number, ecc: QrEccLevel): Uint8Array {
  const [ecLen, g1b, g1d, g2b, g2d] = ECC_TABLE[version][ecc];
  const totalDataBytes = g1b * g1d + g2b * g2d;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  // Terminator (up to 4 zero bits)
  const capBits = totalDataBytes * 8;
  const term = Math.min(4, capBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(totalDataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataBytes[i] = b;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  for (let i = bits.length / 8; i < totalDataBytes; i++) {
    dataBytes[i] = padBytes[padIdx++ & 1];
  }

  // Split blocks & compute ECC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < g1b; i++) {
    const blk = dataBytes.subarray(offset, offset + g1d);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecLen));
    offset += g1d;
  }
  for (let i = 0; i < g2b; i++) {
    const blk = dataBytes.subarray(offset, offset + g2d);
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecLen));
    offset += g2d;
  }

  // Interleave data then ECC
  const out: number[] = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const ec of ecBlocks) out.push(ec[i]);
  }
  return new Uint8Array(out);
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenalty(m: boolean[][]): number {
  const n = m.length;
  let penalty = 0;

  // Rule 1: adjacent modules in row/col
  for (let r = 0; r < n; r++) {
    let runColor = m[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = m[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) penalty += 3;
    }
  }

  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) dark++;
  const pct = (dark * 100) / (n * n);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return penalty;
}

export function generateQrCode(text: string, ecc: QrEccLevel = "M"): QrMatrix {
  const encoded = new TextEncoder().encode(text || " ");
  const version = selectVersion(encoded.length, ecc);
  const size = 17 + 4 * version;
  const codewords = buildCodewords(encoded, version, ecc);

  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark;
    isFunc[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_POS[version] || [];
  for (const r0 of centers) {
    for (const c0 of centers) {
      if ((r0 <= 8 && c0 <= 8) || (r0 <= 8 && c0 >= size - 8) || (r0 >= size - 8 && c0 <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r0 + dr, c0 + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module & reserve format areas
  setFunc(size - 8, 8, true);
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // Reserve & write version info for V7..10
  if (version >= 7) {
    const vbits = golayVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vbits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits in upward/downward zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((size - 1 - right) >> 1) % 2 === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[r][c] = dark;
      }
    }
  }

  // Helper to apply mask + format bits on a copy
  const buildMasked = (mask: number): boolean[][] => {
    const copy = modules.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : maskCondition(mask, r, c) ? !val : val)),
    );
    const fmt = bchFormatBits(ecc, mask);
    for (let i = 0; i <= 5; i++) copy[8][i] = ((fmt >> (14 - i)) & 1) === 1;
    copy[8][7] = ((fmt >> 8) & 1) === 1;
    copy[8][8] = ((fmt >> 7) & 1) === 1;
    copy[7][8] = ((fmt >> 6) & 1) === 1;
    for (let i = 0; i <= 5; i++) copy[5 - i][8] = ((fmt >> (5 - i)) & 1) === 1;

    for (let i = 0; i <= 7; i++) copy[size - 1 - i][8] = ((fmt >> (14 - i)) & 1) === 1;
    for (let i = 0; i <= 7; i++) copy[8][size - 8 + i] = ((fmt >> (7 - i)) & 1) === 1;
    copy[size - 8][8] = true;
    return copy;
  };

  let bestMatrix = buildMasked(0);
  let bestPenalty = computePenalty(bestMatrix);
  for (let mask = 1; mask < 8; mask++) {
    const cand = buildMasked(mask);
    const pen = computePenalty(cand);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMatrix = cand;
    }
  }

  return { version, size, ecc, modules: bestMatrix };
}

export function buildWifiPayload(ssid: string, password: string, encryption: "WPA" | "WEP" | "nopass", hidden = false): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  return `WIFI:T:${encryption};S:${esc(ssid)};P:${encryption === "nopass" ? "" : esc(password)};H:${hidden ? "true" : "false"};;`;
}

export function buildVCardPayload(v: { name: string; phone?: string; email?: string; org?: string; url?: string }): string {
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${v.name.trim()}`];
  if (v.org?.trim()) lines.push(`ORG:${v.org.trim()}`);
  if (v.phone?.trim()) lines.push(`TEL:${v.phone.trim()}`);
  if (v.email?.trim()) lines.push(`EMAIL:${v.email.trim()}`);
  if (v.url?.trim()) lines.push(`URL:${v.url.trim()}`);
  lines.push("END:VCARD");
  return lines.join("\n");
}

export function qrToSvg(
  qr: QrMatrix,
  opts: { fg?: string; bg?: string; quiet?: number; rounded?: boolean; pixelSize?: number } = {},
): string {
  const fg = opts.fg || "#0f172a";
  const bg = opts.bg || "#ffffff";
  const quiet = opts.quiet ?? 4;
  const scale = opts.pixelSize ?? 8;
  const total = (qr.size + quiet * 2) * scale;
  const radius = opts.rounded ? scale * 0.34 : 0;

  const rects: string[] = [`<rect width="${total}" height="${total}" fill="${bg}"/>`];
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.modules[r][c]) continue;
      const x = (c + quiet) * scale;
      const y = (r + quiet) * scale;
      if (radius > 0) {
        rects.push(`<rect x="${x}" y="${y}" width="${scale}" height="${scale}" rx="${radius.toFixed(2)}" fill="${fg}"/>`);
      } else {
        rects.push(`<rect x="${x}" y="${y}" width="${scale}" height="${scale}" fill="${fg}"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${total}" height="${total}" shape-rendering="${opts.rounded ? "geometricPrecision" : "crispEdges"}">${rects.join("")}</svg>`;
}
