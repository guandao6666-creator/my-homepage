/**
 * Guandao OS 1.7 · 极光色彩与设计令牌工坊（Aurora Color & Design Token Studio）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - Tab 1：OKLCH 感知色阶与令牌导出（50..950 色阶、CSS / Tailwind v4 / W3C DTCG JSON、存 Notes）
 * - Tab 2：WCAG 2.1 + APCA 无障碍对比度校验 + 一键自动修复 + 4 种色盲视觉模拟
 * - Tab 3：OKLCH 配色和谐方案（互补 / 类似 / 三等分 / 分裂互补 / 四色矩形）
 * - Tab 4：渐变与苹果风毛玻璃 CSS 生成器（实时预览卡片 + 一键复制代码）
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  apcaContrast,
  evaluateWcag,
  exportCssVariables,
  exportDtcgJson,
  exportTailwindV4Theme,
  generateHarmonies,
  generateShadeScale,
  parseHexColor,
  rgbToHex,
  rgbToHsl,
  rgbToOklch,
  simulateColorVision,
  suggestAccessibleColor,
  wcagContrastRatio,
  type VisionMode,
} from "./color-engine";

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

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export const renderColorLabStudio = () =>
  `<div class="os36-colorlab-root" data-os36-colorlab style="height:100%;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"></div>`;

export function initColorLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-os36-colorlab]");
  if (!root) return;
  root.replaceChildren();

  type TabId = "scale" | "contrast" | "harmony" | "glass";
  let activeTab: TabId = "scale";
  let baseHex = "#3b82f6";
  let tokenName = "brand";
  let exportFormat: "css" | "tw4" | "dtcg" = "css";

  let fgHex = "#e2e8f0";
  let bgHex = "#0f172a";
  let visionMode: VisionMode = "normal";

  let gradType: "linear" | "radial" | "conic" = "linear";
  let gradAngle = 135;
  let gradC1 = "#3b82f6";
  let gradC2 = "#8b5cf6";
  let gradC3 = "#06b6d4";
  let glassBlur = 18;
  let glassAlpha = 18;

  const btnStyle =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
  const inputStyle =
    "padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(15,23,42,.4);color:inherit;font-family:var(--font-mono,monospace);font-size:12px;outline:none;";

  const header = h("div");
  header.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;background:rgba(15,23,42,.24);";

  const tabBar = h("div");
  tabBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  const tabDefs: Array<{ id: TabId; label: string }> = [
    { id: "scale", label: "🎨 OKLCH 色阶与令牌" },
    { id: "contrast", label: "👁️ 无障碍对比 & 色盲模拟" },
    { id: "harmony", label: "🌈 配色和谐" },
    { id: "glass", label: "✨ 渐变与毛玻璃 CSS" },
  ];
  const tabBtns = new Map<TabId, HTMLButtonElement>();
  for (const t of tabDefs) {
    const b = h("button", { type: "button" }, t.label);
    b.style.cssText = btnStyle;
    b.addEventListener("click", () => {
      activeTab = t.id;
      syncTabs();
      renderBody();
    });
    tabBtns.set(t.id, b);
    tabBar.append(b);
  }
  header.append(tabBar);

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;";
  root.append(header, body);

  function syncTabs() {
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(59,130,246,.32)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(96,165,250,.55)" : "rgba(255,255,255,.15)";
      b.style.fontWeight = on ? "600" : "400";
    }
  }

  function renderScaleTab() {
    const rgb = parseHexColor(baseHex) ?? { r: 59, g: 130, b: 246 };
    const hsl = rgbToHsl(rgb);
    const ok = rgbToOklch(rgb);
    const scale = generateShadeScale(baseHex);

    const ctrlRow = h("div");
    ctrlRow.style.cssText =
      "display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);";

    const picker = h("input", { type: "color", value: baseHex });
    picker.style.cssText = "width:42px;height:36px;border:0;border-radius:8px;background:transparent;cursor:pointer;";
    const hexInput = h("input", { type: "text", value: baseHex, maxlength: "7" });
    hexInput.style.cssText = `${inputStyle}width:96px;`;
    const nameInput = h("input", { type: "text", value: tokenName, maxlength: "24", placeholder: "令牌名" });
    nameInput.style.cssText = `${inputStyle}width:105px;`;

    picker.addEventListener("input", () => {
      baseHex = picker.value;
      renderBody();
    });
    hexInput.addEventListener("change", () => {
      const parsed = parseHexColor(hexInput.value);
      if (parsed) {
        baseHex = rgbToHex(parsed);
        renderBody();
      } else {
        ctx.toast("请输入合法的 3 位或 6 位 HEX 色值");
      }
    });
    nameInput.addEventListener("input", () => {
      tokenName = nameInput.value;
      renderBody();
    });

    const quickPalette = ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#ef4444", "#06b6d4", "#ec4899"];
    const quickRow = h("div");
    quickRow.style.cssText = "display:flex;gap:5px;align-items:center;";
    for (const q of quickPalette) {
      const dot = h("button", { type: "button", title: q });
      dot.style.cssText = `width:20px;height:20px;border-radius:999px;border:2px solid ${
        baseHex.toLowerCase() === q ? "#fff" : "rgba(255,255,255,.2)"
      };background:${q};cursor:pointer;padding:0;`;
      dot.addEventListener("click", () => {
        baseHex = q;
        renderBody();
      });
      quickRow.append(dot);
    }

    ctrlRow.append(h("span", undefined, "主色："), picker, hexInput, h("span", undefined, "令牌前缀："), nameInput, quickRow);

    /* 空间读数条 */
    const readout = h("div");
    readout.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;";
    const specs: Array<[string, string]> = [
      ["HEX", baseHex.toUpperCase()],
      ["RGB", `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`],
      ["HSL", `hsl(${hsl.h}deg ${hsl.s}% ${hsl.l}%)`],
      ["OKLCH", `oklch(${ok.l} ${ok.c} ${ok.h})`],
    ];
    for (const [label, val] of specs) {
      const card = h("button", { type: "button" });
      card.style.cssText =
        "text-align:left;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(15,23,42,.32);color:inherit;font:inherit;cursor:pointer;display:flex;flex-direction:column;gap:2px;";
      const k = h("span", undefined, `${label}（点击复制）`);
      k.style.cssText = "font-size:10.5px;opacity:.68;";
      const v = h("code", undefined, val);
      v.style.cssText = "font-size:12px;font-family:var(--font-mono,monospace);";
      card.append(k, v);
      card.addEventListener("click", async () => {
        if (await copyText(val)) ctx.toast(`已复制 ${val}`);
      });
      readout.append(card);
    }

    /* 11 级色阶卡片 */
    const strip = h("div");
    strip.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(66px,1fr));gap:6px;";
    for (const s of scale) {
      const cell = h("button", { type: "button", title: `${s.step}: ${s.hex} (点击复制)` });
      cell.style.cssText = `padding:12px 6px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:${s.hex};color:${s.onText};font:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;`;
      const st = h("strong", undefined, String(s.step));
      st.style.fontSize = "12px";
      const hx = h("span", undefined, s.hex.toUpperCase());
      hx.style.cssText = "font-size:10px;font-family:var(--font-mono,monospace);opacity:.9;";
      const cr = h("span", undefined, `L ${Math.round(s.oklch.l * 100)}`);
      cr.style.cssText = "font-size:9.5px;opacity:.75;";
      cell.append(st, hx, cr);
      cell.addEventListener("click", async () => {
        if (await copyText(s.hex)) ctx.toast(`已复制 ${tokenName}-${s.step}: ${s.hex}`);
      });
      strip.append(cell);
    }

    /* 令牌导出区 */
    const expHeader = h("div");
    expHeader.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;";
    const fmtGroup = h("div");
    fmtGroup.style.cssText = "display:flex;gap:5px;";
    const fmts: Array<["css" | "tw4" | "dtcg", string]> = [
      ["css", "CSS Variables"],
      ["tw4", "Tailwind v4 @theme"],
      ["dtcg", "W3C DTCG JSON"],
    ];
    for (const [id, label] of fmts) {
      const b = h("button", { type: "button" }, label);
      b.style.cssText = `${btnStyle}${
        exportFormat === id ? "background:rgba(59,130,246,.32);border-color:rgba(96,165,250,.55);font-weight:600;" : ""
      }`;
      b.addEventListener("click", () => {
        exportFormat = id;
        renderBody();
      });
      fmtGroup.append(b);
    }

    const codeText =
      exportFormat === "css"
        ? exportCssVariables(tokenName, scale)
        : exportFormat === "tw4"
          ? exportTailwindV4Theme(tokenName, scale)
          : exportDtcgJson(tokenName, scale);

    const actionGroup = h("div");
    actionGroup.style.cssText = "display:flex;gap:6px;";
    const copyCodeBtn = h("button", { type: "button" }, "📋 复制代码");
    copyCodeBtn.style.cssText = btnStyle;
    copyCodeBtn.addEventListener("click", async () => {
      if (await copyText(codeText)) ctx.toast("已复制设计令牌代码");
    });
    const saveNoteBtn = h("button", { type: "button" }, "📝 存 Notes");
    saveNoteBtn.style.cssText = btnStyle;
    saveNoteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `设计色阶令牌：${tokenName} (${baseHex})`,
        body: `主色：\`${baseHex}\` · \`oklch(${ok.l} ${ok.c} ${ok.h})\`\n\n\`\`\`css\n${codeText}\n\`\`\``,
        tags: ["色彩令牌", "CSS", "设计系统"],
      });
      ctx.toast("已将色阶令牌存入 Guandao Notes 收集箱");
    });
    actionGroup.append(copyCodeBtn, saveNoteBtn);
    expHeader.append(fmtGroup, actionGroup);

    const pre = h("pre", undefined, codeText);
    pre.style.cssText =
      "margin:0;padding:11px 12px;border-radius:10px;background:rgba(15,23,42,.55);border:1px solid rgba(255,255,255,.12);font-family:var(--font-mono,monospace);font-size:11.5px;line-height:1.5;overflow:auto;max-height:200px;";

    body.append(ctrlRow, readout, strip, expHeader, pre);
  }

  function renderContrastTab() {
    const fg = parseHexColor(fgHex) ?? { r: 226, g: 232, b: 240 };
    const bg = parseHexColor(bgHex) ?? { r: 15, g: 23, b: 42 };
    const simFg = simulateColorVision(fg, visionMode);
    const simBg = simulateColorVision(bg, visionMode);
    const ratio = wcagContrastRatio(fg, bg);
    const simRatio = wcagContrastRatio(simFg, simBg);
    const wcag = evaluateWcag(ratio);
    const apca = apcaContrast(fg, bg);

    const ctrl = h("div");
    ctrl.style.cssText =
      "display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);";

    const fgPick = h("input", { type: "color", value: fgHex });
    fgPick.style.cssText = "width:34px;height:30px;border:0;background:transparent;cursor:pointer;";
    const fgText = h("input", { type: "text", value: fgHex, maxlength: "7" });
    fgText.style.cssText = `${inputStyle}width:88px;`;

    const bgPick = h("input", { type: "color", value: bgHex });
    bgPick.style.cssText = "width:34px;height:30px;border:0;background:transparent;cursor:pointer;";
    const bgText = h("input", { type: "text", value: bgHex, maxlength: "7" });
    bgText.style.cssText = `${inputStyle}width:88px;`;

    fgPick.addEventListener("input", () => { fgHex = fgPick.value; renderBody(); });
    bgPick.addEventListener("input", () => { bgHex = bgPick.value; renderBody(); });
    fgText.addEventListener("change", () => {
      const p = parseHexColor(fgText.value);
      if (p) { fgHex = rgbToHex(p); renderBody(); }
    });
    bgText.addEventListener("change", () => {
      const p = parseHexColor(bgText.value);
      if (p) { bgHex = rgbToHex(p); renderBody(); }
    });

    const swapBtn = h("button", { type: "button" }, "⇄ 互换");
    swapBtn.style.cssText = btnStyle;
    swapBtn.addEventListener("click", () => {
      [fgHex, bgHex] = [bgHex, fgHex];
      renderBody();
    });

    const fixAaBtn = h("button", { type: "button" }, "✨ 一键修复 AA (4.5:1)");
    fixAaBtn.style.cssText = btnStyle;
    fixAaBtn.addEventListener("click", () => {
      fgHex = rgbToHex(suggestAccessibleColor(fg, bg, 4.5));
      ctx.toast(`已按 OKLCH 亮度自动修复前景色为 ${fgHex}`);
      renderBody();
    });

    const fixAaaBtn = h("button", { type: "button" }, "✨ 一键修复 AAA (7:1)");
    fixAaaBtn.style.cssText = btnStyle;
    fixAaaBtn.addEventListener("click", () => {
      fgHex = rgbToHex(suggestAccessibleColor(fg, bg, 7.0));
      ctx.toast(`已按 OKLCH 亮度自动修复前景色为 ${fgHex}`);
      renderBody();
    });

    ctrl.append(
      h("span", undefined, "前景文字："), fgPick, fgText,
      h("span", undefined, "背景底色："), bgPick, bgText,
      swapBtn, fixAaBtn, fixAaaBtn,
    );

    /* 评分指标卡 */
    const metrics = h("div");
    metrics.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;";
    const makeMetric = (title: string, big: string, sub: string, ok: boolean) => {
      const c = h("div");
      c.style.cssText = `padding:10px 12px;border-radius:12px;border:1px solid ${
        ok ? "rgba(16,185,129,.42)" : "rgba(248,113,113,.42)"
      };background:${ok ? "rgba(16,185,129,.12)" : "rgba(248,113,113,.10)"};display:flex;flex-direction:column;gap:3px;`;
      const t = h("span", undefined, title);
      t.style.cssText = "font-size:11px;opacity:.78;";
      const b = h("strong", undefined, big);
      b.style.cssText = "font-size:20px;";
      const s = h("span", undefined, sub);
      s.style.cssText = "font-size:11px;opacity:.85;";
      c.append(t, b, s);
      return c;
    };

    metrics.append(
      makeMetric("WCAG 2.1 对比度", `${ratio}:1`, `评级：${wcag.grade}`, wcag.aaNormal),
      makeMetric("正文可读性 (AA / AAA)", wcag.aaNormal ? "PASS" : "FAIL", `AA ${wcag.aaNormal ? "✓" : "✕"} · AAA ${wcag.aaaNormal ? "✓" : "✕"}`, wcag.aaNormal),
      makeMetric("大号字与组件 (≥ 3:1)", wcag.aaLarge ? "PASS" : "FAIL", `18pt+ / UI 边框 ${wcag.aaLarge ? "通过" : "不足"}`, wcag.aaLarge),
      makeMetric("APCA 感知对比 (WCAG 3)", `Lc ${apca}`, Math.abs(apca) >= 60 ? "正文清晰易读" : Math.abs(apca) >= 45 ? "适合大标题" : "对比偏弱", Math.abs(apca) >= 60),
    );

    /* 色盲视觉模拟切换 */
    const simRow = h("div");
    simRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
    simRow.append(h("span", undefined, "视觉模拟："));
    const modes: Array<[VisionMode, string]> = [
      ["normal", "正常视力"],
      ["protanopia", "红色盲 (Protanopia)"],
      ["deuteranopia", "绿色盲 (Deuteranopia)"],
      ["tritanopia", "蓝色盲 (Tritanopia)"],
      ["achromatopsia", "全色盲 (灰度)"],
    ];
    for (const [m, label] of modes) {
      const b = h("button", { type: "button" }, label);
      b.style.cssText = `${btnStyle}${
        visionMode === m ? "background:rgba(59,130,246,.32);border-color:rgba(96,165,250,.55);font-weight:600;" : ""
      }`;
      b.addEventListener("click", () => {
        visionMode = m;
        renderBody();
      });
      simRow.append(b);
    }

    /* 真实 UI 预览卡片 */
    const simFgHex = rgbToHex(simFg);
    const simBgHex = rgbToHex(simBg);
    const preview = h("div");
    preview.style.cssText = `padding:20px 22px;border-radius:14px;background:${simBgHex};color:${simFgHex};border:1px solid rgba(148,163,184,.28);display:flex;flex-direction:column;gap:8px;`;
    const pTitle = h("div", undefined, "Meridian Design System · 真实界面可读性预览");
    pTitle.style.cssText = "font-size:18px;font-weight:700;";
    const pBody = h(
      "p",
      undefined,
      `当前视觉模式对比度为 ${simRatio}:1。良好的前景色与背景色对比度能够显著降低长时阅读疲劳，并保障弱光环境与色觉差异用户的清晰辨识。`,
    );
    pBody.style.cssText = "margin:0;font-size:13px;line-height:1.65;";
    const pFoot = h("div");
    pFoot.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:4px;";
    const demoBtn = h("span", undefined, "主要操作按钮");
    demoBtn.style.cssText = `padding:5px 12px;border-radius:8px;background:${simFgHex};color:${simBgHex};font-size:12px;font-weight:600;`;
    const demoTag = h("span", undefined, "次级描边标签");
    demoTag.style.cssText = `padding:4px 10px;border-radius:999px;border:1px solid ${simFgHex};font-size:11.5px;`;
    pFoot.append(demoBtn, demoTag);
    preview.append(pTitle, pBody, pFoot);

    body.append(ctrl, metrics, simRow, preview);
  }

  function renderHarmonyTab() {
    const pickRow = h("div");
    pickRow.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;";
    const pk = h("input", { type: "color", value: baseHex });
    pk.style.cssText = "width:38px;height:32px;border:0;background:transparent;cursor:pointer;";
    pk.addEventListener("input", () => {
      baseHex = pk.value;
      renderBody();
    });
    pickRow.append(h("span", undefined, "基准主色："), pk, h("code", undefined, baseHex.toUpperCase()));
    body.append(pickRow);

    const schemes = generateHarmonies(baseHex);
    for (const sc of schemes) {
      const card = h("div");
      card.style.cssText =
        "padding:11px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(15,23,42,.28);display:flex;flex-direction:column;gap:8px;";
      const top = h("div");
      top.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
      top.append(h("strong", undefined, sc.label));
      const cpAll = h("button", { type: "button" }, "复制整组 HEX");
      cpAll.style.cssText = btnStyle;
      cpAll.addEventListener("click", async () => {
        if (await copyText(sc.colors.join(", "))) ctx.toast("已复制整组配色");
      });
      top.append(cpAll);

      const row = h("div");
      row.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;";
      for (const hex of sc.colors) {
        const cRgb = parseHexColor(hex) ?? { r: 0, g: 0, b: 0 };
        const onText = wcagContrastRatio(cRgb, { r: 15, g: 23, b: 42 }) > 4.5 ? "#0f172a" : "#ffffff";
        const box = h("button", { type: "button" }, hex.toUpperCase());
        box.style.cssText = `height:56px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:${hex};color:${onText};font-family:var(--font-mono,monospace);font-size:12px;font-weight:600;cursor:pointer;`;
        box.addEventListener("click", async () => {
          if (await copyText(hex)) ctx.toast(`已复制 ${hex}`);
        });
        row.append(box);
      }
      card.append(top, row);
      body.append(card);
    }
  }

  function renderGlassTab() {
    const gradCss =
      gradType === "linear"
        ? `linear-gradient(${gradAngle}deg, ${gradC1} 0%, ${gradC2} 52%, ${gradC3} 100%)`
        : gradType === "radial"
          ? `radial-gradient(circle at 30% 25%, ${gradC1} 0%, ${gradC2} 55%, ${gradC3} 100%)`
          : `conic-gradient(from ${gradAngle}deg at 50% 50%, ${gradC1}, ${gradC2}, ${gradC3}, ${gradC1})`;

    const alphaNum = (glassAlpha / 100).toFixed(2);
    const fullCss = `.aurora-backdrop {\n  background: ${gradCss};\n}\n\n.aurora-glass-card {\n  background: rgba(255, 255, 255, ${alphaNum});\n  backdrop-filter: blur(${glassBlur}px) saturate(160%);\n  -webkit-backdrop-filter: blur(${glassBlur}px) saturate(160%);\n  border: 1px solid rgba(255, 255, 255, 0.28);\n  border-radius: 18px;\n  box-shadow: 0 18px 40px rgba(15, 23, 42, 0.28);\n}`;

    const stage = h("div");
    stage.style.cssText = `min-height:170px;border-radius:16px;background:${gradCss};padding:22px;display:flex;align-items:center;justify-content:center;`;
    const card = h("div");
    card.style.cssText = `max-width:360px;width:100%;padding:18px 20px;border-radius:18px;background:rgba(255,255,255,${alphaNum});backdrop-filter:blur(${glassBlur}px) saturate(160%);-webkit-backdrop-filter:blur(${glassBlur}px) saturate(160%);border:1px solid rgba(255,255,255,0.28);box-shadow:0 18px 40px rgba(15,23,42,0.28);color:#ffffff;`;
    const ct = h("strong", undefined, "Aurora Glass Surface");
    ct.style.cssText = "font-size:15px;display:block;margin-bottom:4px;";
    const cd = h("span", undefined, `Blur ${glassBlur}px · Fill ${glassAlpha}% · ${gradType} ${gradAngle}°`);
    cd.style.cssText = "font-size:12px;opacity:.9;";
    card.append(ct, cd);
    stage.append(card);

    const ctrl = h("div");
    ctrl.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;align-items:center;";
    for (const [id, label] of [
      ["linear", "线性"],
      ["radial", "径向"],
      ["conic", "圆锥"],
    ] as const) {
      const b = h("button", { type: "button" }, label);
      b.style.cssText = `${btnStyle}${
        gradType === id ? "background:rgba(59,130,246,.32);border-color:rgba(96,165,250,.55);font-weight:600;" : ""
      }`;
      b.addEventListener("click", () => { gradType = id; renderBody(); });
      ctrl.append(b);
    }

    const mkPick = (val: string, set: (v: string) => void) => {
      const p = h("input", { type: "color", value: val });
      p.style.cssText = "width:30px;height:28px;border:0;background:transparent;cursor:pointer;";
      p.addEventListener("input", () => { set(p.value); renderBody(); });
      return p;
    };
    const mkRange = (label: string, min: number, max: number, val: number, set: (v: number) => void) => {
      const wrap = h("label");
      wrap.style.cssText = "display:flex;align-items:center;gap:6px;font-size:11.5px;";
      const r = h("input", { type: "range", min: String(min), max: String(max), value: String(val) });
      r.addEventListener("input", () => { set(Number(r.value)); renderBody(); });
      wrap.append(h("span", undefined, label), r);
      return wrap;
    };

    ctrl.append(
      mkPick(gradC1, (v) => { gradC1 = v; }),
      mkPick(gradC2, (v) => { gradC2 = v; }),
      mkPick(gradC3, (v) => { gradC3 = v; }),
      mkRange(`角度 ${gradAngle}°`, 0, 360, gradAngle, (v) => { gradAngle = v; }),
      mkRange(`模糊 ${glassBlur}px`, 0, 36, glassBlur, (v) => { glassBlur = v; }),
      mkRange(`透白 ${glassAlpha}%`, 4, 55, glassAlpha, (v) => { glassAlpha = v; }),
    );

    const copyBtn = h("button", { type: "button" }, "📋 复制完整 CSS");
    copyBtn.style.cssText = `${btnStyle}align-self:flex-start;`;
    copyBtn.addEventListener("click", async () => {
      if (await copyText(fullCss)) ctx.toast("已复制渐变与毛玻璃 CSS");
    });

    const pre = h("pre", undefined, fullCss);
    pre.style.cssText =
      "margin:0;padding:11px 12px;border-radius:10px;background:rgba(15,23,42,.55);border:1px solid rgba(255,255,255,.12);font-family:var(--font-mono,monospace);font-size:11.5px;line-height:1.5;overflow:auto;";

    body.append(stage, ctrl, copyBtn, pre);
  }

  function renderBody() {
    body.replaceChildren();
    if (activeTab === "scale") renderScaleTab();
    else if (activeTab === "contrast") renderContrastTab();
    else if (activeTab === "harmony") renderHarmonyTab();
    else renderGlassTab();
  }

  syncTabs();
  renderBody();
}
