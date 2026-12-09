/**
 * Guandao OS 1.5 · Aurora Minesweeper Pro（极光扫雷大师）
 *
 * 零 innerHTML、纯 DOM 构建的桌面经典扫雷：
 * - 3 档难度：初级 9×9（10 雷）/ 中级 12×12（22 雷）/ 专家 16×12（36 雷）
 * - 首击绝对安全（First-Click Safe）+ 零雷区域自动洪水填充展开
 * - 支持右键插旗、触控插旗模式切换、点击已揭开数字自动和弦快开（Chord Reveal）
 * - 本地持久化各难度最佳通关秒数，胜利瞬间联动灵动岛庆祝
 */

import type { Ctx } from "../os14/core";

export type MineLevelId = "easy" | "medium" | "hard";

export interface MineLevel {
  id: MineLevelId;
  label: string;
  cols: number;
  rows: number;
  mines: number;
}

export const MINE_LEVELS: Record<MineLevelId, MineLevel> = {
  easy: { id: "easy", label: "初级 9×9", cols: 9, rows: 9, mines: 10 },
  medium: { id: "medium", label: "中级 12×12", cols: 12, rows: 12, mines: 22 },
  hard: { id: "hard", label: "专家 16×12", cols: 16, rows: 12, mines: 36 },
};

export interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adj: number;
}

export interface MineGame {
  cols: number;
  rows: number;
  mines: number;
  placed: boolean;
  status: "ready" | "playing" | "won" | "lost";
  cells: MineCell[];
}

export const MINESWEEPER_KEY = "guandao.os34.minesweeper.v1";

export function createMineGame(level: MineLevel): MineGame {
  return {
    cols: level.cols,
    rows: level.rows,
    mines: level.mines,
    placed: false,
    status: "ready",
    cells: Array.from({ length: level.cols * level.rows }, () => ({
      mine: false,
      revealed: false,
      flagged: false,
      adj: 0,
    })),
  };
}

function neighborsOf(game: MineGame, index: number): number[] {
  const x = index % game.cols;
  const y = Math.floor(index / game.cols);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < game.cols && ny >= 0 && ny < game.rows) {
        out.push(ny * game.cols + nx);
      }
    }
  }
  return out;
}

/** 在首次点击后布雷，确保首击格及其 8 邻域尽量安全。 */
export function placeMinesSafe(game: MineGame, safeIndex: number, rng: () => number = Math.random): void {
  const forbidden = new Set<number>([safeIndex, ...neighborsOf(game, safeIndex)]);
  let pool: number[] = [];
  for (let i = 0; i < game.cells.length; i += 1) {
    if (!forbidden.has(i)) pool.push(i);
  }
  if (pool.length < game.mines) {
    pool = [];
    for (let i = 0; i < game.cells.length; i += 1) if (i !== safeIndex) pool.push(i);
  }
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (let i = 0; i < Math.min(game.mines, pool.length); i += 1) {
    game.cells[pool[i]].mine = true;
  }
  for (let i = 0; i < game.cells.length; i += 1) {
    game.cells[i].adj = neighborsOf(game, i).filter((n) => game.cells[n].mine).length;
  }
  game.placed = true;
  game.status = "playing";
}

function checkWin(game: MineGame): void {
  if (game.status !== "playing") return;
  const allSafeRevealed = game.cells.every((c) => c.mine || c.revealed);
  if (allSafeRevealed) {
    game.status = "won";
    for (const c of game.cells) {
      if (c.mine) c.flagged = true;
    }
  }
}

/** 揭开指定格子（含首击保护、洪水填充与胜负判定）。 */
export function revealMineCell(game: MineGame, index: number, rng: () => number = Math.random): void {
  if (game.status === "won" || game.status === "lost") return;
  const cell = game.cells[index];
  if (!cell || cell.revealed || cell.flagged) return;
  if (!game.placed) placeMinesSafe(game, index, rng);

  if (cell.mine) {
    cell.revealed = true;
    game.status = "lost";
    for (const c of game.cells) if (c.mine) c.revealed = true;
    return;
  }

  const queue: number[] = [index];
  while (queue.length) {
    const cur = queue.shift()!;
    const c = game.cells[cur];
    if (c.revealed || c.flagged) continue;
    c.revealed = true;
    if (c.adj === 0) {
      for (const n of neighborsOf(game, cur)) {
        if (!game.cells[n].revealed && !game.cells[n].mine) queue.push(n);
      }
    }
  }
  checkWin(game);
}

