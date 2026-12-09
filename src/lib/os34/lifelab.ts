/**
 * Guandao OS 1.5 · Conway's Life Lab（康威生命游戏实验室）
 *
 * 高性能 B3/S23 细胞自动机 + 极光年龄渐变着色（纯 Canvas 2D，零 innerHTML）：
 * - 新生细胞呈极光青蓝，存活越久逐渐过渡为星云紫与琥珀金
 * - 5 套经典数学预设：Gosper 滑翔机枪 / Pulsar 脉冲星 / Kok's 星系 / 飞船舰队 / 随机星云汤
 * - 支持画笔绘制/擦除、单步推进、速度调节（1~30 代/秒）、环面边界开关与 PNG 导出
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export const LIFE_W = 64;
export const LIFE_H = 44;

export function createLifeGrid(w = LIFE_W, h = LIFE_H): Uint8Array {
  return new Uint8Array(w * h);
}

/** 统计当前存活细胞数。 */
export function countAliveCells(grid: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i += 1) if (grid[i] > 0) n += 1;
  return n;
}

/**
 * 推进一代康威生命游戏（规则 B3/S23），细胞值存储存活代数（1..255）。
 * 纯函数返回新网格，便于单元测试。
 */
export function stepLifeGrid(grid: Uint8Array, w = LIFE_W, h = LIFE_H, wrap = true): Uint8Array {
  const next = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          let nx = x + dx;
          let ny = y + dy;
          if (wrap) {
            nx = (nx + w) % w;
            ny = (ny + h) % h;
          } else if (nx < 0 || nx >= w || ny < 0 || ny >= h) {
            continue;
          }
          if (grid[ny * w + nx] > 0) neighbors += 1;
        }
      }
      const idx = y * w + x;
      const age = grid[idx];
      if (age > 0) {
        if (neighbors === 2 || neighbors === 3) next[idx] = Math.min(255, age + 1);
      } else if (neighbors === 3) {
        next[idx] = 1;
      }
    }
  }
  return next;
}

function stampPattern(grid: Uint8Array, w: number, h: number, coords: Array<[number, number]>, ox: number, oy: number): void {
  for (const [dx, dy] of coords) {
    const x = ox + dx;
    const y = oy + dy;
    if (x >= 0 && x < w && y >= 0 && y < h) grid[y * w + x] = 1;
  }
}

const GOSPER_GLIDER_GUN: Array<[number, number]> = [
  [0, 4], [0, 5], [1, 4], [1, 5],
  [10, 4], [10, 5], [10, 6], [11, 3], [11, 7], [12, 2], [12, 8], [13, 2], [13, 8],
  [14, 5], [15, 3], [15, 7], [16, 4], [16, 5], [16, 6], [17, 5],
  [20, 2], [20, 3], [20, 4], [21, 2], [21, 3], [21, 4], [22, 1], [22, 5],
  [24, 0], [24, 1], [24, 5], [24, 6],
  [34, 2], [34, 3], [35, 2], [35, 3],
];

const PULSAR_QUAD: Array<[number, number]> = [
  [2, 0], [3, 0], [4, 0], [0, 2], [0, 3], [0, 4],
  [5, 2], [5, 3], [5, 4], [2, 5], [3, 5], [4, 5],
];

const LWSS: Array<[number, number]> = [
  [1, 0], [4, 0], [0, 1], [0, 2], [4, 2], [0, 3], [1, 3], [2, 3], [3, 3],
];

const KOK_GALAXY: Array<[number, number]> = [
  [0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1],
  [7, 0], [8, 0], [7, 1], [8, 1], [7, 2], [8, 2], [7, 3], [8, 3], [7, 4], [8, 4], [7, 5], [8, 5],
  [0, 3], [1, 3], [0, 4], [1, 4], [0, 5], [1, 5], [0, 6], [1, 6], [0, 7], [1, 7], [0, 8], [1, 8],
  [3, 7], [4, 7], [5, 7], [6, 7], [7, 7], [8, 7], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8], [8, 8],
];

export type LifePresetId = "gun" | "pulsar" | "galaxy" | "fleet" | "random";

