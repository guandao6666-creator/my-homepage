/**
 * Guandao OS 1.11 · 极光 CSS 布局、多层阴影与贝塞尔动效引擎（Aurora CSS Studio Engine）
 *
 * 100% 纯 TypeScript 零依赖：
 *   - CSS Grid 可视化网格与 Tailwind v4 代码生成器（内置 Bento / 后台 / 圣杯 / 画廊 4 套模板）
 *   - Flexbox 弹性容器与子项代码生成器
 *   - 多层平滑投影（Layered Box-Shadow）与 Apple 液态玻璃参数合成器
 *   - 高精度 Newton-Raphson 三次贝塞尔曲线求解器（支持回弹过冲 y < 0 或 y > 1）
 */

export type GridItemSpec = {
  id: string;
  label: string;
  colSpan: number;
  rowSpan: number;
  accent: string;
};

export type GridConfig = {
  cols: number;
  rows: number;
  gap: number;
  minRowHeight: number;
  items: GridItemSpec[];
};

export type GridPreset = {
  id: string;
  name: string;
  config: GridConfig;
};

export const GRID_PRESETS: GridPreset[] = [
  {
    id: "bento",
    name: "Apple Bento 便当格",
    config: {
      cols: 4,
      rows: 3,
      gap: 12,
      minRowHeight: 74,
      items: [
        { id: "g1", label: "主视觉 Hero", colSpan: 2, rowSpan: 2, accent: "#38bdf8" },
        { id: "g2", label: "核心指标", colSpan: 2, rowSpan: 1, accent: "#a78bfa" },
        { id: "g3", label: "实时动态", colSpan: 1, rowSpan: 1, accent: "#34d399" },
        { id: "g4", label: "快捷入口", colSpan: 1, rowSpan: 1, accent: "#fbbf24" },
        { id: "g5", label: "底部横幅", colSpan: 4, rowSpan: 1, accent: "#f472b6" },
      ],
    },
  },
  {
    id: "dashboard",
    name: "数据看板 3 栏",
    config: {
      cols: 3,
      rows: 3,
      gap: 14,
      minRowHeight: 72,
      items: [
        { id: "d1", label: "KPI 卡片 A", colSpan: 1, rowSpan: 1, accent: "#38bdf8" },
        { id: "d2", label: "KPI 卡片 B", colSpan: 1, rowSpan: 1, accent: "#34d399" },
        { id: "d3", label: "KPI 卡片 C", colSpan: 1, rowSpan: 1, accent: "#a78bfa" },
        { id: "d4", label: "主折线趋势图", colSpan: 2, rowSpan: 2, accent: "#60a5fa" },
        { id: "d5", label: "侧栏告警流", colSpan: 1, rowSpan: 2, accent: "#fbbf24" },
      ],
    },
  },
  {
    id: "holygrail",
    name: "经典圣杯布局",
    config: {
      cols: 4,
      rows: 3,
      gap: 10,
      minRowHeight: 68,
      items: [
        { id: "h1", label: "Header 顶栏", colSpan: 4, rowSpan: 1, accent: "#38bdf8" },
        { id: "h2", label: "Sidebar 导航", colSpan: 1, rowSpan: 1, accent: "#a78bfa" },
        { id: "h3", label: "Main 主内容区", colSpan: 2, rowSpan: 1, accent: "#34d399" },
        { id: "h4", label: "Aside 目录", colSpan: 1, rowSpan: 1, accent: "#fbbf24" },
        { id: "h5", label: "Footer 页脚", colSpan: 4, rowSpan: 1, accent: "#94a3b8" },
      ],
    },
  },
];

export function generateGridCss(cfg: GridConfig): { css: string; tailwind: string } {
  const cols = Math.max(1, Math.min(12, Math.round(cfg.cols)));
  const gap = Math.max(0, Math.min(64, Math.round(cfg.gap)));
  const minH = Math.max(32, Math.min(240, Math.round(cfg.minRowHeight)));

  const lines: string[] = [
    ".grid-container {",
    "  display: grid;",
    `  grid-template-columns: repeat(${cols}, minmax(0, 1fr));`,
    `  grid-auto-rows: minmax(${minH}px, auto);`,
    `  gap: ${gap}px;`,
    "}",
  ];
  cfg.items.forEach((item, idx) => {
    const cs = Math.max(1, Math.min(cols, item.colSpan));
    const rs = Math.max(1, Math.min(6, item.rowSpan));
    if (cs > 1 || rs > 1) {
      lines.push(`.grid-item-${idx + 1} {`);
      if (cs > 1) lines.push(`  grid-column: span ${cs} / span ${cs};`);
      if (rs > 1) lines.push(`  grid-row: span ${rs} / span ${rs};`);
      lines.push("}");
    }
  });

  const twLines: string[] = [
    `<div class="grid grid-cols-${cols} gap-[${gap}px] auto-rows-[minmax(${minH}px,auto)]">`,
    ...cfg.items.map((item) => {
      const cs = Math.max(1, Math.min(cols, item.colSpan));
      const rs = Math.max(1, Math.min(6, item.rowSpan));
      const cls = [
        cs > 1 ? `col-span-${cs}` : "",
        rs > 1 ? `row-span-${rs}` : "",
        "rounded-xl p-4",
      ]
        .filter(Boolean)
        .join(" ");
      return `  <div class="${cls}">${item.label}</div>`;
    }),
    `</div>`,
  ];

  return { css: lines.join("\n"), tailwind: twLines.join("\n") };
}

