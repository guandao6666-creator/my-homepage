/**
 * Guandao OS 1.13 · 极光字体排印、字阶与阅读舒适度工坊（Aurora Typography & Font Lab）核心引擎
 *
 * 100% 纯 TypeScript 零依赖：
 *   - 经典模块化字阶与响应式流体 clamp() 线性插值计算器（CSS Variables / Tailwind v4 @theme）
 *   - 中英文阅读人体工学舒适度评估（行宽 ch、行高比、字号、段落节奏）
 *   - 纯前端二进制 SFNT (.ttf/.otf) & WOFF 1.0 字体表解析器（head / hhea / maxp / OS/2 / name / cmap）
 *   - Unicode 码位、UTF-8 字节、转义序列与隐形/同形混淆字符（Confusables）体检
 */

export type TypeScaleRatio = {
  id: string;
  name: string;
  ratio: number;
};

export const TYPE_SCALE_RATIOS: TypeScaleRatio[] = [
  { id: "minor-second", name: "小二度 1.067", ratio: 1.067 },
  { id: "major-second", name: "大二度 1.125", ratio: 1.125 },
  { id: "minor-third", name: "小三度 1.200", ratio: 1.2 },
  { id: "major-third", name: "大三度 1.250", ratio: 1.25 },
  { id: "perfect-fourth", name: "纯四度 1.333", ratio: 1.333 },
  { id: "augmented-fourth", name: "增四度 1.414", ratio: 1.414 },
  { id: "perfect-fifth", name: "纯五度 1.500", ratio: 1.5 },
  { id: "golden-ratio", name: "黄金比例 1.618", ratio: 1.618 },
];

export type TypeStep = {
  token: string;
  label: string;
  power: number;
  minPx: number;
  maxPx: number;
  lineHeight: number;
  letterSpacing: string;
  clampCss: string;
};

export function computeFluidClamp(
  minPx: number,
  maxPx: number,
  minVw = 375,
  maxVw = 1440,
  rootPx = 16,
): string {
  const lo = Math.min(minPx, maxPx);
  const hi = Math.max(minPx, maxPx);
  const loRem = Number((lo / rootPx).toFixed(4));
  const hiRem = Number((hi / rootPx).toFixed(4));
  if (Math.abs(hi - lo) < 0.05 || maxVw <= minVw) {
    return `${loRem}rem`;
  }
  const slope = (hi - lo) / (maxVw - minVw);
  const slopeVw = Number((slope * 100).toFixed(4));
  const interceptRem = Number(((lo - slope * minVw) / rootPx).toFixed(4));
  const sign = interceptRem >= 0 ? "+" : "-";
  return `clamp(${loRem}rem, ${slopeVw}vw ${sign} ${Math.abs(interceptRem)}rem, ${hiRem}rem)`;
}

export function buildTypeScale(opts: {
  baseMinPx: number;
  baseMaxPx: number;
  minRatio: number;
  maxRatio: number;
  minVw: number;
  maxVw: number;
  rootPx?: number;
}): TypeStep[] {
  const rootPx = opts.rootPx || 16;
  const defs: Array<{ token: string; label: string; power: number }> = [
    { token: "display", label: "Display 展示标题", power: 5 },
    { token: "h1", label: "H1 主标题", power: 4 },
    { token: "h2", label: "H2 章节标题", power: 3 },
    { token: "h3", label: "H3 小节标题", power: 2 },
    { token: "h4", label: "H4 卡片标题", power: 1 },
    { token: "body", label: "Body 正文", power: 0 },
    { token: "small", label: "Small 辅助说明", power: -1 },
    { token: "caption", label: "Caption 标签脚注", power: -2 },
  ];
  return defs.map((d) => {
    const minPx = Number((opts.baseMinPx * Math.pow(opts.minRatio, d.power)).toFixed(2));
    const maxPx = Number((opts.baseMaxPx * Math.pow(opts.maxRatio, d.power)).toFixed(2));
    const lineHeight =
      d.power >= 4 ? 1.12 : d.power >= 2 ? 1.25 : d.power === 1 ? 1.35 : d.power === 0 ? 1.7 : 1.5;
    const letterSpacing =
      d.power >= 4 ? "-0.028em" : d.power >= 2 ? "-0.016em" : d.power === 0 ? "0em" : "0.015em";
    return {
      ...d,
      minPx,
      maxPx,
      lineHeight,
      letterSpacing,
      clampCss: computeFluidClamp(minPx, maxPx, opts.minVw, opts.maxVw, rootPx),
    };
  });
}

