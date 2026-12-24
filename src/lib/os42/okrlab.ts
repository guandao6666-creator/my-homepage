/**
 * Guandao OS 1.13 · 极光理性决策、OKR 与复盘工坊（Aurora Decision Matrix & OKR Studio）
 *
 * 100% 纯 DOM + HiDPI Canvas，零 innerHTML / 零 URL Sink：
 *   - Tab 1：加权多准则理性决策矩阵（MCDA）+ 3 套实战模板 + 权重敏感性预警 + 堆叠贡献条形图
 *   - Tab 2：季度 OKR 目标追踪（递增/递减指标、信心状态、总进度圆环画布、localStorage 持久化）
 *   - Tab 3：SWOT 战略四象限 & KPT 复盘画布 + 一键生成 Markdown 备忘录存入 Guandao Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildDecisionCsv,
  buildDecisionMarkdown,
  buildOkrMarkdown,
  buildRetroMarkdown,
  computeKrProgress,
  computeObjectiveProgress,
  computeOkrSummary,
  DECISION_TEMPLATES,
  DEFAULT_OKRS,
  DEFAULT_RETRO,
  evaluateDecisionMatrix,
  type DecisionCriterion,
  type DecisionEvaluation,
  type DecisionOption,
  type KrConfidence,
  type OkrObjective,
  type RetroState,
} from "./okr-engine";

const STORAGE_KEY = "guandao.okrlab.state.v1";

type PersistedState = {
  decisionTitle: string;
  criteria: DecisionCriterion[];
  options: DecisionOption[];
  okrs: OkrObjective[];
  retro: RetroState;
};

export const renderOkrLabStudio = (): string =>
  `<div data-okrlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.criteria) && Array.isArray(parsed.options) && Array.isArray(parsed.okrs) && parsed.retro) {
        return {
          decisionTitle: parsed.decisionTitle || DECISION_TEMPLATES[0].title,
          criteria: parsed.criteria,
          options: parsed.options,
          okrs: parsed.okrs,
          retro: parsed.retro,
        };
      }
    }
  } catch {
    /* ignore */
  }
  const tpl = DECISION_TEMPLATES[0];
  return {
    decisionTitle: tpl.title,
    criteria: structuredClone(tpl.criteria),
    options: structuredClone(tpl.options),
    okrs: structuredClone(DEFAULT_OKRS),
    retro: structuredClone(DEFAULT_RETRO),
  };
}

function saveState(st: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  } catch {
    /* ignore */
  }
}

const CHART_PALETTE = ["#38bdf8", "#34d399", "#a78bfa", "#fbbf24", "#f472b6", "#fb7185", "#2dd4bf"];

