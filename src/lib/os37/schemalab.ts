/**
 * Guandao OS 1.8 · 极光数据结构与 Cron/API 工坊（Aurora Schema & Cron Studio）
 *
 * 100% 纯 DOM API 构建，零外部依赖、零 HTML/URL 安全汇：
 * - Tab 1：JSON → TypeScript / Zod / JSON Schema / Go Struct / Python Dataclass / SQL DDL
 * - Tab 2：5 段标准 Cron 可视化构建 + 自然中文解释 + 精确未来 10 次触发时间仿真
 * - Tab 3：cURL 解析 → Fetch / Python requests / Go net/http 转换 + HTTP 状态码速查
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  convertCurlToCode,
  describeCronZh,
  generateSchemaCode,
  HTTP_STATUS_REF,
  nextCronRuns,
  parseCurlCommand,
  type SchemaTarget,
} from "./schema-engine";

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

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

const SAMPLE_JSON = JSON.stringify(
  {
    id: "550e8400-e29b-41d4-a716-446655440000",
    name: "Guandao OS",
    version: 1.8,
    active: true,
    ownerEmail: "dev@guandao.xin",
    homepage: "https://guandao.xin",
    updatedAt: "2026-12-10T10:30:00Z",
    tags: ["desktop", "cloud", "astro"],
    metrics: { stars: 1280, latencyMs: 18.5, note: null },
  },
  null,
  2,
);

const SAMPLE_CURL = `curl -X POST 'https://api.guandao.xin/v1/tasks' \\
  -H 'Authorization: Bearer sk_live_demo_token' \\
  -H 'Content-Type: application/json' \\
  -d '{"title":"发布 1.8.0 正式版","priority":"high","tags":["release","os"]}'`;

const CRON_PRESETS: Array<{ label: string; expr: string }> = [
  { label: "每 5 分钟", expr: "*/5 * * * *" },
  { label: "每小时整点", expr: "0 * * * *" },
  { label: "每天 03:00 备份", expr: "0 3 * * *" },
  { label: "工作日 09:30 日报", expr: "30 9 * * 1-5" },
  { label: "每周日 22:00 复盘", expr: "0 22 * * 0" },
  { label: "每月 1 号 00:00", expr: "0 0 1 * *" },
];

