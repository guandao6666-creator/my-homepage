/**
 * Guandao OS 1.11 · 极光正则与日志解析实验室（Aurora Regex & Log Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：实时正则调试、彩色高亮命中与捕获组表、逐项中文 AST 解析器
 *   - Tab 2：替换预览与批量提取（支持 JSON / CSV 下载与一键存 Notes）
 *   - Tab 3：结构化日志解析器（Nginx / Key=Value / Email / URL / IPv4 统计表 + CSV 导出）
 *   - Tab 4：正则正反例单元测试断言套件
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  explainRegex,
  parseStructuredLogs,
  REGEX_PRESETS,
  rowsToCsv,
  runRegexMatches,
  runRegexReplace,
  runRegexTests,
  type LogParserPresetId,
  type RegexTestCase,
} from "./regex-engine";

export const renderRegexLabStudio = (): string => `<div data-regexlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

const MATCH_COLORS = [
  "rgba(56,189,248,0.34)",
  "rgba(167,139,250,0.34)",
  "rgba(52,211,153,0.32)",
  "rgba(251,191,36,0.32)",
];

const KIND_BADGE: Record<string, { label: string; color: string }> = {
  anchor: { label: "锚点", color: "#f472b6" },
  group: { label: "分组", color: "#a78bfa" },
  class: { label: "字符集", color: "#38bdf8" },
  quantifier: { label: "量词", color: "#fbbf24" },
  escape: { label: "转义", color: "#34d399" },
  alternation: { label: "分支", color: "#fb7185" },
  literal: { label: "字面量", color: "#94a3b8" },
};

export function initRegexLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-regexlab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: "debug" | "replace" | "logs" | "tests" = "debug";
  let pattern = REGEX_PRESETS[0].pattern;
  let flags = REGEX_PRESETS[0].flags;
  let sampleText = REGEX_PRESETS[0].sample;
  let replaceTpl = REGEX_PRESETS[0].replace || "";
  let logPreset: LogParserPresetId = "nginx";
  let logInput = REGEX_PRESETS[0].sample;
  let testCases: RegexTestCase[] = [
    { id: "tc-1", input: `203.0.113.42 - - [11/Dec/2026:10:12:04 +0800] "GET /api/health HTTP/2.0" 200 184`, expectMatch: true },
    { id: "tc-2", input: `invalid-log-line without status code`, expectMatch: false },
  ];

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      ctx.toast(`已复制${label}`);
    } catch {
      ctx.toast("复制失败，请手动选中复制");
    }
  };

  const render = () => {
    root.replaceChildren();
    root.style.cssText =
      "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px 14px;box-sizing:border-box;overflow:hidden;font-size:12.5px;color:inherit;";

    // Header & Tabs
    const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;" });
    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const tabDefs: Array<{ id: typeof activeTab; label: string }> = [
      { id: "debug", label: "🔎 调试与中文解析" },
      { id: "replace", label: "🔁 替换与提取" },
      { id: "logs", label: "📋 日志表格解析" },
      { id: "tests", label: "✅ 正反例断言" },
    ];
    for (const t of tabDefs) {
      const on = activeTab === t.id;
      const b = el("button", {
        text: t.label,
        css: `padding:6px 11px;border-radius:9px;border:1px solid ${on ? "#38bdf8" : "rgba(148,163,184,0.25)"};background:${on ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.34)"};color:inherit;font-weight:${on ? "700" : "500"};cursor:pointer;font-size:12px;`,
      });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = t.id;
        render();
      });
      tabs.appendChild(b);
    }

    const presetSel = el("select", {
      css: "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px;",
    });
    const ph = el("option", { text: "⚡ 套用精选正则模板…" });
    ph.value = "";
    presetSel.appendChild(ph);
    for (const p of REGEX_PRESETS) {
      const opt = el("option", { text: p.name });
      opt.value = p.id;
      presetSel.appendChild(opt);
    }
    presetSel.addEventListener("change", () => {
      const found = REGEX_PRESETS.find((x) => x.id === presetSel.value);
      if (!found) return;
      pattern = found.pattern;
      flags = found.flags;
      sampleText = found.sample;
      replaceTpl = found.replace || "";
      ctx.toast(`已加载模板「${found.name}」`);
      render();
    });

    const saveNotesBtn = el("button", {
      text: "📝 存速查至 Notes",
      css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.12);color:inherit;cursor:pointer;font-size:12px;",
    });
    saveNotesBtn.type = "button";
    saveNotesBtn.addEventListener("click", () => {
      const tokens = explainRegex(pattern);
      const md = [
        `# 🔎 正则表达式分析笔记`,
        "",
        "```regex",
        `/${pattern}/${flags}`,
        "```",
        "",
        "## 逐项语义拆解",
        ...tokens.map((t) => `${"  ".repeat(t.depth)}- \`${t.token}\`：**${t.desc}**`),
        "",
        "## 测试样例",
        "```text",
        sampleText.slice(0, 1200),
        "```",
      ].join("\n");
      saveMarkdownToNotes({
        title: `正则解析 - ${pattern.slice(0, 24)}`,
        body: md,
        tags: ["正则表达式", "RegexLab"],
      });
      ctx.toast("已将正则解析存入 Guandao Notes");
    });

    const rightBar = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
    rightBar.append(presetSel, saveNotesBtn);
    top.append(tabs, rightBar);
    root.appendChild(top);

    // Pattern input bar (shared across debug / replace / tests)
    if (activeTab !== "logs") {
      const bar = el("div", {
        css: "display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,0.44);border:1px solid rgba(148,163,184,0.24);flex-shrink:0;",
      });
      bar.appendChild(el("span", { text: "/", css: "font-family:monospace;font-size:15px;opacity:.65;" }));
      const patInput = el("input", {
        css: "flex:1 1 auto;min-width:0;border:0;background:transparent;color:inherit;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;outline:none;",
      });
      patInput.value = pattern;
      patInput.placeholder = "输入正则表达式，例如 (?<year>\\d{4})-(?<month>\\d{2})";
      patInput.addEventListener("input", () => {
        pattern = patInput.value;
        renderBody();
      });

      bar.appendChild(patInput);
      bar.appendChild(el("span", { text: "/", css: "font-family:monospace;font-size:15px;opacity:.65;" }));

      const flagBox = el("div", { css: "display:flex;gap:3px;flex-shrink:0;" });
      for (const f of ["g", "i", "m", "s", "u"]) {
        const active = flags.includes(f);
        const fb = el("button", {
          text: f,
          css: `width:24px;height:24px;border-radius:6px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,0.28)"};background:${active ? "rgba(56,189,248,0.25)" : "transparent"};color:inherit;font-family:monospace;font-weight:700;cursor:pointer;font-size:12px;`,
        });
        fb.type = "button";
        fb.title =
          f === "g" ? "全局匹配" : f === "i" ? "忽略大小写" : f === "m" ? "多行模式 (^/$)" : f === "s" ? "点号匹配换行" : "Unicode 模式";
        fb.addEventListener("click", () => {
          flags = active ? flags.replace(f, "") : `${flags}${f}`;
          render();
        });
        flagBox.appendChild(fb);
      }
      const copyRe = el("button", {
        text: "复制",
        css: "padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.45);color:inherit;cursor:pointer;font-size:11.5px;",
      });
      copyRe.type = "button";
      copyRe.addEventListener("click", () => copyText(`/${pattern}/${flags}`, "正则表达式"));
      bar.append(flagBox, copyRe);
      root.appendChild(bar);
    }

    const bodyHost = el("div", { css: "flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;" });
    root.appendChild(bodyHost);

    const renderBody = () => {
      bodyHost.replaceChildren();

      if (activeTab === "debug") {
        const res = runRegexMatches(pattern, flags, sampleText);
        const statusRow = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;" });
        if (!res.ok) {
          statusRow.appendChild(
            el("span", {
              text: `⚠️ 语法错误：${res.error}`,
              css: "padding:4px 10px;border-radius:8px;background:rgba(248,113,113,0.18);color:#fca5a5;",
            }),
          );
        } else {
          statusRow.appendChild(
            el("span", {
              text: `✓ 命中 ${res.matches.length} 处${res.truncated ? "（已截断前 500 处）" : ""} · 耗时 ${res.elapsedMs} ms`,
              css: "padding:4px 10px;border-radius:8px;background:rgba(52,211,153,0.16);color:#6ee7b7;font-weight:600;",
            }),
          );
        }
        if (res.redosWarning) {
          statusRow.appendChild(
            el("span", {
              text: `⚡ 安全提示：${res.redosWarning}`,
              css: "padding:4px 10px;border-radius:8px;background:rgba(251,191,36,0.18);color:#fcd34d;",
            }),
          );
        }
        bodyHost.appendChild(statusRow);

        const grid = el("div", { css: "display:grid;grid-template-columns:1.15fr 0.85fr;gap:10px;flex:1 1 auto;min-height:260px;" });

        // Left: input + highlighted preview + matches table
        const leftCol = el("div", { css: "display:flex;flex-direction:column;gap:8px;min-width:0;" });
        const txtArea = el("textarea", {
          css: "width:100%;box-sizing:border-box;min-height:110px;padding:9px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.26);background:rgba(15,23,42,0.45);color:inherit;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;resize:vertical;line-height:1.5;",
        });
        txtArea.value = sampleText;
        txtArea.placeholder = "在此粘贴待匹配文本…";
        txtArea.addEventListener("input", () => {
          sampleText = txtArea.value;
          renderHighlightAndList();
        });

        const hlWrap = el("div", {
          css: "padding:10px;border-radius:10px;border:1px solid rgba(148,163,184,0.2);background:rgba(15,23,42,0.35);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;white-space:pre-wrap;word-break:break-word;line-height:1.6;max-height:150px;overflow:auto;",
        });

        const matchList = el("div", {
          css: "display:flex;flex-direction:column;gap:5px;max-height:180px;overflow:auto;padding-right:2px;",
        });

        const renderHighlightAndList = () => {
          const r = runRegexMatches(pattern, flags, sampleText);
          hlWrap.replaceChildren();
          if (!r.ok || r.matches.length === 0) {
            hlWrap.textContent = sampleText || "（暂无测试文本）";
          } else {
            let cursor = 0;
            r.matches.forEach((m, idx) => {
              if (m.start > cursor) {
                hlWrap.appendChild(document.createTextNode(sampleText.slice(cursor, m.start)));
              }
              const mark = el("mark", {
                text: m.match || "∅",
                css: `background:${MATCH_COLORS[idx % MATCH_COLORS.length]};color:inherit;border-radius:4px;padding:0 2px;border-bottom:2px solid rgba(56,189,248,0.8);`,
              });
              mark.title = `Match #${idx + 1} [${m.start}..${m.end}]`;
              hlWrap.appendChild(mark);
              cursor = Math.max(cursor, m.end);
            });
            if (cursor < sampleText.length) {
              hlWrap.appendChild(document.createTextNode(sampleText.slice(cursor)));
            }
          }

          matchList.replaceChildren();
          if (r.matches.length === 0) {
            matchList.appendChild(el("div", { text: "暂无匹配结果", css: "opacity:.6;font-size:12px;" }));
          } else {
            for (const m of r.matches.slice(0, 60)) {
              const card = el("div", {
                css: "padding:6px 8px;border-radius:8px;background:rgba(15,23,42,0.36);border:1px solid rgba(148,163,184,0.16);font-family:monospace;font-size:11.5px;",
              });
              card.appendChild(
                el("div", {
                  text: `#${m.index + 1} [${m.start}..${m.end}] → ${JSON.stringify(m.match)}`,
                  css: "font-weight:700;color:#7dd3fc;",
                }),
              );
              const namedEntries = Object.entries(m.namedGroups);
              if (namedEntries.length > 0) {
                const sub = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:3px;" });
                for (const [k, v] of namedEntries) {
                  sub.appendChild(
                    el("span", {
                      text: `${k}=${v ?? "undefined"}`,
                      css: "padding:1px 6px;border-radius:6px;background:rgba(167,139,250,0.18);font-size:11px;",
                    }),
                  );
                }
                card.appendChild(sub);
              } else if (m.groups.length > 0) {
                const sub = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:3px;" });
                m.groups.forEach((gv, gi) => {
                  sub.appendChild(
                    el("span", {
                      text: `$${gi + 1}=${gv ?? "undefined"}`,
                      css: "padding:1px 6px;border-radius:6px;background:rgba(52,211,153,0.16);font-size:11px;",
                    }),
                  );
                });
                card.appendChild(sub);
              }
              matchList.appendChild(card);
            }
          }
        };
        renderHighlightAndList();
        leftCol.append(
          el("div", { text: "测试文本", css: "font-weight:700;font-size:12px;opacity:.85;" }),
          txtArea,
          el("div", { text: "实时高亮预览", css: "font-weight:700;font-size:12px;opacity:.85;" }),
          hlWrap,
          el("div", { text: "捕获组明细", css: "font-weight:700;font-size:12px;opacity:.85;" }),
          matchList,
        );

        // Right: Chinese AST Explainer
        const rightCol = el("div", {
          css: "display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:10px;background:rgba(15,23,42,0.36);border:1px solid rgba(148,163,184,0.2);overflow:auto;",
        });
        rightCol.appendChild(el("div", { text: "🧠 逐项中文语义解析（AST）", css: "font-weight:700;font-size:12.5px;" }));
        const tokens = explainRegex(pattern);
        if (tokens.length === 0) {
          rightCol.appendChild(el("div", { text: "输入正则表达式后自动拆解每一段含义。", css: "opacity:.65;" }));
        } else {
          for (const tk of tokens) {
            const meta = KIND_BADGE[tk.kind] || KIND_BADGE.literal;
            const row = el("div", {
              css: `display:flex;gap:6px;align-items:flex-start;padding:5px 6px;padding-left:${6 + tk.depth * 14}px;border-radius:7px;background:rgba(15,23,42,0.32);`,
            });
            row.append(
              el("code", {
                text: tk.token,
                css: "padding:1px 6px;border-radius:5px;background:rgba(148,163,184,0.16);font-family:monospace;font-weight:700;flex-shrink:0;",
              }),
              el("span", {
                text: meta.label,
                css: `padding:1px 5px;border-radius:4px;font-size:10.5px;border:1px solid ${meta.color};color:${meta.color};flex-shrink:0;`,
              }),
              el("span", { text: tk.desc, css: "line-height:1.4;opacity:.9;" }),
            );
            rightCol.appendChild(row);
          }
        }
        grid.append(leftCol, rightCol);
        bodyHost.appendChild(grid);
        return;
      }

      if (activeTab === "replace") {
        const repRow = el("div", { css: "display:flex;gap:8px;align-items:center;" });
        repRow.appendChild(el("span", { text: "替换模板：", css: "font-weight:700;flex-shrink:0;" }));
        const repInput = el("input", {
          css: "flex:1;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font-family:monospace;font-size:12.5px;",
        });
        repInput.value = replaceTpl;
        repInput.placeholder = "支持 $1、$2、$<name>、$& 等引用";
        repInput.addEventListener("input", () => {
          replaceTpl = repInput.value;
          updateOut();
        });
        repRow.appendChild(repInput);

        const outBox = el("pre", {
          css: "margin:0;padding:12px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.22);font-family:monospace;font-size:12px;white-space:pre-wrap;word-break:break-word;min-height:140px;max-height:260px;overflow:auto;",
        });

        const btnRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
        const copyOutBtn = el("button", {
          text: "📋 复制替换结果",
          css: "padding:6px 12px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
        });
        copyOutBtn.type = "button";
        copyOutBtn.addEventListener("click", () => copyText(outBox.textContent || "", "替换结果"));

        const dlJsonBtn = el("button", {
          text: "⬇️ 提取命中导出 JSON",
          css: "padding:6px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.45);color:inherit;cursor:pointer;font-size:12px;",
        });
        dlJsonBtn.type = "button";
        dlJsonBtn.addEventListener("click", () => {
          const r = runRegexMatches(pattern, flags, sampleText);
          const blob = new Blob([JSON.stringify(r.matches, null, 2)], { type: "application/json;charset=utf-8" });
          downloadBlob("regex-matches.json", blob);
          ctx.toast(`已导出 ${r.matches.length} 条命中记录为 JSON`);
        });

        btnRow.append(copyOutBtn, dlJsonBtn);

        const updateOut = () => {
          const r = runRegexReplace(pattern, flags, sampleText, replaceTpl);
          outBox.textContent = r.ok ? r.output : `错误：${r.error}`;
        };
        updateOut();
        bodyHost.append(repRow, outBox, btnRow);
        return;
      }

      if (activeTab === "logs") {
        const ctrl = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
        const presets: Array<{ id: LogParserPresetId; label: string; sample: string }> = [
          { id: "nginx", label: "Nginx / Apache 访问日志", sample: REGEX_PRESETS[0].sample },
          {
            id: "kv",
            label: "Key=Value / Logfmt 日志",
            sample: `ts=2026-12-11T10:00:01Z level=INFO service=worker latency_ms=14 msg="sync ok"\nts=2026-12-11T10:00:05Z level=WARN service=auth retry=2 msg="token expired"`,
          },
          { id: "emails", label: "批量提取邮箱与域名", sample: REGEX_PRESETS[2].sample },
          { id: "urls", label: "批量提取 URL 结构", sample: REGEX_PRESETS[3].sample },
          { id: "ipv4", label: "提取 IPv4 频次排行", sample: REGEX_PRESETS[0].sample },
        ];
        for (const p of presets) {
          const active = logPreset === p.id;
          const b = el("button", {
            text: p.label,
            css: `padding:5px 10px;border-radius:8px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,0.25)"};background:${active ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.34)"};color:inherit;cursor:pointer;font-size:11.5px;`,
          });
          b.type = "button";
          b.addEventListener("click", () => {
            logPreset = p.id;
            logInput = p.sample;
            renderBody();
          });
          ctrl.appendChild(b);
        }

        const logArea = el("textarea", {
          css: "width:100%;box-sizing:border-box;min-height:92px;padding:9px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.45);color:inherit;font-family:monospace;font-size:12px;",
        });
        logArea.value = logInput;

        const tableWrap = el("div", { css: "overflow:auto;border-radius:10px;border:1px solid rgba(148,163,184,0.2);background:rgba(15,23,42,0.32);" });
        const summaryRow = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;" });

        const renderTable = () => {
          const parsed = parseStructuredLogs(logInput, logPreset);
          summaryRow.replaceChildren();
          summaryRow.appendChild(
            el("span", {
              text: `已解析 ${parsed.rows.length} 条记录（命中 ${parsed.matchedLines} / ${parsed.totalLines} 行）`,
              css: "font-weight:700;color:#6ee7b7;",
            }),
          );
          const csvBtn = el("button", {
            text: "⬇️ 导出 CSV 表格",
            css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
          });
          csvBtn.type = "button";
          csvBtn.addEventListener("click", () => {
            const csv = rowsToCsv(parsed.columns, parsed.rows);
            downloadBlob(`parsed-${logPreset}.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
            ctx.toast("已导出结构化日志 CSV");
          });
          summaryRow.appendChild(csvBtn);

          tableWrap.replaceChildren();
          if (parsed.rows.length === 0) {
            tableWrap.appendChild(el("div", { text: "当前文本未命中该日志格式。", css: "padding:14px;opacity:.68;" }));
            return;
          }
          const table = el("table", { css: "width:100%;border-collapse:collapse;font-size:12px;font-family:monospace;" });
          const thead = el("thead");
          const hr = el("tr", { css: "background:rgba(15,23,42,0.65);text-align:left;" });
          for (const col of parsed.columns) {
            hr.appendChild(el("th", { text: col, css: "padding:7px 9px;border-bottom:1px solid rgba(148,163,184,0.2);" }));
          }
          thead.appendChild(hr);
          const tbody = el("tbody");
          for (const r of parsed.rows.slice(0, 120)) {
            const tr = el("tr", { css: "border-bottom:1px solid rgba(148,163,184,0.1);" });
            for (const col of parsed.columns) {
              tr.appendChild(el("td", { text: r[col] || "", css: "padding:6px 9px;" }));
            }
            tbody.appendChild(tr);
          }
          table.append(thead, tbody);
          tableWrap.appendChild(table);
        };

        logArea.addEventListener("input", () => {
          logInput = logArea.value;
          renderTable();
        });
        renderTable();
        bodyHost.append(ctrl, logArea, summaryRow, tableWrap);
        return;
      }

      // activeTab === "tests"
      const suite = runRegexTests(pattern, flags, testCases);
      const head = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" });
      head.appendChild(
        el("span", {
          text: suite.ok
            ? `测试通过：${suite.passedCount} / ${suite.verdicts.length}`
            : `无法执行：${suite.error}`,
          css: `font-weight:700;color:${suite.ok && suite.passedCount === suite.verdicts.length ? "#34d399" : "#fbbf24"};`,
        }),
      );
      const addCaseBtn = el("button", {
        text: "+ 新增测试用例",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
      });
      addCaseBtn.type = "button";
      addCaseBtn.addEventListener("click", () => {
        testCases = [...testCases, { id: `tc-${Date.now()}`, input: "", expectMatch: true }];
        renderBody();
      });
      head.appendChild(addCaseBtn);
      bodyHost.appendChild(head);

      const list = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
      testCases.forEach((tc, idx) => {
        const verdict = suite.verdicts[idx];
        const row = el("div", {
          css: `display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,0.38);border:1px solid ${verdict?.passed ? "rgba(52,211,153,0.45)" : "rgba(248,113,113,0.45)"};`,
        });
        row.appendChild(
          el("span", {
            text: verdict?.passed ? "✅ PASS" : "❌ FAIL",
            css: `font-weight:700;font-size:11.5px;min-width:54px;color:${verdict?.passed ? "#34d399" : "#fca5a5"};`,
          }),
        );
        const sel = el("select", {
          css: "padding:5px 7px;border-radius:7px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:11.5px;",
        });
        const o1 = el("option", { text: "应当匹配" });
        o1.value = "1";
        o1.selected = tc.expectMatch;
        const o2 = el("option", { text: "不应匹配" });
        o2.value = "0";
        o2.selected = !tc.expectMatch;
        sel.append(o1, o2);
        sel.addEventListener("change", () => {
          tc.expectMatch = sel.value === "1";
          renderBody();
        });

        const inp = el("input", {
          css: "flex:1;min-width:0;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.5);color:inherit;font-family:monospace;font-size:12px;",
        });
        inp.value = tc.input;
        inp.placeholder = "输入待验证字符串…";
        inp.addEventListener("input", () => {
          tc.input = inp.value;
          renderBody();
        });

        const delBtn = el("button", {
          text: "×",
          css: "border:0;background:none;color:#fca5a5;cursor:pointer;font-size:15px;padding:0 4px;",
        });
        delBtn.type = "button";
        delBtn.addEventListener("click", () => {
          testCases = testCases.filter((x) => x.id !== tc.id);
          renderBody();
        });
        row.append(sel, inp, delBtn);
        list.appendChild(row);
      });
      bodyHost.appendChild(list);
    };

    renderBody();
  };

  render();
  return () => {
    root.replaceChildren();
  };
}
