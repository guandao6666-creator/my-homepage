/**
 * Guandao OS 1.7 · 极光流程图与架构图工坊（Aurora Diagram Studio）
 *
 * 100% 纯 DOM + HiDPI Canvas 2D，零 innerHTML / 零外部依赖：
 * - 左侧：Mermaid 子集实时编辑器 + 快捷插入芯片 + 5 套开箱工程模板 + 语法诊断
 * - 右侧：支持拖拽平移、滚轮/按钮缩放与自适应居中的高清画布，4 套配色主题
 * - 导出：纯矢量 SVG、2x 高清 PNG（无跨域污染）、复制 Mermaid 源码、一键存 Notes
 */

import { ls, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  DIAGRAM_TEMPLATES,
  DIAGRAM_THEMES,
  diagramToSvg,
  layoutDiagram,
  parseDiagram,
  type DiagramLayout,
  type DiagramTheme,
  type DiagramThemeId,
} from "./diagram-engine";

const STORAGE_KEY = "guandao.os36.diagram.v1";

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

function drawRoundedRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  height: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, height / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + height, rad);
  c.arcTo(x + w, y + height, x, y + height, rad);
  c.arcTo(x, y + height, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function drawArrowHead(c: CanvasRenderingContext2D, fx: number, fy: number, tx: number, ty: number, color: string) {
  const angle = Math.atan2(ty - fy, tx - fx);
  const len = 9;
  c.save();
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(tx, ty);
  c.lineTo(tx - len * Math.cos(angle - Math.PI / 6), ty - len * Math.sin(angle - Math.PI / 6));
  c.lineTo(tx - len * Math.cos(angle + Math.PI / 6), ty - len * Math.sin(angle + Math.PI / 6));
  c.closePath();
  c.fill();
  c.restore();
}

function paintDiagramOnCanvas(
  c: CanvasRenderingContext2D,
  layout: DiagramLayout,
  th: DiagramTheme,
  offsetX: number,
  offsetY: number,
  scale: number,
  canvasW: number,
  canvasH: number,
) {
  c.save();
  c.fillStyle = th.bg;
  c.fillRect(0, 0, canvasW, canvasH);

  // 背景网格
  const step = Math.max(14, 24 * scale);
  c.strokeStyle = th.grid;
  c.lineWidth = 1;
  c.beginPath();
  for (let x = ((offsetX % step) + step) % step; x < canvasW; x += step) {
    c.moveTo(x, 0);
    c.lineTo(x, canvasH);
  }
  for (let y = ((offsetY % step) + step) % step; y < canvasH; y += step) {
    c.moveTo(0, y);
    c.lineTo(canvasW, y);
  }
  c.stroke();

  c.translate(offsetX, offsetY);
  c.scale(scale, scale);
  c.font = '500 13px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
  c.textAlign = "center";
  c.textBaseline = "middle";

  if (layout.kind === "flowchart") {
    for (const g of layout.groups) {
      c.save();
      drawRoundedRect(c, g.x, g.y, g.w, g.h, 12);
      c.fillStyle = th.groupFill;
      c.fill();
      c.setLineDash([6, 4]);
      c.strokeStyle = th.groupStroke;
      c.lineWidth = 1.4;
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = th.groupText;
      c.textAlign = "left";
      c.font = '600 12px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
      c.fillText(g.title, g.x + 12, g.y + 16);
      c.restore();
    }

    for (const e of layout.edges) {
      c.save();
      c.strokeStyle = th.edgeStroke;
      c.lineWidth = e.style === "thick" ? 2.8 : 1.7;
      if (e.style === "dashed") c.setLineDash([6, 4]);
      c.beginPath();
      c.moveTo(e.x1, e.y1);
      c.quadraticCurveTo(e.cx, e.cy, e.x2, e.y2);
      c.stroke();
      c.setLineDash([]);
      drawArrowHead(c, e.cx, e.cy, e.x2, e.y2, th.edgeStroke);

      if (e.label) {
        c.font = '500 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
        const tw = c.measureText(e.label).width + 14;
        drawRoundedRect(c, e.lx - tw / 2, e.ly - 11, tw, 22, 6);
        c.fillStyle = th.edgeLabelBg;
        c.fill();
        c.strokeStyle = th.edgeStroke;
        c.globalAlpha = 0.4;
        c.lineWidth = 1;
        c.stroke();
        c.globalAlpha = 1;
        c.fillStyle = th.edgeLabelText;
        c.fillText(e.label, e.lx, e.ly);
      }
      c.restore();
    }

    for (const n of layout.nodes) {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      c.save();
      c.lineWidth = 1.8;
      c.strokeStyle = th.nodeStroke;

      if (n.shape === "diamond") {
        c.beginPath();
        c.moveTo(cx, n.y);
        c.lineTo(n.x + n.w, cy);
        c.lineTo(cx, n.y + n.h);
        c.lineTo(n.x, cy);
        c.closePath();
        c.fillStyle = th.nodeAccentFill;
        c.fill();
        c.stroke();
      } else if (n.shape === "circle") {
        c.beginPath();
        c.arc(cx, cy, Math.min(n.w, n.h) / 2, 0, Math.PI * 2);
        c.fillStyle = th.nodeAccentFill;
        c.fill();
        c.stroke();
      } else if (n.shape === "cylinder") {
        const ry = 8;
        c.beginPath();
        c.ellipse(cx, n.y + n.h - ry, n.w / 2, ry, 0, 0, Math.PI);
        c.lineTo(n.x, n.y + ry);
        c.ellipse(cx, n.y + ry, n.w / 2, ry, 0, Math.PI, Math.PI * 2);
        c.lineTo(n.x + n.w, n.y + n.h - ry);
        c.closePath();
        c.fillStyle = th.nodeFill;
        c.fill();
        c.stroke();
        c.beginPath();
        c.ellipse(cx, n.y + ry, n.w / 2, ry, 0, 0, Math.PI * 2);
        c.fillStyle = th.nodeAccentFill;
        c.fill();
        c.stroke();
      } else if (n.shape === "io") {
        const sk = 14;
        c.beginPath();
        c.moveTo(n.x + sk, n.y);
        c.lineTo(n.x + n.w, n.y);
        c.lineTo(n.x + n.w - sk, n.y + n.h);
        c.lineTo(n.x, n.y + n.h);
        c.closePath();
        c.fillStyle = th.nodeFill;
        c.fill();
        c.stroke();
      } else {
        drawRoundedRect(c, n.x, n.y, n.w, n.h, n.shape === "round" ? 22 : 10);
        c.fillStyle = th.nodeFill;
        c.fill();
        c.stroke();
      }

      c.fillStyle = th.nodeText;
      c.font = '500 13px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
      c.fillText(n.label, cx, cy);
      c.restore();
    }
  } else {
    for (const p of layout.participants) {
      const cx = p.x + p.w / 2;
      c.save();
      c.setLineDash([5, 5]);
      c.strokeStyle = th.nodeStroke;
      c.globalAlpha = 0.45;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(cx, p.y + p.h);
      c.lineTo(cx, p.lifelineEndY);
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;

      drawRoundedRect(c, p.x, p.y, p.w, p.h, 10);
      c.fillStyle = th.nodeAccentFill;
      c.fill();
      c.strokeStyle = th.nodeStroke;
      c.lineWidth = 1.8;
      c.stroke();
      c.fillStyle = th.nodeText;
      c.font = '600 13px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
      c.fillText(p.label, cx, p.y + p.h / 2);
      c.restore();
    }

    for (const ev of layout.events) {
      c.save();
      if (ev.kind === "note" && ev.boxX !== undefined && ev.boxW !== undefined) {
        drawRoundedRect(c, ev.boxX, ev.y - 16, ev.boxW, 32, 8);
        c.fillStyle = th.groupFill;
        c.fill();
        c.strokeStyle = th.groupStroke;
        c.lineWidth = 1.3;
        c.stroke();
        c.fillStyle = th.groupText;
        c.font = '500 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
        c.fillText(ev.label, ev.boxX + ev.boxW / 2, ev.y);
      } else if (ev.selfCall) {
        c.strokeStyle = th.edgeStroke;
        c.lineWidth = 1.7;
        c.beginPath();
        c.moveTo(ev.x1, ev.y - 8);
        c.lineTo(ev.x1 + 42, ev.y - 8);
        c.lineTo(ev.x1 + 42, ev.y + 12);
        c.lineTo(ev.x1, ev.y + 12);
        c.stroke();
        drawArrowHead(c, ev.x1 + 42, ev.y + 12, ev.x1, ev.y + 12, th.edgeStroke);
        c.textAlign = "left";
        c.fillStyle = th.edgeLabelText;
        c.font = '500 12px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
        c.fillText(ev.label, ev.x1 + 48, ev.y + 2);
      } else {
        c.strokeStyle = th.edgeStroke;
        c.lineWidth = 1.8;
        if (ev.dashed) c.setLineDash([6, 4]);
        c.beginPath();
        c.moveTo(ev.x1, ev.y);
        c.lineTo(ev.x2, ev.y);
        c.stroke();
        c.setLineDash([]);
        drawArrowHead(c, ev.x1, ev.y, ev.x2, ev.y, th.edgeStroke);
        c.fillStyle = th.edgeLabelText;
        c.font = '500 12px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
        c.fillText(ev.label, (ev.x1 + ev.x2) / 2, ev.y - 11);
      }
      c.restore();
    }
  }
  c.restore();
}

export const renderDiagramStudio = () =>
  `<div class="os36-diagram-root" data-os36-diagram style="height:100%;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"></div>`;

export function initDiagramStudio(win: HTMLElement, ctx: Ctx): () => void {
  const root = win.querySelector<HTMLElement>("[data-os36-diagram]");
  if (!root) return () => undefined;
  root.replaceChildren();

  let source = ls.str(STORAGE_KEY) || DIAGRAM_TEMPLATES.auth.code;
  let themeId: DiagramThemeId = "aurora";
  let zoom = 1;
  let panX = 24;
  let panY = 24;
  let currentLayout: DiagramLayout = layoutDiagram(parseDiagram(source));

  const btnStyle =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";

  const toolbar = h("div");
  toolbar.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;background:rgba(15,23,42,.24);";

  const leftTools = h("div");
  leftTools.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
  const tplSelect = h("select");
  tplSelect.style.cssText =
    "padding:4px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.55);color:inherit;font:inherit;font-size:11.5px;";
  tplSelect.append(h("option", { value: "" }, "加载图表模板…"));
  for (const [id, t] of Object.entries(DIAGRAM_TEMPLATES)) {
    tplSelect.append(h("option", { value: id }, t.name));
  }
  tplSelect.addEventListener("change", () => {
    const key = tplSelect.value as keyof typeof DIAGRAM_TEMPLATES | "";
    if (!key) return;
    source = DIAGRAM_TEMPLATES[key].code;
    textarea.value = source;
    ls.setStr(STORAGE_KEY, source);
    reparseAndFit();
    tplSelect.value = "";
  });

  const themeSelect = h("select");
  themeSelect.style.cssText = tplSelect.style.cssText;
  for (const th of Object.values(DIAGRAM_THEMES)) {
    themeSelect.append(h("option", { value: th.id }, `主题：${th.label}`));
  }
  themeSelect.addEventListener("change", () => {
    themeId = themeSelect.value as DiagramThemeId;
    draw();
  });

  const statBadge = h("span");
  statBadge.style.cssText = "font-size:11px;opacity:.8;";
  leftTools.append(tplSelect, themeSelect, statBadge);

  const rightTools = h("div");
  rightTools.style.cssText = "display:flex;align-items:center;gap:5px;flex-wrap:wrap;";

  const zoomOutBtn = h("button", { type: "button", title: "缩小" }, "−");
  const fitBtn = h("button", { type: "button", title: "适应画布" }, "适应");
  const zoomInBtn = h("button", { type: "button", title: "放大" }, "+");
  const svgBtn = h("button", { type: "button" }, "⬇️ SVG");
  const pngBtn = h("button", { type: "button" }, "🖼️ 2x PNG");
  const notesBtn = h("button", { type: "button" }, "📝 存 Notes");
  for (const b of [zoomOutBtn, fitBtn, zoomInBtn, svgBtn, pngBtn, notesBtn]) b.style.cssText = btnStyle;

  zoomOutBtn.addEventListener("click", () => { zoom = Math.max(0.35, zoom * 0.85); draw(); });
  zoomInBtn.addEventListener("click", () => { zoom = Math.min(2.6, zoom * 1.18); draw(); });
  fitBtn.addEventListener("click", () => fitToCanvas());
  svgBtn.addEventListener("click", () => {
    const svg = diagramToSvg(currentLayout, themeId);
    downloadBlob(`guandao-diagram-${Date.now()}.svg`, new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    ctx.toast("已导出矢量 SVG 图表");
  });
  pngBtn.addEventListener("click", () => {
    const off = document.createElement("canvas");
    const scale = 2;
    off.width = Math.max(1, Math.round(currentLayout.width * scale));
    off.height = Math.max(1, Math.round(currentLayout.height * scale));
    const c2d = off.getContext("2d");
    if (!c2d) return;
    paintDiagramOnCanvas(c2d, currentLayout, DIAGRAM_THEMES[themeId], 0, 0, scale, off.width, off.height);
    off.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(`guandao-diagram-${Date.now()}@2x.png`, blob);
      ctx.toast("已导出 2x 高清 PNG 图表");
    }, "image/png");
  });
  notesBtn.addEventListener("click", () => {
    saveMarkdownToNotes({
      title: `图表草稿（${currentLayout.kind === "sequence" ? "时序图" : "流程图"}）`,
      body: `\`\`\`mermaid\n${source.trim()}\n\`\`\``,
      tags: ["流程图", "架构图"],
    });
    ctx.toast("已将 Mermaid 源码存入 Guandao Notes 收集箱");
  });

  rightTools.append(zoomOutBtn, fitBtn, zoomInBtn, svgBtn, pngBtn, notesBtn);
  toolbar.append(leftTools, rightTools);

  /* 主体双栏 */
  const split = h("div");
  split.style.cssText = "flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,38%) 1fr;overflow:hidden;";

  const leftPane = h("div");
  leftPane.style.cssText =
    "display:flex;flex-direction:column;min-height:0;border-right:1px solid rgba(255,255,255,.1);padding:10px;gap:8px;background:rgba(15,23,42,.2);";

  const quickBar = h("div");
  quickBar.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;";
  const snippets: Array<[string, string]> = [
    ["+ 步骤", "\n  X[新步骤] --> Y[下一步]"],
    ["+ 判断", "\n  D{条件判断?} -->|是| Y[执行]"],
    ["+ 数据库", "\n  DB[(数据库)]"],
    ["+ 虚线", "\n  A -.->|异步| B"],
    ["+ 分组", "\n  subgraph 子模块\n    M1[服务 A] --> M2[服务 B]\n  end"],
  ];
  for (const [label, snip] of snippets) {
    const b = h("button", { type: "button" }, label);
    b.style.cssText =
      "padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:inherit;font:inherit;font-size:11px;cursor:pointer;";
    b.addEventListener("click", () => {
      textarea.value += snip;
      source = textarea.value;
      ls.setStr(STORAGE_KEY, source);
      reparseAndDraw();
    });
    quickBar.append(b);
  }

  const textarea = h("textarea", { spellcheck: "false" });
  textarea.value = source;
  textarea.style.cssText =
    "flex:1;min-height:0;width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(2,6,23,.52);color:inherit;font-family:var(--font-mono,monospace);font-size:12px;line-height:1.55;resize:none;outline:none;";
  textarea.addEventListener("input", () => {
    source = textarea.value;
    ls.setStr(STORAGE_KEY, source);
    reparseAndDraw();
  });

  const warnBox = h("div");
  warnBox.style.cssText = "font-size:11px;opacity:.82;min-height:16px;";
  leftPane.append(quickBar, textarea, warnBox);

  const stage = h("div");
  stage.style.cssText = "position:relative;min-height:0;overflow:hidden;cursor:grab;";
  const canvas = h("canvas");
  canvas.style.cssText = "width:100%;height:100%;display:block;";
  stage.append(canvas);

  split.append(leftPane, stage);
  root.append(toolbar, split);

  function fitToCanvas() {
    const rect = stage.getBoundingClientRect();
    const cw = Math.max(300, rect.width);
    const ch = Math.max(240, rect.height);
    const s = Math.min(1.15, (cw - 32) / Math.max(1, currentLayout.width), (ch - 32) / Math.max(1, currentLayout.height));
    zoom = Math.max(0.4, Math.min(1.5, s));
    panX = (cw - currentLayout.width * zoom) / 2;
    panY = (ch - currentLayout.height * zoom) / 2;
    draw();
  }

  function draw() {
    const rect = stage.getBoundingClientRect();
    const cw = Math.max(300, Math.round(rect.width));
    const ch = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== cw * dpr || canvas.height !== ch * dpr) {
      canvas.width = cw * dpr;
      canvas.height = ch * dpr;
    }
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    c2d.save();
    c2d.scale(dpr, dpr);
    paintDiagramOnCanvas(c2d, currentLayout, DIAGRAM_THEMES[themeId], panX, panY, zoom, cw, ch);
    c2d.restore();
  }

  function reparseAndDraw() {
    const parsed = parseDiagram(source);
    currentLayout = layoutDiagram(parsed);
    if (currentLayout.kind === "flowchart") {
      statBadge.textContent = `流程图 · ${currentLayout.nodes.length} 节点 · ${currentLayout.edges.length} 连线`;
    } else {
      statBadge.textContent = `时序图 · ${currentLayout.participants.length} 角色 · ${currentLayout.events.length} 消息`;
    }
    warnBox.textContent = currentLayout.warnings.length
      ? `⚠ ${currentLayout.warnings[0]}`
      : "✓ 语法正常 · 滚轮缩放 / 拖拽画布平移";
    draw();
  }

  function reparseAndFit() {
    reparseAndDraw();
    fitToCanvas();
  }

  // 拖拽平移与滚轮缩放
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    stage.style.cursor = "grabbing";
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    panX += e.clientX - lastX;
    panY += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    draw();
  };
  const onUp = () => {
    dragging = false;
    stage.style.cursor = "grab";
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    zoom = Math.max(0.35, Math.min(2.6, zoom * factor));
    draw();
  };

  stage.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  stage.addEventListener("wheel", onWheel, { passive: false });

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => draw()) : null;
  ro?.observe(stage);

  reparseAndDraw();
  window.requestAnimationFrame(() => fitToCanvas());

  return () => {
    ro?.disconnect();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
}