export function seedLifePreset(preset: LifePresetId, w = LIFE_W, h = LIFE_H): Uint8Array {
  const grid = createLifeGrid(w, h);
  if (preset === "gun") {
    stampPattern(grid, w, h, GOSPER_GLIDER_GUN, 4, 6);
  } else if (preset === "pulsar") {
    const cx = Math.floor(w / 2);
    const cy = Math.floor(h / 2);
    for (const [dx, dy] of PULSAR_QUAD) {
      stampPattern(grid, w, h, [[dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy]], cx, cy);
    }
  } else if (preset === "galaxy") {
    stampPattern(grid, w, h, KOK_GALAXY, Math.floor(w / 2) - 4, Math.floor(h / 2) - 4);
  } else if (preset === "fleet") {
    stampPattern(grid, w, h, LWSS, 8, 8);
    stampPattern(grid, w, h, LWSS, 16, 18);
    stampPattern(grid, w, h, LWSS, 10, 28);
  } else {
    for (let i = 0; i < grid.length; i += 1) {
      if (Math.random() < 0.28) grid[i] = 1;
    }
  }
  return grid;
}

function cellColor(age: number): string {
  if (age <= 2) return "#38bdf8";
  if (age <= 6) return "#818cf8";
  if (age <= 14) return "#c084fc";
  if (age <= 30) return "#f472b6";
  return "#fbbf24";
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

export function mountLifeLabApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let grid = seedLifePreset("gun");
  let running = true;
  let wrapEdges = true;
  let fps = 12;
  let gen = 0;
  let peak = countAliveCells(grid);
  let drawing = false;
  let drawVal = 1;
  let timerId: number | null = null;

  const wrap = el("div", { class: "os34-life" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;color:var(--os-ink,#f8fafc);";

  const bar = el("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;";

  const left = el("div");
  left.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;";
  const playBtn = el("button", { type: "button" }, "⏸ 暂停");
  playBtn.style.cssText =
    "padding:5px 12px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;";
  const stepBtn = el("button", { type: "button" }, "⏭ 单步");
  const wrapBtn = el("button", { type: "button" }, "环面：开");
  const clearBtn = el("button", { type: "button" }, "清空");
  const saveBtn = el("button", { type: "button" }, "保存 PNG");
  for (const b of [stepBtn, wrapBtn, clearBtn, saveBtn]) {
    b.style.cssText =
      "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
  }
  left.append(playBtn, stepBtn, wrapBtn, clearBtn, saveBtn);

  const right = el("div");
  right.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;align-items:center;";
  const presets: Array<{ id: LifePresetId; label: string }> = [
    { id: "gun", label: "🚀 滑翔机枪" },
    { id: "pulsar", label: "💫 脉冲星" },
    { id: "galaxy", label: "🌌 星系" },
    { id: "fleet", label: "✨ 飞船舰队" },
    { id: "random", label: "🎲 随机汤" },
  ];
  for (const p of presets) {
    const b = el("button", { type: "button" }, p.label);
    b.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
    b.addEventListener("click", () => {
      grid = seedLifePreset(p.id);
      gen = 0;
      peak = countAliveCells(grid);
      draw();
      ctx.toast(`已载入生命图谱：${p.label}`);
    });
    right.append(b);
  }
  bar.append(left, right);

  const cellPx = 10;
  const stage = el("div");
  stage.style.cssText =
    "flex:1;min-height:260px;border-radius:14px;overflow:hidden;border:1px solid rgba(148,163,184,.22);background:#070d1d;display:grid;place-items:center;";
  const canvas = el("canvas", { width: String(LIFE_W * cellPx), height: String(LIFE_H * cellPx) });
  canvas.style.cssText = "width:100%;height:100%;object-fit:contain;cursor:crosshair;touch-action:none;display:block;";
  stage.append(canvas);

  const foot = el("div");
  foot.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;opacity:.82;flex-wrap:wrap;";
  const statText = el("span", undefined, "");
  const speedWrap = el("label");
  speedWrap.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
  const speedLabel = el("span", undefined, `演化速率 ${fps} 代/秒`);
  const speedInput = el("input", { type: "range", min: "1", max: "30", value: String(fps) });
  speedInput.style.cssText = "width:88px;accent-color:#38bdf8;";
  speedWrap.append(speedLabel, speedInput);
  foot.append(statText, speedWrap);

  const c2d = canvas.getContext("2d");

  const draw = () => {
    if (!c2d) return;
    c2d.fillStyle = "#070d1d";
    c2d.fillRect(0, 0, canvas.width, canvas.height);

    c2d.strokeStyle = "rgba(148,163,184,0.08)";
    c2d.lineWidth = 1;
    for (let x = 0; x <= LIFE_W; x += 4) {
      c2d.beginPath();
      c2d.moveTo(x * cellPx, 0);
      c2d.lineTo(x * cellPx, LIFE_H * cellPx);
      c2d.stroke();
    }
    for (let y = 0; y <= LIFE_H; y += 4) {
      c2d.beginPath();
      c2d.moveTo(0, y * cellPx);
      c2d.lineTo(LIFE_W * cellPx, y * cellPx);
      c2d.stroke();
    }

    let alive = 0;
    for (let y = 0; y < LIFE_H; y += 1) {
      for (let x = 0; x < LIFE_W; x += 1) {
        const age = grid[y * LIFE_W + x];
        if (!age) continue;
        alive += 1;
        c2d.fillStyle = cellColor(age);
        c2d.fillRect(x * cellPx + 1, y * cellPx + 1, cellPx - 2, cellPx - 2);
      }
    }
    if (alive > peak) peak = alive;
    statText.textContent = `第 ${gen} 代 · 存活 ${alive} · 峰值 ${peak}（点击或拖拽自由绘制细胞）`;
  };

  const advance = () => {
    grid = stepLifeGrid(grid, LIFE_W, LIFE_H, wrapEdges);
    gen += 1;
    draw();
  };

  const restartLoop = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (!running) return;
    timerId = window.setInterval(() => {
      if (!root.isConnected) {
        if (timerId !== null) window.clearInterval(timerId);
        return;
      }
      if (!document.hidden) advance();
    }, Math.round(1000 / fps));
  };

  playBtn.addEventListener("click", () => {
    running = !running;
    playBtn.textContent = running ? "⏸ 暂停" : "▶ 演化";
    restartLoop();
  });
  stepBtn.addEventListener("click", () => {
    running = false;
    playBtn.textContent = "▶ 演化";
    restartLoop();
    advance();
  });
  wrapBtn.addEventListener("click", () => {
    wrapEdges = !wrapEdges;
    wrapBtn.textContent = wrapEdges ? "环面：开" : "环面：关";
  });
  clearBtn.addEventListener("click", () => {
    grid.fill(0);
    gen = 0;
    peak = 0;
    draw();
  });
  speedInput.addEventListener("input", () => {
    fps = Math.max(1, Math.min(30, Number(speedInput.value) || 12));
    speedLabel.textContent = `演化速率 ${fps} 代/秒`;
    if (running) restartLoop();
  });
  saveBtn.addEventListener("click", () => {
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob("guandao-life-lab.png", blob);
        ctx.toast("已保存康威生命图谱 PNG");
      }
    });
  });

  const paintCell = (clientX: number, clientY: number, decideMode: boolean) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(LIFE_W - 1, Math.floor(((clientX - rect.left) / rect.width) * LIFE_W)));
    const y = Math.max(0, Math.min(LIFE_H - 1, Math.floor(((clientY - rect.top) / rect.height) * LIFE_H)));
    const idx = y * LIFE_W + x;
    if (decideMode) drawVal = grid[idx] > 0 ? 0 : 1;
    grid[idx] = drawVal;
    draw();
  };

  canvas.addEventListener("pointerdown", (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    paintCell(e.clientX, e.clientY, true);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    paintCell(e.clientX, e.clientY, false);
  });
  const endDraw = () => {
    drawing = false;
  };
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  wrap.append(bar, stage, foot);
  root.append(wrap);
  draw();
  restartLoop();
}

export const renderLifeLabStudio = () =>
  `<div class="os34-host" data-os34-lifelab style="height:100%;overflow:hidden;"></div>`;

export const initLifeLabStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os34-lifelab]") || win;
  mountLifeLabApp(host, ctx);
};
