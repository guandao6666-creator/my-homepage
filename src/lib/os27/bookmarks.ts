/**
 * Guandao OS 2.7 · Bookmark Dock（快捷书签台）
 *
 * 个人精选网站与常用工具导航收藏夹：
 * - 分组标签筛选（开发 / 设计 / 学习 / 效率 / 全部）+ 关键词即时过滤
 * - 支持新建、置顶、删除书签与访问次数统计
 * - 严格校验 URL 协议（仅允许 http:// 与 https://，杜绝 javascript: 注入）
 * - 支持 JSON 导入导出备份
 */
import { todayKey, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  group: string;
  desc: string;
  pinned: boolean;
  clicks: number;
  createdAt: number;
}

export interface BookmarkStore {
  version: 1;
  items: BookmarkItem[];
}

export const BOOKMARK_KEY = "guandao.os27.bookmarks.v1";

const makeId = () => `bm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export function normalizeBookmarkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function createDefaultBookmarkStore(now = Date.now()): BookmarkStore {
  return {
    version: 1,
    items: [
      {
        id: "bm_1",
        title: "MDN Web Docs",
        url: "https://developer.mozilla.org/",
        group: "开发",
        desc: "最权威的前端与 Web API 文档",
        pinned: true,
        clicks: 0,
        createdAt: now - 5000,
      },
      {
        id: "bm_2",
        title: "GitHub",
        url: "https://github.com/",
        group: "开发",
        desc: "开源项目托管与代码协作",
        pinned: true,
        clicks: 0,
        createdAt: now - 4000,
      },
      {
        id: "bm_3",
        title: "Astro Docs",
        url: "https://docs.astro.build/",
        group: "开发",
        desc: "内容驱动的现代静态站点框架",
        pinned: false,
        clicks: 0,
        createdAt: now - 3000,
      },
      {
        id: "bm_4",
        title: "Cloudflare Docs",
        url: "https://developers.cloudflare.com/",
        group: "开发",
        desc: "Workers / D1 / R2 边缘计算文档",
        pinned: false,
        clicks: 0,
        createdAt: now - 2000,
      },
      {
        id: "bm_5",
        title: "Excalidraw",
        url: "https://excalidraw.com/",
        group: "设计",
        desc: "手绘风格架构图与白板工具",
        pinned: false,
        clicks: 0,
        createdAt: now - 1000,
      },
    ],
  };
}

export function loadBookmarkStore(): BookmarkStore {
  try {
    const raw = localStorage.getItem(BOOKMARK_KEY);
    if (!raw) return createDefaultBookmarkStore();
    const parsed = JSON.parse(raw) as Partial<BookmarkStore>;
    if (!parsed || !Array.isArray(parsed.items)) return createDefaultBookmarkStore();
    const items: BookmarkItem[] = [];
    for (const it of parsed.items) {
      if (!it || typeof it.title !== "string" || typeof it.url !== "string") continue;
      const safe = normalizeBookmarkUrl(it.url);
      if (!safe) continue;
      items.push({
        id: typeof it.id === "string" ? it.id : makeId(),
        title: it.title.trim().slice(0, 60) || extractDomain(safe),
        url: safe,
        group: typeof it.group === "string" && it.group.trim() ? it.group.trim().slice(0, 16) : "常用",
        desc: typeof it.desc === "string" ? it.desc.slice(0, 120) : "",
        pinned: Boolean(it.pinned),
        clicks: Math.max(0, Number(it.clicks) || 0),
        createdAt: Number(it.createdAt) || Date.now(),
      });
    }
    return { version: 1, items };
  } catch {
    return createDefaultBookmarkStore();
  }
}

export function saveBookmarkStore(store: BookmarkStore): void {
  try {
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify(store));
  } catch {}
}

export function addBookmark(
  store: BookmarkStore,
  input: { title: string; url: string; group?: string; desc?: string },
): BookmarkItem | null {
  const safeUrl = normalizeBookmarkUrl(input.url);
  if (!safeUrl) return null;
  const item: BookmarkItem = {
    id: makeId(),
    title: input.title.trim().slice(0, 60) || extractDomain(safeUrl),
    url: safeUrl,
    group: (input.group || "常用").trim().slice(0, 16) || "常用",
    desc: (input.desc || "").trim().slice(0, 120),
    pinned: false,
    clicks: 0,
    createdAt: Date.now(),
  };
  store.items.unshift(item);
  return item;
}

export function filterBookmarks(items: BookmarkItem[], group: string, query: string): BookmarkItem[] {
  const q = query.trim().toLowerCase();
  return items
    .filter((b) => {
      if (group !== "all" && b.group !== group) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        b.desc.toLowerCase().includes(q) ||
        b.group.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.clicks - a.clicks || b.createdAt - a.createdAt);
}

const BTN =
  "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";
const INPUT =
  "padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.24);color:inherit;font:inherit;font-size:12px;outline:none;box-sizing:border-box";

export const renderBookmarkDock = () => `
  <div class="os27-bookmarks" style="display:flex;flex-direction:column;height:100%;padding:12px 14px;gap:10px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <div data-bm-groups style="display:flex;gap:5px;flex-wrap:wrap;align-items:center"></div>
      <div style="flex:1;min-width:8px"></div>
      <input type="search" data-bm-search placeholder="搜索书签、域名或描述…" style="${INPUT};width:180px" />
      <button type="button" data-bm-export style="${BTN}">导出</button>
      <button type="button" data-bm-import style="${BTN}">导入</button>
      <input type="file" data-bm-file accept="application/json,.json" hidden />
    </div>

    <form data-bm-form style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09)">
      <input type="text" data-bm-title placeholder="网站名称" style="${INPUT};width:130px" required />
      <input type="text" data-bm-url placeholder="网址（如 https://example.com）" style="${INPUT};flex:1.4;min-width:170px" required />
      <input type="text" data-bm-group placeholder="分组（如 开发）" style="${INPUT};width:96px" />
      <input type="text" data-bm-desc placeholder="一句话简介（可选）" style="${INPUT};flex:1;min-width:120px" />
      <button type="submit" style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">收藏</button>
    </form>

    <div data-bm-grid style="flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;align-content:start;padding-right:2px"></div>
  </div>
