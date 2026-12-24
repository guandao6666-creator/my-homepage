/**
 * Guandao OS 1.13 · 极光 API 调试与协议工坊（Aurora API & HTTP Workbench）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：HTTP 请求调试台 + 本地集合管理 + 实时 fetch() 响应与耗时/字节/JSON 树检查 + 代码导出
 *   - Tab 2：离线 HTTP Header / Cache-Control / Set-Cookie / Bearer JWT / CORS 安全审计
 *   - Tab 3：确定性种子驱动离线 REST Mock 数据生成器（JSON / NDJSON / SQL INSERT）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildRequestUrl,
  DEFAULT_API_COLLECTION,
  DEFAULT_MOCK_SCHEMA,
  formatMockOutput,
  generateCodeSnippet,
  generateMockRecords,
  HEADER_AUDIT_SAMPLES,
  HTTP_METHODS,
  inspectHttpHeaders,
  type ApiRequestDraft,
  type BodyMode,
  type HttpMethod,
} from "./api-engine";

const STORAGE_KEY = "guandao.apilab.collection.v1";

export const renderApiLabStudio = (): string =>
  `<div data-apilab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function loadCollection(): ApiRequestDraft[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_API_COLLECTION.map((d) => structuredClone(d));
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as ApiRequestDraft[];
  } catch {
    /* ignore */
  }
  return DEFAULT_API_COLLECTION.map((d) => structuredClone(d));
}

