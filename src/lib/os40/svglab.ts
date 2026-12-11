/**
 * Guandao OS 1.11 · 极光矢量图形、徽章与 SVG 瘦身工坊（Aurora SVG & Asset Foundry）
 *
 * 100% 纯 DOM (`createElementNS` + Canvas 2D)，零 innerHTML / 零 URL Sink：
 *   - Tab 1：Shields 风格开源项目 / 博客矢量 SVG 徽章工坊（实时 SVG 预览、批量预设、直出 .svg）
 *   - Tab 2：多层极光波浪分隔线 & 有机 Blob 矢量背景生成器（种子随机、直出 .svg）
 *   - Tab 3：纯前端 SVG 代码瘦身与 JSX 转换器（精确字节压缩统计、去除编辑器冗余）
 *   - Tab 4：App Icon / Favicon 图标包工坊（16/32/64/180/512 多尺寸预览、SVG + 512px PNG 导出）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildAppIconSvg,
  buildBlobSvg,
  buildShieldBadgeSvg,
  buildWaveSvg,
  computeBadgeGeometry,
  generateBlobPath,
  generateWaveLayers,
  optimizeSvgSource,
  type AppIconSpec,
  type BadgeSpec,
  type WaveSpec,
} from "./svg-engine";

export const renderSvgLabStudio = (): string =>
  `<div data-svglab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      n.setAttribute(k, String(v));
    }
  }
  if (text !== undefined) n.textContent = text;
  return n;
}

function renderBadgeSvgNode(spec: BadgeSpec): SVGSVGElement {
  const g = computeBadgeGeometry(spec);
  const ty = Math.round(g.height * 0.68);
  const svg = svgEl("svg", {
    width: g.width * 1.5,
    height: g.height * 1.5,
    viewBox: `0 0 ${g.width} ${g.height}`,
  });
  const defs = svgEl("defs");
  const clip = svgEl("clipPath", { id: "gd-badge-clip" });
  clip.appendChild(svgEl("rect", { width: g.width, height: g.height, rx: g.radius, fill: "#ffffff" }));
  defs.appendChild(clip);
  svg.appendChild(defs);

  const grp = svgEl("g", { "clip-path": "url(#gd-badge-clip)" });
  grp.append(
    svgEl("rect", { width: g.leftWidth, height: g.height, fill: spec.labelBg }),
    svgEl("rect", { x: g.leftWidth, width: g.rightWidth, height: g.height, fill: spec.valueBg }),
  );
  const txtGrp = svgEl("g", {
    fill: "#ffffff",
    "text-anchor": "middle",
    "font-family": "-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif",
    "font-size": g.fontSize,
    "font-weight": spec.style === "bold" ? "700" : "600",
  });
  txtGrp.append(
    svgEl("text", { x: (g.leftWidth / 2).toFixed(1), y: ty }, g.labelText),
    svgEl("text", { x: (g.leftWidth + g.rightWidth / 2).toFixed(1), y: ty }, g.valueText),
  );
  svg.append(grp, txtGrp);
  return svg;
}

function drawRoundedRect(ctx2d: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx2d.beginPath();
  ctx2d.moveTo(x + rr, y);
  ctx2d.arcTo(x + w, y, x + w, y + h, rr);
  ctx2d.arcTo(x + w, y + h, x, y + h, rr);
  ctx2d.arcTo(x, y + h, x, y, rr);
  ctx2d.arcTo(x, y, x + w, y, rr);
  ctx2d.closePath();
}

const SAMPLE_DIRTY_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Inkscape 1.3 -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 120 120" width="120" height="120">
  <metadata>author: demo</metadata>
  <g></g>
  <g inkscape:label="Layer 1">
    <circle cx="60.00000" cy="60.00000" r="46.123456" fill="#38bdf8" fill-opacity="0.90000" stroke="#ffffff" stroke-width="4.0000"/>
    <path d="M 38.12345 62.50000 L 54.00000 78.25000 L 84.87654 44.12500" fill="none" stroke="#0f172a" stroke-width="7.5000" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;

export function initSvgLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-svglab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: "badge" | "wave" | "opt" | "icon" = "badge";
  let badge: BadgeSpec = {
    label: "Guandao OS",
    value: "v1.11 Vega",
    labelBg: "#334155",
    valueBg: "#0284c7",
    style: "flat",
  };
  let shapeMode: "wave" | "blob" = "wave";
  let waveSpec: WaveSpec = {
    width: 1200,
    height: 240,
    layers: 3,
    peaks: 4,
    seed: 2026,
    colorStart: "#38bdf8",
    colorEnd: "#818cf8",
    flip: false,
  };
  let blobSeed = 108;
  let blobPoints = 8;
  let blobVar = 0.28;

  let optInput = SAMPLE_DIRTY_SVG;
  let optPrecision = 1;
  let optCollapse = true;

  let iconSpec: AppIconSpec = {
    glyph: "G",
    shape: "squircle",
    bgStart: "#0ea5e9",
    bgEnd: "#6366f1",
    fgColor: "#ffffff",
    borderGlow: true,
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      ctx.toast(`已复制${label}`);
    } catch {
      ctx.toast("复制失败，请手动复制");
    }
  };

  const exportIconPng = (spec: AppIconSpec, size: number) => {
    const cvs = document.createElement("canvas");
    cvs.width = size;
    cvs.height = size;
    const g = cvs.getContext("2d");
    if (!g) return;
    const rx = spec.shape === "circle" ? size / 2 : spec.shape === "squircle" ? Math.round(size * 0.24) : Math.round(size * 0.14);
    const grad = g.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, spec.bgStart);
    grad.addColorStop(1, spec.bgEnd);
    drawRoundedRect(g, 0, 0, size, size, rx);
    g.fillStyle = grad;
    g.fill();
    if (spec.borderGlow) {
      const inset = Math.round(size * 0.02);
      drawRoundedRect(g, inset, inset, size - inset * 2, size - inset * 2, Math.max(0, rx - inset));
      g.strokeStyle = "rgba(255,255,255,0.34)";
      g.lineWidth = Math.max(2, Math.round(size * 0.015));
      g.stroke();
    }
    const fontSize = Math.round(size * (spec.glyph.length > 2 ? 0.34 : 0.48));
    g.fillStyle = spec.fgColor;
    g.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(spec.glyph || "G", size / 2, size * 0.53);
    cvs.toBlob((blob) => {
      if (blob) {
        downloadBlob(`app-icon-${size}x${size}.png`, blob);
        ctx.toast(`已导出 ${size}×${size} 高清 PNG 图标`);
      }
    }, "image/png");
  };

  const render = () => {
    root.replaceChildren();
    root.style.cssText =
      "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px 14px;box-sizing:border-box;overflow:hidden;font-size:12.5px;color:inherit;";

    const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;" });
    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const tabList: Array<{ id: typeof activeTab; label: string }> = [
      { id: "badge", label: "🏷️ 矢量徽章" },
      { id: "wave", label: "🌊 波浪与有机 Blob" },
      { id: "opt", label: "🗜️ SVG 瘦身与 JSX" },
      { id: "icon", label: "🎨 App 图标包" },
    ];
    for (const t of tabList) {
      const on = activeTab === t.id;
      const b = el("button", {
        text: t.label,
        css: `padding:6px 11px;border-radius:9px;border:1px solid ${on ? "#38bdf8" : "rgba(148,163,184,0.25)"};background:${on ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.34)"};color:inherit;font-weight:${on ? "700" : "500"};cursor:pointer;font-size:12px;`,
      });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = t.id;
        render();
      });
      tabs.appendChild(b);
    }
    top.appendChild(tabs);
    root.appendChild(top);

    const body = el("div", { css: "flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;" });
    root.appendChild(body);

    if (activeTab === "badge") {
      const presets: Array<{ name: string; spec: BadgeSpec }> = [
        { name: "版本徽章", spec: { label: "Guandao OS", value: "v1.11 Vega", labelBg: "#334155", valueBg: "#0284c7", style: "flat" } },
        { name: "构建通过", spec: { label: "build", value: "passing", labelBg: "#475569", valueBg: "#16a34a", style: "flat" } },
        { name: "开源协议", spec: { label: "LICENSE", value: "MIT", labelBg: "#1e293b", valueBg: "#7c3aed", style: "bold" } },
        { name: "胶囊状态", spec: { label: "Edge", value: "Cloudflare Workers", labelBg: "#0f172a", valueBg: "#ea580c", style: "pill" } },
      ];
      const pRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
      for (const p of presets) {
        const b = el("button", {
          text: p.name,
          css: "padding:4px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.4);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        b.type = "button";
        b.addEventListener("click", () => {
          badge = { ...p.spec };
          render();
        });
        pRow.appendChild(b);
      }

      const stage = el("div", {
        css: "padding:26px;border-radius:12px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.22);display:flex;justify-content:center;align-items:center;",
      });
      stage.appendChild(renderBadgeSvgNode(badge));

      const ctrl = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:8px;" });
      const mkTxt = (label: string, val: string, onChange: (v: string) => void) => {
        const l = el("label", { css: "display:flex;flex-direction:column;gap:4px;font-size:11.5px;" });
        l.appendChild(el("span", { text: label }));
        const inp = el("input", {
          css: "padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;",
        });
        inp.value = val;
        inp.addEventListener("input", () => {
          onChange(inp.value);
          stage.replaceChildren(renderBadgeSvgNode(badge));
          codePre.textContent = buildShieldBadgeSvg(badge);
        });
        l.appendChild(inp);
        return l;
      };
      const mkColor = (label: string, val: string, onChange: (v: string) => void) => {
        const l = el("label", { css: "display:flex;flex-direction:column;gap:4px;font-size:11.5px;" });
        l.appendChild(el("span", { text: label }));
        const inp = el("input", { css: "width:100%;height:32px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:transparent;cursor:pointer;" });
        inp.type = "color";
        inp.value = val;
        inp.addEventListener("input", () => {
          onChange(inp.value);
          stage.replaceChildren(renderBadgeSvgNode(badge));
          codePre.textContent = buildShieldBadgeSvg(badge);
        });
        l.appendChild(inp);
        return l;
      };
      const styleSel = el("select", {
        css: "padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;",
      });
      for (const [k, lb] of [
        ["flat", "Flat 经典扁平"],
        ["pill", "Pill 圆角胶囊"],
        ["bold", "For-the-Badge 醒目大写"],
      ] as const) {
        const o = el("option", { text: lb });
        o.value = k;
        o.selected = badge.style === k;
        styleSel.appendChild(o);
      }
      styleSel.addEventListener("change", () => {
        badge.style = styleSel.value as BadgeSpec["style"];
        render();
      });
      const styleWrap = el("label", { css: "display:flex;flex-direction:column;gap:4px;font-size:11.5px;" });
      styleWrap.append(el("span", { text: "徽章风格" }), styleSel);

      ctrl.append(
        mkTxt("左侧标签", badge.label, (v) => (badge.label = v)),
        mkTxt("右侧数值", badge.value, (v) => (badge.value = v)),
        mkColor("左侧底色", badge.labelBg, (v) => (badge.labelBg = v)),
        mkColor("右侧底色", badge.valueBg, (v) => (badge.valueBg = v)),
        styleWrap,
      );

      const actRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
      const dlSvg = el("button", {
        text: "⬇️ 下载 .svg 矢量徽章",
        css: "padding:6px 12px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
      });
      dlSvg.type = "button";
      dlSvg.addEventListener("click", () => {
        const svgStr = buildShieldBadgeSvg(badge);
        downloadBlob("shield-badge.svg", new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" }));
        ctx.toast("已导出矢量 SVG 徽章");
      });
      const cpSvg = el("button", {
        text: "📋 复制 SVG 源码",
        css: "padding:6px 12px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
      });
      cpSvg.type = "button";
      cpSvg.addEventListener("click", () => copyText(buildShieldBadgeSvg(badge), "SVG 源码"));
      actRow.append(dlSvg, cpSvg);

      const codePre = el("pre", {
        text: buildShieldBadgeSvg(badge),
        css: "margin:0;padding:10px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.2);font-family:monospace;font-size:11px;white-space:pre-wrap;max-height:160px;overflow:auto;",
      });
      body.append(pRow, stage, ctrl, actRow, codePre);
      return;
    }

    if (activeTab === "wave") {
      const modeRow = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
      for (const [m, lb] of [
        ["wave", "🌊 多层波浪分隔线"],
        ["blob", "🫧 有机 Blob 矢量图形"],
      ] as const) {
        const on = shapeMode === m;
        const b = el("button", {
          text: lb,
          css: `padding:5px 10px;border-radius:8px;border:1px solid ${on ? "#38bdf8" : "rgba(148,163,184,0.25)"};background:${on ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.36)"};color:inherit;cursor:pointer;font-size:12px;`,
        });
        b.type = "button";
        b.addEventListener("click", () => {
          shapeMode = m;
          render();
        });
        modeRow.appendChild(b);
      }
      const randBtn = el("button", {
        text: "🎲 随机换一组造型",
        css: "padding:5px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
      });
      randBtn.type = "button";
      randBtn.addEventListener("click", () => {
        if (shapeMode === "wave") waveSpec.seed = Math.floor(Math.random() * 99999);
        else blobSeed = Math.floor(Math.random() * 99999);
        render();
      });
      modeRow.appendChild(randBtn);

      const preview = el("div", {
        css: "padding:16px;border-radius:12px;background:rgba(15,23,42,0.5);border:1px solid rgba(148,163,184,0.22);display:flex;justify-content:center;align-items:center;min-height:190px;",
      });

      let svgCode = "";
      if (shapeMode === "wave") {
        svgCode = buildWaveSvg(waveSpec);
        const layers = generateWaveLayers(waveSpec);
        const svg = svgEl("svg", {
          viewBox: `0 0 ${waveSpec.width} ${waveSpec.height}`,
          preserveAspectRatio: "none",
          style: "width:100%;height:170px;display:block;border-radius:8px;",
        });
        const defs = svgEl("defs");
        const grad = svgEl("linearGradient", { id: "gd-wave-g", x1: "0%", y1: "0%", x2: "100%", y2: "0%" });
        grad.append(
          svgEl("stop", { offset: "0%", "stop-color": waveSpec.colorStart }),
          svgEl("stop", { offset: "100%", "stop-color": waveSpec.colorEnd }),
        );
        defs.appendChild(grad);
        svg.appendChild(defs);
        for (const ly of layers) {
          svg.appendChild(svgEl("path", { d: ly.d, fill: "url(#gd-wave-g)", "fill-opacity": ly.opacity }));
        }
        preview.appendChild(svg);
      } else {
        svgCode = buildBlobSvg(blobSeed, blobPoints, blobVar, waveSpec.colorStart, waveSpec.colorEnd);
        const d = generateBlobPath(blobSeed, blobPoints, 112, blobVar, 160, 160);
        const svg = svgEl("svg", { viewBox: "0 0 320 320", width: 200, height: 200 });
        const defs = svgEl("defs");
        const grad = svgEl("linearGradient", { id: "gd-blob-g", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
        grad.append(
          svgEl("stop", { offset: "0%", "stop-color": waveSpec.colorStart }),
          svgEl("stop", { offset: "100%", "stop-color": waveSpec.colorEnd }),
        );
        defs.appendChild(grad);
        svg.append(defs, svgEl("path", { d, fill: "url(#gd-blob-g)" }));
        preview.appendChild(svg);
      }

      const act = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      const dl = el("button", {
        text: "⬇️ 下载 .svg 矢量图",
        css: "padding:6px 12px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
      });
      dl.type = "button";
      dl.addEventListener("click", () => {
        downloadBlob(`aurora-${shapeMode}.svg`, new Blob([svgCode], { type: "image/svg+xml;charset=utf-8" }));
        ctx.toast("已导出矢量 SVG 文件");
      });
      const cp = el("button", {
        text: "📋 复制 SVG 源码",
        css: "padding:6px 12px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
      });
      cp.type = "button";
      cp.addEventListener("click", () => copyText(svgCode, "SVG 代码"));
      act.append(dl, cp);

      body.append(
        modeRow,
        preview,
        act,
        el("pre", {
          text: svgCode,
          css: "margin:0;padding:10px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.2);font-family:monospace;font-size:11px;white-space:pre-wrap;max-height:150px;overflow:auto;",
        }),
      );
      return;
    }

    if (activeTab === "opt") {
      const res = optimizeSvgSource(optInput, {
        precision: optPrecision,
        removeComments: true,
        removeMetadata: true,
        collapseWhitespace: optCollapse,
        removeEmptyGroups: true,
      });

      const bar = el("div", { css: "display:flex;gap:10px;align-items:center;flex-wrap:wrap;" });
      const precSel = el("select", {
        css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px;",
      });
      for (const p of [0, 1, 2, 3]) {
        const o = el("option", { text: `小数精度：${p} 位` });
        o.value = String(p);
        o.selected = p === optPrecision;
        precSel.appendChild(o);
      }
      precSel.addEventListener("change", () => {
        optPrecision = Number(precSel.value);
        render();
      });

      const colBtn = el("button", {
        text: optCollapse ? "✓ 压缩空白换行" : "保留缩进换行",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.4);color:inherit;cursor:pointer;font-size:12px;",
      });
      colBtn.type = "button";
      colBtn.addEventListener("click", () => {
        optCollapse = !optCollapse;
        render();
      });

      const statText = res.ok
        ? `瘦身成果：${res.beforeBytes} B → ${res.afterBytes} B（节省 ${res.savedPct}% · ${res.elementCount} 个图元 · viewBox ${res.viewBox}）`
        : `⚠️ ${res.error}`;
      bar.append(
        precSel,
        colBtn,
        el("span", { text: statText, css: `font-weight:700;color:${res.ok ? "#34d399" : "#fca5a5"};` }),
      );

      const grid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:1 1 auto;min-height:220px;" });
      const leftArea = el("textarea", {
        css: "width:100%;box-sizing:border-box;min-height:210px;padding:9px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.48);color:inherit;font-family:monospace;font-size:11.5px;",
      });
      leftArea.value = optInput;
      leftArea.addEventListener("input", () => {
        optInput = leftArea.value;
        render();
      });

      const rightBox = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
      const actRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
      const b1 = el("button", {
        text: "复制瘦身 SVG",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      b1.type = "button";
      b1.addEventListener("click", () => copyText(res.optimized, "瘦身后的 SVG"));
      const b2 = el("button", {
        text: "复制 React/JSX",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(167,139,250,0.35);background:rgba(167,139,250,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      b2.type = "button";
      b2.addEventListener("click", () => copyText(res.jsx, "React JSX 组件"));
      const b3 = el("button", {
        text: "⬇️ 下载优化 .svg",
        css: "padding:5px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:11.5px;",
      });
      b3.type = "button";
      b3.addEventListener("click", () => {
        if (!res.ok) return;
        downloadBlob("optimized.svg", new Blob([res.optimized], { type: "image/svg+xml;charset=utf-8" }));
        ctx.toast("已下载优化后的 SVG");
      });
      actRow.append(b1, b2, b3);

      const outPre = el("pre", {
        text: res.ok ? res.optimized : res.error || "",
        css: "margin:0;flex:1;padding:9px;border-radius:10px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.2);font-family:monospace;font-size:11.5px;white-space:pre-wrap;word-break:break-all;overflow:auto;",
      });
      rightBox.append(actRow, outPre);
      grid.append(leftArea, rightBox);
      body.append(bar, grid);
      return;
    }

    // activeTab === "icon"
    const split = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:12px;" });
    const previewCard = el("div", {
      css: "padding:16px;border-radius:12px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.22);display:flex;flex-direction:column;align-items:center;gap:14px;",
    });
    const sizesRow = el("div", { css: "display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;justify-content:center;" });
    for (const sz of [112, 64, 36, 20]) {
      const rx = iconSpec.shape === "circle" ? sz / 2 : iconSpec.shape === "squircle" ? Math.round(sz * 0.24) : Math.round(sz * 0.14);
      const wrap = el("div", { css: "display:flex;flex-direction:column;align-items:center;gap:4px;" });
      const tile = el("div", {
        text: iconSpec.glyph || "G",
        css: `width:${sz}px;height:${sz}px;border-radius:${rx}px;background:linear-gradient(135deg,${iconSpec.bgStart},${iconSpec.bgEnd});color:${iconSpec.fgColor};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${Math.round(sz * (iconSpec.glyph.length > 2 ? 0.34 : 0.48))}px;box-shadow:${iconSpec.borderGlow ? "inset 0 0 0 2px rgba(255,255,255,0.34)" : "none"};`,
      });
      wrap.append(tile, el("span", { text: `${sz}px`, css: "font-size:10.5px;opacity:.7;" }));
      sizesRow.appendChild(wrap);
    }
    previewCard.append(el("strong", { text: "多尺寸实时效果（桌面 / Favicon）" }), sizesRow);

    const ctrlCard = el("div", {
      css: "padding:12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px;",
    });
    const glyphInp = el("input", {
      css: "padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;font-size:13px;",
    });
    glyphInp.value = iconSpec.glyph;
    glyphInp.maxLength = 4;
    glyphInp.placeholder = "输入字母 / 汉字 / Emoji（最多 4 字符）";
    glyphInp.addEventListener("input", () => {
      iconSpec.glyph = glyphInp.value || "G";
      render();
    });

    const shapeSel = el("select", {
      css: "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;",
    });
    for (const [k, lb] of [
      ["squircle", "Apple 超椭圆 Squircle"],
      ["rounded", "现代圆角矩形"],
      ["circle", "正圆徽标"],
    ] as const) {
      const o = el("option", { text: lb });
      o.value = k;
      o.selected = iconSpec.shape === k;
      shapeSel.appendChild(o);
    }
    shapeSel.addEventListener("change", () => {
      iconSpec.shape = shapeSel.value as AppIconSpec["shape"];
      render();
    });

    const cRow = el("div", { css: "display:flex;gap:8px;align-items:center;" });
    const mkCol = (lbl: string, val: string, fn: (v: string) => void) => {
      const l = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:11.5px;" });
      l.appendChild(el("span", { text: lbl }));
      const i = el("input", { css: "width:34px;height:26px;border:0;background:transparent;cursor:pointer;" });
      i.type = "color";
      i.value = val;
      i.addEventListener("input", () => {
        fn(i.value);
        render();
      });
      l.appendChild(i);
      return l;
    };
    cRow.append(
      mkCol("起色", iconSpec.bgStart, (v) => (iconSpec.bgStart = v)),
      mkCol("终色", iconSpec.bgEnd, (v) => (iconSpec.bgEnd = v)),
      mkCol("字色", iconSpec.fgColor, (v) => (iconSpec.fgColor = v)),
    );

    const exportRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;" });
    const bSvg = el("button", {
      text: "⬇️ 导出 SVG 图标",
      css: "padding:6px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
    });
    bSvg.type = "button";
    bSvg.addEventListener("click", () => {
      downloadBlob("favicon.svg", new Blob([buildAppIconSvg(iconSpec, 512)], { type: "image/svg+xml;charset=utf-8" }));
      ctx.toast("已导出矢量 favicon.svg");
    });
    const b512 = el("button", {
      text: "⬇️ 512px PNG",
      css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(52,211,153,0.35);background:rgba(52,211,153,0.16);color:inherit;cursor:pointer;font-size:12px;",
    });
    b512.type = "button";
    b512.addEventListener("click", () => exportIconPng(iconSpec, 512));
    const b180 = el("button", {
      text: "⬇️ 180px Apple Touch",
      css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(167,139,250,0.35);background:rgba(167,139,250,0.16);color:inherit;cursor:pointer;font-size:12px;",
    });
    b180.type = "button";
    b180.addEventListener("click", () => exportIconPng(iconSpec, 180));
    const bNotes = el("button", {
      text: "📝 存图标规范至 Notes",
      css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.45);color:inherit;cursor:pointer;font-size:12px;",
    });
    bNotes.type = "button";
    bNotes.addEventListener("click", () => {
      const svg = buildAppIconSvg(iconSpec, 512);
      saveMarkdownToNotes({
        title: `App 图标设计 - ${iconSpec.glyph}`,
        body: `# App 图标规范\n\n- 渐变：\`${iconSpec.bgStart}\` → \`${iconSpec.bgEnd}\`\n- 形状：${iconSpec.shape}\n\n\`\`\`svg\n${svg}\n\`\`\``,
        tags: ["SVG工坊", "图标设计"],
      });
      ctx.toast("已将 SVG 图标规范存入 Notes");
    });
    exportRow.append(bSvg, b512, b180, bNotes);

    ctrlCard.append(el("strong", { text: "图标参数与离线导出" }), glyphInp, shapeSel, cRow, exportRow);
    split.append(previewCard, ctrlCard);
    body.appendChild(split);
  };

  render();
  return () => {
    root.replaceChildren();
  };
}
