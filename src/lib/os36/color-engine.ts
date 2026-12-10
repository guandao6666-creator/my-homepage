/**
 * Guandao OS 1.7 · 感知色彩科学与设计令牌引擎（纯函数、零依赖）
 *
 * 实现：
 * - sRGB ↔ Linear RGB ↔ OKLab / OKLCH（Björn Ottosson 标准矩阵）
 * - WCAG 2.1 相对亮度与对比度 + APCA 感知对比度（Lc）
 * - OKLCH 亮度二分查找自动修复无障碍前景色（AA 4.5:1 / AAA 7:1）
 * - 11 级设计系统色阶（50..950）与 5 种感知色相和谐方案
 * - 色觉障碍矩阵模拟（红盲 / 绿盲 / 蓝盲 / 全色盲）
 * - CSS Variables / Tailwind v4 @theme / W3C DTCG JSON 导出
 */

export interface RgbColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface HslColor {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export interface OklchColor {
  l: number; // 0..1
  c: number; // 0..0.4
  h: number; // 0..360
}

export type VisionMode = "normal" | "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia";

export interface ShadeStep {
  step: number;
  hex: string;
  oklch: OklchColor;
  onText: "#0f172a" | "#ffffff";
  contrastOnWhite: number;
  contrastOnDark: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function parseHexColor(raw: string): RgbColor | null {
  const s = String(raw || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return {
      r: parseInt(s[0] + s[0], 16),
      g: parseInt(s[1] + s[1], 16),
      b: parseInt(s[2] + s[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16),
    };
  }
  return null;
}

export function rgbToHex(rgb: RgbColor): string {
  const ch = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${ch(rgb.r)}${ch(rgb.g)}${ch(rgb.b)}`;
}

function srgbToLinear(c255: number): number {
  const c = clamp(c255 / 255, 0, 1);
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(lin: number): number {
  const c = clamp(lin, 0, 1);
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return clamp(Math.round(v * 255), 0, 255);
}

export function rgbToHsl(rgb: RgbColor): HslColor {
  const r = clamp(rgb.r / 255, 0, 1);
  const g = clamp(rgb.g / 255, 0, 1);
  const b = clamp(rgb.b / 255, 0, 1);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return {
    h: Math.round(h * 10) / 10,
    s: Math.round(s * 1000) / 10,
    l: Math.round(l * 1000) / 10,
  };
}

/** sRGB → OKLCH（感知均匀色彩空间） */
export function rgbToOklch(rgb: RgbColor): OklchColor {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bLab = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.sqrt(a * a + bLab * bLab);
  let H = (Math.atan2(bLab, a) * 180) / Math.PI;
  if (H < 0) H += 360;

  return {
    l: clamp(Number(L.toFixed(4)), 0, 1),
    c: Math.max(0, Number(C.toFixed(4))),
    h: C < 0.0002 ? 0 : Number(H.toFixed(2)),
  };
}

function oklchToLinearRgbRaw(ok: OklchColor): [number, number, number] {
  const rad = (ok.h * Math.PI) / 180;
  const a = ok.c * Math.cos(rad);
  const b = ok.c * Math.sin(rad);

  const l_ = ok.l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = ok.l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = ok.l - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [r, g, bl];
}

function inSrgbGamut([r, g, b]: [number, number, number]): boolean {
  const eps = 1e-4;
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

/** OKLCH → sRGB（超出色域时沿彩度二分压缩至 sRGB 边界，保持亮度与色相稳定） */
export function oklchToRgb(ok: OklchColor): RgbColor {
  const L = clamp(ok.l, 0, 1);
  const H = ((ok.h % 360) + 360) % 360;
  let C = Math.max(0, ok.c);
  let raw = oklchToLinearRgbRaw({ l: L, c: C, h: H });
  if (!inSrgbGamut(raw) && C > 0) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      const test = oklchToLinearRgbRaw({ l: L, c: mid, h: H });
      if (inSrgbGamut(test)) lo = mid;
      else hi = mid;
    }
    raw = oklchToLinearRgbRaw({ l: L, c: lo, h: H });
  }
  return {
    r: linearToSrgb(raw[0]),
    g: linearToSrgb(raw[1]),
    b: linearToSrgb(raw[2]),
  };
}

/** WCAG 2.1 相对亮度 */
export function relativeLuminance(rgb: RgbColor): number {
  return 0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
}

/** WCAG 2.1 对比度（1.0 .. 21.0） */
export function wcagContrastRatio(a: RgbColor, b: RgbColor): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function evaluateWcag(ratio: number) {
  return {
    aaLarge: ratio >= 3,
    aaNormal: ratio >= 4.5,
    aaaLarge: ratio >= 4.5,
    aaaNormal: ratio >= 7,
    grade: ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA Large" : "Fail",
  };
}

/** APCA (WCAG 3 草案) 感知亮度对比度 Lc（约 -108 .. +106，绝对值 >= 60 适合正文） */
export function apcaContrast(textRgb: RgbColor, bgRgb: RgbColor): number {
  const yOf = (c: RgbColor) =>
    0.2126729 * Math.pow(clamp(c.r / 255, 0, 1), 2.4) +
    0.7151522 * Math.pow(clamp(c.g / 255, 0, 1), 2.4) +
    0.072175 * Math.pow(clamp(c.b / 255, 0, 1), 2.4);

  let yTxt = yOf(textRgb);
  let yBg = yOf(bgRgb);
  if (yTxt < 0.022) yTxt += Math.pow(0.022 - yTxt, 1.414);
  if (yBg < 0.022) yBg += Math.pow(0.022 - yBg, 1.414);

  if (Math.abs(yBg - yTxt) < 0.0005) return 0;
  let sapc = 0;
  let out = 0;
  if (yBg > yTxt) {
    sapc = (Math.pow(yBg, 0.56) - Math.pow(yTxt, 0.57)) * 1.14;
    out = sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  } else {
    sapc = (Math.pow(yBg, 0.65) - Math.pow(yTxt, 0.62)) * 1.14;
    out = sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
  }
  return Number(out.toFixed(1));
}

/** 在 OKLCH 空间内寻找最接近原前景色且满足目标对比度的可访问色 */
export function suggestAccessibleColor(fg: RgbColor, bg: RgbColor, targetRatio = 4.5): RgbColor {
  if (wcagContrastRatio(fg, bg) >= targetRatio) return fg;
  const ok = rgbToOklch(fg);
  const bgLum = relativeLuminance(bg);

  const searchDir = (towardWhite: boolean): RgbColor | null => {
    let lo = towardWhite ? ok.l : 0;
    let hi = towardWhite ? 1 : ok.l;
    let best: RgbColor | null = null;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const cand = oklchToRgb({ l: mid, c: ok.c, h: ok.h });
      const ratio = wcagContrastRatio(cand, bg);
      if (ratio >= targetRatio) {
        best = cand;
        if (towardWhite) hi = mid;
        else lo = mid;
      } else {
        if (towardWhite) lo = mid;
        else hi = mid;
      }
    }
    return best;
  };

  const primary = bgLum > 0.35 ? searchDir(false) : searchDir(true);
  if (primary) return primary;
  const secondary = bgLum > 0.35 ? searchDir(true) : searchDir(false);
  return secondary ?? (bgLum > 0.35 ? { r: 15, g: 23, b: 42 } : { r: 255, g: 255, b: 255 });
}

const SHADE_TARGETS: Array<{ step: number; l: number; chromaFactor: number }> = [
  { step: 50, l: 0.97, chromaFactor: 0.18 },
  { step: 100, l: 0.93, chromaFactor: 0.34 },
  { step: 200, l: 0.86, chromaFactor: 0.56 },
  { step: 300, l: 0.77, chromaFactor: 0.78 },
  { step: 400, l: 0.67, chromaFactor: 0.94 },
  { step: 500, l: 0.57, chromaFactor: 1.0 },
  { step: 600, l: 0.49, chromaFactor: 0.98 },
  { step: 700, l: 0.41, chromaFactor: 0.88 },
  { step: 800, l: 0.33, chromaFactor: 0.72 },
  { step: 900, l: 0.25, chromaFactor: 0.54 },
  { step: 950, l: 0.17, chromaFactor: 0.38 },
];

/** 基于 OKLCH 感知均匀亮度曲线生成 11 级设计系统色阶（50..950） */
export function generateShadeScale(hex: string): ShadeStep[] {
  const baseRgb = parseHexColor(hex) ?? { r: 59, g: 130, b: 246 };
  const baseOk = rgbToOklch(baseRgb);
  const white: RgbColor = { r: 255, g: 255, b: 255 };
  const dark: RgbColor = { r: 15, g: 23, b: 42 };

  return SHADE_TARGETS.map((t) => {
    const targetOk: OklchColor = {
      l: t.l,
      c: Number((baseOk.c * t.chromaFactor).toFixed(4)),
      h: baseOk.h,
    };
    const rgb = oklchToRgb(targetOk);
    const outHex = rgbToHex(rgb);
    const cw = wcagContrastRatio(rgb, white);
    const cd = wcagContrastRatio(rgb, dark);
    return {
      step: t.step,
      hex: outHex,
      oklch: rgbToOklch(rgb),
      onText: cd >= cw ? "#0f172a" : "#ffffff",
      contrastOnWhite: cw,
      contrastOnDark: cd,
    };
  });
}

export function generateHarmonies(hex: string): Array<{ id: string; label: string; colors: string[] }> {
  const baseRgb = parseHexColor(hex) ?? { r: 59, g: 130, b: 246 };
  const ok = rgbToOklch(baseRgb);
  const shift = (deg: number, dl = 0) =>
    rgbToHex(oklchToRgb({ l: clamp(ok.l + dl, 0.15, 0.92), c: ok.c, h: (ok.h + deg + 360) % 360 }));

  return [
    { id: "comp", label: "互补色 (Complementary)", colors: [rgbToHex(baseRgb), shift(180)] },
    { id: "analog", label: "类似色 (Analogous)", colors: [shift(-30), rgbToHex(baseRgb), shift(30)] },
    { id: "triad", label: "三等分 (Triadic)", colors: [rgbToHex(baseRgb), shift(120), shift(240)] },
    { id: "split", label: "分裂互补 (Split-Comp)", colors: [rgbToHex(baseRgb), shift(150), shift(210)] },
    { id: "tetrad", label: "四色矩形 (Tetradic)", colors: [rgbToHex(baseRgb), shift(90), shift(180), shift(270)] },
  ];
}

/** 线性 RGB 色觉障碍模拟矩阵（Machado 2009 严重度 1.0 近似矩阵） */
const VISION_MATRICES: Record<Exclude<VisionMode, "normal">, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
};

export function simulateColorVision(rgb: RgbColor, mode: VisionMode): RgbColor {
  if (mode === "normal") return { ...rgb };
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const m = VISION_MATRICES[mode];
  return {
    r: linearToSrgb(m[0] * r + m[1] * g + m[2] * b),
    g: linearToSrgb(m[3] * r + m[4] * g + m[5] * b),
    b: linearToSrgb(m[6] * r + m[7] * g + m[8] * b),
  };
}

function cleanTokenName(raw: string): string {
  return (
    String(raw || "brand")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "brand"
  );
}

export function exportCssVariables(name: string, scale: ShadeStep[]): string {
  const token = cleanTokenName(name);
  const lines = [":root {"];
  for (const s of scale) {
    lines.push(`  --${token}-${s.step}: ${s.hex}; /* oklch(${s.oklch.l} ${s.oklch.c} ${s.oklch.h}) */`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function exportTailwindV4Theme(name: string, scale: ShadeStep[]): string {
  const token = cleanTokenName(name);
  const lines = ["@theme {"];
  for (const s of scale) {
    lines.push(`  --color-${token}-${s.step}: oklch(${s.oklch.l} ${s.oklch.c} ${s.oklch.h}); /* ${s.hex} */`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function exportDtcgJson(name: string, scale: ShadeStep[]): string {
  const token = cleanTokenName(name);
  const group: Record<string, { $type: "color"; $value: string }> = {};
  for (const s of scale) {
    group[String(s.step)] = { $type: "color", $value: s.hex };
  }
  return JSON.stringify({ [token]: group }, null, 2);
}
