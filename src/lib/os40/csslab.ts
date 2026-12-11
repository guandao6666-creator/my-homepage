/**
 * Guandao OS 1.11 · 极光 CSS 布局、多层阴影与动效工坊（Aurora CSS Layout & Motion Studio）
 *
 * 100% 纯 DOM + HiDPI Canvas，零 innerHTML / 零 URL Sink：
 *   - Tab 1：CSS Grid 可视化网格与 Bento 编辑器（CSS + Tailwind v4 一键导出）
 *   - Tab 2：Flexbox 弹性布局交互工坊
 *   - Tab 3：多层 Box-Shadow 与 Apple 液态玻璃参数实验室
 *   - Tab 4：Cubic-Bezier 交互拖拽曲线编辑器 + 实时竞速动画对比
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  BEZIER_PRESETS,
  buildBoxShadowValue,
  evaluateCubicBezier,
  formatBezierCss,
  generateFlexCss,
  generateGlassCardCss,
  generateGridCss,
  GRID_PRESETS,
  SHADOW_PRESETS,
  type FlexConfig,
  type GlassShadowPreset,
  type GridConfig,
} from "./css-engine";

export const renderCssLabStudio = (): string =>
  `<div data-csslab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

const ACCENTS = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#60a5fa"];

export function initCssLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-csslab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: "grid" | "flex" | "shadow" | "bezier" = "grid";
  let gridCfg: GridConfig = structuredClone(GRID_PRESETS[0].config);
  let flexCfg: FlexConfig = {
    direction: "row",
    justify: "space-between",
    align: "center",
    wrap: "wrap",
    gap: 12,
    items: [
      { label: "导航 Logo", grow: 0, order: 0 },
      { label: "搜索框 Flex-1", grow: 1, order: 0 },
      { label: "操作按钮", grow: 0, order: 0 },
    ],
  };
  let shadowCfg: GlassShadowPreset = structuredClone(SHADOW_PRESETS[0]);
  let bezier = { x1: 0.34, y1: 1.46, x2: 0.64, y2: 1.0, durationMs: 560 };
  let rafId = 0;

  const stopAnim = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      ctx.toast(`已复制${label}`);
    } catch {
      ctx.toast("复制失败，请手动选中复制");
    }
  };

  const render = () => {
    stopAnim();
    root.replaceChildren();
    root.style.cssText =
      "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px 14px;box-sizing:border-box;overflow:hidden;font-size:12.5px;color:inherit;";

    const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;" });
    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const tabList: Array<{ id: typeof activeTab; label: string }> = [
      { id: "grid", label: "🧱 CSS Grid 网格" },
      { id: "flex", label: "↔️ Flexbox 弹性" },
      { id: "shadow", label: "🧊 多层阴影与玻璃" },
      { id: "bezier", label: "📈 贝塞尔动效曲线" },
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

    const saveBtn = el("button", {
      text: "📝 存代码片段至 Notes",
      css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.12);color:inherit;cursor:pointer;font-size:12px;",
    });
    saveBtn.type = "button";
    saveBtn.addEventListener("click", () => {
      let body = "";
      let title = "CSS 工坊代码片段";
      if (activeTab === "grid") {
        const g = generateGridCss(gridCfg);
        title = `CSS Grid 布局 (${gridCfg.cols}列)`;
        body = `# CSS Grid 布局\n\n\`\`\`css\n${g.css}\n\`\`\`\n\n## Tailwind v4\n\n\`\`\`html\n${g.tailwind}\n\`\`\``;
      } else if (activeTab === "flex") {
        const f = generateFlexCss(flexCfg);
        title = `Flexbox 弹性布局 (${flexCfg.direction})`;
        body = `# Flexbox 布局\n\n\`\`\`css\n${f.css}\n\`\`\`\n\n## Tailwind 类名\n\n\`${f.tailwind}\``;
      } else if (activeTab === "shadow") {
        title = `液态玻璃与阴影 (${shadowCfg.name})`;
        body = `# ${shadowCfg.name}\n\n\`\`\`css\n${generateGlassCardCss(shadowCfg)}\n\`\`\``;
      } else {
        title = `贝塞尔曲线 (${bezier.x1.toFixed(2)}, ${bezier.y1.toFixed(2)}, ${bezier.x2.toFixed(2)}, ${bezier.y2.toFixed(2)})`;
        body = `# 贝塞尔动效曲线\n\n\`\`\`css\n${formatBezierCss(bezier.x1, bezier.y1, bezier.x2, bezier.y2, bezier.durationMs)}\n\`\`\``;
      }
      saveMarkdownToNotes({ title, body, tags: ["CSS工坊", "前端设计"] });
      ctx.toast("已将 CSS 代码片段存入 Guandao Notes");
    });

    top.append(tabs, saveBtn);
    root.appendChild(top);

    const body = el("div", { css: "flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;" });
    root.appendChild(body);

    if (activeTab === "grid") {
      const ctrl = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      for (const p of GRID_PRESETS) {
        const b = el("button", {
          text: p.name,
          css: "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.4);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        b.type = "button";
        b.addEventListener("click", () => {
          gridCfg = structuredClone(p.config);
          render();
        });
        ctrl.appendChild(b);
      }

      const makeNum = (label: string, val: number, min: number, max: number, onChange: (n: number) => void) => {
        const w = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:12px;" });
        w.appendChild(el("span", { text: label }));
        const inp = el("input", {
          css: "width:54px;padding:4px 6px;border-radius:6px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;",
        });
        inp.type = "number";
        inp.min = String(min);
        inp.max = String(max);
        inp.value = String(val);
        inp.addEventListener("input", () => {
          onChange(Math.max(min, Math.min(max, Number(inp.value) || min)));
          render();
        });
        w.appendChild(inp);
        return w;
      };

      const addItemBtn = el("button", {
        text: "+ 添加网格块",
        css: "padding:5px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:11.5px;",
      });
      addItemBtn.type = "button";
      addItemBtn.addEventListener("click", () => {
        const idx = gridCfg.items.length + 1;
        gridCfg.items.push({
          id: `g-${Date.now()}`,
          label: `区块 ${idx}`,
          colSpan: 1,
          rowSpan: 1,
          accent: ACCENTS[idx % ACCENTS.length],
        });
        render();
      });

      ctrl.append(
        makeNum("列数", gridCfg.cols, 1, 8, (n) => (gridCfg.cols = n)),
        makeNum("间距px", gridCfg.gap, 0, 40, (n) => (gridCfg.gap = n)),
        makeNum("行高px", gridCfg.minRowHeight, 40, 160, (n) => (gridCfg.minRowHeight = n)),
        addItemBtn,
      );

      // Live Grid Preview
      const preview = el("div", {
        css: `display:grid;grid-template-columns:repeat(${gridCfg.cols},minmax(0,1fr));grid-auto-rows:minmax(${gridCfg.minRowHeight}px,auto);gap:${gridCfg.gap}px;padding:12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px dashed rgba(148,163,184,0.3);`,
      });
      gridCfg.items.forEach((item, idx) => {
        const cell = el("div", {
          css: `grid-column:span ${Math.min(gridCfg.cols, item.colSpan)} / span ${Math.min(gridCfg.cols, item.colSpan)};grid-row:span ${item.rowSpan} / span ${item.rowSpan};padding:8px 10px;border-radius:10px;background:rgba(15,23,42,0.65);border:1px solid ${item.accent};display:flex;flex-direction:column;justify-content:space-between;gap:6px;`,
        });
        const topRow = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:4px;" });
        topRow.appendChild(el("strong", { text: item.label, css: `font-size:12px;color:${item.accent};` }));
        const rm = el("button", {
          text: "×",
          css: "border:0;background:none;color:#fca5a5;cursor:pointer;font-size:14px;padding:0;",
        });
        rm.type = "button";
        rm.addEventListener("click", () => {
          gridCfg.items.splice(idx, 1);
          render();
        });
        topRow.appendChild(rm);

        const spanCtrl = el("div", { css: "display:flex;gap:4px;flex-wrap:wrap;font-size:11px;" });
        const mkSpan = (txt: string, fn: () => void) => {
          const sb = el("button", {
            text: txt,
            css: "padding:2px 6px;border-radius:5px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.45);color:inherit;cursor:pointer;font-size:10.5px;",
          });
          sb.type = "button";
          sb.addEventListener("click", fn);
          return sb;
        };
        spanCtrl.append(
          mkSpan(`宽 ${item.colSpan}列 +`, () => {
            item.colSpan = item.colSpan >= gridCfg.cols ? 1 : item.colSpan + 1;
            render();
          }),
          mkSpan(`高 ${item.rowSpan}行 +`, () => {
            item.rowSpan = item.rowSpan >= 3 ? 1 : item.rowSpan + 1;
            render();
          }),
        );
        cell.append(topRow, spanCtrl);
        preview.appendChild(cell);
      });

      const gen = generateGridCss(gridCfg);
      const codeGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:10px;" });
      const makeCodeCard = (title: string, code: string) => {
        const c = el("div", {
          css: "padding:9px 10px;border-radius:10px;background:rgba(15,23,42,0.46);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:6px;",
        });
        const h = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
        h.appendChild(el("strong", { text: title, css: "font-size:12px;" }));
        const cp = el("button", {
          text: "复制",
          css: "padding:3px 8px;border-radius:6px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.14);color:inherit;cursor:pointer;font-size:11px;",
        });
        cp.type = "button";
        cp.addEventListener("click", () => copyText(code, title));
        h.appendChild(cp);
        const pre = el("pre", {
          text: code,
          css: "margin:0;font-family:monospace;font-size:11.5px;white-space:pre-wrap;max-height:150px;overflow:auto;opacity:.92;",
        });
        c.append(h, pre);
        return c;
      };
      codeGrid.append(makeCodeCard("标准 CSS 代码", gen.css), makeCodeCard("Tailwind v4 结构", gen.tailwind));
      body.append(ctrl, preview, codeGrid);
      return;
    }

    if (activeTab === "flex") {
      const ctrl = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      const mkSel = <T extends string>(label: string, val: T, opts: T[], onChange: (v: T) => void) => {
        const w = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:12px;" });
        w.appendChild(el("span", { text: label }));
        const s = el("select", {
          css: "padding:5px 7px;border-radius:7px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:11.5px;",
        });
        for (const o of opts) {
          const opt = el("option", { text: o });
          opt.value = o;
          opt.selected = o === val;
          s.appendChild(opt);
        }
        s.addEventListener("change", () => {
          onChange(s.value as T);
          render();
        });
        w.appendChild(s);
        return w;
      };

      ctrl.append(
        mkSel("方向", flexCfg.direction, ["row", "column", "row-reverse", "column-reverse"], (v) => (flexCfg.direction = v)),
        mkSel(
          "主轴对齐",
          flexCfg.justify,
          ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"],
          (v) => (flexCfg.justify = v),
        ),
        mkSel(
          "交叉轴",
          flexCfg.align,
          ["stretch", "flex-start", "center", "flex-end", "baseline"],
          (v) => (flexCfg.align = v),
        ),
        mkSel("换行", flexCfg.wrap, ["nowrap", "wrap"], (v) => (flexCfg.wrap = v)),
      );

      const addBtn = el("button", {
        text: "+ 子项",
        css: "padding:5px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:11.5px;",
      });
      addBtn.type = "button";
      addBtn.addEventListener("click", () => {
        flexCfg.items.push({ label: `元素 ${flexCfg.items.length + 1}`, grow: 0, order: 0 });
        render();
      });
      ctrl.appendChild(addBtn);

      const stage = el("div", {
        css: `min-height:175px;padding:14px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px dashed rgba(148,163,184,0.3);display:flex;flex-direction:${flexCfg.direction};justify-content:${flexCfg.justify};align-items:${flexCfg.align};flex-wrap:${flexCfg.wrap};gap:${flexCfg.gap}px;`,
      });
      flexCfg.items.forEach((it, idx) => {
        const color = ACCENTS[idx % ACCENTS.length];
        const card = el("div", {
          css: `flex-grow:${it.grow};order:${it.order};padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.68);border:1px solid ${color};display:flex;flex-direction:column;gap:5px;min-width:105px;`,
        });
        card.appendChild(el("strong", { text: it.label, css: `color:${color};font-size:12px;` }));
        const row = el("div", { css: "display:flex;gap:5px;" });
        const gb = el("button", {
          text: `grow:${it.grow}`,
          css: "padding:2px 6px;border-radius:5px;border:1px solid rgba(148,163,184,0.28);background:transparent;color:inherit;cursor:pointer;font-size:11px;",
        });
        gb.type = "button";
        gb.addEventListener("click", () => {
          it.grow = (it.grow + 1) % 3;
          render();
        });
        const rm = el("button", {
          text: "删",
          css: "padding:2px 6px;border-radius:5px;border:1px solid rgba(248,113,113,0.3);background:transparent;color:#fca5a5;cursor:pointer;font-size:11px;",
        });
        rm.type = "button";
        rm.addEventListener("click", () => {
          flexCfg.items.splice(idx, 1);
          render();
        });
        row.append(gb, rm);
        card.appendChild(row);
        stage.appendChild(card);
      });

      const gen = generateFlexCss(flexCfg);
      const out = el("div", {
        css: "padding:10px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:6px;",
      });
      const copyRow = el("div", { css: "display:flex;gap:8px;" });
      const c1 = el("button", {
        text: "复制 CSS",
        css: "padding:4px 10px;border-radius:7px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      c1.type = "button";
      c1.addEventListener("click", () => copyText(gen.css, "Flexbox CSS"));
      const c2 = el("button", {
        text: "复制 Tailwind 类名",
        css: "padding:4px 10px;border-radius:7px;border:1px solid rgba(167,139,250,0.35);background:rgba(167,139,250,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      c2.type = "button";
      c2.addEventListener("click", () => copyText(gen.tailwind, "Tailwind 类名"));
      copyRow.append(c1, c2);
      out.append(
        copyRow,
        el("pre", { text: `${gen.css}\n\n/* Tailwind */\n${gen.tailwind}`, css: "margin:0;font-family:monospace;font-size:11.5px;white-space:pre-wrap;" }),
      );
      body.append(ctrl, stage, out);
      return;
    }

    if (activeTab === "shadow") {
      const presetBar = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      for (const p of SHADOW_PRESETS) {
        const b = el("button", {
          text: p.name,
          css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.42);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        b.type = "button";
        b.addEventListener("click", () => {
          shadowCfg = structuredClone(p);
          render();
        });
        presetBar.appendChild(b);
      }

      const split = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:stretch;" });

      // Live Glass Showcase
      const showcase = el("div", {
        css: "min-height:220px;border-radius:14px;background:radial-gradient(circle at 20% 20%,rgba(56,189,248,0.45),transparent 52%),radial-gradient(circle at 80% 80%,rgba(167,139,250,0.45),transparent 55%),#0f172a;display:flex;align-items:center;justify-content:center;padding:24px;",
      });
      const card = el("div", {
        css: `width:220px;padding:20px;border-radius:${shadowCfg.radius}px;background:rgba(255,255,255,${shadowCfg.glassBgAlpha.toFixed(2)});backdrop-filter:blur(${shadowCfg.glassBlur}px) saturate(160%);border:1px solid rgba(255,255,255,0.26);box-shadow:${buildBoxShadowValue(shadowCfg.layers).replace(/\n/g, " ")};color:${shadowCfg.glassBgAlpha > 0.65 ? "#0f172a" : "#f8fafc"};`,
      });
      card.append(
        el("div", { text: "Aurora Liquid Card", css: "font-weight:800;font-size:15px;" }),
        el("div", {
          text: `${shadowCfg.layers.length} 层投影 · 圆角 ${shadowCfg.radius}px · 模糊 ${shadowCfg.glassBlur}px`,
          css: "font-size:11.5px;opacity:.82;margin-top:6px;",
        }),
      );
      showcase.appendChild(card);

      // Sliders & Layer Editor
      const editor = el("div", { css: "display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:12px;background:rgba(15,23,42,0.4);border:1px solid rgba(148,163,184,0.2);" });
      const mkRange = (label: string, val: number, min: number, max: number, step: number, onChange: (n: number) => void) => {
        const r = el("label", { css: "display:flex;align-items:center;gap:8px;font-size:12px;" });
        r.appendChild(el("span", { text: `${label}: ${val}`, css: "min-width:96px;" }));
        const inp = el("input", { css: "flex:1;" });
        inp.type = "range";
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(val);
        inp.addEventListener("input", () => {
          onChange(Number(inp.value));
          render();
        });
        r.appendChild(inp);
        return r;
      };
      editor.append(
        mkRange("圆角 px", shadowCfg.radius, 0, 40, 1, (n) => (shadowCfg.radius = n)),
        mkRange("毛玻璃模糊", shadowCfg.glassBlur, 0, 40, 1, (n) => (shadowCfg.glassBlur = n)),
        mkRange("底色不透明度", shadowCfg.glassBgAlpha, 0.04, 1, 0.02, (n) => (shadowCfg.glassBgAlpha = n)),
      );

      const cssCode = generateGlassCardCss(shadowCfg);
      const cpBtn = el("button", {
        text: "📋 复制完整 CSS 代码",
        css: "align-self:flex-start;padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      cpBtn.type = "button";
      cpBtn.addEventListener("click", () => copyText(cssCode, "玻璃与阴影 CSS"));
      editor.append(
        cpBtn,
        el("pre", { text: cssCode, css: "margin:0;font-family:monospace;font-size:11px;white-space:pre-wrap;max-height:130px;overflow:auto;" }),
      );
      split.append(showcase, editor);
      body.append(presetBar, split);
      return;
    }

    // activeTab === "bezier"
    const pBar = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    for (const p of BEZIER_PRESETS) {
      const b = el("button", {
        text: p.name,
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.42);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      b.type = "button";
      b.addEventListener("click", () => {
        bezier = { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2, durationMs: p.durationMs };
        render();
      });
      pBar.appendChild(b);
    }

    const layout = el("div", { css: "display:grid;grid-template-columns:300px 1fr;gap:12px;align-items:start;" });

    // Interactive Canvas
    const canvasBox = el("div", {
      css: "padding:10px;border-radius:12px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.22);display:flex;flex-direction:column;align-items:center;gap:6px;",
    });
    const cvs = document.createElement("canvas");
    const size = 270;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cvs.width = size * dpr;
    cvs.height = size * dpr;
    cvs.style.cssText = `width:${size}px;height:${size}px;cursor:crosshair;touch-action:none;`;
    canvasBox.appendChild(cvs);
    canvasBox.appendChild(
      el("div", {
        text: `拖拽蓝/紫控制点调节曲线：(${bezier.x1.toFixed(2)}, ${bezier.y1.toFixed(2)}, ${bezier.x2.toFixed(2)}, ${bezier.y2.toFixed(2)})`,
        css: "font-size:11px;opacity:.8;font-family:monospace;text-align:center;",
      }),
    );

    const pad = 42;
    const plot = size - pad * 2;
    const toPx = (x: number, y: number): [number, number] => [pad + x * plot, size - pad - y * plot];
    const fromPx = (px: number, py: number): [number, number] => [
      Math.max(0, Math.min(1, (px - pad) / plot)),
      Math.max(-0.6, Math.min(1.6, (size - pad - py) / plot)),
    ];

    const drawCurve = (progressT = -1) => {
      const g = cvs.getContext("2d");
      if (!g) return;
      g.save();
      g.scale(dpr, dpr);
      g.clearRect(0, 0, size, size);

      // Grid
      g.strokeStyle = "rgba(148,163,184,0.16)";
      g.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const [gx] = toPx(t, 0);
        const [, gy] = toPx(0, t);
        g.beginPath();
        g.moveTo(gx, pad);
        g.lineTo(gx, size - pad);
        g.stroke();
        g.beginPath();
        g.moveTo(pad, gy);
        g.lineTo(size - pad, gy);
        g.stroke();
      }
      // Diagonal reference
      g.setLineDash([4, 4]);
      g.strokeStyle = "rgba(148,163,184,0.35)";
      g.beginPath();
      g.moveTo(...toPx(0, 0));
      g.lineTo(...toPx(1, 1));
      g.stroke();
      g.setLineDash([]);

      // Control arms
      const p0 = toPx(0, 0);
      const p1 = toPx(bezier.x1, bezier.y1);
      const p2 = toPx(bezier.x2, bezier.y2);
      const p3 = toPx(1, 1);

      g.strokeStyle = "rgba(56,189,248,0.55)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.lineTo(p1[0], p1[1]);
      g.stroke();

      g.strokeStyle = "rgba(167,139,250,0.55)";
      g.beginPath();
      g.moveTo(p3[0], p3[1]);
      g.lineTo(p2[0], p2[1]);
      g.stroke();

      // Bezier path
      g.strokeStyle = "#38bdf8";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
      g.stroke();

      // Handles
      for (const [pt, col] of [
        [p1, "#38bdf8"],
        [p2, "#a78bfa"],
      ] as Array<[[number, number], string]>) {
        g.fillStyle = col;
        g.beginPath();
        g.arc(pt[0], pt[1], 7, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#0f172a";
        g.lineWidth = 2;
        g.stroke();
      }

      if (progressT >= 0 && progressT <= 1) {
        const y = evaluateCubicBezier(progressT, bezier.x1, bezier.y1, bezier.x2, bezier.y2);
        const [bx, by] = toPx(progressT, y);
        g.fillStyle = "#34d399";
        g.beginPath();
        g.arc(bx, by, 5.5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    };
    drawCurve();

    let dragging: 1 | 2 | null = null;
    const onPointerDown = (e: PointerEvent) => {
      const rect = cvs.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const p1 = toPx(bezier.x1, bezier.y1);
      const p2 = toPx(bezier.x2, bezier.y2);
      const d1 = Math.hypot(px - p1[0], py - p1[1]);
      const d2 = Math.hypot(px - p2[0], py - p2[1]);
      if (d1 < 22 || d2 < 22) {
        dragging = d1 <= d2 ? 1 : 2;
        cvs.setPointerCapture(e.pointerId);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const rect = cvs.getBoundingClientRect();
      const [nx, ny] = fromPx(e.clientX - rect.left, e.clientY - rect.top);
      if (dragging === 1) {
        bezier.x1 = Number(nx.toFixed(2));
        bezier.y1 = Number(ny.toFixed(2));
      } else {
        bezier.x2 = Number(nx.toFixed(2));
        bezier.y2 = Number(ny.toFixed(2));
      }
      drawCurve();
      codePre.textContent = formatBezierCss(bezier.x1, bezier.y1, bezier.x2, bezier.y2, bezier.durationMs);
    };
    const onPointerUp = () => {
      dragging = null;
    };
    cvs.addEventListener("pointerdown", onPointerDown);
    cvs.addEventListener("pointermove", onPointerMove);
    cvs.addEventListener("pointerup", onPointerUp);

    // Right: Race track + CSS
    const right = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const raceCard = el("div", {
      css: "padding:12px;border-radius:12px;background:rgba(15,23,42,0.44);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:10px;",
    });
    const raceHead = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
    raceHead.appendChild(el("strong", { text: "🏁 实时竞速对比（你的曲线 vs 线性）" }));
    const playBtn = el("button", {
      text: "▶ 播放对比",
      css: "padding:5px 12px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#34d399);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
    });
    playBtn.type = "button";
    raceHead.appendChild(playBtn);

    const makeTrack = (label: string, color: string) => {
      const wrap = el("div", { css: "display:flex;flex-direction:column;gap:4px;" });
      wrap.appendChild(el("span", { text: label, css: "font-size:11px;opacity:.78;" }));
      const track = el("div", {
        css: "position:relative;height:26px;border-radius:999px;background:rgba(15,23,42,0.65);border:1px solid rgba(148,163,184,0.18);",
      });
      const ball = el("div", {
        css: `position:absolute;top:3px;left:4px;width:20px;height:20px;border-radius:999px;background:${color};box-shadow:0 0 12px ${color};`,
      });
      track.appendChild(ball);
      wrap.appendChild(track);
      return { wrap, track, ball };
    };
    const tCustom = makeTrack("自定义曲线", "#38bdf8");
    const tLinear = makeTrack("Linear 匀速参照", "#94a3b8");

    playBtn.addEventListener("click", () => {
      stopAnim();
      const start = performance.now();
      const maxDx = Math.max(80, tCustom.track.clientWidth - 28);
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / bezier.durationMs);
        const y = evaluateCubicBezier(t, bezier.x1, bezier.y1, bezier.x2, bezier.y2);
        tCustom.ball.style.transform = `translateX(${(y * maxDx).toFixed(1)}px)`;
        tLinear.ball.style.transform = `translateX(${(t * maxDx).toFixed(1)}px)`;
        drawCurve(t);
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          rafId = 0;
        }
      };
      rafId = requestAnimationFrame(step);
    });

    raceCard.append(raceHead, tCustom.wrap, tLinear.wrap);

    const codePre = el("pre", {
      text: formatBezierCss(bezier.x1, bezier.y1, bezier.x2, bezier.y2, bezier.durationMs),
      css: "margin:0;padding:10px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.2);font-family:monospace;font-size:11.5px;white-space:pre-wrap;",
    });
    const cpBez = el("button", {
      text: "📋 复制曲线与 Keyframes CSS",
      css: "align-self:flex-start;padding:5px 11px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
    });
    cpBez.type = "button";
    cpBez.addEventListener("click", () => copyText(codePre.textContent || "", "贝塞尔动效 CSS"));

    right.append(raceCard, cpBez, codePre);
    layout.append(canvasBox, right);
    body.append(pBar, layout);
  };

  render();
  return () => {
    stopAnim();
    root.replaceChildren();
  };
}
