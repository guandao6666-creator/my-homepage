/**
 * Guandao OS 1.10 · 极光双语打字与代码盲打训练营（Aurora Typing & Code Speed Lab）
 *
 * 100% 浏览器本地离线运行，零 HTML/URL 安全汇：
 * - 4 大实战模式：英文盲打 / 代码专训（TS·Python·Rust 符号高频特训）/ 中文汉字（IME 安全）/ 自定义文本
 * - 逐字实时正误高亮、实时 WPM/CPM/准确率、HiDPI 实时速度曲线画布
 * - 弱键热力分析（定位最容易按错的字母与代码符号）
 * - 本地持久化历史记录与个人最佳（PB）检测，刷新 PB 联动灵动岛祝贺，支持一键导出训练报告存 Notes
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  TYPING_PASSAGES,
  buildTypingReportMarkdown,
  evaluateTypingProgress,
  summarizeTypingHistory,
  type TypingMetrics,
  type TypingMode,
  type TypingSessionRecord,
} from "./typing-engine";

const HISTORY_KEY = "guandao.os39.typingHistory.v1";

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

function loadHistory(): TypingSessionRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 60) : [];
  } catch {
    return [];
  }
}

function saveHistory(records: TypingSessionRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, 60)));
  } catch {
    // ignore quota
  }
}

export function renderTypeLabStudio(): string {
  return `<div class="os39-typelab" data-typelab-root style="height:100%;display:flex;flex-direction:column;overflow:hidden"></div>`;
}

export function initTypeLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-typelab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let mode: TypingMode = "english";
  let passageIdx = 0;
  let customText =
    "Type anything you want here: API keys, poetry, algorithms, or study notes. Practice builds effortless muscle memory.";
  let typed = "";
  let startedAt = 0;
  let finishedAt = 0;
  let composing = false;
  let keyErrors: Record<string, number> = {};
  let wpmTimeline: number[] = [];
  let lastSampleSec = 0;
  let history: TypingSessionRecord[] = loadHistory();
  let lastCompletedMetrics: TypingMetrics | null = null;
  let timerId = 0;

  const btnStyle = (active: boolean) =>
    active
      ? "padding:6px 12px;border-radius:9px;border:1px solid rgba(56,189,248,0.6);background:rgba(56,189,248,0.22);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer"
      : "padding:6px 12px;border-radius:9px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.04);color:inherit;font-size:12px;cursor:pointer";

  function passagesForMode() {
    return TYPING_PASSAGES.filter((p) => p.mode === mode);
  }

  function currentPassage(): { title: string; text: string } {
    if (mode === "custom") {
      return { title: "自定义练习文本", text: customText.trim() || "请输入自定义练习文本" };
    }
    const list = passagesForMode();
    const chosen = list[passageIdx % Math.max(1, list.length)] || TYPING_PASSAGES[0];
    return { title: chosen.title, text: chosen.text };
  }

  function resetSession() {
    typed = "";
    startedAt = 0;
    finishedAt = 0;
    keyErrors = {};
    wpmTimeline = [];
    lastSampleSec = 0;
    lastCompletedMetrics = null;
    if (timerId) {
      window.clearInterval(timerId);
      timerId = 0;
    }
  }

  function elapsedMs(): number {
    if (!startedAt) return 0;
    return Math.max(100, (finishedAt || Date.now()) - startedAt);
  }

  function drawSpeedChart(canvas: HTMLCanvasElement, samples: number[], isChinese: boolean): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(320, canvas.clientWidth || 440);
    const cssH = 116;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const g = canvas.getContext("2d");
    if (!g) return;

    g.save();
    g.scale(dpr, dpr);
    g.fillStyle = "rgba(15,23,42,0.52)";
    g.fillRect(0, 0, cssW, cssH);

    // Grid lines
    g.strokeStyle = "rgba(148,163,184,0.16)";
    g.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (cssH / 4) * i;
      g.beginPath();
      g.moveTo(34, y);
      g.lineTo(cssW - 10, y);
      g.stroke();
    }

    if (samples.length < 2) {
      g.fillStyle = "rgba(148,163,184,0.75)";
      g.font = "12px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText("开始打字后实时绘制每秒速度趋势曲线…", cssW / 2, cssH / 2 + 4);
      g.restore();
      return;
    }

    const maxVal = Math.max(40, ...samples) * 1.15;
    const padL = 36;
    const padR = 12;
    const padT = 14;
    const padB = 18;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;

    // Area fill
    const grad = g.createLinearGradient(0, padT, 0, cssH - padB);
    grad.addColorStop(0, "rgba(56,189,248,0.34)");
    grad.addColorStop(1, "rgba(56,189,248,0.02)");

    g.beginPath();
    samples.forEach((v, idx) => {
      const x = padL + (idx / Math.max(1, samples.length - 1)) * plotW;
      const y = padT + plotH - (v / maxVal) * plotH;
      if (idx === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.strokeStyle = "#38bdf8";
    g.lineWidth = 2.2;
    g.stroke();

    g.lineTo(padL + plotW, padT + plotH);
    g.lineTo(padL, padT + plotH);
    g.closePath();
    g.fillStyle = grad;
    g.fill();

    // Y axis labels
    g.fillStyle = "#94a3b8";
    g.font = "10.5px ui-monospace, monospace";
    g.textAlign = "right";
    g.fillText(String(Math.round(maxVal)), padL - 5, padT + 6);
    g.fillText(String(Math.round(maxVal / 2)), padL - 5, padT + plotH / 2 + 3);
    g.fillText("0", padL - 5, padT + plotH + 3);

    g.textAlign = "left";
    g.fillStyle = "#7dd3fc";
    g.fillText(`实时${isChinese ? "字/分" : "WPM"}曲线（共 ${samples.length}s）`, padL + 4, padT + 6);
    g.restore();
  }

  let metricsBox: HTMLElement | null = null;
  let passageDisplay: HTMLElement | null = null;
  let weakKeyBox: HTMLElement | null = null;
  let chartCanvas: HTMLCanvasElement | null = null;
  let progressFill: HTMLElement | null = null;

  function updateLivePanels() {
    const p = currentPassage();
    const m = evaluateTypingProgress(p.text, typed, elapsedMs(), keyErrors, mode);

    if (progressFill) {
      progressFill.style.width = `${m.progressPct}%`;
    }

    if (metricsBox) {
      metricsBox.replaceChildren();
      const summary = summarizeTypingHistory(history);
      const speedLabel = mode === "chinese" ? "实时速度（字/分）" : "实时速度（WPM）";
      const speedVal = mode === "chinese" ? `${m.cpm}` : `${m.wpm}`;
      const bestVal = summary.bestWpmByMode[mode];
      const cards: Array<[string, string, string]> = [
        [speedLabel, speedVal, "#38bdf8"],
        ["准确率", `${m.accuracyPct}%`, m.accuracyPct >= 95 ? "#34d399" : m.accuracyPct >= 88 ? "#fbbf24" : "#fb7185"],
        ["进度 / 用时", `${m.progressPct}% · ${startedAt ? `${m.elapsedSec}s` : "0.0s"}`, "#c084fc"],
        ["本模式最佳", bestVal > 0 ? `${bestVal} ${mode === "chinese" ? "字/分" : "WPM"}` : "等待首轮", "#fbbf24"],
      ];
      for (const [k, v, col] of cards) {
        const c = h("div", {
          style:
            "padding:8px 11px;border-radius:10px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.2)",
        });
        c.append(
          h("div", { style: "font-size:11px;opacity:0.72" }, k),
          h("div", { style: `font-size:18px;font-weight:800;margin-top:2px;color:${col};font-variant-numeric:tabular-nums` }, v),
        );
        metricsBox.appendChild(c);
      }
    }

    if (passageDisplay) {
      passageDisplay.replaceChildren();
      const normTarget = p.text.replace(/\r\n/g, "\n");
      const normTyped = typed.replace(/\r\n/g, "\n");
      const frag = document.createDocumentFragment();

      for (let i = 0; i < normTarget.length; i++) {
        const ch = normTarget[i];
        const span = document.createElement("span");
        span.textContent = ch === "\n" ? "↵\n" : ch;
        if (i < normTyped.length) {
          if (normTyped[i] === ch) {
            span.style.color = "#6ee7b7";
          } else {
            span.style.background = "rgba(244,63,94,0.34)";
            span.style.color = "#fecdd3";
            span.style.borderRadius = "3px";
          }
        } else if (i === normTyped.length) {
          span.style.background = "rgba(56,189,248,0.34)";
          span.style.color = "#ffffff";
          span.style.borderRadius = "3px";
          span.style.outline = "1px solid rgba(56,189,248,0.8)";
        } else {
          span.style.opacity = "0.52";
        }
        frag.appendChild(span);
      }
      passageDisplay.appendChild(frag);
    }

    if (weakKeyBox) {
      weakKeyBox.replaceChildren();
      if (!m.weakKeys.length) {
        weakKeyBox.appendChild(
          h("span", { style: "font-size:12px;opacity:0.72" }, "暂无错误按键记录，保持稳定节奏！"),
        );
      } else {
        for (const wk of m.weakKeys) {
          const hot = wk.errors >= 3 ? "rgba(244,63,94,0.28)" : "rgba(251,146,60,0.22)";
          const bd = wk.errors >= 3 ? "rgba(244,63,94,0.55)" : "rgba(251,146,60,0.45)";
          weakKeyBox.appendChild(
            h(
              "span",
              {
                style: `padding:4px 9px;border-radius:8px;background:${hot};border:1px solid ${bd};font-size:11.5px;font-family:ui-monospace,monospace`,
              },
              `${wk.key} · 错 ${wk.errors} 次 (${wk.accuracyPct}%)`,
            ),
          );
        }
      }
    }

    if (chartCanvas) {
      drawSpeedChart(chartCanvas, wpmTimeline, mode === "chinese");
    }

    // Complete session if exact match
    if (m.completed && !finishedAt) {
      finishedAt = Date.now();
      if (timerId) {
        window.clearInterval(timerId);
        timerId = 0;
      }
      const finalMetrics = evaluateTypingProgress(p.text, typed, elapsedMs(), keyErrors, mode);
      lastCompletedMetrics = finalMetrics;
      const prevBest = summarizeTypingHistory(history).bestWpmByMode[mode];
      const currentScore = mode === "chinese" ? finalMetrics.cpm : finalMetrics.wpm;

      const rec: TypingSessionRecord = {
        id: `${Date.now()}`,
        mode,
        title: p.title,
        wpm: finalMetrics.wpm,
        cpm: finalMetrics.cpm,
        accuracyPct: finalMetrics.accuracyPct,
        elapsedSec: finalMetrics.elapsedSec,
        chars: finalMetrics.targetLength,
        at: Date.now(),
      };
      history = [rec, ...history].slice(0, 60);
      saveHistory(history);

      const unit = mode === "chinese" ? `${finalMetrics.cpm} 字/分` : `${finalMetrics.wpm} WPM`;
      if (currentScore > prevBest) {
        ctx.toast(`🏆 新纪录！${unit} · 准确率 ${finalMetrics.accuracyPct}%`);
        window.dispatchEvent(
          new CustomEvent("guandao:island-notify", {
            detail: { icon: "⌨️", title: `打字新纪录 ${unit}`, sub: `准确率 ${finalMetrics.accuracyPct}%` },
          }),
        );
      } else {
        ctx.toast(`✅ 本轮完成：${unit} · 准确率 ${finalMetrics.accuracyPct}%`);
      }
      render();
    }
  }

  function ensureTimer() {
    if (timerId) return;
    timerId = window.setInterval(() => {
      if (!startedAt || finishedAt) return;
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      if (sec > lastSampleSec) {
        lastSampleSec = sec;
        const p = currentPassage();
        const m = evaluateTypingProgress(p.text, typed, Date.now() - startedAt, keyErrors, mode);
        wpmTimeline.push(mode === "chinese" ? m.cpm : m.wpm);
        if (wpmTimeline.length > 180) wpmTimeline.shift();
      }
      updateLivePanels();
    }, 350);
  }

  function render() {
    root.replaceChildren();

    const header = h("div", {
      style:
        "display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.2);flex-wrap:wrap",
    });
    const titleBox = h("div");
    titleBox.append(
      h("div", { style: "font-size:14px;font-weight:700" }, "⌨️ 极光双语打字与代码盲打训练营"),
      h("div", { style: "font-size:11px;opacity:0.72" }, "英文盲打 · 代码符号特训 · 中文 IME 测速 · 弱键热力与速度曲线"),
    );

    const modeBar = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const modes: Array<{ id: TypingMode; label: string }> = [
      { id: "english", label: "🔤 英文盲打" },
      { id: "code", label: "💻 代码符号" },
      { id: "chinese", label: "🀄 中文输入" },
      { id: "custom", label: "✏️ 自定义" },
    ];
    for (const m of modes) {
      const b = h("button", { type: "button", style: btnStyle(mode === m.id) }, m.label);
      b.addEventListener("click", () => {
        mode = m.id;
        passageIdx = 0;
        resetSession();
        render();
      });
      modeBar.appendChild(b);
    }
    header.append(titleBox, modeBar);
    root.appendChild(header);

    const body = h("div", { style: "flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px" });
    root.appendChild(body);

    // Passage switcher + action buttons
    const subBar = h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" });
    const leftCtl = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" });
    if (mode !== "custom") {
      const list = passagesForMode();
      list.forEach((p, idx) => {
        const b = h("button", { type: "button", style: btnStyle(idx === passageIdx % list.length) }, `${p.title} (${p.difficulty})`);
        b.addEventListener("click", () => {
          passageIdx = idx;
          resetSession();
          render();
        });
        leftCtl.appendChild(b);
      });
    } else {
      leftCtl.appendChild(h("span", { style: "font-size:12px;opacity:0.8" }, "在下方粘贴任意英文、中文或代码片段即可开练："));
    }

    const rightCtl = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const restartBtn = h("button", { type: "button", style: btnStyle(false) }, "↻ 重开本轮");
    restartBtn.addEventListener("click", () => {
      resetSession();
      render();
    });
    const saveNoteBtn = h("button", { type: "button", style: btnStyle(false) }, "📝 存报告到 Notes");
    saveNoteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `打字训练报告 · ${new Date().toLocaleDateString("zh-CN")}`,
        body: buildTypingReportMarkdown(history, lastCompletedMetrics),
        tags: ["打字训练", "效率提升"],
      });
      ctx.toast("已将打字训练报告存入 Guandao Notes");
    });
    rightCtl.append(restartBtn, saveNoteBtn);
    subBar.append(leftCtl, rightCtl);
    body.appendChild(subBar);

    if (mode === "custom") {
      const customInp = h("textarea", {
        rows: "2",
        placeholder: "粘贴你想练习的自定义段落或代码…",
        style:
          "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.58);color:inherit;font:12.5px/1.5 ui-monospace,monospace",
      });
      customInp.value = customText;
      customInp.addEventListener("change", () => {
        customText = customInp.value;
        resetSession();
        render();
      });
      body.appendChild(customInp);
    }

    // Metrics cards
    metricsBox = h("div", { style: "display:grid;grid-template-columns:repeat(4,1fr);gap:8px" });
    body.appendChild(metricsBox);

    // Progress bar
    const progTrack = h("div", {
      style: "height:6px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:hidden",
    });
    progressFill = h("div", {
      style: "height:100%;width:0%;background:linear-gradient(90deg,#0ea5e9,#34d399);transition:width .12s ease",
    });
    progTrack.appendChild(progressFill);
    body.appendChild(progTrack);

    // Target passage visual highlight display
    passageDisplay = h("div", {
      style:
        mode === "code"
          ? "padding:14px 16px;border-radius:12px;background:rgba(2,6,23,0.62);border:1px solid rgba(148,163,184,0.24);font:500 14.5px/1.75 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;user-select:none"
          : "padding:14px 16px;border-radius:12px;background:rgba(2,6,23,0.54);border:1px solid rgba(148,163,184,0.24);font:500 16px/1.85 system-ui,-apple-system,sans-serif;white-space:pre-wrap;word-break:break-word;user-select:none",
    });
    body.appendChild(passageDisplay);

    // IME-safe typing textarea
    const inputBox = h("textarea", {
      rows: mode === "code" ? "4" : "3",
      spellcheck: "false",
      autocomplete: "off",
      placeholder:
        mode === "chinese"
          ? "在此直接使用中文输入法跟打上方段落（完整支持拼音组词）…"
          : mode === "code"
            ? "在此敲入上方代码（支持 Tab 缩进 2 空格与回车换行）…"
            : "点击此处开始打字计时（支持退格修正）…",
      style:
        "width:100%;box-sizing:border-box;padding:10px 12px;border-radius:11px;border:1px solid rgba(56,189,248,0.42);background:rgba(15,23,42,0.72);color:inherit;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;resize:none",
    });
    inputBox.value = typed;

    const handleTypedChange = (nextVal: string) => {
      if (finishedAt) return;
      const p = currentPassage();
      const normTarget = p.text.replace(/\r\n/g, "\n");
      if (!startedAt && nextVal.length > 0) {
        startedAt = Date.now();
        ensureTimer();
      }
      // Track newly introduced typo keys (only on forward typing, not backspace)
      if (nextVal.length > typed.length) {
        for (let i = typed.length; i < nextVal.length; i++) {
          const expected = normTarget[i];
          if (expected !== undefined && nextVal[i] !== expected) {
            const keyLabel = expected === "\n" ? "Enter" : expected === " " ? "Space" : expected;
            keyErrors[keyLabel] = (keyErrors[keyLabel] || 0) + 1;
          }
        }
      }
      typed = nextVal;
      updateLivePanels();
    };

    inputBox.addEventListener("compositionstart", () => {
      composing = true;
    });
    inputBox.addEventListener("compositionend", () => {
      composing = false;
      handleTypedChange(inputBox.value);
    });
    inputBox.addEventListener("input", () => {
      if (composing) return;
      handleTypedChange(inputBox.value);
    });
    inputBox.addEventListener("keydown", (ev) => {
      if (ev.key === "Tab" && mode === "code") {
        ev.preventDefault();
        const start = inputBox.selectionStart;
        const end = inputBox.selectionEnd;
        const next = `${inputBox.value.slice(0, start)}  ${inputBox.value.slice(end)}`;
        inputBox.value = next;
        inputBox.selectionStart = inputBox.selectionEnd = start + 2;
        handleTypedChange(next);
      }
    });
    body.appendChild(inputBox);

    // Bottom split: Speed chart + Weak keys & History
    const bottom = h("div", { style: "display:grid;grid-template-columns:1.25fr 1fr;gap:10px" });

    const chartCard = h("div", {
      style:
        "padding:10px 12px;border-radius:11px;background:rgba(15,23,42,0.44);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px",
    });
    chartCanvas = h("canvas", { style: "width:100%;height:116px;border-radius:8px;display:block" });
    chartCard.appendChild(chartCanvas);
    chartCard.appendChild(h("div", { style: "font-size:11.5px;font-weight:700" }, "🔥 易错弱键分析（Weak Keys）"));
    weakKeyBox = h("div", { style: "display:flex;flex-wrap:wrap;gap:5px" });
    chartCard.appendChild(weakKeyBox);

    const histCard = h("div", {
      style:
        "padding:10px 12px;border-radius:11px;background:rgba(15,23,42,0.44);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:6px;max-height:205px;overflow:auto",
    });
    const histHead = h("div", { style: "display:flex;justify-content:space-between;align-items:center" });
    histHead.appendChild(h("strong", { style: "font-size:12px" }, `🏅 最近训练记录（${history.length} 轮）`));
    if (history.length) {
      const clearHBtn = h("button", { type: "button", style: "border:0;background:none;color:#fda4af;font-size:11px;cursor:pointer" }, "清空");
      clearHBtn.addEventListener("click", () => {
        history = [];
        saveHistory(history);
        render();
      });
      histHead.appendChild(clearHBtn);
    }
    histCard.appendChild(histHead);
    if (!history.length) {
      histCard.appendChild(h("div", { style: "font-size:11.5px;opacity:0.7;padding:8px 0" }, "完成任意一轮练习后，这里会自动记录你的速度成长轨迹。"));
    } else {
      for (const r of history.slice(0, 8)) {
        const row = h("div", {
          style:
            "display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 7px;border-radius:7px;background:rgba(255,255,255,0.035);font-size:11.5px",
        });
        const unit = r.mode === "chinese" ? `${r.cpm} 字/分` : `${r.wpm} WPM`;
        row.append(
          h("span", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, r.title),
          h("span", { style: "font-family:ui-monospace,monospace;color:#38bdf8;font-weight:700;white-space:nowrap" }, `${unit} · ${r.accuracyPct}%`),
        );
        histCard.appendChild(row);
      }
    }

    bottom.append(chartCard, histCard);
    body.appendChild(bottom);

    updateLivePanels();
  }

  render();

  return () => {
    if (timerId) window.clearInterval(timerId);
  };
}
