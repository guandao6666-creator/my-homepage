/**
 * Guandao OS 1.9 · 极光离线 SQL 与多表查询演练场（Aurora SQL Query Workbench）
 *
 * 100% 浏览器本地离线运行，零外部依赖、零 HTML/URL 安全汇：
 * - 左侧 Schema 表结构树（支持点击预览表、导入本地 CSV/JSON 直接建表查询）
 * - 右侧 SQL 编辑器（Ctrl+Enter 运行）+ 执行计划 EXPLAIN + 常用实战 SQL 示例
 * - 完整支持 INNER/LEFT JOIN、WHERE、GROUP BY、HAVING、ORDER BY、LIMIT、CREATE/INSERT/UPDATE/DELETE
 * - 查询结果支持导出 CSV / JSON 或一键存为 Markdown 表格到 Guandao Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import { parseDataset } from "../os37/data-engine";
import {
  explainSqlPlan,
  InMemorySqlDb,
  SQL_PRESET_DBS,
  type SqlResult,
} from "./sql-engine";

function h<K extends keyof HTMLElementTagNameMap>(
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

export function renderSqlLabStudio(): string {
  return `<div data-sqllab-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initSqlLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-sqllab-root]");
  if (!root) return;
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  let db = new InMemorySqlDb();
  let presetIdx = 0;
  let sqlText = SQL_PRESET_DBS[0].queries[0].sql;
  let lastResult: SqlResult | null = null;
  let lastError = "";
  let showExplain = false;

  function loadPreset(idx: number) {
    presetIdx = idx;
    const preset = SQL_PRESET_DBS[idx];
    db = new InMemorySqlDb();
    for (const t of preset.tables) db.loadTable(t.name, t.columns, t.rows);
    sqlText = preset.queries[0]?.sql || "SELECT 1;";
    runSql();
  }

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const btnCss =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const primaryCss =
    "padding:5px 13px;border-radius:8px;border:0;background:linear-gradient(135deg,#10b981,#0ea5e9);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";

  // Top bar
  const topBar = h("div");
  topBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;";

  const leftTools = h("div");
  leftTools.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
  const dbSel = h("select");
  dbSel.style.cssText =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
  SQL_PRESET_DBS.forEach((p, i) => dbSel.append(h("option", { value: String(i) }, p.label)));
  dbSel.addEventListener("change", () => {
    loadPreset(Number(dbSel.value) || 0);
    render();
  });

  const fileInput = h("input", { type: "file", accept: ".csv,.tsv,.json" });
  fileInput.style.display = "none";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const parsed = parseDataset(await f.text(), "auto");
      const safeName =
        f.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9_]/g, "_")
          .replace(/^(\d)/, "t_$1") || "imported";
      db.loadTable(safeName, parsed.columns, parsed.rows);
      sqlText = `SELECT * FROM ${safeName} LIMIT 50;`;
      toast(`已导入表 ${safeName}（${parsed.rows.length} 行）`);
      runSql();
      render();
    } catch (err) {
      toast(`导入失败：${err instanceof Error ? err.message : "格式不支持"}`);
    }
    fileInput.value = "";
  });

  const importBtn = h("button", { type: "button" }, "📂 导入 CSV/JSON 为表");
  importBtn.style.cssText = btnCss;
  importBtn.addEventListener("click", () => fileInput.click());

  const explainBtn = h("button", { type: "button" }, "🔍 执行计划");
  explainBtn.style.cssText = btnCss;
  explainBtn.addEventListener("click", () => {
    showExplain = !showExplain;
    render();
  });

  const runBtn = h("button", { type: "button" }, "▶ 运行 SQL (Ctrl+Enter)");
  runBtn.style.cssText = primaryCss;
  runBtn.addEventListener("click", () => {
    runSql();
    render();
  });

  leftTools.append(dbSel, importBtn, explainBtn, runBtn, fileInput);

  const rightTools = h("div");
  rightTools.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const csvBtn = h("button", { type: "button" }, "⬇ CSV");
  csvBtn.style.cssText = btnCss;
  csvBtn.addEventListener("click", () => {
    if (!lastResult || !lastResult.columns.length) {
      toast("当前没有可导出的查询结果");
      return;
    }
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      lastResult.columns.map(esc).join(","),
      ...lastResult.rows.map((r) => lastResult!.columns.map((c) => esc(r[c])).join(",")),
    ];
    downloadBlob(
      `sql-result-${Date.now()}.csv`,
      new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    );
    toast("已导出结果 CSV");
  });

  const notesBtn = h("button", { type: "button" }, "📝 结果存 Notes");
  notesBtn.style.cssText =
    "padding:5px 9px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  notesBtn.addEventListener("click", () => {
    if (!lastResult) return;
    const cols = lastResult.columns;
    const mdLines = [
      "# 🗄️ SQL 查询记录",
      "",
      "```sql",
      sqlText.trim(),
      "```",
      "",
      cols.length
        ? [
            `| ${cols.join(" | ")} |`,
            `| ${cols.map(() => "---").join(" | ")} |`,
            ...lastResult.rows.slice(0, 50).map((r) => `| ${cols.map((c) => String(r[c] ?? "NULL")).join(" | ")} |`),
          ].join("\n")
        : lastResult.message,
    ];
    saveMarkdownToNotes({
      title: `SQL 查询：${SQL_PRESET_DBS[presetIdx]?.label || "自定义"}`,
      body: mdLines.join("\n"),
      tags: ["SQL", "数据分析"],
    });
    toast("查询语句与结果已存入 Guandao Notes");
  });

  rightTools.append(csvBtn, notesBtn);
  topBar.append(leftTools, rightTools);

  // Main layout: left schema sidebar + right editor & results
  const main = h("div");
  main.style.cssText = "display:grid;grid-template-columns:210px 1fr;gap:10px;flex:1;min-height:0;";

  const schemaPane = h("div");
  schemaPane.style.cssText =
    "overflow:auto;padding:10px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:8px;";

  const workPane = h("div");
  workPane.style.cssText = "display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0;";

  const queryChips = h("div");
  queryChips.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";

  const editor = h("textarea", { spellcheck: "false", rows: "6" });
  editor.style.cssText =
    "width:100%;box-sizing:border-box;padding:10px;border-radius:11px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.38);color:inherit;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical;outline:none;";
  editor.addEventListener("input", () => {
    sqlText = editor.value;
  });
  editor.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runSql();
      render();
    }
  });

  const statusLine = h("div");
  statusLine.style.cssText = "font-size:11.5px;opacity:.85;";

  const explainBox = h("div");
  explainBox.style.cssText =
    "padding:8px 10px;border-radius:10px;background:rgba(99,102,241,.16);border:1px solid rgba(99,102,241,.35);font-size:11.5px;display:none;";

  const resultWrap = h("div");
  resultWrap.style.cssText =
    "flex:1;min-height:0;overflow:auto;border-radius:11px;border:1px solid rgba(148,163,184,.22);background:rgba(15,23,42,.22);";

  workPane.append(queryChips, editor, statusLine, explainBox, resultWrap);
  main.append(schemaPane, workPane);
  shell.append(topBar, main);
  root.append(shell);

  function runSql() {
    lastError = "";
    try {
      lastResult = db.execute(sqlText);
    } catch (err) {
      lastResult = null;
      lastError = err instanceof Error ? err.message : "SQL 执行失败";
    }
  }

  function render() {
    editor.value = sqlText;

    // Schema sidebar
    schemaPane.replaceChildren(h("strong", undefined, "🗂️ 当前数据表"));
    for (const tbl of db.listTables()) {
      const box = h("div");
      box.style.cssText =
        "padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.04);border:1px solid rgba(148,163,184,.18);cursor:pointer;";
      box.addEventListener("click", () => {
        sqlText = `SELECT * FROM ${tbl.name} LIMIT 30;`;
        runSql();
        render();
      });
      const head = h("div", undefined, `📋 ${tbl.name} (${tbl.rows.length})`);
      head.style.cssText = "font-weight:600;font-size:12px;";
      const cols = h("div", undefined, tbl.columns.join(", "));
      cols.style.cssText = "font-size:10.5px;opacity:.72;margin-top:3px;word-break:break-word;";
      box.append(head, cols);
      schemaPane.append(box);
    }

    // Preset query chips
    queryChips.replaceChildren();
    for (const q of SQL_PRESET_DBS[presetIdx]?.queries || []) {
      const b = h("button", { type: "button" }, q.label);
      b.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(16,185,129,.4);background:rgba(16,185,129,.14);color:inherit;font:inherit;font-size:11px;cursor:pointer;";
      b.addEventListener("click", () => {
        sqlText = q.sql;
        runSql();
        render();
      });
      queryChips.append(b);
    }

    // Explain
    if (showExplain) {
      explainBox.style.display = "block";
      explainBox.replaceChildren(
        h("strong", undefined, "EXPLAIN 查询执行计划："),
        ...explainSqlPlan(sqlText).map((step) => h("div", undefined, step)),
      );
    } else {
      explainBox.style.display = "none";
    }

    // Results
    resultWrap.replaceChildren();
    if (lastError) {
      statusLine.textContent = `❌ ${lastError}`;
      statusLine.style.color = "#f87171";
      const errDiv = h("div", undefined, lastError);
      errDiv.style.cssText = "padding:14px;color:#fca5a5;";
      resultWrap.append(errDiv);
      return;
    }
    statusLine.style.color = "";
    if (!lastResult) return;
    statusLine.textContent = `✅ ${lastResult.message} · 耗时 ${lastResult.elapsedMs} ms`;

    if (lastResult.kind === "status") {
      const msg = h("div", undefined, lastResult.message);
      msg.style.cssText = "padding:14px;opacity:.9;";
      resultWrap.append(msg);
      return;
    }

    const tbl = h("table");
    tbl.style.cssText = "width:100%;border-collapse:collapse;font-size:12px;";
    const thead = h("thead");
    const tr = h("tr");
    for (const c of lastResult.columns) {
      const th = h("th", undefined, c);
      th.style.cssText =
        "text-align:left;padding:7px 10px;border-bottom:1px solid rgba(148,163,184,.25);background:rgba(30,41,59,.55);position:sticky;top:0;white-space:nowrap;";
      tr.append(th);
    }
    thead.append(tr);
    const tbody = h("tbody");
    for (let i = 0; i < Math.min(lastResult.rows.length, 200); i++) {
      const row = lastResult.rows[i];
      const rtr = h("tr");
      if (i % 2 === 1) rtr.style.background = "rgba(255,255,255,.025)";
      for (const c of lastResult.columns) {
        const v = row[c];
        const td = h("td", undefined, v === null || v === undefined ? "NULL" : String(v));
        td.style.cssText = `padding:6px 10px;border-bottom:1px solid rgba(148,163,184,.12);white-space:nowrap;${typeof v === "number" ? "color:#7dd3fc;font-variant-numeric:tabular-nums;" : v === null ? "opacity:.45;font-style:italic;" : ""}`;
        rtr.append(td);
      }
      tbody.append(rtr);
    }
    tbl.append(thead, tbody);
    resultWrap.append(tbl);
  }

  loadPreset(0);
  render();
}
