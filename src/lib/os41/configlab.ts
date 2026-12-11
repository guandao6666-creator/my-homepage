/**
 * Guandao OS 1.12 · 极光配置与数据格式全能转换工坊（Aurora Config & Format Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：JSON / JSONC ↔ YAML ↔ TOML ↔ .env ↔ XML ↔ QueryString 六格式实时互转、键名排序与压缩
 *   - Tab 2：JSONPath / 点路径提取（$.services[*].port / $..port）与全量扁平化键值搜索表
 *   - Tab 3：跨格式语义结构化 Diff + 离线敏感密钥体检与一键脱敏（***REDACTED***）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  auditConfigSecrets,
  CONFIG_FORMATS,
  CONFIG_PRESETS,
  flattenConfig,
  parseConfig,
  queryJsonPath,
  redactConfigSecrets,
  semanticDiffConfigs,
  stringifyConfig,
  type ConfigFormat,
} from "./config-engine";

export const renderConfigLabStudio = (): string =>
  `<div data-configlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initConfigLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-configlab-root]");
  if (!root) return;

  let activeTab: "convert" | "query" | "diff" = "convert";
  let srcFormat: ConfigFormat = "yaml";
  let dstFormat: ConfigFormat = "json";
  let sortKeys = false;
  let compactJson = false;
  let srcText = CONFIG_PRESETS[0].content;

  let diffLeftFmt: ConfigFormat = "yaml";
  let diffRightFmt: ConfigFormat = "json";
  let diffLeftText = CONFIG_PRESETS[0].content;
  let diffRightText = stringifyConfig(
    {
      version: "3.9",
      services: {
        web: { image: "nginx:1.27-alpine", ports: ["8080:80", "8443:443"], restart: "always" },
        api: {
          image: "node:22-alpine",
          environment: { NODE_ENV: "production", PORT: 3001 },
          depends_on: ["db", "redis"],
        },
      },
    },
    "json",
  );

  let queryExpr = "$..image";
  let flatFilter = "";

  const shell = el("div", {
    css: "height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;box-sizing:border-box;overflow:hidden;font-size:12px;",
  });

  const navBar = el("div", {
    css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.10);",
  });
  const tabWrap = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
  const tConvert = el("button", { text: "🔀 六格式实时互转" });
  const tQuery = el("button", { text: "🔎 JSONPath 与扁平表" });
  const tDiff = el("button", { text: "⚖️ 跨格式 Diff & 密钥脱敏" });
  [tConvert, tQuery, tDiff].forEach((b) => (b.type = "button"));
  tabWrap.append(tConvert, tQuery, tDiff);

  const presetSel = el("select", {
    css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.88);color:inherit;font-size:11.5px;",
  });
  const p0 = el("option", { text: "加载实战配置模板…" });
  p0.value = "";
  presetSel.append(p0);
  for (const p of CONFIG_PRESETS) {
    const o = el("option", { text: p.label });
    o.value = p.id;
    presetSel.append(o);
  }
  presetSel.addEventListener("change", () => {
    const found = CONFIG_PRESETS.find((x) => x.id === presetSel.value);
    if (!found) return;
    srcFormat = found.format;
    srcText = found.content;
    if (dstFormat === srcFormat) dstFormat = srcFormat === "json" ? "yaml" : "json";
    presetSel.value = "";
    ctx.toast(`已载入模板：${found.label}`);
    render();
  });

  navBar.append(tabWrap, presetSel);
  const body = el("div", { css: "flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:8px;" });
  shell.append(navBar, body);
  root.replaceChildren(shell);

  const selCss =
    "padding:4px 8px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.88);color:inherit;font-size:11.5px;";
  const btnCss =
    "padding:4px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  const areaCss =
    "width:100%;flex:1;min-height:0;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(2,6,23,.55);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.5;resize:none;";

  function makeFormatSelect(val: ConfigFormat, onChange: (f: ConfigFormat) => void): HTMLSelectElement {
    const s = el("select", { css: selCss });
    for (const f of Object.values(CONFIG_FORMATS)) {
      const o = el("option", { text: f.label });
      o.value = f.id;
      o.selected = f.id === val;
      s.append(o);
    }
    s.addEventListener("change", () => onChange(s.value as ConfigFormat));
    return s;
  }

  function renderConvertTab(): void {
    const controls = el("div", {
      css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);",
    });

    const sSel = makeFormatSelect(srcFormat, (f) => {
      srcFormat = f;
      recompute();
    });
    const swapBtn = el("button", { text: "⇄ 互换", css: btnCss });
    swapBtn.type = "button";
    const dSel = makeFormatSelect(dstFormat, (f) => {
      dstFormat = f;
      recompute();
    });

    const sortLbl = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer;" });
    const sortCb = el("input");
    sortCb.type = "checkbox";
    sortCb.checked = sortKeys;
    sortCb.addEventListener("change", () => {
      sortKeys = sortCb.checked;
      recompute();
    });
    sortLbl.append(sortCb, el("span", { text: "按键名排序" }));

    const cmpLbl = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer;" });
    const cmpCb = el("input");
    cmpCb.type = "checkbox";
    cmpCb.checked = compactJson;
    cmpCb.addEventListener("change", () => {
      compactJson = cmpCb.checked;
      recompute();
    });
    cmpLbl.append(cmpCb, el("span", { text: "压缩 JSON" }));

    const copyBtn = el("button", { text: "📋 复制结果", css: btnCss });
    const dlBtn = el("button", { text: "⬇ 下载文件", css: btnCss });
    const notesBtn = el("button", { text: "📝 存 Notes", css: btnCss });
    [copyBtn, dlBtn, notesBtn].forEach((b) => (b.type = "button"));

    controls.append(
      el("span", { text: "源格式:" }),
      sSel,
      swapBtn,
      el("span", { text: "目标:" }),
      dSel,
      sortLbl,
      cmpLbl,
      el("span", { css: "margin-left:auto;" }),
      copyBtn,
      dlBtn,
      notesBtn,
    );

    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:10px;",
    });
    const leftCol = el("div", { css: "display:flex;flex-direction:column;gap:5px;min-height:0;" });
    const rightCol = el("div", { css: "display:flex;flex-direction:column;gap:5px;min-height:0;" });

    const leftMeta = el("div", { css: "font-size:11px;opacity:.75;display:flex;justify-content:space-between;" });
    const rightMeta = el("div", { css: "font-size:11px;opacity:.75;display:flex;justify-content:space-between;" });

    const leftArea = el("textarea", { css: areaCss });
    leftArea.value = srcText;
    const rightArea = el("textarea", { css: areaCss });
    rightArea.readOnly = true;

    const statusBar = el("div", {
      css: "padding:6px 10px;border-radius:8px;background:rgba(15,23,42,.35);border:1px solid rgba(255,255,255,.08);font-size:11.5px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;",
    });

    let lastOutput = "";

    function recompute() {
      srcText = leftArea.value;
      const secrets = auditConfigSecrets(srcText);
      leftMeta.textContent = `输入 (${CONFIG_FORMATS[srcFormat].label}) · ${srcText.length} 字符`;
      try {
        const parsed = parseConfig(srcText, srcFormat);
        lastOutput = stringifyConfig(parsed, dstFormat, { sortKeys, compact: compactJson });
        rightArea.value = lastOutput;
        rightMeta.textContent = `输出 (${CONFIG_FORMATS[dstFormat].label}) · ${lastOutput.length} 字符`;
        const flatCount = flattenConfig(parsed).length;
        statusBar.style.borderColor = secrets.length ? "rgba(251,191,36,.45)" : "rgba(52,211,153,.35)";
        statusBar.textContent = secrets.length
          ? `✅ 转换成功 · 共 ${flatCount} 个叶子字段 · ⚠️ 检测到 ${secrets.length} 处疑似明文密钥（可切到「密钥脱敏」一键打码）`
          : `✅ 转换成功 · 共 ${flatCount} 个叶子字段 · 未发现明显敏感密钥泄露`;
      } catch (err) {
        lastOutput = "";
        rightArea.value = "";
        statusBar.style.borderColor = "rgba(248,113,113,.5)";
        statusBar.textContent = `❌ 解析失败：${err instanceof Error ? err.message : String(err)}`;
      }
    }

    leftArea.addEventListener("input", recompute);
    swapBtn.addEventListener("click", () => {
      if (!lastOutput) return;
      const tmp = srcFormat;
      srcFormat = dstFormat;
      dstFormat = tmp;
      srcText = lastOutput;
      renderConvertTab();
    });
    copyBtn.addEventListener("click", async () => {
      if (!lastOutput) return;
      await navigator.clipboard?.writeText(lastOutput).catch(() => {});
      ctx.toast("已复制转换结果");
    });
    dlBtn.addEventListener("click", () => {
      if (!lastOutput) return;
      const meta = CONFIG_FORMATS[dstFormat];
      downloadBlob(`config-converted.${meta.ext}`, new Blob([lastOutput], { type: `${meta.mime};charset=utf-8` }));
      ctx.toast(`已下载 config-converted.${meta.ext}`);
    });
    notesBtn.addEventListener("click", () => {
      if (!lastOutput) return;
      const md = `# 配置转换 (${CONFIG_FORMATS[srcFormat].label} → ${CONFIG_FORMATS[dstFormat].label})\n\n\`\`\`${dstFormat}\n${lastOutput}\n\`\`\``;
      saveMarkdownToNotes({ title: `配置快照 (${dstFormat.toUpperCase()})`, body: md, tags: ["配置工坊", dstFormat] });
      ctx.toast("已保存配置快照至 Guandao Notes");
    });

    leftCol.append(leftMeta, leftArea);
    rightCol.append(rightMeta, rightArea);
    grid.append(leftCol, rightCol);
    body.replaceChildren(controls, grid, statusBar);
    recompute();
  }

  function renderQueryTab(): void {
    const top = el("div", {
      css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);",
    });
    const qIn = el("input", {
      css: "flex:1;min-width:180px;padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(0,0,0,.28);color:inherit;font-family:monospace;font-size:12px;",
    });
    qIn.value = queryExpr;
    qIn.placeholder = "输入路径：如 $.services.api.environment.PORT 或 $.services[*].image 或 $..image";

    const fIn = el("input", {
      css: "width:170px;padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:11.5px;",
    });
    fIn.value = flatFilter;
    fIn.placeholder = "筛选扁平路径关键词…";
    top.append(el("span", { text: "JSONPath:" }), qIn, fIn);

    const grid = el("div", { css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1.25fr;gap:10px;" });
    const qOut = el("textarea", { css: areaCss });
    qOut.readOnly = true;
    const flatBox = el("div", {
      css: "overflow:auto;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(2,6,23,.48);padding:8px;display:flex;flex-direction:column;gap:4px;",
    });

    function runQuery() {
      queryExpr = qIn.value;
      flatFilter = fIn.value.trim().toLowerCase();
      try {
        const parsed = parseConfig(srcText, srcFormat);
        const hits = queryJsonPath(parsed, queryExpr);
        qOut.value = JSON.stringify(hits.length === 1 ? hits[0] : hits, null, 2);

        const flat = flattenConfig(parsed).filter(
          (row) =>
            !flatFilter ||
            row.path.toLowerCase().includes(flatFilter) ||
            row.value.toLowerCase().includes(flatFilter),
        );
        flatBox.replaceChildren();
        flatBox.append(
          el("div", {
            text: `扁平键值表（显示 ${flat.length} 项 · 点击任意行复制路径）`,
            css: "font-size:11px;opacity:.7;margin-bottom:4px;",
          }),
        );
        for (const row of flat.slice(0, 200)) {
          const item = el("button", {
            css: "display:flex;align-items:center;gap:8px;padding:5px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.03);color:inherit;font-family:monospace;font-size:11.5px;text-align:left;cursor:pointer;",
          });
          item.type = "button";
          item.append(
            el("span", { text: row.path, css: "color:#38bdf8;flex:1;word-break:break-all;" }),
            el("span", {
              text: row.type,
              css: "font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.08);opacity:.75;",
            }),
            el("span", { text: row.value, css: "max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" }),
          );
          item.addEventListener("click", async () => {
            qIn.value = row.path;
            await navigator.clipboard?.writeText(`${row.path} = ${row.value}`).catch(() => {});
            ctx.toast(`已复制 ${row.path}`);
            runQuery();
          });
          flatBox.append(item);
        }
      } catch (err) {
        qOut.value = `解析当前配置失败：${err instanceof Error ? err.message : String(err)}`;
        flatBox.replaceChildren(el("div", { text: "请先在「六格式互转」中提供合法配置内容", css: "opacity:.7;" }));
      }
    }

    qIn.addEventListener("input", runQuery);
    fIn.addEventListener("input", runQuery);

    grid.append(qOut, flatBox);
    body.replaceChildren(top, grid);
    runQuery();
  }

  function renderDiffTab(): void {
    const top = el("div", {
      css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);",
    });
    const lSel = makeFormatSelect(diffLeftFmt, (f) => {
      diffLeftFmt = f;
      computeDiff();
    });
    const rSel = makeFormatSelect(diffRightFmt, (f) => {
      diffRightFmt = f;
      computeDiff();
    });
    const redactBtn = el("button", {
      text: "🛡️ 一键脱敏左侧敏感密钥",
      css: "padding:4px 10px;border-radius:7px;border:1px solid rgba(251,191,36,.48);background:rgba(251,191,36,.18);color:inherit;font-size:11.5px;font-weight:600;cursor:pointer;margin-left:auto;",
    });
    redactBtn.type = "button";
    top.append(el("span", { text: "基线 A:" }), lSel, el("span", { text: "对比 B:" }), rSel, redactBtn);

    const areas = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;height:44%;" });
    const aArea = el("textarea", { css: areaCss });
    aArea.value = diffLeftText;
    const bArea = el("textarea", { css: areaCss });
    bArea.value = diffRightText;
    areas.append(aArea, bArea);

    const resultGrid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:1.25fr .75fr;gap:8px;",
    });
    const diffOut = el("div", {
      css: "overflow:auto;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(2,6,23,.5);padding:8px;display:flex;flex-direction:column;gap:5px;",
    });
    const secOut = el("div", {
      css: "overflow:auto;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(2,6,23,.5);padding:8px;display:flex;flex-direction:column;gap:5px;",
    });

    function computeDiff() {
      diffLeftText = aArea.value;
      diffRightText = bArea.value;

      // 敏感密钥体检
      const findings = auditConfigSecrets(diffLeftText);
      secOut.replaceChildren();
      secOut.append(
        el("strong", {
          text: findings.length ? `⚠️ 敏感密钥体检（发现 ${findings.length} 处风险）` : "🛡️ 敏感密钥体检（安全通过）",
          css: `font-size:12px;color:${findings.length ? "#fbbf24" : "#34d399"};`,
        }),
      );
      if (!findings.length) {
        secOut.append(
          el("div", { text: "基线 A 中未发现硬编码 AWS/GitHub/API Key、JWT 或明文数据库密码。", css: "font-size:11.5px;opacity:.75;" }),
        );
      } else {
        for (const f of findings) {
          const card = el("div", {
            css: "padding:6px 8px;border-radius:7px;background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);font-size:11px;",
          });
          card.append(
            el("div", { text: `第 ${f.line} 行 · [${f.severity === "high" ? "高危" : "中危"}] ${f.rule}`, css: "font-weight:700;" }),
            el("div", { text: f.snippet, css: "font-family:monospace;opacity:.85;margin-top:2px;" }),
          );
          secOut.append(card);
        }
      }

      // 跨格式语义 Diff
      diffOut.replaceChildren();
      try {
        const leftObj = parseConfig(diffLeftText, diffLeftFmt);
        const rightObj = parseConfig(diffRightText, diffRightFmt);
        const diffs = semanticDiffConfigs(leftObj, rightObj);
        diffOut.append(
          el("strong", {
            text: diffs.length
              ? `⚖️ 跨格式语义差异（共 ${diffs.length} 处变动，已忽略格式与键序差异）`
              : "✅ 两份配置在语义结构上完全一致！",
            css: "font-size:12px;",
          }),
        );
        const KIND_COLOR: Record<string, { label: string; color: string }> = {
          added: { label: "+ 新增", color: "#34d399" },
          removed: { label: "- 删除", color: "#f87171" },
          changed: { label: "~ 变更", color: "#38bdf8" },
          type_changed: { label: "! 类型变更", color: "#fbbf24" },
        };
        for (const d of diffs) {
          const meta = KIND_COLOR[d.kind];
          const row = el("div", {
            css: "padding:5px 8px;border-radius:7px;background:rgba(255,255,255,.04);font-family:monospace;font-size:11px;display:flex;flex-direction:column;gap:2px;",
          });
          const head = el("div", { css: "display:flex;gap:8px;align-items:center;" });
          head.append(
            el("span", { text: meta.label, css: `color:${meta.color};font-weight:700;` }),
            el("span", { text: d.path }),
          );
          row.append(head);
          if (d.before !== undefined && d.after !== undefined) {
            row.append(el("div", { text: `${d.before}  →  ${d.after}`, css: "opacity:.82;" }));
          } else if (d.after !== undefined) {
            row.append(el("div", { text: `值：${d.after}`, css: "color:#34d399;opacity:.9;" }));
          } else if (d.before !== undefined) {
            row.append(el("div", { text: `原值：${d.before}`, css: "color:#f87171;opacity:.9;" }));
          }
          diffOut.append(row);
        }
      } catch (err) {
        diffOut.append(
          el("div", {
            text: `❌ 无法语义对比：${err instanceof Error ? err.message : String(err)}`,
            css: "color:#f87171;",
          }),
        );
      }
    }

    aArea.addEventListener("input", computeDiff);
    bArea.addEventListener("input", computeDiff);
    redactBtn.addEventListener("click", () => {
      const redacted = redactConfigSecrets(aArea.value);
      if (redacted === aArea.value) {
        ctx.toast("未检测到需要脱敏的明文密钥");
        return;
      }
      aArea.value = redacted;
      computeDiff();
      ctx.toast("已将基线 A 中的敏感密钥替换为 ***REDACTED*** 🛡️");
    });

    resultGrid.append(diffOut, secOut);
    body.replaceChildren(top, areas, resultGrid);
    computeDiff();
  }

  function render() {
    const mk = (on: boolean) =>
      `padding:5px 11px;border-radius:8px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.05)"};color:inherit;font-size:12px;font-weight:${on ? "700" : "500"};cursor:pointer;`;
    tConvert.style.cssText = mk(activeTab === "convert");
    tQuery.style.cssText = mk(activeTab === "query");
    tDiff.style.cssText = mk(activeTab === "diff");
    if (activeTab === "convert") renderConvertTab();
    else if (activeTab === "query") renderQueryTab();
    else renderDiffTab();
  }

  tConvert.addEventListener("click", () => {
    activeTab = "convert";
    render();
  });
  tQuery.addEventListener("click", () => {
    activeTab = "query";
    render();
  });
  tDiff.addEventListener("click", () => {
    activeTab = "diff";
    render();
  });

  render();
}