export function exportTypeScaleCss(steps: TypeStep[], mode: "css" | "tailwind"): string {
  if (mode === "tailwind") {
    const lines = ["@theme {"];
    for (const s of steps) {
      lines.push(`  --text-${s.token}: ${s.clampCss};`);
      lines.push(`  --text-${s.token}--line-height: ${s.lineHeight};`);
    }
    lines.push("}");
    return lines.join("\n");
  }
  const lines = [":root {"];
  for (const s of steps) {
    lines.push(`  --fs-${s.token}: ${s.clampCss}; /* ${s.minPx}px → ${s.maxPx}px */`);
    lines.push(`  --lh-${s.token}: ${s.lineHeight};`);
  }
  lines.push("}");
  return lines.join("\n");
}

export type ReadingComfortReport = {
  score: number;
  grade: "极佳" | "良好" | "可优化" | "需改进";
  tips: string[];
};

export function evaluateReadingComfort(opts: {
  fontSizePx: number;
  lineHeight: number;
  measureCh: number;
  paragraphGapEm: number;
  isCjk: boolean;
}): ReadingComfortReport {
  let score = 100;
  const tips: string[] = [];

  if (opts.fontSizePx < 14) {
    score -= 22;
    tips.push("正文字号偏小（<14px），长时间阅读易疲劳，建议 15–18px。");
  } else if (opts.fontSizePx > 22) {
    score -= 10;
    tips.push("正文字号偏大（>22px），单屏信息密度略低。");
  } else {
    tips.push(`正文字号 ${opts.fontSizePx}px 处于舒适阅读区间。`);
  }

  const idealLhMin = opts.isCjk ? 1.65 : 1.45;
  const idealLhMax = opts.isCjk ? 1.9 : 1.7;
  if (opts.lineHeight < idealLhMin) {
    score -= 20;
    tips.push(
      `当前行高 ${opts.lineHeight.toFixed(2)} 偏紧，${opts.isCjk ? "中文方块字建议 1.65–1.90" : "拉丁文建议 1.45–1.70"}。`,
    );
  } else if (opts.lineHeight > idealLhMax + 0.25) {
    score -= 12;
    tips.push(`行高 ${opts.lineHeight.toFixed(2)} 略松散，视线换行容易丢失行首。`);
  } else {
    tips.push(`行高比 ${opts.lineHeight.toFixed(2)} 呼吸感均衡。`);
  }

  const idealChMin = opts.isCjk ? 46 : 55;
  const idealChMax = opts.isCjk ? 72 : 78;
  if (opts.measureCh < idealChMin) {
    score -= 15;
    tips.push(`行宽 ${opts.measureCh}ch 过窄，换行过于频繁打断阅读节奏。`);
  } else if (opts.measureCh > idealChMax) {
    score -= 18;
    tips.push(`行宽 ${opts.measureCh}ch 过宽，建议控制在 ${idealChMin}–${idealChMax}ch 以防串行。`);
  } else {
    tips.push(`行宽 ${opts.measureCh}ch 符合经典排印黄金行长。`);
  }

  if (opts.paragraphGapEm < 0.7 || opts.paragraphGapEm > 2.2) {
    score -= 8;
    tips.push("段间距建议保持在 0.8em–1.6em 之间以清晰区分段落层次。");
  }

  const clamped = Math.max(0, Math.min(100, score));
  const grade = clamped >= 90 ? "极佳" : clamped >= 75 ? "良好" : clamped >= 55 ? "可优化" : "需改进";
  return { score: clamped, grade, tips };
}

