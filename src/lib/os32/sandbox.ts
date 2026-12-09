/**
 * Guandao OS 1.3 · Zen Sand & Physics Sandbox（物理流沙与禅意沙盒）
 *
 * 实时细胞自动机粒子物理模拟（纯 Canvas 2D，零依赖，离线 60fps）：
 * - 6 种可交互元素：星沙 / 流水 / 岩石 / 植物（遇水生长） / 火焰（点燃植物） / 橡皮擦
 * - 画笔粗细切换、暂停/继续、一键「星光瀑布」演示场景、清空与 PNG 导出
 * - 零 innerHTML，全部采用纯 DOM API 构建
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export const EMPTY = 0;
export const SAND = 1;
export const WATER = 2;
export const STONE = 3;
export const PLANT = 4;
export const FIRE = 5;

export type ElementId = typeof EMPTY | typeof SAND | typeof WATER | typeof STONE | typeof PLANT | typeof FIRE;

export interface ElementMeta {
  id: ElementId;
  name: string;
  emoji: string;
  color: string;
}

export const SANDBOX_ELEMENTS: ElementMeta[] = [
  { id: SAND, name: "星沙", emoji: "✨", color: "#fbbf24" },
  { id: WATER, name: "流水", emoji: "💧", color: "#38bdf8" },
  { id: STONE, name: "岩石", emoji: "🪨", color: "#94a3b8" },
  { id: PLANT, name: "植物", emoji: "🌱", color: "#4ade80" },
  { id: FIRE, name: "火焰", emoji: "🔥", color: "#fb7185" },
  { id: EMPTY, name: "橡皮", emoji: "🧹", color: "#1e293b" },
];

export const GRID_W = 120;
export const GRID_H = 80;

export function createSandboxGrid(w = GRID_W, h = GRID_H): Uint8Array {
  return new Uint8Array(w * h);
}

export function countParticles(grid: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i] !== EMPTY) n += 1;
  }
  return n;
}

/** 推进一帧细胞自动机物理步进（纯函数逻辑，便于单测）。 */
export function stepSandboxGrid(
  grid: Uint8Array,
  w = GRID_W,
  h = GRID_H,
  rng: () => number = Math.random,
): void {
  const idx = (x: number, y: number) => y * w + x;
  const inBounds = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h;

  for (let y = h - 2; y >= 0; y -= 1) {
    const leftToRight = rng() < 0.5;
    for (let i = 0; i < w; i += 1) {
      const x = leftToRight ? i : w - 1 - i;
      const cur = idx(x, y);
      const cell = grid[cur];
      if (cell === EMPTY || cell === STONE) continue;

      if (cell === SAND) {
        const below = idx(x, y + 1);
        if (grid[below] === EMPTY || grid[below] === WATER) {
          const tmp = grid[below];
          grid[below] = SAND;
          grid[cur] = tmp;
        } else {
          const dir = rng() < 0.5 ? -1 : 1;
          for (const d of [dir, -dir]) {
            if (inBounds(x + d, y + 1)) {
              const diag = idx(x + d, y + 1);
              if (grid[diag] === EMPTY || grid[diag] === WATER) {
                const tmp = grid[diag];
                grid[diag] = SAND;
                grid[cur] = tmp;
                break;
              }
            }
          }
        }
        continue;
      }

      if (cell === WATER) {
        const below = idx(x, y + 1);
        if (grid[below] === EMPTY) {
          grid[below] = WATER;
          grid[cur] = EMPTY;
          continue;
        }
        const dir = rng() < 0.5 ? -1 : 1;
        let moved = false;
        for (const d of [dir, -dir]) {
          if (inBounds(x + d, y + 1) && grid[idx(x + d, y + 1)] === EMPTY) {
            grid[idx(x + d, y + 1)] = WATER;
            grid[cur] = EMPTY;
            moved = true;
            break;
          }
        }
        if (moved) continue;
        for (const d of [dir, -dir]) {
          if (inBounds(x + d, y) && grid[idx(x + d, y)] === EMPTY) {
            grid[idx(x + d, y)] = WATER;
            grid[cur] = EMPTY;
            break;
          }
        }
        continue;
      }

      if (cell === PLANT) {
        // 遇水随机向上/左右生长
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ]) {
          if (inBounds(x + dx, y + dy) && grid[idx(x + dx, y + dy)] === WATER && rng() < 0.08) {
            grid[idx(x + dx, y + dy)] = PLANT;
            break;
          }
        }
        continue;
      }

      if (cell === FIRE) {
        if (rng() < 0.18) {
          grid[cur] = EMPTY;
          continue;
        }
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ]) {
          if (!inBounds(x + dx, y + dy)) continue;
          const nIdx = idx(x + dx, y + dy);
          if (grid[nIdx] === PLANT && rng() < 0.35) {
            grid[nIdx] = FIRE;
          } else if (grid[nIdx] === WATER) {
            grid[cur] = EMPTY;
            break;
          }
        }
        if (grid[cur] === FIRE && y > 0 && grid[idx(x, y - 1)] === EMPTY && rng() < 0.45) {
          grid[idx(x, y - 1)] = FIRE;
          grid[cur] = EMPTY;
        }
      }
    }
  }
}

