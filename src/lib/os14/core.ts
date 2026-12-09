/**
 * Guandao OS 1.4 · Ecosystem Evolution —— 核心工具层
 *
 * 这一层只提供「与具体功能无关」的基础能力：
 *   - localStorage 安全读写（隐私模式 / 配额溢出都不炸）
 *   - IndexedDB 大对象存储（图片 / 音频 / 备份，避免塞进 localStorage）
 *   - DOM 小工具、事件总线、格式化、Markdown 轻量渲染
 *   - 全应用共用的 Ctx 类型
 *
 * 约定：1.4 的键名统一走 `guandao.os14.*`，不改动 1.0–1.3 已有键。
 */

/* 2.3：HTML 转义统一到 src/lib/html.ts。
   这里 import 进来是因为本文件内部有 14 处调用，再 export 出去是为了
   保持「从 os14/core 引 escapeHtml」的历史调用点不动。 */
import { escapeHtml } from "../html";

/* ============================================================
   类型
   ============================================================ */

export type OsThemeMode = "dark" | "light";
export type Material = "glass" | "frost" | "solid";
export type RadiusStyle = "soft" | "round" | "sharp";
export type FontTone = "sans" | "serif" | "mono";
export type DockPos = "bottom" | "left" | "right";

export type LazyAppModule = {
  body: () => string;
  init?: (win: HTMLElement) => void | (() => void);
};

export type AppSpec = {
  id: string;
  title: string;
  width: number;
  height: number;
  glyph?: string;
  body: () => string;
  /** 返回清理函数：窗口关闭时调用，游戏循环 / 定时器必须在这里停掉 */
  init?: (win: HTMLElement) => void | (() => void);
  /**
   * 1.9：按需加载。提供 load 时，窗口先显示骨架，
   * 模块下载完成后再渲染真实内容；同一会话内不重复下载。
   */
  load?: () => Promise<LazyAppModule>;
};

export type WidgetSpec = {
  id: string;
  title: string;
  desc: string;
  category: string;
  body: () => string;
  init?: (el: HTMLElement) => void;
  defaultOn?: boolean;
  w?: number;
};

export type WinStateLike = {
  left: number;
  top: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  space: number;
};

export type AppMetaLike = { title: string; width: number; height: number; glyph?: string };

export type Ctx = {
  os: HTMLElement;
  windows: HTMLElement;
  desk: HTMLElement;
  openApp: (id: string) => void;
  closeWin: (win: HTMLElement) => void;
  focusWin: (win: HTMLElement) => void;
  openSettings: (tab?: string) => void;
  pushNotif: (n: { icon: string; title: string; body: string }) => void;
  toast: (msg: string) => void;
  escapeHtml: (s: unknown) => string;
  registerApp: (spec: AppSpec) => void;
  unregisterApp: (id: string) => void;
  APPS: Record<string, AppMetaLike & { body?: () => string }>;
  APP_ICON: Record<string, string>;
  readState: () => Record<string, unknown>;
  writeState: (patch: Record<string, unknown>) => void;
  dock: { read: () => string[]; save: (list: string[]) => void; render: () => void };
  widgets: {
    ids: string[];
    titles: Record<string, string>;
    desc: Record<string, string>;
    on: (id: string) => boolean;
    setEnabled: (id: string, on: boolean) => void;
    render: (id: string) => void;
    renderAll: () => void;
    stack: () => void;
    register: (spec: WidgetSpec) => void;
    state: () => Record<string, { x?: number; y?: number; enabled?: boolean; size?: "s" | "m" | "l" }>;
  };
  /** 1.3 暴露的壁纸 / 外观 API */
  api13: {
    cfg: () => Record<string, unknown>;
    setWallpaper: (id: string) => void;
    nextWallpaper: () => void;
    applyPreset: (id: string) => void;
    applyLook: (look: Record<string, unknown>) => void;
    openSettings: (tab?: string) => void;
    toast: (msg: string) => void;
  };
  /** 1.4 需要拦截的窗口级能力 */
  setDockFilter: (fn: ((id: string) => boolean) | null) => void;
  setLaunchGuard: (fn: (id: string) => boolean) => void;
  onBeforeClose: (cb: (win: HTMLElement) => void) => void;
  buildShortcut: (id: string, title: string, glyph: string) => HTMLElement | null;
  relayoutIcons: () => void;
  /** 工作空间切场景用：先关窗，再按快照重开 */
  restoreWindows: (map: Record<string, WinStateLike>, ids: string[]) => Promise<void>;
  closeAllWindows: () => void;
  /**
   * 2.0：桌面外壳暴露的窗口级操作。
   * Core 的 WindowManager 通过它复用 1.x 的窗口实现，不重复写拖动 / 缩放。
   */
  shellOps?: {
    minimize: (win: HTMLElement) => void;
    restore: (win: HTMLElement) => void;
    maximize: (win: HTMLElement) => void;
    moveToSpace: (win: HTMLElement, space: number) => void;
  };
};