export type ParsedFontInfo = {
  format: "TTF" | "OTF" | "WOFF" | "WOFF2" | "UNKNOWN";
  fileSizeBytes: number;
  familyName: string;
  subfamilyName: string;
  fullName: string;
  version: string;
  postScriptName: string;
  copyright: string;
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineGap: number;
  numGlyphs: number;
  weightClass: number;
  isItalic: boolean;
  isBold: boolean;
  tables: string[];
  scriptCoverage: Array<{ name: string; count: number }>;
  note?: string;
};

function readTag(view: DataView, offset: number): string {
  if (offset + 4 > view.byteLength) return "";
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function decodeUtf16Be(view: DataView, offset: number, length: number): string {
  const chars: string[] = [];
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i + 1 < end; i += 2) {
    chars.push(String.fromCharCode(view.getUint16(i, false)));
  }
  return chars.join("");
}

function decodeAscii(view: DataView, offset: number, length: number): string {
  const chars: string[] = [];
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    chars.push(String.fromCharCode(view.getUint8(i)));
  }
  return chars.join("");
}

export function parseFontBinary(buffer: ArrayBuffer): ParsedFontInfo {
  const view = new DataView(buffer);
  const base: ParsedFontInfo = {
    format: "UNKNOWN",
    fileSizeBytes: buffer.byteLength,
    familyName: "未知字体",
    subfamilyName: "Regular",
    fullName: "",
    version: "",
    postScriptName: "",
    copyright: "",
    unitsPerEm: 0,
    ascender: 0,
    descender: 0,
    lineGap: 0,
    numGlyphs: 0,
    weightClass: 400,
    isItalic: false,
    isBold: false,
    tables: [],
    scriptCoverage: [],
  };

  if (view.byteLength < 12) {
    base.note = "文件长度过短，非有效字体文件。";
    return base;
  }

  const sig = readTag(view, 0);
  const u32 = view.getUint32(0, false);
  if (sig === "wOF2") {
    base.format = "WOFF2";
    base.note = "已识别为 WOFF2 Brotli 压缩字体（可通过 FontFace 直接预览字形效果；原始表头需先解压 Brotli）。";
    return base;
  }

  const tables = new Map<string, { offset: number; length: number }>();

  if (sig === "wOFF") {
    base.format = "WOFF";
    if (view.byteLength < 44) return base;
    const numTables = view.getUint16(12, false);
    for (let i = 0; i < numTables; i++) {
      const off = 44 + i * 20;
      if (off + 20 > view.byteLength) break;
      const tag = readTag(view, off);
      const tOffset = view.getUint32(off + 4, false);
      const compLen = view.getUint32(off + 8, false);
      const origLen = view.getUint32(off + 12, false);
      base.tables.push(tag);
      if (compLen === origLen) {
        tables.set(tag, { offset: tOffset, length: origLen });
      }
    }
    base.note = "WOFF 1.0 封装字体（未压缩表已直接解析，zlib 压缩表可通过 FontFace 渲染预览）。";
  } else if (u32 === 0x00010000 || sig === "true" || sig === "OTTO") {
    base.format = sig === "OTTO" ? "OTF" : "TTF";
    const numTables = view.getUint16(4, false);
    for (let i = 0; i < numTables; i++) {
      const off = 12 + i * 16;
      if (off + 16 > view.byteLength) break;
      const tag = readTag(view, off);
      const tOffset = view.getUint32(off + 8, false);
      const tLen = view.getUint32(off + 12, false);
      base.tables.push(tag);
      if (tOffset + tLen <= view.byteLength) {
        tables.set(tag, { offset: tOffset, length: tLen });
      }
    }
  } else {
    base.note = "未能识别为 TTF / OTF / WOFF / WOFF2 字体魔数。";
    return base;
  }

  // head
  const head = tables.get("head");
  if (head && head.length >= 20) {
    base.unitsPerEm = view.getUint16(head.offset + 18, false);
  }

  // hhea
  const hhea = tables.get("hhea");
  if (hhea && hhea.length >= 10) {
    base.ascender = view.getInt16(hhea.offset + 4, false);
    base.descender = view.getInt16(hhea.offset + 6, false);
    base.lineGap = view.getInt16(hhea.offset + 8, false);
  }

  // maxp
  const maxp = tables.get("maxp");
  if (maxp && maxp.length >= 6) {
    base.numGlyphs = view.getUint16(maxp.offset + 4, false);
  }

  // OS/2
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 64) {
    base.weightClass = view.getUint16(os2.offset + 4, false);
    const fsSelection = view.getUint16(os2.offset + 62, false);
    base.isItalic = Boolean(fsSelection & 0x01);
    base.isBold = Boolean(fsSelection & 0x20) || base.weightClass >= 600;
  }

  // name
  const nameTbl = tables.get("name");
  if (nameTbl && nameTbl.length >= 6) {
    const count = view.getUint16(nameTbl.offset + 2, false);
    const strOffset = nameTbl.offset + view.getUint16(nameTbl.offset + 4, false);
    const picked = new Map<number, { priority: number; text: string }>();
    for (let i = 0; i < count; i++) {
      const rec = nameTbl.offset + 6 + i * 12;
      if (rec + 12 > nameTbl.offset + nameTbl.length) break;
      const platformId = view.getUint16(rec, false);
      const nameId = view.getUint16(rec + 6, false);
      const len = view.getUint16(rec + 8, false);
      const off = view.getUint16(rec + 10, false);
      if (strOffset + off + len > view.byteLength) continue;
      let text = "";
      let priority = 0;
      if (platformId === 3 || platformId === 0) {
        text = decodeUtf16Be(view, strOffset + off, len).trim();
        priority = platformId === 3 ? 3 : 2;
      } else if (platformId === 1) {
        text = decodeAscii(view, strOffset + off, len).trim();
        priority = 1;
      }
      if (!text) continue;
      const prev = picked.get(nameId);
      if (!prev || priority > prev.priority) {
        picked.set(nameId, { priority, text });
      }
    }
    base.copyright = picked.get(0)?.text || "";
    base.familyName = picked.get(16)?.text || picked.get(1)?.text || base.familyName;
    base.subfamilyName = picked.get(17)?.text || picked.get(2)?.text || base.subfamilyName;
    base.fullName = picked.get(4)?.text || `${base.familyName} ${base.subfamilyName}`.trim();
    base.version = picked.get(5)?.text || "";
    base.postScriptName = picked.get(6)?.text || "";
  }

  // cmap format 4 coverage
  const cmap = tables.get("cmap");
  if (cmap && cmap.length >= 4) {
    const numSub = view.getUint16(cmap.offset + 2, false);
    let fmt4Offset = -1;
    for (let i = 0; i < numSub; i++) {
      const rec = cmap.offset + 4 + i * 8;
      if (rec + 8 > cmap.offset + cmap.length) break;
      const subOff = cmap.offset + view.getUint32(rec + 4, false);
      if (subOff + 2 <= view.byteLength && view.getUint16(subOff, false) === 4) {
        fmt4Offset = subOff;
        break;
      }
    }
    if (fmt4Offset >= 0 && fmt4Offset + 14 <= view.byteLength) {
      const segCount = view.getUint16(fmt4Offset + 6, false) / 2;
      const endCodesOff = fmt4Offset + 14;
      const startCodesOff = endCodesOff + segCount * 2 + 2;
      const ranges: Array<[number, number]> = [];
      for (let s = 0; s < segCount; s++) {
        if (startCodesOff + s * 2 + 2 > view.byteLength) break;
        const endC = view.getUint16(endCodesOff + s * 2, false);
        const startC = view.getUint16(startCodesOff + s * 2, false);
        if (startC === 0xffff && endC === 0xffff) continue;
        ranges.push([startC, endC]);
      }
      const blocks: Array<{ name: string; start: number; end: number }> = [
        { name: "Basic Latin", start: 0x0020, end: 0x007e },
        { name: "Latin Extended", start: 0x00a0, end: 0x024f },
        { name: "CJK 中日韩统一表意", start: 0x4e00, end: 0x9fff },
        { name: "日文假名 Kana", start: 0x3040, end: 0x30ff },
        { name: "韩文 Hangul", start: 0xac00, end: 0xd7af },
        { name: "西里尔 Cyrillic", start: 0x0400, end: 0x04ff },
        { name: "希腊文 Greek", start: 0x0370, end: 0x03ff },
      ];
      for (const blk of blocks) {
        let cnt = 0;
        for (const [rs, re] of ranges) {
          const lo = Math.max(rs, blk.start);
          const hi = Math.min(re, blk.end);
          if (hi >= lo) cnt += hi - lo + 1;
        }
        if (cnt > 0) base.scriptCoverage.push({ name: blk.name, count: cnt });
      }
    }
  }

  return base;
}

