/**
 * Guandao OS 1.14 · 极光旅行清单、行程与行李筹备工坊（Aurora Trip & Packing Planner）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：智能行李打包清单（天数/气候/类型/洗衣一键重算 + 勾选进度 + 登机/托运限重条）
 *   - Tab 2：逐日行程时间轴与多币种预算分摊（实时汇率换算 + 分类预算占比条）
 *   - Tab 3：12 国/地区电压插座/小费/急救速查 + 一键导出 `.ics` 日程 / CSV 预算 / Markdown 手册存 Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  computeItineraryBudget,
  computePackingStats,
  convertAmount,
  createTripTemplates,
  CURRENCY_TO_CNY,
  exportTripBudgetCsv,
  exportTripIcs,
  exportTripMarkdown,
  generateSmartPackingList,
  ITINERARY_CAT_META,
  PACKING_CAT_META,
  TRAVEL_COUNTRY_GUIDES,
  type CurrencyCode,
  type ItineraryCategory,
  type PackingCategory,
  type TripClimate,
  type TripPlan,
  type TripType,
} from "./trip-engine";

const STORAGE_KEY = "guandao.tripkit.plans.v1";

export const renderTripKitStudio = (): string =>
  `<div data-tripkit-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function loadPlans(): TripPlan[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as TripPlan[];
    }
  } catch {
    /* ignore */
  }
  return createTripTemplates();
}

function savePlans(plans: TripPlan[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plans));
  } catch {
    /* ignore */
  }
}

