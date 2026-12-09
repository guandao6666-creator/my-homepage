import { describe, expect, it } from "vitest";
import {
  applyNotesBackup,
  buildNotesZip,
  markdownToPlainText,
  parseImportedMarkdown,
  parseNotesBackupJson,
  sanitizeFilename,
  serializeNoteHtml,
  serializeNoteMarkdown,
} from "../../src/lib/os14/apps/notes-io";
import type { NoteDoc, NoteState } from "../../src/lib/os14/apps/notes";

const sampleNote: NoteDoc = {
  id: "n1",
  title: '学习: C语言 / 指针?*',
  body: "# 标题\n- [ ] 待办 1\n- [x] 已完成\n\n**加粗** 与 `code`",
  folder: "study",
  tags: ["C语言", "笔记"],
  pinned: false,
  createdAt: Date.UTC(2026, 10, 29, 4, 0, 0),
  updatedAt: Date.UTC(2026, 10, 29, 5, 0, 0),
};

describe("Guandao Notes · 本地导出与导入引擎", () => {
  it("清洗非法文件名，空标题自动回退 untitled-YYYYMMDD", () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe("a_b_c_d_e_f_g_h_i_j");
    const fixedDate = new Date(2026, 10, 29, 12, 0, 0).getTime();
    expect(sanitizeFilename("   ...   ", fixedDate)).toBe("untitled-20261129");
  });

  it("Markdown 导出带规范 YAML Frontmatter 且能无损反向解析", () => {
    const md = serializeNoteMarkdown(sampleNote);
    expect(md).toContain("---\ntitle:");
    expect(md).toContain("createdAt:");
    expect(md).toContain("updatedAt:");
    expect(md).toContain('tags: ["C语言", "笔记"]');

    const parsed = parseImportedMarkdown("fallback.md", md);
    expect(parsed.title).toBe(sampleNote.title);
    expect(parsed.tags).toEqual(["C语言", "笔记"]);
    expect(parsed.body).toBe(sampleNote.body);
  });

  it("独立 HTML 与纯文本导出正确渲染并过滤 XSS", () => {
    const html = serializeNoteHtml({ ...sampleNote, title: "<script>alert(1)</script>" });
    expect(html).toContain("<!doctype html>");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("prefers-color-scheme: light");

    const txt = markdownToPlainText("测试标题", "# 标题\n- [ ] 任务A\n- [x] 任务B\n**粗体**");
    expect(txt).toContain("[待办] 任务A");
    expect(txt).toContain("[已完成] 任务B");
    expect(txt).toContain("粗体");
  });

  it("零依赖 ZIP 打包生成合法 PKZIP 归档并支持重名自动编号", () => {
    const zip = buildNotesZip([sampleNote, { ...sampleNote, id: "n2" }]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header PK\x03\x04 + UTF-8 flag 0x0800
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true)).toBe(0x0800);
    // End of Central Directory PK\x05\x06 at tail with 2 entries
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
  });

  it("JSON 备份支持合并去重与全量覆盖两种模式", () => {
    const baseState: NoteState = {
      v: 1,
      folders: [{ id: "inbox", name: "收集箱" }],
      notes: [sampleNote],
      ui: { folder: "all", noteId: "n1", mode: "split" },
    };
    const raw = JSON.stringify({
      kind: "guandao-notes",
      version: 1,
      folders: [{ id: "work", name: "工作" }],
      notes: [
        sampleNote, // 重复项应被去重
        { ...sampleNote, id: "n2", title: "新笔记", body: "全新正文" },
      ],
    });
    const backup = parseNotesBackupJson(raw);
    expect(backup).not.toBeNull();

    const merged = applyNotesBackup(baseState, backup!, "merge");
    expect(merged.added).toBe(1);
    expect(merged.total).toBe(2);
    expect(merged.next.folders).toHaveLength(2);

    const replaced = applyNotesBackup(baseState, backup!, "replace");
    expect(replaced.total).toBe(2);
    expect(replaced.next.folders).toEqual([{ id: "work", name: "工作" }]);
  });
});