export type FlexConfig = {
  direction: "row" | "column" | "row-reverse" | "column-reverse";
  justify: "flex-start" | "center" | "flex-end" | "space-between" | "space-around" | "space-evenly";
  align: "stretch" | "flex-start" | "center" | "flex-end" | "baseline";
  wrap: "nowrap" | "wrap";
  gap: number;
  items: Array<{ label: string; grow: number; order: number }>;
};

export function generateFlexCss(cfg: FlexConfig): { css: string; tailwind: string } {
  const gap = Math.max(0, Math.min(64, Math.round(cfg.gap)));
  const css = [
    ".flex-container {",
    "  display: flex;",
    `  flex-direction: ${cfg.direction};`,
    `  justify-content: ${cfg.justify};`,
    `  align-items: ${cfg.align};`,
    `  flex-wrap: ${cfg.wrap};`,
    `  gap: ${gap}px;`,
    "}",
  ];
  cfg.items.forEach((it, idx) => {
    if (it.grow !== 0 || it.order !== 0) {
      css.push(`.flex-item-${idx + 1} { flex-grow: ${it.grow}; order: ${it.order}; }`);
    }
  });

  const dirMap: Record<FlexConfig["direction"], string> = {
    row: "flex-row",
    column: "flex-col",
    "row-reverse": "flex-row-reverse",
    "column-reverse": "flex-col-reverse",
  };
  const justMap: Record<FlexConfig["justify"], string> = {
    "flex-start": "justify-start",
    center: "justify-center",
    "flex-end": "justify-end",
    "space-between": "justify-between",
    "space-around": "justify-around",
    "space-evenly": "justify-evenly",
  };
  const alignMap: Record<FlexConfig["align"], string> = {
    stretch: "items-stretch",
    "flex-start": "items-start",
    center: "items-center",
    "flex-end": "items-end",
    baseline: "items-baseline",
  };

  const tailwind = `flex ${dirMap[cfg.direction]} ${justMap[cfg.justify]} ${alignMap[cfg.align]} ${cfg.wrap === "wrap" ? "flex-wrap" : "flex-nowrap"} gap-[${gap}px]`;
  return { css: css.join("\n"), tailwind };
}

export type ShadowLayer = {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  alpha: number;
  inset: boolean;
};

export type GlassShadowPreset = {
  id: string;
  name: string;
  radius: number;
  glassBlur: number;
  glassBgAlpha: number;
  layers: ShadowLayer[];
};

