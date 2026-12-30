/**
 * Guandao OS 2.0.1 · 极光薪酬税后、期权估值与面试题库工坊（Aurora Compensation, Equity & Interview Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：中国税后年薪与年终奖计税最优对比（单独 vs 合并自动避坑 + 双边公积金汇总）
 *   - Tab 2：多 Offer 总包横评与真实时薪计算（含 4 年 RSU、通勤折算与 HiDPI 对比柱状图）
 *   - Tab 3：自由职业/外包日薪反推器 + STAR/系统设计面试演练台（计时器 + Notes 导出）
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  calculateChinaAnnualCompensation,
  calculateFreelanceRate,
  evaluateOffer,
  INTERVIEW_QUESTIONS,
  type OfferSpec,
  type TaxInput,
} from "./career-engine";

export const renderCareerLabStudio = (): string =>
  `<div data-careerlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initCareerLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-careerlab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let tab: "tax" | "offers" | "interview" = "tax";

  const tax: TaxInput = {
    monthlyGross: 24_000,
    months: 15,
    bonusAmount: 72_000,
    socialBase: 24_000,
    housingFundRate: 0.12,
    specialDeductionMonthly: 1_500,
  };

  const offers: OfferSpec[] = [
    { id: "o1", company: "Offer A · 大厂核心组", monthlyBase: 28_000, bonusMonths: 4, rsu4YearTotal: 240_000, rsuMultiplier: 1, signOn: 20_000, weeklyHours: 55, dailyCommuteMins: 80 },
    { id: "o2", company: "Offer B · 外企 WLB", monthlyBase: 25_000, bonusMonths: 2, rsu4YearTotal: 120_000, rsuMultiplier: 1, signOn: 0, weeklyHours: 40, dailyCommuteMins: 35 },
  ];

  const freelance = {
    targetNetAnnual: 300_000,
    billableRatio: 0.65,
    workDaysPerYear: 230,
    annualOverhead: 24_000,
    effectiveTaxRate: 0.12,
  };

  let activeQId = INTERVIEW_QUESTIONS[0].id;
  const starNotes: Record<string, string> = {};

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(52,211,153,0.8)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(52,211,153,0.2)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;width:100%;";

  function drawOffersChart(canvas: HTMLCanvasElement, results: ReturnType<typeof evaluateOffer>[]): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 620;
    const h = 150;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    const maxAnnual = Math.max(100_000, ...results.map((r) => r.avgAnnual4Y));
    results.forEach((r, idx) => {
      const y = 20 + idx * 54;
      const bw = Math.max(20, (r.avgAnnual4Y / maxAnnual) * (w - 230));
      c.fillStyle = "rgba(255,255,255,0.88)";
      c.font = "bold 11.5px system-ui, sans-serif";
      c.fillText(r.company.slice(0, 14), 10, y + 16);

      c.fillStyle = idx % 2 === 0 ? "#38bdf8" : "#34d399";
      c.beginPath();
      c.roundRect(145, y + 3, bw, 20, 6);
      c.fill();

      c.fillStyle = "#f8fafc";
      c.font = "11px system-ui, sans-serif";
      c.fillText(`年均 ¥${(r.avgAnnual4Y / 10_000).toFixed(1)}w · 实得时薪 ¥${r.realHourlyNetCash}/h`, 145, y + 38);
    });
  }

  function render(): void {
    root.replaceChildren();
    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hl = el("div");
    hl.appendChild(el("div", { text: "💼 极光薪酬税后、期权估值与面试题库工坊", css: "font-weight:700;font-size:14.5px;" }));
    hl.appendChild(el("div", { text: "100% 本地离线保护隐私 · 年终奖最优计税避坑 · 多 Offer 真实时薪对比 · STAR 面试演练", css: "font-size:11.5px;opacity:0.72;" }));

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["tax", "🧮 税后与年终奖"],
      ["offers", "⚖️ Offer 横评 & 自由职业"],
      ["interview", "🎤 STAR 面试题库"],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(tab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        tab = k;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(hl, tabs);
    root.appendChild(header);

    const body = el("div", { css: "flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;" });

    if (tab === "tax") {
      const res = calculateChinaAnnualCompensation(tax);
      const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });
      const addField = (label: string, val: number, onChange: (n: number) => void, step = "500") => {
        const box = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
        box.appendChild(el("span", { text: label, css: "opacity:0.78;" }));
        const inp = el("input", { css: inputCss });
        inp.type = "number";
        inp.step = step;
        inp.value = String(val);
        inp.addEventListener("change", () => {
          onChange(Math.max(0, Number(inp.value) || 0));
          render();
        });
        box.appendChild(inp);
        grid.appendChild(box);
      };
      addField("税前月薪 (元)", tax.monthlyGross, (v) => {
        tax.monthlyGross = v;
        tax.socialBase = Math.min(v, 35_000);
      });
      addField("税前年终奖 (元)", tax.bonusAmount, (v) => {
        tax.bonusAmount = v;
      }, "1000");
      addField("五险一金基数 (元)", tax.socialBase, (v) => {
        tax.socialBase = v;
      });
      addField("公积金比例 (5~12%)", Math.round(tax.housingFundRate * 100), (v) => {
        tax.housingFundRate = Math.max(5, Math.min(12, v)) / 100;
      }, "1");
      addField("每月专项附加扣除 (元)", tax.specialDeductionMonthly, (v) => {
        tax.specialDeductionMonthly = v;
      }, "500");
      body.appendChild(grid);

      const kpis = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px;" });
      for (const [lbl, val, sub, col] of [
        ["税后到手现金（年）", `¥${Math.round(res.netCashAnnual).toLocaleString("zh-CN")}`, `折合月均 ¥${Math.round(res.netCashMonthlyAvg).toLocaleString("zh-CN")}`, "#34d399"],
        ["现金 + 双边公积金", `¥${Math.round(res.totalWithDualHousing).toLocaleString("zh-CN")}`, `双边公积金 ¥${(res.personalHousingAnnual + res.employerHousingAnnual).toLocaleString("zh-CN")}`, "#38bdf8"],
        ["最优全年个税", `¥${Math.round(res.bestTax).toLocaleString("zh-CN")}`, `综合实际税率 ${res.effectiveTaxRate}%`, "#fbbf24"],
        ["推荐计税方式", res.recommend === "separate" ? "年终奖单独计税" : "并入综合所得", `比另一方案多省 ¥${res.taxSaved.toLocaleString("zh-CN")}`, "#c084fc"],
      ]) {
        const c = el("div", { css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);" });
        c.appendChild(el("div", { text: lbl, css: "font-size:11px;opacity:0.74;" }));
        c.appendChild(el("div", { text: val, css: `font-size:18px;font-weight:800;color:${col};margin:2px 0;` }));
        c.appendChild(el("div", { text: sub, css: "font-size:11px;opacity:0.7;" }));
        kpis.appendChild(c);
      }
      body.appendChild(kpis);

      if (res.inBonusTrap) {
        body.appendChild(
          el("div", {
            text: "⚠️ 预警：当前年终奖落入个税「单独计税盲区临界区间」，多发几千元可能反而倒扣更多税！建议与 HR 沟通拆分部分进月薪或调至临界点下方。",
            css: "padding:9px 11px;border-radius:10px;border:1px solid rgba(251,113,133,0.45);background:rgba(251,113,133,0.12);font-size:12px;color:#fecdd3;",
          }),
        );
      }

      body.appendChild(
        el("div", {
          text: `方案明细：年终奖单独计税总税额 ¥${res.totalTaxSeparate.toLocaleString("zh-CN")} vs 并入综合所得总税额 ¥${res.totalTaxCombined.toLocaleString("zh-CN")} · 个人全年五险 ¥${res.personalSocialAnnual.toLocaleString("zh-CN")}`,
          css: "font-size:12px;opacity:0.8;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);",
        }),
      );
    } else if (tab === "offers") {
      const results = offers.map(evaluateOffer);
      const chartCard = el("div", { css: "padding:11px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);" });
      chartCard.appendChild(el("div", { text: "📊 4 年年均总包与真实实得时薪对比（计入工时与每日往返通勤）", css: "font-weight:700;font-size:12.5px;margin-bottom:6px;" }));
      const canvas = el("canvas");
      chartCard.appendChild(canvas);
      drawOffersChart(canvas, results);
      body.appendChild(chartCard);

      const offerGrid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:9px;" });
      offers.forEach((o, idx) => {
        const r = results[idx];
        const card = el("div", { css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.42);display:flex;flex-direction:column;gap:6px;" });
        const nameIn = el("input", { css: `${inputCss}font-weight:700;` });
        nameIn.value = o.company;
        nameIn.addEventListener("change", () => {
          o.company = nameIn.value.trim() || "Offer";
          render();
        });
        card.appendChild(nameIn);

        const miniGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11px;" });
        const mkNum = (lbl: string, val: number, fn: (n: number) => void) => {
          const w = el("label", { css: "display:flex;flex-direction:column;gap:2px;" });
          w.appendChild(el("span", { text: lbl, css: "opacity:0.74;" }));
          const i = el("input", { css: inputCss });
          i.type = "number";
          i.value = String(val);
          i.addEventListener("change", () => {
            fn(Math.max(0, Number(i.value) || 0));
            render();
          });
          w.appendChild(i);
          miniGrid.appendChild(w);
        };
        mkNum("月薪 Base", o.monthlyBase, (v) => (o.monthlyBase = v));
        mkNum("年终月数", o.bonusMonths, (v) => (o.bonusMonths = v));
        mkNum("4年股票/期权总值", o.rsu4YearTotal, (v) => (o.rsu4YearTotal = v));
        mkNum("每周工时 (h)", o.weeklyHours, (v) => (o.weeklyHours = Math.max(10, v)));
        mkNum("每日往返通勤(分)", o.dailyCommuteMins, (v) => (o.dailyCommuteMins = v));
        mkNum("签字费", o.signOn, (v) => (o.signOn = v));
        card.appendChild(miniGrid);
        card.appendChild(
          el("div", {
            text: `首年 ¥${(r.year1Total / 10_000).toFixed(1)}w · 年投入 ${r.annualWorkHours}h · 实得时薪 ¥${r.realHourlyNetCash}/h`,
            css: "font-size:11.5px;color:#34d399;font-weight:700;padding-top:3px;",
          }),
        );
        offerGrid.appendChild(card);
      });
      body.appendChild(offerGrid);

      // Freelance rate calc
      const fl = calculateFreelanceRate(freelance);
      const flCard = el("div", { css: "padding:11px;border-radius:11px;border:1px solid rgba(192,132,252,0.28);background:rgba(192,132,252,0.08);font-size:12px;" });
      flCard.appendChild(
        el("div", {
          text: `🧑‍💻 自由职业/技术顾问定价反推（目标税后 ¥${(freelance.targetNetAnnual / 10_000).toFixed(0)}w/年，计费率 ${Math.round(freelance.billableRatio * 100)}%，可计费 ${fl.billableDays} 天）：建议最低日薪 ¥${fl.dayRate.toLocaleString("zh-CN")}/天（时薪 ¥${fl.hourRate}/h）`,
          css: "font-weight:700;line-height:1.5;",
        }),
      );
      body.appendChild(flCard);
    } else {
      // Interview STAR Drill
      const qList = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
      for (const q of INTERVIEW_QUESTIONS) {
        const b = el("button", { text: `${q.track.toUpperCase()} · ${q.title.slice(0, 14)}…`, css: btnCss(activeQId === q.id) });
        b.type = "button";
        b.addEventListener("click", () => {
          activeQId = q.id;
          render();
        });
        qList.appendChild(b);
      }
      body.appendChild(qList);

      const q = INTERVIEW_QUESTIONS.find((x) => x.id === activeQId) || INTERVIEW_QUESTIONS[0];
      const qCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(56,189,248,0.3);background:rgba(15,23,42,0.48);display:flex;flex-direction:column;gap:8px;" });
      qCard.appendChild(el("div", { text: `🎯 ${q.title}`, css: "font-weight:800;font-size:14px;" }));
      qCard.appendChild(el("div", { text: `💡 考察要点：${q.hint}`, css: "font-size:12px;color:#7dd3fc;" }));

      const ta = el("textarea", { css: `${inputCss}min-height:140px;resize:vertical;line-height:1.6;` });
      ta.placeholder = "按 STAR 框架写下你的演练回答：\n- Situation（背景与约束）：\n- Task（你负责的核心目标）：\n- Action（你采取的关键行动与权衡）：\n- Result（量化结果与复盘沉淀）：";
      ta.value = starNotes[q.id] || "";
      ta.addEventListener("input", () => {
        starNotes[q.id] = ta.value;
      });
      qCard.appendChild(ta);

      const saveRow = el("div", { css: "display:flex;justify-content:flex-end;" });
      const saveBtn = el("button", { text: "📝 存面试复盘至 Guandao Notes", css: btnCss(true) });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        const md = `# 🎤 面试演练 · ${q.title}\n\n> 考察要点：${q.hint}\n\n## 我的 STAR 回答\n\n${starNotes[q.id] || "（待补充）"}`;
        saveMarkdownToNotes({ title: `面试复盘 · ${q.title.slice(0, 18)}`, body: md, tags: ["面试准备", q.track], folder: "职业成长" });
        ctx.toast("已将面试演练笔记存入 Guandao Notes");
      });
      saveRow.appendChild(saveBtn);
      qCard.appendChild(saveRow);
      body.appendChild(qCard);
    }

    root.appendChild(body);
  }

  render();
}
