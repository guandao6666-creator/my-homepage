/**
 * Guandao OS 1.5 · Aurora Chart Studio（极光数据图表工坊）
 *
 * 100% 本地离线、零 innerHTML 的矢量数据可视化与图表导出工具：
 * - 4 种图表模式：柱状图（Bar）/ 折线面积图（Area）/ 环形占比图（Donut）/ 雷达能力图（Radar）
 * - 4 套极光配色方案 + 4 套真实场景模板（骑行里程 / 学习分布 / 技能雷达 / 月度消费）
 * - 左侧实时表格增删改，右侧即时渲染高质感 SVG 矢量图表
 * - 支持一键导出独立 SVG、2x 高清 PNG 图片与 CSV 表格数据
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export type ChartKind = "bar" | "area" | "donut" | "radar";
export type PaletteId = "aurora" | "sunset" | "emerald" | "nebula";

export interface ChartRow {
  label: string;
  value: number;
}

export interface ChartConfig {
  version: 1;
  title: string;
  unit: string;
  kind: ChartKind;
  palette: PaletteId;
  rows: ChartRow[];
}

export const CHART_STORAGE_KEY = "guandao.os34.charts.v1";

export const CHART_PALETTES: Record<PaletteId, { label: string; colors: string[] }> = {
  aurora: { label: "极光蓝紫", colors: ["#38bdf8", "#818cf8", "#c084fc", "#f472b6", "#34d399", "#fbbf24"] },
  sunset: { label: "日落琥珀", colors: ["#fb7185", "#fb923c", "#fbbf24", "#fde047", "#f472b6", "#a78bfa"] },
  emerald: { label: "森海碧翠", colors: ["#34d399", "#2dd4bf", "#38bdf8", "#60a5fa", "#a3e635", "#fbbf24"] },
  nebula: { label: "赛博霓虹", colors: ["#22d3ee", "#e879f9", "#f43f5e", "#a855f7", "#38bdf8", "#fb923c"] },
};

export const CHART_TEMPLATES: Record<string, { label: string; config: ChartConfig }> = {
  cycling: {
    label: "🚴 月度骑行里程",
    config: {
      version: 1,
      title: "2026 月度骑行里程",
      unit: "km",
      kind: "area",
      palette: "aurora",
      rows: [
        { label: "7月", value: 145 },
        { label: "8月", value: 210 },
        { label: "9月", value: 268 },
        { label: "10月", value: 312 },
        { label: "11月", value: 196 },
        { label: "12月", value: 240 },
      ],
    },
  },
  skills: {
    label: "⚡ 全栈能力雷达",
    config: {
      version: 1,
      title: "个人全栈能力雷达",
      unit: "分",
      kind: "radar",
      palette: "nebula",
      rows: [
        { label: "前端动效", value: 92 },
        { label: "后端架构", value: 86 },
        { label: "边缘计算", value: 88 },
        { label: "产品设计", value: 90 },
        { label: "安全工程", value: 84 },
        { label: "内容写作", value: 82 },
      ],
    },
  },
  study: {
    label: "📚 每周时间分配",
    config: {
      version: 1,
      title: "每周核心投入分布",
      unit: "小时",
      kind: "donut",
      palette: "emerald",
      rows: [
        { label: "编码开发", value: 18 },
        { label: "专业课程", value: 14 },
        { label: "阅读写作", value: 7 },
        { label: "户外运动", value: 6 },
        { label: "音乐放松", value: 5 },
      ],
    },
  },
  budget: {
    label: "💳 月度消费结构",
    config: {
      version: 1,
      title: "本月分类消费对比",
      unit: "元",
      kind: "bar",
      palette: "sunset",
      rows: [
        { label: "餐饮", value: 860 },
        { label: "数码", value: 520 },
        { label: "交通", value: 210 },
        { label: "学习", value: 340 },
        { label: "娱乐", value: 290 },
      ],
    },
  },
};

/** 解析两列 CSV 文本（label,value）为图表数据行。 */
export function parseCsvRows(csvText: string): ChartRow[] {
  const rows: ChartRow[] = [];
  for (const rawLine of String(csvText || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/[,，\t]/).map((s) => s.trim());
    if (parts.length < 2) continue;
    const val = Number(parts[1]);
    if (!Number.isFinite(val)) continue;
    rows.push({ label: parts[0].slice(0, 20) || `项 ${rows.length + 1}`, value: Math.max(0, val) });
    if (rows.length >= 12) break;
  }
  return rows;
}

