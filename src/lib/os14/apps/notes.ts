// 6.2：本应用的样式随 chunk 按需下载，不再进入首屏 CSS
import cssUrl1 from "../../../styles/apps/notes.css?url";
import { ensureCss } from "../../ui/lazy-css";

/** 6.2：样式走运行时加载，`load()` 会等它完成再渲染（Astro 会把直接 import 的 CSS 提升到首页） */
export const stylesReady = ensureCss(cssUrl1);

/**
 * Guandao OS 1.4 · Guandao Notes
 *
 * 多文档 + 文件夹 + Markdown + 标签 + 搜索 + 自动保存 + 导出。
 * 旧版「便签」的数组结构会在首次打开时迁移进来，不丢内容。
 */

import {
  applyMarkdownFormat,
  badge,
  debounce,
  download,
  escapeHtml,
  fmtDateTime,
  ls,
  modal,
  renderMarkdown,
  toggleMarkdownTask,
  uid,
  type Ctx,
  type MdFormatAction,
} from "../core";
import { sendToDevice } from "../../continuity/ui";
import { OS_SHORT_VERSION } from "../../version";
import { normalizeNotes } from "./notes-model";
import { recordTombstone } from "../../sync/tombstones";
import {
  applyNotesBackup,
  buildNotesZip,
  downloadBlob,
  formatYmd,
  markdownToPlainText,
  parseImportedMarkdown,
  parseNotesBackupJson,
  sanitizeFilename,
  serializeNoteHtml,
  serializeNoteMarkdown,
} from "./notes-io";

export type NoteDoc = {
  id: string;
  title: string;
  body: string;
  folder: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
};

export type NoteState = {
  v: 1;
  folders: Array<{ id: string; name: string }>;
  notes: NoteDoc[];
  ui: { folder: string; noteId: string; mode: "edit" | "preview" | "split" };
};

const KEY = "guandao.os14.notes.v1";
const LEGACY_KEY = "guandao.os.notes.v1";

const seed = (): NoteState => {
  const now = Date.now();
  const welcome: NoteDoc = {
    id: uid(),
    title: "欢迎使用 Guandao Notes",
    body: `# 欢迎使用 Guandao Notes

这是 Guandao OS ${OS_SHORT_VERSION} 内置的笔记工具，和以前的「一张便签」不太一样：

- **多文档**：左侧列表，可以建很多篇
- **文件夹**：把文档分到不同文件夹
- **Markdown**：右上角切换编辑 / 预览
- **标签**：给文档加标签，搜索时一起匹配
- **自动保存**：停下 0.4 秒就写进浏览器

## 一点小技巧

1. 标题会自动取正文第一行
2. 点右上角的「导出」可以存成 .md
3. 所有内容都在本机，换浏览器就看不到了，记得用数据中心备份

> 写下来，才算真的想过。
`,
    folder: "inbox",
    tags: ["指南"],
    pinned: true,
    createdAt: now,
    updatedAt: now,
  };
  return {
    v: 1,
    folders: [
      { id: "inbox", name: "收集箱" },
      { id: "study", name: "学习" },
      { id: "life", name: "生活" },
    ],
    notes: [welcome],
    ui: { folder: "all", noteId: welcome.id, mode: "split" },
  };
};

const migrateLegacy = (state: NoteState): NoteState => {
  if (state.notes.length > 1) return state;
  const raw = ls.get<Array<{ id?: string; text?: string; at?: number; pinned?: boolean }> | null>(LEGACY_KEY, null);
  if (!Array.isArray(raw) || !raw.length) return state;
  for (const old of raw) {
    const text = String(old.text ?? "");
    if (!text.trim()) continue;
    const first = text.split("\n")[0].trim().slice(0, 40) || "旧便签";
    state.notes.push({
      id: uid(),
      title: first,
      body: text,
      folder: "inbox",
      tags: ["旧便签"],
      pinned: Boolean(old.pinned),
      createdAt: Number(old.at) || Date.now(),
      updatedAt: Number(old.at) || Date.now(),
    });
  }
  return state;
};

const read = (): NoteState => {
  const raw = ls.get<NoteState | null>(KEY, null);
  if (raw && raw.v === 1 && Array.isArray(raw.notes)) {
    // 旧版本写下的记录可能缺 tags/body；旧代码会直接 n.tags.join() 崩掉整页，
    // 这里先归一化（npm notes-model 的单测覆盖了缺字段与坏记录）。
    raw.notes = normalizeNotes(raw.notes);
    if (!raw.ui) raw.ui = { folder: "all", noteId: raw.notes[0]?.id ?? "", mode: "split" };
    return raw;
  }
  const fresh = migrateLegacy(seed());
  ls.set(KEY, fresh);
  return fresh;
};

