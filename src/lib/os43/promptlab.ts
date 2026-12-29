/**
 * Guandao OS 1.14 · 极光 AI 提示词、Token 估算与上下文工程工坊（Aurora Prompt & Token Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：实时 Token 与多模型费用估算器（中英代码差异化计数 + 日/月成本估算表）
 *   - Tab 2：{{variable}} 参数化提示词模板工坊（6 套实战模板 + 自定义保存 + JSON/Notes 导出）
 *   - Tab 3：8 维度提示词工程质量体检与优化建议
 *   - Tab 4：RAG 文本切片实验室（定长/段落/Markdown 标题切片 + HiDPI Token 分布柱状图）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  chunkTextForRag,
  computeModelCosts,
  estimateTokens,
  extractTemplateVars,
  lintPromptQuality,
  PROMPT_TEMPLATES,
  renderTemplateString,
} from "./prompt-engine";

export const renderPromptLabStudio = (): string =>
  `<div data-promptlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initPromptLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-promptlab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let activeTab: "tokens" | "templates" | "lint" | "rag" = "tokens";

  let tokenText = PROMPT_TEMPLATES[0].system + "\n\n" + renderTemplateString(PROMPT_TEMPLATES[0].user, PROMPT_TEMPLATES[0].defaults);
  let expectedOutTokens = 800;
  let dailyCalls = 50;

  let selectedTplId = PROMPT_TEMPLATES[0].id;
  let systemDraft = PROMPT_TEMPLATES[0].system;
  let userDraft = PROMPT_TEMPLATES[0].user;
  let varValues: Record<string, string> = { ...PROMPT_TEMPLATES[0].defaults };

  let ragText =
    "# Guandao OS 架构概览\n\nGuandao OS 是一个运行在 Cloudflare Workers 与 Astro 上的个人云桌面操作系统，内置 40+ 离线生产力与开发工坊应用。\n\n## 安全模型\n\n所有前端模块严格遵循零 innerHTML 与零不安全 URL Sink 原则，并通过构建期 CSP 哈希校验保证内容安全。\n\n## 社区与存储\n\n数据层基于 Cloudflare D1 SQLite 与 R2 对象存储，所有社区模块均支持限流、屏蔽校验与站内通知。";
  let ragMode: "fixed" | "paragraph" | "markdown" = "markdown";
  let ragChunkChars = 160;
  let ragOverlapChars = 30;

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(192,132,252,0.75)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(192,132,252,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function drawChunkCanvas(canvas: HTMLCanvasElement, chunks: ReturnType<typeof chunkTextForRag>): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 640;
    const h = 150;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    if (!chunks.length) return;
    const maxTok = Math.max(10, ...chunks.map((x) => x.tokens));
    const padL = 36;
    const padB = 24;
    const padT = 16;
    const plotW = w - padL - 16;
    const plotH = h - padB - padT;
    const gap = 8;
    const barW = Math.max(14, Math.min(56, (plotW - gap * (chunks.length - 1)) / chunks.length));

    c.strokeStyle = "rgba(255,255,255,0.12)";
    c.beginPath();
    c.moveTo(padL, padT);
    c.lineTo(padL, padT + plotH);
    c.lineTo(padL + plotW, padT + plotH);
    c.stroke();

    chunks.forEach((ch, idx) => {
      const x = padL + 8 + idx * (barW + gap);
      const bh = Math.max(4, (ch.tokens / maxTok) * (plotH - 12));
      const y = padT + plotH - bh;
      const grad = c.createLinearGradient(0, y, 0, padT + plotH);
      grad.addColorStop(0, "#c084fc");
      grad.addColorStop(1, "#38bdf8");
      c.fillStyle = grad;
      c.fillRect(x, y, barW, bh);

      c.fillStyle = "rgba(255,255,255,0.85)";
      c.font = "11px sans-serif";
      c.textAlign = "center";
      c.fillText(`${ch.tokens}t`, x + barW / 2, Math.max(12, y - 4));
      c.fillStyle = "rgba(255,255,255,0.6)";
      c.fillText(`#${ch.index}`, x + barW / 2, padT + plotH + 15);
    });
  }

  function renderTokensTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const ta = el("textarea", { css: `${inputCss}min-height:130px;resize:vertical;line-height:1.55;` });
    ta.placeholder = "在此粘贴任意中英文提示词、代码或文章，实时估算 Token 与多模型调用成本...";
    ta.value = tokenText;
    ta.addEventListener("input", () => {
      tokenText = ta.value;
      render();
    });
    wrap.appendChild(ta);

    const est = estimateTokens(tokenText);
    const kpi = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;" });
    for (const [label, val, color] of [
      ["预估输入 Tokens", `${est.estimatedTokens}`, "#c084fc"],
      ["总字符数", `${est.chars}`, "#38bdf8"],
      ["CJK 汉字/假名", `${est.cjkChars}`, "#34d399"],
      ["英文/数字词", `${est.asciiWords}`, "#fbbf24"],
      ["行数", `${est.lines}`, "#f472b6"],
    ]) {
      const card = el("div", {
        css: "padding:9px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.04);",
      });
      card.append(
        el("div", { text: label, css: "font-size:11px;opacity:0.72;" }),
        el("div", { text: val, css: `font-size:18px;font-weight:700;color:${color};margin-top:2px;` }),
      );
      kpi.appendChild(card);
    }
    wrap.appendChild(kpi);

    const ctrl = el("div", { css: "display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:12px;" });
    const outInp = el("input", { css: `${inputCss}width:95px;` });
    outInp.type = "number";
    outInp.min = "0";
    outInp.value = String(expectedOutTokens);
    outInp.addEventListener("change", () => {
      expectedOutTokens = Math.max(0, Number(outInp.value) || 0);
      render();
    });
    const callsInp = el("input", { css: `${inputCss}width:85px;` });
    callsInp.type = "number";
    callsInp.min = "1";
    callsInp.value = String(dailyCalls);
    callsInp.addEventListener("change", () => {
      dailyCalls = Math.max(1, Number(callsInp.value) || 1);
      render();
    });
    ctrl.append(
      el("span", { text: "预计单次输出 Tokens：" }),
      outInp,
      el("span", { text: "日调用次数（推算月费）：" }),
      callsInp,
    );
    wrap.appendChild(ctrl);

    const costs = computeModelCosts(est.estimatedTokens, expectedOutTokens, dailyCalls);
    const tbl = el("div", { css: "display:flex;flex-direction:column;gap:5px;" });
    for (const c of costs) {
      const row = el("div", {
        css: "display:grid;grid-template-columns:1.6fr 0.7fr 0.8fr 0.9fr 0.8fr;gap:8px;align-items:center;padding:7px 10px;border-radius:9px;border:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.03);font-size:12px;",
      });
      row.append(
        el("div", { text: c.name, css: "font-weight:600;" }),
        el("div", { text: `${c.contextK}K 上下文`, css: "opacity:0.75;" }),
        el("div", { text: `单次 $${c.perCallUsd.toFixed(5)}`, css: "font-family:monospace;" }),
        el("div", { text: `月估 ¥${c.monthlyCny.toFixed(2)}`, css: "font-family:monospace;color:#6ee7b7;font-weight:600;" }),
        el("div", { text: `占窗 ${c.contextPct}%`, css: "opacity:0.75;text-align:right;" }),
      );
      tbl.appendChild(row);
    }
    wrap.appendChild(tbl);
    return wrap;
  }

  function renderTemplatesTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });

    const tplRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const t of PROMPT_TEMPLATES) {
      const b = el("button", { text: t.title, css: btnCss(selectedTplId === t.id) });
      b.type = "button";
      b.addEventListener("click", () => {
        selectedTplId = t.id;
        systemDraft = t.system;
        userDraft = t.user;
        varValues = { ...t.defaults };
        render();
      });
      tplRow.appendChild(b);
    }
    wrap.appendChild(tplRow);

    const grid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:10px;" });
    const left = el("div", { css: "display:flex;flex-direction:column;gap:7px;" });
    left.appendChild(el("label", { text: "System Prompt", css: "font-size:11.5px;font-weight:700;" }));
    const sysTa = el("textarea", { css: `${inputCss}min-height:62px;resize:vertical;` });
    sysTa.value = systemDraft;
    sysTa.addEventListener("input", () => {
      systemDraft = sysTa.value;
      render();
    });

    left.appendChild(el("label", { text: "User Prompt（支持 {{变量}} 占位符）", css: "font-size:11.5px;font-weight:700;" }));
    const usrTa = el("textarea", { css: `${inputCss}min-height:115px;resize:vertical;` });
    usrTa.value = userDraft;
    usrTa.addEventListener("input", () => {
      userDraft = usrTa.value;
      render();
    });
    left.append(sysTa, usrTa);

    const vars = extractTemplateVars(`${systemDraft}\n${userDraft}`);
    if (vars.length) {
      left.appendChild(el("div", { text: `变量填充 (${vars.length})`, css: "font-size:11.5px;font-weight:700;margin-top:4px;" }));
      for (const v of vars) {
        const row = el("div", { css: "display:flex;gap:6px;align-items:center;" });
        row.appendChild(el("span", { text: `{{${v}}}`, css: "font-family:monospace;font-size:11.5px;min-width:95px;color:#c084fc;" }));
        const inp = el("input", { css: `${inputCss}flex:1;` });
        inp.value = varValues[v] || "";
        inp.addEventListener("input", () => {
          varValues[v] = inp.value;
          render();
        });
        row.appendChild(inp);
        left.appendChild(row);
      }
    }

    const renderedSys = renderTemplateString(systemDraft, varValues);
    const renderedUsr = renderTemplateString(userDraft, varValues);
    const fullText = renderedSys ? `[SYSTEM]\n${renderedSys}\n\n[USER]\n${renderedUsr}` : renderedUsr;
    const est = estimateTokens(fullText);

    const right = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
    right.appendChild(
      el("div", {
        text: `实时组装预览 · 约 ${est.estimatedTokens} Tokens`,
        css: "font-size:12px;font-weight:700;color:#7dd3fc;",
      }),
    );
    right.appendChild(
      el("pre", {
        text: fullText,
        css: "margin:0;flex:1;min-height:220px;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.3);font-family:ui-monospace,Consolas,monospace;font-size:12px;white-space:pre-wrap;overflow:auto;line-height:1.55;",
      }),
    );

    const acts = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const cpBtn = el("button", { text: "📋 复制最终提示词", css: btnCss(true) });
    cpBtn.type = "button";
    cpBtn.addEventListener("click", () => {
      void navigator.clipboard?.writeText(renderedUsr);
      ctx.toast("已复制渲染后的 User Prompt");
    });

    const jsonBtn = el("button", { text: "📦 导出 messages JSON", css: btnCss(false) });
    jsonBtn.type = "button";
    jsonBtn.addEventListener("click", () => {
      const payload = JSON.stringify(
        {
          messages: [
            ...(renderedSys ? [{ role: "system", content: renderedSys }] : []),
            { role: "user", content: renderedUsr },
          ],
        },
        null,
        2,
      );
      downloadBlob("prompt-messages.json", new Blob([payload], { type: "application/json;charset=utf-8" }));
      ctx.toast("已导出 messages JSON");
    });

    const noteBtn = el("button", { text: "📝 存模板至 Notes", css: btnCss(false) });
    noteBtn.type = "button";
    noteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `AI 提示词 · ${PROMPT_TEMPLATES.find((t) => t.id === selectedTplId)?.title || "自定义"}`,
        body: `## System\n\n${renderedSys}\n\n## User\n\n${renderedUsr}`,
        tags: ["Prompt", "AI工程"],
      });
      ctx.toast("已保存提示词至 Guandao Notes");
    });

    const sendLintBtn = el("button", { text: "🩺 送去质量体检 →", css: btnCss(false) });
    sendLintBtn.type = "button";
    sendLintBtn.addEventListener("click", () => {
      activeTab = "lint";
      render();
    });

    acts.append(cpBtn, jsonBtn, noteBtn, sendLintBtn);
    right.appendChild(acts);
    grid.append(left, right);
    wrap.appendChild(grid);
    return wrap;
  }

  function renderLintTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const renderedSys = renderTemplateString(systemDraft, varValues);
    const renderedUsr = renderTemplateString(userDraft, varValues);
    const report = lintPromptQuality(renderedSys, renderedUsr);
    const gradeCol =
      report.grade === "S" ? "#34d399" : report.grade === "A" ? "#38bdf8" : report.grade === "B" ? "#fbbf24" : "#f87171";

    const banner = el("div", {
      css: `padding:12px 14px;border-radius:12px;border:1px solid ${gradeCol}66;background:${gradeCol}16;display:flex;align-items:center;justify-content:space-between;`,
    });
    banner.append(
      el("div", { text: `提示词工程质量综合评分：${report.score} / 100`, css: "font-size:14px;font-weight:700;" }),
      el("div", { text: `评级 ${report.grade}`, css: `font-size:20px;font-weight:800;color:${gradeCol};` }),
    );
    wrap.appendChild(banner);

    const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:8px;" });
    for (const c of report.checks) {
      const card = el("div", {
        css: `padding:10px;border-radius:10px;border:1px solid ${c.passed ? "rgba(52,211,153,0.35)" : "rgba(251,191,36,0.35)"};background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:4px;`,
      });
      card.append(
        el("div", {
          text: `${c.passed ? "✅" : "⚠️"} ${c.label} (+${c.weight}分)`,
          css: `font-size:12.5px;font-weight:700;color:${c.passed ? "#6ee7b7" : "#fde68a"};`,
        }),
        el("div", { text: c.tip, css: "font-size:11.5px;opacity:0.8;line-height:1.5;" }),
      );
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  function renderRagTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const bar = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;" });
    const modeSel = el("select", { css: inputCss });
    for (const [v, l] of [
      ["markdown", "按 Markdown 标题"],
      ["paragraph", "按空行段落"],
      ["fixed", "固定字符滑窗"],
    ] as const) {
      const o = el("option", { text: l });
      o.value = v;
      if (ragMode === v) o.selected = true;
      modeSel.appendChild(o);
    }
    modeSel.addEventListener("change", () => {
      ragMode = modeSel.value as typeof ragMode;
      render();
    });

    const szInp = el("input", { css: `${inputCss}width:80px;` });
    szInp.type = "number";
    szInp.min = "80";
    szInp.max = "4000";
    szInp.value = String(ragChunkChars);
    szInp.addEventListener("change", () => {
      ragChunkChars = Math.max(80, Number(szInp.value) || 200);
      render();
    });

    const ovInp = el("input", { css: `${inputCss}width:70px;` });
    ovInp.type = "number";
    ovInp.min = "0";
    ovInp.max = "1000";
    ovInp.value = String(ragOverlapChars);
    ovInp.addEventListener("change", () => {
      ragOverlapChars = Math.max(0, Number(ovInp.value) || 0);
      render();
    });

    bar.append(
      el("span", { text: "策略：" }),
      modeSel,
      el("span", { text: "块上限(字)：" }),
      szInp,
      el("span", { text: "重叠(字)：" }),
      ovInp,
    );
    wrap.appendChild(bar);

    const ta = el("textarea", { css: `${inputCss}min-height:90px;resize:vertical;` });
    ta.value = ragText;
    ta.addEventListener("input", () => {
      ragText = ta.value;
      render();
    });
    wrap.appendChild(ta);

    const chunks = chunkTextForRag(ragText, {
      mode: ragMode,
      chunkChars: ragChunkChars,
      overlapChars: ragOverlapChars,
    });
    const avgTok = chunks.length ? Math.round(chunks.reduce((s, c) => s + c.tokens, 0) / chunks.length) : 0;

    wrap.appendChild(
      el("div", {
        text: `共切出 ${chunks.length} 个 Chunk · 平均 ${avgTok} Tokens/块`,
        css: "font-size:12.5px;font-weight:700;color:#c084fc;",
      }),
    );

    const canvas = document.createElement("canvas");
    canvas.style.cssText = "border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.22);";
    drawChunkCanvas(canvas, chunks);
    wrap.appendChild(canvas);

    const list = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
    for (const ch of chunks) {
      const card = el("div", {
        css: "padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);",
      });
      card.append(
        el("div", {
          text: `Chunk #${ch.index} · ${ch.chars} 字 · ~${ch.tokens} Tokens` + (ch.overlapChars ? ` · 重叠 ${ch.overlapChars} 字` : ""),
          css: "font-size:11px;font-weight:700;color:#7dd3fc;margin-bottom:3px;",
        }),
        el("div", { text: ch.text, css: "font-size:12px;white-space:pre-wrap;line-height:1.5;opacity:0.9;" }),
      );
      list.appendChild(card);
    }
    wrap.appendChild(list);

    return wrap;
  }

  function render() {
    root.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;",
    });
    const nav = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, label] of [
      ["tokens", "🧮 Token 与费用估算"],
      ["templates", "🧩 参数化模板工坊"],
      ["lint", "🩺 提示词质量体检"],
      ["rag", "✂️ RAG 切片实验室"],
    ] as const) {
      const b = el("button", { text: label, css: btnCss(activeTab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = k;
        render();
      });
      nav.appendChild(b);
    }
    shell.appendChild(nav);

    const body = el("div", { css: "flex:1;overflow:auto;padding-right:4px;" });
    if (activeTab === "tokens") body.appendChild(renderTokensTab());
    else if (activeTab === "templates") body.appendChild(renderTemplatesTab());
    else if (activeTab === "lint") body.appendChild(renderLintTab());
    else body.appendChild(renderRagTab());
    shell.appendChild(body);

    root.appendChild(shell);
  }

  render();
}