export function initTripKitStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-tripkit-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let plans = loadPlans();
  let activeId = plans[0].id;
  let activeTab: "packing" | "itinerary" | "guide" = "packing";
  let guideQuery = "";

  const currentPlan = (): TripPlan => plans.find((p) => p.id === activeId) || plans[0];
  const persist = () => savePlans(plans);

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.7)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function renderPackingTab(plan: TripPlan): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:12px;" });
    const stats = computePackingStats(plan.packing, plan.baggageLimitKg);

    // 参数配置条
    const cfg = el("div", {
      css: "padding:11px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;align-items:end;",
    });

    const makeField = (label: string, ctrl: HTMLElement) => {
      const f = el("div", { css: "display:flex;flex-direction:column;gap:4px;" });
      f.append(el("label", { text: label, css: "font-size:11px;opacity:0.75;" }), ctrl);
      return f;
    };

    const daysInp = el("input", { css: inputCss });
    daysInp.type = "number";
    daysInp.min = "1";
    daysInp.max = "30";
    daysInp.value = String(plan.days);
    daysInp.addEventListener("change", () => {
      plan.days = Math.max(1, Math.min(30, Number(daysInp.value) || 1));
      persist();
      render();
    });

    const climSel = el("select", { css: inputCss });
    for (const [k, v] of [
      ["temperate", "🌤️ 温和/春秋"],
      ["tropical", "☀️ 炎热/海岛"],
      ["cold", "❄️ 寒冷/冬季"],
      ["rainy", "🌧️ 多雨/梅雨"],
    ] as const) {
      const o = el("option", { text: v });
      o.value = k;
      if (plan.climate === k) o.selected = true;
      climSel.appendChild(o);
    }
    climSel.addEventListener("change", () => {
      plan.climate = climSel.value as TripClimate;
      persist();
    });

    const typeSel = el("select", { css: inputCss });
    for (const [k, v] of [
      ["leisure", "🏖️ 城市休闲"],
      ["business", "💼 商务出差"],
      ["intl", "✈️ 跨境出境"],
      ["outdoor", "⛰️ 户外徒步"],
    ] as const) {
      const o = el("option", { text: v });
      o.value = k;
      if (plan.tripType === k) o.selected = true;
      typeSel.appendChild(o);
    }
    typeSel.addEventListener("change", () => {
      plan.tripType = typeSel.value as TripType;
      persist();
    });

    const limitInp = el("input", { css: inputCss });
    limitInp.type = "number";
    limitInp.min = "3";
    limitInp.max = "40";
    limitInp.value = String(plan.baggageLimitKg);
    limitInp.addEventListener("change", () => {
      plan.baggageLimitKg = Math.max(3, Math.min(40, Number(limitInp.value) || 10));
      persist();
      render();
    });

    const laundryWrap = el("label", { css: "display:flex;align-items:center;gap:6px;font-size:12px;height:30px;cursor:pointer;" });
    const laundryChk = el("input");
    laundryChk.type = "checkbox";
    laundryChk.checked = plan.hasLaundry;
    laundryChk.addEventListener("change", () => {
      plan.hasLaundry = laundryChk.checked;
      persist();
    });
    laundryWrap.append(laundryChk, el("span", { text: "中途可洗衣" }));

    const regenBtn = el("button", { text: "⚡ 按条件智能重算清单", css: btnCss(true) });
    regenBtn.type = "button";
    regenBtn.addEventListener("click", () => {
      plan.packing = generateSmartPackingList({
        days: plan.days,
        climate: plan.climate,
        tripType: plan.tripType,
        hasLaundry: plan.hasLaundry,
      });
      persist();
      ctx.toast(`已按 ${plan.days} 天行程智能生成 ${plan.packing.length} 项清单`);
      render();
    });

    cfg.append(
      makeField("行程天数", daysInp),
      makeField("目的地气候", climSel),
      makeField("出行场景", typeSel),
      makeField("行李限重 (kg)", limitInp),
      laundryWrap,
      regenBtn,
    );
    wrap.appendChild(cfg);

    // 进度与限重看板
    const kpi = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:10px;" });

    const progCard = el("div", {
      css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.12);background:rgba(56,189,248,0.08);",
    });
    progCard.append(
      el("div", {
        text: `打包进度：${stats.packedItems} / ${stats.totalItems} 项 (${stats.pct}%)`,
        css: "font-size:12.5px;font-weight:700;",
      }),
      el("div", {
        text: stats.essentialMissing > 0 ? `⚠️ 还有 ${stats.essentialMissing} 项必备核心物品未装入` : "✅ 所有核心必备物品均已装包！",
        css: `font-size:11.5px;margin-top:3px;color:${stats.essentialMissing > 0 ? "#fde68a" : "#6ee7b7"};`,
      }),
    );
    const pBar = el("div", { css: "height:6px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;margin-top:7px;" });
    pBar.appendChild(el("div", { css: `height:100%;width:${stats.pct}%;background:#38bdf8;` }));
    progCard.appendChild(pBar);

    const wtCard = el("div", {
      css: `padding:10px 12px;border-radius:11px;border:1px solid ${stats.overweight ? "rgba(248,113,113,0.5)" : "rgba(255,255,255,0.12)"};background:${stats.overweight ? "rgba(248,113,113,0.12)" : "rgba(52,211,153,0.08)"};`,
    });
    wtCard.append(
      el("div", {
        text: `预估总重：${stats.totalKg} kg / 限重 ${stats.limitKg} kg (${stats.limitPct}%)`,
        css: "font-size:12.5px;font-weight:700;",
      }),
      el("div", {
        text: stats.overweight ? "🚨 已超出行李限重，建议精简衣物或办理托运" : `已装包重量 ${stats.packedKg} kg · 余量 ${(stats.limitKg - stats.totalKg).toFixed(2)} kg`,
        css: `font-size:11.5px;margin-top:3px;color:${stats.overweight ? "#fca5a5" : "#a7f3d0"};`,
      }),
    );
    const wBar = el("div", { css: "height:6px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;margin-top:7px;" });
    wBar.appendChild(
      el("div", {
        css: `height:100%;width:${Math.min(100, stats.limitPct)}%;background:${stats.overweight ? "#f87171" : "#34d399"};`,
      }),
    );
    wtCard.appendChild(wBar);

    kpi.append(progCard, wtCard);
    wrap.appendChild(kpi);

    // 添加自定义物品
    const addForm = el("form", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const nameInp = el("input", { css: `${inputCss}flex:1;min-width:150px;` });
    nameInp.placeholder = "新增自定义行李物品（如：相机与三脚架）...";
    const catSel = el("select", { css: inputCss });
    for (const c of Object.keys(PACKING_CAT_META) as PackingCategory[]) {
      const o = el("option", { text: `${PACKING_CAT_META[c].emoji} ${PACKING_CAT_META[c].label}` });
      o.value = c;
      catSel.appendChild(o);
    }
    const qtyInp = el("input", { css: `${inputCss}width:64px;` });
    qtyInp.type = "number";
    qtyInp.min = "1";
    qtyInp.value = "1";
    const gInp = el("input", { css: `${inputCss}width:84px;` });
    gInp.type = "number";
    gInp.min = "0";
    gInp.value = "200";
    gInp.placeholder = "克重 g";
    const addBtn = el("button", { text: "+ 加入清单", css: btnCss(true) });
    addBtn.type = "submit";
    addForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = nameInp.value.trim();
      if (!name) return;
      plan.packing.push({
        id: `pk_${Date.now()}`,
        name,
        category: catSel.value as PackingCategory,
        qty: Math.max(1, Number(qtyInp.value) || 1),
        unitGrams: Math.max(0, Number(gInp.value) || 0),
        packed: false,
      });
      persist();
      render();
    });
    addForm.append(nameInp, catSel, qtyInp, gInp, addBtn);
    wrap.appendChild(addForm);

    // 分类分组渲染
    const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(275px,1fr));gap:10px;" });
    for (const cat of Object.keys(PACKING_CAT_META) as PackingCategory[]) {
      const catItems = plan.packing.filter((i) => i.category === cat);
      const box = el("div", {
        css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:6px;",
      });
      const cStat = stats.byCategory[cat];
      box.appendChild(
        el("div", {
          text: `${PACKING_CAT_META[cat].emoji} ${PACKING_CAT_META[cat].label} (${cStat.packed}/${cStat.total} · ${(cStat.grams / 1000).toFixed(2)}kg)`,
          css: "font-size:12px;font-weight:700;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.08);",
        }),
      );
      if (!catItems.length) {
        box.appendChild(el("div", { text: "暂无物品", css: "font-size:11.5px;opacity:0.55;" }));
      }
      for (const it of catItems) {
        const row = el("div", { css: "display:flex;align-items:center;gap:6px;font-size:12px;" });
        const chk = el("input");
        chk.type = "checkbox";
        chk.checked = it.packed;
        chk.addEventListener("change", () => {
          it.packed = chk.checked;
          persist();
          render();
        });
        const txt = el("span", {
          text: `${it.name} ×${it.qty}`,
          css: `flex:1;${it.packed ? "text-decoration:line-through;opacity:0.5;" : ""}`,
        });
        const tag = el("span", {
          text: it.unitGrams > 0 ? `${it.qty * it.unitGrams}g` : "电子",
          css: "font-size:10.5px;opacity:0.6;",
        });
        const rm = el("button", { text: "×", css: "border:none;background:transparent;color:#fca5a5;cursor:pointer;font-size:14px;padding:0 3px;" });
        rm.type = "button";
        rm.addEventListener("click", () => {
          plan.packing = plan.packing.filter((x) => x.id !== it.id);
          persist();
          render();
        });
        row.append(chk, txt, tag, rm);
        box.appendChild(row);
      }
      grid.appendChild(box);
    }
    wrap.appendChild(grid);

    return wrap;
  }

  function renderItineraryTab(plan: TripPlan): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:12px;" });
    const budget = computeItineraryBudget(plan.itinerary, plan.baseCurrency, plan.travelers);
    const sym = CURRENCY_TO_CNY[plan.baseCurrency].symbol;

    // 预算汇总条
    const bCard = el("div", {
      css: "padding:11px 13px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:8px;",
    });
    const bTop = el("div", { css: "display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;" });
    bTop.appendChild(
      el("div", {
        text: `💰 预算总计：${sym}${budget.totalBase.toFixed(2)} ${plan.baseCurrency} · 人均（${plan.travelers}人）：${sym}${budget.perPerson.toFixed(2)}`,
        css: "font-size:13px;font-weight:700;",
      }),
    );

    const bCtrl = el("div", { css: "display:flex;gap:6px;align-items:center;" });
    const travInp = el("input", { css: `${inputCss}width:60px;` });
    travInp.type = "number";
    travInp.min = "1";
    travInp.max = "20";
    travInp.value = String(plan.travelers);
    travInp.title = "出行人数";
    travInp.addEventListener("change", () => {
      plan.travelers = Math.max(1, Math.min(20, Number(travInp.value) || 1));
      persist();
      render();
    });

    const curSel = el("select", { css: inputCss });
    for (const c of Object.keys(CURRENCY_TO_CNY) as CurrencyCode[]) {
      const o = el("option", { text: `${c} ${CURRENCY_TO_CNY[c].name}` });
      o.value = c;
      if (plan.baseCurrency === c) o.selected = true;
      curSel.appendChild(o);
    }
    curSel.addEventListener("change", () => {
      plan.baseCurrency = curSel.value as CurrencyCode;
      persist();
      render();
    });
    bCtrl.append(el("span", { text: "人数:", css: "font-size:11.5px;opacity:0.75;" }), travInp, curSel);
    bTop.appendChild(bCtrl);
    bCard.appendChild(bTop);

    // 分类占比彩条
    if (budget.totalBase > 0) {
      const segBar = el("div", { css: "height:8px;border-radius:99px;overflow:hidden;display:flex;background:rgba(255,255,255,0.08);" });
      const legend = el("div", { css: "display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;opacity:0.85;" });
      for (const c of Object.keys(ITINERARY_CAT_META) as ItineraryCategory[]) {
        const val = budget.byCategory[c] || 0;
        if (val <= 0) continue;
        const pct = (val / budget.totalBase) * 100;
        segBar.appendChild(el("div", { css: `width:${pct}%;background:${ITINERARY_CAT_META[c].color};` }));
        legend.appendChild(
          el("span", {
            text: `${ITINERARY_CAT_META[c].emoji} ${ITINERARY_CAT_META[c].label} ${sym}${val.toFixed(0)} (${pct.toFixed(0)}%)`,
          }),
        );
      }
      bCard.append(segBar, legend);
    }
    wrap.appendChild(bCard);

    // 新增行程节点表单
    const form = el("form", {
      css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.10);background:rgba(0,0,0,0.2);display:grid;grid-template-columns:70px 80px 95px 1fr 1fr 90px 85px auto;gap:6px;align-items:center;",
    });
    const dInp = el("input", { css: inputCss });
    dInp.type = "number";
    dInp.min = "1";
    dInp.max = String(plan.days);
    dInp.value = "1";
    dInp.placeholder = "Day";

    const tInp = el("input", { css: inputCss });
    tInp.type = "time";
    tInp.value = "10:00";

    const catSel = el("select", { css: inputCss });
    for (const c of Object.keys(ITINERARY_CAT_META) as ItineraryCategory[]) {
      const o = el("option", { text: `${ITINERARY_CAT_META[c].emoji} ${ITINERARY_CAT_META[c].label}` });
      o.value = c;
      catSel.appendChild(o);
    }

    const titleInp = el("input", { css: inputCss });
    titleInp.placeholder = "行程内容（如：入住酒店/美食）";
    const locInp = el("input", { css: inputCss });
    locInp.placeholder = "地点/车站";
    const costInp = el("input", { css: inputCss });
    costInp.type = "number";
    costInp.min = "0";
    costInp.step = "any";
    costInp.placeholder = "费用";
    const cSel = el("select", { css: inputCss });
    for (const c of Object.keys(CURRENCY_TO_CNY) as CurrencyCode[]) {
      const o = el("option", { text: c });
      o.value = c;
      if (plan.baseCurrency === c) o.selected = true;
      cSel.appendChild(o);
    }
    const addBtn = el("button", { text: "+ 添加", css: btnCss(true) });
    addBtn.type = "submit";
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = titleInp.value.trim();
      if (!title) return ctx.toast("请填写行程标题");
      plan.itinerary.push({
        id: `st_${Date.now()}`,
        day: Math.max(1, Math.min(plan.days, Number(dInp.value) || 1)),
        time: tInp.value || "09:00",
        title,
        location: locInp.value.trim(),
        category: catSel.value as ItineraryCategory,
        cost: Math.max(0, Number(costInp.value) || 0),
        currency: cSel.value as CurrencyCode,
        note: "",
      });
      persist();
      render();
    });
    form.append(dInp, tInp, catSel, titleInp, locInp, costInp, cSel, addBtn);
    wrap.appendChild(form);

    // 按天展示
    for (let d = 1; d <= plan.days; d++) {
      const dayStops = plan.itinerary
        .filter((s) => s.day === d)
        .sort((a, b) => a.time.localeCompare(b.time));
      const daySum = budget.byDay[d] || 0;
      const dBox = el("div", {
        css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:7px;",
      });
      dBox.appendChild(
        el("div", {
          text: `📅 Day ${d} · ${dayStops.length} 项安排 · 当日小计 ${sym}${daySum.toFixed(2)}`,
          css: "font-size:12.5px;font-weight:700;color:#7dd3fc;",
        }),
      );
      if (!dayStops.length) {
        dBox.appendChild(el("div", { text: "这一天暂时留白，可以在上方添加安排。", css: "font-size:12px;opacity:0.55;" }));
      }
      for (const s of dayStops) {
        const meta = ITINERARY_CAT_META[s.category];
        const row = el("div", {
          css: "display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12px;",
        });
        row.appendChild(el("span", { text: s.time, css: "font-family:monospace;font-weight:700;min-width:44px;" }));
        row.appendChild(el("span", { text: `${meta.emoji} ${meta.label}`, css: `font-size:11px;padding:1px 6px;border-radius:6px;background:${meta.color}28;color:${meta.color};` }));
        const info = el("div", { css: "flex:1;min-width:0;" });
        info.appendChild(el("div", { text: s.title + (s.location ? ` · 📍 ${s.location}` : ""), css: "font-weight:600;" }));
        if (s.note) info.appendChild(el("div", { text: s.note, css: "font-size:11px;opacity:0.7;" }));
        row.appendChild(info);
        if (s.cost > 0) {
          const baseVal = convertAmount(s.cost, s.currency, plan.baseCurrency);
          row.appendChild(
            el("span", {
              text:
                s.currency === plan.baseCurrency
                  ? `${sym}${s.cost}`
                  : `${CURRENCY_TO_CNY[s.currency].symbol}${s.cost} ${s.currency} (≈${sym}${baseVal.toFixed(0)})`,
              css: "font-size:11.5px;color:#fde68a;white-space:nowrap;",
            }),
          );
        }
        const rm = el("button", { text: "删除", css: "border:none;background:transparent;color:#fca5a5;cursor:pointer;font-size:11px;" });
        rm.type = "button";
        rm.addEventListener("click", () => {
          plan.itinerary = plan.itinerary.filter((x) => x.id !== s.id);
          persist();
          render();
        });
        row.appendChild(rm);
        dBox.appendChild(row);
      }
      wrap.appendChild(dBox);
    }

    return wrap;
  }

  function renderGuideTab(plan: TripPlan): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:12px;" });

    // 一键导出面板
    const exp = el("div", {
      css: "padding:12px;border-radius:12px;border:1px solid rgba(56,189,248,0.3);background:rgba(56,189,248,0.08);display:flex;flex-direction:column;gap:8px;",
    });
    exp.appendChild(el("div", { text: "📦 离线出行资料包一键导出", css: "font-size:13px;font-weight:700;" }));
    const expBtns = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });

    const mdBtn = el("button", { text: "📝 完整出行手册存 Guandao Notes", css: btnCss(true) });
    mdBtn.type = "button";
    mdBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `出行手册 · ${plan.title}`,
        body: exportTripMarkdown(plan),
        tags: ["旅行清单", plan.destination || "行程"],
      });
      ctx.toast("已保存完整出行手册至 Guandao Notes");
    });

    const icsBtn = el("button", { text: "📅 导出标准 .ics 行程日历", css: btnCss(false) });
    icsBtn.type = "button";
    icsBtn.addEventListener("click", () => {
      downloadBlob(`${plan.title || "trip"}.ics`, new Blob([exportTripIcs(plan)], { type: "text/calendar;charset=utf-8" }));
      ctx.toast("已导出 .ics 日历文件");
    });

    const csvBtn = el("button", { text: "📊 导出预算明细 CSV", css: btnCss(false) });
    csvBtn.type = "button";
    csvBtn.addEventListener("click", () => {
      downloadBlob(`${plan.title || "trip"}-budget.csv`, new Blob([exportTripBudgetCsv(plan)], { type: "text/csv;charset=utf-8" }));
      ctx.toast("已导出 CSV 预算明细");
    });

    expBtns.append(mdBtn, icsBtn, csvBtn);
    exp.appendChild(expBtns);
    wrap.appendChild(exp);

    // 国家/地区电压插座与小费速查
    const searchRow = el("div", { css: "display:flex;align-items:center;gap:8px;" });
    searchRow.appendChild(el("span", { text: "🌍 热门目的地插头 / 电压 / 小费 / 急救电话速查", css: "font-size:13px;font-weight:700;" }));
    const qInp = el("input", { css: `${inputCss}margin-left:auto;width:180px;` });
    qInp.placeholder = "筛选国家或地区...";
    qInp.value = guideQuery;
    qInp.addEventListener("input", () => {
      guideQuery = qInp.value.trim();
      render();
    });
    searchRow.appendChild(qInp);
    wrap.appendChild(searchRow);

    const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(265px,1fr));gap:9px;" });
    const list = TRAVEL_COUNTRY_GUIDES.filter(
      (g) => !guideQuery || g.name.includes(guideQuery) || g.plug.includes(guideQuery) || g.note.includes(guideQuery),
    );
    for (const g of list) {
      const card = el("div", {
        css: "padding:10px 11px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:4px;font-size:12px;",
      });
      card.append(
        el("div", { text: `${g.name} (${g.currency})`, css: "font-size:13px;font-weight:700;color:#7dd3fc;" }),
        el("div", { text: `🔌 插头与电压：${g.plug} · ${g.voltage}` }),
        el("div", { text: `🚨 急救报警：${g.emergency} · 💰 小费：${g.tipping}` }),
        el("div", { text: `💡 贴士：${g.note}`, css: "font-size:11.5px;opacity:0.78;" }),
      );
      grid.appendChild(card);
    }
    wrap.appendChild(grid);

    return wrap;
  }

  function render() {
    root.replaceChildren();
    const plan = currentPlan();

    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;",
    });

    // 顶栏：选择/新建行程 + Tab 切换
    const topBar = el("div", { css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" });
    const planSel = el("select", { css: `${inputCss}min-width:190px;font-weight:600;` });
    for (const p of plans) {
      const o = el("option", { text: `🧳 ${p.title} (${p.days}天)` });
      o.value = p.id;
      if (p.id === plan.id) o.selected = true;
      planSel.appendChild(o);
    }
    planSel.addEventListener("change", () => {
      activeId = planSel.value;
      render();
    });

    const newBtn = el("button", { text: "+ 新建行程", css: btnCss(false) });
    newBtn.type = "button";
    newBtn.addEventListener("click", () => {
      const np: TripPlan = {
        id: `trip_${Date.now()}`,
        title: `新旅行计划 #${plans.length + 1}`,
        destination: "待定目的地",
        startDate: new Date().toISOString().slice(0, 10),
        days: 3,
        travelers: 1,
        climate: "temperate",
        tripType: "leisure",
        hasLaundry: false,
        baggageLimitKg: 10,
        baseCurrency: "CNY",
        packing: generateSmartPackingList({ days: 3, climate: "temperate", tripType: "leisure", hasLaundry: false }),
        itinerary: [],
      };
      plans = [np, ...plans];
      activeId = np.id;
      persist();
      render();
    });

    const tabs = el("div", { css: "display:flex;gap:6px;margin-left:auto;" });
    for (const [key, label] of [
      ["packing", "🎒 智能行李清单"],
      ["itinerary", "📅 行程与预算"],
      ["guide", "🌍 速查与导出"],
    ] as const) {
      const b = el("button", { text: label, css: btnCss(activeTab === key) });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = key;
        render();
      });
      tabs.appendChild(b);
    }
    topBar.append(planSel, newBtn, tabs);
    shell.appendChild(topBar);

    const body = el("div", { css: "flex:1;overflow:auto;padding-right:4px;" });
    if (activeTab === "packing") body.appendChild(renderPackingTab(plan));
    else if (activeTab === "itinerary") body.appendChild(renderItineraryTab(plan));
    else body.appendChild(renderGuideTab(plan));
    shell.appendChild(body);

    root.appendChild(shell);
  }

  render();
}