const write = (st: NoteState) => ls.set(KEY, st);

const sortNotes = (list: NoteDoc[]) =>
  list.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

const titleOf = (note: NoteDoc) => {
  const t = note.title.trim();
  if (t) return t;
  const first = note.body.split("\n").find((l) => l.trim());
  return (first ?? "无标题").replace(/^#+\s*/, "").slice(0, 40);
};

const countWords = (text: string) => {
  const cn = (text.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  const en = (text.replace(/[\u4e00-\u9fa5]/g, " ").match(/[A-Za-z0-9]+/g) ?? []).length;
  return cn + en;
};

const noteStatsText = (body: string) => {
  const words = countWords(body);
  const lines = body ? body.split("\n").length : 0;
  const mins = words === 0 ? 0 : Math.max(1, Math.ceil(words / 320));
  return `${words} 字 · ${lines} 行 · 约 ${mins} 分钟阅读`;
};

const folderName = (st: NoteState, id: string) =>
  id === "all" ? "全部笔记" : st.folders.find((f) => f.id === id)?.name ?? "未分类";

/** 供文件管理器调用：把一个 Markdown / 文本文件变成新笔记 */
export const addNoteFromFile = (name: string, content: string): boolean => {
  try {
    const state = read();
    const now = Date.now();
    const note: NoteDoc = {
      id: uid(),
      title: name.replace(/\.[^.]+$/, "").slice(0, 80),
      body: content,
      folder: "inbox",
      tags: ["来自文件"],
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    state.notes.unshift(note);
    state.ui.noteId = note.id;
    write(state);
    window.dispatchEvent(new CustomEvent("guandao:notes-open", { detail: { id: note.id } }));
    return true;
  } catch {
    return false;
  }
};

export const renderNotes = () => `
  <div class="n14" data-n14>
    <aside class="n14-side">
      <div class="n14-side-head"><span>文件夹</span><button type="button" data-n-folder-add title="新建文件夹">＋</button></div>
      <div class="n14-folders" data-n-folders></div>
      <div class="n14-side-foot">
        <button type="button" class="n14-tool" data-n-export-all>导出全部</button>
        <button type="button" class="n14-tool" data-n-import>导入笔记</button>
        <input type="file" data-n-import-input accept=".md,.markdown,.txt,.json" multiple hidden />
      </div>
    </aside>
    <section class="n14-list">
      <div class="n14-list-head">
        <input class="n14-search" data-n-search placeholder="搜索标题、正文、标签…" />
        <button class="n14-new" type="button" data-n-new>＋</button>
      </div>
      <div class="n14-items" data-n-items></div>
    </section>
    <section class="n14-editor" data-n-editor></section>
    <div class="n14-dropmask" data-n-dropmask hidden><span>松开即可导入 .md / .txt 笔记或 .json 备份</span></div>
  </div>`;

export const initNotes = (win: HTMLElement, ctx: Ctx): (() => void) => {
  const root = win.querySelector<HTMLElement>("[data-n14]");
  if (!root) return () => undefined;
  let state = read();
  let query = "";
  let dirty = false;

  const foldersEl = root.querySelector<HTMLElement>("[data-n-folders]");
  const itemsEl = root.querySelector<HTMLElement>("[data-n-items]");
  const editorEl = root.querySelector<HTMLElement>("[data-n-editor]");
  const searchEl = root.querySelector<HTMLInputElement>("[data-n-search]");

  const current = () => state.notes.find((n) => n.id === state.ui.noteId) ?? null;

  const filtered = () => {
    let list = state.notes.slice();
    if (state.ui.folder !== "all") list = list.filter((n) => n.folder === state.ui.folder);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((n) =>
        `${n.title}\n${n.body}\n${n.tags.join(" ")}`.toLowerCase().includes(q),
      );
    }
    return sortNotes(list);
  };

  const paintFolders = () => {
    if (!foldersEl) return;
    const total = state.notes.length;
    foldersEl.innerHTML =
      `<button class="n14-folder ${state.ui.folder === "all" ? "is-active" : ""}" type="button" data-n-folder="all"><span>▤</span>全部笔记<b>${total}</b></button>` +
      state.folders
        .map((f) => {
          const n = state.notes.filter((x) => x.folder === f.id).length;
          return `<button class="n14-folder ${state.ui.folder === f.id ? "is-active" : ""}" type="button" data-n-folder="${escapeHtml(f.id)}">
            <span>▸</span>${escapeHtml(f.name)}<b>${n}</b>
            <i class="n14-folder-more" data-n-folder-menu="${escapeHtml(f.id)}" title="文件夹操作">⋯</i>
          </button>`;
        })
        .join("");
  };

  const paintList = () => {
    if (!itemsEl) return;
    const list = filtered();
    itemsEl.innerHTML = list.length
      ? list
          .map(
            (n) => `<button class="n14-item ${n.id === state.ui.noteId ? "is-active" : ""}" type="button" data-n-open="${escapeHtml(n.id)}">
              <span class="n14-item-title">${n.pinned ? "★ " : ""}${escapeHtml(titleOf(n))}</span>
              <span class="n14-item-sub">${escapeHtml(n.body.replace(/\s+/g, " ").slice(0, 60) || "空白笔记")}</span>
              <span class="n14-item-meta">${fmtDateTime(n.updatedAt)}${n.tags.length ? ` · ${escapeHtml(n.tags.slice(0, 2).join(" "))}` : ""}</span>
            </button>`,
          )
          .join("")
      : `<div class="n14-blank">${query ? "没有匹配的笔记" : "这个文件夹还是空的"}</div>`;
  };

  const paintEditor = () => {
    if (!editorEl) return;
    const note = current();
    if (!note) {
      editorEl.innerHTML = `<div class="n14-editor-empty"><span>✎</span><p>选一篇笔记，或者新建一篇。</p><button class="g14-btn is-primary" type="button" data-n-new>新建笔记</button></div>`;
      return;
    }
    const mode = state.ui.mode;
    const previewHtml = renderMarkdown(note.body) || "<p class='n14-blank'>这篇笔记还没有内容。</p>";
    editorEl.innerHTML = `
      <div class="n14-ed-bar">
        <span class="n14-ed-folder">${escapeHtml(folderName(state, note.folder))}</span>
        <div class="n14-ed-acts">
          <div class="n14-seg">
            <button type="button" data-n-mode="edit" class="${mode === "edit" ? "is-active" : ""}">编辑</button>
            <button type="button" data-n-mode="split" class="${mode === "split" ? "is-active" : ""}">分屏</button>
            <button type="button" data-n-mode="preview" class="${mode === "preview" ? "is-active" : ""}">预览</button>
          </div>
          <button type="button" class="n14-icon" data-n-copy title="复制全文">⧉</button>
          <button type="button" class="n14-icon" data-n-pin title="置顶">${note.pinned ? "★" : "☆"}</button>
          <button type="button" class="n14-icon" data-n-send title="发送到设备">⇥</button>
          <div class="n14-export-wrap">
            <button type="button" class="n14-icon" data-n-export-toggle title="导出笔记" aria-haspopup="menu" aria-expanded="false">↓</button>
            <div class="n14-export-menu" data-n-export-menu role="menu" hidden>
              <button type="button" role="menuitem" data-n-export-fmt="md">导出 Markdown (.md)</button>
              <button type="button" role="menuitem" data-n-export-fmt="html">导出独立 HTML (.html)</button>
              <button type="button" role="menuitem" data-n-export-fmt="txt">导出纯文本 (.txt)</button>
              <button type="button" role="menuitem" data-n-export-fmt="pdf">打印 / 另存为 PDF</button>
            </div>
          </div>
          <button type="button" class="n14-icon is-danger" data-n-delete title="删除">🗑</button>
        </div>
      </div>
      <input class="n14-title" data-n-title value="${escapeHtml(note.title)}" placeholder="标题" maxlength="80" />
      <div class="n14-tagbar">
        ${note.tags.map((t) => `<span class="n14-tag">${escapeHtml(t)}<i data-n-untag="${escapeHtml(t)}">×</i></span>`).join("")}
        <input class="n14-taginput" data-n-taginput placeholder="+ 标签" maxlength="16" />
      </div>
      ${
        mode !== "preview"
          ? `<div class="n14-mdbar" role="toolbar" aria-label="Markdown 格式工具栏">
              <button type="button" data-n-fmt="bold" title="加粗 (Ctrl+B)"><b>B</b></button>
              <button type="button" data-n-fmt="italic" title="斜体 (Ctrl+I)"><i>I</i></button>
              <button type="button" data-n-fmt="heading" title="二级标题">H</button>
              <button type="button" data-n-fmt="code" title="代码块 / 行内代码">&lt;/&gt;</button>
              <button type="button" data-n-fmt="task" title="待办任务清单">☑</button>
              <button type="button" data-n-fmt="quote" title="引用块">❝</button>
              <button type="button" data-n-fmt="table" title="插入表格">⊞</button>
              <button type="button" data-n-fmt="link" title="插入链接 (Ctrl+K)">🔗</button>
            </div>`
          : ""
      }
      ${
        mode === "edit"
          ? `<textarea class="n14-body" data-n-body spellcheck="false" placeholder="用 Markdown 写点什么…（支持 GFM 表格、代码块与 - [ ] 任务清单）">${escapeHtml(note.body)}</textarea>`
          : mode === "split"
            ? `<div class="n14-split">
                <textarea class="n14-body" data-n-body spellcheck="false" placeholder="左侧写 Markdown，右侧实时预览…">${escapeHtml(note.body)}</textarea>
                <div class="n14-preview md-body" data-n-live-preview>${previewHtml}</div>
              </div>`
            : `<div class="n14-preview md-body" data-n-live-preview>${previewHtml}</div>`
      }
      <div class="n14-ed-foot">
        <span data-n-stats>${noteStatsText(note.body)}</span>
        <span data-n-saved>${dirty ? "正在保存…" : `已保存 · ${fmtDateTime(note.updatedAt)}`}</span>
      </div>
      <article class="n14-print-sheet" aria-hidden="true">
        <h1>${escapeHtml(titleOf(note))}</h1>
        <div class="n14-print-body">${previewHtml}</div>
      </article>`;

    // 分栏按比例同步滚动（防互锁循环）
    if (mode === "split") {
      const ta = editorEl.querySelector<HTMLTextAreaElement>("[data-n-body]");
      const pv = editorEl.querySelector<HTMLElement>("[data-n-live-preview]");
      if (ta && pv) {
        let syncing: "ta" | "pv" | null = null;
        ta.addEventListener("scroll", () => {
          if (syncing === "pv") return;
          const maxA = ta.scrollHeight - ta.clientHeight;
          const maxB = pv.scrollHeight - pv.clientHeight;
          if (maxA <= 0 || maxB <= 0) return;
          syncing = "ta";
          pv.scrollTop = (ta.scrollTop / maxA) * maxB;
          requestAnimationFrame(() => {
            if (syncing === "ta") syncing = null;
          });
        });
        pv.addEventListener("scroll", () => {
          if (syncing === "ta") return;
          const maxA = ta.scrollHeight - ta.clientHeight;
          const maxB = pv.scrollHeight - pv.clientHeight;
          if (maxA <= 0 || maxB <= 0) return;
          syncing = "pv";
          ta.scrollTop = (pv.scrollTop / maxB) * maxA;
          requestAnimationFrame(() => {
            if (syncing === "pv") syncing = null;
          });
        });
      }
    }
  };

  const paintAll = () => {
    paintFolders();
    paintList();
    paintEditor();
  };

  const save = () => {
    write(state);
    dirty = false;
    const tip = root.querySelector<HTMLElement>("[data-n-saved]");
    const note = current();
    if (tip && note) tip.textContent = `已保存 · ${fmtDateTime(note.updatedAt)}`;
  };

  const saveSoon = debounce(save, 420);

  const touch = (note: NoteDoc) => {
    note.updatedAt = Date.now();
    dirty = true;
    const tip = root.querySelector<HTMLElement>("[data-n-saved]");
    if (tip) tip.textContent = "正在保存…";
    saveSoon();
  };

  const selectNote = (id: string) => {
    state.ui.noteId = id;
    write(state);
    paintList();
    paintEditor();
  };

  const newNote = () => {
    const now = Date.now();
    const folder = state.ui.folder === "all" ? state.folders[0]?.id ?? "inbox" : state.ui.folder;
    const note: NoteDoc = {
      id: uid(),
      title: "",
      body: "",
      folder,
      tags: [],
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    state.notes.unshift(note);
    state.ui.noteId = note.id;
    state.ui.mode = "split";
    write(state);
    paintAll();
    window.setTimeout(() => root.querySelector<HTMLInputElement>("[data-n-title]")?.focus(), 30);
  };

  /* ---------------- 事件 ---------------- */

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;

    const folderBtn = t.closest<HTMLElement>("[data-n-folder]");
    if (folderBtn) {
      state.ui.folder = folderBtn.dataset.nFolder ?? "all";
      write(state);
      paintFolders();
      paintList();
      return;
    }

    if (t.closest("[data-n-folder-add]")) {
      void modal(win, {
        title: "新建文件夹",
        body: `<input class="g14-input" data-modal-input placeholder="文件夹名称" maxlength="16" />`,
        actions: [
          { label: "取消", value: "" },
          { label: "创建", value: "ok", primary: true },
        ],
      }).then((v) => {
        if (v !== "ok") return;
        const input = win.querySelector<HTMLInputElement>("[data-modal-input]");
        const name = (input?.value ?? "").trim();
        if (!name) return;
        const id = `f-${uid().slice(0, 8)}`;
        state.folders.push({ id, name: name.slice(0, 16) });
        write(state);
        paintFolders();
      });
      return;
    }

    const folderMenu = t.closest<HTMLElement>("[data-n-folder-menu]");
    if (folderMenu) {
      e.stopPropagation();
      const id = folderMenu.dataset.nFolderMenu ?? "";
      const folder = state.folders.find((f) => f.id === id);
      if (!folder) return;
      void modal(win, {
        title: folder.name,
        body: `<div class="g14-menu-list">
          <button class="g14-menu-item" data-mm="rename">重命名</button>
          <button class="g14-menu-item is-danger" data-mm="delete">删除文件夹</button>
        </div>`,
        actions: [{ label: "关闭", value: "" }],
      }).then((v) => {
        if (v === "rename") {
          void modal(win, {
            title: "重命名文件夹",
            body: `<input class="g14-input" data-modal-input value="${escapeHtml(folder.name)}" maxlength="16" />`,
            actions: [
              { label: "取消", value: "" },
              { label: "保存", value: "ok", primary: true },
            ],
          }).then((r) => {
            if (r !== "ok") return;
            const name = (win.querySelector<HTMLInputElement>("[data-modal-input]")?.value ?? "").trim();
            if (!name) return;
            folder.name = name.slice(0, 16);
            write(state);
            paintAll();
          });
        }
        if (v === "delete") {
          state.folders = state.folders.filter((f) => f.id !== id);
          for (const n of state.notes) if (n.folder === id) n.folder = "inbox";
          if (state.ui.folder === id) state.ui.folder = "all";
          write(state);
          paintAll();
          ctx.toast("文件夹已删除，里面的笔记移到收集箱");
        }
      });
      return;
    }

    const open = t.closest<HTMLElement>("[data-n-open]");
    if (open) {
      selectNote(open.dataset.nOpen ?? "");
      return;
    }

    if (t.closest("[data-n-new]")) {
      newNote();
      return;
    }

    const mode = t.closest<HTMLElement>("[data-n-mode]");
    if (mode) {
      const m = mode.dataset.nMode;
      state.ui.mode = m === "preview" || m === "split" ? m : "edit";
      write(state);
      paintEditor();
      return;
    }

    if (t.closest("[data-n-copy]")) {
      const note = current();
      if (!note) return;
      const full = `${note.title ? `# ${note.title}\n\n` : ""}${note.body}`;
      void navigator.clipboard?.writeText(full).then(
        () => ctx.toast("已复制全文到剪贴板"),
        () => ctx.toast("复制失败，请手动复制"),
      );
      return;
    }

    if (t.closest("[data-n-send]")) {
      const note = current();
      if (!note) return;
      save();
      void sendToDevice(ctx, {
        itemType: "note",
        title: note.title || "未命名笔记",
        resourceId: note.id,
        payload: {
          title: note.title,
          body: note.body,
          folder: note.folder,
          tags: note.tags,
          pinned: note.pinned,
          updatedAt: note.updatedAt,
        },
      });
      return;
    }
    if (t.closest("[data-n-pin]")) {
      const note = current();
      if (!note) return;
      note.pinned = !note.pinned;
      touch(note);
      paintList();
      paintEditor();
      return;
    }

    const exportToggle = t.closest<HTMLElement>("[data-n-export-toggle]");
    if (exportToggle) {
      e.stopPropagation();
      const menu = root.querySelector<HTMLElement>("[data-n-export-menu]");
      if (menu) {
        const nextOpen = menu.hidden;
        menu.hidden = !nextOpen;
        exportToggle.setAttribute("aria-expanded", String(nextOpen));
      }
      return;
    }

    const exportFmtBtn = t.closest<HTMLElement>("[data-n-export-fmt]");
    if (exportFmtBtn) {
      const menu = root.querySelector<HTMLElement>("[data-n-export-menu]");
      if (menu) menu.hidden = true;
      const note = current();
      if (!note) return;
      const fmt = exportFmtBtn.dataset.nExportFmt;
      const base = sanitizeFilename(note.title, note.updatedAt || note.createdAt);
      if (fmt === "md") {
        const filename = `${base}.md`;
        download(filename, serializeNoteMarkdown(note), "text/markdown;charset=utf-8");
        ctx.toast(`已导出 ${filename}`);
      } else if (fmt === "html") {
        const filename = `${base}.html`;
        download(filename, serializeNoteHtml(note), "text/html;charset=utf-8");
        ctx.toast(`已导出 ${filename}`);
      } else if (fmt === "txt") {
        const filename = `${base}.txt`;
        download(filename, markdownToPlainText(note.title, note.body), "text/plain;charset=utf-8");
        ctx.toast(`已导出 ${filename}`);
      } else if (fmt === "pdf") {
        save();
        document.body.classList.add("n14-printing");
        win.classList.add("is-printing-note");
        const cleanup = () => {
          document.body.classList.remove("n14-printing");
          win.classList.remove("is-printing-note");
          window.removeEventListener("afterprint", cleanup);
        };
        window.addEventListener("afterprint", cleanup);
        window.print();
        window.setTimeout(cleanup, 1500);
        ctx.toast("已打开打印 / 另存为 PDF 对话框");
      }
      return;
    }

    const openMenu = root.querySelector<HTMLElement>("[data-n-export-menu]:not([hidden])");
    if (openMenu && !t.closest(".n14-export-wrap")) {
      openMenu.hidden = true;
      root.querySelector<HTMLElement>("[data-n-export-toggle]")?.setAttribute("aria-expanded", "false");
    }

    if (t.closest("[data-n-export-all]")) {
      void modal(win, {
        title: `导出全部笔记（共 ${state.notes.length} 篇）`,
        body: `<p class="g14-modal-text">选择导出格式：ZIP 适合离线归档与在任意编辑器阅读，JSON 适合完整备份和后续导入恢复。</p>`,
        actions: [
          { label: "取消", value: "" },
          { label: "导出 JSON 快照 (.json)", value: "json" },
          { label: "打包导出 ZIP (.zip)", value: "zip", primary: true },
        ],
      }).then((choice) => {
        const stamp = formatYmd();
        if (choice === "zip") {
          const bytes = buildNotesZip(state.notes);
          const filename = `guandao-notes-${stamp}.zip`;
          downloadBlob(filename, new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" }));
          ctx.toast(`已导出 ${filename}（${state.notes.length} 篇）`);
        } else if (choice === "json") {
          const filename = `guandao-notes-${stamp}.json`;
          const payload = {
            kind: "guandao-notes",
            version: 1,
            exportedAt: new Date().toISOString(),
            folders: state.folders,
            notes: state.notes,
          };
          download(filename, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
          ctx.toast(`已导出 ${filename}（${state.notes.length} 篇）`);
        }
      });
      return;
    }

    if (t.closest("[data-n-import]")) {
      root.querySelector<HTMLInputElement>("[data-n-import-input]")?.click();
      return;
    }

    if (t.closest("[data-n-delete]")) {
      const note = current();
      if (!note) return;
      void modal(win, {
        title: "删除这篇笔记？",
        body: `<p class="g14-modal-text">「${escapeHtml(titleOf(note))}」将被移除，不能撤销。</p>`,
        actions: [
          { label: "取消", value: "" },
          { label: "删除", value: "ok", danger: true, primary: true },
        ],
      }).then((v) => {
        if (v !== "ok") return;
        state.notes = state.notes.filter((n) => n.id !== note.id);
        state.ui.noteId = state.notes[0]?.id ?? "";
        write(state);
        paintAll();
      });
      return;
    }

    const fmtBtn = t.closest<HTMLElement>("[data-n-fmt]");
    if (fmtBtn) {
      const ta = root.querySelector<HTMLTextAreaElement>("[data-n-body]");
      if (ta && fmtBtn.dataset.nFmt) applyMarkdownFormat(ta, fmtBtn.dataset.nFmt as MdFormatAction);
      return;
    }

    const untag = t.closest<HTMLElement>("[data-n-untag]");
    if (untag) {
      const note = current();
      if (!note) return;
      note.tags = note.tags.filter((x) => x !== untag.dataset.nUntag);
      touch(note);
      paintEditor();
    }
  });

  // 预览区任务清单复选框点击 → 同步回写原 Markdown 文本并触发自动保存
  root.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (!t.matches("[data-md-task-line]")) return;
    const note = current();
    if (!note) return;
    const lineIdx = Number((t as HTMLInputElement).dataset.mdTaskLine);
    if (!Number.isInteger(lineIdx)) return;
    const updated = toggleMarkdownTask(note.body, lineIdx);
    if (updated === note.body) return;
    note.body = updated;
    touch(note);
    const ta = root.querySelector<HTMLTextAreaElement>("[data-n-body]");
    if (ta) ta.value = note.body;
    const live = root.querySelector<HTMLElement>("[data-n-live-preview]");
    if (live) live.innerHTML = renderMarkdown(note.body) || "<p class='n14-blank'>这篇笔记还没有内容。</p>";
    const stats = root.querySelector<HTMLElement>("[data-n-stats]");
    if (stats) stats.textContent = noteStatsText(note.body);
  });

  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (t === searchEl) {
      query = searchEl?.value ?? "";
      paintList();
      return;
    }
    const note = current();
    if (!note) return;
    if (t.matches("[data-n-title]")) {
      note.title = (t as HTMLInputElement).value;
      touch(note);
      return;
    }
    if (t.matches("[data-n-body]")) {
      note.body = (t as HTMLTextAreaElement).value;
      touch(note);
      const stats = root.querySelector<HTMLElement>("[data-n-stats]");
      if (stats) stats.textContent = noteStatsText(note.body);
      const live = root.querySelector<HTMLElement>("[data-n-live-preview]");
      if (live) live.innerHTML = renderMarkdown(note.body) || "<p class='n14-blank'>这篇笔记还没有内容。</p>";
      return;
    }
  });

  root.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-n-taginput]") && e.key === "Enter") {
      e.preventDefault();
      const input = t as HTMLInputElement;
      const value = input.value.trim().replace(/[,，]/g, "");
      if (!value) return;
      const note = current();
      if (!note) return;
      if (!note.tags.includes(value)) note.tags.push(value.slice(0, 16));
      input.value = "";
      touch(note);
      paintEditor();
      return;
    }
    if (t.matches("[data-n-body]")) {
      const ta = t as HTMLTextAreaElement;
      if (e.key === "Tab") {
        e.preventDefault();
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? start;
        const val = ta.value;
        if (e.shiftKey) {
          const lineStart = val.lastIndexOf("\n", start - 1) + 1;
          if (val.slice(lineStart, lineStart + 2) === "  ") {
            ta.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
            ta.setSelectionRange(Math.max(lineStart, start - 2), Math.max(lineStart, end - 2));
            ta.dispatchEvent(new Event("input", { bubbles: true }));
          }
        } else {
          ta.value = val.slice(0, start) + "  " + val.slice(end);
          ta.setSelectionRange(start + 2, start + 2);
          ta.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === "s") {
          e.preventDefault();
          save();
          ctx.toast("已保存");
        } else if (k === "b") {
          e.preventDefault();
          applyMarkdownFormat(ta, "bold");
        } else if (k === "i") {
          e.preventDefault();
          applyMarkdownFormat(ta, "italic");
        } else if (k === "k") {
          e.preventDefault();
          applyMarkdownFormat(ta, "link");
        }
      }
    }
  });

  const importFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    let mdCount = 0;
    const folder = state.ui.folder === "all" ? state.folders[0]?.id ?? "inbox" : state.ui.folder;

    for (const file of list) {
      const name = file.name || "note.md";
      const text = await file.text().catch(() => "");
      if (/\.json$/i.test(name)) {
        const parsed = parseNotesBackupJson(text);
        if (!parsed || !parsed.notes.length) {
          ctx.toast(`「${name}」不是有效的 Guandao Notes 备份文件`);
          continue;
        }
        const mode = await modal(win, {
          title: `导入 JSON 备份（${parsed.notes.length} 篇笔记）`,
          body: `<p class="g14-modal-text">请选择导入方式：「合并去重」会保留现有笔记并跳过重复项；「覆盖全部」将用备份替换当前全部笔记。</p>`,
          actions: [
            { label: "取消", value: "" },
            { label: "覆盖全部", value: "replace", danger: true },
            { label: "合并去重", value: "merge", primary: true },
          ],
        });
        if (mode === "merge" || mode === "replace") {
          const res = applyNotesBackup(state, parsed, mode);
          state = res.next;
          write(state);
          paintAll();
          ctx.toast(mode === "merge" ? `已合并导入 ${res.added} 篇笔记（共 ${res.total} 篇）` : `已恢复 ${res.total} 篇笔记`);
        }
        continue;
      }

      if (/\.(md|markdown|txt)$/i.test(name)) {
        const parsed = parseImportedMarkdown(name, text);
        const now = Date.now();
        const created: NoteDoc = {
          id: uid(),
          title: parsed.title,
          body: parsed.body,
          folder,
          tags: parsed.tags,
          pinned: false,
          createdAt: now,
          updatedAt: now,
        };
        state.notes.unshift(created);
        state.ui.noteId = created.id;
        mdCount += 1;
      } else {
        ctx.toast(`暂不支持导入「${name}」（支持 .md / .txt / .json）`);
      }
    }

    if (mdCount > 0) {
      write(state);
      paintAll();
      ctx.toast(`已导入 ${mdCount} 篇笔记`);
    }
  };

  const importInput = root.querySelector<HTMLInputElement>("[data-n-import-input]");
  importInput?.addEventListener("change", () => {
    if (importInput.files?.length) {
      void importFiles(importInput.files);
      importInput.value = "";
    }
  });

  const dropMask = root.querySelector<HTMLElement>("[data-n-dropmask]");
  let dragDepth = 0;
  root.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth += 1;
    if (dropMask) dropMask.hidden = false;
  });
  root.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  root.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && dropMask) dropMask.hidden = true;
  });
  root.addEventListener("drop", (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragDepth = 0;
    if (dropMask) dropMask.hidden = true;
    void importFiles(e.dataTransfer.files);
  });

  // 2.0：云同步把远端变更写进同一个 KEY 后会发这个事件，
  // 已打开的编辑窗口立刻重读并重绘，不需要用户手动刷新。
  const onSync = () => {
    state = read();
    paintAll();
  };
  window.addEventListener("guandao:notes-sync", onSync);

  // 关窗前把未落盘的改动写掉
  win.addEventListener("guandao:before-close", () => save());

  paintAll();
  return () => {
    window.removeEventListener("guandao:notes-sync", onSync);
    save();
  };
};

