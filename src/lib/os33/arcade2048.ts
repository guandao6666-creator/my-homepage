/**
 * Guandao OS 1.4 · Aurora 2048 Arcade（极光 2048）
 *
 * 经典数字合并益智游戏（零 innerHTML，纯 DOM 构建）：
 * - 支持 4×4 经典模式与 5×5 进阶模式
 * - 支持键盘方向键 / WASD / 触屏滑动操控
 * - 支持最多 5 步悔棋（Undo）与历史最高分持久化
 * - 达成 512 / 1024 / 2048 里程碑或刷新最高分时实时联动灵动岛
 */

import type { Ctx } from "../os14/core";

export type Direction = "up" | "down" | "left" | "right";
export type Board = number[][];

export const ARCADE2048_KEY = "guandao.os33.arcade2048.v1";

export function createEmptyBoard(size = 4): Board {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => [...row]);
}

function slideLineLeft(line: number[]): { next: number[]; gained: number; moved: boolean } {
  const compact = line.filter((v) => v > 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < compact.length; i += 1) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const merged = compact[i] * 2;
      out.push(merged);
      gained += merged;
      i += 1;
    } else {
      out.push(compact[i]);
    }
  }
  while (out.length < line.length) out.push(0);
  const moved = out.some((v, idx) => v !== line[idx]);
  return { next: out, gained, moved };
}

/** 沿指定方向滑动棋盘并返回新棋盘、本步得分与是否发生变化（纯函数）。 */
export function slideBoard(board: Board, dir: Direction): { board: Board; gained: number; moved: boolean } {
  const n = board.length;
  const next = createEmptyBoard(n);
  let gained = 0;
  let moved = false;

  for (let i = 0; i < n; i += 1) {
    const line: number[] = [];
    for (let j = 0; j < n; j += 1) {
      if (dir === "left") line.push(board[i][j]);
      else if (dir === "right") line.push(board[i][n - 1 - j]);
      else if (dir === "up") line.push(board[j][i]);
      else line.push(board[n - 1 - j][i]);
    }
    const res = slideLineLeft(line);
    gained += res.gained;
    if (res.moved) moved = true;
    for (let j = 0; j < n; j += 1) {
      const val = res.next[j];
      if (dir === "left") next[i][j] = val;
      else if (dir === "right") next[i][n - 1 - j] = val;
      else if (dir === "up") next[j][i] = val;
      else next[n - 1 - j][i] = val;
    }
  }
  return { board: next, gained, moved };
}

export function spawnTile(board: Board, rng: () => number = Math.random): Board {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < board.length; r += 1) {
    for (let c = 0; c < board[r].length; c += 1) {
      if (board[r][c] === 0) empty.push([r, c]);
    }
  }
  if (!empty.length) return board;
  const next = cloneBoard(board);
  const [r, c] = empty[Math.floor(rng() * empty.length)];
  next[r][c] = rng() < 0.9 ? 2 : 4;
  return next;
}

export function hasMoves(board: Board): boolean {
  const n = board.length;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const v = board[r][c];
      if (v === 0) return true;
      if (c + 1 < n && board[r][c + 1] === v) return true;
      if (r + 1 < n && board[r + 1][c] === v) return true;
    }
  }
  return false;
}

export function maxTile(board: Board): number {
  let m = 0;
  for (const row of board) {
    for (const v of row) if (v > m) m = v;
  }
  return m;
}