export function renderSchemaLabStudio(): string {
  return `<div data-schemalab-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initSchemaLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-schemalab-root]");
  if (!root) return;
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  type SchemaTab = "schema" | "cron" | "curl";
  let activeTab: SchemaTab = "schema";
  let jsonInput = SAMPLE_JSON;
  let rootName = "ApiResponse";
  let target: SchemaTarget = "typescript";
  let cronExpr = "30 9 * * 1-5";
  let tzOffset = 480;
  let curlInput = SAMPLE_CURL;
  let curlLang: "fetch" | "python" | "go" = "fetch";
  let httpFilter = "";

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const tabBar = h("div");
  tabBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
  const tabBtns = new Map<SchemaTab, HTMLButtonElement>();
  const tabs: Array<{ id: SchemaTab; label: string }> = [
    { id: "schema", label: "🧩 JSON → 多语言 Schema" },
    { id: "cron", label: "⏰ Cron 构建与触发仿真" },
    { id: "curl", label: "🌐 cURL 转换与 HTTP 速查" },
  ];
  for (const t of tabs) {
    const btn = h("button", { type: "button" }, t.label);
    btn.style.cssText =
      "padding:5px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;cursor:pointer;";
    btn.addEventListener("click", () => {
      activeTab = t.id;
      render();
    });
    tabBtns.set(t.id, btn);
    tabBar.append(btn);
  }

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;";
  shell.append(tabBar, body);
  root.append(shell);

  const btnCss =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const codeBoxCss =
    "width:100%;height:100%;min-height:260px;box-sizing:border-box;padding:10px;border-radius:11px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.36);color:inherit;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:none;outline:none;";

  function renderSchemaTab() {
    const ctrl = h("div");
    ctrl.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const nameInput = h("input", { type: "text", value: rootName, placeholder: "根类型名" });
    nameInput.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.3);color:inherit;font:inherit;font-size:12px;width:130px;";

    const targets: Array<{ id: SchemaTarget; label: string }> = [
      { id: "typescript", label: "TypeScript" },
      { id: "zod", label: "Zod" },
      { id: "jsonschema", label: "JSON Schema" },
      { id: "go", label: "Go Struct" },
      { id: "python", label: "Python" },
      { id: "sql", label: "SQL DDL" },
    ];
    const targetBtns = new Map<SchemaTarget, HTMLButtonElement>();
    for (const tg of targets) {
      const b = h("button", { type: "button" }, tg.label);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => {
        target = tg.id;
        syncOutput();
      });
      targetBtns.set(tg.id, b);
      ctrl.append(b);
    }

    const copyBtn = h("button", { type: "button" }, "📋 复制代码");
    copyBtn.style.cssText = btnCss;
    const notesBtn = h("button", { type: "button" }, "📝 存 Notes");
    notesBtn.style.cssText =
      "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
    ctrl.prepend(nameInput);
    ctrl.append(copyBtn, notesBtn);

    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:1;min-height:300px;";
    const leftArea = h("textarea", { spellcheck: "false" });
    leftArea.value = jsonInput;
    leftArea.style.cssText = codeBoxCss;

    const rightArea = h("textarea", { readonly: "true", spellcheck: "false" });
    rightArea.style.cssText = codeBoxCss;

    function syncOutput() {
      for (const [id, b] of targetBtns) {
        const on = id === target;
        b.style.background = on ? "rgba(168,85,247,.30)" : "rgba(255,255,255,.07)";
        b.style.borderColor = on ? "rgba(168,85,247,.60)" : "rgba(148,163,184,.28)";
      }
      try {
        rightArea.value = generateSchemaCode(leftArea.value, target, nameInput.value || "RootPayload");
      } catch (err) {
        rightArea.value = `// JSON 解析错误：${err instanceof Error ? err.message : "格式不合法"}`;
      }
    }

    leftArea.addEventListener("input", () => {
      jsonInput = leftArea.value;
      syncOutput();
    });
    nameInput.addEventListener("input", () => {
      rootName = nameInput.value;
      syncOutput();
    });
    copyBtn.addEventListener("click", async () => {
      const ok = await copyText(rightArea.value);
      toast(ok ? "已复制生成的 Schema 代码" : "复制失败");
    });
    notesBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `Schema (${target}): ${rootName || "Payload"}`,
        body: `# ${rootName || "Payload"} (${target})\n\n\`\`\`${target === "jsonschema" ? "json" : target}\n${rightArea.value}\n\`\`\``,
        tags: ["Schema", "开发工具"],
      });
      toast("已保存到 Guandao Notes");
    });

    syncOutput();
    split.append(leftArea, rightArea);
    body.append(ctrl, split);
  }

  function renderCronTab() {
    const presets = h("div");
    presets.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    for (const p of CRON_PRESETS) {
      const b = h("button", { type: "button" }, `${p.label} (${p.expr})`);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => {
        cronExpr = p.expr;
        render();
      });
      presets.append(b);
    }

    const exprRow = h("div");
    exprRow.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;";
    const exprInput = h("input", { type: "text", value: cronExpr, placeholder: "分 时 日 月 周（如 30 9 * * 1-5）" });
    exprInput.style.cssText =
      "flex:1;min-width:220px;padding:8px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.3);background:rgba(15,23,42,.35);color:inherit;font:600 15px ui-monospace,monospace;";

    const tzSel = h("select");
    tzSel.style.cssText =
      "padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
    for (const z of [
      { v: "480", label: "Asia/Shanghai (UTC+8)" },
      { v: "0", label: "UTC (Cloudflare Workers 默认)" },
      { v: "-480", label: "America/Los_Angeles (UTC-8)" },
    ]) {
      const o = h("option", { value: z.v }, z.label);
      if (Number(z.v) === tzOffset) o.selected = true;
      tzSel.append(o);
    }

    const copyBtn = h("button", { type: "button" }, "📋 复制表达式");
    copyBtn.style.cssText = btnCss;
    copyBtn.addEventListener("click", async () => {
      const ok = await copyText(exprInput.value.trim());
      toast(ok ? "已复制 Cron 表达式" : "复制失败");
    });
    exprRow.append(exprInput, tzSel, copyBtn);

    const descCard = h("div");
    descCard.style.cssText =
      "padding:10px 14px;border-radius:12px;background:rgba(168,85,247,.16);border:1px solid rgba(168,85,247,.36);font-size:13.5px;font-weight:600;";

    const runsCard = h("div");
    runsCard.style.cssText =
      "padding:10px 14px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:5px;";

    function syncCron() {
      runsCard.replaceChildren();
      try {
        descCard.textContent = `语义解释：${describeCronZh(exprInput.value)}`;
        descCard.style.borderColor = "rgba(168,85,247,.42)";
        const runs = nextCronRuns(exprInput.value, 10, new Date(), tzOffset);
        runsCard.append(h("strong", undefined, "接下来 10 次触发时间："));
        runs.forEach((r, idx) => {
          const line = h("div", undefined, `${String(idx + 1).padStart(2, "0")}.  ${r}`);
          line.style.cssText = "font-family:ui-monospace,monospace;font-size:12.5px;opacity:.92;";
          runsCard.append(line);
        });
      } catch (err) {
        descCard.textContent = `表达式错误：${err instanceof Error ? err.message : "格式不合法"}`;
        descCard.style.borderColor = "rgba(248,113,113,.55)";
      }
    }

    exprInput.addEventListener("input", () => {
      cronExpr = exprInput.value;
      syncCron();
    });
    tzSel.addEventListener("change", () => {
      tzOffset = Number(tzSel.value);
      syncCron();
    });

    const cheat = h(
      "div",
      undefined,
      "字段顺序：[分 0-59] [时 0-23] [日 1-31] [月 1-12/JAN-DEC] [周 0-6/SUN-SAT]  ·  支持 * / , -",
    );
    cheat.style.cssText = "font-size:11.5px;opacity:.72;";

    syncCron();
    body.append(presets, exprRow, descCard, runsCard, cheat);
  }

  function renderCurlTab() {
    const ctrl = h("div");
    ctrl.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const langBtns = new Map<typeof curlLang, HTMLButtonElement>();
    for (const l of [
      { id: "fetch" as const, label: "JavaScript fetch" },
      { id: "python" as const, label: "Python requests" },
      { id: "go" as const, label: "Go net/http" },
    ]) {
      const b = h("button", { type: "button" }, l.label);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => {
        curlLang = l.id;
        syncCurl();
      });
      langBtns.set(l.id, b);
      ctrl.append(b);
    }
    const copyBtn = h("button", { type: "button" }, "📋 复制代码");
    copyBtn.style.cssText = btnCss;
    ctrl.append(copyBtn);

    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;min-height:210px;";
    const inArea = h("textarea", { spellcheck: "false" });
    inArea.value = curlInput;
    inArea.style.cssText = codeBoxCss.replace("260px", "190px");
    const outArea = h("textarea", { readonly: "true", spellcheck: "false" });
    outArea.style.cssText = inArea.style.cssText;

    const metaLine = h("div");
    metaLine.style.cssText = "font-size:11.5px;opacity:.82;";

    function syncCurl() {
      for (const [id, b] of langBtns) {
        const on = id === curlLang;
        b.style.background = on ? "rgba(56,189,248,.28)" : "rgba(255,255,255,.07)";
        b.style.borderColor = on ? "rgba(56,189,248,.58)" : "rgba(148,163,184,.28)";
      }
      const parsed = parseCurlCommand(inArea.value);
      metaLine.textContent = `解析结果：${parsed.method} ${parsed.url} · ${parsed.headers.length} 个请求头${parsed.body ? " · 含请求体" : ""}`;
      outArea.value = convertCurlToCode(parsed, curlLang);
    }

    inArea.addEventListener("input", () => {
      curlInput = inArea.value;
      syncCurl();
    });
    copyBtn.addEventListener("click", async () => {
      const ok = await copyText(outArea.value);
      toast(ok ? "已复制请求代码" : "复制失败");
    });
    syncCurl();
    split.append(inArea, outArea);

    // Searchable HTTP status cheat sheet
    const refHead = h("div");
    refHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;";
    refHead.append(h("strong", undefined, "📖 常用 HTTP 状态码速查"));
    const qInput = h("input", { type: "search", value: httpFilter, placeholder: "搜索状态码或含义（如 429 / 缓存）…" });
    qInput.style.cssText =
      "padding:4px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.3);color:inherit;font:inherit;font-size:12px;width:220px;";
    refHead.append(qInput);

    const refGrid = h("div");
    refGrid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px;";
    const renderRef = () => {
      refGrid.replaceChildren();
      const kw = httpFilter.trim().toLowerCase();
      for (const item of HTTP_STATUS_REF) {
        if (
          kw &&
          !String(item.code).includes(kw) &&
          !item.name.toLowerCase().includes(kw) &&
          !item.desc.toLowerCase().includes(kw)
        ) {
          continue;
        }
        const card = h("div");
        card.style.cssText =
          "padding:7px 9px;border-radius:9px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.18);font-size:11.5px;";
        const color =
          item.code < 300 ? "#34d399" : item.code < 400 ? "#38bdf8" : item.code < 500 ? "#fbbf24" : "#f87171";
        const codeEl = h("strong", undefined, `${item.code} ${item.name}`);
        codeEl.style.color = color;
        const dEl = h("div", undefined, item.desc);
        dEl.style.cssText = "opacity:.82;margin-top:2px;";
        card.append(codeEl, dEl);
        refGrid.append(card);
      }
    };
    qInput.addEventListener("input", () => {
      httpFilter = qInput.value;
      renderRef();
    });
    renderRef();

    body.append(ctrl, metaLine, split, refHead, refGrid);
  }

  function render() {
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(168,85,247,.28)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(168,85,247,.58)" : "rgba(148,163,184,.28)";
      b.style.fontWeight = on ? "600" : "400";
    }
    body.replaceChildren();
    if (activeTab === "schema") renderSchemaTab();
    else if (activeTab === "cron") renderCronTab();
    else renderCurlTab();
  }

  render();
}