export type UnicodeCharInfo = {
  char: string;
  codePointHex: string;
  utf8Hex: string;
  utf16Hex: string;
  jsEscape: string;
  cssEscape: string;
  htmlEntity: string;
  block: string;
  warning: string | null;
};

const INVISIBLE_NAMES: Record<number, string> = {
  0x00a0: "不换行空格 NBSP",
  0x200b: "零宽空格 ZWSP",
  0x200c: "零宽不连字 ZWNJ",
  0x200d: "零宽连字 ZWJ",
  0x202e: "双向文本强制反转 RLO（高危）",
  0xfeff: "UTF-8 BOM / 零宽不换行空格",
};

const CONFUSABLE_MAP: Record<number, string> = {
  0x0430: "西里尔 а（易与拉丁 a 混淆）",
  0x0435: "西里尔 е（易与拉丁 e 混淆）",
  0x043e: "西里尔 о（易与拉丁 o 混淆）",
  0x0440: "西里尔 р（易与拉丁 p 混淆）",
  0x0441: "西里尔 с（易与拉丁 c 混淆）",
  0x0445: "西里尔 х（易与拉丁 x 混淆）",
  0x0391: "希腊 Α（易与拉丁 A 混淆）",
  0x039f: "希腊 Ο（易与拉丁 O 混淆）",
};

