/**
 * Guandao OS 1.2 · Decision Wheel & Dice（灵感决策轮盘 & 骰子）
 *
 * 解决日常选择困难的趣味实用应用：
 * - 平滑物理减速彩色大转盘（支持自定义选项、4 套内置场景模板、历史记录）
 * - 多面骰子与抛硬币（D4 / D6 / D8 / D12 / D20 / D100 × 1~6 颗 + 硬币正反统计）
 * - 零 innerHTML，纯 DOM + Canvas 2D 构建
 */

import type { Ctx } from "../os14/core";

export interface DecisionPreset {
  id: string;
  label: string;
  options: string[];
}

export interface DecisionHistoryItem {
  at: number;
  kind: "wheel" | "dice" | "coin";
  summary: string;
}

export interface DecisionStore {
  version: 1;
  options: string[];
  history: DecisionHistoryItem[];
  coinHeads: number;
  coinTails: number;
}

export const DECISION_STORAGE_KEY = "guandao.os31.decision.v1";

export const DECISION_PRESETS: DecisionPreset[] = [
  {
    id: "lunch",
    label: "🍜 今天吃什么",
    options: ["麻辣烫", "轻食沙拉", "日式拉面", "黄焖鸡米饭", "牛肉面", "汉堡薯条", "烤肉拌饭", "自选快餐"],
  },
  {
    id: "work",
    label: "⚡ 现在做什么",
    options: ["写完核心任务", "番茄专注 25 分钟", "整理笔记与待办", "喝杯水休息 5 分钟", "刷一会儿社区", "听首歌换换脑子"],
  },
  {
    id: "weekend",
    label: "🌈 周末去哪玩",
    options: ["城市漫步 Citywalk", "看场电影", "去咖啡馆看书", "约朋友聚餐", "在家打游戏补觉", "公园骑行拍照"],
  },
  {
    id: "fortune",
    label: "🌠 今日星运签",
    options: ["大吉 · 灵感爆发", "中吉 · 诸事顺遂", "小吉 · 偶遇惊喜", "吉 · 稳步推进", "星辉 · 适合交友", "好运 · 宜犒劳自己"],
  },
];

const SLICE_COLORS = [
  "#38bdf8",
  "#818cf8",
  "#c084fc",
  "#f472b6",
  "#fb7185",
  "#fb923c",
  "#fbbf24",
  "#34d399",
  "#2dd4bf",
  "#60a5fa",
];

/** 根据转盘最终旋转角度（弧度，顶部 12 点方向为指针位置）计算命中的扇区索引。 */
export function pickWheelIndex(rotationRad: number, count: number): number {
  if (count <= 0) return -1;
  const twoPi = Math.PI * 2;
  const pointerAngle = (Math.PI * 1.5 - (rotationRad % twoPi) + twoPi * 2) % twoPi;
  const slice = twoPi / count;
  return Math.floor(pointerAngle / slice) % count;
}

/** 掷 count 颗 sides 面骰子。 */
export function rollDice(count: number, sides: number, rng: () => number = Math.random): { values: number[]; total: number } {
  const safeCount = Math.max(1, Math.min(6, Math.round(Number(count) || 1)));
  const safeSides = [2, 4, 6, 8, 12, 20, 100].includes(sides) ? sides : 6;
  const values: number[] = [];
  let total = 0;
  for (let i = 0; i < safeCount; i += 1) {
    const v = Math.floor(rng() * safeSides) + 1;
    values.push(v);
    total += v;
  }
  return { values, total };
}