/** 和弦快开：已揭开数字周围插旗数等于其数字时，自动揭开其余未插旗邻格。 */
export function chordRevealCell(game: MineGame, index: number): void {
  if (game.status !== "playing") return;
  const cell = game.cells[index];
  if (!cell || !cell.revealed || cell.adj === 0) return;
  const nbs = neighborsOf(game, index);
  const flaggedCount = nbs.filter((n) => game.cells[n].flagged).length;
  if (flaggedCount !== cell.adj) return;
  for (const n of nbs) {
    if (!game.cells[n].revealed && !game.cells[n].flagged) {
      revealMineCell(game, n);
    }
  }
}

export function toggleMineFlag(game: MineGame, index: number): void {
  if (game.status === "won" || game.status === "lost") return;
  const cell = game.cells[index];
  if (!cell || cell.revealed) return;
  cell.flagged = !cell.flagged;
}

const NUM_COLORS: Record<number, string> = {
  1: "#38bdf8",
  2: "#4ade80",
  3: "#fb7185",
  4: "#a78bfa",
  5: "#fb923c",
  6: "#2dd4bf",
  7: "#f472b6",
  8: "#e2e8f0",
};

function loadBestTimes(): Partial<Record<MineLevelId, number>> {
  try {
    return JSON.parse(localStorage.getItem(MINESWEEPER_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveBestTime(levelId: MineLevelId, sec: number): void {
  try {
    const cur = loadBestTimes();
    if (!cur[levelId] || sec < cur[levelId]!) {
      cur[levelId] = sec;
      localStorage.setItem(MINESWEEPER_KEY, JSON.stringify(cur));
    }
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

export function mountMinesweeperApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let levelId: MineLevelId = "easy";
  let game = createMineGame(MINE_LEVELS[levelId]);
  let flagMode = false;
  let seconds = 0;
  let timerId: number | null = null;

  const wrap = el("div", { class: "os34-mine" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;align-items:center;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  const top = el("div");
  top.style.cssText = "width:100%;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;";

  const lvlRow = el("div");
  lvlRow.style.cssText = "display:flex;gap:5px;";
  const lvlBtns = new Map<MineLevelId, HTMLButtonElement>();
  const styleLvls = () => {
    for (const id of Object.keys(MINE_LEVELS) as MineLevelId[]) {
      const b = lvlBtns.get(id);
      if (!b) continue;
      const active = levelId === id;
      b.style.cssText = active
        ? "padding:5px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
        : "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
    }
  };
  for (const lvl of Object.values(MINE_LEVELS)) {
    const b = el("button", { type: "button" }, lvl.label);
    b.addEventListener("click", () => {
      levelId = lvl.id;
      reset();
    });
    lvlBtns.set(lvl.id, b);
    lvlRow.append(b);
  }

  const statRow = el("div");
  statRow.style.cssText = "display:flex;gap:8px;align-items:center;font-size:12.5px;font-weight:700;";
  const remainBadge = el("span", undefined, "");
  const timeBadge = el("span", undefined, "⏱ 0s");
  const flagToggleBtn = el("button", { type: "button" }, "⛏️ 挖掘");
  const resetBtn = el("button", { type: "button" }, "🔄 重开");
  for (const b of [flagToggleBtn, resetBtn]) {
    b.style.cssText =
      "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font-size:12px;cursor:pointer;";
  }
  flagToggleBtn.addEventListener("click", () => {
    flagMode = !flagMode;
    flagToggleBtn.textContent = flagMode ? "🚩 插旗中" : "⛏️ 挖掘";
    flagToggleBtn.style.borderColor = flagMode ? "#fbbf24" : "rgba(148,163,184,.28)";
  });
  resetBtn.addEventListener("click", () => reset());
  statRow.append(remainBadge, timeBadge, flagToggleBtn, resetBtn);
  top.append(lvlRow, statRow);

  const boardBox = el("div");
  boardBox.style.cssText =
    "display:grid;gap:4px;padding:10px;border-radius:14px;background:rgba(15,23,42,.55);border:1px solid rgba(148,163,184,.24);user-select:none;";

  const foot = el("div", undefined, "");
  foot.style.cssText = "font-size:12px;opacity:.8;text-align:center;";

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const ensureTimer = () => {
    if (timerId !== null) return;
    timerId = window.setInterval(() => {
      if (!root.isConnected || game.status !== "playing") {
        stopTimer();
        return;
      }
      seconds += 1;
      timeBadge.textContent = `⏱ ${seconds}s`;
    }, 1000);
  };

  const render = () => {
    styleLvls();
    const flags = game.cells.filter((c) => c.flagged).length;
    remainBadge.textContent = `💣 ${Math.max(0, game.mines - flags)}`;
    timeBadge.textContent = `⏱ ${seconds}s`;

    const best = loadBestTimes()[levelId];
    foot.textContent =
      game.status === "won"
        ? `🎉 完美扫雷通关！用时 ${seconds} 秒${best ? ` · 本难度最佳 ${best} 秒` : ""}`
        : game.status === "lost"
          ? "💥 踩到星雷了！点击「重开」再来一局"
          : `左键揭开 / 右键插旗 / 点击数字和弦快开${best ? ` · 最佳纪录 ${best} 秒` : ""}`;

    const tileSize = game.cols >= 16 ? 29 : game.cols >= 12 ? 32 : 36;
    boardBox.style.gridTemplateColumns = `repeat(${game.cols}, ${tileSize}px)`;
    boardBox.replaceChildren();

    game.cells.forEach((cell, idx) => {
      const btn = el("button", { type: "button" });
      btn.style.cssText = `width:${tileSize}px;height:${tileSize}px;border-radius:7px;border:1px solid ${cell.revealed ? "rgba(148,163,184,.16)" : "rgba(148,163,184,.32)"};background:${cell.revealed ? (cell.mine ? "rgba(244,63,94,.38)" : "rgba(15,23,42,.38)") : "linear-gradient(145deg,rgba(56,189,248,.16),rgba(129,140,248,.14))"};color:${cell.revealed && cell.adj > 0 ? NUM_COLORS[cell.adj] || "#fff" : "#f8fafc"};font-weight:800;font-size:${tileSize <= 30 ? "13px" : "14px"};cursor:pointer;padding:0;display:grid;place-items:center;`;
      if (cell.revealed) {
        btn.textContent = cell.mine ? "💣" : cell.adj > 0 ? String(cell.adj) : "";
      } else if (cell.flagged) {
        btn.textContent = "🚩";
      }

      btn.addEventListener("click", () => {
        const prevStatus = game.status;
        if (cell.revealed) {
          chordRevealCell(game, idx);
        } else if (flagMode) {
          toggleMineFlag(game, idx);
        } else {
          revealMineCell(game, idx);
        }
        if (game.status === "playing") ensureTimer();
        if (prevStatus !== "won" && game.status === "won") {
          stopTimer();
          saveBestTime(levelId, seconds);
          ctx.toast(`🎉 扫雷通关！用时 ${seconds} 秒`);
          window.dispatchEvent(
            new CustomEvent("guandao:island-toast", {
              detail: { title: "极光扫雷通关", body: `${MINE_LEVELS[levelId].label} · 用时 ${seconds}s 🎉`, accent: "#34d399" },
            }),
          );
        } else if (game.status === "lost") {
          stopTimer();
        }
        render();
      });

      btn.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        toggleMineFlag(game, idx);
        render();
      });
      boardBox.append(btn);
    });
  };

  const reset = () => {
    stopTimer();
    seconds = 0;
    game = createMineGame(MINE_LEVELS[levelId]);
    render();
  };

  wrap.append(top, boardBox, foot);
  root.append(wrap);
  render();
}

export const renderMinesweeperStudio = () =>
  `<div class="os34-host" data-os34-minesweeper style="height:100%;overflow:hidden;"></div>`;

export const initMinesweeperStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os34-minesweeper]") || win;
  mountMinesweeperApp(host, ctx);
};