function classifyUnicodeBlock(cp: number): string {
  if (cp <= 0x007f) return "Basic Latin";
  if (cp <= 0x024f) return "Latin Extended";
  if (cp >= 0x0370 && cp <= 0x03ff) return "Greek";
  if (cp >= 0x0400 && cp <= 0x04ff) return "Cyrillic";
  if (cp >= 0x2000 && cp <= 0x206f) return "General Punctuation";
  if (cp >= 0x3000 && cp <= 0x303f) return "CJK Symbols";
  if (cp >= 0x3040 && cp <= 0x30ff) return "Japanese Kana";
  if (cp >= 0x4e00 && cp <= 0x9fff) return "CJK Unified Ideographs";
  if (cp >= 0xff00 && cp <= 0xffef) return "Fullwidth Forms";
  if (cp >= 0x1f300 && cp <= 0x1faff) return "Emoji & Pictographs";
  return "Unicode Plane";
}

export function inspectUnicodeText(text: string): UnicodeCharInfo[] {
  const enc = new TextEncoder();
  return Array.from(text)
    .slice(0, 120)
    .map((ch) => {
      const cp = ch.codePointAt(0) || 0;
      const hex = cp.toString(16).toUpperCase().padStart(4, "0");
      const utf8Bytes = Array.from(enc.encode(ch))
        .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
        .join(" ");
      const utf16Units: string[] = [];
      for (let i = 0; i < ch.length; i++) {
        utf16Units.push(ch.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0"));
      }
      const warning = INVISIBLE_NAMES[cp] || CONFUSABLE_MAP[cp] || null;
      return {
        char: ch,
        codePointHex: `U+${hex}`,
        utf8Hex: utf8Bytes,
        utf16Hex: utf16Units.join(" "),
        jsEscape: cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${hex}`,
        cssEscape: `\\${hex}`,
        htmlEntity: `&#x${hex};`,
        block: classifyUnicodeBlock(cp),
        warning,
      };
    });
}