export function toCsvText(rows: ChartRow[]): string {
  return `名称,数值\n${rows.map((r) => `${r.label.replace(/,/g, " ")},${r.value}`).join("\n")}\n`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 生成独立可导出的高质感 SVG 字符串（纯函数，便于单测与 SVG/PNG 导出）。 */
export function buildChartSvg(cfg: ChartConfig, W = 560, H = 360): string {
  const colors = CHART_PALETTES[cfg.palette]?.colors || CHART_PALETTES.aurora.colors;
  const rows = cfg.rows.length ? cfg.rows : [{ label: "暂无数据", value: 1 }];
  const maxVal = Math.max(1, ...rows.map((r) => Math.max(0, r.value)));
  const unit = cfg.unit ? ` ${escapeXml(cfg.unit)}` : "";
  const titleSvg = `<text x="28" y="36" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="16" font-weight="700">${escapeXml(cfg.title || "未命名图表")}</text>`;

  let body = "";
  if (cfg.kind === "bar" || cfg.kind === "area") {
    const padL = 52;
    const padR = 26;
    const padT = 62;
    const padB = 48;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // 水平参考网格线
    for (let g = 0; g <= 4; g += 1) {
      const gy = padT + (plotH * g) / 4;
      const gVal = Math.round(maxVal * (1 - g / 4));
      body += `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="4 4" />`;
      body += `<text x="${padL - 8}" y="${gy + 4}" text-anchor="end" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="10.5">${gVal}</text>`;
    }

    if (cfg.kind === "bar") {
      const slotW = plotW / rows.length;
      const barW = Math.min(46, slotW * 0.56);
      rows.forEach((r, i) => {
        const bh = Math.max(2, (Math.max(0, r.value) / maxVal) * plotH);
        const bx = padL + i * slotW + (slotW - barW) / 2;
        const by = padT + plotH - bh;
        const c = colors[i % colors.length];
        body += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="7" fill="${c}" fill-opacity="0.9" />`;
        body += `<text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${r.value}${unit}</text>`;
        body += `<text x="${(bx + barW / 2).toFixed(1)}" y="${H - 20}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="11">${escapeXml(r.label)}</text>`;
      });
    } else {
      const stepX = rows.length > 1 ? plotW / (rows.length - 1) : 0;
      const pts = rows.map((r, i) => {
        const x = rows.length > 1 ? padL + i * stepX : padL + plotW / 2;
        const y = padT + plotH - (Math.max(0, r.value) / maxVal) * plotH;
        return { x, y, r };
      });
      const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
      const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${padT + plotH} L ${pts[0].x.toFixed(1)} ${padT + plotH} Z`;
      body += `<defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colors[0]}" stop-opacity="0.45"/><stop offset="100%" stop-color="${colors[1]}" stop-opacity="0.02"/></linearGradient></defs>`;
      body += `<path d="${areaPath}" fill="url(#areaGrad)" />`;
      body += `<path d="${linePath}" fill="none" stroke="${colors[0]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`;
      pts.forEach((p, i) => {
        const c = colors[i % colors.length];
        body += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#0f172a" stroke="${c}" stroke-width="2.5" />`;
        body += `<text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${p.r.value}${unit}</text>`;
        body += `<text x="${p.x.toFixed(1)}" y="${H - 20}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="11">${escapeXml(p.r.label)}</text>`;
      });
    }
  } else if (cfg.kind === "donut") {
    const cx = 185;
    const cy = 200;
    const rOuter = 104;
    const rInner = 62;
    const total = Math.max(1, rows.reduce((s, r) => s + Math.max(0, r.value), 0));
    let angle = -Math.PI / 2;
    rows.forEach((row, i) => {
      const frac = Math.max(0, row.value) / total;
      const sweep = Math.max(0.01, frac * Math.PI * 2);
      const end = angle + sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = cx + Math.cos(angle) * rOuter;
      const y1 = cy + Math.sin(angle) * rOuter;
      const x2 = cx + Math.cos(end) * rOuter;
      const y2 = cy + Math.sin(end) * rOuter;
      const x3 = cx + Math.cos(end) * rInner;
      const y3 = cy + Math.sin(end) * rInner;
      const x4 = cx + Math.cos(angle) * rInner;
      const y4 = cy + Math.sin(angle) * rInner;
      const c = colors[i % colors.length];
      body += `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rInner} ${rInner} 0 ${large} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z" fill="${c}" />`;
      const ly = 96 + i * 28;
      const pct = Math.round(frac * 100);
      body += `<rect x="332" y="${ly - 10}" width="12" height="12" rx="3" fill="${c}" />`;
      body += `<text x="352" y="${ly}" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="12">${escapeXml(row.label)} · ${row.value}${unit} (${pct}%)</text>`;
      angle = end;
    });
    body += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="11">总计</text>`;
    body += `<text x="${cx}" y="${cy + 18}" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="17" font-weight="800">${total}${unit}</text>`;
  } else {
    // radar
    const cx = W / 2;
    const cy = 204;
    const rad = 110;
    const n = Math.max(3, rows.length);
    for (let ring = 1; ring <= 4; ring += 1) {
      const rr = (rad * ring) / 4;
      const pts = Array.from({ length: n }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
        return `${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`;
      }).join(" ");
      body += `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.2)" />`;
    }
    const polyPts: string[] = [];
    rows.forEach((row, i) => {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
      const xAxis = cx + Math.cos(a) * rad;
      const yAxis = cy + Math.sin(a) * rad;
      body += `<line x1="${cx}" y1="${cy}" x2="${xAxis.toFixed(1)}" y2="${yAxis.toFixed(1)}" stroke="rgba(148,163,184,0.22)" />`;
      const lx = cx + Math.cos(a) * (rad + 22);
      const ly = cy + Math.sin(a) * (rad + 18);
      body += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="11">${escapeXml(row.label)} (${row.value})</text>`;
      const vR = (Math.max(0, row.value) / maxVal) * rad;
      polyPts.push(`${(cx + Math.cos(a) * vR).toFixed(1)},${(cy + Math.sin(a) * vR).toFixed(1)}`);
    });
    body += `<polygon points="${polyPts.join(" ")}" fill="${colors[0]}" fill-opacity="0.32" stroke="${colors[0]}" stroke-width="2.4" />`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="100%" height="100%" rx="16" fill="#0f172a" />
    ${titleSvg}
    ${body}
  </svg>`;
}

function loadChartConfig(): ChartConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(CHART_STORAGE_KEY) || "null") as Partial<ChartConfig> | null;
    if (raw && Array.isArray(raw.rows) && raw.rows.length) {
      return {
        version: 1,
        title: String(raw.title || "我的图表"),
        unit: String(raw.unit || ""),
        kind: (["bar", "area", "donut", "radar"].includes(String(raw.kind)) ? raw.kind : "bar") as ChartKind,
        palette: (Object.prototype.hasOwnProperty.call(CHART_PALETTES, String(raw.palette)) ? raw.palette : "aurora") as PaletteId,
        rows: raw.rows.slice(0, 12).map((r) => ({ label: String(r.label || ""), value: Math.max(0, Number(r.value) || 0) })),
      };
    }
  } catch {
    // 忽略损坏数据
  }
  return structuredClone(CHART_TEMPLATES.cycling.config);
}