/* ============================================================
   localStorage
   ============================================================ */

export const NS = "guandao.";

export const ls = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  str(key: string, fallback = ""): string {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  setStr(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  del(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* 忽略 */
    }
  },
  /** 统计 guandao.* 占用的字节数（UTF-16 近似值，界面标注为估算） */
  bytes(prefix = "guandao."): number {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        total += (k.length + (localStorage.getItem(k) || "").length) * 2;
      }
    } catch {
      /* 忽略 */
    }
    return total;
  },
  keys(prefix = "guandao."): string[] {
    const out: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) out.push(k);
      }
    } catch {
      /* 忽略 */
    }
    return out;
  },
};

/* ============================================================
   IndexedDB（图片 / 音频 / 备份）
   ============================================================ */

const DB_NAME = "guandao-os14";
const DB_VER = 1;
const STORES = ["blobs", "backups"] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase | null> | null = null;

export const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
};

export const idb = {
  async put(store: StoreName, key: string, value: unknown): Promise<boolean> {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },
  async get<T>(store: StoreName, key: string): Promise<T | null> {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve((req.result as T) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },
  async del(store: StoreName, key: string): Promise<void> {
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  },
  async keys(store: StoreName): Promise<string[]> {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).getAllKeys();
        req.onsuccess = () => resolve((req.result as IDBValidKey[]).map(String));
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  },
  async entries<T>(store: StoreName): Promise<Array<[string, T]>> {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readonly");
        const os = tx.objectStore(store);
        const out: Array<[string, T]> = [];
        const req = os.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return resolve(out);
          out.push([String(cursor.key), cursor.value as T]);
          cursor.continue();
        };
        req.onerror = () => resolve(out);
      } catch {
        resolve([]);
      }
    });
  },
  /** 粗估占用：Blob.size 精确，其余按 JSON 长度 */
  async size(store: StoreName): Promise<number> {
    const rows = await idb.entries<unknown>(store);
    let total = 0;
    for (const [, v] of rows) {
      if (v instanceof Blob) total += v.size;
      else if (typeof v === "string") total += v.length * 2;
      else {
        try {
          total += JSON.stringify(v).length * 2;
        } catch {
          total += 1024;
        }
      }
    }
    return total;
  },
};

/* ============================================================
   DOM / 事件
   ============================================================ */

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T | null =>
  root.querySelector(sel) as T | null;

export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll(sel)) as T[];

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  html?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (html != null) node.innerHTML = html;
  return node;
};

/**
 * 2.3：实现已统一到 `src/lib/html.ts`，这里只做转出。
 *
 * 行为变化（相对 1.x 本文件旧实现）：无。旧实现就是 5 字符转义 + null 安全，
 * 与统一模块完全一致。差异出现在四个 Astro 页面（原本只转 4 个字符）。
 */
export { escapeHtml };

export const on = <K extends keyof HTMLElementEventMap>(
  node: EventTarget | null,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
  opts?: AddEventListenerOptions,
): (() => void) => {
  if (!node) return () => undefined;
  node.addEventListener(type, handler as EventListener, opts);
  return () => node.removeEventListener(type, handler as EventListener, opts);
};

