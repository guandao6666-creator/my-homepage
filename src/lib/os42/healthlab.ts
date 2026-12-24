/**
 * Guandao OS 1.13 · 极光健康体能、配速与营养计算工坊（Aurora Fitness, Pace & Nutrition Lab）
 *
 * 100% 纯 DOM + HiDPI Canvas，零 innerHTML / 零 URL Sink：
 *   - Tab 1：跑步配速、Riegel 赛事预测、负分段配速柱状图与 Karvonen 5 级心率区间
 *   - Tab 2：BMR/TDEE 代谢、BMI 与三大营养素环形图
 *   - Tab 3：1RM 力量推算与 IPF 国际色标奥林匹克杠铃配重可视化画布
 *   - Tab 4：90 分钟睡眠周期、运动饮水计划与一键生成 Markdown 健康计划存入 Notes
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildHealthPlanMarkdown,
  computeBarbellPlates,
  computeHeartRateZones,
  computeHydrationPlan,
  computeNutritionPlan,
  computeOneRepMax,
  computePaceMetrics,
  computeSleepCycles,
  formatDurationHms,
  formatPace,
} from "./health-engine";

export const renderHealthLabStudio = (): string =>
  `<div data-healthlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

const PLATE_COLORS: Record<number, { bg: string; h: number; w: number }> = {
  25: { bg: "#ef4444", h: 112, w: 18 },
  20: { bg: "#3b82f6", h: 108, w: 16 },
  15: { bg: "#eab308", h: 96, w: 15 },
  10: { bg: "#22c55e", h: 84, w: 14 },
  5: { bg: "#e2e8f0", h: 70, w: 12 },
  2.5: { bg: "#475569", h: 56, w: 10 },
  1.25: { bg: "#94a3b8", h: 46, w: 9 },
};

export function initHealthLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-healthlab-root]");
  if (!root) return;

  let activeTab: "pace" | "nutrition" | "strength" | "sleep" = "pace";

  // Pace state
  let distanceKm = 10;
  let totalMinutes = 48;
  let totalRemSec = 30;
  let splitStrategy: "even" | "negative" | "positive" = "negative";
  let ageHr = 26;
  let restingHr = 58;

  // Nutrition state
  let sex: "male" | "female" = "male";
  let heightCm = 175;
  let weightKg = 68;
  let activityMult = 1.55;
  let goal: "cut" | "maintain" | "bulk" = "maintain";

  // Strength state
  let liftWeightKg = 80;
  let liftReps = 5;
  let barbellTargetKg = 102.5;
  let barKg = 20;

  // Sleep & hydration state
  let wakeTime = "07:00";
  let onsetMin = 14;
  let exerciseMin = 45;

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(52,211,153,0.68)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(52,211,153,0.2)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;width:100%;";

  const field = (label: string, ctrl: HTMLElement) => {
    const w = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
    w.append(el("span", { text: label, css: "opacity:0.78;" }), ctrl);
    return w;
  };

  const numInput = (val: number, min: number, max: number, step: number, onChange: (v: number) => void) => {
    const inp = el("input", { css: inputCss });
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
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

  function drawSplitCanvas(canvas: HTMLCanvasElement, splits: ReturnType<typeof computePaceMetrics>["splits"]) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 520;
    const H = 165;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${H}px`;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);

    const paces = splits.map((s) => s.paceSecPerKm);
    const minP = Math.min(...paces) * 0.94;
    const maxP = Math.max(...paces) * 1.04;
    const span = Math.max(1, maxP - minP);

    const padL = 16;
    const padR = 16;
    const padT = 26;
    const padB = 28;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const barW = Math.max(20, chartW / splits.length - 10);

    splits.forEach((s, idx) => {
      const x = padL + idx * (chartW / splits.length) + 5;
      const ratio = (s.paceSecPerKm - minP) / span;
      const bh = Math.max(18, chartH * (0.35 + ratio * 0.65));
      const y = padT + (chartH - bh);

      const grad = g.createLinearGradient(x, y, x, padT + chartH);
      grad.addColorStop(0, "#34d399");
      grad.addColorStop(1, "#38bdf8");
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(x, y, barW, bh, 6);
      g.fill();

      g.fillStyle = "#e2e8f0";
      g.font = "600 10.5px system-ui";
      g.textAlign = "center";
      g.fillText(formatPace(s.paceSecPerKm), x + barW / 2, y - 6);

      g.fillStyle = "rgba(226,232,240,0.72)";
      g.font = "10px system-ui";
      g.fillText(`S${idx + 1}`, x + barW / 2, H - 10);
    });
  }

  function drawMacroDonut(canvas: HTMLCanvasElement, plan: ReturnType<typeof computeNutritionPlan>) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 240;
    const H = 200;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);

    const cx = W / 2;
    const cy = H / 2;
    const r = 72;
    const segs: Array<[number, string]> = [
      [plan.proteinPct, "#34d399"],
      [plan.carbsPct, "#38bdf8"],
      [plan.fatPct, "#fbbf24"],
    ];
    let ang = -Math.PI / 2;
    for (const [pct, color] of segs) {
      const sweep = (pct / 100) * Math.PI * 2;
      g.beginPath();
      g.arc(cx, cy, r, ang, ang + sweep);
      g.strokeStyle = color;
      g.lineWidth = 22;
      g.stroke();
      ang += sweep;
    }
    g.fillStyle = "#f8fafc";
    g.font = "700 20px system-ui";
    g.textAlign = "center";
    g.fillText(`${plan.targetCalories}`, cx, cy + 4);
    g.fillStyle = "rgba(226,232,240,0.72)";
    g.font = "11px system-ui";
    g.fillText("kcal / 天", cx, cy + 22);
  }

  function drawBarbellCanvas(canvas: HTMLCanvasElement, load: ReturnType<typeof computeBarbellPlates>) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 540;
    const H = 165;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${H}px`;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, W, H);

    const cy = H / 2 - 4;
    // Bar shaft
    g.fillStyle = "#cbd5e1";
    g.fillRect(36, cy - 5, W - 72, 10);
    // Sleeves
    g.fillStyle = "#94a3b8";
    g.fillRect(156, cy - 11, 14, 22);
    g.fillRect(W - 170, cy - 11, 14, 22);

    // Draw plates symmetrically
    let leftX = 152;
    let rightX = W - 152;
    for (const p of load.perSidePlates) {
      const style = PLATE_COLORS[p] || { bg: "#94a3b8", h: 52, w: 10 };
      leftX -= style.w + 2;
      g.fillStyle = style.bg;
      g.beginPath();
      g.roundRect(leftX, cy - style.h / 2, style.w, style.h, 3);
      g.fill();

      g.beginPath();
      g.roundRect(rightX, cy - style.h / 2, style.w, style.h, 3);
      g.fill();
      rightX += style.w + 2;
    }

    g.fillStyle = "#e2e8f0";
    g.font = "600 12px system-ui";
    g.textAlign = "center";
    g.fillText(
      `总重 ${load.achievedKg} kg（杠铃杆 ${load.barKg} kg + 单边 ${load.perSidePlates.length ? load.perSidePlates.join(" + ") + " kg" : "空杆"}）`,
      W / 2,
      H - 12,
    );
  }

  function renderPace(): HTMLElement {
    const paceRes = computePaceMetrics(distanceKm, totalMinutes * 60 + totalRemSec, splitStrategy);
    const hrRes = computeHeartRateZones(ageHr, restingHr);

    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:270px 1fr;gap:12px;",
    });
    const left = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });

    const presetRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
    for (const [lbl, d] of [
      ["5K", 5],
      ["10K", 10],
      ["半马", 21.0975],
      ["全马", 42.195],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(Math.abs(distanceKm - d) < 0.05) + "padding:3px 8px;font-size:11px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        distanceKm = d;
        render();
      });
      presetRow.appendChild(b);
    }
    left.appendChild(presetRow);

    left.appendChild(field("距离 (km)", numInput(distanceKm, 0.5, 200, 0.5, (v) => (distanceKm = v))));
    const timeRow = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;" });
    timeRow.append(
      field("用时 · 分钟", numInput(totalMinutes, 1, 900, 1, (v) => (totalMinutes = v))),
      field("用时 · 秒", numInput(totalRemSec, 0, 59, 1, (v) => (totalRemSec = v))),
    );
    left.appendChild(timeRow);

    const stratRow = el("div", { css: "display:flex;gap:5px;" });
    for (const [k, l] of [
      ["negative", "负分段(前慢后快)"],
      ["even", "匀速"],
      ["positive", "正分段"],
    ] as const) {
      const b = el("button", { text: l, css: btnCss(splitStrategy === k) + "flex:1;padding:4px 5px;font-size:10.5px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        splitStrategy = k;
        render();
      });
      stratRow.appendChild(b);
    }
    left.appendChild(stratRow);

    const hrRow = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;" });
    hrRow.append(
      field("年龄", numInput(ageHr, 12, 95, 1, (v) => (ageHr = v))),
      field("静息心率 (bpm)", numInput(restingHr, 35, 110, 1, (v) => (restingHr = v))),
    );
    left.appendChild(hrRow);

    const kpi = el("div", {
      css: "padding:9px;border-radius:10px;background:rgba(52,211,153,0.14);border:1px solid rgba(52,211,153,0.4);display:flex;flex-direction:column;gap:3px;",
    });
    kpi.append(
      el("strong", { text: `配速 ${formatPace(paceRes.paceSecPerKm)} / km`, css: "font-size:15px;color:#6ee7b7;" }),
      el("div", { text: `速度 ${paceRes.speedKmh} km/h · ${formatPace(paceRes.paceSecPerMile)} / mi`, css: "font-size:11.5px;opacity:0.86;" }),
      el("div", { text: `Tanaka 最大心率 ≈ ${hrRes.maxHr} bpm`, css: "font-size:11.5px;opacity:0.86;" }),
    );
    left.appendChild(kpi);

    const right = el("div", {
      css: "display:flex;flex-direction:column;gap:10px;overflow:auto;",
    });

    const chartBox = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:10px;background:rgba(15,23,42,0.26);",
    });
    chartBox.appendChild(el("strong", { text: "分段配速柱状图（越低越快）", css: "font-size:12px;display:block;margin-bottom:4px;" }));
    const cv = document.createElement("canvas");
    chartBox.appendChild(cv);
    drawSplitCanvas(cv, paceRes.splits);

    const predGrid = el("div", { css: "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;" });
    for (const p of paceRes.predictions) {
      const c = el("div", {
        css: "border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:8px;background:rgba(255,255,255,0.04);",
      });
      c.append(
        el("div", { text: p.label, css: "font-size:11px;opacity:0.75;" }),
        el("strong", { text: formatDurationHms(p.predictedSec), css: "font-size:14px;display:block;margin:2px 0;" }),
        el("div", { text: `${formatPace(p.paceSecPerKm)}/km`, css: "font-size:11px;color:#7dd3fc;" }),
      );
      predGrid.appendChild(c);
    }

    const hrBox = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:10px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:5px;",
    });
    hrBox.appendChild(el("strong", { text: "Karvonen 储备心率 5 级训练区间", css: "font-size:12px;" }));
    for (const z of hrRes.zones) {
      const row = el("div", {
        css: "display:grid;grid-template-columns:36px 96px 100px 1fr;gap:8px;align-items:center;font-size:11.5px;padding:4px 7px;border-radius:7px;background:rgba(255,255,255,0.04);",
      });
      row.append(
        el("strong", { text: z.zone, css: `color:${z.color};` }),
        el("span", { text: z.name }),
        el("strong", { text: `${z.minBpm}–${z.maxBpm} bpm` }),
        el("span", { text: z.purpose, css: "opacity:0.78;" }),
      );
      hrBox.appendChild(row);
    }

    right.append(chartBox, predGrid, hrBox);
    grid.append(left, right);
    return grid;
  }

  function renderNutrition(): HTMLElement {
    const plan = computeNutritionPlan({ sex, age: ageHr, heightCm, weightKg, activityMultiplier: activityMult, goal });
    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:280px 1fr;gap:12px;",
    });
    const left = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });

    const sexRow = el("div", { css: "display:flex;gap:6px;" });
    for (const [k, l] of [["male", "男"], ["female", "女"]] as const) {
      const b = el("button", { text: l, css: btnCss(sex === k) + "flex:1;" });
      b.type = "button";
      b.addEventListener("click", () => {
        sex = k;
        render();
      });
      sexRow.appendChild(b);
    }
    left.appendChild(sexRow);

    const r1 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;" });
    r1.append(
      field("身高 (cm)", numInput(heightCm, 130, 220, 1, (v) => (heightCm = v))),
      field("体重 (kg)", numInput(weightKg, 35, 200, 0.5, (v) => (weightKg = v))),
    );
    left.append(r1, field("年龄", numInput(ageHr, 12, 95, 1, (v) => (ageHr = v))));

    const actSel = el("select", { css: inputCss });
    const acts: Array<[number, string]> = [
      [1.2, "久坐办公（几乎不运动）"],
      [1.375, "轻度活跃（每周 1–3 次）"],
      [1.55, "中度活跃（每周 3–5 次）"],
      [1.725, "高度活跃（每周 6–7 次）"],
      [1.9, "高强度体能训练 / 体力劳动"],
    ];
    for (const [m, l] of acts) {
      const o = document.createElement("option");
      o.value = String(m);
      o.textContent = l;
      if (Math.abs(activityMult - m) < 0.01) o.selected = true;
      actSel.appendChild(o);
    }
    actSel.addEventListener("change", () => {
      activityMult = Number(actSel.value);
      render();
    });
    left.appendChild(field("日常活动系数", actSel));

    const goalRow = el("div", { css: "display:flex;gap:6px;" });
    for (const [k, l] of [
      ["cut", "科学减脂 -15%"],
      ["maintain", "维持体重"],
      ["bulk", "精益增肌 +10%"],
    ] as const) {
      const b = el("button", { text: l, css: btnCss(goal === k) + "flex:1;padding:5px 4px;font-size:11px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        goal = k;
        render();
      });
      goalRow.appendChild(b);
    }
    left.appendChild(goalRow);

    const right = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:14px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:12px;overflow:auto;",
    });
    const top = el("div", { css: "display:flex;gap:16px;align-items:center;flex-wrap:wrap;" });
    const donut = document.createElement("canvas");
    drawMacroDonut(donut, plan);
    const metrics = el("div", { css: "flex:1;min-width:200px;display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    const cards: Array<[string, string, string]> = [
      ["基础代谢 BMR", `${plan.bmr} kcal`, "#94a3b8"],
      ["每日总消耗 TDEE", `${plan.tdee} kcal`, "#38bdf8"],
      ["BMI 体质指数", `${plan.bmi} (${plan.bmiCategory})`, "#34d399"],
      ["参考健康体重", `${plan.healthyWeightRangeKg[0]}–${plan.healthyWeightRangeKg[1]} kg`, "#c4b5fd"],
    ];
    for (const [k, v, c] of cards) {
      const card = el("div", { css: "padding:9px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);" });
      card.append(el("div", { text: k, css: "font-size:11px;opacity:0.74;" }), el("strong", { text: v, css: `font-size:14px;color:${c};` }));
      metrics.appendChild(card);
    }
    top.append(donut, metrics);

    const macros = el("div", { css: "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;" });
    const mDefs: Array<[string, string, string, string]> = [
      ["蛋白质 Protein", `${plan.proteinG} g / 天`, `${plan.proteinPct}% · ${(plan.proteinG / weightKg).toFixed(1)} g/kg`, "#34d399"],
      ["碳水化合物 Carbs", `${plan.carbsG} g / 天`, `${plan.carbsPct}% · 供能主力`, "#38bdf8"],
      ["健康脂肪 Fat", `${plan.fatG} g / 天`, `${plan.fatPct}% · 激素与吸收`, "#fbbf24"],
    ];
    for (const [t, val, sub, col] of mDefs) {
      const c = el("div", { css: `padding:10px;border-radius:10px;background:${col}16;border:1px solid ${col}44;` });
      c.append(
        el("div", { text: t, css: "font-size:11.5px;opacity:0.85;" }),
        el("strong", { text: val, css: `font-size:17px;color:${col};display:block;margin:3px 0;` }),
        el("div", { text: sub, css: "font-size:11px;opacity:0.78;" }),
      );
      macros.appendChild(c);
    }

    right.append(top, macros);
    grid.append(left, right);
    return grid;
  }

  function renderStrength(): HTMLElement {
    const oneRm = computeOneRepMax(liftWeightKg, liftReps);
    const plates = computeBarbellPlates(barbellTargetKg, barKg);

    const wrap = el("div", { css: "flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto;" });
    const top = el("div", { css: "display:grid;grid-template-columns:280px 1fr;gap:12px;" });
    const left = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;",
    });
    left.append(
      el("strong", { text: "🏋️ 1RM 极限推算", css: "font-size:13px;" }),
      field("训练重量 (kg)", numInput(liftWeightKg, 5, 400, 2.5, (v) => (liftWeightKg = v))),
      field("完成次数 (Reps)", numInput(liftReps, 1, 20, 1, (v) => (liftReps = v))),
      el("div", {
        text: `综合估算 1RM：${oneRm.average} kg（Epley ${oneRm.epley} · Brzycki ${oneRm.brzycki} · Lombardi ${oneRm.lombardi}）`,
        css: "font-size:11.5px;padding:8px;border-radius:8px;background:rgba(52,211,153,0.14);color:#6ee7b7;",
      }),
    );

    const right = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.26);display:grid;grid-template-columns:repeat(4,1fr);gap:7px;",
    });
    for (const l of oneRm.loads) {
      const b = el("button", {
        css:
          "border:1px solid rgba(255,255,255,0.1);border-radius:9px;padding:7px;background:rgba(255,255,255,0.04);" +
          "color:inherit;text-align:left;cursor:pointer;",
      });
      b.type = "button";
      b.append(
        el("div", { text: `${l.pct}% · ${l.estReps}`, css: "font-size:10.5px;opacity:0.72;" }),
        el("strong", { text: `${l.weightKg} kg`, css: "font-size:14px;" }),
      );
      b.addEventListener("click", () => {
        barbellTargetKg = Math.max(barKg, Math.round(l.weightKg / 2.5) * 2.5);
        render();
      });
      right.appendChild(b);
    }
    top.append(left, right);

    const plateCard = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;",
    });
    const pCtrl = el("div", { css: "display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;" });
    const tWrap = field("目标杠铃总重 (kg)", numInput(barbellTargetKg, 20, 400, 2.5, (v) => (barbellTargetKg = v)));
    tWrap.style.width = "160px";
    const barSel = el("select", { css: inputCss });
    for (const [kg, lbl] of [[20, "20 kg 标准男杆"], [15, "15 kg 标准女杆"], [10, "10 kg 训练杆"]] as const) {
      const o = document.createElement("option");
      o.value = String(kg);
      o.textContent = lbl;
      if (kg === barKg) o.selected = true;
      barSel.appendChild(o);
    }
    barSel.addEventListener("change", () => {
      barKg = Number(barSel.value);
      render();
    });
    const bWrap = field("杠铃杆重", barSel);
    bWrap.style.width = "150px";
    pCtrl.append(
      tWrap,
      bWrap,
      el("span", {
        text: plates.remainderKg > 0 ? `⚠️ 最小片精度差 ${plates.remainderKg} kg` : "✓ 精确配平",
        css: `font-size:12px;padding-bottom:6px;color:${plates.remainderKg > 0 ? "#fbbf24" : "#34d399"};`,
      }),
    );
    const cv = document.createElement("canvas");
    drawBarbellCanvas(cv, plates);
    plateCard.append(pCtrl, cv);

    wrap.append(top, plateCard);
    return wrap;
  }

  function renderSleep(): HTMLElement {
    const sleep = computeSleepCycles(wakeTime, onsetMin);
    const hydr = computeHydrationPlan(weightKg, exerciseMin);

    const grid = el("div", { css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:12px;" });
    const left = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:14px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:10px;",
    });
    left.appendChild(el("strong", { text: "🌙 90 分钟睡眠周期入睡推算", css: "font-size:13.5px;" }));
    const row = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    const wIn = el("input", { css: inputCss });
    wIn.type = "time";
    wIn.value = wakeTime;
    wIn.addEventListener("input", () => {
      wakeTime = wIn.value || "07:00";
      render();
    });
    row.append(
      field("计划起床时刻", wIn),
      field("预计入睡耗时 (分钟)", numInput(onsetMin, 0, 60, 1, (v) => (onsetMin = v))),
    );
    left.appendChild(row);
    for (const s of sleep) {
      const card = el("div", {
        css: "display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:10px;background:rgba(129,140,248,0.14);border:1px solid rgba(129,140,248,0.35);",
      });
      card.append(
        el("div", { text: `${s.cycles} 个周期 · 实睡 ${s.sleepHours}h · ${s.tag}`, css: "font-size:12px;" }),
        el("strong", { text: `建议 ${s.bedtime} 上床`, css: "font-size:15px;color:#c4b5fd;" }),
      );
      left.appendChild(card);
    }

    const right = el("div", {
      css: "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:14px;background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:10px;",
    });
    right.appendChild(el("strong", { text: "💧 每日科学饮水与健康计划导出", css: "font-size:13.5px;" }));
    const r2 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    r2.append(
      field("当前体重 (kg)", numInput(weightKg, 35, 200, 0.5, (v) => (weightKg = v))),
      field("今日运动时长 (分钟)", numInput(exerciseMin, 0, 300, 5, (v) => (exerciseMin = v))),
    );
    right.appendChild(r2);
    right.appendChild(
      el("div", {
        text: `今日推荐总饮水量：${hydr.totalMl} ml（约 ${hydr.cups250ml} 杯 250ml）\n${hydr.breakdown}`,
        css: "padding:12px;border-radius:10px;background:rgba(56,189,248,0.15);border:1px solid rgba(56,189,248,0.4);font-size:13px;line-height:1.6;white-space:pre-line;",
      }),
    );

    const exportBtn = el("button", {
      text: "📝 一键生成完整健康计划存入 Guandao Notes",
      css:
        "margin-top:auto;border:0;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-weight:700;" +
        "border-radius:10px;padding:9px 14px;font-size:12.5px;cursor:pointer;",
    });
    exportBtn.type = "button";
    exportBtn.addEventListener("click", () => {
      const md = buildHealthPlanMarkdown({
        pace: computePaceMetrics(distanceKm, totalMinutes * 60 + totalRemSec, splitStrategy),
        nutrition: computeNutritionPlan({ sex, age: ageHr, heightCm, weightKg, activityMultiplier: activityMult, goal }),
        oneRm: computeOneRepMax(liftWeightKg, liftReps),
        hydration: hydr,
        wakeTime,
        sleep,
      });
      saveMarkdownToNotes({ title: "个人体能配速与营养计划", body: md, tags: ["健康", "运动"] });
      ctx.toast("已将健康计划存入 Guandao Notes");
    });
    right.appendChild(exportBtn);

    grid.append(left, right);
    return grid;
  }

  function render() {
    root!.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;",
    });
    const nav = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    nav.appendChild(el("strong", { text: "🏃 极光健康体能与营养工坊", css: "font-size:14px;margin-right:6px;" }));
    const tabs: Array<[typeof activeTab, string]> = [
      ["pace", "⏱️ 配速与心率"],
      ["nutrition", "🥗 代谢与营养素"],
      ["strength", "🏋️ 1RM 与杠铃配重"],
      ["sleep", "🌙 睡眠与饮水"],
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
    if (activeTab === "pace") shell.appendChild(renderPace());
    else if (activeTab === "nutrition") shell.appendChild(renderNutrition());
    else if (activeTab === "strength") shell.appendChild(renderStrength());
    else shell.appendChild(renderSleep());
    root!.appendChild(shell);
  }

  render();
}
