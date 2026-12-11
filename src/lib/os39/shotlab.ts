/**
 * Guandao OS 1.10 · 极光代码卡片、截图标注与长图拼图工坊（Aurora Shot & Code Card Studio）
 *
 * 100% 浏览器本地离线运行，零上传、零外部依赖、零 HTML/URL 安全汇：
 * - Tab 1 · 代码高颜值海报卡片：多语言词法高亮 + 6 套极光主题 + 高亮行/Diff 标记 + 2x Retina PNG 导出与复制
 * - Tab 2 · 截图标注与隐私马赛克打码：上传/粘贴截图 + 编号步骤/箭头/高亮框/荧光笔/文字/真实像素马赛克打码 + 撤销重做
 * - Tab 3 · 多图无缝长图拼接与宫格拼图：竖向长图 / 横向拼接 / 2×2 / 3×3 宫格 + 顺序调整 + 间距圆角底色 + 高清 PNG 导出
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import {
  CODE_CARD_THEMES,
  classifyDiffLine,
  computeStitchLayout,
  parseLineSpec,
  pixelateRegion,
  tokenizeCode,
  type CodeLang,
  type StitchMode,
} from "./shot-engine";

type ShotTab = "code" | "annotate" | "stitch";
type AnnotateTool = "mosaic" | "rect" | "arrow" | "step" | "highlight" | "text";

interface AnnotateOp {
  tool: AnnotateTool;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
  label?: string;
  stepNum?: number;
}

interface StitchItem {
  id: string;
  name: string;
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

const CODE_PRESETS: Record<string, { lang: CodeLang; title: string; highlight: string; code: string }> = {
  ts: {
    lang: "ts",
    title: "polaris-cache.ts",
    highlight: "6-8",
    code: `// Guandao OS · 极简 TTL 缓存封装
export class LruCache<K, V> {
  private map = new Map<K, { value: V; exp: number }>();

  set(key: K, value: V, ttlMs = 60_000): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, exp: Date.now() + ttlMs });
    if (this.map.size > 256) this.map.delete(this.map.keys().next().value!);
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry || entry.exp < Date.now()) return undefined;
    return entry.value;
  }
}`,
  },
  python: {
    lang: "python",
    title: "batch_async.py",
    highlight: "5, 9",
    code: `# 并发限流抓取器（零外部依赖）
import asyncio

async def fetch_with_limit(urls: list[str], limit: int = 5):
    sem = asyncio.Semaphore(limit)

    async def worker(url: str) -> tuple[str, int]:
        async with sem:
            await asyncio.sleep(0.05)
            return url, 200

    return await asyncio.gather(*(worker(u) for u in urls))`,
  },
  sql: {
    lang: "sql",
    title: "retention_cohort.sql",
    highlight: "4-6",
    code: `-- 统计各分类近 30 天活跃贡献与点赞率
SELECT
  category,
  COUNT(*) AS total_posts,
  SUM(like_count) AS likes,
  ROUND(AVG(like_count), 2) AS avg_likes
FROM community_posts
WHERE status = 'active'
GROUP BY category
ORDER BY likes DESC
LIMIT 10;`,
  },
};

function h<K extends keyof HTMLElementTagNameMap>(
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

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  hVal: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, hVal / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + hVal, radius);
  ctx.arcTo(x + w, y + hVal, x, y + hVal, radius);
  ctx.arcTo(x, y + hVal, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth: number,
): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(12, lineWidth * 3.6);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function createDemoScreenshot(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 960;
  c.height = 560;
  const g = c.getContext("2d");
  if (!g) return c;

  const grad = g.createLinearGradient(0, 0, 960, 560);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#1e293b");
  g.fillStyle = grad;
  g.fillRect(0, 0, 960, 560);

  // Mock dashboard window
  roundRectPath(g, 48, 40, 864, 480, 18);
  g.fillStyle = "#111827";
  g.fill();
  g.strokeStyle = "rgba(148,163,184,0.3)";
  g.lineWidth = 2;
  g.stroke();

  g.fillStyle = "#ef4444";
  g.beginPath();
  g.arc(78, 68, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#f59e0b";
  g.beginPath();
  g.arc(102, 68, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#22c55e";
  g.beginPath();
  g.arc(126, 68, 7, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = "#94a3b8";
  g.font = "600 15px system-ui, sans-serif";
  g.fillText("Guandao OS · 示例截图标注演示（可直接 Ctrl+V 粘贴或上传本地截图）", 156, 73);

  const cards: Array<[string, string, string]> = [
    ["API Token（试试用马赛克工具框选打码）", "sk_live_9842a7f3_SECRET_DEMO_KEY_2026", "#38bdf8"],
    ["管理员邮箱（隐私敏感区域）", "admin.demo@guandao.example.com", "#f472b6"],
    ["部署节点状态", "Edge · Cloudflare Workers · Healthy 12ms", "#34d399"],
  ];
  cards.forEach(([title, val, accent], idx) => {
    const y = 118 + idx * 124;
    roundRectPath(g, 84, y, 792, 98, 12);
    g.fillStyle = "rgba(30,41,59,0.85)";
    g.fill();
    g.strokeStyle = "rgba(148,163,184,0.22)";
    g.stroke();
    g.fillStyle = accent;
    g.fillRect(84, y + 14, 5, 70);
    g.fillStyle = "#94a3b8";
    g.font = "500 14px system-ui, sans-serif";
    g.fillText(title, 108, y + 36);
    g.fillStyle = "#f8fafc";
    g.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    g.fillText(val, 108, y + 72);
  });
  return c;
}

export function renderShotLabStudio(): string {
  return `<div class="os39-shotlab" data-shotlab-root style="height:100%;display:flex;flex-direction:column;overflow:hidden"></div>`;
}

export function initShotLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-shotlab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: ShotTab = "code";

  // Tab 1 state: Code Card
  let codeLang: CodeLang = "ts";
  let codeThemeId = "aurora";
  let codeTitle = CODE_PRESETS.ts.title;
  let codeText = CODE_PRESETS.ts.code;
  let codeHighlight = CODE_PRESETS.ts.highlight;
  let codePadding = 44;
  let codeFontSize = 15;
  let showLineNums = true;
  let showDiff = false;
  let showWatermark = true;

  // Tab 2 state: Annotate & Redact
  let baseCanvas: HTMLCanvasElement = createDemoScreenshot();
  let annotateTool: AnnotateTool = "mosaic";
  let annotateColor = "#f43f5e";
  let annotateSize = 14;
  let annotateOps: AnnotateOp[] = [];
  let redoStack: AnnotateOp[] = [];
  let nextStepNum = 1;
  let dragStart: { x: number; y: number } | null = null;
  let dragCur: { x: number; y: number } | null = null;

  // Tab 3 state: Stitch
  let stitchItems: StitchItem[] = [];
  let stitchMode: StitchMode = "vertical";
  let stitchGap = 14;
  let stitchPadding = 24;
  let stitchBg = "#0f172a";

  const btnStyle = (active: boolean) =>
    active
      ? "padding:6px 12px;border-radius:9px;border:1px solid rgba(56,189,248,0.6);background:rgba(56,189,248,0.22);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer"
      : "padding:6px 12px;border-radius:9px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.04);color:inherit;font-size:12px;cursor:pointer";

  const inputStyle =
    "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.58);color:inherit;font:inherit;font-size:12px";

  function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  }

  async function copyCanvasPng(canvas: HTMLCanvasElement, label: string) {
    const blob = await canvasToPngBlob(canvas);
    if (!blob) {
      ctx.toast("导出 PNG 失败");
      return;
    }
    try {
      const CItem = (window as unknown as { ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem }).ClipboardItem;
      if (navigator.clipboard && "write" in navigator.clipboard && CItem) {
        await navigator.clipboard.write([new CItem({ "image/png": blob })]);
        ctx.toast(`已复制 ${label} 到剪贴板`);
        return;
      }
    } catch {
      // Fallback to download
    }
    downloadBlob(`${label}.png`, blob);
    ctx.toast(`浏览器不支持写入图片剪贴板，已直接下载 ${label}.png`);
  }

  async function exportCanvasPng(canvas: HTMLCanvasElement, filename: string) {
    const blob = await canvasToPngBlob(canvas);
    if (!blob) {
      ctx.toast("生成 PNG 失败");
      return;
    }
    downloadBlob(filename, blob);
    ctx.toast(`已导出 ${filename}`);
  }

  // Render Code Card onto canvas at 2x Retina scale
  function drawCodeCard(canvas: HTMLCanvasElement, scale = 2): void {
    const theme = CODE_CARD_THEMES.find((t) => t.id === codeThemeId) || CODE_CARD_THEMES[0];
    const tokenized = tokenizeCode(codeText || " ", codeLang);
    const rawLines = (codeText || " ").replace(/\r\n/g, "\n").split("\n");
    const hlSet = parseLineSpec(codeHighlight);

    const fontFamily = 'ui-monospace, "Cascadia Code", "Fira Code", SFMono-Regular, Menlo, Consolas, monospace';
    const lineHeight = Math.round(codeFontSize * 1.62);
    const pad = codePadding;
    const gutterW = showLineNums ? Math.max(36, String(rawLines.length).length * (codeFontSize * 0.65) + 18) : 0;

    // Measure max line width
    const measureCtx = canvas.getContext("2d");
    if (!measureCtx) return;
    measureCtx.font = `500 ${codeFontSize}px ${fontFamily}`;
    let maxLineW = 360;
    for (const line of rawLines) {
      const w = measureCtx.measureText(line.replace(/\t/g, "  ")).width;
      if (w > maxLineW) maxLineW = w;
    }

    const innerPadX = 22;
    const headerH = 42;
    const bodyPadY = 16;
    const winW = Math.min(1100, Math.max(460, Math.ceil(gutterW + maxLineW + innerPadX * 2 + 24)));
    const winH = headerH + bodyPadY * 2 + rawLines.length * lineHeight + (showWatermark ? 22 : 0);
    const totalW = winW + pad * 2;
    const totalH = winH + pad * 2;

    canvas.width = Math.round(totalW * scale);
    canvas.height = Math.round(totalH * scale);
    canvas.style.width = `${totalW}px`;
    canvas.style.height = `${totalH}px`;

    const g = canvas.getContext("2d");
    if (!g) return;
    g.save();
    g.scale(scale, scale);

    // Background mesh gradient
    const bgGrad = g.createLinearGradient(0, 0, totalW, totalH);
    bgGrad.addColorStop(0, theme.bgStart);
    bgGrad.addColorStop(0.55, theme.bgMid);
    bgGrad.addColorStop(1, theme.bgEnd);
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, totalW, totalH);

    // Subtle radial sheen
    const sheen = g.createRadialGradient(totalW * 0.2, totalH * 0.12, 10, totalW * 0.2, totalH * 0.12, totalW * 0.65);
    sheen.addColorStop(0, "rgba(255,255,255,0.22)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, totalW, totalH);

    // Drop shadow + window glass frame
    g.save();
    g.shadowColor = "rgba(2, 6, 23, 0.55)";
    g.shadowBlur = 34;
    g.shadowOffsetY = 16;
    roundRectPath(g, pad, pad, winW, winH, 16);
    g.fillStyle = theme.windowBg;
    g.fill();
    g.restore();

    roundRectPath(g, pad, pad, winW, winH, 16);
    g.strokeStyle = theme.windowBorder;
    g.lineWidth = 1.25;
    g.stroke();

    // Traffic lights
    const dotY = pad + 21;
    const dots: Array<[number, string]> = [
      [pad + 20, "#ff5f56"],
      [pad + 38, "#ffbd2e"],
      [pad + 56, "#27c93f"],
    ];
    for (const [dx, col] of dots) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(dx, dotY, 5.5, 0, Math.PI * 2);
      g.fill();
    }

    // Window title
    if (codeTitle.trim()) {
      g.fillStyle = theme.titleFg;
      g.font = "600 12.5px system-ui, -apple-system, sans-serif";
      g.textAlign = "center";
      g.fillText(codeTitle.trim(), pad + winW / 2, dotY + 4);
      g.textAlign = "left";
    }

    // Divider
    g.strokeStyle = theme.windowBorder;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(pad + 1, pad + headerH);
    g.lineTo(pad + winW - 1, pad + headerH);
    g.stroke();

    // Code lines
    g.font = `500 ${codeFontSize}px ${fontFamily}`;
    g.textBaseline = "middle";
    const startY = pad + headerH + bodyPadY;

    tokenized.forEach((tokens, idx) => {
      const lineNo = idx + 1;
      const ly = startY + idx * lineHeight;
      const diffKind = showDiff ? classifyDiffLine(rawLines[idx] || "") : null;

      if (diffKind === "add") {
        g.fillStyle = "rgba(16,185,129,0.22)";
        g.fillRect(pad + 1, ly, winW - 2, lineHeight);
        g.fillStyle = "#10b981";
        g.fillRect(pad + 1, ly, 3.5, lineHeight);
      } else if (diffKind === "del") {
        g.fillStyle = "rgba(244,63,94,0.22)";
        g.fillRect(pad + 1, ly, winW - 2, lineHeight);
        g.fillStyle = "#f43f5e";
        g.fillRect(pad + 1, ly, 3.5, lineHeight);
      } else if (hlSet.has(lineNo)) {
        g.fillStyle = theme.highlightBg;
        g.fillRect(pad + 1, ly, winW - 2, lineHeight);
        g.fillStyle = theme.colors.keyword;
        g.fillRect(pad + 1, ly, 3.5, lineHeight);
      }

      const textY = ly + lineHeight / 2;
      if (showLineNums) {
        g.fillStyle = theme.lineNumFg;
        g.textAlign = "right";
        g.fillText(String(lineNo), pad + innerPadX + gutterW - 14, textY);
        g.textAlign = "left";
      }

      let cx = pad + innerPadX + gutterW;
      for (const tok of tokens) {
        const txt = tok.text.replace(/\t/g, "  ");
        g.fillStyle = theme.colors[tok.kind] || theme.colors.plain;
        g.fillText(txt, cx, textY);
        cx += g.measureText(txt).width;
      }
    });

    if (showWatermark) {
      g.fillStyle = theme.lineNumFg;
      g.font = "500 11px system-ui, sans-serif";
      g.textAlign = "right";
      g.fillText("Guandao OS · Polaris Shot Studio", pad + winW - 18, pad + winH - 12);
      g.textAlign = "left";
    }
    g.restore();
  }

  // Render Annotated Screenshot
  function drawAnnotated(canvas: HTMLCanvasElement, previewOp?: AnnotateOp | null): void {
    const w = baseCanvas.width;
    const hVal = baseCanvas.height;
    canvas.width = w;
    canvas.height = hVal;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.drawImage(baseCanvas, 0, 0);

    const allOps = previewOp ? [...annotateOps, previewOp] : annotateOps;

    // Apply pixelation mosaics first directly on ImageData so redaction is genuine pixel loss
    const mosaicOps = allOps.filter((o) => o.tool === "mosaic");
    if (mosaicOps.length) {
      const imgData = g.getImageData(0, 0, w, hVal);
      for (const m of mosaicOps) {
        pixelateRegion(imgData.data, w, hVal, m.x1, m.y1, m.x2 - m.x1, m.y2 - m.y1, Math.max(8, m.size));
      }
      g.putImageData(imgData, 0, 0);
    }

    for (const op of allOps) {
      if (op.tool === "mosaic") {
        // Subtle dashed border only while dragging preview
        if (op === previewOp) {
          g.save();
          g.strokeStyle = "#38bdf8";
          g.setLineDash([6, 4]);
          g.lineWidth = 2;
          g.strokeRect(
            Math.min(op.x1, op.x2),
            Math.min(op.y1, op.y2),
            Math.abs(op.x2 - op.x1),
            Math.abs(op.y2 - op.y1),
          );
          g.restore();
        }
        continue;
      }

      if (op.tool === "rect") {
        g.save();
        g.strokeStyle = op.color;
        g.lineWidth = Math.max(2, op.size / 3.5);
        roundRectPath(
          g,
          Math.min(op.x1, op.x2),
          Math.min(op.y1, op.y2),
          Math.abs(op.x2 - op.x1),
          Math.abs(op.y2 - op.y1),
          6,
        );
        g.stroke();
        g.restore();
      } else if (op.tool === "highlight") {
        g.save();
        g.fillStyle = op.color;
        g.globalAlpha = 0.28;
        g.fillRect(
          Math.min(op.x1, op.x2),
          Math.min(op.y1, op.y2),
          Math.abs(op.x2 - op.x1),
          Math.abs(op.y2 - op.y1),
        );
        g.restore();
      } else if (op.tool === "arrow") {
        drawArrow(g, op.x1, op.y1, op.x2, op.y2, op.color, Math.max(3, op.size / 3));
      } else if (op.tool === "step") {
        const r = Math.max(14, op.size * 1.15);
        g.save();
        g.fillStyle = op.color;
        g.beginPath();
        g.arc(op.x1, op.y1, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#ffffff";
        g.lineWidth = 2.5;
        g.stroke();
        g.fillStyle = "#ffffff";
        g.font = `700 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(op.stepNum ?? 1), op.x1, op.y1 + 1);
        g.restore();
      } else if (op.tool === "text" && op.label) {
        const fontPx = Math.max(16, op.size * 1.45);
        g.save();
        g.font = `700 ${fontPx}px system-ui, -apple-system, sans-serif`;
        const tw = g.measureText(op.label).width;
        roundRectPath(g, op.x1 - 8, op.y1 - fontPx, tw + 16, fontPx + 12, 8);
        g.fillStyle = "rgba(15,23,42,0.82)";
        g.fill();
        g.strokeStyle = op.color;
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = "#ffffff";
        g.textBaseline = "bottom";
        g.fillText(op.label, op.x1, op.y1 + 2);
        g.restore();
      }
    }
  }

  function drawStitched(canvas: HTMLCanvasElement): void {
    const layout = computeStitchLayout(
      stitchItems.map((it) => ({ width: it.width, height: it.height })),
      stitchMode,
      { gap: stitchGap, padding: stitchPadding },
    );
    canvas.width = layout.canvasWidth;
    canvas.height = layout.canvasHeight;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.fillStyle = stitchBg;
    g.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);

    if (!stitchItems.length) {
      g.fillStyle = "#94a3b8";
      g.font = "600 18px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText("点击上方「添加图片」上传 2~12 张本地截图，自动对齐拼成长图或宫格", layout.canvasWidth / 2, layout.canvasHeight / 2);
      return;
    }

    for (const r of layout.rects) {
      const it = stitchItems[r.index];
      if (!it) continue;
      g.save();
      roundRectPath(g, r.dx, r.dy, r.dw, r.dh, 10);
      g.clip();
      g.drawImage(it.bitmap, r.dx, r.dy, r.dw, r.dh);
      g.restore();
    }
  }

  async function loadImageFileToBase(file: File) {
    try {
      const bmp = await createImageBitmap(file);
      const maxDim = 2200;
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      const g = c.getContext("2d");
      g?.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      baseCanvas = c;
      annotateOps = [];
      redoStack = [];
      nextStepNum = 1;
      ctx.toast(`已载入截图：${file.name || "剪贴板图片"} (${c.width}×${c.height})`);
      render();
    } catch {
      ctx.toast("无法解码该图片文件");
    }
  }

  function handlePaste(ev: ClipboardEvent) {
    if (activeTab !== "annotate") return;
    const items = ev.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          ev.preventDefault();
          void loadImageFileToBase(file);
          return;
        }
      }
    }
  }
  window.addEventListener("paste", handlePaste);

  function render() {
    root.replaceChildren();

    // Header bar
    const topBar = h("div", {
      style:
        "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.2);flex-wrap:wrap",
    });
    const titleBox = h("div");
    titleBox.append(
      h("div", { style: "font-size:14px;font-weight:700" }, "📸 极光代码卡片、截图标注与长图工坊"),
      h("div", { style: "font-size:11px;opacity:0.72" }, "100% 本地 Canvas 离线处理 · 隐私截图绝不上传"),
    );

    const tabBar = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const tabList: Array<{ id: ShotTab; label: string }> = [
      { id: "code", label: "✨ 代码卡片海报" },
      { id: "annotate", label: "🖍 截图标注 & 马赛克" },
      { id: "stitch", label: "🧩 长图拼接 & 宫格" },
    ];
    for (const t of tabList) {
      const b = h("button", { type: "button", style: btnStyle(activeTab === t.id) }, t.label);
      b.addEventListener("click", () => {
        activeTab = t.id;
        render();
      });
      tabBar.appendChild(b);
    }
    topBar.append(titleBox, tabBar);
    root.appendChild(topBar);

    const body = h("div", { style: "flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px" });
    root.appendChild(body);

    if (activeTab === "code") {
      const ctrl = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });

      const presetSel = h("select", { style: inputStyle });
      presetSel.append(
        h("option", { value: "" }, "快速套用示例…"),
        h("option", { value: "ts" }, "TypeScript TTL 缓存"),
        h("option", { value: "python" }, "Python 异步限流"),
        h("option", { value: "sql" }, "SQL 留存聚合"),
      );
      presetSel.addEventListener("change", () => {
        const p = CODE_PRESETS[presetSel.value];
        if (!p) return;
        codeLang = p.lang;
        codeTitle = p.title;
        codeHighlight = p.highlight;
        codeText = p.code;
        render();
      });

      const langSel = h("select", { style: inputStyle });
      const langs: Array<[CodeLang, string]> = [
        ["ts", "TS / JS"],
        ["python", "Python"],
        ["rust", "Rust / Go"],
        ["sql", "SQL"],
        ["css", "CSS"],
        ["bash", "Bash"],
        ["json", "JSON"],
      ];
      for (const [val, lbl] of langs) langSel.appendChild(h("option", { value: val }, lbl));
      langSel.value = codeLang;
      langSel.addEventListener("change", () => {
        codeLang = langSel.value as CodeLang;
        drawCodeCard(previewCanvas, 2);
      });

      const themeSel = h("select", { style: inputStyle });
      for (const th of CODE_CARD_THEMES) themeSel.appendChild(h("option", { value: th.id }, th.name));
      themeSel.value = codeThemeId;
      themeSel.addEventListener("change", () => {
        codeThemeId = themeSel.value;
        drawCodeCard(previewCanvas, 2);
      });

      const titleInp = h("input", { type: "text", value: codeTitle, placeholder: "文件名标题", style: `${inputStyle};width:130px` });
      titleInp.addEventListener("input", () => {
        codeTitle = titleInp.value;
        drawCodeCard(previewCanvas, 2);
      });

      const hlInp = h("input", {
        type: "text",
        value: codeHighlight,
        placeholder: "高亮行如 2,5-7",
        style: `${inputStyle};width:110px`,
      });
      hlInp.addEventListener("input", () => {
        codeHighlight = hlInp.value;
        drawCodeCard(previewCanvas, 2);
      });

      const lnToggle = h("button", { type: "button", style: btnStyle(showLineNums) }, "行号");
      lnToggle.addEventListener("click", () => {
        showLineNums = !showLineNums;
        render();
      });
      const diffToggle = h("button", { type: "button", style: btnStyle(showDiff) }, "Diff +/-");
      diffToggle.addEventListener("click", () => {
        showDiff = !showDiff;
        render();
      });
      const wmToggle = h("button", { type: "button", style: btnStyle(showWatermark) }, "角标");
      wmToggle.addEventListener("click", () => {
        showWatermark = !showWatermark;
        render();
      });

      const copyBtn = h("button", { type: "button", style: btnStyle(false) }, "📋 复制 PNG");
      const dlBtn = h("button", { type: "button", style: btnStyle(true) }, "⬇ 导出 2x PNG");
      ctrl.append(presetSel, langSel, themeSel, titleInp, hlInp, lnToggle, diffToggle, wmToggle, copyBtn, dlBtn);
      body.appendChild(ctrl);

      const split = h("div", { style: "display:grid;grid-template-columns:minmax(260px,34%) 1fr;gap:12px;flex:1;min-height:360px" });
      const leftCol = h("div", { style: "display:flex;flex-direction:column;gap:8px" });
      const editor = h("textarea", {
        spellcheck: "false",
        style:
          "flex:1;min-height:280px;resize:none;padding:10px;border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.68);color:inherit;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace",
      });
      editor.value = codeText;

      const sliderRow = h("div", { style: "display:flex;gap:12px;align-items:center;font-size:11px;opacity:0.85;flex-wrap:wrap" });
      const padLabel = h("label", { style: "display:flex;align-items:center;gap:5px" }, "边距 ");
      const padRange = h("input", { type: "range", min: "16", max: "88", value: String(codePadding) });
      padRange.addEventListener("input", () => {
        codePadding = Number(padRange.value);
        drawCodeCard(previewCanvas, 2);
      });
      padLabel.appendChild(padRange);

      const fsLabel = h("label", { style: "display:flex;align-items:center;gap:5px" }, "字号 ");
      const fsRange = h("input", { type: "range", min: "12", max: "22", value: String(codeFontSize) });
      fsRange.addEventListener("input", () => {
        codeFontSize = Number(fsRange.value);
        drawCodeCard(previewCanvas, 2);
      });
      fsLabel.appendChild(fsRange);
      sliderRow.append(padLabel, fsLabel);
      leftCol.append(editor, sliderRow);

      const previewWrap = h("div", {
        style:
          "overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,0.22);background:rgba(2,6,23,0.45);padding:14px;display:flex;align-items:flex-start;justify-content:center",
      });
      const previewCanvas = h("canvas", {
        style: "max-width:100%;height:auto;border-radius:10px;display:block",
      });
      previewWrap.appendChild(previewCanvas);
      split.append(leftCol, previewWrap);
      body.appendChild(split);

      editor.addEventListener("input", () => {
        codeText = editor.value;
        drawCodeCard(previewCanvas, 2);
      });
      copyBtn.addEventListener("click", () => void copyCanvasPng(previewCanvas, codeTitle || "code-card"));
      dlBtn.addEventListener("click", () => {
        const safe = (codeTitle || "code-card").replace(/[^a-zA-Z0-9._-]+/g, "-");
        void exportCanvasPng(previewCanvas, `${safe}-2x.png`);
      });

      drawCodeCard(previewCanvas, 2);
      return;
    }

    if (activeTab === "annotate") {
      const toolbar = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" });
      const fileInp = h("input", { type: "file", accept: "image/*", style: "display:none" });
      fileInp.addEventListener("change", () => {
        const f = fileInp.files?.[0];
        if (f) void loadImageFileToBase(f);
        fileInp.value = "";
      });
      const uploadBtn = h("button", { type: "button", style: btnStyle(false) }, "📂 上传截图");
      uploadBtn.addEventListener("click", () => fileInp.click());

      const tools: Array<{ id: AnnotateTool; label: string }> = [
        { id: "mosaic", label: "▦ 马赛克打码" },
        { id: "rect", label: "□ 红框" },
        { id: "arrow", label: "→ 箭头" },
        { id: "step", label: "① 编号" },
        { id: "highlight", label: "🖍 荧光笔" },
        { id: "text", label: "T 文字" },
      ];
      toolbar.append(fileInp, uploadBtn);
      for (const t of tools) {
        const b = h("button", { type: "button", style: btnStyle(annotateTool === t.id) }, t.label);
        b.addEventListener("click", () => {
          annotateTool = t.id;
          render();
        });
        toolbar.appendChild(b);
      }

      const colorInp = h("input", { type: "color", value: annotateColor, title: "标注颜色", style: "width:30px;height:28px;border:0;background:none;cursor:pointer" });
      colorInp.addEventListener("input", () => {
        annotateColor = colorInp.value;
      });
      const sizeInp = h("input", { type: "range", min: "8", max: "32", value: String(annotateSize), title: "笔触/马赛克颗粒度", style: "width:76px" });
      sizeInp.addEventListener("input", () => {
        annotateSize = Number(sizeInp.value);
      });

      const textLabelInp = h("input", {
        type: "text",
        value: "重点标注",
        placeholder: "文字工具内容",
        style: `${inputStyle};width:110px`,
      });

      const undoBtn = h("button", { type: "button", style: btnStyle(false) }, "↩ 撤销");
      undoBtn.addEventListener("click", () => {
        const popped = annotateOps.pop();
        if (popped) {
          redoStack.push(popped);
          if (popped.tool === "step") nextStepNum = Math.max(1, nextStepNum - 1);
          drawAnnotated(annCanvas);
        }
      });
      const redoBtn = h("button", { type: "button", style: btnStyle(false) }, "↪ 重做");
      redoBtn.addEventListener("click", () => {
        const restored = redoStack.pop();
        if (restored) {
          annotateOps.push(restored);
          if (restored.tool === "step") nextStepNum++;
          drawAnnotated(annCanvas);
        }
      });
      const clearBtn = h("button", { type: "button", style: btnStyle(false) }, "清空标注");
      clearBtn.addEventListener("click", () => {
        annotateOps = [];
        redoStack = [];
        nextStepNum = 1;
        drawAnnotated(annCanvas);
      });
      const copyBtn = h("button", { type: "button", style: btnStyle(false) }, "📋 复制");
      const dlBtn = h("button", { type: "button", style: btnStyle(true) }, "⬇ 导出 PNG");

      toolbar.append(colorInp, sizeInp, textLabelInp, undoBtn, redoBtn, clearBtn, copyBtn, dlBtn);
      body.appendChild(toolbar);

      const stage = h("div", {
        style:
          "flex:1;overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,0.22);background:rgba(2,6,23,0.48);padding:12px;display:flex;align-items:flex-start;justify-content:center",
      });
      const annCanvas = h("canvas", {
        style: "max-width:100%;height:auto;cursor:crosshair;border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,0.45)",
      });
      stage.appendChild(annCanvas);
      body.appendChild(stage);

      const toCanvasCoords = (ev: PointerEvent) => {
        const rect = annCanvas.getBoundingClientRect();
        const sx = annCanvas.width / Math.max(1, rect.width);
        const sy = annCanvas.height / Math.max(1, rect.height);
        return {
          x: (ev.clientX - rect.left) * sx,
          y: (ev.clientY - rect.top) * sy,
        };
      };

      annCanvas.addEventListener("pointerdown", (ev) => {
        const pt = toCanvasCoords(ev);
        if (annotateTool === "step") {
          annotateOps.push({
            tool: "step",
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
            color: annotateColor,
            size: annotateSize,
            stepNum: nextStepNum++,
          });
          redoStack = [];
          drawAnnotated(annCanvas);
          return;
        }
        if (annotateTool === "text") {
          const txt = textLabelInp.value.trim() || "重点标注";
          annotateOps.push({
            tool: "text",
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
            color: annotateColor,
            size: annotateSize,
            label: txt,
          });
          redoStack = [];
          drawAnnotated(annCanvas);
          return;
        }
        annCanvas.setPointerCapture(ev.pointerId);
        dragStart = pt;
        dragCur = pt;
      });

      annCanvas.addEventListener("pointermove", (ev) => {
        if (!dragStart) return;
        dragCur = toCanvasCoords(ev);
        drawAnnotated(annCanvas, {
          tool: annotateTool,
          x1: dragStart.x,
          y1: dragStart.y,
          x2: dragCur.x,
          y2: dragCur.y,
          color: annotateColor,
          size: annotateSize,
        });
      });

      const finishDrag = () => {
        if (!dragStart || !dragCur) return;
        const dx = Math.abs(dragCur.x - dragStart.x);
        const dy = Math.abs(dragCur.y - dragStart.y);
        if (dx > 4 || dy > 4) {
          annotateOps.push({
            tool: annotateTool,
            x1: dragStart.x,
            y1: dragStart.y,
            x2: dragCur.x,
            y2: dragCur.y,
            color: annotateColor,
            size: annotateSize,
          });
          if (annotateOps.length > 40) annotateOps.shift();
          redoStack = [];
        }
        dragStart = null;
        dragCur = null;
        drawAnnotated(annCanvas);
      };
      annCanvas.addEventListener("pointerup", finishDrag);
      annCanvas.addEventListener("pointercancel", finishDrag);

      copyBtn.addEventListener("click", () => void copyCanvasPng(annCanvas, "annotated-shot"));
      dlBtn.addEventListener("click", () => void exportCanvasPng(annCanvas, `guandao-shot-${Date.now()}.png`));

      drawAnnotated(annCanvas);
      return;
    }

    // Tab 3: Stitch & Grid
    const bar = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });
    const multiInp = h("input", { type: "file", accept: "image/*", multiple: "true", style: "display:none" });
    multiInp.addEventListener("change", () => {
      const files = Array.from(multiInp.files || []).slice(0, 12);
      multiInp.value = "";
      void (async () => {
        for (const f of files) {
          if (stitchItems.length >= 12) break;
          try {
            const bitmap = await createImageBitmap(f);
            stitchItems.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: f.name,
              bitmap,
              width: bitmap.width,
              height: bitmap.height,
            });
          } catch {
            // skip invalid
          }
        }
        render();
      })();
    });

    const addBtn = h("button", { type: "button", style: btnStyle(true) }, "＋ 添加图片 (最多 12 张)");
    addBtn.addEventListener("click", () => multiInp.click());

    const modeDefs: Array<{ id: StitchMode; label: string }> = [
      { id: "vertical", label: "竖向长图" },
      { id: "horizontal", label: "横向拼接" },
      { id: "grid2", label: "2×2 宫格" },
      { id: "grid3", label: "3×3 宫格" },
    ];
    bar.append(multiInp, addBtn);
    for (const m of modeDefs) {
      const b = h("button", { type: "button", style: btnStyle(stitchMode === m.id) }, m.label);
      b.addEventListener("click", () => {
        stitchMode = m.id;
        render();
      });
      bar.appendChild(b);
    }

    const gapRange = h("input", { type: "range", min: "0", max: "48", value: String(stitchGap), title: "图片间距", style: "width:70px" });
    gapRange.addEventListener("input", () => {
      stitchGap = Number(gapRange.value);
      drawStitched(stitchCanvas);
    });
    const bgPicker = h("input", { type: "color", value: stitchBg, title: "画布底色", style: "width:28px;height:26px;border:0;background:none;cursor:pointer" });
    bgPicker.addEventListener("input", () => {
      stitchBg = bgPicker.value;
      drawStitched(stitchCanvas);
    });
    const clearAllBtn = h("button", { type: "button", style: btnStyle(false) }, "清空");
    clearAllBtn.addEventListener("click", () => {
      for (const it of stitchItems) it.bitmap.close();
      stitchItems = [];
      render();
    });
    const dlStitchBtn = h("button", { type: "button", style: btnStyle(true) }, "⬇ 导出长图 PNG");
    bar.append(h("span", { style: "font-size:11px;opacity:0.78" }, "间距"), gapRange, bgPicker, clearAllBtn, dlStitchBtn);
    body.appendChild(bar);

    const split = h("div", { style: "display:grid;grid-template-columns:230px 1fr;gap:12px;flex:1;min-height:340px" });
    const listCol = h("div", {
      style:
        "display:flex;flex-direction:column;gap:6px;overflow:auto;padding:8px;border-radius:10px;border:1px solid rgba(148,163,184,0.2);background:rgba(15,23,42,0.42)",
    });
    if (!stitchItems.length) {
      listCol.appendChild(h("div", { style: "font-size:12px;opacity:0.72;padding:12px 4px" }, "尚未添加图片，支持一次多选上传。"));
    } else {
      stitchItems.forEach((it, idx) => {
        const row = h("div", {
          style:
            "display:flex;align-items:center;justify-content:space-between;gap:4px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.05);font-size:11.5px",
        });
        const label = h("div", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1" }, `${idx + 1}. ${it.name} (${it.width}×${it.height})`);
        const acts = h("div", { style: "display:flex;gap:3px" });
        const upBtn = h("button", { type: "button", style: "border:0;background:rgba(255,255,255,0.08);color:inherit;border-radius:5px;padding:2px 5px;cursor:pointer;font-size:10px" }, "↑");
        upBtn.addEventListener("click", () => {
          if (idx <= 0) return;
          const tmp = stitchItems[idx - 1];
          stitchItems[idx - 1] = stitchItems[idx];
          stitchItems[idx] = tmp;
          render();
        });
        const dnBtn = h("button", { type: "button", style: "border:0;background:rgba(255,255,255,0.08);color:inherit;border-radius:5px;padding:2px 5px;cursor:pointer;font-size:10px" }, "↓");
        dnBtn.addEventListener("click", () => {
          if (idx >= stitchItems.length - 1) return;
          const tmp = stitchItems[idx + 1];
          stitchItems[idx + 1] = stitchItems[idx];
          stitchItems[idx] = tmp;
          render();
        });
        const rmBtn = h("button", { type: "button", style: "border:0;background:rgba(244,63,94,0.2);color:#fda4af;border-radius:5px;padding:2px 5px;cursor:pointer;font-size:10px" }, "×");
        rmBtn.addEventListener("click", () => {
          it.bitmap.close();
          stitchItems.splice(idx, 1);
          render();
        });
        acts.append(upBtn, dnBtn, rmBtn);
        row.append(label, acts);
        listCol.appendChild(row);
      });
    }

    const previewBox = h("div", {
      style:
        "overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,0.22);background:rgba(2,6,23,0.48);padding:12px;display:flex;align-items:flex-start;justify-content:center",
    });
    const stitchCanvas = h("canvas", { style: "max-width:100%;height:auto;border-radius:8px" });
    previewBox.appendChild(stitchCanvas);
    split.append(listCol, previewBox);
    body.appendChild(split);

    dlStitchBtn.addEventListener("click", () => {
      if (!stitchItems.length) {
        ctx.toast("请先添加至少 1 张图片");
        return;
      }
      void exportCanvasPng(stitchCanvas, `guandao-stitch-${stitchMode}-${Date.now()}.png`);
    });

    drawStitched(stitchCanvas);
  }

  render();

  return () => {
    window.removeEventListener("paste", handlePaste);
    for (const it of stitchItems) it.bitmap.close();
    stitchItems = [];
  };
}