/** 事件委托：只在根节点挂一次监听，子节点再多也不增加监听器 */
export const delegate = <T extends HTMLElement = HTMLElement>(
  root: HTMLElement,
  selector: string,
  type: keyof HTMLElementEventMap,
  handler: (target: T, event: Event) => void,
): void => {
  root.addEventListener(type, (event) => {
    const t = (event.target as HTMLElement | null)?.closest<T>(selector);
    if (t && root.contains(t)) handler(t, event);
  });
};

export const bus = new EventTarget();

export const emit = (name: string, detail?: unknown) => {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
  // 同时抛到 window，方便外部脚本 / 测试观察
  window.dispatchEvent(new CustomEvent(`guandao:${name}`, { detail }));
};

export const onBus = (name: string, fn: (detail: unknown) => void): (() => void) => {
  const wrapped = (e: Event) => fn((e as CustomEvent).detail);
  bus.addEventListener(name, wrapped);
  return () => bus.removeEventListener(name, wrapped);
};

/* ============================================================
   格式化 / 工具
   ============================================================ */

export const uid = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* 忽略 */
  }
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
};

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export const pad2 = (n: number) => String(n).padStart(2, "0");

export const fmtBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

export const fmtDate = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export const fmtDateTime = (ts: number): string => {
  const d = new Date(ts);
  return `${fmtDate(ts)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const fmtAgo = (ts: number): string => {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 2_592_000_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return fmtDate(ts);
};

export const todayKey = (d = new Date()): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export const monthMatrix = (year: number, month: number): Date[][] => {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7)); // 周一为一周起点
  const rows: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: Date[] = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start);
      cur.setDate(start.getDate() + w * 7 + d);
      row.push(cur);
    }
    rows.push(row);
  }
  return rows;
};

export const debounce = <A extends unknown[]>(fn: (...args: A) => void, ms: number) => {
  let timer = 0;
  return (...args: A) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), ms);
  };
};

export const download = (filename: string, content: string | Blob, mime = "application/json;charset=utf-8") => {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export const pickFile = (accept: string, multiple = false, onFiles?: (files: File[]) => void) => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = multiple;
  input.style.position = "fixed";
  input.style.left = "-9999px";
  document.body.appendChild(input);
  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    if (files.length) onFiles?.(files);
  });
  input.click();
};

export const readText = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取失败"));
    reader.readAsText(file);
  });

/** 图片压缩到最长边 max，返回 webp/jpeg Blob（IndexedDB 存原图太占空间） */
export const compressImage = async (file: File, max = 1600, quality = 0.86): Promise<Blob> => {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 900_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    return blob ?? file;
  } catch {
    return file;
  }
};

/* ============================================================
   轻量 Markdown 渲染
   —— 先整体转义，再把受限语法换成标签，绝不执行外部 HTML
   ============================================================ */

const inlineMd = (text: string): string => {
  const codeSpans: string[] = [];
  let s = escapeHtml(text);
  // 先抽出行内代码，避免里面的 * / ~ / [] 被再次替换
  s = s.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
  );
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codeSpans[Number(i)] ?? "");
  return s;
};

/** 轻量单遍语法高亮：输入已转义的代码文本，不依赖任何第三方库且 100% 防 XSS。 */
const highlightCodeBlock = (rawCode: string, lang: string): string => {
  const escaped = escapeHtml(rawCode);
  const norm = lang.toLowerCase();
  if (!norm || norm === "text" || norm === "txt" || norm === "plain") return escaped;
  const tokenRe =
    /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|&quot;(?:\\.|[^&\n]|&(?!quot;))*?&quot;|&#39;(?:\\.|[^&\n]|&(?!#39;))*?&#39;|`[^`]*`|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|class|extends|new|import|export|from|default|async|await|try|catch|finally|throw|type|interface|def|elif|in|not|and|or|None|True|False|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN|ORDER|BY|LIMIT)\b|\b(?:true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b)/g;
  return escaped.replace(tokenRe, (tok) => {
    if (tok.startsWith("//") || tok.startsWith("/*") || (tok.startsWith("#") && (norm === "py" || norm === "python" || norm === "sh" || norm === "bash" || norm === "yaml" || norm === "yml"))) {
      return `<span class="md-tok-com">${tok}</span>`;
    }
    if (tok.startsWith("&quot;") || tok.startsWith("&#39;") || tok.startsWith("`")) {
      return `<span class="md-tok-str">${tok}</span>`;
    }
    if (/^\d/.test(tok)) return `<span class="md-tok-num">${tok}</span>`;
    if (/^(?:true|false|null|undefined|True|False|None)$/.test(tok)) return `<span class="md-tok-lit">${tok}</span>`;
    if (tok.startsWith("#")) return tok;
    return `<span class="md-tok-kw">${tok}</span>`;
  });
};