export function initOkrLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-okrlab-root]");
  if (!root) return;

  let activeTab: "decision" | "okr" | "retro" = "decision";
  const st = loadState();

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(251,191,36,0.68)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(251,191,36,0.2)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:7px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:4px 7px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function drawDecisionChart(canvas: HTMLCanvasElement, evalRes: DecisionEvaluation) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 540;
    const rowH = 34;
    const H = Math.max(120, 26 + evalRes.ranked.length * rowH + 16);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${H}px`;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);

    const labelW = 148;
    const barMaxW = W - labelW - 62;

    evalRes.ranked.forEach((opt, idx) => {
      const y = 18 + idx * rowH;
      g.fillStyle = "#e2e8f0";
      g.font = idx === 0 ? "700 12px system-ui" : "500 11.5px system-ui";
      g.textAlign = "left";
      const lbl = opt.name.length > 13 ? `${opt.name.slice(0, 12)}…` : opt.name;
      g.fillText(`${idx === 0 ? "🏆 " : ""}${lbl}`, 6, y + 15);

      // Background track
      g.fillStyle = "rgba(255,255,255,0.06)";
      g.beginPath();
      g.roundRect(labelW, y + 3, barMaxW, 18, 6);
      g.fill();

      let x = labelW;
      opt.contributions.forEach((c, cIdx) => {
        const segW = (c.points / 100) * barMaxW;
        if (segW > 0.5) {
          g.fillStyle = CHART_PALETTE[cIdx % CHART_PALETTE.length];
          g.fillRect(x, y + 3, segW, 18);
          x += segW;
        }
      });

      g.fillStyle = idx === 0 ? "#fde68a" : "#cbd5e1";
      g.font = "700 12px system-ui";
      g.textAlign = "right";
      g.fillText(`${opt.totalScore100}`, W - 8, y + 16);
    });
  }

  function drawOkrRing(canvas: HTMLCanvasElement, pct: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const S = 140;
    canvas.width = S * dpr;
    canvas.height = S * dpr;
    canvas.style.width = `${S}px`;
    canvas.style.height = `${S}px`;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, S, S);
    const cx = S / 2;
    const cy = S / 2;
    const r = 52;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.strokeStyle = "rgba(255,255,255,0.1)";
    g.lineWidth = 12;
    g.stroke();

    g.beginPath();
    g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.max(0, Math.min(100, pct)) / 100) * Math.PI * 2);
    g.strokeStyle = pct >= 70 ? "#34d399" : pct >= 40 ? "#fbbf24" : "#38bdf8";
    g.lineWidth = 12;
    g.lineCap = "round";
    g.stroke();

    g.fillStyle = "#f8fafc";
    g.font = "700 22px system-ui";
    g.textAlign = "center";
    g.fillText(`${pct}%`, cx, cy + 6);
    g.fillStyle = "rgba(226,232,240,0.7)";
    g.font = "10.5px system-ui";
    g.fillText("综合 OKR", cx, cy + 23);
  }

  function renderDecision(): HTMLElement {
    const evalRes = evaluateDecisionMatrix(st.criteria, st.options);
    const wrap = el("div", { css: "flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto;" });

    // Top template & action bar
    const topBar = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const titleIn = el("input", { css: inputCss + "flex:1;min-width:170px;font-weight:700;" });
    titleIn.value = st.decisionTitle;
    titleIn.placeholder = "决策主题…";
    titleIn.addEventListener("input", () => {
      st.decisionTitle = titleIn.value;
      saveState(st);
    });
    topBar.appendChild(titleIn);

    for (const tpl of DECISION_TEMPLATES) {
      const b = el("button", { text: tpl.title, css: btnCss(false) + "padding:4px 8px;font-size:11px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        st.decisionTitle = tpl.title;
        st.criteria = structuredClone(tpl.criteria);
        st.options = structuredClone(tpl.options);
        saveState(st);
        ctx.toast(`已载入模板：${tpl.title}`);
        render();
      });
      topBar.appendChild(b);
    }

    const csvBtn = el("button", { text: "导出 CSV", css: btnCss(false) + "padding:4px 8px;font-size:11px;" });
    csvBtn.type = "button";
    csvBtn.addEventListener("click", () => {
      const csv = "\ufeff" + buildDecisionCsv(st.criteria, st.options, evalRes);
      downloadBlob("decision-matrix.csv", new Blob([csv], { type: "text/csv;charset=utf-8" }));
      ctx.toast("已导出决策矩阵 CSV");
    });

    const noteBtn = el("button", { text: "📝 存决策备忘", css: btnCss(true) + "padding:4px 9px;font-size:11px;" });
    noteBtn.type = "button";
    noteBtn.addEventListener("click", () => {
      const md = buildDecisionMarkdown(st.decisionTitle, st.criteria, st.options, evalRes);
      saveMarkdownToNotes({ title: `决策：${st.decisionTitle}`, body: md, tags: ["决策矩阵", "MCDA"] });
      ctx.toast("已保存理性决策备忘录至 Guandao Notes");
    });
    topBar.append(csvBtn, noteBtn);

    // Winner & Chart card
    const summaryCard = el("div", {
      css: "border:1px solid rgba(251,191,36,0.34);border-radius:12px;padding:10px 12px;background:rgba(15,23,42,0.28);display:flex;flex-direction:column;gap:6px;",
    });
    if (evalRes.winner) {
      summaryCard.appendChild(
        el("div", {
          text: `🏆 综合最优：${evalRes.winner.name}（${evalRes.winner.totalScore100} / 100 分，领先第二名 ${evalRes.margin} 分）`,
          css: "font-size:13px;font-weight:700;color:#fde68a;",
        }),
      );
    }
    const cv = document.createElement("canvas");
    drawDecisionChart(cv, evalRes);
    summaryCard.appendChild(cv);

    if (evalRes.sensitivityWarnings.length > 0) {
      for (const w of evalRes.sensitivityWarnings.slice(0, 2)) {
        summaryCard.appendChild(
          el("div", {
            text: `⚠️ ${w}`,
            css: "font-size:11.5px;padding:5px 8px;border-radius:7px;background:rgba(251,191,36,0.14);color:#fde68a;",
          }),
        );
      }
    } else if (evalRes.ranked.length >= 2) {
      summaryCard.appendChild(
        el("div", {
          text: "✓ 稳定性校验通过：单项权重 ±35% 扰动下最优解保持稳健。",
          css: "font-size:11.5px;color:#6ee7b7;",
        }),
      );
    }

    // Matrix editor table
    const tableCard = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:10px;background:rgba(15,23,42,0.24);overflow:auto;display:flex;flex-direction:column;gap:8px;",
    });
    const tbl = document.createElement("table");
    tbl.style.cssText = "width:100%;border-collapse:collapse;font-size:12px;";
    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    const thCss = "text-align:left;padding:5px;border-bottom:1px solid rgba(255,255,255,0.12);font-size:11.5px;";
    hr.appendChild(el("th", { text: "评估维度", css: thCss }));
    hr.appendChild(el("th", { text: "权重 (1-10)", css: thCss + "width:84px;" }));
    hr.appendChild(el("th", { text: "方向", css: thCss + "width:92px;" }));
    for (const opt of st.options) {
      const th = el("th", { css: thCss + "min-width:110px;" });
      const oIn = el("input", { css: inputCss + "width:100%;font-weight:600;" });
      oIn.value = opt.name;
      oIn.addEventListener("input", () => {
        opt.name = oIn.value;
        saveState(st);
      });
      th.appendChild(oIn);
      hr.appendChild(th);
    }
    hr.appendChild(el("th", { text: "", css: thCss + "width:32px;" }));
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement("tbody");
    st.criteria.forEach((c, cIdx) => {
      const tr = document.createElement("tr");
      const tdCss = "padding:4px 5px;border-bottom:1px solid rgba(255,255,255,0.06);";

      const tdName = el("td", { css: tdCss });
      const nIn = el("input", { css: inputCss + "width:100%;" });
      nIn.value = c.name;
      nIn.addEventListener("input", () => {
        c.name = nIn.value;
        saveState(st);
      });
      tdName.appendChild(nIn);

      const tdW = el("td", { css: tdCss });
      const wIn = el("input", { css: inputCss + "width:68px;" });
      wIn.type = "number";
      wIn.min = "1";
      wIn.max = "10";
      wIn.value = String(c.weight);
      wIn.addEventListener("input", () => {
        c.weight = Math.max(1, Math.min(10, Number(wIn.value) || 1));
        saveState(st);
        render();
      });
      tdW.appendChild(wIn);

      const tdDir = el("td", { css: tdCss });
      const dBtn = el("button", {
        text: c.direction === "lower" ? "↓ 越低越好" : "↑ 越高越好",
        css: btnCss(false) + "padding:3px 6px;font-size:10.5px;white-space:nowrap;",
      });
      dBtn.type = "button";
      dBtn.addEventListener("click", () => {
        c.direction = c.direction === "lower" ? "higher" : "lower";
        saveState(st);
        render();
      });
      tdDir.appendChild(dBtn);

      tr.append(tdName, tdW, tdDir);
      for (const opt of st.options) {
        const tdS = el("td", { css: tdCss });
        const sIn = el("input", { css: inputCss + "width:74px;" });
        sIn.type = "number";
        sIn.min = "0";
        sIn.max = "10";
        sIn.step = "0.5";
        sIn.value = String(opt.scores[c.id] ?? 5);
        sIn.addEventListener("input", () => {
          opt.scores[c.id] = Math.max(0, Math.min(10, Number(sIn.value) || 0));
          saveState(st);
          render();
        });
        tdS.appendChild(sIn);
        tr.appendChild(tdS);
      }

      const tdDel = el("td", { css: tdCss });
      if (st.criteria.length > 1) {
        const delB = el("button", { text: "×", css: btnCss(false) + "padding:2px 6px;" });
        delB.type = "button";
        delB.addEventListener("click", () => {
          st.criteria.splice(cIdx, 1);
          saveState(st);
          render();
        });
        tdDel.appendChild(delB);
      }
      tr.appendChild(tdDel);
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    tableCard.appendChild(tbl);

    const editBtns = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
    const addCritBtn = el("button", { text: "＋ 添加评估维度", css: btnCss(false) + "font-size:11.5px;padding:4px 9px;" });
    addCritBtn.type = "button";
    addCritBtn.addEventListener("click", () => {
      const cid = `c-${Date.now()}`;
      st.criteria.push({ id: cid, name: `维度 ${st.criteria.length + 1}`, weight: 5, direction: "higher" });
      for (const opt of st.options) opt.scores[cid] = 6;
      saveState(st);
      render();
    });
    const addOptBtn = el("button", { text: "＋ 添加候选方案", css: btnCss(false) + "font-size:11.5px;padding:4px 9px;" });
    addOptBtn.type = "button";
    addOptBtn.addEventListener("click", () => {
      if (st.options.length >= 6) {
        ctx.toast("最多对比 6 个候选方案");
        return;
      }
      const scores: Record<string, number> = {};
      for (const c of st.criteria) scores[c.id] = 6;
      st.options.push({ id: `o-${Date.now()}`, name: `方案 ${st.options.length + 1}`, scores });
      saveState(st);
      render();
    });
    editBtns.append(addCritBtn, addOptBtn);
    tableCard.appendChild(editBtns);

    wrap.append(topBar, summaryCard, tableCard);
    return wrap;
  }

  function renderOkr(): HTMLElement {
    const summary = computeOkrSummary(st.okrs);
    const wrap = el("div", { css: "flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto;" });

    const headCard = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.28);display:flex;gap:16px;align-items:center;flex-wrap:wrap;",
    });
    const ring = document.createElement("canvas");
    drawOkrRing(ring, summary.overallPct);
    const info = el("div", { css: "flex:1;min-width:200px;display:flex;flex-direction:column;gap:6px;" });
    info.append(
      el("strong", { text: `季度 OKR 总览（${summary.totalObjectives} 个目标 · ${summary.totalKrs} 项关键结果）`, css: "font-size:14px;" }),
      el("div", {
        text: `🟢 进展正常 ${summary.onTrack} · 🟡 存在风险 ${summary.atRisk} · 🔴 进度偏离 ${summary.offTrack}`,
        css: "font-size:12px;opacity:0.86;",
      }),
    );
    const hBtns = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
    const addObjBtn = el("button", { text: "＋ 新增 Objective", css: btnCss(false) + "font-size:11.5px;" });
    addObjBtn.type = "button";
    addObjBtn.addEventListener("click", () => {
      st.okrs.push({
        id: `obj-${Date.now()}`,
        title: "新的季度核心目标",
        quarter: "2027 Q1",
        keyResults: [{ id: `kr-${Date.now()}`, title: "可量化关键结果 1", start: 0, current: 20, target: 100, unit: "%", confidence: "on_track" }],
      });
      saveState(st);
      render();
    });
    const expOkrBtn = el("button", { text: "📝 存 OKR 报告至 Notes", css: btnCss(true) + "font-size:11.5px;" });
    expOkrBtn.type = "button";
    expOkrBtn.addEventListener("click", () => {
      saveMarkdownToNotes({ title: "季度 OKR 进度报告", body: buildOkrMarkdown(st.okrs), tags: ["OKR", "目标"] });
      ctx.toast("已保存 OKR 报告至 Guandao Notes");
    });
    hBtns.append(addObjBtn, expOkrBtn);
    info.appendChild(hBtns);
    headCard.append(ring, info);
    wrap.appendChild(headCard);

    st.okrs.forEach((obj, oIdx) => {
      const objPct = computeObjectiveProgress(obj);
      const card = el("div", {
        css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.24);display:flex;flex-direction:column;gap:8px;",
      });
      const oTop = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
      const qIn = el("input", { css: inputCss + "width:84px;font-weight:700;" });
      qIn.value = obj.quarter;
      qIn.addEventListener("input", () => {
        obj.quarter = qIn.value;
        saveState(st);
      });
      const tIn = el("input", { css: inputCss + "flex:1;min-width:160px;font-weight:700;" });
      tIn.value = obj.title;
      tIn.addEventListener("input", () => {
        obj.title = tIn.value;
        saveState(st);
      });
      oTop.append(
        qIn,
        tIn,
        el("span", { text: `${objPct}%`, css: "font-size:13px;font-weight:700;color:#6ee7b7;" }),
      );
      if (st.okrs.length > 1) {
        const rmObj = el("button", { text: "删除目标", css: btnCss(false) + "padding:3px 7px;font-size:11px;color:#fca5a5;" });
        rmObj.type = "button";
        rmObj.addEventListener("click", () => {
          st.okrs.splice(oIdx, 1);
          saveState(st);
          render();
        });
        oTop.appendChild(rmObj);
      }
      card.appendChild(oTop);

      obj.keyResults.forEach((kr, kIdx) => {
        const pct = computeKrProgress(kr);
        const krRow = el("div", {
          css: "padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:5px;",
        });
        const kTop = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
        const kt = el("input", { css: inputCss + "flex:1;min-width:160px;" });
        kt.value = kr.title;
        kt.addEventListener("input", () => {
          kr.title = kt.value;
          saveState(st);
        });
        const curIn = el("input", { css: inputCss + "width:70px;" });
        curIn.type = "number";
        curIn.value = String(kr.current);
        curIn.title = "当前值";
        curIn.addEventListener("input", () => {
          kr.current = Number(curIn.value || 0);
          saveState(st);
          render();
        });
        const tgtIn = el("input", { css: inputCss + "width:70px;" });
        tgtIn.type = "number";
        tgtIn.value = String(kr.target);
        tgtIn.title = "目标值";
        tgtIn.addEventListener("input", () => {
          kr.target = Number(tgtIn.value || 0);
          saveState(st);
          render();
        });
        const unitIn = el("input", { css: inputCss + "width:48px;" });
        unitIn.value = kr.unit;
        unitIn.addEventListener("input", () => {
          kr.unit = unitIn.value;
          saveState(st);
        });
        const confSel = el("select", { css: inputCss + "width:92px;" });
        for (const [k, l] of [["on_track", "🟢 正常"], ["at_risk", "🟡 风险"], ["off_track", "🔴 偏离"]] as const) {
          const o = document.createElement("option");
          o.value = k;
          o.textContent = l;
          if (k === kr.confidence) o.selected = true;
          confSel.appendChild(o);
        }
        confSel.addEventListener("change", () => {
          kr.confidence = confSel.value as KrConfidence;
          saveState(st);
          render();
        });
        const rmKr = el("button", { text: "×", css: btnCss(false) + "padding:2px 7px;" });
        rmKr.type = "button";
        rmKr.addEventListener("click", () => {
          obj.keyResults.splice(kIdx, 1);
          saveState(st);
          render();
        });
        kTop.append(kt, el("span", { text: "当前", css: "font-size:11px;opacity:0.65;" }), curIn, el("span", { text: "/", css: "opacity:0.5;" }), tgtIn, unitIn, confSel, rmKr);

        const barTrack = el("div", { css: "height:6px;border-radius:999px;background:rgba(255,255,255,0.09);overflow:hidden;" });
        barTrack.appendChild(
          el("div", {
            css: `height:100%;width:${pct}%;background:${kr.confidence === "on_track" ? "#34d399" : kr.confidence === "at_risk" ? "#fbbf24" : "#f87171"};border-radius:999px;`,
          }),
        );
        krRow.append(kTop, barTrack);
        card.appendChild(krRow);
      });

      const addKrBtn = el("button", { text: "＋ 添加关键结果 (KR)", css: btnCss(false) + "align-self:flex-start;padding:3px 9px;font-size:11px;" });
      addKrBtn.type = "button";
      addKrBtn.addEventListener("click", () => {
        obj.keyResults.push({
          id: `kr-${Date.now()}`,
          title: "新增量化 KR",
          start: 0,
          current: 0,
          target: 100,
          unit: "%",
          confidence: "on_track",
        });
        saveState(st);
        render();
      });
      card.appendChild(addKrBtn);
      wrap.appendChild(card);
    });

    return wrap;
  }

  function renderRetro(): HTMLElement {
    const wrap = el("div", { css: "flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto;" });
    const top = el("div", { css: "display:flex;gap:8px;align-items:center;" });
    const topicIn = el("input", { css: inputCss + "flex:1;font-weight:700;" });
    topicIn.value = st.retro.topic;
    topicIn.addEventListener("input", () => {
      st.retro.topic = topicIn.value;
      saveState(st);
    });
    const saveNote = el("button", { text: "📝 存复盘纪要至 Notes", css: btnCss(true) });
    saveNote.type = "button";
    saveNote.addEventListener("click", () => {
      saveMarkdownToNotes({ title: `复盘：${st.retro.topic}`, body: buildRetroMarkdown(st.retro), tags: ["SWOT", "KPT", "复盘"] });
      ctx.toast("已保存 SWOT + KPT 复盘至 Guandao Notes");
    });
    top.append(topicIn, saveNote);

    const mkQuad = (title: string, color: string, val: string, onChange: (s: string) => void) => {
      const box = el("div", {
        css: `border:1px solid ${color}44;background:${color}12;border-radius:10px;padding:9px;display:flex;flex-direction:column;gap:5px;`,
      });
      box.appendChild(el("strong", { text: title, css: `font-size:12px;color:${color};` }));
      const ta = el("textarea", { css: inputCss + "width:100%;min-height:82px;resize:vertical;line-height:1.5;" });
      ta.value = val;
      ta.addEventListener("input", () => {
        onChange(ta.value);
        saveState(st);
      });
      box.appendChild(ta);
      return box;
    };

    const swotGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    swotGrid.append(
      mkQuad("💪 优势 Strengths", "#34d399", st.retro.swot.strengths, (v) => (st.retro.swot.strengths = v)),
      mkQuad("⚠️ 劣势 Weaknesses", "#fbbf24", st.retro.swot.weaknesses, (v) => (st.retro.swot.weaknesses = v)),
      mkQuad("🚀 机会 Opportunities", "#38bdf8", st.retro.swot.opportunities, (v) => (st.retro.swot.opportunities = v)),
      mkQuad("🛡️ 威胁 Threats", "#f87171", st.retro.swot.threats, (v) => (st.retro.swot.threats = v)),
    );

    const kptGrid = el("div", { css: "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;" });
    kptGrid.append(
      mkQuad("✅ Keep（继续保持）", "#34d399", st.retro.kpt.keep, (v) => (st.retro.kpt.keep = v)),
      mkQuad("🔍 Problem（待解问题）", "#f87171", st.retro.kpt.problem, (v) => (st.retro.kpt.problem = v)),
      mkQuad("🧪 Try（下步行动）", "#a78bfa", st.retro.kpt.tryItems, (v) => (st.retro.kpt.tryItems = v)),
    );

    wrap.append(top, swotGrid, kptGrid);
    return wrap;
  }

  function render() {
    root!.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;",
    });
    const nav = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    nav.appendChild(el("strong", { text: "🧭 极光理性决策、OKR 与复盘工坊", css: "font-size:14px;margin-right:6px;" }));
    const tabs: Array<[typeof activeTab, string]> = [
      ["decision", "⚖️ 加权决策矩阵"],
      ["okr", "🎯 季度 OKR 追踪"],
      ["retro", "🧩 SWOT 与 KPT 复盘"],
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
    if (activeTab === "decision") shell.appendChild(renderDecision());
    else if (activeTab === "okr") shell.appendChild(renderOkr());
    else shell.appendChild(renderRetro());
    root!.appendChild(shell);
  }

  render();
}
