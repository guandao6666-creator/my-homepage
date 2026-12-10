/**
 * Guandao OS 1.6 · Guandao Notes 跨应用写入桥接
 *
 * 允许社区实用百宝箱、表格工坊、财务计算器等应用一键将实用内容保存为
 * 一篇标准 Markdown 笔记写入 `guandao.os14.notes.v1`（收集箱文件夹），
 * 不覆盖任何已有笔记，并派发 `guandao:notes-updated` 事件。
 */

import { ls, uid } from "../os14/core";
import { normalizeNotes, type NormalizedNote } from "../os14/apps/notes-model";

export const NOTES_STORAGE_KEY = "guandao.os14.notes.v1";

type StoredNoteState = {
  v: 1;
  folders: Array<{ id: string; name: string }>;
  notes: NormalizedNote[];
  ui: { folder: string; noteId: string; mode: "edit" | "preview" | "split" };
};

export interface SaveToNotesInput {
  title: string;
  body: string;
  tags?: string[];
  folder?: string;
}

export function saveMarkdownToNotes(input: SaveToNotesInput): NormalizedNote {
  const now = Date.now();
  const title = String(input.title || "未命名笔记").trim().slice(0, 100) || "未命名笔记";
  const body = String(input.body || "").trim();
  const folder = String(input.folder || "inbox").trim() || "inbox";
  const tags = Array.isArray(input.tags)
    ? Array.from(new Set(input.tags.map((t) => String(t || "").trim()).filter(Boolean))).slice(0, 6)
    : [];

  const existing = ls.get<Partial<StoredNoteState> | null>(NOTES_STORAGE_KEY, null);
  const folders =
    Array.isArray(existing?.folders) && existing.folders.length
      ? existing.folders
      : [
          { id: "inbox", name: "收集箱" },
          { id: "study", name: "学习" },
          { id: "life", name: "生活" },
        ];
  const notes = normalizeNotes(existing?.notes);

  const created: NormalizedNote = {
    id: uid(),
    title,
    body: body.startsWith("#") ? body : `# ${title}\n\n${body}`,
    folder,
    tags,
    pinned: false,
    createdAt: now,
    updatedAt: now,
  };

  const nextState: StoredNoteState = {
    v: 1,
    folders,
    notes: [created, ...notes],
    ui: {
      folder: "all",
      noteId: created.id,
      mode: existing?.ui?.mode === "edit" || existing?.ui?.mode === "preview" ? existing.ui.mode : "split",
    },
  };

  ls.set(NOTES_STORAGE_KEY, nextState);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("guandao:notes-updated", { detail: { noteId: created.id } }));
  }
  return created;
}
