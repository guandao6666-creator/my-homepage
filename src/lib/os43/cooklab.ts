/**
 * Guandao OS 1.14 · 极光智能食谱缩放、烘焙换算与备餐工坊（Aurora Kitchen, Baking & Meal Prep Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：烘焙百分比（水合率/盐比）与烤盘面积/份数精确缩放器
 *   - Tab 2：16 种食材真实密度体积↔克重换算 + 烤箱 °C/°F/风炉温控速查
 *   - Tab 3：多菜同步出锅倒排时间轴（HiDPI Gantt 画布 + 逐分钟步骤清单）
 *   - Tab 4：一周备餐与智能合并去重买菜清单（勾选 + Notes 导出）
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  aggregateGroceryList,
  BUILTIN_RECIPES,
  computeDinnerSyncTimeline,
  computePanScaleFactor,
  convertKitchenUnit,
  convertOvenTemp,
  CULINARY_DENSITIES,
  exportGroceryMarkdown,
  INGREDIENT_CAT_META,
  KITCHEN_UNIT_LIST,
  scaleRecipe,
  type IngredientCategory,
  type KitchenUnit,
  type PanShape,
  type SyncDish,
  type SyncTimelineItem,
} from "./cook-engine";

export const renderCookLabStudio = (): string =>
  `<div data-cooklab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initCookLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-cooklab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let activeTab: "scale" | "convert" | "sync" | "grocery" = "scale";
  let selectedRecipeId = BUILTIN_RECIPES[0].id;
  let scaleMode: "factor" | "pan" = "factor";
  let scaleFactor = 1;
  let panFromShape: PanShape = "round";
  let panFromSize = 15; // 6寸 ~15cm
  let panToShape: PanShape = "round";
  let panToSize = 20; // 8寸 ~20cm

  let convValue = 1;
  let convFrom: KitchenUnit = "cup_us";
  let convTo: KitchenUnit = "g";
  let convIng = "ap_flour";
  let ovenC = 200;

  let serveTime = "19:00";
  let syncDishes: SyncDish[] = [
    { id: "d1", name: "本帮红烧肉", prepMin: 15, cookMin: 50, restMin: 5 },
    { id: "d2", name: "清炒时蔬", prepMin: 10, cookMin: 6, restMin: 0 },
    { id: "d3", name: "鲜汁番茄滑蛋", prepMin: 8, cookMin: 8, restMin: 0 },
    { id: "d4", name: "杂粮米饭（电饭煲）", prepMin: 5, cookMin: 35, restMin: 10 },
  ];

  const selectedMeals = new Map<string, number>([
    ["braised_pork", 1],
    ["tomato_egg", 1],
    ["neapolitan_pizza", 1],
  ]);
  const checkedGrocery = new Set<string>();

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(251,146,60,0.75)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(251,146,60,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function drawSyncCanvas(canvas: HTMLCanvasElement, items: SyncTimelineItem[], totalSpan: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 680;
    const rowH = 34;
    const h = Math.max(110, items.length * rowH + 38);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    if (!items.length || totalSpan <= 0) return;
    const labelW = 148;
    const plotW = w - labelW - 24;
    const sx = (min: number) => labelW + (min / totalSpan) * plotW;

    items.forEach((it, idx) => {
      const y = 14 + idx * rowH;
      c.fillStyle = "rgba(255,255,255,0.88)";
      c.font = "12px sans-serif";
      c.textBaseline = "middle";
      c.fillText(it.dishName.slice(0, 12), 10, y + 11);

      // Prep bar
      let cur = it.startMinOffset;
      if (it.prepMin > 0) {
        c.fillStyle = "#38bdf8";
        c.fillRect(sx(cur), y + 3, Math.max(3, (it.prepMin / totalSpan) * plotW), 16);
        cur += it.prepMin;
      }
      // Cook bar
      if (it.cookMin > 0) {
        c.fillStyle = "#fb923c";
        c.fillRect(sx(cur), y + 3, Math.max(4, (it.cookMin / totalSpan) * plotW), 16);
        cur += it.cookMin;
      }
      // Rest bar
      if (it.restMin > 0) {
        c.fillStyle = "#a78bfa";
        c.fillRect(sx(cur), y + 3, Math.max(3, (it.restMin / totalSpan) * plotW), 16);
      }

      c.fillStyle = "rgba(255,255,255,0.65)";
      c.font = "10.5px monospace";
      c.fillText(it.prepStart, sx(it.startMinOffset) + 2, y + 27);
    });

    // Legend
    const ly = h - 12;
    const legs: Array<[string, string]> = [
      ["#38bdf8", "备菜 Prep"],
      ["#fb923c", "烹饪/烘烤 Cook"],
      ["#a78bfa", "静置/醒发 Rest"],
    ];
    let lx = labelW;
    for (const [col, txt] of legs) {
      c.fillStyle = col;
      c.fillRect(lx, ly - 5, 10, 10);
      c.fillStyle = "rgba(255,255,255,0.75)";
      c.font = "11px sans-serif";
      c.fillText(txt, lx + 14, ly);
      lx += 118;
    }
  }

  function renderScaleTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const recipe = BUILTIN_RECIPES.find((r) => r.id === selectedRecipeId) || BUILTIN_RECIPES[0];

    const rRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const r of BUILTIN_RECIPES) {
      const b = el("button", { text: `${r.isBaking ? "🍞" : "🍲"} ${r.name}`, css: btnCss(r.id === recipe.id) });
      b.type = "button";
      b.addEventListener("click", () => {
        selectedRecipeId = r.id;
        render();
      });
      rRow.appendChild(b);
    }
    wrap.appendChild(rRow);

    const modeBar = el("div", {
      css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px;",
    });
    const m1 = el("button", { text: "按倍率 / 份数缩放", css: btnCss(scaleMode === "factor") });
    m1.type = "button";
    m1.addEventListener("click", () => {
      scaleMode = "factor";
      render();
    });
    const m2 = el("button", { text: "按烤盘尺寸面积换算", css: btnCss(scaleMode === "pan") });
    m2.type = "button";
    m2.addEventListener("click", () => {
      scaleMode = "pan";
      render();
    });
    modeBar.append(m1, m2);

    let effectiveFactor = scaleFactor;
    if (scaleMode === "factor") {
      const fInp = el("input", { css: `${inputCss}width:80px;` });
      fInp.type = "number";
      fInp.step = "0.25";
      fInp.min = "0.25";
      fInp.max = "10";
      fInp.value = String(scaleFactor);
      fInp.addEventListener("change", () => {
        scaleFactor = Math.max(0.1, Math.min(10, Number(fInp.value) || 1));
        render();
      });
      modeBar.append(el("span", { text: "倍率 ×" }), fInp);
      for (const preset of [0.5, 1, 1.5, 2, 3]) {
        const pb = el("button", { text: `${preset}×`, css: btnCss(Math.abs(scaleFactor - preset) < 0.01) });
        pb.type = "button";
        pb.addEventListener("click", () => {
          scaleFactor = preset;
          render();
        });
        modeBar.appendChild(pb);
      }
    } else {
      effectiveFactor = computePanScaleFactor(
        { shape: panFromShape, a: panFromSize },
        { shape: panToShape, a: panToSize },
      );
      const mkPan = (label: string, shape: PanShape, size: number, setShape: (s: PanShape) => void, setSize: (n: number) => void) => {
        const g = el("div", { css: "display:flex;gap:4px;align-items:center;" });
        const sSel = el("select", { css: inputCss });
        for (const [k, l] of [["round", "圆形直径"], ["square", "方形边长"]] as const) {
          const o = el("option", { text: l });
          o.value = k;
          if (shape === k) o.selected = true;
          sSel.appendChild(o);
        }
        sSel.addEventListener("change", () => {
          setShape(sSel.value as PanShape);
          render();
        });
        const sz = el("input", { css: `${inputCss}width:64px;` });
        sz.type = "number";
        sz.value = String(size);
        sz.addEventListener("change", () => {
          setSize(Math.max(5, Number(sz.value) || 15));
          render();
        });
        g.append(el("span", { text: label }), sSel, sz, el("span", { text: "cm" }));
        return g;
      };
      modeBar.append(
        mkPan("原烤盘：", panFromShape, panFromSize, (s) => (panFromShape = s), (n) => (panFromSize = n)),
        mkPan("→ 目标烤盘：", panToShape, panToSize, (s) => (panToShape = s), (n) => (panToSize = n)),
        el("span", { text: `面积换算系数：${effectiveFactor}×`, css: "font-weight:700;color:#fb923c;" }),
      );
    }
    wrap.appendChild(modeBar);

    const res = scaleRecipe(recipe, effectiveFactor);
    if (res.bakers) {
      const bRow = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;" });
      for (const [k, v, col] of [
        ["总面粉基准 (100%)", `${res.bakers.flourTotal} g`, "#fbbf24"],
        ["面团水合率 Hydration", `${res.bakers.hydrationPct}%`, "#38bdf8"],
        ["含盐率 Salt %", `${res.bakers.saltPct}%`, "#a7f3d0"],
        ["酵种/酵母占比", `${res.bakers.yeastPct}%`, "#c084fc"],
        ["面团预估总重", `${res.totalWeightG} g`, "#fb923c"],
      ]) {
        const c = el("div", {
          css: "padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.04);",
        });
        c.append(
          el("div", { text: k, css: "font-size:11px;opacity:0.72;" }),
          el("div", { text: v, css: `font-size:17px;font-weight:700;color:${col};margin-top:2px;` }),
        );
        bRow.appendChild(c);
      }
      wrap.appendChild(bRow);
    }

    const listBox = el("div", {
      css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:6px;",
    });
    listBox.appendChild(
      el("div", {
        text: `📋 精确配料表（缩放 ${res.factor}× · 约 ${res.targetServings} 份）`,
        css: "font-size:12.5px;font-weight:700;",
      }),
    );
    const rows = res.bakers ? res.bakers.rows : res.ingredients.map((i) => ({ ...i, bakersPct: null as number | null }));
    for (const r of rows) {
      const row = el("div", {
        css: "display:grid;grid-template-columns:1.8fr 1fr 0.9fr;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12.5px;",
      });
      row.append(
        el("div", { text: `${INGREDIENT_CAT_META[r.category].emoji} ${r.name}` }),
        el("div", { text: `${r.scaledAmount} ${r.unit}`, css: "font-weight:700;color:#fde68a;font-family:monospace;" }),
        el("div", {
          text: r.bakersPct !== null ? `烘焙比 ${r.bakersPct}%` : INGREDIENT_CAT_META[r.category].label,
          css: "font-size:11.5px;opacity:0.75;text-align:right;",
        }),
      );
      listBox.appendChild(row);
    }
    wrap.appendChild(listBox);

    const saveBtn = el("button", { text: "📝 保存当前缩放配方到 Guandao Notes", css: `${btnCss(true)}align-self:flex-start;` });
    saveBtn.type = "button";
    saveBtn.addEventListener("click", () => {
      const body = [
        `# 🍳 ${recipe.name} (${res.factor}× · ${res.targetServings} 份)`,
        ...(res.bakers ? [`\n- **水合率**：${res.bakers.hydrationPct}% · **含盐率**：${res.bakers.saltPct}% · **总重**：${res.totalWeightG}g`] : []),
        "",
        "## 配料表",
        ...rows.map((r) => `- ${r.name}：**${r.scaledAmount} ${r.unit}**${r.bakersPct !== null ? ` (${r.bakersPct}%)` : ""}`),
      ].join("\n");
      saveMarkdownToNotes({ title: `食谱配方 · ${recipe.name}`, body, tags: ["食谱", "烘焙厨房"] });
      ctx.toast("已保存缩放配方至 Guandao Notes");
    });
    wrap.appendChild(saveBtn);
    return wrap;
  }

  function renderConvertTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:12px;" });

    // 密度换算
    const cCard = el("div", {
      css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:9px;",
    });
    cCard.appendChild(el("div", { text: "⚖️ 食材专属密度：体积 ↔ 克重精准双向换算", css: "font-size:13px;font-weight:700;" }));
    const row = el("div", { css: "display:grid;grid-template-columns:1.2fr 95px 1.1fr 1.1fr;gap:7px;align-items:center;" });

    const ingSel = el("select", { css: inputCss });
    for (const d of CULINARY_DENSITIES) {
      const o = el("option", { text: `${d.name} (${d.gramsPerMl} g/ml)` });
      o.value = d.id;
      if (d.id === convIng) o.selected = true;
      ingSel.appendChild(o);
    }
    ingSel.addEventListener("change", () => {
      convIng = ingSel.value;
      render();
    });

    const valInp = el("input", { css: inputCss });
    valInp.type = "number";
    valInp.step = "any";
    valInp.value = String(convValue);
    valInp.addEventListener("input", () => {
      convValue = Number(valInp.value) || 0;
      render();
    });

    const mkUnitSel = (cur: KitchenUnit, set: (u: KitchenUnit) => void) => {
      const s = el("select", { css: inputCss });
      for (const u of KITCHEN_UNIT_LIST) {
        const o = el("option", { text: u.label });
        o.value = u.key;
        if (u.key === cur) o.selected = true;
        s.appendChild(o);
      }
      s.addEventListener("change", () => {
        set(s.value as KitchenUnit);
        render();
      });
      return s;
    };

    row.append(
      ingSel,
      valInp,
      mkUnitSel(convFrom, (u) => (convFrom = u)),
      mkUnitSel(convTo, (u) => (convTo = u)),
    );
    const outVal = convertKitchenUnit(convValue, convFrom, convTo, convIng);
    const ingName = CULINARY_DENSITIES.find((d) => d.id === convIng)?.name || "";
    cCard.append(
      row,
      el("div", {
        text: `换算结果：${convValue} ${convFrom} ${ingName} ≈ ${outVal} ${convTo}`,
        css: "font-size:16px;font-weight:700;color:#fb923c;padding:6px 10px;border-radius:9px;background:rgba(251,146,60,0.12);",
      }),
    );
    wrap.appendChild(cCard);

    // 烤箱温控换算
    const tCard = el("div", {
      css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:8px;",
    });
    tCard.appendChild(el("div", { text: "🔥 烤箱温度换算（上下火 °C ↔ 美标 °F ↔ 风炉 / 空气炸锅）", css: "font-size:13px;font-weight:700;" }));
    const tRow = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    const cInp = el("input", { css: `${inputCss}width:90px;` });
    cInp.type = "number";
    cInp.value = String(ovenC);
    cInp.addEventListener("input", () => {
      ovenC = Number(cInp.value) || 180;
      render();
    });
    const ov = convertOvenTemp(ovenC);
    tRow.append(
      el("span", { text: "上下火摄氏度 (°C)：", css: "font-size:12px;" }),
      cInp,
      el("span", { text: `→ 美标华氏：${ov.fahrenheit} °F`, css: "font-size:12.5px;font-weight:700;color:#fde68a;" }),
      el("span", { text: `· 风炉/空炸建议：${ov.fanCelsius} °C`, css: "font-size:12.5px;font-weight:700;color:#7dd3fc;" }),
      el("span", { text: `· 英式燃气档 Gas Mark ${ov.gasMark}`, css: "font-size:12px;opacity:0.8;" }),
    );
    tCard.appendChild(tRow);
    wrap.appendChild(tCard);

    return wrap;
  }

  function renderSyncTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const top = el("div", { css: "display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px;" });
    const tInp = el("input", { css: inputCss });
    tInp.type = "time";
    tInp.value = serveTime;
    tInp.addEventListener("change", () => {
      serveTime = tInp.value || "19:00";
      render();
    });
    const tl = computeDinnerSyncTimeline(syncDishes, serveTime);
    top.append(
      el("span", { text: "🍽️ 目标同步上桌时刻：" }),
      tInp,
      el("span", {
        text: `最晚需于 ${tl.earliestStart} 开始备菜（总跨度 ${tl.totalSpanMin} 分钟）`,
        css: "font-weight:700;color:#fb923c;",
      }),
    );
    wrap.appendChild(top);

    const canvas = document.createElement("canvas");
    canvas.style.cssText = "border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.25);";
    drawSyncCanvas(canvas, tl.items, tl.totalSpanMin);
    wrap.appendChild(canvas);

    // 新增菜品
    const addForm = el("form", { css: "display:grid;grid-template-columns:1fr 80px 80px 80px auto;gap:6px;" });
    const nInp = el("input", { css: inputCss });
    nInp.placeholder = "添加菜名（如：蒜蓉西蓝花）";
    const pInp = el("input", { css: inputCss });
    pInp.type = "number";
    pInp.value = "10";
    pInp.placeholder = "备菜分";
    const cInp = el("input", { css: inputCss });
    cInp.type = "number";
    cInp.value = "12";
    cInp.placeholder = "烹饪分";
    const rInp = el("input", { css: inputCss });
    rInp.type = "number";
    rInp.value = "0";
    rInp.placeholder = "静置分";
    const addBtn = el("button", { text: "+ 加入排程", css: btnCss(true) });
    addBtn.type = "submit";
    addForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!nInp.value.trim()) return;
      syncDishes.push({
        id: `d_${Date.now()}`,
        name: nInp.value.trim(),
        prepMin: Math.max(0, Number(pInp.value) || 0),
        cookMin: Math.max(1, Number(cInp.value) || 5),
        restMin: Math.max(0, Number(rInp.value) || 0),
      });
      render();
    });
    addForm.append(nInp, pInp, cInp, rInp, addBtn);
    wrap.appendChild(addForm);

    const stepBox = el("div", {
      css: "padding:10px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:5px;",
    });
    stepBox.appendChild(el("div", { text: "⏱️ 倒推精确厨房执行时刻表", css: "font-size:12.5px;font-weight:700;" }));
    for (const s of tl.steps) {
      stepBox.appendChild(
        el("div", {
          text: `${s.clock}  ${s.text}`,
          css: "font-size:12px;font-family:ui-monospace,Consolas,monospace;",
        }),
      );
    }
    wrap.appendChild(stepBox);
    return wrap;
  }

  function renderGroceryTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    wrap.appendChild(el("div", { text: "勾选本周想做的菜谱，系统将自动合并重复食材与数量：", css: "font-size:12px;opacity:0.8;" }));

    const pickRow = el("div", { css: "display:flex;gap:7px;flex-wrap:wrap;" });
    for (const r of BUILTIN_RECIPES) {
      const on = selectedMeals.has(r.id);
      const b = el("button", { text: `${on ? "✓ " : ""}${r.name}`, css: btnCss(on) });
      b.type = "button";
      b.addEventListener("click", () => {
        if (on) selectedMeals.delete(r.id);
        else selectedMeals.set(r.id, 1);
        render();
      });
      pickRow.appendChild(b);
    }
    wrap.appendChild(pickRow);

    const selections = Array.from(selectedMeals.entries())
      .map(([id, multiplier]) => ({
        recipe: BUILTIN_RECIPES.find((r) => r.id === id)!,
        multiplier,
      }))
      .filter((x) => Boolean(x.recipe));
    const list = aggregateGroceryList(selections);

    const actRow = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" });
    actRow.appendChild(
      el("div", {
        text: `🛒 已合并生成 ${list.length} 项采购清单（已勾选 ${checkedGrocery.size} 项）`,
        css: "font-size:12.5px;font-weight:700;color:#6ee7b7;",
      }),
    );
    const saveBtn = el("button", { text: "📝 采购清单存 Guandao Notes", css: btnCss(true) });
    saveBtn.type = "button";
    saveBtn.addEventListener("click", () => {
      const md = exportGroceryMarkdown(
        list,
        selections.map((s) => s.recipe.name),
      );
      saveMarkdownToNotes({ title: "本周备餐采购清单", body: md, tags: ["买菜清单", "备餐"] });
      ctx.toast("已保存合并采购清单至 Guandao Notes");
    });
    actRow.appendChild(saveBtn);
    wrap.appendChild(actRow);

    const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(255px,1fr));gap:9px;" });
    for (const cat of Object.keys(INGREDIENT_CAT_META) as IngredientCategory[]) {
      const items = list.filter((i) => i.category === cat);
      if (!items.length) continue;
      const box = el("div", {
        css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:5px;",
      });
      box.appendChild(
        el("div", {
          text: `${INGREDIENT_CAT_META[cat].emoji} ${INGREDIENT_CAT_META[cat].label}`,
          css: "font-size:12px;font-weight:700;padding-bottom:3px;border-bottom:1px solid rgba(255,255,255,0.08);",
        }),
      );
      for (const it of items) {
        const lbl = el("label", { css: "display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;" });
        const chk = el("input");
        chk.type = "checkbox";
        chk.checked = checkedGrocery.has(it.key);
        chk.addEventListener("change", () => {
          if (chk.checked) checkedGrocery.add(it.key);
          else checkedGrocery.delete(it.key);
          render();
        });
        lbl.append(
          chk,
          el("span", {
            text: `${it.name} — ${it.amount} ${it.unit}`,
            css: checkedGrocery.has(it.key) ? "text-decoration:line-through;opacity:0.5;" : "",
          }),
        );
        box.appendChild(lbl);
      }
      grid.appendChild(box);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  function render() {
    root.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;",
    });
    const nav = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, label] of [
      ["scale", "🍞 烘焙水合与配方缩放"],
      ["convert", "⚖️ 密度体积与温控换算"],
      ["sync", "⏱️ 多菜同步出锅排程"],
      ["grocery", "🛒 智能合并买菜清单"],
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
    if (activeTab === "scale") body.appendChild(renderScaleTab());
    else if (activeTab === "convert") body.appendChild(renderConvertTab());
    else if (activeTab === "sync") body.appendChild(renderSyncTab());
    else body.appendChild(renderGroceryTab());
    shell.appendChild(body);

    root.appendChild(shell);
  }

  render();
}
