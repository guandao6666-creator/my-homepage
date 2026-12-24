/**
 * Guandao OS 1.13 · 极光字体排印、字阶与阅读舒适度工坊（Aurora Typography & Font Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：模块化字阶与响应式流体 clamp() 生成器（导出 CSS Variables / Tailwind v4 @theme）
 *   - Tab 2：中英文阅读舒适度实验室（实时排印人体工学评分 + .prose CSS 导出 + 存 Notes）
 *   - Tab 3：本地 TTF / OTF / WOFF 字体文件二进制透视与 FontFace 瀑布预览 + Unicode 字符/同形体体检
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildTypeScale,
  evaluateReadingComfort,
  exportTypeScaleCss,
  inspectUnicodeText,
  parseFontBinary,
  TYPE_SCALE_RATIOS,
  type ParsedFontInfo,
} from "./font-engine";

export const renderFontLabStudio = (): string =>
  `<div data-fontlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

const FONT_STACKS: Array<{ name: string; value: string }> = [
  { name: "系统无衬线 Sans", value: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" },
  { name: "人文衬线 Serif", value: "'Songti SC', 'Noto Serif SC', Georgia, 'Times New Roman', serif" },
  { name: "等宽代码 Mono", value: "ui-monospace, 'JetBrains Mono', 'Cascadia Code', Consolas, monospace" },
];

export function initFontLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-fontlab-root]");
  if (!root) return;

  let activeTab: "scale" | "reading" | "inspector" = "scale";
  let baseMinPx = 15;
  let baseMaxPx = 17;
  let minRatio = 1.125;
  let maxRatio = 1.25;
  let minVw = 375;
  let maxVw = 1440;
  let exportKind: "css" | "tailwind" = "css";
  let sampleHeadline = "天鹅座的星光照亮数字桌面 · Deneb Deck 1.13";

  let readStack = FONT_STACKS[0].value;
  let readFontSize = 16;
  let readLineHeight = 1.75;
  let readMeasureCh = 62;
  let readParaGap = 1.1;
  let readLetterSpacing = 0;

  let loadedFont: ParsedFontInfo | null = null;
  let loadedFontFamily = "";
  let waterfallSample = "Guandao OS 1.13 天津四工作台 · 0123456789 Sphinx of black quartz";
  let unicodeInput = "Guandao 天津四\u200bаpple 🚀";

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(167,139,250,0.68)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(167,139,250,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function renderScale(): HTMLElement {
    const steps = buildTypeScale({ baseMinPx, baseMaxPx, minRatio, maxRatio, minVw, maxVw });
    const code = exportTypeScaleCss(steps, exportKind);

    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:280px 1fr;gap:12px;",
    });

    const left = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });

    const mkField = (label: string, ctrl: HTMLElement) => {
      const wrap = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
      wrap.append(el("span", { text: label, css: "opacity:0.8;" }), ctrl);
      return wrap;
    };

    const numIn = (val: number, min: number, max: number, onChange: (n: number) => void) => {
      const inp = el("input", { css: inputCss + "width:100%;" });
      inp.type = "number";
      inp.min = String(min);
      inp.max = String(max);
      inp.value = String(val);
      inp.addEventListener("input", () => {
        const n = Number(inp.value);
        if (Number.isFinite(n) && n >= min && n <= max) {
          onChange(n);
          render();
        }
      });
      return inp;
    };

    const ratioSel = (cur: number, onChange: (r: number) => void) => {
      const sel = el("select", { css: inputCss + "width:100%;" });
      for (const r of TYPE_SCALE_RATIOS) {
        const o = document.createElement("option");
        o.value = String(r.ratio);
        o.textContent = r.name;
        if (Math.abs(r.ratio - cur) < 0.002) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => {
        onChange(Number(sel.value));
        render();
      });
      return sel;
    };

    const r1 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;" });
    r1.append(
      mkField("移动端字号 (px)", numIn(baseMinPx, 12, 24, (n) => (baseMinPx = n))),
      mkField("桌面端字号 (px)", numIn(baseMaxPx, 12, 28, (n) => (baseMaxPx = n))),
    );
    const r2 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;" });
    r2.append(
      mkField("最小视口 (px)", numIn(minVw, 320, 900, (n) => (minVw = n))),
      mkField("最大视口 (px)", numIn(maxVw, 960, 2560, (n) => (maxVw = n))),
    );
    left.append(
      r1,
      mkField("移动端字阶比例", ratioSel(minRatio, (r) => (minRatio = r))),
      mkField("桌面端字阶比例", ratioSel(maxRatio, (r) => (maxRatio = r))),
      r2,
    );

    const sampleIn = el("input", { css: inputCss + "width:100%;" });
    sampleIn.value = sampleHeadline;
    sampleIn.addEventListener("input", () => {
      sampleHeadline = sampleIn.value;
      render();
    });
    left.appendChild(mkField("预览文案", sampleIn));

    const expRow = el("div", { css: "display:flex;gap:5px;margin-top:4px;" });
    const cssB = el("button", { text: "CSS Vars", css: btnCss(exportKind === "css") + "flex:1;font-size:11px;padding:4px;" });
    cssB.type = "button";
    cssB.addEventListener("click", () => {
      exportKind = "css";
      render();
    });
    const twB = el("button", { text: "Tailwind v4", css: btnCss(exportKind === "tailwind") + "flex:1;font-size:11px;padding:4px;" });
    twB.type = "button";
    twB.addEventListener("click", () => {
      exportKind = "tailwind";
      render();
    });
    expRow.append(cssB, twB);

    const pre = el("pre", {
      text: code,
      css:
        "margin:0;padding:8px;border-radius:8px;background:rgba(0,0,0,0.28);font-size:10.5px;" +
        "font-family:ui-monospace,monospace;overflow:auto;max-height:170px;white-space:pre-wrap;",
    });
    const actRow = el("div", { css: "display:flex;gap:6px;" });
    const copyB = el("button", { text: "复制代码", css: btnCss(true) + "flex:1;font-size:11.5px;" });
    copyB.type = "button";
    copyB.addEventListener("click", () => {
      void navigator.clipboard?.writeText(code);
      ctx.toast("已复制流体字阶 CSS");
    });
    const dlB = el("button", { text: "下载 .css", css: btnCss(false) + "font-size:11.5px;" });
    dlB.type = "button";
    dlB.addEventListener("click", () => {
      downloadBlob("type-scale.css", new Blob([code], { type: "text/css;charset=utf-8" }));
      ctx.toast("已导出 type-scale.css");
    });
    actRow.append(copyB, dlB);
    left.append(expRow, pre, actRow);

    const right = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.24);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });
    for (const s of steps) {
      const card = el("div", {
        css: "border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:8px;display:flex;flex-direction:column;gap:3px;",
      });
      const meta = el("div", { css: "display:flex;justify-content:space-between;gap:8px;font-size:11px;opacity:0.75;flex-wrap:wrap;" });
      meta.append(
        el("span", { text: `${s.label} · ${s.minPx}px → ${s.maxPx}px · lh ${s.lineHeight}` }),
        el("code", { text: s.clampCss, css: "font-family:ui-monospace,monospace;color:#c4b5fd;" }),
      );
      const preview = el("div", {
        text: sampleHeadline || "Typography Preview",
        css:
          `font-size:${Math.min(48, s.maxPx)}px;line-height:${s.lineHeight};letter-spacing:${s.letterSpacing};` +
          "font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;",
      });
      card.append(meta, preview);
      right.appendChild(card);
    }

    grid.append(left, right);
    return grid;
  }

  function renderReading(): HTMLElement {
    const report = evaluateReadingComfort({
      fontSizePx: readFontSize,
      lineHeight: readLineHeight,
      measureCh: readMeasureCh,
      paragraphGapEm: readParaGap,
      isCjk: true,
    });
    const proseCss = [
      ".prose-deneb {",
      `  font-family: ${readStack};`,
      `  font-size: ${readFontSize}px;`,
      `  line-height: ${readLineHeight};`,
      `  max-width: ${readMeasureCh}ch;`,
      `  letter-spacing: ${readLetterSpacing}em;`,
      "}",
      `.prose-deneb p + p { margin-top: ${readParaGap}em; }`,
    ].join("\n");

    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:280px 1fr;gap:12px;",
    });
    const left = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:9px;overflow:auto;",
    });

    const stackSel = el("select", { css: inputCss + "width:100%;" });
    for (const s of FONT_STACKS) {
      const o = document.createElement("option");
      o.value = s.value;
      o.textContent = s.name;
      if (s.value === readStack) o.selected = true;
      stackSel.appendChild(o);
    }
    stackSel.addEventListener("change", () => {
      readStack = stackSel.value;
      render();
    });
    left.appendChild(stackSel);

    const slider = (
      label: string,
      val: number,
      min: number,
      max: number,
      step: number,
      unit: string,
      onChange: (n: number) => void,
    ) => {
      const wrap = el("div", { css: "display:flex;flex-direction:column;gap:2px;font-size:11.5px;" });
      const top = el("div", { css: "display:flex;justify-content:space-between;" });
      top.append(el("span", { text: label }), el("strong", { text: `${val}${unit}` }));
      const rng = document.createElement("input");
      rng.type = "range";
      rng.min = String(min);
      rng.max = String(max);
      rng.step = String(step);
      rng.value = String(val);
      rng.addEventListener("input", () => {
        onChange(Number(rng.value));
        render();
      });
      wrap.append(top, rng);
      return wrap;
    };

    left.append(
      slider("正文字号", readFontSize, 12, 24, 1, "px", (n) => (readFontSize = n)),
      slider("行高比", readLineHeight, 1.2, 2.3, 0.05, "", (n) => (readLineHeight = n)),
      slider("最大行宽", readMeasureCh, 35, 95, 1, "ch", (n) => (readMeasureCh = n)),
      slider("段落间距", readParaGap, 0.4, 2.4, 0.1, "em", (n) => (readParaGap = n)),
      slider("字距微调", readLetterSpacing, -0.04, 0.12, 0.01, "em", (n) => (readLetterSpacing = n)),
    );

    const scoreColor = report.score >= 85 ? "#34d399" : report.score >= 65 ? "#fbbf24" : "#f87171";
    const scoreBox = el("div", {
      css: `border:1px solid ${scoreColor}55;background:${scoreColor}16;border-radius:10px;padding:9px;display:flex;flex-direction:column;gap:4px;`,
    });
    scoreBox.appendChild(
      el("strong", { text: `阅读舒适度评分：${report.score} / 100（${report.grade}）`, css: `color:${scoreColor};font-size:12.5px;` }),
    );
    for (const tip of report.tips) {
      scoreBox.appendChild(el("div", { text: `• ${tip}`, css: "font-size:11px;line-height:1.45;opacity:0.9;" }));
    }
    left.appendChild(scoreBox);

    const act = el("div", { css: "display:flex;gap:6px;" });
    const cBtn = el("button", { text: "复制 .prose CSS", css: btnCss(true) + "flex:1;font-size:11px;" });
    cBtn.type = "button";
    cBtn.addEventListener("click", () => {
      void navigator.clipboard?.writeText(proseCss);
      ctx.toast("已复制排版 CSS");
    });
    const nBtn = el("button", { text: "存规范至 Notes", css: btnCss(false) + "font-size:11px;" });
    nBtn.type = "button";
    nBtn.addEventListener("click", () => {
      const md = `# 排印与阅读舒适度规范（${report.score} 分）\n\n\`\`\`css\n${proseCss}\n\`\`\`\n\n## 评估建议\n${report.tips.map((t) => `- ${t}`).join("\n")}\n`;
      saveMarkdownToNotes({ title: "排印与阅读规范", body: md, tags: ["排印", "CSS"] });
      ctx.toast("已保存至 Guandao Notes");
    });
    act.append(cBtn, nBtn);
    left.appendChild(act);

    const right = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:18px 22px;" +
        "background:rgba(15,23,42,0.24);overflow:auto;",
    });
    const article = el("article", {
      css:
        `font-family:${readStack};font-size:${readFontSize}px;line-height:${readLineHeight};` +
        `max-width:${readMeasureCh}ch;letter-spacing:${readLetterSpacing}em;margin:0 auto;`,
    });
    article.appendChild(
      el("h2", {
        text: "优秀的排印，让文字在无声处流淌",
        css: "margin:0 0 0.6em;font-size:1.6em;line-height:1.25;",
      }),
    );
    const paras = [
      "排版设计的本质并非装饰，而是为读者的视线修建一条毫无阻力的公路。在中英文混排的现代数字阅读场景里，方块汉字拥有更高的视觉灰度，因此通常需要比纯英文略宽的行高（1.65 至 1.85）以及克制的单行字数（48 至 70ch）。",
      "When pairing Latin typefaces with CJK glyphs, balancing x-height, stroke contrast, and fluid clamp() type scales keeps both desktop monitors and compact mobile screens calm, crisp, and effortless to scan.",
      "你可以拖动左侧的字号、行高与行宽滑杆，实时观察段落呼吸感的变化，并一键导出可直接落地的 .prose CSS 规则。",
    ];
    paras.forEach((p, idx) => {
      article.appendChild(
        el("p", { text: p, css: `margin:${idx === 0 ? "0" : `${readParaGap}em`} 0 0;` }),
      );
    });
    right.appendChild(article);

    grid.append(left, right);
    return grid;
  }

  function renderInspector(): HTMLElement {
    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:12px;",
    });

    // Left: binary font inspector
    const left = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });
    left.appendChild(el("strong", { text: "🔎 本地字体二进制透视（.ttf / .otf / .woff / .woff2）", css: "font-size:13px;" }));

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".ttf,.otf,.woff,.woff2";
    fileInput.style.cssText = "font-size:12px;";
    fileInput.addEventListener("change", async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      try {
        const buf = await f.arrayBuffer();
        loadedFont = parseFontBinary(buf);
        const fam = `GuandaoInspect_${Date.now()}`;
        try {
          const ff = new FontFace(fam, buf);
          await ff.load();
          document.fonts.add(ff);
          loadedFontFamily = fam;
        } catch {
          loadedFontFamily = "";
        }
        ctx.toast(`已解析 ${f.name}（${loadedFont.format}）`);
        render();
      } catch (err) {
        ctx.toast(`解析失败：${err instanceof Error ? err.message : "未知错误"}`);
      }
    });
    left.appendChild(fileInput);

    if (!loadedFont) {
      left.appendChild(
        el("div", {
          text: "选择本机任意 .ttf / .otf / .woff 字体文件（100% 本地离线二进制解析，绝不上传），即可透视字族名称、UnitsPerEm、字形数、OpenType 表目录、CJK/拉丁字符覆盖率，并实时瀑布试打。",
          css: "font-size:12px;opacity:0.75;line-height:1.6;padding:10px;border-radius:10px;background:rgba(255,255,255,0.04);",
        }),
      );
    } else {
      const kv = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11.5px;" });
      const rows: Array<[string, string]> = [
        ["格式 / 体积", `${loadedFont.format} · ${(loadedFont.fileSizeBytes / 1024).toFixed(1)} KB`],
        ["字族 / 字重", `${loadedFont.familyName} (${loadedFont.subfamilyName} · ${loadedFont.weightClass})`],
        ["UnitsPerEm", String(loadedFont.unitsPerEm || "-")],
        ["字形数 Glyphs", String(loadedFont.numGlyphs || "-")],
        ["Asc / Desc / Gap", `${loadedFont.ascender} / ${loadedFont.descender} / ${loadedFont.lineGap}`],
        ["PostScript 名", loadedFont.postScriptName || "-"],
      ];
      for (const [k, v] of rows) {
        const cell = el("div", { css: "padding:5px 7px;border-radius:8px;background:rgba(255,255,255,0.04);" });
        cell.append(el("div", { text: k, css: "font-size:10.5px;opacity:0.65;" }), el("div", { text: v, css: "font-weight:600;word-break:break-all;" }));
        kv.appendChild(cell);
      }
      left.appendChild(kv);

      if (loadedFont.note) {
        left.appendChild(el("div", { text: loadedFont.note, css: "font-size:11px;opacity:0.8;" }));
      }
      if (loadedFont.scriptCoverage.length > 0) {
        const cov = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
        for (const c of loadedFont.scriptCoverage) {
          cov.appendChild(
            el("span", {
              text: `${c.name}: ${c.count}`,
              css: "font-size:11px;padding:2px 7px;border-radius:999px;background:rgba(167,139,250,0.18);",
            }),
          );
        }
        left.appendChild(cov);
      }
      if (loadedFontFamily) {
        const wfIn = el("input", { css: inputCss + "width:100%;" });
        wfIn.value = waterfallSample;
        wfIn.addEventListener("input", () => {
          waterfallSample = wfIn.value;
          render();
        });
        left.appendChild(wfIn);
        for (const sz of [14, 20, 28, 40]) {
          left.appendChild(
            el("div", {
              text: `${sz}px · ${waterfallSample}`,
              css: `font-family:'${loadedFontFamily}',sans-serif;font-size:${sz}px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`,
            }),
          );
        }
      }
    }

    // Right: Unicode inspector
    const right = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });
    right.appendChild(el("strong", { text: "🧬 Unicode 码位、UTF-8 与隐形/混淆字符体检", css: "font-size:13px;" }));
    const uIn = el("input", { css: inputCss + "width:100%;font-family:ui-monospace,monospace;" });
    uIn.value = unicodeInput;
    uIn.placeholder = "输入或粘贴任意中英文/Emoji/疑似含隐形字符的文本…";
    uIn.addEventListener("input", () => {
      unicodeInput = uIn.value;
      render();
    });
    right.appendChild(uIn);

    const chars = inspectUnicodeText(unicodeInput);
    const warnCount = chars.filter((c) => c.warning).length;
    right.appendChild(
      el("div", {
        text: `共 ${chars.length} 个 Unicode 码位${warnCount > 0 ? ` · ⚠️ 发现 ${warnCount} 个隐形或同形混淆字符` : " · 未检出异常隐形/混淆字符"}`,
        css: `font-size:11.5px;color:${warnCount > 0 ? "#fbbf24" : "#34d399"};`,
      }),
    );

    const list = el("div", { css: "display:flex;flex-direction:column;gap:4px;overflow:auto;" });
    for (const c of chars) {
      const row = el("div", {
        css:
          `display:grid;grid-template-columns:36px 72px 1fr;gap:8px;align-items:center;padding:5px 7px;border-radius:8px;` +
          `background:${c.warning ? "rgba(251,191,36,0.14)" : "rgba(255,255,255,0.04)"};font-size:11px;`,
      });
      row.append(
        el("span", { text: c.warning ? "◌" : c.char, css: "font-size:16px;text-align:center;font-weight:700;" }),
        el("code", { text: c.codePointHex, css: "font-family:ui-monospace,monospace;color:#c4b5fd;" }),
        el("div", {
          text: `${c.block} · UTF-8 [${c.utf8Hex}] · JS ${c.jsEscape}${c.warning ? ` · ⚠️ ${c.warning}` : ""}`,
          css: "word-break:break-word;opacity:0.9;",
        }),
      );
      list.appendChild(row);
    }
    right.appendChild(list);

    grid.append(left, right);
    return grid;
  }

  function render() {
    root!.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;",
    });
    const nav = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    nav.appendChild(el("strong", { text: "🔤 极光字体排印与阅读舒适度工坊", css: "font-size:14px;margin-right:6px;" }));
    const tabs: Array<[typeof activeTab, string]> = [
      ["scale", "📐 流体字阶 clamp()"],
      ["reading", "📖 阅读舒适度实验"],
      ["inspector", "🔎 字体文件 & Unicode 体检"],
    ];
    for (const [k, label] of tabs) {
      const b = el("button", { text: label, css: btnCss(activeTab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = k;
        render();
      });
      nav.appendChild(b);
    }
    shell.appendChild(nav);
    if (activeTab === "scale") shell.appendChild(renderScale());
    else if (activeTab === "reading") shell.appendChild(renderReading());
    else shell.appendChild(renderInspector());
    root!.appendChild(shell);
  }

  render();
}