/** 填充「星光瀑布」演示场景。 */
export function seedStarlightWaterfall(grid: Uint8Array, w = GRID_W, h = GRID_H): void {
  grid.fill(EMPTY);
  // 两道斜向岩石托台
  for (let x = 18; x <= 56; x += 1) {
    const y = Math.floor(24 + (x - 18) * 0.25);
    if (y < h) {
      grid[y * w + x] = STONE;
      if (y + 1 < h) grid[(y + 1) * w + x] = STONE;
    }
  }
  for (let x = 62; x <= 104; x += 1) {
    const y = Math.floor(48 - (x - 62) * 0.22);
    if (y < h) {
      grid[y * w + x] = STONE;
      if (y + 1 < h) grid[(y + 1) * w + x] = STONE;
    }
  }
  // 底部植物带
  for (let x = 10; x < w - 10; x += 2) {
    grid[(h - 2) * w + x] = PLANT;
    grid[(h - 3) * w + x] = PLANT;
  }
  // 顶部星沙与流水
  for (let y = 4; y < 16; y += 1) {
    for (let x = 26; x < 42; x += 1) grid[y * w + x] = SAND;
    for (let x = 76; x < 92; x += 1) grid[y * w + x] = WATER;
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

const CELL_RGB: Record<number, [number, number, number]> = {
  [EMPTY]: [15, 23, 42],
  [SAND]: [251, 191, 36],
  [WATER]: [56, 189, 248],
  [STONE]: [148, 163, 184],
  [PLANT]: [74, 222, 128],
  [FIRE]: [251, 113, 133],
};

export function mountSandboxApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  const grid = createSandboxGrid(GRID_W, GRID_H);
  seedStarlightWaterfall(grid, GRID_W, GRID_H);

  let selected: ElementId = SAND;
  let brushRadius = 2;
  let paused = false;
  let drawing = false;
  let rafId: number | null = null;

  const wrap = el("div", { class: "os32-sandbox" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;color:var(--os-ink,#f8fafc);";

  // 工具栏
  const bar = el("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;justify-content:space-between;";

  const elemGroup = el("div");
  elemGroup.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
  const elemButtons = new Map<ElementId, HTMLButtonElement>();

  const updateElemStyles = () => {
    for (const m of SANDBOX_ELEMENTS) {
      const btn = elemButtons.get(m.id);
      if (!btn) continue;
      const active = selected === m.id;
      btn.style.cssText = `padding:5px 10px;border-radius:9px;border:1px solid ${active ? m.color : "rgba(148,163,184,.25)"};background:${active ? "rgba(255,255,255,.16)" : "rgba(15,23,42,.45)"};color:inherit;font-size:12px;font-weight:${active ? "700" : "500"};cursor:pointer;`;
    }
  };

  for (const m of SANDBOX_ELEMENTS) {
    const b = el("button", { type: "button" }, `${m.emoji} ${m.name}`);
    b.addEventListener("click", () => {
      selected = m.id;
      updateElemStyles();
    });
    elemButtons.set(m.id, b);
    elemGroup.append(b);
  }
  updateElemStyles();

  const actGroup = el("div");
  actGroup.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;";

  const sizeSel = el("select");
  sizeSel.style.cssText =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
  for (const [r, label] of [
    [1, "细笔"],
    [2, "中笔"],
    [4, "粗笔"],
  ] as const) {
    const o = el("option", { value: String(r) }, label);
    if (r === brushRadius) o.selected = true;
    sizeSel.append(o);
  }
  sizeSel.addEventListener("change", () => {
    brushRadius = Number(sizeSel.value) || 2;
  });

  const pauseBtn = el("button", { type: "button" }, "⏸ 暂停");
  const demoBtn = el("button", { type: "button" }, "🌊 星光瀑布");
  const clearBtn = el("button", { type: "button" }, "清空");
  const saveBtn = el("button", { type: "button" }, "保存 PNG");
  for (const b of [pauseBtn, demoBtn, clearBtn, saveBtn]) {
    b.style.cssText =
      "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
  }
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "▶ 继续" : "⏸ 暂停";
  });
  demoBtn.addEventListener("click", () => {
    seedStarlightWaterfall(grid, GRID_W, GRID_H);
    ctx.toast("已重置「星光瀑布」物理场景 ✨");
  });
  clearBtn.addEventListener("click", () => {
    grid.fill(EMPTY);
  });

  actGroup.append(sizeSel, pauseBtn, demoBtn, clearBtn, saveBtn);
  bar.append(elemGroup, actGroup);

  // 画布区
  const stage = el("div");
  stage.style.cssText =
    "flex:1;min-height:280px;border-radius:14px;overflow:hidden;border:1px solid rgba(148,163,184,.22);background:#0f172a;display:grid;place-items:center;";
  const canvas = el("canvas", { width: String(GRID_W), height: String(GRID_H) });
  canvas.style.cssText =
    "width:100%;height:100%;image-rendering:pixelated;touch-action:none;cursor:crosshair;display:block;";
  stage.append(canvas);

  const status = el("div", undefined, "拖动鼠标或手指泼洒星沙、流水与植物（植物遇水会自然生长，火焰会点燃植物）");
  status.style.cssText = "font-size:11.5px;opacity:.75;display:flex;justify-content:space-between;gap:8px;";
  const countSpan = el("span", undefined, `粒子数：${countParticles(grid)}`);
  status.append(countSpan);

  const c2d = canvas.getContext("2d");
  const imgData = c2d ? c2d.createImageData(GRID_W, GRID_H) : null;

  const paintAt = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const gx = Math.floor(((clientX - rect.left) / rect.width) * GRID_W);
    const gy = Math.floor(((clientY - rect.top) / rect.height) * GRID_H);
    for (let dy = -brushRadius; dy <= brushRadius; dy += 1) {
      for (let dx = -brushRadius; dx <= brushRadius; dx += 1) {
        if (dx * dx + dy * dy > brushRadius * brushRadius + 1) continue;
        const x = gx + dx;
        const y = gy + dy;
        if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) continue;
        if (selected === EMPTY || selected === STONE || Math.random() < 0.72) {
          grid[y * GRID_W + x] = selected;
        }
      }
    }
  };

  canvas.addEventListener("pointerdown", (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    paintAt(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    paintAt(e.clientX, e.clientY);
  });
  const endDraw = () => {
    drawing = false;
  };
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  saveBtn.addEventListener("click", () => {
    const out = document.createElement("canvas");
    out.width = GRID_W * 6;
    out.height = GRID_H * 6;
    const octx = out.getContext("2d");
    if (!octx) return;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    out.toBlob((blob) => {
      if (blob) {
        downloadBlob("guandao-zen-sand.png", blob);
        ctx.toast("已保存流沙画作 PNG");
      }
    });
  });

  let frame = 0;
  const loop = () => {
    if (!root.isConnected) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      return;
    }
    if (!paused && !document.hidden) {
      stepSandboxGrid(grid, GRID_W, GRID_H);
    }
    if (c2d && imgData) {
      const data = imgData.data;
      for (let i = 0; i < grid.length; i += 1) {
        const rgb = CELL_RGB[grid[i]] || CELL_RGB[EMPTY];
        const p = i * 4;
        data[p] = rgb[0];
        data[p + 1] = rgb[1];
        data[p + 2] = rgb[2];
        data[p + 3] = 255;
      }
      c2d.putImageData(imgData, 0, 0);
    }
    frame += 1;
    if (frame % 20 === 0) {
      countSpan.textContent = `粒子数：${countParticles(grid)}`;
    }
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);

  wrap.append(bar, stage, status);
  root.append(wrap);
}

export const renderSandboxStudio = () =>
  `<div class="os32-host" data-os32-sandbox style="height:100%;overflow:hidden;"></div>`;

export const initSandboxStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os32-sandbox]") || win;
  mountSandboxApp(host, ctx);
};
