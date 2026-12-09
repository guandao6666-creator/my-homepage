/**
 * Guandao Notes · 本地导出与导入引擎（零外部依赖）
 *
 * 能力：
 *   - 安全文件名清洗（过滤非法路径字符，空标题回退 untitled-YYYYMMDD）
 *   - 单篇导出：带 YAML Frontmatter 的 .md / 独立离线 .html / 纯文本 .txt
 *   - 批量导出：标准 PKZIP（UTF-8 文件名 + CRC32）的 .zip / 完整 .json 快照
 *   - 本地导入：解析 .md / .txt（自动剥离并读取 YAML Frontmatter）与 .json 备份合并/覆盖
 */

import { escapeHtml, renderMarkdown, uid } from "../core";
import { normalizeNotes } from "./notes-model";
import type { NoteDoc, NoteState } from "./notes";

const ILLEGAL_FILENAME_RE = /[\\/:*?"<>|\u0000-\u001f\u007f]+/g;

export function formatYmd(ms = Date.now()): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/** 清洗文件名：移除非法字符与首尾点/空白；空结果回退 untitled-YYYYMMDD */
export function sanitizeFilename(raw: string, nowMs = Date.now()): string {
  const cleaned = String(raw ?? "")
    .replace(ILLEGAL_FILENAME_RE, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80);
  return cleaned || `untitled-${formatYmd(nowMs)}`;
}

const yamlQuote = (value: string): string => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ")}"`;

/** 序列化单篇笔记为带规范 YAML Frontmatter 的 Markdown 文本 */
export function serializeNoteMarkdown(note: Pick<NoteDoc, "title" | "body" | "tags" | "createdAt" | "updatedAt">): string {
  const createdIso = new Date(note.createdAt || Date.now()).toISOString();
  const updatedIso = new Date(note.updatedAt || Date.now()).toISOString();
  const tagsLine =
    note.tags && note.tags.length
      ? `[${note.tags.map((t) => yamlQuote(String(t))).join(", ")}]`
      : "[]";
  const frontmatter = [
    "---",
    `title: ${yamlQuote(note.title || "")}`,
    `createdAt: ${yamlQuote(createdIso)}`,
    `updatedAt: ${yamlQuote(updatedIso)}`,
    `tags: ${tagsLine}`,
    "---",
    "",
  ].join("\n");
  return `${frontmatter}${note.body ?? ""}`;
}

/** 将 Markdown 转为可读纯文本 */
export function markdownToPlainText(title: string, body: string): string {
  const clean = String(body ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/```[A-Za-z0-9_+#.-]*\n([\s\S]*?)```/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-*+]\s+\[([ xX])\]\s*/gm, (_m, mark: string) => (mark.toLowerCase() === "x" ? "[已完成] " : "[待办] "))
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/(\*\*|__|~~|\*|_)/g, "")
    .replace(/`([^`]+)`/g, "$1");
  return title.trim() ? `${title.trim()}\n${"=".repeat(Math.min(40, title.trim().length * 2))}\n\n${clean}` : clean;
}

/** 封装为独立离线 HTML（自适应系统暗色/亮色，含完整毛玻璃风排版样式） */
export function serializeNoteHtml(note: Pick<NoteDoc, "title" | "body" | "tags" | "createdAt" | "updatedAt">): string {
  const title = note.title?.trim() || "未命名笔记";
  const rendered = renderMarkdown(note.body || "") || "<p><em>（空白笔记）</em></p>";
  const tagsHtml = note.tags?.length
    ? `<div class="tags">${note.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join("")}</div>`
    : "";
  const updated = new Date(note.updatedAt || Date.now()).toLocaleString("zh-CN");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · Guandao Notes</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg: #0c101b;
      --card: rgba(22, 26, 39, 0.86);
      --fg: #eef1f7;
      --dim: rgba(238, 241, 247, 0.76);
      --faint: rgba(238, 241, 247, 0.45);
      --line: rgba(255, 255, 255, 0.12);
      --accent: #6f8cff;
      --code-bg: rgba(8, 11, 18, 0.65);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f4f6fb;
        --card: #ffffff;
        --fg: #181c28;
        --dim: rgba(24, 28, 40, 0.78);
        --faint: rgba(24, 28, 40, 0.48);
        --line: rgba(24, 28, 40, 0.12);
        --accent: #4c6ef5;
        --code-bg: #f0f3f9;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 16px 56px;
      background: var(--bg);
      color: var(--fg);
      font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.82;
    }
    main {
      max-width: 780px;
      margin: 0 auto;
      padding: 32px 34px;
      border-radius: 18px;
      background: var(--card);
      border: 1px solid var(--line);
      box-shadow: 0 24px 60px -24px rgba(0, 0, 0, 0.45);
    }
    header { margin-bottom: 22px; padding-bottom: 16px; border-bottom: 1px solid var(--line); }
    header h1 { margin: 0 0 8px; font-size: 26px; line-height: 1.3; }
    .meta { font-size: 12px; color: var(--faint); }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
    .tags span { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); color: var(--accent); }
    article h3 { font-size: 20px; margin: 20px 0 8px; padding-bottom: 5px; border-bottom: 1px solid var(--line); }
    article h4 { font-size: 17px; margin: 16px 0 6px; }
    article h5 { font-size: 15px; margin: 14px 0 6px; }
    article p, article ul, article ol { color: var(--dim); }
    article code { padding: 1px 5px; border-radius: 5px; background: var(--code-bg); font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.88em; }
    article .md-code-block { margin: 12px 0; border-radius: 10px; background: var(--code-bg); border: 1px solid var(--line); overflow: hidden; }
    article .md-code-lang { display: block; padding: 4px 12px; border-bottom: 1px solid var(--line); font-size: 10px; text-transform: uppercase; color: var(--faint); }
    article pre { margin: 0; padding: 12px 14px; overflow-x: auto; line-height: 1.6; }
    article pre code { background: transparent; padding: 0; }
    .md-tok-kw { color: #b794f6; } .md-tok-str { color: #52c997; } .md-tok-num { color: #f0b44c; } .md-tok-lit { color: #5aa9f5; } .md-tok-com { color: var(--faint); font-style: italic; }
    article .md-table-wrap { margin: 12px 0; overflow-x: auto; border-radius: 10px; border: 1px solid var(--line); }
    article table { width: 100%; border-collapse: collapse; font-size: 13px; }
    article th, article td { padding: 8px 12px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); }
    article th:last-child, article td:last-child { border-right: 0; }
    article tr:last-child td { border-bottom: 0; }
    article blockquote { margin: 10px 0; padding: 6px 14px; border-left: 3px solid var(--accent); background: rgba(111, 140, 255, 0.08); border-radius: 0 8px 8px 0; }
    article .md-task-list { list-style: none; padding-left: 2px; }
    article .md-task.is-done span { text-decoration: line-through; opacity: 0.55; }
    article a { color: var(--accent); }
    @media print { body { background: #fff; padding: 0; } main { box-shadow: none; border: 0; max-width: 100%; padding: 0; } }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">由 Guandao Notes 导出 · 更新于 ${escapeHtml(updated)}</div>
      ${tagsHtml}
    </header>
    <article>${rendered}</article>
  </main>
</body>
</html>`;
}

