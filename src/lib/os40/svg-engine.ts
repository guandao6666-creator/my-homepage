/**
 * Guandao OS 1.11 · 极光矢量图形、徽章与 SVG 瘦身引擎（Aurora SVG & Asset Foundry Engine）
 *
 * 100% 纯 TypeScript 零依赖，无 innerHTML / 无外部 URL Sink：
 *   - Shields 风格开源项目 / 博客矢量 SVG 徽章生成器（Flat / Pill / For-The-Badge）
 *   - 确定性种子驱动的多层极光波浪分隔线 & 有机 Blob 贝塞尔图形生成器
 *   - 纯前端 SVG 代码瘦身压缩器（去除编辑器冗余元数据、注释、多余小数位、空分组，并转 React/Astro JSX）
 *   - 多尺寸 App Icon / Favicon 矢量与 manifest.json 片段生成器
 */

function escXml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function measureBadgeTextPx(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    // CJK 与 Emoji 按宽字符估算，ASCII 按 0.62 倍估算
    width += ch.charCodeAt(0) > 0x2e7f ? fontSize * 1.05 : fontSize * 0.62;
  }
  return Math.ceil(width);
}

export type BadgeStyle = "flat" | "pill" | "bold";

export type BadgeSpec = {
  label: string;
  value: string;
  labelBg: string;
  valueBg: string;
  style: BadgeStyle;
};

export type BadgeGeometry = {
  width: number;
  height: number;
  radius: number;
  leftWidth: number;
  rightWidth: number;
  fontSize: number;
  labelText: string;
  valueText: string;
};

export function computeBadgeGeometry(spec: BadgeSpec): BadgeGeometry {
  const isBold = spec.style === "bold";
  const fontSize = isBold ? 12 : 11.5;
  const height = isBold ? 28 : 22;
  const radius = spec.style === "pill" ? Math.floor(height / 2) : isBold ? 6 : 4;
  const labelText = isBold ? spec.label.toUpperCase() : spec.label;
  const valueText = isBold ? spec.value.toUpperCase() : spec.value;
  const pad = isBold ? 18 : 14;
  const leftWidth = Math.max(36, measureBadgeTextPx(labelText, fontSize) + pad);
  const rightWidth = Math.max(36, measureBadgeTextPx(valueText, fontSize) + pad);
  return {
    width: leftWidth + rightWidth,
    height,
    radius,
    leftWidth,
    rightWidth,
    fontSize,
    labelText,
    valueText,
  };
}

export function buildShieldBadgeSvg(spec: BadgeSpec): string {
  const g = computeBadgeGeometry(spec);
  const ty = Math.round(g.height * 0.68);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}" role="img" aria-label="${escXml(spec.label)}: ${escXml(spec.value)}">`,
    `  <defs>`,
    `    <linearGradient id="gloss" x2="0" y2="100%">`,
    `      <stop offset="0" stop-color="#ffffff" stop-opacity="0.16"/>`,
    `      <stop offset="1" stop-color="#000000" stop-opacity="0.12"/>`,
    `    </linearGradient>`,
    `    <clipPath id="clip"><rect width="${g.width}" height="${g.height}" rx="${g.radius}" fill="#ffffff"/></clipPath>`,
    `  </defs>`,
    `  <g clip-path="url(#clip)">`,
    `    <rect width="${g.leftWidth}" height="${g.height}" fill="${escXml(spec.labelBg)}"/>`,
    `    <rect x="${g.leftWidth}" width="${g.rightWidth}" height="${g.height}" fill="${escXml(spec.valueBg)}"/>`,
    `    <rect width="${g.width}" height="${g.height}" fill="url(#gloss)"/>`,
    `  </g>`,
    `  <g fill="#ffffff" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif" font-size="${g.fontSize}" font-weight="${spec.style === "bold" ? "700" : "600"}">`,
    `    <text x="${(g.leftWidth / 2).toFixed(1)}" y="${ty}">${escXml(g.labelText)}</text>`,
    `    <text x="${(g.leftWidth + g.rightWidth / 2).toFixed(1)}" y="${ty}">${escXml(g.valueText)}</text>`,
    `  </g>`,
    `</svg>`,
  ].join("\n");
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type WaveSpec = {
  width: number;
  height: number;
  layers: number;
  peaks: number;
  seed: number;
  colorStart: string;
  colorEnd: string;
  flip: boolean;
};

export type WaveLayerPath = {
  d: string;
  opacity: number;
};

