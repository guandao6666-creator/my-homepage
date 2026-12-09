/**
 * Guandao OS 2.6 · Kanban Studio（看板工坊）
 *
 * 轻量本地多看板项目管理：
 * - 多看板切换 / 新建 / 删除
 * - 三列状态流转（待开始 / 进行中 / 已完成），支持拖拽与快捷左右移列
 * - 优先级（高/中/低）、标签、备注、截止日期、关键词搜索与优先级筛选
 * - 支持完整 JSON 备份导出与合并/覆盖导入
 * - 全程使用 DOM API 构建，零 innerHTML 注入面
 */
import type { Ctx } from "../os14/core";
import { todayKey } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export type KanbanColumnId = "todo" | "doing" | "done";
export type KanbanPriority = "high" | "medium" | "low";

export interface KanbanCard {
  id: string;
  title: string;
  note: string;
  col: KanbanColumnId;
  priority: KanbanPriority;
  tag: string;
  due: string;
  createdAt: number;
  updatedAt: number;
}

export interface KanbanBoard {
  id: string;
  name: string;
  cards: KanbanCard[];
}

export interface KanbanStore {
  version: 1;
  activeBoardId: string;
  boards: KanbanBoard[];
}

export const KANBAN_KEY = "guandao.os26.kanban.v1";

const COLUMNS: Array<{ id: KanbanColumnId; label: string; dot: string }> = [
  { id: "todo", label: "待开始", dot: "#9aa4bf" },
  { id: "doing", label: "进行中", dot: "#6f8cff" },
  { id: "done", label: "已完成", dot: "#55efc4" },
];

const PRIORITY_META: Record<KanbanPriority, { label: string; color: string; bg: string }> = {
  high: { label: "高优", color: "#ff7675", bg: "rgba(255,118,117,0.16)" },
  medium: { label: "常规", color: "#fdcb6e", bg: "rgba(253,203,110,0.16)" },
  low: { label: "低优", color: "#81ecec", bg: "rgba(129,236,236,0.14)" },
};

const makeId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export function createDefaultKanbanStore(now = Date.now()): KanbanStore {
  const b1 = "board_daily";
  const b2 = "board_sprint";
  return {
    version: 1,
    activeBoardId: b1,
    boards: [
      {
        id: b1,
        name: "个人日常",
        cards: [
          {
            id: "kc_1",
            title: "整理本周读书笔记并导出 Markdown",
            note: "在 Guandao Notes 里勾选已完成任务并备份 .zip",
            col: "doing",
            priority: "high",
            tag: "学习",
            due: "",
            createdAt: now - 3600_000 * 6,
            updatedAt: now - 1800_000,
          },
          {
            id: "kc_2",
            title: "尝试 Alt+Z 开启桌面禅定模式",
            note: "隐藏桌面杂项专注写作或复盘",
            col: "todo",
            priority: "medium",
            tag: "效率",
            due: "",
            createdAt: now - 3600_000 * 4,
            updatedAt: now - 3600_000 * 4,
          },
          {
            id: "kc_3",
            title: "升级到 Guandao OS 2.6",
            note: "体验看板工坊与像素图片工坊",
            col: "done",
            priority: "low",
            tag: "系统",
            due: "",
            createdAt: now - 3600_000 * 10,
            updatedAt: now - 600_000,
          },
        ],
      },
      {
        id: b2,
        name: "项目迭代",
        cards: [
          {
            id: "kc_4",
            title: "梳理下一个小工具原型",
            note: "列出核心场景与键盘快捷键",
            col: "todo",
            priority: "high",
            tag: "设计",
            due: "",
            createdAt: now - 3600_000 * 2,
            updatedAt: now - 3600_000 * 2,
          },
        ],
      },
    ],
  };
}

