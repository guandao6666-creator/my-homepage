/**
 * Guandao OS 1.8 · 极光离线数据与统计工坊（Aurora Data & Stats Lab）
 *
 * 100% 纯 DOM API + Canvas 2D 构建，零外部依赖、零上传、零 HTML/URL 安全汇：
 * - Tab 1：数据导入、透视表格、多条件筛选、列排序、去重与 CSV/JSON 导出
 * - Tab 2：自动字段画像（均值 / 中位数 / 标准差 / 四分位 / 偏度 / IQR 异常值）+ Markdown 报告存 Notes
 * - Tab 3：HiDPI 直方图 + XY 散点图与最小二乘线性回归（y=ax+b, r, R²）+ PNG 导出
 * - Tab 4：Pearson 相关性热力图 + 分组聚合透视（COUNT / SUM / AVG / MIN / MAX）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildDataReportMarkdown,
  computeHistogram,
  correlationMatrix,
  deduplicateRows,
  extractNumericValues,
  filterRows,
  groupAggregate,
  linearRegression,
  parseDataset,
  profileColumns,
  SAMPLE_DATASETS,
  serializeCsv,
  type AggFn,
  type DataTable,
  type FilterOp,
  type FilterRule,
} from "./data-engine";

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

export function renderDataLabStudio(): string {
  return `<div data-datalab-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initDataLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-datalab-root]");
  if (!root) return;
  root.replaceChildren();

  let datasetName = SAMPLE_DATASETS[0].label;
  let baseTable: DataTable = parseDataset(SAMPLE_DATASETS[0].csv, "csv");
  let activeRules: FilterRule[] = [];
  let sortCol = "";
  let sortAsc = true;
  type DataTab = "table" | "profile" | "viz" | "corr";
  let activeTab: DataTab = "table";
  let histCol = "";
  let regX = "";
  let regY = "";
  let grpCol = "";
  let grpValCol = "";
  let grpAgg: AggFn = "avg";

  const toast = (m: string) => ctx.toast(m);

  function getViewTable(): DataTable {
    const filtered = filterRows(baseTable, activeRules);
    if (!sortCol || !filtered.columns.includes(sortCol)) return filtered;
    const rows = [...filtered.rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return sortAsc ? av - bv : bv - av;
      }
      return sortAsc
        ? String(av).localeCompare(String(bv), "zh-CN")
        : String(bv).localeCompare(String(av), "zh-CN");
    });
    return { ...filtered, rows };
  }

  function syncDefaultCols() {
    const profiles = profileColumns(baseTable);
    const numCols = profiles.filter((p) => p.type === "number").map((p) => p.name);
    const catCols = profiles.filter((p) => p.type !== "number").map((p) => p.name);
    if (!numCols.includes(histCol)) histCol = numCols[0] || "";
    if (!numCols.includes(regX)) regX = numCols[0] || "";
    if (!numCols.includes(regY)) regY = numCols[1] || numCols[0] || "";
    if (!baseTable.columns.includes(grpCol)) grpCol = catCols[0] || baseTable.columns[0] || "";
    if (!numCols.includes(grpValCol)) grpValCol = numCols[0] || baseTable.columns[0] || "";
  }
  syncDefaultCols();

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  // Top Header & Tabs
  const topBar = h("div");
  topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const tabsWrap = h("div");
  tabsWrap.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  const tabBtns = new Map<DataTab, HTMLButtonElement>();
  const tabDefs: Array<{ id: DataTab; label: string }> = [
    { id: "table", label: "📋 数据透视与筛选" },
    { id: "profile", label: "📊 描述统计画像" },
    { id: "viz", label: "📈 直方图与回归" },
    { id: "corr", label: "🔥 相关性与分组" },
  ];
  for (const t of tabDefs) {
    const btn = h("button", { type: "button" }, t.label);
    btn.style.cssText =
      "padding:5px 11px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;cursor:pointer;";
    btn.addEventListener("click", () => {
      activeTab = t.id;
      render();
    });
    tabBtns.set(t.id, btn);
    tabsWrap.append(btn);
  }

  const actionsWrap = h("div");
  actionsWrap.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap;";
  const fileInput = h("input", { type: "file", accept: ".csv,.tsv,.json,.txt" });
  fileInput.style.display = "none";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      baseTable = parseDataset(text, "auto");
      datasetName = f.name;
      activeRules = [];
      sortCol = "";
      syncDefaultCols();
      toast(`已导入 ${f.name}（${baseTable.rows.length} 行 × ${baseTable.columns.length} 列）`);
      render();
    } catch (err) {
      toast(`解析失败：${err instanceof Error ? err.message : "格式错误"}`);
    }
    fileInput.value = "";
  });

  const btnStyle =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const importBtn = h("button", { type: "button" }, "📂 导入 CSV/JSON");
  importBtn.style.cssText = btnStyle;
  importBtn.addEventListener("click", () => fileInput.click());

  const presetSelect = h("select");
  presetSelect.style.cssText =
    "padding:5px 8px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
  for (const s of SAMPLE_DATASETS) {
    presetSelect.append(h("option", { value: s.id }, s.label));
  }
  presetSelect.addEventListener("change", () => {
    const found = SAMPLE_DATASETS.find((s) => s.id === presetSelect.value);
    if (!found) return;
    baseTable = parseDataset(found.csv, "csv");
    datasetName = found.label;
    activeRules = [];
    sortCol = "";
    syncDefaultCols();
    toast(`已切换示例集：${found.label}`);
    render();
  });

  const saveNotesBtn = h("button", { type: "button" }, "📝 报告存 Notes");
  saveNotesBtn.style.cssText =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  saveNotesBtn.addEventListener("click", () => {
    const view = getViewTable();
    const prof = profileColumns(view);
    saveMarkdownToNotes({
      title: `统计分析：${datasetName}`,
      body: buildDataReportMarkdown(datasetName, view, prof),
      tags: ["数据分析", "统计报告"],
    });
    toast("统计分析报告已存入 Guandao Notes");
  });

  actionsWrap.append(presetSelect, importBtn, saveNotesBtn, fileInput);
  topBar.append(tabsWrap, actionsWrap);

  const summaryStrip = h("div");
  summaryStrip.style.cssText =
    "display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.2);font-size:11.5px;opacity:.9;";

  const mainPane = h("div");
  mainPane.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;";

  // Drag & drop support
  shell.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  shell.addEventListener("drop", async (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      baseTable = parseDataset(text, "auto");
      datasetName = f.name;
      activeRules = [];
      sortCol = "";
      syncDefaultCols();
      toast(`拖放解析成功：${f.name}（${baseTable.rows.length} 行）`);
      render();
    } catch (err) {
      toast(`解析失败：${err instanceof Error ? err.message : "格式不支持"}`);
    }
  });

  shell.append(topBar, summaryStrip, mainPane);
  root.append(shell);

  function renderTableTab(view: DataTable) {
    // Filter + Paste bar
    const ctrl = h("div");
    ctrl.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const colSel = h("select");
    colSel.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
    for (const c of baseTable.columns) colSel.append(h("option", { value: c }, c));

    const opSel = h("select");
    opSel.style.cssText = colSel.style.cssText;
    const ops: Array<{ v: FilterOp; label: string }> = [
      { v: "contains", label: "包含" },
      { v: "=", label: "等于 =" },
      { v: "!=", label: "不等于 !=" },
      { v: ">", label: "大于 >" },
      { v: ">=", label: "大于等于 >=" },
      { v: "<", label: "小于 <" },
      { v: "<=", label: "小于等于 <=" },
      { v: "empty", label: "为空" },
      { v: "not_empty", label: "非空" },
    ];
    for (const o of ops) opSel.append(h("option", { value: o.v }, o.label));

    const valInput = h("input", { type: "text", placeholder: "筛选值…" });
    valInput.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.28);color:inherit;font:inherit;font-size:12px;width:130px;";

    const addFilterBtn = h("button", { type: "button" }, "＋ 添加筛选");
    addFilterBtn.style.cssText = btnStyle;
    addFilterBtn.addEventListener("click", () => {
      if (!colSel.value) return;
      activeRules.push({
        column: colSel.value,
        op: opSel.value as FilterOp,
        value: valInput.value,
      });
      render();
    });

    const dedupBtn = h("button", { type: "button" }, "🧹 去重");
    dedupBtn.style.cssText = btnStyle;
    dedupBtn.addEventListener("click", () => {
      const { table, removed } = deduplicateRows(baseTable);
      baseTable = table;
      toast(removed > 0 ? `已移除 ${removed} 条重复记录` : "数据中无完全重复行");
      render();
    });

    const exportCsvBtn = h("button", { type: "button" }, "⬇ CSV");
    exportCsvBtn.style.cssText = btnStyle;
    exportCsvBtn.addEventListener("click", () => {
      const csv = "\uFEFF" + serializeCsv(view);
      downloadBlob(`datalab-${Date.now()}.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
      toast(`已导出 ${view.rows.length} 行 CSV`);
    });

    const exportJsonBtn = h("button", { type: "button" }, "⬇ JSON");
    exportJsonBtn.style.cssText = btnStyle;
    exportJsonBtn.addEventListener("click", () => {
      const txt = JSON.stringify(view.rows, null, 2);
      downloadBlob(
        `datalab-${Date.now()}.json`,
        new Blob([txt], { type: "application/json;charset=utf-8" }),
      );
      toast(`已导出 ${view.rows.length} 行 JSON`);
    });

    const pasteBtn = h("button", { type: "button" }, "📋 粘贴原始数据");
    pasteBtn.style.cssText = btnStyle;
    const pasteBox = h("div");
    pasteBox.style.cssText = "display:none;flex-direction:column;gap:6px;";
    const pasteArea = h("textarea", {
      rows: "4",
      placeholder: "在此粘贴 CSV / TSV / JSON 数组文本…",
    });
    pasteArea.style.cssText =
      "width:100%;box-sizing:border-box;padding:8px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.3);color:inherit;font:12px monospace;";
    const parseNowBtn = h("button", { type: "button" }, "解析并载入");
    parseNowBtn.style.cssText =
      "align-self:flex-end;padding:5px 12px;border-radius:8px;border:0;background:#38bdf8;color:#0f172a;font-weight:600;cursor:pointer;";
    parseNowBtn.addEventListener("click", () => {
      try {
        const parsed = parseDataset(pasteArea.value, "auto");
        if (!parsed.columns.length) {
          toast("未识别到有效列，请检查数据格式");
          return;
        }
        baseTable = parsed;
        datasetName = "粘贴数据集";
        activeRules = [];
        sortCol = "";
        syncDefaultCols();
        toast(`已解析 ${parsed.rows.length} 行 × ${parsed.columns.length} 列`);
        render();
      } catch (err) {
        toast(`解析失败：${err instanceof Error ? err.message : "格式错误"}`);
      }
    });
    pasteBox.append(pasteArea, parseNowBtn);
    pasteBtn.addEventListener("click", () => {
      pasteBox.style.display = pasteBox.style.display === "none" ? "flex" : "none";
    });

    ctrl.append(colSel, opSel, valInput, addFilterBtn, dedupBtn, exportCsvBtn, exportJsonBtn, pasteBtn);
    mainPane.append(ctrl, pasteBox);

    if (activeRules.length) {
      const chips = h("div");
      chips.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      activeRules.forEach((r, idx) => {
        const chip = h("button", { type: "button" }, `${r.column} ${r.op} ${r.value} ×`);
        chip.style.cssText =
          "padding:2px 8px;border-radius:999px;border:1px solid rgba(56,189,248,.45);background:rgba(56,189,248,.16);color:inherit;font-size:11px;cursor:pointer;";
        chip.addEventListener("click", () => {
          activeRules.splice(idx, 1);
          render();
        });
        chips.append(chip);
      });
      mainPane.append(chips);
    }

    // Table preview (first 200 rows for buttery smoothness)
    const tableWrap = h("div");
    tableWrap.style.cssText =
      "overflow:auto;border:1px solid rgba(148,163,184,.22);border-radius:12px;background:rgba(15,23,42,.22);";
    const tbl = h("table");
    tbl.style.cssText = "width:100%;border-collapse:collapse;font-size:12px;";
    const thead = h("thead");
    const hr = h("tr");
    for (const c of view.columns) {
      const th = h(
        "th",
        undefined,
        `${c}${sortCol === c ? (sortAsc ? " ↑" : " ↓") : ""}`,
      );
      th.style.cssText =
        "text-align:left;padding:7px 10px;border-bottom:1px solid rgba(148,163,184,.25);background:rgba(30,41,59,.55);cursor:pointer;white-space:nowrap;position:sticky;top:0;";
      th.addEventListener("click", () => {
        if (sortCol === c) sortAsc = !sortAsc;
        else {
          sortCol = c;
          sortAsc = true;
        }
        render();
      });
      hr.append(th);
    }
    thead.append(hr);

    const tbody = h("tbody");
    const limit = Math.min(view.rows.length, 200);
    for (let i = 0; i < limit; i++) {
      const row = view.rows[i];
      const tr = h("tr");
      tr.style.cssText = i % 2 === 1 ? "background:rgba(255,255,255,.025);" : "";
      for (const c of view.columns) {
        const val = row[c];
        const td = h("td", undefined, val === null || val === undefined ? "—" : String(val));
        td.style.cssText = `padding:6px 10px;border-bottom:1px solid rgba(148,163,184,.12);white-space:nowrap;${typeof val === "number" ? "font-variant-numeric:tabular-nums;color:#7dd3fc;" : ""}`;
        tr.append(td);
      }
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    tableWrap.append(tbl);
    mainPane.append(tableWrap);
    if (view.rows.length > limit) {
      const note = h("div", undefined, `当前预览前 ${limit} 行（共 ${view.rows.length} 行），统计与导出均基于全量数据。`);
      note.style.cssText = "font-size:11px;opacity:.72;";
      mainPane.append(note);
    }
  }

  function renderProfileTab(view: DataTable) {
    const profiles = profileColumns(view);
    const grid = h("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;";
    for (const p of profiles) {
      const card = h("div");
      card.style.cssText =
        "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:6px;";
      const top = h("div");
      top.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
      const nameEl = h("strong", undefined, p.name);
      const typeEl = h("span", undefined, p.type.toUpperCase());
      typeEl.style.cssText =
        "font-size:10.5px;padding:1px 7px;border-radius:999px;background:rgba(56,189,248,.18);";
      top.append(nameEl, typeEl);

      const meta = h(
        "div",
        undefined,
        `有效 ${p.nonNull}/${p.total} · 缺失 ${p.missingPct}% · 唯一值 ${p.unique}`,
      );
      meta.style.cssText = "font-size:11px;opacity:.78;";
      card.append(top, meta);

      if (p.numeric) {
        const n = p.numeric;
        const stats = h("div");
        stats.style.cssText =
          "display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:11.5px;font-variant-numeric:tabular-nums;";
        const pairs: Array<[string, string]> = [
          ["均值 Mean", n.mean.toFixed(2)],
          ["中位数 Median", n.median.toFixed(2)],
          ["标准差 Std", n.stdDev.toFixed(2)],
          ["总和 Sum", n.sum.toFixed(2)],
          ["Q1 / Q3", `${n.q1.toFixed(1)} / ${n.q3.toFixed(1)}`],
          ["Min / Max", `${n.min.toFixed(1)} / ${n.max.toFixed(1)}`],
          ["偏度 Skew", String(n.skewness)],
          ["IQR 异常值", `${n.outlierCount} 个`],
        ];
        for (const [k, v] of pairs) {
          const item = h("div");
          const kEl = h("span", undefined, `${k}: `);
          kEl.style.opacity = ".7";
          item.append(kEl, h("strong", undefined, v));
          stats.append(item);
        }
        card.append(stats);
      } else {
        const list = h("div");
        list.style.cssText = "display:flex;flex-direction:column;gap:3px;font-size:11.5px;";
        for (const tv of p.topValues) {
          const pct = p.nonNull ? Math.round((tv.count / p.nonNull) * 100) : 0;
          list.append(h("div", undefined, `• ${tv.value}：${tv.count} (${pct}%)`));
        }
        card.append(list);
      }
      grid.append(card);
    }
    mainPane.append(grid);
  }

  function renderVizTab(view: DataTable) {
    const profiles = profileColumns(view);
    const numCols = profiles.filter((p) => p.type === "number").map((p) => p.name);
    if (!numCols.length) {
      mainPane.append(h("div", undefined, "当前数据集没有数值列，无法绘制直方图或回归散点图。"));
      return;
    }
    if (!numCols.includes(histCol)) histCol = numCols[0];
    if (!numCols.includes(regX)) regX = numCols[0];
    if (!numCols.includes(regY)) regY = numCols[1] || numCols[0];

    const ctrl = h("div");
    ctrl.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const selStyle =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";

    const mkSel = (label: string, val: string, onChange: (v: string) => void) => {
      const wrap = h("label");
      wrap.style.cssText = "display:flex;align-items:center;gap:4px;font-size:12px;";
      wrap.append(h("span", undefined, label));
      const s = h("select");
      s.style.cssText = selStyle;
      for (const c of numCols) {
        const opt = h("option", { value: c }, c);
        if (c === val) opt.selected = true;
        s.append(opt);
      }
      s.addEventListener("change", () => {
        onChange(s.value);
        render();
      });
      wrap.append(s);
      return wrap;
    };

    const exportPngBtn = h("button", { type: "button" }, "📷 导出分析图 PNG");
    exportPngBtn.style.cssText = btnStyle;

    ctrl.append(
      mkSel("直方图列:", histCol, (v) => (histCol = v)),
      mkSel("回归 X:", regX, (v) => (regX = v)),
      mkSel("回归 Y:", regY, (v) => (regY = v)),
      exportPngBtn,
    );

    const canvas = h("canvas");
    const W = 780;
    const H = 320;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.cssText =
      "width:100%;max-width:780px;height:auto;border-radius:12px;border:1px solid rgba(148,163,184,.22);background:#0f172a;";
    const g = canvas.getContext("2d");
    if (g) {
      g.scale(dpr, dpr);
      g.fillStyle = "#0f172a";
      g.fillRect(0, 0, W, H);

      // Left half: Histogram
      const vals = extractNumericValues(view, histCol);
      const bins = computeHistogram(vals);
      const lx = 44;
      const ly = 36;
      const lw = 320;
      const lh = 230;
      g.fillStyle = "#e2e8f0";
      g.font = "600 13px system-ui";
      g.fillText(`分布直方图：${histCol} (n=${vals.length})`, lx, 22);
      g.strokeStyle = "rgba(148,163,184,.35)";
      g.beginPath();
      g.moveTo(lx, ly);
      g.lineTo(lx, ly + lh);
      g.lineTo(lx + lw, ly + lh);
      g.stroke();

      const maxCnt = Math.max(1, ...bins.map((b) => b.count));
      const bw = bins.length ? lw / bins.length : lw;
      bins.forEach((b, i) => {
        const bh = (b.count / maxCnt) * (lh - 16);
        const grad = g.createLinearGradient(0, ly + lh - bh, 0, ly + lh);
        grad.addColorStop(0, "#38bdf8");
        grad.addColorStop(1, "#6366f1");
        g.fillStyle = grad;
        g.fillRect(lx + i * bw + 2, ly + lh - bh, Math.max(4, bw - 4), bh);
        g.fillStyle = "#cbd5e1";
        g.font = "10px system-ui";
        g.fillText(String(b.count), lx + i * bw + bw / 2 - 4, ly + lh - bh - 4);
      });
      if (bins.length) {
        g.fillStyle = "#94a3b8";
        g.font = "10px system-ui";
        g.fillText(bins[0].start.toFixed(1), lx, ly + lh + 16);
        g.fillText(bins[bins.length - 1].end.toFixed(1), lx + lw - 28, ly + lh + 16);
      }

      // Right half: Scatter + OLS Linear Regression
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of view.rows) {
        const xv = row[regX];
        const yv = row[regY];
        if (typeof xv === "number" && typeof yv === "number") {
          xs.push(xv);
          ys.push(yv);
        }
      }
      const rx = 428;
      const ry = 36;
      const rw = 320;
      const rh = 230;
      const reg = linearRegression(xs, ys);
      g.fillStyle = "#e2e8f0";
      g.font = "600 13px system-ui";
      g.fillText(
        `散点回归：${regX} vs ${regY}${reg ? ` (R²=${reg.r2.toFixed(3)})` : ""}`,
        rx,
        22,
      );
      g.strokeStyle = "rgba(148,163,184,.35)";
      g.beginPath();
      g.moveTo(rx, ry);
      g.lineTo(rx, ry + rh);
      g.lineTo(rx + rw, ry + rh);
      g.stroke();

      if (xs.length) {
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const spanX = maxX - minX || 1;
        const spanY = maxY - minY || 1;
        const px = (x: number) => rx + 12 + ((x - minX) / spanX) * (rw - 24);
        const py = (y: number) => ry + rh - 12 - ((y - minY) / spanY) * (rh - 24);

        g.fillStyle = "rgba(56,189,248,.85)";
        for (let i = 0; i < xs.length; i++) {
          g.beginPath();
          g.arc(px(xs[i]), py(ys[i]), 4.2, 0, Math.PI * 2);
          g.fill();
        }
        if (reg) {
          g.strokeStyle = "#f43f5e";
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(px(minX), py(reg.slope * minX + reg.intercept));
          g.lineTo(px(maxX), py(reg.slope * maxX + reg.intercept));
          g.stroke();
          g.lineWidth = 1;
          g.fillStyle = "#fda4af";
          g.font = "11px monospace";
          g.fillText(`${reg.equation}  |  r = ${reg.r.toFixed(3)}`, rx, ry + rh + 18);
        }
      }
    }

    exportPngBtn.addEventListener("click", () => {
      canvas.toBlob((blob) => {
        if (!blob) return;
        downloadBlob(`datalab-viz-${Date.now()}.png`, blob);
        toast("已导出高清统计图 PNG");
      }, "image/png");
    });

    mainPane.append(ctrl, canvas);
  }

  function renderCorrTab(view: DataTable) {
    const profiles = profileColumns(view);
    const numCols = profiles.filter((p) => p.type === "number").map((p) => p.name);

    // Correlation Heatmap
    if (numCols.length >= 2) {
      const { columns, matrix } = correlationMatrix(view, numCols);
      const secTitle = h("div", undefined, "🔥 Pearson 相关性热力图（-1 负相关 ~ +1 正相关）");
      secTitle.style.cssText = "font-weight:600;";
      const grid = h("table");
      grid.style.cssText =
        "border-collapse:collapse;font-size:11.5px;border-radius:10px;overflow:hidden;border:1px solid rgba(148,163,184,.22);";
      const thead = h("thead");
      const htr = h("tr");
      htr.append(h("th", undefined, ""));
      for (const c of columns) {
        const th = h("th", undefined, c);
        th.style.cssText = "padding:6px 8px;background:rgba(15,23,42,.5);font-weight:600;";
        htr.append(th);
      }
      thead.append(htr);
      const tbody = h("tbody");
      columns.forEach((rowCol, i) => {
        const tr = h("tr");
        const rh = h("th", undefined, rowCol);
        rh.style.cssText = "text-align:left;padding:6px 8px;background:rgba(15,23,42,.5);font-weight:600;";
        tr.append(rh);
        columns.forEach((_, j) => {
          const r = matrix[i][j];
          const alpha = Math.min(0.75, Math.abs(r) * 0.72 + 0.08);
          const bg =
            r >= 0
              ? `rgba(16,185,129,${alpha.toFixed(2)})`
              : `rgba(244,63,94,${alpha.toFixed(2)})`;
          const td = h("td", undefined, r.toFixed(2));
          td.style.cssText = `padding:6px 10px;text-align:center;background:${bg};font-variant-numeric:tabular-nums;border:1px solid rgba(15,23,42,.35);`;
          tr.append(td);
        });
        tbody.append(tr);
      });
      grid.append(thead, tbody);
      mainPane.append(secTitle, grid);
    }

    // Group-By Aggregation
    const gTitle = h("div", undefined, "🧮 分组聚合透视（Group By）");
    gTitle.style.cssText = "font-weight:600;margin-top:4px;";
    const gBar = h("div");
    gBar.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const selStyle =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";

    const gSel = h("select");
    gSel.style.cssText = selStyle;
    for (const c of view.columns) {
      const o = h("option", { value: c }, `按 ${c} 分组`);
      if (c === grpCol) o.selected = true;
      gSel.append(o);
    }
    gSel.addEventListener("change", () => {
      grpCol = gSel.value;
      render();
    });

    const vSel = h("select");
    vSel.style.cssText = selStyle;
    for (const c of numCols.length ? numCols : view.columns) {
      const o = h("option", { value: c }, `指标列: ${c}`);
      if (c === grpValCol) o.selected = true;
      vSel.append(o);
    }
    vSel.addEventListener("change", () => {
      grpValCol = vSel.value;
      render();
    });

    const aSel = h("select");
    aSel.style.cssText = selStyle;
    for (const fn of ["avg", "sum", "count", "max", "min"] as AggFn[]) {
      const o = h("option", { value: fn }, fn.toUpperCase());
      if (fn === grpAgg) o.selected = true;
      aSel.append(o);
    }
    aSel.addEventListener("change", () => {
      grpAgg = aSel.value as AggFn;
      render();
    });

    gBar.append(gSel, vSel, aSel);
    const aggRows = groupAggregate(view, grpCol, grpValCol, grpAgg);
    const maxV = Math.max(1e-9, ...aggRows.map((r) => Math.abs(r.value)));
    const list = h("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    for (const r of aggRows.slice(0, 20)) {
      const row = h("div");
      row.style.cssText =
        "display:grid;grid-template-columns:130px 1fr 110px;gap:8px;align-items:center;padding:6px 10px;border-radius:9px;background:rgba(15,23,42,.24);";
      const name = h("span", undefined, `${r.group} (${r.count})`);
      name.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
      const track = h("div");
      track.style.cssText = "height:8px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;";
      const fill = h("div");
      fill.style.cssText = `height:100%;width:${Math.round((Math.abs(r.value) / maxV) * 100)}%;background:linear-gradient(90deg,#38bdf8,#818cf8);`;
      track.append(fill);
      const val = h("strong", undefined, r.value.toFixed(grpAgg === "count" ? 0 : 2));
      val.style.cssText = "text-align:right;font-variant-numeric:tabular-nums;";
      row.append(name, track, val);
      list.append(row);
    }
    mainPane.append(gTitle, gBar, list);
  }

  function render() {
    for (const [id, btn] of tabBtns) {
      const on = id === activeTab;
      btn.style.background = on ? "rgba(56,189,248,.26)" : "rgba(255,255,255,.06)";
      btn.style.borderColor = on ? "rgba(56,189,248,.58)" : "rgba(148,163,184,.28)";
      btn.style.fontWeight = on ? "600" : "400";
    }
    const view = getViewTable();
    summaryStrip.replaceChildren(
      h("span", undefined, `📁 ${datasetName}`),
      h("span", undefined, `行数：${view.rows.length} / ${baseTable.rows.length}`),
      h("span", undefined, `列数：${view.columns.length}`),
      h("span", undefined, `格式：${baseTable.sourceFormat.toUpperCase()}（100% 本地离线）`),
    );

    mainPane.replaceChildren();
    if (activeTab === "table") renderTableTab(view);
    else if (activeTab === "profile") renderProfileTab(view);
    else if (activeTab === "viz") renderVizTab(view);
    else renderCorrTab(view);
  }

  render();
}
