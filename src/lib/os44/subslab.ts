/**
 * Guandao OS 2.0.1 · 极光订阅账单、续费预警与数字资产台账（Aurora Subscription & Asset Ledger）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：订阅总览与 12 个月续费现金流柱状图（HiDPI Canvas）+ 30 天扣款雷达
 *   - Tab 2：订阅台账管理（新增 / 15+ 常见服务一键导入 / 暂停切换 / 编辑删除）
 *   - Tab 3：吃灰与续费体检 + 一键导出 .ics 提前 3 天续费日历 / CSV / JSON / Notes 报告
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeSubscriptions,
  annualizedCny,
  buildRenewalIcs,
  buildSubsCsv,
  buildSubsMarkdownReport,
  computeNextRenewal,
  CURRENCY_RATES_TO_CNY,
  formatYmd,
  SUB_CATEGORY_META,
  SUB_CYCLE_LABEL,
  SUB_PRESETS,
  SUB_USAGE_LABEL,
  type SubCategory,
  type SubCurrency,
  type SubCycle,
  type SubscriptionItem,
  type SubUsage,
} from "./subs-engine";

const STORAGE_KEY = "guandao.os44.subslab.v1";

export const renderSubsLabStudio = (): string =>
  `<div data-subslab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function defaultItems(): SubscriptionItem[] {
  const today = new Date();
  const plusDays = (d: number) => {
    const t = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
    return formatYmd(t);
  };
  return [
    { id: "sub-1", ...SUB_PRESETS[0], nextBillingDate: plusDays(6) },
    { id: "sub-2", ...SUB_PRESETS[2], nextBillingDate: plusDays(12) },
    { id: "sub-3", ...SUB_PRESETS[3], nextBillingDate: plusDays(24) },
    { id: "sub-4", ...SUB_PRESETS[5], nextBillingDate: plusDays(15) },
    { id: "sub-5", ...SUB_PRESETS[7], nextBillingDate: plusDays(9) },
  ];
}

function loadItems(): SubscriptionItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultItems();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    /* ignore */
  }
  return defaultItems();
}