`;

export function initBookmarkDock(win: HTMLElement, ctx: Ctx): void {
  const groupsEl = win.querySelector<HTMLElement>("[data-bm-groups]");
  const searchEl = win.querySelector<HTMLInputElement>("[data-bm-search]");
  const exportBtn = win.querySelector<HTMLButtonElement>("[data-bm-export]");
  const importBtn = win.querySelector<HTMLButtonElement>("[data-bm-import]");
  const fileEl = win.querySelector<HTMLInputElement>("[data-bm-file]");
  const form = win.querySelector<HTMLFormElement>("[data-bm-form]");
  const titleEl = win.querySelector<HTMLInputElement>("[data-bm-title]");
  const urlEl = win.querySelector<HTMLInputElement>("[data-bm-url]");
  const groupEl = win.querySelector<HTMLInputElement>("[data-bm-group]");
  const descEl = win.querySelector<HTMLInputElement>("[data-bm-desc]");
  const gridEl = win.querySelector<HTMLElement>("[data-bm-grid]");
  if (!groupsEl || !gridEl) return;

  let store = loadBookmarkStore();
  let activeGroup = "all";

  const render = () => {
    const groups = ["all", ...Array.from(new Set(store.items.map((b) => b.group)))];
    if (!groups.includes(activeGroup)) activeGroup = "all";

    groupsEl.textContent = "";
    for (const g of groups) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = g === "all" ? `全部 (${store.items.length})` : g;
      btn.style.cssText =
        g === activeGroup
          ? `${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600`
          : BTN;
      btn.addEventListener("click", () => {
        activeGroup = g;
        render();
      });
      groupsEl.appendChild(btn);
    }

    const list = filterBookmarks(store.items, activeGroup, searchEl?.value || "");
    gridEl.textContent = "";
    if (!list.length) {
      const empty = document.createElement("div");
      empty.textContent = "没有匹配的书签，试试在上方添加一个吧";
      empty.style.cssText = "grid-column:1/-1;padding:30px;text-align:center;font-size:12.5px;opacity:.55";
      gridEl.appendChild(empty);
      return;
    }

    for (const bm of list) {
      const card = document.createElement("article");
      card.style.cssText =
        "padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.1);display:flex;flex-direction:column;gap:6px";

      const head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;gap:6px";

      const avatar = document.createElement("span");
      avatar.textContent = (bm.title[0] || "★").toUpperCase();
      avatar.style.cssText =
        "width:26px;height:26px;border-radius:8px;background:rgba(111,140,255,0.2);color:#c7d4ff;display:grid;place-items:center;font-size:12px;font-weight:700;flex-shrink:0";

      const titleWrap = document.createElement("div");
      titleWrap.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column";
      const title = document.createElement("span");
      title.textContent = bm.title;
      title.style.cssText = "font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      const domain = document.createElement("span");
      domain.textContent = extractDomain(bm.url);
      domain.style.cssText = "font-size:10.5px;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      titleWrap.append(title, domain);

      const groupBadge = document.createElement("span");
      groupBadge.textContent = bm.group;
      groupBadge.style.cssText =
        "padding:1px 6px;border-radius:6px;font-size:10px;background:rgba(255,255,255,0.08);opacity:.85;flex-shrink:0";

      head.append(avatar, titleWrap, groupBadge);
      card.appendChild(head);

      if (bm.desc) {
        const desc = document.createElement("div");
        desc.textContent = bm.desc;
        desc.style.cssText = "font-size:11.5px;opacity:.72;line-height:1.45;word-break:break-word";
        card.appendChild(desc);
      }

      const foot = document.createElement("div");
      foot.style.cssText = "display:flex;align-items:center;gap:5px;margin-top:auto;padding-top:2px";

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.textContent = "打开 ↗";
      openBtn.style.cssText =
        "padding:3px 8px;border-radius:7px;border:1px solid rgba(111,140,255,0.3);background:rgba(111,140,255,0.16);color:#d7e0ff;font-size:11px;cursor:pointer";
      openBtn.addEventListener("click", () => {
        bm.clicks += 1;
        saveBookmarkStore(store);
        window.open(bm.url, "_blank", "noopener,noreferrer");
        render();
      });

      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.textContent = bm.pinned ? "★ 已置顶" : "☆ 置顶";
      pinBtn.style.cssText =
        "padding:3px 7px;border-radius:7px;border:1px solid rgba(255,255,255,0.1);background:transparent;color:inherit;font-size:11px;opacity:.8;cursor:pointer";
      pinBtn.addEventListener("click", () => {
        bm.pinned = !bm.pinned;
        saveBookmarkStore(store);
        render();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.textContent = "删除";
      delBtn.style.cssText =
        "margin-left:auto;padding:3px 7px;border-radius:7px;border:1px solid rgba(255,118,117,0.22);background:rgba(255,118,117,0.1);color:#ff9b9b;font-size:11px;cursor:pointer";
      delBtn.addEventListener("click", () => {
        store.items = store.items.filter((x) => x.id !== bm.id);
        saveBookmarkStore(store);
        render();
      });

      foot.append(openBtn, pinBtn, delBtn);
      card.appendChild(foot);
      gridEl.appendChild(card);
    }
  };

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const added = addBookmark(store, {
      title: titleEl?.value || "",
      url: urlEl?.value || "",
      group: groupEl?.value || "常用",
      desc: descEl?.value || "",
    });
    if (!added) {
      ctx.toast("请输入有效的 http/https 网址");
      return;
    }
    if (titleEl) titleEl.value = "";
    if (urlEl) urlEl.value = "";
    if (descEl) descEl.value = "";
    saveBookmarkStore(store);
    render();
    ctx.toast(`已收藏「${added.title}」`);
  });

  searchEl?.addEventListener("input", render);

  exportBtn?.addEventListener("click", () => {
    downloadBlob(
      `guandao-bookmarks-${todayKey()}.json`,
      new Blob([JSON.stringify(store, null, 2)], { type: "application/json;charset=utf-8" }),
    );
    ctx.toast("已导出书签备份 JSON");
  });

  importBtn?.addEventListener("click", () => fileEl?.click());
  fileEl?.addEventListener("change", async () => {
    const file = fileEl.files?.[0];
    fileEl.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<BookmarkStore>;
      if (!parsed || !Array.isArray(parsed.items)) {
        ctx.toast("无效的书签 JSON 文件");
        return;
      }
      localStorage.setItem(BOOKMARK_KEY, JSON.stringify(parsed));
      store = loadBookmarkStore();
      saveBookmarkStore(store);
      render();
      ctx.toast(`已导入 ${store.items.length} 条书签`);
    } catch {
      ctx.toast("解析书签 JSON 失败");
    }
  });

  render();
}