const splitTableCells = (line: string): string[] => {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((c) => c.trim());
};

const isTableSeparator = (line: string): boolean => {
  if (!line.includes("|")) return false;
  const cells = splitTableCells(line);
  return cells.length >= 1 && cells.every((c) => /^:?-{3,}:?$/.test(c));
};

const parseTableAligns = (line: string): Array<"left" | "center" | "right"> =>
  splitTableCells(line).map((c) => {
    const l = c.startsWith(":");
    const r = c.endsWith(":");
    if (l && r) return "center";
    if (r) return "right";
    return "left";
  });

/**
 * 渲染 GFM Markdown（100% 先转义防 XSS）：
 * 支持标题（1~6）、表格、可交互任务清单（- [ ] / - [x]）、代码块语法高亮、
 * 引用块、有序/无序列表、分割线、粗斜体、删除线、行内代码与安全链接。
 */
export const renderMarkdown = (src: string): string => {
  const lines = String(src ?? "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeBuf: string[] = [];
  let listType: "ul" | "ol" | "task" | null = null;
  let inQuote = false;

  const closeList = () => {
    if (listType) {
      out.push(listType === "ol" ? "</ol>" : "</ul>");
      listType = null;
    }
  };
  const closeQuote = () => {
    if (inQuote) {
      out.push("</blockquote>");
      inQuote = false;
    }
  };
  const flushCode = () => {
    const safeLang = codeLang.replace(/[^A-Za-z0-9_+#.-]/g, "").slice(0, 20);
    const label = safeLang ? `<span class="md-code-lang">${escapeHtml(safeLang)}</span>` : "";
    const body = highlightCodeBlock(codeBuf.join("\n"), safeLang);
    out.push(`<div class="md-code-block">${label}<pre><code>${body}</code></pre></div>`);
    codeBuf = [];
    codeLang = "";
    inCode = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, "");

    const fence = /^```([A-Za-z0-9_+#.-]*)\s*$/.exec(line.trim());
    if (fence) {
      closeList();
      closeQuote();
      if (inCode) {
        flushCode();
      } else {
        inCode = true;
        codeLang = fence[1] || "";
        codeBuf = [];
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      continue;
    }
    if (!line.trim()) {
      closeList();
      closeQuote();
      continue;
    }

    // GFM 表格：表头行 + 分隔行 + 数据行
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      closeList();
      closeQuote();
      const headers = splitTableCells(line);
      const aligns = parseTableAligns(lines[i + 1]);
      i += 1;
      const bodyRows: string[][] = [];
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes("|")) {
        i += 1;
        bodyRows.push(splitTableCells(lines[i]));
      }
      const th = headers
        .map((cell, idx) => `<th style="text-align:${aligns[idx] ?? "left"}">${inlineMd(cell)}</th>`)
        .join("");
      const trs = bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map((_h, idx) => `<td style="text-align:${aligns[idx] ?? "left"}">${inlineMd(row[idx] ?? "")}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      out.push(`<div class="md-table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`);
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      closeList();
      closeQuote();
      const level = Math.min(6, h[1].length + 2); // h1 → h3，避免与宿主页面 h1 冲突
      out.push(`<h${level}>${inlineMd(h[2])}</h${level}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      closeList();
      closeQuote();
      out.push("<hr/>");
      continue;
    }
    const q = /^>\s?(.*)$/.exec(line);
    if (q) {
      closeList();
      if (!inQuote) {
        out.push("<blockquote>");
        inQuote = true;
      }
      out.push(`<p>${inlineMd(q[1])}</p>`);
      continue;
    }
    closeQuote();

    // GFM 可交互任务清单：- [ ] / - [x]
    const task = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(line);
    if (task) {
      if (listType !== "task") {
        closeList();
        out.push('<ul class="md-task-list">');
        listType = "task";
      }
      const checked = task[1].toLowerCase() === "x";
      out.push(
        `<li class="md-task ${checked ? "is-done" : ""}"><label><input type="checkbox" data-md-task-line="${i}" ${checked ? "checked" : ""} /><span>${inlineMd(task[2])}</span></label></li>`,
      );
      continue;
    }

    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const want = ul ? "ul" : "ol";
      if (listType !== want) {
        closeList();
        out.push(`<${want}>`);
        listType = want;
      }
      out.push(`<li>${inlineMd((ul ?? ol)![1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inlineMd(line)}</p>`);
  }
  closeList();
  closeQuote();
  if (inCode) flushCode();
  return out.join("\n");
};

/** 切换 Markdown 原文指定行的任务清单勾选状态（- [ ] ↔ - [x]）。 */
export const toggleMarkdownTask = (src: string, lineIndex: number): string => {
  const eol = src.includes("\r\n") ? "\r\n" : "\n";
  const lines = String(src ?? "").split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) return src;
  const line = lines[lineIndex];
  const m = /^(\s*[-*+]\s+\[)([ xX])(\].*)$/.exec(line);
  if (!m) return src;
  const next = m[2].toLowerCase() === "x" ? " " : "x";
  lines[lineIndex] = `${m[1]}${next}${m[3]}`;
  return lines.join(eol);
};

export type MdFormatAction = "bold" | "italic" | "heading" | "code" | "task" | "link" | "quote" | "table";

/** 在 textarea 中应用常用 Markdown 快捷格式并触发 input 事件以联动自动保存与实时预览。 */
export const applyMarkdownFormat = (ta: HTMLTextAreaElement, action: MdFormatAction): void => {
  const val = ta.value;
  const start = ta.selectionStart ?? 0;
  const end = ta.selectionEnd ?? start;
  const selected = val.slice(start, end);

  const replaceRange = (insert: string, selStart: number, selEnd: number) => {
    ta.value = val.slice(0, start) + insert + val.slice(end);
    ta.focus();
    ta.setSelectionRange(selStart, selEnd);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  };

  if (action === "bold") {
    const inner = selected || "加粗文字";
    replaceRange(`**${inner}**`, start + 2, start + 2 + inner.length);
    return;
  }
  if (action === "italic") {
    const inner = selected || "斜体文字";
    replaceRange(`*${inner}*`, start + 1, start + 1 + inner.length);
    return;
  }
  if (action === "heading") {
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const prefix = "## ";
    ta.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    ta.focus();
    ta.setSelectionRange(start + prefix.length, end + prefix.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (action === "code") {
    if (selected.includes("\n") || (!selected && (start === 0 || val[start - 1] === "\n"))) {
      const inner = selected || "// 代码内容";
      const block = `\`\`\`ts\n${inner}\n\`\`\``;
      replaceRange(block, start + 6, start + 6 + inner.length);
    } else {
      const inner = selected || "code";
      replaceRange(`\`${inner}\``, start + 1, start + 1 + inner.length);
    }
    return;
  }
  if (action === "task") {
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const prefix = "- [ ] ";
    ta.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    ta.focus();
    ta.setSelectionRange(start + prefix.length, end + prefix.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (action === "quote") {
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const prefix = "> ";
    ta.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    ta.focus();
    ta.setSelectionRange(start + prefix.length, end + prefix.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (action === "link") {
    const label = selected || "链接文字";
    const url = "https://";
    const text = `[${label}](${url})`;
    replaceRange(text, start + label.length + 3, start + label.length + 3 + url.length);
    return;
  }
  if (action === "table") {
    const tpl = "\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 A | 内容 B |\n";
    replaceRange(tpl, start + 3, start + 6);
  }
};

/* ============================================================
   通用 UI 小件（弹窗 / 空态 / 分段控件）
   ============================================================ */

export type ModalAction = { label: string; value: string; danger?: boolean; primary?: boolean };

/** 在窗口内部弹一个确认框；返回用户选择的值（关闭则 null） */
export const modal = (
  host: HTMLElement,
  opts: { title: string; body?: string; actions?: ModalAction[]; wide?: boolean },
): Promise<string | null> =>
  new Promise((resolve) => {
    const wrap = el("div", "g14-modal");
    const actions = opts.actions ?? [
      { label: "取消", value: "" },
      { label: "确定", value: "ok", primary: true },
    ];
    wrap.innerHTML = `
      <div class="g14-modal-card${opts.wide ? " is-wide" : ""}" role="dialog" aria-modal="true">
        <p class="g14-modal-title">${escapeHtml(opts.title)}</p>
        ${opts.body ? `<div class="g14-modal-body">${opts.body}</div>` : ""}
        <div class="g14-modal-actions">
          ${actions
            .map(
              (a) =>
                `<button class="g14-btn ${a.primary ? "is-primary" : ""} ${a.danger ? "is-danger" : ""}" type="button" data-mv="${escapeHtml(a.value)}">${escapeHtml(a.label)}</button>`,
            )
            .join("")}
        </div>
      </div>`;
    host.appendChild(wrap);
    // 先 resolve 再移除：调用方常在 then 里回读弹窗里的 input，
    // 如果同步删掉 DOM，读到的就是空值。留一个宏任务再清理。
    const done = (v: string | null) => {
      resolve(v);
      window.setTimeout(() => wrap.remove(), 0);
    };
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) done(null);
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-mv]");
      if (btn) {
        done(btn.dataset.mv ?? "");
        return;
      }
      // 菜单式弹窗：点 .g14-menu-item[data-mm] 就等于选中它的值
      const item = (e.target as HTMLElement).closest<HTMLElement>(".g14-menu-item[data-mm]");
      if (item) done(item.dataset.mm ?? "");
    });
  });

export const emptyState = (title: string, sub = "", icon = "◌") => `
  <div class="g14-empty">
    <span class="g14-empty-ico">${escapeHtml(icon)}</span>
    <p class="g14-empty-title">${escapeHtml(title)}</p>
    ${sub ? `<p class="g14-empty-sub">${escapeHtml(sub)}</p>` : ""}
  </div>`;

export const badge = (text: string, tone: "accent" | "ok" | "warn" | "danger" | "mute" = "mute") =>
  `<span class="g14-badge is-${tone}">${escapeHtml(text)}</span>`;

/**
 * 统一的应用外壳：左侧导航 + 右侧内容。
 *
 * `active` 用于「重开窗口时高亮当前分区」：不传则仍高亮第一项（既有行为）。
 */
export const shell = (id: string, nav: Array<[string, string, string]>, body: string, title: string, active?: string) => `
  <div class="g14-shell" data-g14="${escapeHtml(id)}">
    <aside class="g14-side">
      <p class="g14-side-title">${escapeHtml(title)}</p>
      ${nav
        .map(
          ([key, label, ico], i) => {
            // 有 active 时按它高亮；否则保持「第一项高亮」的历史行为
            const isActive = active ? key === active : i === 0;
            return `<button class="g14-nav${isActive ? " is-active" : ""}" type="button" data-tab="${escapeHtml(key)}"><span>${ico}</span>${escapeHtml(label)}</button>`;
          },
        )
        .join("")}
    </aside>
    <section class="g14-main">${body}</section>
  </div>`;

/** 侧栏切换：返回当前 tab，并在点击时回调 */
export const bindTabs = (win: HTMLElement, onChange: (tab: string) => void, active?: string) => {
  const root = win.querySelector<HTMLElement>(".g14-shell") ?? win;
  // 初始化校正一次：模块级 tab 会跨窗口保留，重开时高亮必须跟内容一致
  if (active) {
    root.querySelectorAll<HTMLElement>(".g14-nav[data-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tab === active);
    });
  }
  root.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>(".g14-nav[data-tab]");
    if (!btn) return;
    root.querySelectorAll(".g14-nav").forEach((n) => n.classList.toggle("is-active", n === btn));
    onChange(btn.dataset.tab ?? "");
  });
};
