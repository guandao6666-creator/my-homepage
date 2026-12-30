/**
 * Guandao OS 2.0.1 · 极光家居面积、装修预算与用电功率工坊（Aurora Home, Renovation & Power Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：全屋家电功率负荷、空开过载预警与居民三档阶梯电费模拟器（含 HiDPI 耗电分布柱状图）
 *   - Tab 2：多房间装修面积、乳胶漆/瓷砖用量与预算测算（支持导出 CSV 与 Notes 采购清单）
 *   - Tab 3：桌椅人体工学高度、房间照度 LED 瓦数与显示器观影距离/PPI 计算台
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeHomePower,
  calcErgonomicsAndLighting,
  estimateRoomMaterials,
  type ApplianceItem,
  type RoomInput,
} from "./home-engine";

export const renderHomeLabStudio = (): string =>
  `<div data-homelab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initHomeLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-homelab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let tab: "power" | "reno" | "ergo" = "power";

  let breakerAmps = 16;
  const appliances: ApplianceItem[] = [
    { id: "a1", name: "台式工作站 + 双屏", watts: 320, hoursPerDay: 8, simultaneous: true },
    { id: "a2", name: "1.5 匹变频空调", watts: 1100, hoursPerDay: 6, simultaneous: true },
    { id: "a3", name: "全天候 NAS + 路由器", watts: 48, hoursPerDay: 24, simultaneous: true },
    { id: "a4", name: "双开门冰箱", watts: 90, hoursPerDay: 14, simultaneous: true },
    { id: "a5", name: "电磁炉 / 空气炸锅", watts: 1800, hoursPerDay: 0.8, simultaneous: false },
  ];

  const rooms: RoomInput[] = [
    { id: "r1", name: "书房兼工作室", lengthM: 3.8, widthM: 3.2, heightM: 2.75, openingsSqm: 3.6, tileSizeMm: 600, paintCoats: 2, wastagePct: 10 },
    { id: "r2", name: "主卧室", lengthM: 4.2, widthM: 3.6, heightM: 2.75, openingsSqm: 4.2, tileSizeMm: 800, paintCoats: 2, wastagePct: 8 },
  ];

  const ergo = {
    userHeightCm: 175,
    roomAreaSqm: 14,
    roomType: "study" as "study" | "living" | "bedroom" | "kitchen",
    screenInches: 27,
    resWidth: 3840,
    resHeight: 2160,
  };

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(251,191,36,0.8)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(251,191,36,0.2)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;width:100%;";

  function drawPowerChart(canvas: HTMLCanvasElement, rows: ReturnType<typeof analyzeHomePower>["breakdown"]): void {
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

    const maxKwh = Math.max(10, ...rows.map((r) => r.monthlyKwh));
    const sorted = [...rows].sort((a, b) => b.monthlyKwh - a.monthlyKwh).slice(0, 5);
    sorted.forEach((r, idx) => {
      const y = 14 + idx * 27;
      const bw = Math.max(8, (r.monthlyKwh / maxKwh) * (w - 230));
      c.fillStyle = "rgba(255,255,255,0.86)";
      c.font = "11px system-ui, sans-serif";
      c.fillText(r.name.slice(0, 11), 8, y + 13);

      c.fillStyle = idx === 0 ? "#fbbf24" : "#38bdf8";
      c.beginPath();
      c.roundRect(130, y + 2, bw, 15, 4);
      c.fill();

      c.fillStyle = "#f8fafc";
      c.fillText(`${r.monthlyKwh} kWh/月`, 136 + bw, y + 13);
    });
  }

  function render(): void {
    root.replaceChildren();
    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hl = el("div");
    hl.appendChild(el("div", { text: "🏠 极光家居面积、装修预算与用电功率工坊", css: "font-weight:700;font-size:14.5px;" }));
    hl.appendChild(el("div", { text: "空开安全负荷与三档阶梯电费模拟 · 乳胶漆/瓷砖用量预算 · 桌椅人体工学与照度计算", css: "font-size:11.5px;opacity:0.72;" }));

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["power", "⚡ 用电与空开负荷"],
      ["reno", "📐 装修面积与预算"],
      ["ergo", "🪑 人体工学与照度"],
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

    if (tab === "power") {
      const res = analyzeHomePower(appliances, 220, breakerAmps);
      const kpis = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:8px;" });
      for (const [l, v, sub, col] of [
        ["同时开启峰值负荷", `${res.peakWatts} W`, `${res.peakAmps} A / ${breakerAmps} A (${res.loadPct}%)`, res.overload ? "#fb7185" : "#34d399"],
        ["预计月总用电量", `${res.monthlyKwh} kWh`, `三档结构 ${res.bill.tier1Kwh}/${res.bill.tier2Kwh}/${res.bill.tier3Kwh}`, "#38bdf8"],
        ["居民阶梯月电费", `¥${res.bill.totalYuan.toFixed(1)}`, `综合均价 ¥${res.bill.avgPrice}/度`, "#fbbf24"],
        ["空开安全上限", `${res.maxSafeWatts} W`, res.overload ? "⚠️ 负荷过高，建议分路" : "✅ 线路安全充裕", res.overload ? "#fb7185" : "#c084fc"],
      ]) {
        const c = el("div", { css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);" });
        c.appendChild(el("div", { text: l, css: "font-size:11px;opacity:0.74;" }));
        c.appendChild(el("div", { text: v, css: `font-size:18px;font-weight:800;color:${col};margin:2px 0;` }));
        c.appendChild(el("div", { text: sub, css: "font-size:11px;opacity:0.72;" }));
        kpis.appendChild(c);
      }
      body.appendChild(kpis);

      const bRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      bRow.appendChild(el("span", { text: "当前回路空开规格：", css: "font-size:12px;" }));
      for (const a of [10, 16, 20, 32]) {
        const b = el("button", { text: `${a}A (${a * 220}W)`, css: btnCss(breakerAmps === a) });
        b.type = "button";
        b.addEventListener("click", () => {
          breakerAmps = a;
          render();
        });
        bRow.appendChild(b);
      }
      body.appendChild(bRow);

      const chartCard = el("div", { css: "padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);" });
      const canvas = el("canvas");
      chartCard.appendChild(canvas);
      drawPowerChart(canvas, res.breakdown);
      body.appendChild(chartCard);

      const list = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
      appliances.forEach((ap, idx) => {
        const row = el("div", { css: "display:grid;grid-template-columns:1.6fr 90px 90px 100px 44px;gap:6px;align-items:center;" });
        const nIn = el("input", { css: inputCss });
        nIn.value = ap.name;
        nIn.addEventListener("change", () => {
          ap.name = nIn.value.trim() || "电器";
          render();
        });
        const wIn = el("input", { css: inputCss });
        wIn.type = "number";
        wIn.value = String(ap.watts);
        wIn.addEventListener("change", () => {
          ap.watts = Math.max(0, Number(wIn.value) || 0);
          render();
        });
        const hIn = el("input", { css: inputCss });
        hIn.type = "number";
        hIn.step = "0.5";
        hIn.value = String(ap.hoursPerDay);
        hIn.addEventListener("change", () => {
          ap.hoursPerDay = Math.max(0, Math.min(24, Number(hIn.value) || 0));
          render();
        });
        const simBtn = el("button", { text: ap.simultaneous ? "⚡同开" : "错峰", css: btnCss(ap.simultaneous) });
        simBtn.type = "button";
        simBtn.addEventListener("click", () => {
          ap.simultaneous = !ap.simultaneous;
          render();
        });
        const rmBtn = el("button", { text: "×", css: "border:0;background:rgba(248,113,113,0.16);color:#fca5a5;border-radius:7px;height:28px;cursor:pointer;" });
        rmBtn.type = "button";
        rmBtn.addEventListener("click", () => {
          appliances.splice(idx, 1);
          render();
        });
        row.append(nIn, wIn, hIn, simBtn, rmBtn);
        list.appendChild(row);
      });
      const addApBtn = el("button", { text: "+ 添加家用电器", css: btnCss(false) });
      addApBtn.type = "button";
      addApBtn.addEventListener("click", () => {
        appliances.push({ id: `a-${Date.now()}`, name: "新家电", watts: 200, hoursPerDay: 2, simultaneous: true });
        render();
      });
      body.append(list, addApBtn);
    } else if (tab === "reno") {
      const est = estimateRoomMaterials(rooms);
      const sumBox = el("div", { css: "padding:11px;border-radius:11px;border:1px solid rgba(251,191,36,0.3);background:rgba(251,191,36,0.08);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;" });
      sumBox.appendChild(
        el("div", {
          text: `总地面 ${est.totals.floorSqm}㎡ · 净墙面 ${est.totals.netWallSqm}㎡ · 乳胶漆约 ${est.totals.paintLiters}L · 瓷砖 ${est.totals.tilePieces} 片 · 踢脚线 ${est.totals.baseboardM}m · 参考预算 ¥${est.totals.estCost.toLocaleString("zh-CN")}`,
          css: "font-weight:700;",
        }),
      );
      const act = el("div", { css: "display:flex;gap:6px;" });
      const csvBtn = el("button", { text: "导出 BOM CSV", css: btnCss(false) });
      csvBtn.type = "button";
      csvBtn.addEventListener("click", () => {
        const lines = [
          "房间,地面(㎡),净墙面(㎡),乳胶漆(L),瓷砖(片),踢脚线(m),参考预算(元)",
          ...est.details.map((d) => `${d.name},${d.floorSqm},${d.netWallSqm},${d.paintLiters},${d.tilePieces},${d.baseboardM},${d.estCost}`),
        ];
        downloadBlob("guandao-renovation-bom.csv", new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
        ctx.toast("已导出装修材料清单 CSV");
      });
      const notesBtn = el("button", { text: "📝 存清单至 Notes", css: btnCss(true) });
      notesBtn.type = "button";
      notesBtn.addEventListener("click", () => {
        const md = [
          "# 🏠 全屋装修材料与预算测算",
          "",
          `- **总地面**：${est.totals.floorSqm} ㎡ · **总净墙面**：${est.totals.netWallSqm} ㎡`,
          `- **乳胶漆**：${est.totals.paintLiters} L · **瓷砖**：${est.totals.tilePieces} 片 · **踢脚线**：${est.totals.baseboardM} m`,
          `- **参考总预算**：¥${est.totals.estCost.toLocaleString("zh-CN")}`,
        ].join("\n");
        saveMarkdownToNotes({ title: "全屋装修预算测算", body: md, tags: ["装修", "家居"], folder: "生活效率" });
        ctx.toast("已保存装修测算至 Guandao Notes");
      });
      act.append(csvBtn, notesBtn);
      sumBox.appendChild(act);
      body.appendChild(sumBox);

      est.details.forEach((d, idx) => {
        const r = rooms[idx];
        const card = el("div", { css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.45);display:flex;flex-direction:column;gap:6px;" });
        const row = el("div", { css: "display:grid;grid-template-columns:1.4fr repeat(4,1fr);gap:6px;font-size:11.5px;" });
        const nameIn = el("input", { css: inputCss });
        nameIn.value = r.name;
        nameIn.addEventListener("change", () => {
          r.name = nameIn.value.trim() || "房间";
          render();
        });
        const mkN = (val: number, fn: (v: number) => void) => {
          const i = el("input", { css: inputCss });
          i.type = "number";
          i.step = "0.1";
          i.value = String(val);
          i.addEventListener("change", () => {
            fn(Math.max(0.5, Number(i.value) || val));
            render();
          });
          return i;
        };
        row.append(
          nameIn,
          mkN(r.lengthM, (v) => (r.lengthM = v)),
          mkN(r.widthM, (v) => (r.widthM = v)),
          mkN(r.heightM, (v) => (r.heightM = v)),
          mkN(r.openingsSqm, (v) => (r.openingsSqm = v)),
        );
        card.appendChild(row);
        card.appendChild(
          el("div", {
            text: `地面 ${d.floorSqm}㎡ · 净墙 ${d.netWallSqm}㎡ · 漆 ${d.paintLiters}L · 砖 ${d.tilePieces}片 (${r.tileSizeMm}mm) · 预算 ¥${d.estCost.toLocaleString("zh-CN")}`,
            css: "font-size:11.5px;opacity:0.8;",
          }),
        );
        body.appendChild(card);
      });
    } else {
      const res = calcErgonomicsAndLighting(ergo);
      const form = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });
      const mkF = (lbl: string, val: number, fn: (n: number) => void) => {
        const l = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
        l.appendChild(el("span", { text: lbl, css: "opacity:0.75;" }));
        const i = el("input", { css: inputCss });
        i.type = "number";
        i.value = String(val);
        i.addEventListener("change", () => {
          fn(Math.max(1, Number(i.value) || val));
          render();
        });
        l.appendChild(i);
        form.appendChild(l);
      };
      mkF("使用者身高 (cm)", ergo.userHeightCm, (v) => (ergo.userHeightCm = v));
      mkF("房间面积 (㎡)", ergo.roomAreaSqm, (v) => (ergo.roomAreaSqm = v));
      mkF("显示器/电视尺寸 (英寸)", ergo.screenInches, (v) => (ergo.screenInches = v));
      body.appendChild(form);

      const cards = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:9px;" });
      for (const [t, main, detail, col] of [
        ["🪑 坐姿桌椅人体工学", `桌高 ${res.deskSitHeightCm}cm · 椅高 ${res.chairHeightCm}cm`, `站立升降桌推荐 ${res.deskStandHeightCm}cm`, "#34d399"],
        ["💡 书房护眼照明推荐", `${res.requiredLumens} 流明 (≈ ${res.recommendedLedWatts}W LED)`, `目标桌面照度 ${res.targetLux} Lux (高显指 Ra≥95)`, "#fbbf24"],
        ["🖥️ 显示器视距与细腻度", `最佳视距约 ${res.optimalViewCm} cm`, `像素密度 ${res.ppi} PPI (${ergo.resWidth}×${ergo.resHeight})`, "#38bdf8"],
      ]) {
        const c = el("div", { css: "padding:12px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.48);" });
        c.appendChild(el("div", { text: t, css: "font-size:12px;opacity:0.78;" }));
        c.appendChild(el("div", { text: main, css: `font-size:18px;font-weight:800;color:${col};margin:4px 0;` }));
        c.appendChild(el("div", { text: detail, css: "font-size:11.5px;opacity:0.75;" }));
        cards.appendChild(c);
      }
      body.appendChild(cards);
    }

    root.appendChild(body);
  }

  render();
}