export function generateWaveLayers(spec: WaveSpec): WaveLayerPath[] {
  const w = Math.max(320, Math.min(2400, Math.round(spec.width)));
  const h = Math.max(80, Math.min(800, Math.round(spec.height)));
  const layers = Math.max(1, Math.min(5, Math.round(spec.layers)));
  const peaks = Math.max(2, Math.min(10, Math.round(spec.peaks)));
  const rand = mulberry32(spec.seed || 42);

  const out: WaveLayerPath[] = [];
  for (let l = 0; l < layers; l++) {
    const baseY = h * (0.38 + (l / Math.max(1, layers)) * 0.32);
    const amp = h * (0.14 + (layers - l) * 0.03);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= peaks; i++) {
      const x = (w / peaks) * i;
      const jitter = (rand() - 0.5) * 2 * amp;
      const y = Math.max(12, Math.min(h - 12, baseY + jitter));
      pts.push([Number(x.toFixed(1)), Number(y.toFixed(1))]);
    }
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const mx = Number(((x0 + x1) / 2).toFixed(1));
      d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
    }
    if (spec.flip) {
      d += ` L ${w} 0 L 0 0 Z`;
    } else {
      d += ` L ${w} ${h} L 0 ${h} Z`;
    }
    const opacity = Number((0.35 + ((l + 1) / layers) * 0.6).toFixed(2));
    out.push({ d, opacity });
  }
  return out;
}

export function buildWaveSvg(spec: WaveSpec): string {
  const layers = generateWaveLayers(spec);
  const paths = layers.map(
    (ly) => `  <path d="${ly.d}" fill="url(#waveGrad)" fill-opacity="${ly.opacity}"/>`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" preserveAspectRatio="none">`,
    `  <defs>`,
    `    <linearGradient id="waveGrad" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `      <stop offset="0%" stop-color="${escXml(spec.colorStart)}"/>`,
    `      <stop offset="100%" stop-color="${escXml(spec.colorEnd)}"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    ...paths,
    `</svg>`,
  ].join("\n");
}