export function loadKanbanStore(): KanbanStore {
  try {
    const raw = localStorage.getItem(KANBAN_KEY);
    if (!raw) return createDefaultKanbanStore();
    const parsed = JSON.parse(raw) as Partial<KanbanStore>;
    if (!parsed || !Array.isArray(parsed.boards) || parsed.boards.length === 0) {
      return createDefaultKanbanStore();
    }
    const boards: KanbanBoard[] = parsed.boards
      .filter((b): b is KanbanBoard => Boolean(b && typeof b.id === "string" && typeof b.name === "string"))
      .map((b) => ({
        id: b.id,
        name: b.name.slice(0, 40) || "未命名看板",
        cards: Array.isArray(b.cards)
          ? b.cards
              .filter((c): c is KanbanCard => Boolean(c && typeof c.id === "string" && typeof c.title === "string"))
              .map((c) => ({
                id: c.id,
                title: c.title.slice(0, 140),
                note: typeof c.note === "string" ? c.note.slice(0, 600) : "",
                col: c.col === "doing" || c.col === "done" ? c.col : "todo",
                priority: c.priority === "high" || c.priority === "low" ? c.priority : "medium",
                tag: typeof c.tag === "string" ? c.tag.slice(0, 24) : "",
                due: typeof c.due === "string" ? c.due.slice(0, 16) : "",
                createdAt: Number(c.createdAt) || Date.now(),
                updatedAt: Number(c.updatedAt) || Date.now(),
              }))
          : [],
      }));
    if (!boards.length) return createDefaultKanbanStore();
    const activeBoardId = boards.some((b) => b.id === parsed.activeBoardId) ? (parsed.activeBoardId as string) : boards[0].id;
    return { version: 1, activeBoardId, boards };
  } catch {
    return createDefaultKanbanStore();
  }
}

export function saveKanbanStore(store: KanbanStore): void {
  try {
    localStorage.setItem(KANBAN_KEY, JSON.stringify(store));
    window.dispatchEvent(new CustomEvent("guandao:kanban-updated"));
  } catch {}
}

export function summarizeKanban(store: KanbanStore): {
  boardName: string;
  todo: number;
  doing: number;
  done: number;
  total: number;
  pct: number;
} {
  const board = store.boards.find((b) => b.id === store.activeBoardId) || store.boards[0];
  if (!board) return { boardName: "看板", todo: 0, doing: 0, done: 0, total: 0, pct: 0 };
  let todo = 0;
  let doing = 0;
  let done = 0;
  for (const c of board.cards) {
    if (c.col === "doing") doing += 1;
    else if (c.col === "done") done += 1;
    else todo += 1;
  }
  const total = todo + doing + done;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return { boardName: board.name, todo, doing, done, total, pct };
}

export function addKanbanCard(
  store: KanbanStore,
  input: { title: string; note?: string; col?: KanbanColumnId; priority?: KanbanPriority; tag?: string; due?: string },
): KanbanCard | null {
  const title = input.title.trim();
  if (!title) return null;
  const board = store.boards.find((b) => b.id === store.activeBoardId) || store.boards[0];
  if (!board) return null;
  const now = Date.now();
  const card: KanbanCard = {
    id: makeId("kc"),
    title: title.slice(0, 140),
    note: (input.note || "").trim().slice(0, 600),
    col: input.col || "todo",
    priority: input.priority || "medium",
    tag: (input.tag || "").trim().slice(0, 24),
    due: (input.due || "").trim().slice(0, 16),
    createdAt: now,
    updatedAt: now,
  };
  board.cards.unshift(card);
  return card;
}

export function moveKanbanCard(store: KanbanStore, cardId: string, targetCol: KanbanColumnId): boolean {
  const board = store.boards.find((b) => b.id === store.activeBoardId);
  if (!board) return false;
  const card = board.cards.find((c) => c.id === cardId);
  if (!card) return false;
  if (card.col === targetCol) return false;
  card.col = targetCol;
  card.updatedAt = Date.now();
  return true;
}

export function deleteKanbanCard(store: KanbanStore, cardId: string): boolean {
  const board = store.boards.find((b) => b.id === store.activeBoardId);
  if (!board) return false;
  const before = board.cards.length;
  board.cards = board.cards.filter((c) => c.id !== cardId);
  return board.cards.length !== before;
}

export function filterKanbanCards(
  cards: KanbanCard[],
  query: string,
  priority: KanbanPriority | "all",
): KanbanCard[] {
  const q = query.trim().toLowerCase();
  return cards.filter((c) => {
    if (priority !== "all" && c.priority !== priority) return false;
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.note.toLowerCase().includes(q) ||
      c.tag.toLowerCase().includes(q)
    );
  });
}

const BTN =
  "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";
const INPUT =
  "padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.22);color:inherit;font:inherit;font-size:12px;outline:none;box-sizing:border-box";