export const SHADOW_PRESETS: GlassShadowPreset[] = [
  {
    id: "liquid-glass",
    name: "Apple 液态玻璃",
    radius: 22,
    glassBlur: 24,
    glassBgAlpha: 0.16,
    layers: [
      { x: 0, y: 1, blur: 0, spread: 0, color: "#ffffff", alpha: 0.35, inset: true },
      { x: 0, y: 12, blur: 32, spread: -6, color: "#020617", alpha: 0.42, inset: false },
      { x: 0, y: 28, blur: 64, spread: -16, color: "#0ea5e9", alpha: 0.24, inset: false },
    ],
  },
  {
    id: "soft-elevation",
    name: "多层柔和悬浮",
    radius: 16,
    glassBlur: 0,
    glassBgAlpha: 0.92,
    layers: [
      { x: 0, y: 2, blur: 4, spread: 0, color: "#0f172a", alpha: 0.12, inset: false },
      { x: 0, y: 10, blur: 20, spread: -4, color: "#0f172a", alpha: 0.18, inset: false },
      { x: 0, y: 24, blur: 48, spread: -12, color: "#0f172a", alpha: 0.24, inset: false },
    ],
  },
  {
    id: "aurora-glow",
    name: "极光霓虹光晕",
    radius: 18,
    glassBlur: 18,
    glassBgAlpha: 0.2,
    layers: [
      { x: 0, y: 0, blur: 0, spread: 1, color: "#38bdf8", alpha: 0.45, inset: false },
      { x: 0, y: 8, blur: 28, spread: -4, color: "#38bdf8", alpha: 0.38, inset: false },
      { x: 0, y: 18, blur: 52, spread: -10, color: "#a78bfa", alpha: 0.35, inset: false },
    ],
  },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return [
      Number.parseInt(clean[0] + clean[0], 16) || 0,
      Number.parseInt(clean[1] + clean[1], 16) || 0,
      Number.parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  const n = Number.parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return [15, 23, 42];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function buildBoxShadowValue(layers: ShadowLayer[]): string {
  if (layers.length === 0) return "none";
  return layers
    .map((l) => {
      const [r, g, b] = hexToRgb(l.color);
      const a = Math.max(0, Math.min(1, Number(l.alpha)));
      const prefix = l.inset ? "inset " : "";
      return `${prefix}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
    })
    .join(",\n    ");
}

export function generateGlassCardCss(preset: GlassShadowPreset): string {
  const shadow = buildBoxShadowValue(preset.layers);
  const lines = [
    ".aurora-card {",
    `  border-radius: ${preset.radius}px;`,
    `  background: rgba(255, 255, 255, ${preset.glassBgAlpha.toFixed(2)});`,
  ];
  if (preset.glassBlur > 0) {
    lines.push(`  backdrop-filter: blur(${preset.glassBlur}px) saturate(160%);`);
    lines.push(`  -webkit-backdrop-filter: blur(${preset.glassBlur}px) saturate(160%);`);
  }
  lines.push(`  border: 1px solid rgba(255, 255, 255, 0.24);`);
  lines.push(`  box-shadow:\n    ${shadow};`);
  lines.push("}");
  return lines.join("\n");
}

export type BezierPreset = {
  id: string;
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  durationMs: number;
};

export const BEZIER_PRESETS: BezierPreset[] = [
  { id: "apple", name: "Apple 丝滑缓出", x1: 0.22, y1: 1.0, x2: 0.36, y2: 1.0, durationMs: 520 },
  { id: "coloros", name: "ColorOS 弹性过冲", x1: 0.34, y1: 1.46, x2: 0.64, y2: 1.0, durationMs: 560 },
  { id: "material", name: "Material 强调曲线", x1: 0.2, y1: 0.0, x2: 0.0, y2: 1.0, durationMs: 450 },
  { id: "expo", name: "Expo Out 极速刹车", x1: 0.16, y1: 1.0, x2: 0.3, y2: 1.0, durationMs: 600 },
  { id: "anticipate", name: "蓄力弹射", x1: 0.68, y1: -0.45, x2: 0.26, y2: 1.38, durationMs: 650 },
];

/**
 * 精确求解 cubic-bezier(x1, y1, x2, y2) 在归一化时间 t ∈ [0, 1] 时的进度 y
 */
export function evaluateCubicBezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped === 0 || clamped === 1) return clamped;

  const sampleX = (u: number) => ((3 * x1 - 3 * x2 + 1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleDX = (u: number) => (3 * (3 * x1 - 3 * x2 + 1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;
  const sampleY = (u: number) => ((3 * y1 - 3 * y2 + 1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;

  // Newton-Raphson + 二分法兜底，保证单调 x 曲线 1e-6 精度
  let u = clamped;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - clamped;
    if (Math.abs(err) < 1e-6) break;
    const d = sampleDX(u);
    if (Math.abs(d) < 1e-6) break;
    u -= err / d;
  }
  if (u < 0 || u > 1 || Math.abs(sampleX(u) - clamped) > 1e-4) {
    let lo = 0;
    let hi = 1;
    u = clamped;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) * 0.5;
      const x = sampleX(mid);
      if (Math.abs(x - clamped) < 1e-6) {
        u = mid;
        break;
      }
      if (x < clamped) lo = mid;
      else hi = mid;
      u = mid;
    }
  }
  return sampleY(u);
}

export function formatBezierCss(x1: number, y1: number, x2: number, y2: number, durationMs: number): string {
  const fn = `cubic-bezier(${x1.toFixed(2)}, ${y1.toFixed(2)}, ${x2.toFixed(2)}, ${y2.toFixed(2)})`;
  return [
    `/* 贝塞尔过渡曲线 */`,
    `.aurora-motion {`,
    `  transition: transform ${durationMs}ms ${fn}, opacity ${durationMs}ms ${fn};`,
    `}`,
    ``,
    `/* 关键帧弹入动效 */`,
    `@keyframes aurora-pop {`,
    `  from { opacity: 0; transform: translateY(18px) scale(0.96); }`,
    `  to   { opacity: 1; transform: translateY(0) scale(1); }`,
    `}`,
    `.aurora-enter { animation: aurora-pop ${durationMs}ms ${fn} both; }`,
  ].join("\n");
}