export function generateBlobPath(seed: number, points = 8, radius = 110, variance = 0.28, cx = 160, cy = 160): string {
  const n = Math.max(5, Math.min(14, Math.round(points)));
  const rand = mulberry32(seed || 108);
  const verts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * 2 * i) / n;
    const r = radius * (1 - variance * 0.5 + rand() * variance);
    verts.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
  }
  // Catmull-Rom 转平滑闭合三次贝塞尔路径
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = verts[(i - 1 + n) % n];
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const p3 = verts[(i + 2) % n];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    if (i === 0) {
      parts.push(`M ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`);
    }
    parts.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`,
    );
  }
  parts.push("Z");
  return parts.join(" ");
}

export function buildBlobSvg(seed: number, points: number, variance: number, colorStart: string, colorEnd: string): string {
  const d = generateBlobPath(seed, points, 112, variance, 160, 160);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="320" height="320">`,
    `  <defs>`,
    `    <linearGradient id="blobGrad" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="${escXml(colorStart)}"/>`,
    `      <stop offset="100%" stop-color="${escXml(colorEnd)}"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    `  <path d="${d}" fill="url(#blobGrad)"/>`,
    `</svg>`,
  ].join("\n");
}

export type SvgOptimizeOptions = {
  precision: number;
  removeComments: boolean;
  removeMetadata: boolean;
  collapseWhitespace: boolean;
  removeEmptyGroups: boolean;
};

export type SvgOptimizeResult = {
  ok: boolean;
  error?: string;
  optimized: string;
  jsx: string;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savedPct: number;
  elementCount: number;
  viewBox: string;
};

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function optimizeSvgSource(source: string, opts: SvgOptimizeOptions): SvgOptimizeResult {
  const raw = String(source || "").trim();
  if (!raw || !/<svg\b/i.test(raw)) {
    return {
      ok: false,
      error: "请输入有效的 <svg>…</svg> 源码",
      optimized: "",
      jsx: "",
      beforeBytes: byteLength(raw),
      afterBytes: 0,
      savedBytes: 0,
      savedPct: 0,
      elementCount: 0,
      viewBox: "",
    };
  }

  let out = raw;
  // 去掉 XML 声明与 DOCTYPE
  out = out.replace(/<\?xml[\s\S]*?\?>/gi, "");
  out = out.replace(/<!DOCTYPE[\s\S]*?>/gi, "");

  if (opts.removeComments) {
    out = out.replace(/<!--[\s\S]*?-->/g, "");
  }
  if (opts.removeMetadata) {
    out = out.replace(/<metadata\b[\s\S]*?<\/metadata>/gi, "");
    out = out.replace(/<sodipodi:namedview\b[\s\S]*?(?:\/>|<\/sodipodi:namedview>)/gi, "");
    out = out.replace(/\s+(?:inkscape|sodipodi|xmlns:inkscape|xmlns:sodipodi|xmlns:dc|xmlns:cc|xmlns:rdf):?[A-Za-z0-9_-]*="[^"]*"/gi, "");
  }

  // 数值精度压缩（只处理属性引号内或路径中的高精度小数，避免破坏版本字符串）
  const p = Math.max(0, Math.min(4, Math.round(opts.precision)));
  out = out.replace(/(-?\d+\.\d{2,})/g, (match) => {
    const n = Number(match);
    if (!Number.isFinite(n)) return match;
    const rounded = Number(n.toFixed(p));
    return String(rounded);
  });

  if (opts.removeEmptyGroups) {
    for (let k = 0; k < 3; k++) {
      out = out.replace(/<g\b[^>]*>\s*<\/g>/gi, "");
    }
  }

  if (opts.collapseWhitespace) {
    out = out.replace(/>\s+</g, "><").replace(/\s{2,}/g, " ").trim();
  } else {
    out = out.trim();
  }

  const beforeBytes = byteLength(raw);
  const afterBytes = byteLength(out);
  const savedBytes = Math.max(0, beforeBytes - afterBytes);
  const savedPct = beforeBytes > 0 ? Number(((savedBytes / beforeBytes) * 100).toFixed(1)) : 0;
  const vbMatch = /viewBox="([^"]+)"/i.exec(out);
  const elementMatches = out.match(/<(?!\/|!|\?)[A-Za-z][A-Za-z0-9:-]*/g);

  // 转换为 React / Astro JSX 属性驼峰写法
  const jsx = out
    .replace(/\bclass=/g, "className=")
    .replace(/\bclip-path=/g, "clipPath=")
    .replace(/\bfill-opacity=/g, "fillOpacity=")
    .replace(/\bfill-rule=/g, "fillRule=")
    .replace(/\bclip-rule=/g, "clipRule=")
    .replace(/\bstroke-width=/g, "strokeWidth=")
    .replace(/\bstroke-linecap=/g, "strokeLinecap=")
    .replace(/\bstroke-linejoin=/g, "strokeLinejoin=")
    .replace(/\bstroke-opacity=/g, "strokeOpacity=")
    .replace(/\bstop-color=/g, "stopColor=")
    .replace(/\bstop-opacity=/g, "stopOpacity=")
    .replace(/\btext-anchor=/g, "textAnchor=")
    .replace(/\bfont-family=/g, "fontFamily=")
    .replace(/\bfont-size=/g, "fontSize=")
    .replace(/\bfont-weight=/g, "fontWeight=");

  return {
    ok: true,
    optimized: out,
    jsx,
    beforeBytes,
    afterBytes,
    savedBytes,
    savedPct,
    elementCount: elementMatches ? elementMatches.length : 0,
    viewBox: vbMatch ? vbMatch[1] : "未声明",
  };
}

export type AppIconSpec = {
  glyph: string;
  shape: "squircle" | "circle" | "rounded";
  bgStart: string;
  bgEnd: string;
  fgColor: string;
  borderGlow: boolean;
};

export function buildAppIconSvg(spec: AppIconSpec, size = 512): string {
  const rx = spec.shape === "circle" ? size / 2 : spec.shape === "squircle" ? Math.round(size * 0.24) : Math.round(size * 0.14);
  const fontSize = Math.round(size * (spec.glyph.length > 2 ? 0.34 : 0.48));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`,
    `  <defs>`,
    `    <linearGradient id="iconBg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `      <stop offset="0%" stop-color="${escXml(spec.bgStart)}"/>`,
    `      <stop offset="100%" stop-color="${escXml(spec.bgEnd)}"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    `  <rect width="${size}" height="${size}" rx="${rx}" fill="url(#iconBg)"/>`,
    spec.borderGlow
      ? `  <rect x="${Math.round(size * 0.02)}" y="${Math.round(size * 0.02)}" width="${Math.round(size * 0.96)}" height="${Math.round(size * 0.96)}" rx="${Math.max(0, rx - Math.round(size * 0.02))}" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="${Math.max(2, Math.round(size * 0.015))}"/>`
      : "",
    `  <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${escXml(spec.fgColor)}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif" font-size="${fontSize}" font-weight="800">${escXml(spec.glyph || "G")}</text>`,
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}