function saveCollection(list: ApiRequestDraft[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function initApiLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-apilab-root]");
  if (!root) return;

  let activeTab: "runner" | "inspector" | "mock" = "runner";
  let collection = loadCollection();
  let selectedId = collection[0].id;
  let reqSubTab: "params" | "headers" | "body" | "code" = "params";
  let codeLang: "curl" | "fetch" | "python" | "httpie" | "markdown" = "curl";
  let sending = false;
  let lastResp: {
    ok: boolean;
    status: number;
    statusText: string;
    durationMs: number;
    sizeBytes: number;
    headers: Array<[string, string]>;
    bodyText: string;
    prettyJson: string | null;
    errorHint?: string;
  } | null = null;
  let respSubTab: "body" | "headers" = "body";

  let rawHeaderInput = HEADER_AUDIT_SAMPLES[0].raw;
  let mockSchema = DEFAULT_MOCK_SCHEMA;
  let mockCount = 8;
  let mockSeed = 2026;
  let mockFormat: "json" | "ndjson" | "sql" = "json";
  let mockTable = "users";

  const currentDraft = (): ApiRequestDraft =>
    collection.find((d) => d.id === selectedId) || collection[0];

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.65)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:6px 9px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  async function executeRequest() {
    const draft = currentDraft();
    const targetUrl = buildRequestUrl(draft.url, draft.queryParams);
    if (!targetUrl) {
      ctx.toast("请填写请求 URL");
      return;
    }
    if (!targetUrl.startsWith("/") && !targetUrl.startsWith("https://") && !targetUrl.startsWith("http://")) {
      ctx.toast("仅支持相对路径 (/api/...) 或 http(s):// 地址");
      return;
    }

    sending = true;
    render();
    const t0 = performance.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const hdrs = new Headers();
      for (const h of draft.headers) {
        if (h.enabled && h.key.trim()) hdrs.set(h.key.trim(), h.value);
      }
      const init: RequestInit = {
        method: draft.method,
        headers: hdrs,
        signal: controller.signal,
        credentials: targetUrl.startsWith("/") ? "same-origin" : "omit",
      };
      if (draft.method !== "GET" && draft.method !== "HEAD" && draft.bodyMode !== "none") {
        init.body = draft.bodyText;
        if (draft.bodyMode === "json" && !hdrs.has("Content-Type")) {
          hdrs.set("Content-Type", "application/json");
        }
      }
      const res = await fetch(targetUrl, init);
      const durationMs = Math.round(performance.now() - t0);
      const bodyText = await res.text();
      const sizeBytes = new TextEncoder().encode(bodyText).length;
      const respHeaders: Array<[string, string]> = [];
      res.headers.forEach((v, k) => respHeaders.push([k, v]));
      let prettyJson: string | null = null;
      try {
        prettyJson = JSON.stringify(JSON.parse(bodyText), null, 2);
      } catch {
        prettyJson = null;
      }
      lastResp = {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText || (res.ok ? "OK" : "Error"),
        durationMs,
        sizeBytes,
        headers: respHeaders,
        bodyText,
        prettyJson,
      };
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      lastResp = {
        ok: false,
        status: 0,
        statusText: "NETWORK / CORS BLOCKED",
        durationMs,
        sizeBytes: 0,
        headers: [],
        bodyText: err instanceof Error ? err.message : String(err),
        prettyJson: null,
        errorHint:
          "浏览器同源策略（CORS）会拦截未返回 Access-Control-Allow-Origin 的第三方站点。可先测试本站同源接口（如 /api/health），或切到「代码生成」复制 cURL 在终端执行。",
      };
    } finally {
      window.clearTimeout(timer);
      sending = false;
      render();
    }
  }

  function renderRunner(): HTMLElement {
    const draft = currentDraft();
    const grid = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:210px 1fr;gap:10px;",
    });

    // Left sidebar: saved collection
    const side = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:10px;" +
        "background:rgba(15,23,42,0.28);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });
    const sideHead = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
    sideHead.appendChild(el("strong", { text: `请求集合 (${collection.length})`, css: "font-size:12px;" }));
    const addBtn = el("button", { text: "＋ 新建", css: btnCss(false) + "padding:3px 7px;font-size:11px;" });
    addBtn.type = "button";
    addBtn.addEventListener("click", () => {
      const item: ApiRequestDraft = {
        id: `req-${Date.now()}`,
        name: `新接口 ${collection.length + 1}`,
        method: "GET",
        url: "/api/health",
        queryParams: [],
        headers: [{ key: "Accept", value: "application/json", enabled: true }],
        bodyMode: "none",
        bodyText: "",
      };
      collection.push(item);
      selectedId = item.id;
      saveCollection(collection);
      render();
    });
    sideHead.appendChild(addBtn);
    side.appendChild(sideHead);

    for (const item of collection) {
      const active = item.id === draft.id;
      const row = el("div", {
        css:
          `border:1px solid ${active ? "rgba(56,189,248,0.55)" : "rgba(255,255,255,0.08)"};` +
          `background:${active ? "rgba(56,189,248,0.16)" : "rgba(255,255,255,0.03)"};` +
          "border-radius:9px;padding:6px 8px;display:flex;flex-direction:column;gap:2px;cursor:pointer;",
      });
      const rTop = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:4px;" });
      rTop.appendChild(
        el("span", {
          text: item.method,
          css: "font-size:10px;font-weight:700;padding:1px 5px;border-radius:5px;background:rgba(56,189,248,0.2);color:#7dd3fc;",
        }),
      );
      if (collection.length > 1) {
        const delB = el("button", {
          text: "×",
          css: "border:0;background:none;color:inherit;opacity:0.55;cursor:pointer;font-size:13px;line-height:1;",
        });
        delB.type = "button";
        delB.addEventListener("click", (e) => {
          e.stopPropagation();
          collection = collection.filter((x) => x.id !== item.id);
          if (selectedId === item.id) selectedId = collection[0].id;
          saveCollection(collection);
          render();
        });
        rTop.appendChild(delB);
      }
      row.append(
        rTop,
        el("div", { text: item.name, css: "font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" }),
        el("div", { text: item.url, css: "font-size:10.5px;opacity:0.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" }),
      );
      row.addEventListener("click", () => {
        selectedId = item.id;
        render();
      });
      side.appendChild(row);
    }

    const sideFoot = el("div", { css: "margin-top:auto;display:flex;gap:5px;flex-wrap:wrap;" });
    const expBtn = el("button", { text: "导出 JSON", css: btnCss(false) + "flex:1;font-size:11px;padding:4px 6px;" });
    expBtn.type = "button";
    expBtn.addEventListener("click", () => {
      downloadBlob(
        "guandao-api-collection.json",
        new Blob([JSON.stringify(collection, null, 2)], { type: "application/json;charset=utf-8" }),
      );
      ctx.toast("已导出 API 集合 JSON");
    });
    const noteBtn = el("button", { text: "存文档", css: btnCss(false) + "flex:1;font-size:11px;padding:4px 6px;" });
    noteBtn.type = "button";
    noteBtn.addEventListener("click", () => {
      const md = generateCodeSnippet(draft, "markdown");
      saveMarkdownToNotes({ title: `API：${draft.name}`, body: md, tags: ["API", draft.method] });
      ctx.toast("已保存 Markdown 接口文档到 Guandao Notes");
    });
    sideFoot.append(expBtn, noteBtn);
    side.appendChild(sideFoot);

    // Right main workbench
    const main = el("div", { css: "display:flex;flex-direction:column;gap:8px;min-width:0;overflow:auto;" });

    // Name + Method + URL + Send
    const nameIn = el("input", { css: inputCss + "width:100%;font-weight:600;" });
    nameIn.value = draft.name;
    nameIn.placeholder = "接口名称";
    nameIn.addEventListener("input", () => {
      draft.name = nameIn.value;
      saveCollection(collection);
    });

    const urlBar = el("div", { css: "display:flex;gap:6px;align-items:center;" });
    const methodSel = el("select", { css: inputCss + "width:105px;font-weight:700;" });
    for (const m of HTTP_METHODS) {
      const o = document.createElement("option");
      o.value = m;
      o.textContent = m;
      if (m === draft.method) o.selected = true;
      methodSel.appendChild(o);
    }
    methodSel.addEventListener("change", () => {
      draft.method = methodSel.value as HttpMethod;
      saveCollection(collection);
      render();
    });

    const urlIn = el("input", { css: inputCss + "flex:1;font-family:ui-monospace,monospace;" });
    urlIn.value = draft.url;
    urlIn.placeholder = "/api/health 或 https://api.example.com/v1/items";
    urlIn.addEventListener("input", () => {
      draft.url = urlIn.value;
      saveCollection(collection);
    });
    urlIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") void executeRequest();
    });

    const sendBtn = el("button", {
      text: sending ? "发送中…" : "▶ 发送请求",
      css:
        "border:0;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#fff;font-weight:700;" +
        "border-radius:8px;padding:7px 14px;font-size:12px;cursor:pointer;flex-shrink:0;",
    });
    sendBtn.type = "button";
    sendBtn.disabled = sending;
    sendBtn.addEventListener("click", () => void executeRequest());
    urlBar.append(methodSel, urlIn, sendBtn);

    // Sub-tabs for request editor
    const subTabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const subDefs: Array<[typeof reqSubTab, string]> = [
      ["params", `Query 参数 (${draft.queryParams.length})`],
      ["headers", `Headers (${draft.headers.length})`],
      ["body", `Body (${draft.bodyMode})`],
      ["code", "代码生成"],
    ];
    for (const [k, label] of subDefs) {
      const b = el("button", { text: label, css: btnCss(reqSubTab === k) + "padding:4px 9px;font-size:11.5px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        reqSubTab = k;
        render();
      });
      subTabs.appendChild(b);
    }

    const editorCard = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px;" +
        "background:rgba(15,23,42,0.24);display:flex;flex-direction:column;gap:6px;",
    });

    if (reqSubTab === "params" || reqSubTab === "headers") {
      const rows = reqSubTab === "params" ? draft.queryParams : draft.headers;
      for (let idx = 0; idx < rows.length; idx++) {
        const r = rows[idx];
        const line = el("div", { css: "display:flex;gap:6px;align-items:center;" });
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = r.enabled;
        cb.addEventListener("change", () => {
          r.enabled = cb.checked;
          saveCollection(collection);
        });
        const kIn = el("input", { css: inputCss + "flex:1;" });
        kIn.placeholder = reqSubTab === "params" ? "参数名" : "Header 名称";
        kIn.value = r.key;
        kIn.addEventListener("input", () => {
          r.key = kIn.value;
          saveCollection(collection);
        });
        const vIn = el("input", { css: inputCss + "flex:1.4;" });
        vIn.placeholder = "值";
        vIn.value = r.value;
        vIn.addEventListener("input", () => {
          r.value = vIn.value;
          saveCollection(collection);
        });
        const rm = el("button", { text: "×", css: btnCss(false) + "padding:3px 8px;" });
        rm.type = "button";
        rm.addEventListener("click", () => {
          rows.splice(idx, 1);
          saveCollection(collection);
          render();
        });
        line.append(cb, kIn, vIn, rm);
        editorCard.appendChild(line);
      }
      const addRowBtn = el("button", {
        text: reqSubTab === "params" ? "＋ 添加 Query 参数" : "＋ 添加 Header",
        css: btnCss(false) + "align-self:flex-start;font-size:11.5px;padding:4px 9px;",
      });
      addRowBtn.type = "button";
      addRowBtn.addEventListener("click", () => {
        rows.push({ key: "", value: "", enabled: true });
        saveCollection(collection);
        render();
      });
      editorCard.appendChild(addRowBtn);
    } else if (reqSubTab === "body") {
      const modeRow = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
      for (const m of ["none", "json", "form", "raw"] as BodyMode[]) {
        const b = el("button", { text: m.toUpperCase(), css: btnCss(draft.bodyMode === m) + "padding:3px 8px;font-size:11px;" });
        b.type = "button";
        b.addEventListener("click", () => {
          draft.bodyMode = m;
          saveCollection(collection);
          render();
        });
        modeRow.appendChild(b);
      }
      if (draft.bodyMode === "json") {
        const fmtBtn = el("button", { text: "格式化 JSON", css: btnCss(false) + "padding:3px 8px;font-size:11px;margin-left:auto;" });
        fmtBtn.type = "button";
        fmtBtn.addEventListener("click", () => {
          try {
            draft.bodyText = JSON.stringify(JSON.parse(draft.bodyText), null, 2);
            saveCollection(collection);
            render();
            ctx.toast("JSON 已格式化");
          } catch {
            ctx.toast("当前 Body 不是合法的 JSON");
          }
        });
        modeRow.appendChild(fmtBtn);
      }
      editorCard.appendChild(modeRow);
      if (draft.bodyMode !== "none") {
        const ta = el("textarea", {
          css: inputCss + "width:100%;min-height:110px;font-family:ui-monospace,monospace;resize:vertical;",
        });
        ta.value = draft.bodyText;
        ta.placeholder = draft.bodyMode === "json" ? '{"hello": "world"}' : "输入请求体内容…";
        ta.addEventListener("input", () => {
          draft.bodyText = ta.value;
          saveCollection(collection);
        });
        editorCard.appendChild(ta);
      } else {
        editorCard.appendChild(el("div", { text: "当前请求不发送 Body。", css: "font-size:12px;opacity:0.68;" }));
      }
    } else {
      const langRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      for (const l of ["curl", "fetch", "python", "httpie", "markdown"] as const) {
        const b = el("button", { text: l.toUpperCase(), css: btnCss(codeLang === l) + "padding:3px 8px;font-size:11px;" });
        b.type = "button";
        b.addEventListener("click", () => {
          codeLang = l;
          render();
        });
        langRow.appendChild(b);
      }
      const snippet = generateCodeSnippet(draft, codeLang);
      const copyB = el("button", { text: "复制代码", css: btnCss(true) + "margin-left:auto;padding:3px 9px;font-size:11px;" });
      copyB.type = "button";
      copyB.addEventListener("click", () => {
        void navigator.clipboard?.writeText(snippet);
        ctx.toast("已复制到剪贴板");
      });
      langRow.appendChild(copyB);
      const pre = el("pre", {
        text: snippet,
        css:
          "margin:0;padding:9px;border-radius:8px;background:rgba(0,0,0,0.28);font-size:11.5px;" +
          "font-family:ui-monospace,monospace;overflow:auto;max-height:170px;white-space:pre-wrap;",
      });
      editorCard.append(langRow, pre);
    }

    // Response panel
    const respCard = el("div", {
      css:
        "flex:1;min-height:160px;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px;" +
        "background:rgba(15,23,42,0.28);display:flex;flex-direction:column;gap:7px;",
    });
    if (!lastResp) {
      respCard.appendChild(
        el("div", {
          text: "点击「▶ 发送请求」实时执行 HTTP 调试（支持直接调用本站 /api/health 等同源接口，也支持 CORS 外部 API）。",
          css: "font-size:12px;opacity:0.7;",
        }),
      );
    } else {
      const rHead = el("div", { css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" });
      const statusColor = lastResp.ok ? "#34d399" : "#f87171";
      rHead.appendChild(
        el("span", {
          text: `${lastResp.status || "ERR"} ${lastResp.statusText}`,
          css: `font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:${statusColor}26;color:${statusColor};`,
        }),
      );
      rHead.appendChild(
        el("span", {
          text: `耗时 ${lastResp.durationMs} ms · ${lastResp.sizeBytes} B`,
          css: "font-size:11.5px;opacity:0.8;",
        }),
      );
      const bBody = el("button", { text: "响应体", css: btnCss(respSubTab === "body") + "padding:2px 8px;font-size:11px;margin-left:auto;" });
      bBody.type = "button";
      bBody.addEventListener("click", () => {
        respSubTab = "body";
        render();
      });
      const bHdr = el("button", {
        text: `响应头 (${lastResp.headers.length})`,
        css: btnCss(respSubTab === "headers") + "padding:2px 8px;font-size:11px;",
      });
      bHdr.type = "button";
      bHdr.addEventListener("click", () => {
        respSubTab = "headers";
        render();
      });
      const auditBtn = el("button", { text: "送去安全体检", css: btnCss(false) + "padding:2px 8px;font-size:11px;" });
      auditBtn.type = "button";
      auditBtn.addEventListener("click", () => {
        rawHeaderInput = lastResp!.headers.map(([k, v]) => `${k}: ${v}`).join("\n");
        activeTab = "inspector";
        render();
      });
      rHead.append(bBody, bHdr, auditBtn);
      respCard.appendChild(rHead);

      if (lastResp.errorHint) {
        respCard.appendChild(
          el("div", {
            text: `⚠️ ${lastResp.errorHint}`,
            css: "font-size:11.5px;padding:7px 9px;border-radius:8px;background:rgba(251,191,36,0.14);color:#fde68a;",
          }),
        );
      }

      if (respSubTab === "body") {
        respCard.appendChild(
          el("pre", {
            text: lastResp.prettyJson ?? lastResp.bodyText,
            css:
              "margin:0;flex:1;padding:9px;border-radius:8px;background:rgba(0,0,0,0.28);font-size:11.5px;" +
              "font-family:ui-monospace,monospace;overflow:auto;max-height:220px;white-space:pre-wrap;word-break:break-word;",
          }),
        );
      } else {
        const tbl = el("div", { css: "display:flex;flex-direction:column;gap:4px;overflow:auto;max-height:220px;" });
        for (const [k, v] of lastResp.headers) {
          const row = el("div", {
            css: "display:grid;grid-template-columns:180px 1fr;gap:8px;font-size:11.5px;padding:4px 6px;border-radius:6px;background:rgba(255,255,255,0.04);",
          });
          row.append(
            el("strong", { text: k, css: "font-family:ui-monospace,monospace;color:#7dd3fc;" }),
            el("span", { text: v, css: "font-family:ui-monospace,monospace;word-break:break-all;" }),
          );
          tbl.appendChild(row);
        }
        respCard.appendChild(tbl);
      }
    }

    main.append(nameIn, urlBar, subTabs, editorCard, respCard);
    grid.append(side, main);
    return grid;
  }

  function renderInspector(): HTMLElement {
    const report = inspectHttpHeaders(rawHeaderInput);
    const wrap = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:12px;",
    });

    const left = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
    const sampleRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    sampleRow.appendChild(el("span", { text: "快速示例：", css: "font-size:11.5px;opacity:0.75;" }));
    for (const s of HEADER_AUDIT_SAMPLES) {
      const b = el("button", { text: s.name, css: btnCss(false) + "padding:3px 8px;font-size:11px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        rawHeaderInput = s.raw;
        render();
      });
      sampleRow.appendChild(b);
    }
    const ta = el("textarea", {
      css: inputCss + "flex:1;width:100%;min-height:240px;font-family:ui-monospace,monospace;line-height:1.55;resize:none;",
    });
    ta.value = rawHeaderInput;
    ta.placeholder = "粘贴原始 HTTP 请求头或响应头（每行 Key: Value）…";
    ta.addEventListener("input", () => {
      rawHeaderInput = ta.value;
      render();
    });
    left.append(sampleRow, ta);

    const right = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:8px;overflow:auto;",
    });
    right.appendChild(
      el("strong", {
        text: `协议体检报告（已解析 ${report.headerCount} 个 Header · ${report.findings.length} 条诊断）`,
        css: "font-size:13px;",
      }),
    );

    const sevColor = { ok: "#34d399", info: "#38bdf8", warn: "#fbbf24", error: "#f87171" };
    if (report.findings.length === 0) {
      right.appendChild(
        el("div", {
          text: "暂未命中 Cache-Control / Set-Cookie / Authorization / CORS 特殊头，可直接粘贴响应头查看解析。",
          css: "font-size:12px;opacity:0.7;",
        }),
      );
    } else {
      for (const f of report.findings) {
        const c = sevColor[f.severity];
        const card = el("div", {
          css: `border:1px solid ${c}55;background:${c}14;border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:3px;`,
        });
        card.append(
          el("div", { text: f.title, css: `font-size:12px;font-weight:700;color:${c};` }),
          el("div", { text: f.detail, css: "font-size:11.5px;line-height:1.55;opacity:0.92;" }),
        );
        right.appendChild(card);
      }
    }

    if (report.jwtPreview) {
      right.appendChild(el("strong", { text: "Bearer JWT 离线载荷预览", css: "font-size:12px;margin-top:4px;" }));
      right.appendChild(
        el("pre", {
          text: JSON.stringify(report.jwtPreview, null, 2),
          css: "margin:0;padding:8px;border-radius:8px;background:rgba(0,0,0,0.28);font-size:11px;font-family:ui-monospace,monospace;overflow:auto;",
        }),
      );
    }

    wrap.append(left, right);
    return wrap;
  }

  function renderMock(): HTMLElement {
    const records = generateMockRecords(mockSchema, mockCount, mockSeed);
    const output = formatMockOutput(records, mockFormat, mockTable);

    const wrap = el("div", {
      css: "flex:1;min-height:0;display:grid;grid-template-columns:300px 1fr;gap:12px;",
    });
    const left = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
    left.appendChild(
      el("div", {
        text: "字段定义（每行 name: type，支持 id/uuid/name/email/city/phone/bool/date/url/int:a:b/float:a:b/enum:a|b）",
        css: "font-size:11px;opacity:0.76;line-height:1.45;",
      }),
    );
    const schemaTa = el("textarea", {
      css: inputCss + "flex:1;width:100%;min-height:190px;font-family:ui-monospace,monospace;line-height:1.55;resize:none;",
    });
    schemaTa.value = mockSchema;
    schemaTa.addEventListener("input", () => {
      mockSchema = schemaTa.value;
      render();
    });

    const ctrl = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:6px;" });
    const cntIn = el("input", { css: inputCss });
    cntIn.type = "number";
    cntIn.min = "1";
    cntIn.max = "100";
    cntIn.value = String(mockCount);
    cntIn.title = "生成条数 (1~100)";
    cntIn.addEventListener("input", () => {
      mockCount = Number(cntIn.value || 5);
      render();
    });
    const seedIn = el("input", { css: inputCss });
    seedIn.type = "number";
    seedIn.value = String(mockSeed);
    seedIn.title = "随机种子";
    seedIn.addEventListener("input", () => {
      mockSeed = Number(seedIn.value || 1);
      render();
    });
    ctrl.append(cntIn, seedIn);

    const fmtRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
    for (const fmt of ["json", "ndjson", "sql"] as const) {
      const b = el("button", { text: fmt.toUpperCase(), css: btnCss(mockFormat === fmt) + "padding:4px 8px;font-size:11px;" });
      b.type = "button";
      b.addEventListener("click", () => {
        mockFormat = fmt;
        render();
      });
      fmtRow.appendChild(b);
    }
    if (mockFormat === "sql") {
      const tblIn = el("input", { css: inputCss + "flex:1;min-width:80px;padding:4px 7px;" });
      tblIn.value = mockTable;
      tblIn.placeholder = "SQL 表名";
      tblIn.addEventListener("input", () => {
        mockTable = tblIn.value;
        render();
      });
      fmtRow.appendChild(tblIn);
    }
    left.append(schemaTa, ctrl, fmtRow);

    const right = el("div", { css: "display:flex;flex-direction:column;gap:8px;min-width:0;" });
    const rTop = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;" });
    rTop.appendChild(el("strong", { text: `离线 Mock 输出（${records.length} 条 · Seed #${mockSeed}）`, css: "font-size:12.5px;" }));
    const rBtns = el("div", { css: "display:flex;gap:6px;" });
    const copyBtn = el("button", { text: "复制", css: btnCss(false) + "padding:4px 9px;font-size:11.5px;" });
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      void navigator.clipboard?.writeText(output);
      ctx.toast("已复制 Mock 数据");
    });
    const dlBtn = el("button", { text: `下载 .${mockFormat}`, css: btnCss(true) + "padding:4px 9px;font-size:11.5px;" });
    dlBtn.type = "button";
    dlBtn.addEventListener("click", () => {
      downloadBlob(`mock-${mockSeed}.${mockFormat}`, new Blob([output], { type: "text/plain;charset=utf-8" }));
      ctx.toast(`已导出 mock-${mockSeed}.${mockFormat}`);
    });
    rBtns.append(copyBtn, dlBtn);
    rTop.appendChild(rBtns);

    const pre = el("pre", {
      text: output,
      css:
        "margin:0;flex:1;padding:10px;border-radius:10px;background:rgba(0,0,0,0.28);border:1px solid rgba(255,255,255,0.1);" +
        "font-size:11.5px;font-family:ui-monospace,monospace;overflow:auto;white-space:pre-wrap;",
    });
    right.append(rTop, pre);
    wrap.append(left, right);
    return wrap;
  }

  function render() {
    root!.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;",
    });
    const nav = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    nav.appendChild(el("strong", { text: "🔌 极光 API 调试与协议工坊", css: "font-size:14px;margin-right:6px;" }));
    const tabs: Array<[typeof activeTab, string]> = [
      ["runner", "🚀 请求调试与集合"],
      ["inspector", "🛡️ 协议头与安全体检"],
      ["mock", "🎲 离线 Mock 生成"],
    ];
    for (const [k, label] of tabs) {
      const b = el("button", { text: label, css: btnCss(activeTab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = k;
        render();
      });
      nav.appendChild(b);
    }

    shell.appendChild(nav);
    if (activeTab === "runner") shell.appendChild(renderRunner());
    else if (activeTab === "inspector") shell.appendChild(renderInspector());
    else shell.appendChild(renderMock());

    root!.appendChild(shell);
  }

  render();
}
