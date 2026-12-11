/**
 * Guandao OS 1.12 · 极光文献引用、表格与排版清洗工坊（Aurora Citation & Prose Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：学术文献引用与 BibTeX 格式化（GB/T 7714-2015 / APA 7th / IEEE / MLA 9th / Chicago + .bib/.ris 导出）
 *   - Tab 2：可视化表格工坊（交互式增删行列与对齐，一键输出 GFM Markdown / LaTeX booktabs / Unicode 框线表 / CSV）
 *   - Tab 3：中英文排版清洗与文本体检（盘古之白自动护代码块/URL、标点规范、零宽字符清除、高频词与阅读时长）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeProseStats,
  CITATION_STYLES,
  exportBibtex,
  exportRis,
  formatCitation,
  parseBibtex,
  parseTableFromText,
  polishTypography,
  renderLatexTable,
  renderMarkdownTable,
  renderUnicodeBoxTable,
  SAMPLE_BIBTEX,
  type CitationStyle,
  type ColAlign,
  type PolishOptions,
  type TableModel,
} from "./cite-engine";

export const renderCiteLabStudio = (): string =>
  `<div data-citelab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initCiteLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-citelab-root]");
  if (!root) return;

  let activeTab: "cite" | "table" | "prose" = "cite";

  // Tab 1: BibTeX
  let bibText = SAMPLE_BIBTEX;
  let citeStyle: CitationStyle = "gbt7714";

  // Tab 2: Table
  let tableModel: TableModel = {
    headers: ["方案", "延迟 (ms)", "离线可用", "适用场景"],
    alignments: ["left", "right", "center", "left"],
    rows: [
      ["本地 Canvas 引擎", "4.2", "✅", "隐私零上传与实时预览"],
      ["Cloudflare Workers", "28.5", "❌", "全球边缘 API 与 D1 社区"],
      ["混合本地优先", "6.0", "✅", "离线编辑 + 后台增量云同步"],
    ],
  };
  let tableOutFmt: "md" | "latex" | "ascii" | "csv" = "md";

  // Tab 3: Prose
  let proseInput =
    "在2026年,使用Guandao OS进行离线写作与TypeScript开发变得非常顺滑...详见 https://guandao.xin/docs 。\n\n代码片段 `const version=\"1.12.0\"` 不应被误插入空格，而中文与API接口之间会自动补齐“盘古之白”!\n\n```ts\nconst keepMe = \"中文123不改动\";\n```";
  const polishOpts: PolishOptions = {
    panguSpacing: true,
    smartPunctuation: true,
    cornerQuotes: false,
    stripInvisible: true,
    collapseBlankLines: true,
    dedupeLines: false,
  };

  const shell = el("div", {
    css: "height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;box-sizing:border-box;overflow:hidden;font-size:12px;",
  });

  const nav = el("div", {
    css: "display:flex;gap:6px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.10);",
  });
  const tCite = el("button", { text: "🎓 学术文献引用 (BibTeX)" });
  const tTable = el("button", { text: "📊 Markdown / LaTeX 表格" });
  const tProse = el("button", { text: "✍️ 中英文排版与文本体检" });
  [tCite, tTable, tProse].forEach((b) => (b.type = "button"));
  nav.append(tCite, tTable, tProse);

  const body = el("div", { css: "flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:8px;" });
  shell.append(nav, body);
  root.replaceChildren(shell);

  const btnCss =
    "padding:4px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  const areaCss =
    "width:100%;flex:1;min-height:0;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(2,6,23,.52);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;resize:none;";

  function renderCiteTab(): void {
    const bar = el("div", {
      css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });

    const styleBtns: Record<CitationStyle, HTMLButtonElement> = {} as Record<CitationStyle, HTMLButtonElement>;
    for (const [k, meta] of Object.entries(CITATION_STYLES) as Array<[CitationStyle, { label: string; desc: string }]>) {
      const b = el("button", { text: meta.label });
      b.type = "button";
      b.title = meta.desc;
      b.addEventListener("click", () => {
        citeStyle = k;
        refresh();
      });
      styleBtns[k] = b;
      bar.append(b);
    }

    const cpAllBtn = el("button", { text: "📋 复制全部", css: btnCss });
    const dlRisBtn = el("button", { text: "⬇ 导出 .ris", css: btnCss });
    const dlBibBtn = el("button", { text: "⬇ 导出 .bib", css: btnCss });
    const noteBtn = el("button", { text: "📝 存 Notes", css: btnCss });
    [cpAllBtn, dlRisBtn, dlBibBtn, noteBtn].forEach((b) => (b.type = "button"));
    bar.append(el("span", { css: "margin-left:auto;" }), cpAllBtn, dlBibBtn, dlRisBtn, noteBtn);

    const grid = el("div", { css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1.1fr;gap:10px;" });
    const leftArea = el("textarea", { css: areaCss });
    leftArea.value = bibText;
    leftArea.placeholder = "粘贴任意 BibTeX (@article / @inproceedings / @book / @phdthesis / @misc)…";

    const outBox = el("div", {
      css: "overflow:auto;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(2,6,23,.48);padding:10px;display:flex;flex-direction:column;gap:8px;",
    });

    let lastFormatted: string[] = [];

    function refresh() {
      bibText = leftArea.value;
      for (const [k, b] of Object.entries(styleBtns)) {
        const on = k === citeStyle;
        b.style.cssText = `padding:4px 9px;border-radius:7px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.04)"};color:inherit;font-size:11.5px;font-weight:${on ? "700" : "400"};cursor:pointer;`;
      }
      const entries = parseBibtex(bibText);
      lastFormatted = entries.map((e, i) => formatCitation(e, citeStyle, i + 1));

      outBox.replaceChildren();
      outBox.append(
        el("div", {
          text: `已解析 ${entries.length} 篇文献 · 当前格式：${CITATION_STYLES[citeStyle].label}（${CITATION_STYLES[citeStyle].desc}）`,
          css: "font-size:11.5px;opacity:.76;",
        }),
      );
      if (!entries.length) {
        outBox.append(el("div", { text: "未检测到 BibTeX 条目，请在左侧粘贴 @article{...} 格式文本。", css: "opacity:.7;" }));
        return;
      }
      entries.forEach((entry, idx) => {
        const line = lastFormatted[idx];
        const card = el("div", {
          css: "padding:10px;border-radius:9px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;gap:6px;",
        });
        const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;font-size:11px;opacity:.75;" });
        top.append(el("span", { text: `@${entry.kind} · ${entry.key} (${entry.year})` }));
        const cp = el("button", { text: "复制此条", css: btnCss });
        cp.type = "button";
        cp.addEventListener("click", async () => {
          await navigator.clipboard?.writeText(line).catch(() => {});
          ctx.toast("已复制单条引文");
        });
        top.append(cp);
        card.append(top, el("div", { text: line, css: "font-size:12.5px;line-height:1.6;user-select:text;" }));
        outBox.append(card);
      });
    }

    leftArea.addEventListener("input", refresh);
    cpAllBtn.addEventListener("click", async () => {
      if (!lastFormatted.length) return;
      await navigator.clipboard?.writeText(lastFormatted.join("\n")).catch(() => {});
      ctx.toast(`已复制全部 ${lastFormatted.length} 条参考文献`);
    });
    dlBibBtn.addEventListener("click", () => {
      const entries = parseBibtex(bibText);
      if (!entries.length) return;
      downloadBlob("references.bib", new Blob([exportBibtex(entries)], { type: "text/plain;charset=utf-8" }));
      ctx.toast("已导出 references.bib");
    });
    dlRisBtn.addEventListener("click", () => {
      const entries = parseBibtex(bibText);
      if (!entries.length) return;
      downloadBlob("references.ris", new Blob([exportRis(entries)], { type: "application/x-research-info-systems;charset=utf-8" }));
      ctx.toast("已导出 EndNote/Zotero 通用格式 references.ris");
    });
    noteBtn.addEventListener("click", () => {
      if (!lastFormatted.length) return;
      const md = `# 参考文献列表 (${CITATION_STYLES[citeStyle].label})\n\n${lastFormatted.join("\n\n")}`;
      saveMarkdownToNotes({ title: `参考文献 (${CITATION_STYLES[citeStyle].label})`, body: md, tags: ["文献引用", citeStyle] });
      ctx.toast("已将参考文献保存至 Guandao Notes");
    });

    grid.append(leftArea, outBox);
    body.replaceChildren(bar, grid);
    refresh();
  }

  function renderTableTab(): void {
    const bar = el("div", {
      css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });
    const addRowBtn = el("button", { text: "＋ 加一行", css: btnCss });
    const addColBtn = el("button", { text: "＋ 加一列", css: btnCss });
    const pasteBtn = el("button", { text: "📥 粘贴导入 CSV/MD", css: btnCss });
    [addRowBtn, addColBtn, pasteBtn].forEach((b) => (b.type = "button"));

    const fmtBtns: Record<typeof tableOutFmt, HTMLButtonElement> = {
      md: el("button", { text: "Markdown" }),
      latex: el("button", { text: "LaTeX booktabs" }),
      ascii: el("button", { text: "Unicode 框线表" }),
      csv: el("button", { text: "CSV" }),
    };
    (Object.keys(fmtBtns) as Array<typeof tableOutFmt>).forEach((k) => {
      fmtBtns[k].type = "button";
      fmtBtns[k].addEventListener("click", () => {
        tableOutFmt = k;
        refreshOutput();
      });
    });

    const cpBtn = el("button", { text: "📋 复制代码", css: btnCss });
    const noteBtn = el("button", { text: "📝 存 Notes", css: btnCss });
    [cpBtn, noteBtn].forEach((b) => (b.type = "button"));

    bar.append(
      addRowBtn,
      addColBtn,
      pasteBtn,
      el("span", { text: "| 输出:", css: "opacity:.6;" }),
      fmtBtns.md,
      fmtBtns.latex,
      fmtBtns.ascii,
      fmtBtns.csv,
      el("span", { css: "margin-left:auto;" }),
      cpBtn,
      noteBtn,
    );

    const gridWrap = el("div", {
      css: "overflow:auto;max-height:46%;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(15,23,42,.35);padding:8px;",
    });
    const outArea = el("textarea", { css: areaCss });
    outArea.readOnly = true;

    const ALIGN_NEXT: Record<ColAlign, ColAlign> = { left: "center", center: "right", right: "left" };
    const ALIGN_ICON: Record<ColAlign, string> = { left: "⬅", center: "⬌", right: "➡" };

    function computeOutput(): string {
      if (tableOutFmt === "md") return renderMarkdownTable(tableModel);
      if (tableOutFmt === "latex") return renderLatexTable(tableModel);
      if (tableOutFmt === "ascii") return renderUnicodeBoxTable(tableModel);
      const escCsv = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
      return [tableModel.headers, ...tableModel.rows].map((r) => r.map(escCsv).join(",")).join("\n");
    }

    function refreshOutput() {
      (Object.keys(fmtBtns) as Array<typeof tableOutFmt>).forEach((k) => {
        const on = k === tableOutFmt;
        fmtBtns[k].style.cssText = `padding:4px 9px;border-radius:7px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.04)"};color:inherit;font-size:11.5px;cursor:pointer;`;
      });
      outArea.value = computeOutput();
    }

    function renderGrid() {
      const tbl = el("table", { css: "width:100%;border-collapse:collapse;font-size:12px;" });
      const thead = el("thead");
      const hr = el("tr");
      tableModel.headers.forEach((h, cIdx) => {
        const th = el("th", { css: "padding:4px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);" });
        const box = el("div", { css: "display:flex;gap:4px;align-items:center;" });
        const inp = el("input", {
          css: "flex:1;min-width:60px;padding:4px 6px;border-radius:5px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.22);color:inherit;font-weight:700;font-size:11.5px;",
        });
        inp.value = h;
        inp.addEventListener("input", () => {
          tableModel.headers[cIdx] = inp.value;
          refreshOutput();
        });
        const alBtn = el("button", {
          text: ALIGN_ICON[tableModel.alignments[cIdx] || "left"],
          css: "padding:2px 5px;border-radius:5px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:inherit;cursor:pointer;font-size:11px;",
        });
        alBtn.type = "button";
        alBtn.title = "切换对齐方式（左/中/右）";
        alBtn.addEventListener("click", () => {
          tableModel.alignments[cIdx] = ALIGN_NEXT[tableModel.alignments[cIdx] || "left"];
          alBtn.textContent = ALIGN_ICON[tableModel.alignments[cIdx]];
          refreshOutput();
        });
        const rmCol = el("button", {
          text: "×",
          css: "padding:1px 5px;border:0;background:transparent;color:#f87171;cursor:pointer;",
        });
        rmCol.type = "button";
        rmCol.addEventListener("click", () => {
          if (tableModel.headers.length <= 1) return;
          tableModel.headers.splice(cIdx, 1);
          tableModel.alignments.splice(cIdx, 1);
          tableModel.rows.forEach((r) => r.splice(cIdx, 1));
          renderGrid();
        });
        box.append(inp, alBtn, rmCol);
        th.append(box);
        hr.append(th);
      });
      hr.append(el("th", { text: "行", css: "width:32px;font-size:11px;opacity:.6;" }));
      thead.append(hr);

      const tbody = el("tbody");
      tableModel.rows.forEach((row, rIdx) => {
        const tr = el("tr");
        tableModel.headers.forEach((_, cIdx) => {
          const td = el("td", { css: "padding:4px;border:1px solid rgba(255,255,255,.08);" });
          const inp = el("input", {
            css: "width:100%;box-sizing:border-box;padding:4px 6px;border-radius:5px;border:1px solid transparent;background:rgba(0,0,0,.18);color:inherit;font-size:11.5px;",
          });
          inp.value = row[cIdx] || "";
          inp.addEventListener("input", () => {
            row[cIdx] = inp.value;
            refreshOutput();
          });
          td.append(inp);
          tr.append(td);
        });
        const actTd = el("td", { css: "text-align:center;" });
        const rmRow = el("button", {
          text: "✕",
          css: "border:0;background:transparent;color:#f87171;cursor:pointer;",
        });
        rmRow.type = "button";
        rmRow.addEventListener("click", () => {
          if (tableModel.rows.length <= 1) return;
          tableModel.rows.splice(rIdx, 1);
          renderGrid();
        });
        actTd.append(rmRow);
        tr.append(actTd);
        tbody.append(tr);
      });

      tbl.append(thead, tbody);
      gridWrap.replaceChildren(tbl);
      refreshOutput();
    }

    addRowBtn.addEventListener("click", () => {
      tableModel.rows.push(tableModel.headers.map(() => ""));
      renderGrid();
    });
    addColBtn.addEventListener("click", () => {
      tableModel.headers.push(`列 ${tableModel.headers.length + 1}`);
      tableModel.alignments.push("left");
      tableModel.rows.forEach((r) => r.push(""));
      renderGrid();
    });
    pasteBtn.addEventListener("click", async () => {
      try {
        const clip = await navigator.clipboard?.readText();
        if (!clip || !clip.trim()) {
          ctx.toast("剪贴板为空，请先复制 CSV / TSV / Markdown 表格");
          return;
        }
        tableModel = parseTableFromText(clip);
        renderGrid();
        ctx.toast(`已从剪贴板解析 ${tableModel.headers.length} 列 × ${tableModel.rows.length} 行`);
      } catch {
        ctx.toast("浏览器未授权读取剪贴板，请直接编辑表格");
      }
    });
    cpBtn.addEventListener("click", async () => {
      await navigator.clipboard?.writeText(outArea.value).catch(() => {});
      ctx.toast("已复制表格代码");
    });
    noteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `数据表格 (${tableModel.headers.slice(0, 3).join(" / ")})`,
        body: renderMarkdownTable(tableModel),
        tags: ["表格工坊", "Markdown"],
      });
      ctx.toast("已保存 Markdown 表格至 Guandao Notes");
    });

    body.replaceChildren(bar, gridWrap, outArea);
    renderGrid();
  }

  function renderProseTab(): void {
    const bar = el("div", {
      css: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:7px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });

    const mkToggle = (key: keyof PolishOptions, label: string) => {
      const lbl = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer;" });
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = polishOpts[key];
      cb.addEventListener("change", () => {
        polishOpts[key] = cb.checked;
        recompute();
      });
      lbl.append(cb, el("span", { text: label }));
      return lbl;
    };

    const cpBtn = el("button", { text: "📋 复制润色文本", css: btnCss });
    const noteBtn = el("button", { text: "📝 存 Notes", css: btnCss });
    [cpBtn, noteBtn].forEach((b) => (b.type = "button"));

    bar.append(
      mkToggle("panguSpacing", "盘古之白 (中英间距)"),
      mkToggle("smartPunctuation", "中文标点规范"),
      mkToggle("cornerQuotes", "直角引号「」"),
      mkToggle("stripInvisible", "清除零宽隐形符"),
      mkToggle("collapseBlankLines", "折叠多余空行"),
      mkToggle("dedupeLines", "按行去重"),
      el("span", { css: "margin-left:auto;" }),
      cpBtn,
      noteBtn,
    );

    const grid = el("div", { css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:10px;" });
    const inArea = el("textarea", { css: areaCss });
    inArea.value = proseInput;
    const outArea = el("textarea", { css: areaCss });
    outArea.readOnly = true;

    const statsBar = el("div", {
      css: "padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:6px;",
    });

    function recompute() {
      proseInput = inArea.value;
      const polished = polishTypography(proseInput, polishOpts);
      outArea.value = polished;
      const st = analyzeProseStats(proseInput);

      statsBar.replaceChildren();
      const row1 = el("div", { css: "display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;" });
      const mins = Math.floor(st.readingSeconds / 60);
      const secs = st.readingSeconds % 60;
      row1.append(
        el("span", { text: `总字符: ${st.totalChars}` }),
        el("span", { text: `中文字: ${st.cjkChars}` }),
        el("span", { text: `英文词: ${st.englishWords}` }),
        el("span", { text: `段落: ${st.paragraphs}` }),
        el("span", { text: `预计阅读: ${mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`}` }),
        el("span", {
          text: st.invisibleChars > 0 ? `⚠️ 检测到 ${st.invisibleChars} 个零宽隐形符` : "✅ 无零宽隐形字符",
          css: `color:${st.invisibleChars > 0 ? "#fbbf24" : "#34d399"};`,
        }),
      );
      const termsRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      termsRow.append(el("span", { text: "高频词:", css: "font-size:11px;opacity:.7;" }));
      for (const t of st.topTerms.slice(0, 10)) {
        termsRow.append(
          el("span", {
            text: `${t.term} ×${t.count}`,
            css: "font-size:10.5px;padding:1px 6px;border-radius:6px;background:rgba(56,189,248,.16);",
          }),
        );
      }
      statsBar.append(row1, termsRow);
    }

    inArea.addEventListener("input", recompute);
    cpBtn.addEventListener("click", async () => {
      await navigator.clipboard?.writeText(outArea.value).catch(() => {});
      ctx.toast("已复制排版润色结果");
    });
    noteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: "排版润色文稿",
        body: outArea.value,
        tags: ["排版工坊", "写作"],
      });
      ctx.toast("已将润色文稿保存至 Guandao Notes");
    });

    grid.append(inArea, outArea);
    body.replaceChildren(bar, grid, statsBar);
    recompute();
  }

  function render() {
    const mk = (on: boolean) =>
      `padding:5px 11px;border-radius:8px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.05)"};color:inherit;font-size:12px;font-weight:${on ? "700" : "500"};cursor:pointer;`;
    tCite.style.cssText = mk(activeTab === "cite");
    tTable.style.cssText = mk(activeTab === "table");
    tProse.style.cssText = mk(activeTab === "prose");
    if (activeTab === "cite") renderCiteTab();
    else if (activeTab === "table") renderTableTab();
    else renderProseTab();
  }

  tCite.addEventListener("click", () => {
    activeTab = "cite";
    render();
  });
  tTable.addEventListener("click", () => {
    activeTab = "table";
    render();
  });
  tProse.addEventListener("click", () => {
    activeTab = "prose";
    render();
  });

  render();
}