export const renderKanbanStudio = () => `
  <div class="os26-kanban" style="display:flex;flex-direction:column;height:100%;padding:12px 14px;gap:10px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <div data-kb-tabs style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"></div>
      <button type="button" data-kb-newboard style="${BTN}">+ 新看板</button>
      <div style="flex:1;min-width:12px"></div>
      <input type="search" data-kb-search placeholder="搜索卡片或标签…" style="${INPUT};width:160px" />
      <select data-kb-filter style="${INPUT};width:auto">
        <option value="all">全部优先级</option>
        <option value="high">高优</option>
        <option value="medium">常规</option>
        <option value="low">低优</option>
      </select>
      <button type="button" data-kb-export style="${BTN}" title="导出全部看板 JSON">导出</button>
      <button type="button" data-kb-import style="${BTN}" title="导入看板 JSON">导入</button>
      <input type="file" data-kb-file accept="application/json,.json" hidden />
    </div>

    <form data-kb-addform style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09)">
      <input type="text" data-kb-title placeholder="快速添加一张卡片（回车提交）…" style="${INPUT};flex:2;min-width:180px" required />
      <input type="text" data-kb-tag placeholder="标签" style="${INPUT};width:82px" />
      <select data-kb-col style="${INPUT};width:auto">
        <option value="todo">待开始</option>
        <option value="doing">进行中</option>
        <option value="done">已完成</option>
      </select>
      <select data-kb-prio style="${INPUT};width:auto">
        <option value="medium">常规</option>
        <option value="high">高优</option>
        <option value="low">低优</option>
      </select>
      <input type="date" data-kb-due style="${INPUT};width:126px" title="截止日期（可选）" />
      <button type="submit" style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">添加卡片</button>
    </form>

    <div data-kb-stats style="display:flex;align-items:center;gap:12px;font-size:12px;opacity:.82"></div>

    <div data-kb-columns style="flex:1;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;overflow:hidden"></div>
  </div>
`;