export function initSubsLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-subslab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let items: SubscriptionItem[] = loadItems();
  let tab: "overview" | "ledger" | "audit" = "overview";
  let filterCat: SubCategory | "all" = "all";

  function persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.75)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function drawCashflowCanvas(canvas: HTMLCanvasElement, forecast: ReturnType<typeof analyzeSubscriptions>["monthlyForecast12"]): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 680;
    const h = 170;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    const maxVal = Math.max(100, ...forecast.map((m) => m.amountCny));
    const padL = 44;
    const padR = 14;
    const padT = 20;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const step = plotW / forecast.length;
    const barW = Math.max(16, step * 0.58);

    c.strokeStyle = "rgba(255,255,255,0.1)";
    c.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      c.beginPath();
      c.moveTo(padL, y);
      c.lineTo(w - padR, y);
      c.stroke();
      const val = Math.round(maxVal * (1 - i / 3));
      c.fillStyle = "rgba(255,255,255,0.55)";
      c.font = "10px system-ui, sans-serif";
      c.textAlign = "right";
      c.fillText(`¥${val}`, padL - 6, y + 3);
    }

    forecast.forEach((m, idx) => {
      const x = padL + idx * step + (step - barW) / 2;
      const bh = Math.max(2, (m.amountCny / maxVal) * plotH);
      const y = padT + plotH - bh;
      const isPeak = m.amountCny >= maxVal * 0.85 && m.amountCny > 0;
      const grad = c.createLinearGradient(0, y, 0, padT + plotH);
      grad.addColorStop(0, isPeak ? "#fb7185" : "#38bdf8");
      grad.addColorStop(1, isPeak ? "rgba(251,113,133,0.3)" : "rgba(99,102,241,0.32)");
      c.fillStyle = grad;
      c.beginPath();
      c.roundRect(x, y, barW, bh, 4);
      c.fill();

      c.fillStyle = "rgba(255,255,255,0.78)";
      c.font = "10px system-ui, sans-serif";
      c.textAlign = "center";
      c.fillText(m.label, x + barW / 2, h - 8);
      if (m.amountCny > 0) {
        c.fillStyle = "rgba(255,255,255,0.88)";
        c.fillText(`¥${Math.round(m.amountCny)}`, x + barW / 2, Math.max(12, y - 4));
      }
    });
  }

  function render(): void {
    root.replaceChildren();
    const summary = analyzeSubscriptions(items);

    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hLeft = el("div");
    hLeft.appendChild(el("div", { text: "💳 极光订阅账单、续费预警与数字资产台账", css: "font-weight:700;font-size:14.5px;" }));
    hLeft.appendChild(
      el("div", {
        text: `100% 本地离线 · 6 币种自动折合 CNY · 12 个月扣款预测与 .ics 提前 3 天续费提醒`,
        css: "font-size:11.5px;opacity:0.72;",
      }),
    );

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["overview", "📊 现金流与预警"],
      ["ledger", `📋 订阅台账 (${items.length})`],
      ["audit", `🩺 吃灰体检 (${summary.wasteCandidates.length})`],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(tab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        tab = k;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(hLeft, tabs);
    root.appendChild(header);

    const body = el("div", { css: "flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;" });

    // Top KPI cards
    const kpis = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:9px;" });
    const kpiData = [
      { label: "月均折合开销", value: `¥${summary.monthlyCny.toFixed(1)}`, sub: `日均 ¥${summary.dailyCny.toFixed(2)}`, color: "#38bdf8" },
      { label: "预计全年总账单", value: `¥${summary.annualCny.toFixed(0)}`, sub: `${summary.activeCount} 项生效订阅`, color: "#c084fc" },
      { label: "30 天内即将续费", value: `${summary.upcoming30Days.length} 笔`, sub: `合计 ¥${summary.upcoming30Days.reduce((s, u) => s + u.amountCny, 0).toFixed(0)}`, color: "#fbbf24" },
      { label: "低频吃灰可省", value: `¥${summary.potentialAnnualSavingsCny.toFixed(0)}/年`, sub: `${summary.wasteCandidates.length} 项待评估`, color: "#34d399" },
    ];
    for (const k of kpiData) {
      const c = el("div", { css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.04);" });
      c.appendChild(el("div", { text: k.label, css: "font-size:11px;opacity:0.72;" }));
      c.appendChild(el("div", { text: k.value, css: `font-size:19px;font-weight:800;color:${k.color};margin:2px 0;` }));
      c.appendChild(el("div", { text: k.sub, css: "font-size:11px;opacity:0.68;" }));
      kpis.appendChild(c);
    }
    body.appendChild(kpis);

    if (tab === "overview") {
      // Cashflow Chart
      const chartCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);" });
      chartCard.appendChild(el("div", { text: "📈 未来 12 个月续费现金流预测（红色为大额续费高峰月）", css: "font-weight:700;font-size:12.5px;margin-bottom:8px;" }));
      const canvas = el("canvas");
      chartCard.appendChild(canvas);
      drawCashflowCanvas(canvas, summary.monthlyForecast12);
      body.appendChild(chartCard);

      const twoCol = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;" });

      // Upcoming 30 days
      const upCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.42);display:flex;flex-direction:column;gap:7px;" });
      upCard.appendChild(el("div", { text: "⏰ 未来 30 天续费雷达", css: "font-weight:700;font-size:12.5px;" }));
      if (summary.upcoming30Days.length === 0) {
        upCard.appendChild(el("div", { text: "未来 30 天没有即将扣款的订阅，安心省钱中！", css: "font-size:12px;opacity:0.7;" }));
      } else {
        for (const u of summary.upcoming30Days) {
          const row = el("div", { css: "display:flex;justify-content:space-between;align-items:center;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12px;" });
          const urgent = u.daysUntil <= 7;
          row.appendChild(el("div", { text: `${SUB_CATEGORY_META[u.item.category].emoji} ${u.item.name} (${u.nextDate})` }));
          row.appendChild(
            el("div", {
              text: `${u.daysUntil === 0 ? "今天" : `${u.daysUntil}天后`} · ¥${u.amountCny.toFixed(0)}`,
              css: `font-weight:700;color:${urgent ? "#fb7185" : "#fbbf24"};`,
            }),
          );
          upCard.appendChild(row);
        }
      }

      // Category Breakdown
      const catCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.42);display:flex;flex-direction:column;gap:7px;" });
      catCard.appendChild(el("div", { text: "🧩 年度分类支出占比", css: "font-weight:700;font-size:12.5px;" }));
      for (const c of summary.categoryBreakdown) {
        const line = el("div", { css: "display:flex;flex-direction:column;gap:3px;font-size:12px;" });
        const headRow = el("div", { css: "display:flex;justify-content:space-between;" });
        headRow.append(el("span", { text: `${c.emoji} ${c.label}` }), el("span", { text: `¥${c.annualCny.toFixed(0)}/年 (${c.pct}%)`, css: "font-weight:600;" }));
        const barBg = el("div", { css: "height:6px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;" });
        barBg.appendChild(el("div", { css: `height:100%;width:${Math.min(100, c.pct)}%;background:${c.color};border-radius:999px;` }));
        line.append(headRow, barBg);
        catCard.appendChild(line);
      }

      twoCol.append(upCard, catCard);
      body.appendChild(twoCol);
    } else if (tab === "ledger") {
      // Quick add form
      const addBox = el("div", { css: "padding:11px;border-radius:11px;border:1px solid rgba(56,189,248,0.28);background:rgba(15,23,42,0.45);display:flex;flex-direction:column;gap:8px;" });
      addBox.appendChild(el("div", { text: "+ 新增订阅 / 周期性服务", css: "font-weight:700;font-size:12.5px;" }));
      const formGrid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:6px;" });
      const nameIn = el("input", { css: inputCss });
      nameIn.placeholder = "服务名称（如：Claude Pro）";
      const priceIn = el("input", { css: inputCss });
      priceIn.type = "number";
      priceIn.step = "0.01";
      priceIn.min = "0";
      priceIn.placeholder = "费用金额";
      const curSel = el("select", { css: inputCss });
      (Object.keys(CURRENCY_RATES_TO_CNY) as SubCurrency[]).forEach((c) => {
        const o = el("option", { text: c });
        o.value = c;
        curSel.appendChild(o);
      });
      const cycSel = el("select", { css: inputCss });
      (Object.keys(SUB_CYCLE_LABEL) as SubCycle[]).forEach((c) => {
        const o = el("option", { text: SUB_CYCLE_LABEL[c] });
        o.value = c;
        if (c === "monthly") o.selected = true;
        cycSel.appendChild(o);
      });
      const catSel = el("select", { css: inputCss });
      (Object.keys(SUB_CATEGORY_META) as SubCategory[]).forEach((c) => {
        const o = el("option", { text: `${SUB_CATEGORY_META[c].emoji} ${SUB_CATEGORY_META[c].label}` });
        o.value = c;
        catSel.appendChild(o);
      });
      const useSel = el("select", { css: inputCss });
      (Object.keys(SUB_USAGE_LABEL) as SubUsage[]).forEach((u) => {
        const o = el("option", { text: SUB_USAGE_LABEL[u] });
        o.value = u;
        useSel.appendChild(o);
      });
      const dateIn = el("input", { css: inputCss });
      dateIn.type = "date";
      dateIn.value = formatYmd(new Date(Date.now() + 14 * 86_400_000));
      const addBtn = el("button", { text: "添加订阅", css: btnCss(true) });
      addBtn.type = "button";
      addBtn.addEventListener("click", () => {
        const name = nameIn.value.trim();
        const price = Number(priceIn.value);
        if (!name || !Number.isFinite(price) || price < 0) {
          ctx.toast("请填写服务名称和合法金额");
          return;
        }
        items.unshift({
          id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          price,
          currency: curSel.value as SubCurrency,
          cycle: cycSel.value as SubCycle,
          category: catSel.value as SubCategory,
          usage: useSel.value as SubUsage,
          nextBillingDate: dateIn.value || formatYmd(new Date()),
          autoRenew: true,
          active: true,
          note: "",
        });
        persist();
        ctx.toast(`已添加「${name}」`);
        render();
      });
      formGrid.append(nameIn, priceIn, curSel, cycSel, catSel, useSel, dateIn, addBtn);
      addBox.appendChild(formGrid);

      // Preset bar
      const presetBar = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
      presetBar.appendChild(el("span", { text: "一键速填：", css: "font-size:11px;opacity:0.72;" }));
      for (const p of SUB_PRESETS.slice(0, 7)) {
        const pb = el("button", { text: `+ ${p.name.split(" /")[0]}`, css: "border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:inherit;border-radius:999px;padding:2px 8px;font-size:11px;cursor:pointer;" });
        pb.type = "button";
        pb.addEventListener("click", () => {
          items.unshift({
            ...p,
            id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            nextBillingDate: formatYmd(new Date(Date.now() + 10 * 86_400_000)),
          });
          persist();
          ctx.toast(`已导入预设：${p.name}`);
          render();
        });
        presetBar.appendChild(pb);
      }
      addBox.appendChild(presetBar);
      body.appendChild(addBox);

      // Filter row
      const fRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
      const allBtn = el("button", { text: "全部", css: btnCss(filterCat === "all") });
      allBtn.type = "button";
      allBtn.addEventListener("click", () => {
        filterCat = "all";
        render();
      });
      fRow.appendChild(allBtn);
      (Object.keys(SUB_CATEGORY_META) as SubCategory[]).forEach((c) => {
        const b = el("button", { text: `${SUB_CATEGORY_META[c].emoji} ${SUB_CATEGORY_META[c].label}`, css: btnCss(filterCat === c) });
        b.type = "button";
        b.addEventListener("click", () => {
          filterCat = c;
          render();
        });
        fRow.appendChild(b);
      });
      body.appendChild(fRow);

      // List
      const filtered = filterCat === "all" ? items : items.filter((i) => i.category === filterCat);
      const list = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
      for (const it of filtered) {
        const row = el("div", {
          css: `display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.42);opacity:${it.active ? "1" : "0.55"};`,
        });
        const ren = computeNextRenewal(it);
        const sym = CURRENCY_RATES_TO_CNY[it.currency]?.symbol || "¥";
        const left = el("div", { css: "display:flex;flex-direction:column;gap:2px;" });
        left.appendChild(el("div", { text: `${SUB_CATEGORY_META[it.category].emoji} ${it.name}${it.active ? "" : "（已暂停）"}`, css: "font-weight:700;font-size:12.5px;" }));
        left.appendChild(
          el("div", {
            text: `${sym}${it.price} / ${SUB_CYCLE_LABEL[it.cycle]} · 年化 ¥${annualizedCny(it).toFixed(0)} · ${SUB_USAGE_LABEL[it.usage]}${ren ? ` · 下次续费 ${ren.nextDate} (${ren.daysUntil}天后)` : ""}`,
            css: "font-size:11px;opacity:0.76;",
          }),
        );
        const right = el("div", { css: "display:flex;gap:5px;align-items:center;" });
        const useCycleBtn = el("button", { text: it.usage === "rare" ? "标为高频" : "标为吃灰", css: btnCss(it.usage === "rare") });
        useCycleBtn.type = "button";
        useCycleBtn.addEventListener("click", () => {
          it.usage = it.usage === "rare" ? "daily" : "rare";
          persist();
          render();
        });
        const togBtn = el("button", { text: it.active ? "暂停" : "恢复", css: btnCss(false) });
        togBtn.type = "button";
        togBtn.addEventListener("click", () => {
          it.active = !it.active;
          persist();
          render();
        });
        const rmBtn = el("button", { text: "删除", css: "border:1px solid rgba(248,113,113,0.4);background:rgba(248,113,113,0.12);color:#fca5a5;border-radius:8px;padding:4px 8px;font-size:11.5px;cursor:pointer;" });
        rmBtn.type = "button";
        rmBtn.addEventListener("click", () => {
          items = items.filter((x) => x.id !== it.id);
          persist();
          render();
        });
        right.append(useCycleBtn, togBtn, rmBtn);
        row.append(left, right);
        list.appendChild(row);
      }
      body.appendChild(list);
    } else {
      // Audit & Export
      const auditCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(52,211,153,0.3);background:rgba(15,23,42,0.45);display:flex;flex-direction:column;gap:8px;" });
      auditCard.appendChild(el("div", { text: "🩺 低频吃灰与大额自动续费优化建议", css: "font-weight:700;font-size:13px;" }));
      if (summary.wasteCandidates.length === 0) {
        auditCard.appendChild(el("div", { text: "太棒了！当前所有生效订阅均为高频使用，未检测到明显浪费项。", css: "font-size:12px;color:#34d399;" }));
      } else {
        for (const w of summary.wasteCandidates) {
          const r = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12px;" });
          r.appendChild(el("div", { text: `⚠️ ${w.item.name} — ${w.reason}` }));
          r.appendChild(el("span", { text: `可省 ¥${w.annualCny.toFixed(0)}/年`, css: "color:#34d399;font-weight:700;" }));
          auditCard.appendChild(r);
        }
      }
      body.appendChild(auditCard);

      const expCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.42);display:flex;gap:8px;flex-wrap:wrap;" });
      const icsBtn = el("button", { text: "📅 导出续费提醒日历 (.ics)", css: btnCss(true) });
      icsBtn.type = "button";
      icsBtn.addEventListener("click", () => {
        downloadBlob("guandao-subscriptions-reminders.ics", new Blob([buildRenewalIcs(items)], { type: "text/calendar;charset=utf-8" }));
        ctx.toast("已导出含提前 3 天提醒的 .ics 日历文件");
      });
      const csvBtn = el("button", { text: "📊 导出账单 CSV", css: btnCss(false) });
      csvBtn.type = "button";
      csvBtn.addEventListener("click", () => {
        downloadBlob("guandao-subscriptions.csv", new Blob([buildSubsCsv(items)], { type: "text/csv;charset=utf-8" }));
        ctx.toast("已导出订阅账单 CSV");
      });
      const notesBtn = el("button", { text: "📝 保存审计报告至 Guandao Notes", css: btnCss(false) });
      notesBtn.type = "button";
      notesBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `订阅账单审计 · ${formatYmd(new Date())}`,
          body: buildSubsMarkdownReport(items),
          tags: ["订阅管理", "财务审计"],
          folder: "生活效率",
        });
        ctx.toast("已保存订阅审计报告至 Guandao Notes");
      });
      expCard.append(icsBtn, csvBtn, notesBtn);
      body.appendChild(expCard);
    }

    root.appendChild(body);
  }

  render();
}