/* ============================================================
   零依赖标准 PKZIP（Store 模式 + UTF-8 文件名标记 + CRC32）
   ============================================================ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  content: string;
}

/** 打包多个文本文件为标准 UTF-8 ZIP 字节数组（兼容 Windows/macOS/Linux 解压） */
export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes = enc.encode(entry.content);
    const sum = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: Store (0)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, sum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory header signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

/** 将全部笔记打包为不重名的 .md 文件 ZIP 归档 */
export function buildNotesZip(notes: NoteDoc[]): Uint8Array {
  const used = new Map<string, number>();
  const entries: ZipEntryInput[] = notes.map((note) => {
    const base = sanitizeFilename(note.title, note.updatedAt || note.createdAt);
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    const filename = seen === 0 ? `${base}.md` : `${base}-${seen + 1}.md`;
    return { name: filename, content: serializeNoteMarkdown(note) };
  });
  return buildZipArchive(entries);
}

/* ============================================================
   导入解析（.md / .txt + .json 备份）
   ============================================================ */

/** 解析导入的 Markdown/TXT，自动读取 YAML Frontmatter 中的 title / tags */
export function parseImportedMarkdown(filename: string, rawText: string): { title: string; body: string; tags: string[] } {
  const fallbackTitle = filename.replace(/\.(md|markdown|txt)$/i, "").trim().slice(0, 80) || "导入笔记";
  const text = String(rawText ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!fm) {
    return { title: fallbackTitle, body: text, tags: ["导入"] };
  }
  const block = fm[1];
  const body = text.slice(fm[0].length);
  let title = fallbackTitle;
  const tags: string[] = [];

  const titleMatch = /^title:\s*(.+)$/m.exec(block);
  if (titleMatch) {
    const cleaned = titleMatch[1].trim().replace(/^["']|["']$/g, "").trim();
    if (cleaned) title = cleaned.slice(0, 80);
  }
  const tagsMatch = /^tags:\s*\[([^\]]*)\]/m.exec(block);
  if (tagsMatch && tagsMatch[1].trim()) {
    for (const part of tagsMatch[1].split(",")) {
      const t = part.trim().replace(/^["']|["']$/g, "").trim();
      if (t) tags.push(t.slice(0, 16));
    }
  }
  return { title, body, tags: tags.length ? tags : ["导入"] };
}

/** 解析 Guandao Notes JSON 备份（兼容历史与 2.5 快照格式） */
export function parseNotesBackupJson(rawJson: string): { notes: NoteDoc[]; folders: Array<{ id: string; name: string }> } | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      kind?: string;
      notes?: unknown[];
      folders?: Array<{ id?: unknown; name?: unknown }>;
    };
    if (!parsed || !Array.isArray(parsed.notes)) return null;
    const now = Date.now();
    const mapped = parsed.notes
      .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
      .map((n) => ({
        id: typeof n.id === "string" && n.id ? n.id : uid(),
        title: typeof n.title === "string" ? n.title : "",
        body: typeof n.body === "string" ? n.body : "",
        folder: typeof n.folder === "string" && n.folder ? n.folder : "inbox",
        tags: Array.isArray(n.tags) ? n.tags : [],
        pinned: Boolean(n.pinned),
        createdAt: Number(n.createdAt) || now,
        updatedAt: Number(n.updatedAt) || now,
      }));
    const notes = normalizeNotes(mapped);
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter((f) => f && typeof f.id === "string" && typeof f.name === "string")
          .map((f) => ({ id: String(f.id), name: String(f.name).slice(0, 16) }))
      : [];
    return { notes, folders };
  } catch {
    return null;
  }
}