function saveChartConfig(cfg: ChartConfig): void {
  try {
    localStorage.setItem(CHART_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // 忽略配额异常
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountChartsApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let cfg = loadChartConfig();

  const wrap = el("div", { class: "os34-charts" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  // 顶部工具栏
  const top = el("div");
  top.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;";

  const kindGroup = el("div");
  kindGroup.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const kinds: Array<{ id: ChartKind; label: string }> = [
    { id: "bar", label: "📊 柱状图" },
    { id: "area", label: "📈 折线面积" },
    { id: "donut", label: "🍩 环形占比" },
    { id: "radar", label: "🕸️ 能力雷达" },
  ];
  const kindBtns = new Map<ChartKind, HTMLButtonElement>();
  const styleKinds = () => {
    for (const k of kinds) {
      const b = kindBtns.get(k.id);
      if (!b) continue;
      const active = cfg.kind === k.id;
      b.style.cssText = active
        ? "padding:5px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
        : "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
    }
  };
  for (const k of kinds) {
    const b = el("button", { type: "button" }, k.label);
    b.addEventListener("click", () => {
      cfg.kind = k.id;
      saveChartConfig(cfg);
      styleKinds();
      renderPreview();
    });
    kindBtns.set(k.id, b);
    kindGroup.append(b);
  }
  styleKinds();

  const rightTools = el("div");
  rightTools.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";

  const tplSel = el("select");
  tplSel.style.cssText =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
  tplSel.append(el("option", { value: "" }, "载入模板…"));
  for (const [id, t] of Object.entries(CHART_TEMPLATES)) {
    tplSel.append(el("option", { value: id }, t.label));
  }
  tplSel.addEventListener("change", () => {
    const t = CHART_TEMPLATES[tplSel.value];
    if (!t) return;
    cfg = structuredClone(t.config);
    saveChartConfig(cfg);
    syncControls();
    renderRows();
    renderPreview();
    ctx.toast(`已载入图表模板：${t.label}`);
    tplSel.value = "";
  });

  const palSel = el("select");
  palSel.style.cssText =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
  for (const [id, p] of Object.entries(CHART_PALETTES)) {
    const o = el("option", { value: id }, `配色：${p.label}`);
    if (id === cfg.palette) o.selected = true;
    palSel.append(o);
  }
  palSel.addEventListener("change", () => {
    cfg.palette = palSel.value as PaletteId;
    saveChartConfig(cfg);
    renderPreview();
  });

  const expSvgBtn = el("button", { type: "button" }, "导出 SVG");
  const expPngBtn = el("button", { type: "button" }, "导出 PNG");
  const expCsvBtn = el("button", { type: "button" }, "导出 CSV");
  for (const b of [expSvgBtn, expPngBtn, expCsvBtn]) {
    b.style.cssText =
      "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  }
  rightTools.append(tplSel, palSel, expSvgBtn, expPngBtn, expCsvBtn);
  top.append(kindGroup, rightTools);

  // 主体左右分栏
  const main = el("div");
  main.style.cssText = "flex:1;display:grid;grid-template-columns:minmax(220px,265px) 1fr;gap:12px;align-items:start;";

  const editorCol = el("div");
  editorCol.style.cssText =
    "display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:14px;background:rgba(15,23,42,.45);border:1px solid rgba(148,163,184,.2);";

  const titleInput = el("input", { type: "text", maxlength: "36", placeholder: "图表标题" });
  const unitInput = el("input", { type: "text", maxlength: "8", placeholder: "单位（如 km / 元）" });
  for (const inp of [titleInput, unitInput]) {
    inp.style.cssText =
      "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.6);color:inherit;font-size:12px;";
  }
  titleInput.addEventListener("input", () => {
    cfg.title = titleInput.value;
    saveChartConfig(cfg);
    renderPreview();
  });
  unitInput.addEventListener("input", () => {
    cfg.unit = unitInput.value;
    saveChartConfig(cfg);
    renderPreview();
  });

  const rowList = el("div");
  rowList.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:240px;overflow:auto;";

  const addRowBtn = el("button", { type: "button" }, "+ 添加数据项");
  addRowBtn.style.cssText =
    "padding:6px 10px;border-radius:8px;border:1px dashed rgba(56,189,248,.45);background:rgba(56,189,248,.1);color:inherit;font-size:12px;cursor:pointer;";
  addRowBtn.addEventListener("click", () => {
    if (cfg.rows.length >= 12) {
      ctx.toast("最多支持 12 项数据");
      return;
    }
    cfg.rows.push({ label: `项 ${cfg.rows.length + 1}`, value: 50 });
    saveChartConfig(cfg);
    renderRows();
    renderPreview();
  });

  editorCol.append(titleInput, unitInput, rowList, addRowBtn);

  // 右侧高分屏 Canvas 实时预览（同时支持一键导出 2x PNG，零 innerHTML / 零 URL 赋值）
  const previewCol = el("div");
  previewCol.style.cssText =
    "padding:10px;border-radius:14px;background:rgba(15,23,42,.35);border:1px solid rgba(148,163,184,.2);display:grid;place-items:center;";
  const previewCanvas = el("canvas", { width: "1120", height: "720" });
  previewCanvas.style.cssText = "width:100%;max-width:580px;aspect-ratio:14/9;border-radius:12px;display:block;";
  previewCol.append(previewCanvas);

  const renderPreview = () => {
    const c2d = previewCanvas.getContext("2d");
    if (!c2d) return;
    const W = 560;
    const H = 360;
    c2d.save();
    c2d.setTransform(2, 0, 0, 2, 0, 0);
    c2d.fillStyle = "#0f172a";
    c2d.fillRect(0, 0, W, H);

    const colors = CHART_PALETTES[cfg.palette]?.colors || CHART_PALETTES.aurora.colors;
    const rows = cfg.rows.length ? cfg.rows : [{ label: "暂无数据", value: 1 }];
    const maxVal = Math.max(1, ...rows.map((r) => Math.max(0, r.value)));
    const unit = cfg.unit ? ` ${cfg.unit}` : "";

    c2d.fillStyle = "#f8fafc";
    c2d.font = "700 16px system-ui, sans-serif";
    c2d.textAlign = "left";
    c2d.fillText(cfg.title || "未命名图表", 28, 36);

    if (cfg.kind === "bar" || cfg.kind === "area") {
      const padL = 52;
      const padR = 26;
      const padT = 62;
      const padB = 48;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;

      c2d.font = "11px system-ui, sans-serif";
      for (let g = 0; g <= 4; g += 1) {
        const gy = padT + (plotH * g) / 4;
        c2d.strokeStyle = "rgba(148,163,184,0.18)";
        c2d.setLineDash([4, 4]);
        c2d.beginPath();
        c2d.moveTo(padL, gy);
        c2d.lineTo(W - padR, gy);
        c2d.stroke();
        c2d.setLineDash([]);
        c2d.fillStyle = "#94a3b8";
        c2d.textAlign = "right";
        c2d.fillText(String(Math.round(maxVal * (1 - g / 4))), padL - 8, gy + 4);
      }

      if (cfg.kind === "bar") {
        const slotW = plotW / rows.length;
        const barW = Math.min(46, slotW * 0.56);
        rows.forEach((r, i) => {
          const bh = Math.max(2, (Math.max(0, r.value) / maxVal) * plotH);
          const bx = padL + i * slotW + (slotW - barW) / 2;
          const by = padT + plotH - bh;
          c2d.fillStyle = colors[i % colors.length];
          c2d.beginPath();
          c2d.roundRect(bx, by, barW, bh, 7);
          c2d.fill();
          c2d.fillStyle = "#e2e8f0";
          c2d.textAlign = "center";
          c2d.fillText(`${r.value}${unit}`, bx + barW / 2, by - 6);
          c2d.fillStyle = "#cbd5e1";
          c2d.fillText(r.label, bx + barW / 2, H - 20);
        });
      } else {
        const stepX = rows.length > 1 ? plotW / (rows.length - 1) : 0;
        const pts = rows.map((r, i) => ({
          x: rows.length > 1 ? padL + i * stepX : padL + plotW / 2,
          y: padT + plotH - (Math.max(0, r.value) / maxVal) * plotH,
          r,
        }));
        const grad = c2d.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, `${colors[0]}70`);
        grad.addColorStop(1, `${colors[1]}05`);
        c2d.fillStyle = grad;
        c2d.beginPath();
        pts.forEach((p, i) => (i === 0 ? c2d.moveTo(p.x, p.y) : c2d.lineTo(p.x, p.y)));
        c2d.lineTo(pts[pts.length - 1].x, padT + plotH);
        c2d.lineTo(pts[0].x, padT + plotH);
        c2d.closePath();
        c2d.fill();

        c2d.strokeStyle = colors[0];
        c2d.lineWidth = 3;
        c2d.beginPath();
        pts.forEach((p, i) => (i === 0 ? c2d.moveTo(p.x, p.y) : c2d.lineTo(p.x, p.y)));
        c2d.stroke();

        pts.forEach((p, i) => {
          c2d.fillStyle = "#0f172a";
          c2d.strokeStyle = colors[i % colors.length];
          c2d.lineWidth = 2.5;
          c2d.beginPath();
          c2d.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
          c2d.fill();
          c2d.stroke();
          c2d.fillStyle = "#e2e8f0";
          c2d.textAlign = "center";
          c2d.fillText(`${p.r.value}${unit}`, p.x, p.y - 10);
          c2d.fillStyle = "#cbd5e1";
          c2d.fillText(p.r.label, p.x, H - 20);
        });
      }
    } else if (cfg.kind === "donut") {
      const cx = 185;
      const cy = 200;
      const rOuter = 104;
      const rInner = 62;
      const total = Math.max(1, rows.reduce((s, r) => s + Math.max(0, r.value), 0));
      let angle = -Math.PI / 2;
      rows.forEach((row, i) => {
        const frac = Math.max(0, row.value) / total;
        const end = angle + Math.max(0.01, frac * Math.PI * 2);
        const c = colors[i % colors.length];
        c2d.fillStyle = c;
        c2d.beginPath();
        c2d.arc(cx, cy, rOuter, angle, end);
        c2d.arc(cx, cy, rInner, end, angle, true);
        c2d.closePath();
        c2d.fill();

        const ly = 96 + i * 28;
        c2d.fillRect(332, ly - 10, 12, 12);
        c2d.fillStyle = "#e2e8f0";
        c2d.font = "12px system-ui, sans-serif";
        c2d.textAlign = "left";
        c2d.fillText(`${row.label} · ${row.value}${unit} (${Math.round(frac * 100)}%)`, 352, ly);
        angle = end;
      });
      c2d.fillStyle = "#94a3b8";
      c2d.font = "11px system-ui, sans-serif";
      c2d.textAlign = "center";
      c2d.fillText("总计", cx, cy - 4);
      c2d.fillStyle = "#f8fafc";
      c2d.font = "800 17px system-ui, sans-serif";
      c2d.fillText(`${total}${unit}`, cx, cy + 18);
    } else {
      const cx = W / 2;
      const cy = 204;
      const rad = 110;
      const n = Math.max(3, rows.length);
      for (let ring = 1; ring <= 4; ring += 1) {
        const rr = (rad * ring) / 4;
        c2d.strokeStyle = "rgba(148,163,184,0.22)";
        c2d.lineWidth = 1;
        c2d.beginPath();
        for (let i = 0; i < n; i += 1) {
          const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
          const x = cx + Math.cos(a) * rr;
          const y = cy + Math.sin(a) * rr;
          if (i === 0) c2d.moveTo(x, y);
          else c2d.lineTo(x, y);
        }
        c2d.closePath();
        c2d.stroke();
      }
      const pts: Array<[number, number]> = [];
      c2d.font = "11px system-ui, sans-serif";
      rows.forEach((row, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
        c2d.strokeStyle = "rgba(148,163,184,0.22)";
        c2d.beginPath();
        c2d.moveTo(cx, cy);
        c2d.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        c2d.stroke();
        c2d.fillStyle = "#cbd5e1";
        c2d.textAlign = "center";
        c2d.fillText(`${row.label} (${row.value})`, cx + Math.cos(a) * (rad + 22), cy + Math.sin(a) * (rad + 18) + 4);
        const vR = (Math.max(0, row.value) / maxVal) * rad;
        pts.push([cx + Math.cos(a) * vR, cy + Math.sin(a) * vR]);
      });
      c2d.fillStyle = `${colors[0]}52`;
      c2d.strokeStyle = colors[0];
      c2d.lineWidth = 2.4;
      c2d.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? c2d.moveTo(x, y) : c2d.lineTo(x, y)));
      c2d.closePath();
      c2d.fill();
      c2d.stroke();
    }
    c2d.restore();
  };

  const syncControls = () => {
    titleInput.value = cfg.title;
    unitInput.value = cfg.unit;
    palSel.value = cfg.palette;
    styleKinds();
  };

  const renderRows = () => {
    rowList.replaceChildren();
    cfg.rows.forEach((row, idx) => {
      const line = el("div");
      line.style.cssText = "display:grid;grid-template-columns:1fr 72px 26px;gap:5px;align-items:center;";
      const lbl = el("input", { type: "text", maxlength: "16", value: row.label });
      const val = el("input", { type: "number", min: "0", step: "any", value: String(row.value) });
      for (const inp of [lbl, val]) {
        inp.style.cssText =
          "padding:5px 7px;border-radius:7px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.6);color:inherit;font-size:12px;width:100%;box-sizing:border-box;";
      }
      lbl.addEventListener("input", () => {
        cfg.rows[idx].label = lbl.value;
        saveChartConfig(cfg);
        renderPreview();
      });
      val.addEventListener("input", () => {
        cfg.rows[idx].value = Math.max(0, Number(val.value) || 0);
        saveChartConfig(cfg);
        renderPreview();
      });
      const rm = el("button", { type: "button", "aria-label": "删除" }, "×");
      rm.style.cssText = "border:none;background:transparent;color:inherit;opacity:.65;cursor:pointer;font-size:15px;";
      rm.addEventListener("click", () => {
        if (cfg.rows.length <= 2) {
          ctx.toast("至少保留 2 项数据");
          return;
        }
        cfg.rows.splice(idx, 1);
        saveChartConfig(cfg);
        renderRows();
        renderPreview();
      });
      line.append(lbl, val, rm);
      rowList.append(line);
    });
  };

  expSvgBtn.addEventListener("click", () => {
    downloadBlob("guandao-chart.svg", new Blob([buildChartSvg(cfg)], { type: "image/svg+xml;charset=utf-8" }));
    ctx.toast("已导出矢量图表 (.svg)");
  });
  expCsvBtn.addEventListener("click", () => {
    downloadBlob("guandao-chart.csv", new Blob([toCsvText(cfg.rows)], { type: "text/csv;charset=utf-8" }));
    ctx.toast("已导出图表数据 (.csv)");
  });
  expPngBtn.addEventListener("click", () => {
    previewCanvas.toBlob((blob) => {
      if (blob) {
        downloadBlob("guandao-chart.png", blob);
        ctx.toast("已导出 2x 高清图表 (.png)");
      }
    });
  });

  main.append(editorCol, previewCol);
  wrap.append(top, main);
  root.append(wrap);
  syncControls();
  renderRows();
  renderPreview();
}

export const renderChartsStudio = () =>
  `<div class="os34-host" data-os34-charts style="height:100%;overflow:hidden;"></div>`;

export const initChartsStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os34-charts]") || win;
  mountChartsApp(host, ctx);
};