const TILE_PALETTE: Record<number, { bg: string; fg: string }> = {
  0: { bg: "rgba(15,23,42,.52)", fg: "transparent" },
  2: { bg: "rgba(56,189,248,.22)", fg: "#e0f2fe" },
  4: { bg: "rgba(56,189,248,.38)", fg: "#f0f9ff" },
  8: { bg: "rgba(129,140,248,.48)", fg: "#ffffff" },
  16: { bg: "rgba(167,139,250,.58)", fg: "#ffffff" },
  32: { bg: "rgba(192,132,252,.68)", fg: "#ffffff" },
  64: { bg: "rgba(244,114,182,.72)", fg: "#ffffff" },
  128: { bg: "rgba(251,113,133,.78)", fg: "#ffffff" },
  256: { bg: "rgba(251,146,60,.82)", fg: "#0f172a" },
  512: { bg: "rgba(251,191,36,.88)", fg: "#0f172a" },
  1024: { bg: "rgba(52,211,153,.92)", fg: "#0f172a" },
  2048: { bg: "linear-gradient(135deg,#fde047,#38bdf8,#f472b6)", fg: "#0f172a" },
};

function loadBestScore(): number {
  try {
    const raw = JSON.parse(localStorage.getItem(ARCADE2048_KEY) || "null") as { best?: number } | null;
    return Math.max(0, Number(raw?.best) || 0);
  } catch {
    return 0;
  }
}