/** 将导入的备份合并（按 id 或标题+正文去重）或覆盖到当前状态 */
export function applyNotesBackup(
  current: NoteState,
  backup: { notes: NoteDoc[]; folders: Array<{ id: string; name: string }> },
  mode: "merge" | "replace",
): { next: NoteState; added: number; total: number } {
  if (mode === "replace") {
    const folders = backup.folders.length ? backup.folders : current.folders;
    const next: NoteState = {
      v: 1,
      folders,
      notes: backup.notes.slice(),
      ui: { folder: "all", noteId: backup.notes[0]?.id ?? "", mode: current.ui.mode },
    };
    return { next, added: backup.notes.length, total: next.notes.length };
  }

  const folderMap = new Map(current.folders.map((f) => [f.id, f]));
  for (const f of backup.folders) {
    if (!folderMap.has(f.id)) folderMap.set(f.id, f);
  }
  const existingIds = new Set(current.notes.map((n) => n.id));
  const existingSig = new Set(current.notes.map((n) => `${n.title}\u0000${n.body}`));
  const merged = current.notes.slice();
  let added = 0;
  for (const note of backup.notes) {
    const sig = `${note.title}\u0000${note.body}`;
    if (existingIds.has(note.id) || existingSig.has(sig)) continue;
    const copy: NoteDoc = { ...note, id: existingIds.has(note.id) ? uid() : note.id };
    merged.unshift(copy);
    existingIds.add(copy.id);
    existingSig.add(sig);
    added += 1;
  }
  const next: NoteState = {
    v: 1,
    folders: Array.from(folderMap.values()),
    notes: merged,
    ui: { ...current.ui, noteId: merged[0]?.id ?? current.ui.noteId },
  };
  return { next, added, total: next.notes.length };
}

/** 触发二进制 Blob 下载 */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