export function loadDecisionStore(): DecisionStore {
  const fallback: DecisionStore = {
    version: 1,
    options: [...DECISION_PRESETS[0].options],
    history: [],
    coinHeads: 0,
    coinTails: 0,
  };
  try {
    const raw = JSON.parse(localStorage.getItem(DECISION_STORAGE_KEY) || "null") as Partial<DecisionStore> | null;
    if (!raw || typeof raw !== "object") return fallback;
    const options = Array.isArray(raw.options)
      ? raw.options.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 16)
      : fallback.options;
    const history = Array.isArray(raw.history) ? raw.history.slice(0, 20) : [];
    return {
      version: 1,
      options: options.length >= 2 ? options : fallback.options,
      history,
      coinHeads: Math.max(0, Number(raw.coinHeads) || 0),
      coinTails: Math.max(0, Number(raw.coinTails) || 0),
    };
  } catch {
    return fallback;
  }
}

function saveDecisionStore(store: DecisionStore): void {
  try {
    localStorage.setItem(DECISION_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // 忽略存储异常
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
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

export function mountDecisionApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  const store = loadDecisionStore();
  let tab: "wheel" | "dice" = "wheel";
  let rotation = 0;
  let spinning = false;
  let diceCount = 2;
  let diceSides = 6;

  const wrap = el("div", { class: "os31-decision" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:12px;height:100%;padding:14px 16px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  // 顶部切换条
  const tabBar = el("div");
  tabBar.style.cssText = "display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;";
  const seg = el("div");
  seg.style.cssText = "display:inline-flex;gap:4px;padding:4px;border-radius:12px;background:rgba(15,23,42,.45);border:1px solid rgba(148,163,184,.2);";

  const wheelTabBtn = el("button", { type: "button" }, "🎡 灵感大转盘");
  const diceTabBtn = el("button", { type: "button" }, "🎲 骰子 & 硬币");
  const styleTabBtn = (btn: HTMLButtonElement, active: boolean) => {
    btn.style.cssText = active
      ? "padding:6px 14px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;font-size:12px;cursor:pointer;"
      : "padding:6px 14px;border-radius:9px;border:none;background:transparent;color:inherit;font-size:12px;cursor:pointer;opacity:.8;";
  };
  seg.append(wheelTabBtn, diceTabBtn);

  const presetBar = el("div");
  presetBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";

  tabBar.append(seg, presetBar);

  const body = el("div");
  body.style.cssText = "flex:1;display:flex;flex-direction:column;gap:12px;";

  const pushHistory = (kind: DecisionHistoryItem["kind"], summary: string) => {
    store.history.unshift({ at: Date.now(), kind, summary });
    store.history = store.history.slice(0, 15);
    saveDecisionStore(store);
  };

  const renderWheelView = () => {
    body.replaceChildren();
    presetBar.replaceChildren();
    for (const p of DECISION_PRESETS) {
      const b = el("button", { type: "button" }, p.label);
      b.style.cssText =
        "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.24);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
      b.addEventListener("click", () => {
        if (spinning) return;
        store.options = [...p.options];
        saveDecisionStore(store);
        renderWheelView();
        ctx.toast(`已切换转盘模板：${p.label}`);
      });
      presetBar.append(b);
    }

    const layout = el("div");
    layout.style.cssText = "display:grid;grid-template-columns:minmax(260px,1fr) minmax(220px,280px);gap:16px;align-items:start;";

    // 左侧转盘区
    const wheelCol = el("div");
    wheelCol.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:12px;";

    const stage = el("div");
    stage.style.cssText = "position:relative;width:276px;height:276px;display:grid;place-items:center;";

    const pointer = el("div", undefined, "▼");
    pointer.style.cssText =
      "position:absolute;top:-6px;left:50%;transform:translateX(-50%);font-size:20px;color:#fbbf24;text-shadow:0 2px 8px rgba(0,0,0,.6);z-index:2;pointer-events:none;";

    const canvas = el("canvas", { width: "268", height: "268" });
    canvas.style.cssText = "width:268px;height:268px;border-radius:50%;box-shadow:0 12px 32px rgba(0,0,0,.35);";
    const c2d = canvas.getContext("2d");

    const drawWheel = () => {
      if (!c2d) return;
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const r = cx - 6;
      c2d.clearRect(0, 0, canvas.width, canvas.height);
      const n = store.options.length;
      const slice = (Math.PI * 2) / n;
      for (let i = 0; i < n; i += 1) {
        const start = rotation + i * slice;
        const end = start + slice;
        c2d.beginPath();
        c2d.moveTo(cx, cy);
        c2d.arc(cx, cy, r, start, end);
        c2d.closePath();
        c2d.fillStyle = SLICE_COLORS[i % SLICE_COLORS.length];
        c2d.fill();
        c2d.strokeStyle = "rgba(15,23,42,.35)";
        c2d.lineWidth = 1.5;
        c2d.stroke();

        c2d.save();
        c2d.translate(cx, cy);
        c2d.rotate(start + slice / 2);
        c2d.textAlign = "right";
        c2d.fillStyle = "#0f172a";
        c2d.font = "700 12px system-ui, sans-serif";
        const label = store.options[i].length > 9 ? `${store.options[i].slice(0, 8)}…` : store.options[i];
        c2d.fillText(label, r - 12, 4);
        c2d.restore();
      }
      // 中心圆帽
      c2d.beginPath();
      c2d.arc(cx, cy, 22, 0, Math.PI * 2);
      c2d.fillStyle = "#0f172a";
      c2d.fill();
      c2d.strokeStyle = "rgba(255,255,255,.5)";
      c2d.lineWidth = 2;
      c2d.stroke();
    };
    drawWheel();

    stage.append(pointer, canvas);

    const resultBanner = el("div", undefined, "点击下方按钮，交给命运决定 ✨");
    resultBanner.style.cssText =
      "padding:8px 16px;border-radius:12px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);font-size:13px;font-weight:700;text-align:center;min-height:20px;";

    const spinBtn = el("button", { type: "button" }, "🎯 开始旋转");
    spinBtn.style.cssText =
      "padding:9px 22px;border-radius:12px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:800;font-size:14px;cursor:pointer;";

    spinBtn.addEventListener("click", () => {
      if (spinning || store.options.length < 2) return;
      spinning = true;
      spinBtn.disabled = true;
      spinBtn.textContent = "旋转中…";
      const startRot = rotation;
      const delta = Math.PI * (8 + Math.random() * 6);
      const duration = 2600;
      const startTime = performance.now();

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        rotation = startRot + delta * eased;
        drawWheel();
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          spinning = false;
          spinBtn.disabled = false;
          spinBtn.textContent = "🎯 再转一次";
          const idx = pickWheelIndex(rotation, store.options.length);
          const picked = store.options[idx] || store.options[0];
          resultBanner.textContent = `🎉 决定就是：${picked}`;
          pushHistory("wheel", `转盘命中「${picked}」`);
          renderHistory();
          window.dispatchEvent(
            new CustomEvent("guandao:island-toast", {
              detail: { title: "灵感决策轮盘", body: `命中：${picked}`, accent: "#fbbf24" },
            }),
          );
        }
      };
      requestAnimationFrame(tick);
    });

    wheelCol.append(stage, resultBanner, spinBtn);

    // 右侧选项编辑 & 历史
    const sideCol = el("div");
    sideCol.style.cssText = "display:flex;flex-direction:column;gap:10px;";

    const addForm = el("form");
    addForm.style.cssText = "display:flex;gap:6px;";
    const addInput = el("input", { type: "text", placeholder: "新增选项（最多 16 个）", maxlength: "24" });
    addInput.style.cssText =
      "flex:1;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.5);color:inherit;font-size:12px;";
    const addBtn = el("button", { type: "submit" }, "+ 添加");
    addBtn.style.cssText =
      "padding:7px 12px;border-radius:8px;border:none;background:rgba(56,189,248,.22);color:inherit;font-size:12px;font-weight:700;cursor:pointer;";
    addForm.append(addInput, addBtn);
    addForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = addInput.value.trim();
      if (!val) return;
      if (store.options.length >= 16) {
        ctx.toast("最多支持 16 个转盘选项");
        return;
      }
      store.options.push(val);
      addInput.value = "";
      saveDecisionStore(store);
      renderWheelView();
    });

    const optList = el("div");
    optList.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;max-height:150px;overflow:auto;";
    store.options.forEach((opt, i) => {
      const chip = el("span");
      chip.style.cssText =
        "display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;background:rgba(255,255,255,.08);font-size:12px;";
      const dot = el("span");
      dot.style.cssText = `width:8px;height:8px;border-radius:50%;background:${SLICE_COLORS[i % SLICE_COLORS.length]};`;
      const txt = el("span", undefined, opt);
      const delBtn = el("button", { type: "button", "aria-label": `删除 ${opt}` }, "×");
      delBtn.style.cssText = "border:none;background:transparent;color:inherit;opacity:.65;cursor:pointer;padding:0 2px;";
      delBtn.addEventListener("click", () => {
        if (store.options.length <= 2) {
          ctx.toast("至少保留 2 个选项");
          return;
        }
        store.options.splice(i, 1);
        saveDecisionStore(store);
        renderWheelView();
      });
      chip.append(dot, txt, delBtn);
      optList.append(chip);
    });

    const historyBox = el("div");
    historyBox.style.cssText =
      "padding:10px;border-radius:12px;background:rgba(15,23,42,.38);border:1px solid rgba(148,163,184,.16);display:flex;flex-direction:column;gap:6px;";
    const renderHistory = () => {
      historyBox.replaceChildren();
      const hTitle = el("div", undefined, "最近决策记录");
      hTitle.style.cssText = "font-size:12px;font-weight:700;opacity:.8;";
      historyBox.append(hTitle);
      if (!store.history.length) {
        const empty = el("div", undefined, "还没有记录，转一次试试看！");
        empty.style.cssText = "font-size:12px;opacity:.55;";
        historyBox.append(empty);
        return;
      }
      for (const item of store.history.slice(0, 6)) {
        const row = el("div", undefined, `• ${item.summary}`);
        row.style.cssText = "font-size:12px;opacity:.85;";
        historyBox.append(row);
      }
    };
    renderHistory();

    sideCol.append(addForm, optList, historyBox);
    layout.append(wheelCol, sideCol);
    body.append(layout);
  };

  const renderDiceView = () => {
    body.replaceChildren();
    presetBar.replaceChildren();

    const grid = el("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;";

    // 卡片 1：抛硬币
    const coinCard = el("div");
    coinCard.style.cssText =
      "padding:16px;border-radius:16px;background:rgba(15,23,42,.42);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;align-items:center;gap:12px;";
    const coinTitle = el("div", undefined, "🪙 抛一枚星光硬币");
    coinTitle.style.cssText = "font-weight:700;font-size:14px;";
    const coinFace = el("div", undefined, "⭐");
    coinFace.style.cssText =
      "width:88px;height:88px;border-radius:50%;display:grid;place-items:center;font-size:28px;font-weight:800;background:radial-gradient(circle at 30% 30%,#fde68a,#f59e0b);color:#0f172a;box-shadow:0 8px 24px rgba(245,158,11,.35);transition:transform .25s ease;";
    const coinStat = el("div", undefined, `正面 ${store.coinHeads} 次 · 反面 ${store.coinTails} 次`);
    coinStat.style.cssText = "font-size:12px;opacity:.8;";
    const coinBtn = el("button", { type: "button" }, "抛硬币");
    coinBtn.style.cssText =
      "padding:8px 18px;border-radius:10px;border:none;background:linear-gradient(135deg,#fbbf24,#f97316);color:#0f172a;font-weight:700;cursor:pointer;";
    coinBtn.addEventListener("click", () => {
      const heads = Math.random() < 0.5;
      if (heads) store.coinHeads += 1;
      else store.coinTails += 1;
      coinFace.style.transform = "rotateY(360deg) scale(1.08)";
      window.setTimeout(() => {
        coinFace.style.transform = "";
      }, 240);
      coinFace.textContent = heads ? "正" : "反";
      coinStat.textContent = `正面 ${store.coinHeads} 次 · 反面 ${store.coinTails} 次`;
      pushHistory("coin", `抛硬币：${heads ? "正面" : "反面"}`);
    });
    coinCard.append(coinTitle, coinFace, coinStat, coinBtn);

    // 卡片 2：多面骰子
    const diceCard = el("div");
    diceCard.style.cssText =
      "padding:16px;border-radius:16px;background:rgba(15,23,42,.42);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:12px;";
    const diceTitle = el("div", undefined, "🎲 多面骰子（桌游 / 跑团 / 抽数）");
    diceTitle.style.cssText = "font-weight:700;font-size:14px;";

    const controls = el("div");
    controls.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const countSel = el("select");
    countSel.style.cssText =
      "padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.6);color:inherit;font-size:12px;";
    for (let i = 1; i <= 6; i += 1) {
      const o = el("option", { value: String(i) }, `${i} 颗`);
      if (i === diceCount) o.selected = true;
      countSel.append(o);
    }
    const sidesSel = el("select");
    sidesSel.style.cssText =
      "padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.6);color:inherit;font-size:12px;";
    for (const s of [4, 6, 8, 12, 20, 100]) {
      const o = el("option", { value: String(s) }, `D${s}`);
      if (s === diceSides) o.selected = true;
      sidesSel.append(o);
    }
    const rollBtn = el("button", { type: "button" }, "掷骰子");
    rollBtn.style.cssText =
      "padding:7px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;";
    controls.append(countSel, sidesSel, rollBtn);

    const diceResultRow = el("div");
    diceResultRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;min-height:54px;align-items:center;";
    const diceSummary = el("div", undefined, "点击「掷骰子」开始");
    diceSummary.style.cssText = "font-size:13px;font-weight:700;color:#38bdf8;";

    rollBtn.addEventListener("click", () => {
      diceCount = Number(countSel.value) || 2;
      diceSides = Number(sidesSel.value) || 6;
      const res = rollDice(diceCount, diceSides);
      diceResultRow.replaceChildren();
      for (const v of res.values) {
        const die = el("div", undefined, String(v));
        die.style.cssText =
          "width:48px;height:48px;border-radius:12px;display:grid;place-items:center;font-size:20px;font-weight:800;background:rgba(129,140,248,.22);border:1px solid rgba(129,140,248,.5);";
        diceResultRow.append(die);
      }
      diceSummary.textContent = `${diceCount}×D${diceSides} 总点数：${res.total}`;
      pushHistory("dice", `${diceCount}×D${diceSides} 掷出 ${res.values.join("+")} = ${res.total}`);
    });

    diceCard.append(diceTitle, controls, diceResultRow, diceSummary);
    grid.append(coinCard, diceCard);
    body.append(grid);
  };

  const switchTab = (next: "wheel" | "dice") => {
    tab = next;
    styleTabBtn(wheelTabBtn, tab === "wheel");
    styleTabBtn(diceTabBtn, tab === "dice");
    if (tab === "wheel") renderWheelView();
    else renderDiceView();
  };

  wheelTabBtn.addEventListener("click", () => switchTab("wheel"));
  diceTabBtn.addEventListener("click", () => switchTab("dice"));

  wrap.append(tabBar, body);
  root.append(wrap);
  switchTab("wheel");
}

export const renderDecisionStudio = () =>
  `<div class="os31-host" data-os31-decision style="height:100%;overflow:hidden;"></div>`;

export const initDecisionStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os31-decision]") || win;
  mountDecisionApp(host, ctx);
};