export function initKanbanStudio(win: HTMLElement, ctx: Ctx): void {
  const tabsEl = win.querySelector<HTMLElement>("[data-kb-tabs]");
  const newBoardBtn = win.querySelector<HTMLButtonElement>("[data-kb-newboard]");
  const searchEl = win.querySelector<HTMLInputElement>("[data-kb-search]");
  const filterEl = win.querySelector<HTMLSelectElement>("[data-kb-filter]");
  const exportBtn = win.querySelector<HTMLButtonElement>("[data-kb-export]");
  const importBtn = win.querySelector<HTMLButtonElement>("[data-kb-import]");
  const fileEl = win.querySelector<HTMLInputElement>("[data-kb-file]");
  const addForm = win.querySelector<HTMLFormElement>("[data-kb-addform]");
  const titleEl = win.querySelector<HTMLInputElement>("[data-kb-title]");
  const tagEl = win.querySelector<HTMLInputElement>("[data-kb-tag]");
  const colEl = win.querySelector<HTMLSelectElement>("[data-kb-col]");
  const prioEl = win.querySelector<HTMLSelectElement>("[data-kb-prio]");
  const dueEl = win.querySelector<HTMLInputElement>("[data-kb-due]");
  const statsEl = win.querySelector<HTMLElement>("[data-kb-stats]");
  const colsEl = win.querySelector<HTMLElement>("[data-kb-columns]");
  if (!tabsEl || !colsEl || !statsEl) return;

  let store = loadKanbanStore();
  let dragCardId: string | null = null;

  const getActiveBoard = (): KanbanBoard =>
    store.boards.find((b) => b.id === store.activeBoardId) || store.boards[0];

  const persistAndRender = () => {
    saveKanbanStore(store);
    render();
  };

  const render = () => {
    const board = getActiveBoard();
    if (!board) return;

    // 1. 看板标签栏
    tabsEl.textContent = "";
    for (const b of store.boards) {
      const active = b.id === board.id;
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:inline-flex;align-items:center;gap:2px";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = `${b.name} (${b.cards.length})`;
      btn.style.cssText = active
        ? `${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600`
        : BTN;
      btn.addEventListener("click", () => {
        store.activeBoardId = b.id;
        persistAndRender();
      });
      wrap.appendChild(btn);
      if (store.boards.length > 1 && active) {
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "删除当前看板";
        del.style.cssText =
          "padding:4px 7px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,118,117,0.14);color:#ff7675;font-size:12px;cursor:pointer";
        del.addEventListener("click", () => {
          store.boards = store.boards.filter((x) => x.id !== b.id);
          store.activeBoardId = store.boards[0].id;
          ctx.toast(`已删除看板「${b.name}」`);
          persistAndRender();
        });
        wrap.appendChild(del);
      }
      tabsEl.appendChild(wrap);
    }

    // 2. 进度统计条
    const sum = summarizeKanban(store);
    statsEl.textContent = "";
    const txt = document.createElement("span");
    txt.textContent = `当前看板：${sum.boardName} · 共 ${sum.total} 张（待开始 ${sum.todo} / 进行中 ${sum.doing} / 已完成 ${sum.done}）· 完成率 ${sum.pct}%`;
    const barWrap = document.createElement("div");
    barWrap.style.cssText =
      "flex:1;max-width:180px;height:6px;border-radius:99px;background:rgba(255,255,255,0.1);overflow:hidden";
    const barFill = document.createElement("div");
    barFill.style.cssText = `height:100%;width:${sum.pct}%;background:linear-gradient(90deg,#6f8cff,#55efc4);transition:width .2s ease`;
    barWrap.appendChild(barFill);
    statsEl.append(txt, barWrap);

    // 3. 三列卡片
    const filtered = filterKanbanCards(
      board.cards,
      searchEl?.value || "",
      (filterEl?.value as KanbanPriority | "all") || "all",
    );

    colsEl.textContent = "";
    for (let colIdx = 0; colIdx < COLUMNS.length; colIdx++) {
      const col = COLUMNS[colIdx];
      const colCards = filtered.filter((c) => c.col === col.id);

      const colBox = document.createElement("section");
      colBox.style.cssText =
        "display:flex;flex-direction:column;min-height:0;border-radius:12px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.09);padding:10px;gap:8px";

      colBox.addEventListener("dragover", (e) => {
        e.preventDefault();
        colBox.style.borderColor = "rgba(111,140,255,0.55)";
      });
      colBox.addEventListener("dragleave", () => {
        colBox.style.borderColor = "rgba(255,255,255,0.09)";
      });
      colBox.addEventListener("drop", (e) => {
        e.preventDefault();
        colBox.style.borderColor = "rgba(255,255,255,0.09)";
        const cid = dragCardId || e.dataTransfer?.getData("text/plain");
        dragCardId = null;
        if (cid && moveKanbanCard(store, cid, col.id)) {
          persistAndRender();
        }
      });

      const head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:600";
      const hLeft = document.createElement("div");
      hLeft.style.cssText = "display:flex;align-items:center;gap:6px";
      const dot = document.createElement("span");
      dot.style.cssText = `width:8px;height:8px;border-radius:99px;background:${col.dot};display:inline-block`;
      const hTitle = document.createElement("span");
      hTitle.textContent = col.label;
      hLeft.append(dot, hTitle);
      const countBadge = document.createElement("span");
      countBadge.textContent = String(colCards.length);
      countBadge.style.cssText =
        "padding:1px 7px;border-radius:99px;background:rgba(255,255,255,0.08);font-size:11px;opacity:.85";
      head.append(hLeft, countBadge);

      const list = document.createElement("div");
      list.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px";

      if (!colCards.length) {
        const empty = document.createElement("div");
        empty.textContent = "拖拽卡片到此处，或在上方新建";
        empty.style.cssText =
          "padding:18px 10px;text-align:center;font-size:11px;opacity:.45;border:1px dashed rgba(255,255,255,0.1);border-radius:10px";
        list.appendChild(empty);
      } else {
        for (const card of colCards) {
          const cardEl = document.createElement("article");
          cardEl.draggable = true;
          cardEl.style.cssText =
            "padding:9px 10px;border-radius:10px;background:rgba(255,255,255,0.055);border:1px solid rgba(255,255,255,0.1);display:flex;flex-direction:column;gap:6px;cursor:grab";

          cardEl.addEventListener("dragstart", (e) => {
            dragCardId = card.id;
            e.dataTransfer?.setData("text/plain", card.id);
            cardEl.style.opacity = "0.55";
          });
          cardEl.addEventListener("dragend", () => {
            dragCardId = null;
            cardEl.style.opacity = "1";
          });

          const top = document.createElement("div");
          top.style.cssText = "display:flex;align-items:center;gap:5px;flex-wrap:wrap";
          const pm = PRIORITY_META[card.priority];
          const pBadge = document.createElement("span");
          pBadge.textContent = pm.label;
          pBadge.style.cssText = `padding:1px 6px;border-radius:6px;font-size:10px;font-weight:600;color:${pm.color};background:${pm.bg}`;
          top.appendChild(pBadge);

          if (card.tag) {
            const tBadge = document.createElement("span");
            tBadge.textContent = `#${card.tag}`;
            tBadge.style.cssText =
              "padding:1px 6px;border-radius:6px;font-size:10px;background:rgba(111,140,255,0.16);color:#a5b8ff";
            top.appendChild(tBadge);
          }
          if (card.due) {
            const dBadge = document.createElement("span");
            dBadge.textContent = card.due;
            dBadge.style.cssText = "font-size:10px;opacity:.68;margin-left:auto";
            top.appendChild(dBadge);
          }

          const title = document.createElement("div");
          title.textContent = card.title;
          title.style.cssText =
            "font-size:13px;font-weight:600;line-height:1.4;word-break:break-word" +
            (card.col === "done" ? ";text-decoration:line-through;opacity:.72" : "");

          cardEl.append(top, title);

          if (card.note) {
            const note = document.createElement("div");
            note.textContent = card.note;
            note.style.cssText = "font-size:11.5px;opacity:.72;line-height:1.45;word-break:break-word";
            cardEl.appendChild(note);
          }

          const actions = document.createElement("div");
          actions.style.cssText = "display:flex;gap:4px;align-items:center;margin-top:2px";

          if (colIdx > 0) {
            const leftBtn = document.createElement("button");
            leftBtn.type = "button";
            leftBtn.textContent = `← ${COLUMNS[colIdx - 1].label}`;
            leftBtn.style.cssText =
              "padding:2px 6px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.05);color:inherit;font-size:10.5px;cursor:pointer";
            leftBtn.addEventListener("click", () => {
              moveKanbanCard(store, card.id, COLUMNS[colIdx - 1].id);
              persistAndRender();
            });
            actions.appendChild(leftBtn);
          }
          if (colIdx < COLUMNS.length - 1) {
            const rightBtn = document.createElement("button");
            rightBtn.type = "button";
            rightBtn.textContent = `${COLUMNS[colIdx + 1].label} →`;
            rightBtn.style.cssText =
              "padding:2px 6px;border-radius:6px;border:1px solid rgba(111,140,255,0.28);background:rgba(111,140,255,0.14);color:#c7d4ff;font-size:10.5px;cursor:pointer";
            rightBtn.addEventListener("click", () => {
              moveKanbanCard(store, card.id, COLUMNS[colIdx + 1].id);
              persistAndRender();
            });
            actions.appendChild(rightBtn);
          }

          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.textContent = "备注";
          editBtn.style.cssText =
            "margin-left:auto;padding:2px 6px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:inherit;font-size:10.5px;opacity:.75;cursor:pointer";
          editBtn.addEventListener("click", () => {
            const nextNote = window.prompt("编辑卡片备注：", card.note);
            if (nextNote !== null) {
              card.note = nextNote.trim().slice(0, 600);
              card.updatedAt = Date.now();
              persistAndRender();
            }
          });
          actions.appendChild(editBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.textContent = "删除";
          delBtn.style.cssText =
            "padding:2px 6px;border-radius:6px;border:1px solid rgba(255,118,117,0.25);background:rgba(255,118,117,0.1);color:#ff9b9b;font-size:10.5px;cursor:pointer";
          delBtn.addEventListener("click", () => {
            deleteKanbanCard(store, card.id);
            persistAndRender();
          });
          actions.appendChild(delBtn);

          cardEl.appendChild(actions);
          list.appendChild(cardEl);
        }
      }

      colBox.append(head, list);
      colsEl.appendChild(colBox);
    }
  };

  addForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const created = addKanbanCard(store, {
      title: titleEl?.value || "",
      tag: tagEl?.value || "",
      col: (colEl?.value as KanbanColumnId) || "todo",
      priority: (prioEl?.value as KanbanPriority) || "medium",
      due: dueEl?.value || "",
    });
    if (!created) return;
    if (titleEl) titleEl.value = "";
    if (tagEl) tagEl.value = "";
    if (dueEl) dueEl.value = "";
    persistAndRender();
    ctx.toast("已添加看板卡片");
  });

  newBoardBtn?.addEventListener("click", () => {
    const name = window.prompt("新看板名称：", "新项目");
    if (!name || !name.trim()) return;
    const id = makeId("board");
    store.boards.push({ id, name: name.trim().slice(0, 40), cards: [] });
    store.activeBoardId = id;
    persistAndRender();
    ctx.toast(`已创建看板「${name.trim()}」`);
  });

  searchEl?.addEventListener("input", render);
  filterEl?.addEventListener("change", render);

  exportBtn?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json;charset=utf-8" });
    downloadBlob(`guandao-kanban-${todayKey()}.json`, blob);
    ctx.toast("已导出看板备份 JSON");
  });

  importBtn?.addEventListener("click", () => fileEl?.click());
  fileEl?.addEventListener("change", async () => {
    const file = fileEl.files?.[0];
    fileEl.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<KanbanStore>;
      if (!parsed || !Array.isArray(parsed.boards) || !parsed.boards.length) {
        ctx.toast("无效的看板 JSON 文件");
        return;
      }
      localStorage.setItem(KANBAN_KEY, JSON.stringify(parsed));
      store = loadKanbanStore();
      persistAndRender();
      ctx.toast(`已导入 ${store.boards.length} 个看板`);
    } catch {
      ctx.toast("解析看板 JSON 失败");
    }
  });

  render();
}