function saveBestScore(best: number): void {
  try {
    localStorage.setItem(ARCADE2048_KEY, JSON.stringify({ best }));
  } catch {
    // 忽略配额异常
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

export function mountArcade2048App(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let size = 4;
  let score = 0;
  let best = loadBestScore();
  let board = spawnTile(spawnTile(createEmptyBoard(size)));
  let history: Array<{ board: Board; score: number }> = [];
  const announcedMilestones = new Set<number>();

  const wrap = el("div", { class: "os33-2048" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;align-items:center;gap:12px;height:100%;padding:14px 16px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  // 顶部分数与按钮条
  const top = el("div");
  top.style.cssText = "width:100%;max-width:400px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";

  const scores = el("div");
  scores.style.cssText = "display:flex;gap:8px;";
  const makeStat = (label: string) => {
    const box = el("div");
    box.style.cssText =
      "padding:6px 12px;border-radius:11px;background:rgba(15,23,42,.5);border:1px solid rgba(148,163,184,.22);text-align:center;min-width:74px;";
    const l = el("div", undefined, label);
    l.style.cssText = "font-size:10px;opacity:.7;";
    const v = el("div", undefined, "0");
    v.style.cssText = "font-size:16px;font-weight:800;";
    box.append(l, v);
    return { box, val: v };
  };
  const scoreBox = makeStat("当前得分");
  const bestBox = makeStat("历史最高");
  bestBox.val.textContent = String(best);
  scores.append(scoreBox.box, bestBox.box);

  const controls = el("div");
  controls.style.cssText = "display:flex;gap:6px;";
  const sizeBtn = el("button", { type: "button" }, "4×4");
  const undoBtn = el("button", { type: "button" }, "↶ 悔棋");
  const newBtn = el("button", { type: "button" }, "新局");
  for (const b of [sizeBtn, undoBtn, newBtn]) {
    b.style.cssText =
      "padding:6px 11px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font-size:12px;font-weight:600;cursor:pointer;";
  }
  newBtn.style.background = "linear-gradient(135deg,#38bdf8,#818cf8)";
  newBtn.style.color = "#0f172a";
  newBtn.style.border = "none";
  controls.append(sizeBtn, undoBtn, newBtn);
  top.append(scores, controls);

  // 棋盘网格
  const grid = el("div");
  grid.style.cssText =
    "width:100%;max-width:400px;aspect-ratio:1/1;display:grid;gap:8px;padding:10px;border-radius:16px;background:rgba(15,23,42,.62);border:1px solid rgba(148,163,184,.24);box-sizing:border-box;touch-action:none;user-select:none;";

  const statusLine = el("div", undefined, "使用方向键 / WASD 或在棋盘上滑动合并数字，冲击 2048 ✨");
  statusLine.style.cssText = "font-size:12px;opacity:.8;text-align:center;";

  const renderBoard = () => {
    grid.style.gridTemplateColumns = `repeat(${size}, 1fr)`;
    grid.replaceChildren();
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const val = board[r][c];
        const pal = TILE_PALETTE[val] || TILE_PALETTE[2048];
        const tile = el("div", undefined, val > 0 ? String(val) : "");
        tile.style.cssText = `border-radius:11px;display:grid;place-items:center;font-weight:800;font-size:${val >= 1024 ? "18px" : val >= 128 ? "22px" : "26px"};background:${pal.bg};color:${pal.fg};transition:transform .12s ease;`;
        grid.append(tile);
      }
    }
    scoreBox.val.textContent = String(score);
    bestBox.val.textContent = String(best);
    undoBtn.disabled = history.length === 0;
    undoBtn.style.opacity = history.length === 0 ? "0.45" : "1";
  };

  const resetGame = (nextSize = size) => {
    size = nextSize;
    sizeBtn.textContent = `${size}×${size}`;
    score = 0;
    history = [];
    announcedMilestones.clear();
    board = spawnTile(spawnTile(createEmptyBoard(size)));
    statusLine.textContent = "使用方向键 / WASD 或在棋盘上滑动合并数字，冲击 2048 ✨";
    renderBoard();
  };

  const move = (dir: Direction) => {
    const res = slideBoard(board, dir);
    if (!res.moved) return;
    history.push({ board: cloneBoard(board), score });
    if (history.length > 5) history.shift();
    board = spawnTile(res.board);
    score += res.gained;
    if (score > best) {
      best = score;
      saveBestScore(best);
    }
    const peak = maxTile(board);
    for (const m of [512, 1024, 2048]) {
      if (peak >= m && !announcedMilestones.has(m)) {
        announcedMilestones.add(m);
        window.dispatchEvent(
          new CustomEvent("guandao:island-toast", {
            detail: { title: "极光 2048", body: `🎉 达成 ${m} 里程碑！当前得分 ${score}`, accent: "#fbbf24" },
          }),
        );
      }
    }
    if (!hasMoves(board)) {
      statusLine.textContent = `本局结束！最终得分 ${score}（可点「悔棋」或「新局」）`;
      ctx.toast(`极光 2048 本局结束，得分 ${score}`);
    }
    renderBoard();
  };

  sizeBtn.addEventListener("click", () => resetGame(size === 4 ? 5 : 4));
  newBtn.addEventListener("click", () => resetGame(size));
  undoBtn.addEventListener("click", () => {
    const prev = history.pop();
    if (!prev) return;
    board = prev.board;
    score = prev.score;
    renderBoard();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    const winEl = root.closest(".win");
    if (winEl && !winEl.classList.contains("focused")) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    const map: Record<string, Direction> = {
      ArrowUp: "up",
      w: "up",
      W: "up",
      ArrowDown: "down",
      s: "down",
      S: "down",
      ArrowLeft: "left",
      a: "left",
      A: "left",
      ArrowRight: "right",
      d: "right",
      D: "right",
    };
    const dir = map[e.key];
    if (dir) {
      e.preventDefault();
      move(dir);
    }
  };
  window.addEventListener("keydown", onKeyDown);

  let touchStart: { x: number; y: number } | null = null;
  grid.addEventListener("pointerdown", (e) => {
    touchStart = { x: e.clientX, y: e.clientY };
  });
  grid.addEventListener("pointerup", (e) => {
    if (!touchStart) return;
    const dx = e.clientX - touchStart.x;
    const dy = e.clientY - touchStart.y;
    touchStart = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? "right" : "left");
    else move(dy > 0 ? "down" : "up");
  });

  wrap.append(top, grid, statusLine);
  root.append(wrap);
  renderBoard();
}

export const renderArcade2048Studio = () =>
  `<div class="os33-host" data-os33-2048 style="height:100%;overflow:hidden;"></div>`;

export const initArcade2048Studio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os33-2048]") || win;
  mountArcade2048App(host, ctx);
};