/* ---------------------------------------------------------------------------
   1.8：给移动端 / 接力使用的稳定数据接口。
   与桌面 Notes 共用同一个 localStorage 键，不产生第二套笔记模型。
--------------------------------------------------------------------------- */

export const notesStore = {
  list: (): NoteDoc[] => sortNotes(read().notes.slice()),
  get: (id: string): NoteDoc | null => read().notes.find((note) => note.id === id) ?? null,
  folders: () => read().folders.slice(),
  select: (id: string): boolean => {
    const st = read();
    if (!st.notes.some((note) => note.id === id)) return false;
    st.ui.noteId = id;
    write(st);
    return true;
  },
  create: (patch: Partial<NoteDoc> = {}): NoteDoc => {
    const st = read();
    const now = Date.now();
    const note: NoteDoc = {
      id: uid(),
      title: String(patch.title ?? "").slice(0, 80),
      body: String(patch.body ?? "").slice(0, 200_000),
      folder: patch.folder || "inbox",
      tags: Array.isArray(patch.tags) ? patch.tags.slice(0, 8) : [],
      pinned: Boolean(patch.pinned),
      createdAt: now,
      updatedAt: now,
    };
    st.notes.push(note);
    st.ui.noteId = note.id;
    write(st);
    return note;
  },
  update: (id: string, patch: Partial<NoteDoc>): NoteDoc | null => {
    const st = read();
    const note = st.notes.find((item) => item.id === id);
    if (!note) return null;
    if (patch.title !== undefined) note.title = String(patch.title).slice(0, 80);
    if (patch.body !== undefined) note.body = String(patch.body).slice(0, 200_000);
    if (patch.folder !== undefined) note.folder = patch.folder;
    if (patch.tags !== undefined) note.tags = patch.tags.slice(0, 8);
    if (patch.pinned !== undefined) note.pinned = Boolean(patch.pinned);
    note.updatedAt = Date.now();
    write(st);
    return note;
  },
  remove: (id: string): boolean => {
    const st = read();
    const before = st.notes.length;
    st.notes = st.notes.filter((note) => note.id !== id);
    if (st.notes.length === before) return false;
    if (st.ui.noteId === id) st.ui.noteId = st.notes[0]?.id ?? "";
    write(st);
    // 2.0：删除留墓碑，云同步才能把删除传播到其他设备
    recordTombstone("notes", id);
    return true;
  },

  /* ---------------- 2.0 云同步接口 ---------------- */

  /** 同步引擎读取的本地快照（含墓碑由 provider 负责拼接） */
  syncItems: (): Array<{ id: string; updatedAt: number; payload: NoteDoc }> =>
    read().notes.map((note) => ({ id: note.id, updatedAt: note.updatedAt || note.createdAt, payload: note })),

  /**
   * 应用远端变更：按 id upsert，墓碑则移除。
   * 走模块自己的 write()，保证本标签页后续读取立刻看到新数据。
   */
  applySync: (
    items: Array<{ id: string; updatedAt: number; deleted: boolean; payload?: NoteDoc | null }>,
  ): { applied: number; removed: number } => {
    const st = read();
    let applied = 0;
    let removed = 0;
    for (const item of items) {
      if (item.deleted) {
        const before = st.notes.length;
        st.notes = st.notes.filter((note) => note.id !== item.id);
        if (st.notes.length !== before) removed += 1;
        continue;
      }
      const incoming = item.payload;
      if (!incoming || typeof incoming !== "object") continue;
      const index = st.notes.findIndex((note) => note.id === item.id);
      const merged: NoteDoc = {
        id: item.id,
        title: String(incoming.title ?? "").slice(0, 80),
        body: String(incoming.body ?? "").slice(0, 200_000),
        folder: String(incoming.folder ?? "inbox"),
        tags: Array.isArray(incoming.tags) ? incoming.tags.slice(0, 8) : [],
        pinned: Boolean(incoming.pinned),
        createdAt: Number(incoming.createdAt) || item.updatedAt,
        updatedAt: Number(incoming.updatedAt) || item.updatedAt,
      };
      if (index >= 0) st.notes[index] = merged;
      else st.notes.push(merged);
      applied += 1;
    }
    if (st.ui.noteId && !st.notes.some((note) => note.id === st.ui.noteId)) {
      st.ui.noteId = st.notes[0]?.id ?? "";
    }
    write(st);
    if (applied || removed) {
      try {
        window.dispatchEvent(new CustomEvent("guandao:notes-sync"));
      } catch {
        /* 忽略 */
      }
    }
    return { applied, removed };
  },
};
