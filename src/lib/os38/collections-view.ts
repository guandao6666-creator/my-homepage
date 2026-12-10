/**
 * Guandao OS 1.9 · 社区宝藏清单广场共享面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 模式切换：全部清单 / 热门收藏 / 我收藏的 / 新建清单
 * - 5 大分类筛选 + 清单详情（支持本机勾选完成度 + 安全新窗口打开 https 链接 + 共建补充条目）
 * - 一键导出整份清单为 Markdown 待办清单（- [ ]）存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

const CHECK_KEY = "guandao.os38.collectionChecks.v1";

export interface CollectionsViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const CATS: Array<{ id: api.CollectionCategoryKey; emoji: string; label: string }> = [
  { id: "dev", emoji: "💻", label: "编程技术" },
  { id: "tools", emoji: "🛠️", label: "效率工具" },
  { id: "learn", emoji: "📚", label: "学习路线" },
  { id: "media", emoji: "🎬", label: "书影音游" },
  { id: "life", emoji: "🧭", label: "城市生活" },
];

function el<K extends keyof HTMLElementTagNameMap>(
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

function loadCheckedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(CHECK_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveCheckedSet(set: Set<string>) {
  try {
    localStorage.setItem(CHECK_KEY, JSON.stringify(Array.from(set).slice(0, 500)));
  } catch {
    // ignore storage quota
  }
}

export function buildCollectionMarkdown(
  col: api.CollectionItem,
  items: api.CollectionEntryItem[],
  checkedIds: Set<string> = new Set(),
): string {
  const lines = [
    `# 📚 ${col.title}`,
    "",
    `- 分类：${col.categoryEmoji} ${col.categoryLabel}`,
    `- 发起人：${col.author.displayName}`,
    `- 条目数：${items.length} · 收藏：${col.starCount}`,
  ];
  if (col.description) lines.push("", col.description);
  lines.push("", "## 资源清单", "");
  if (!items.length) {
    lines.push("暂无收录条目。");
  } else {
    for (const it of items) {
      const box = checkedIds.has(it.id) ? "x" : " ";
      const titlePart = it.url ? `[${it.title}](${it.url})` : it.title;
      const notePart = it.note ? ` — ${it.note}` : "";
      lines.push(`- [${box}] ${titlePart}${notePart}`);
    }
  }
  return lines.join("\n");
}

export function mountCollectionsPanel(
  container: HTMLElement,
  opts: CollectionsViewOptions,
): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type Mode = "latest" | "popular" | "starred" | "new";
  let mode: Mode = "latest";
  let catFilter: api.CollectionCategoryKey | "" = "";
  let createCat: api.CollectionCategoryKey = "dev";
  let selectedId: string | null = null;
  const checkedSet = loadCheckedSet();

  const wrap = el("div", { class: "gd-collections-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(99,102,241,.13),rgba(14,165,233,.09));border:1px solid rgba(148,163,184,.26);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "📚 宝藏清单广场");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "清单加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(99,102,241,.22);opacity:.92;";
  titleBox.append(title, badge);

  const tabBar = el("div");
  tabBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const modeBtns = new Map<Mode, HTMLButtonElement>();
  const defs: Array<{ id: Mode; label: string }> = [
    { id: "latest", label: "🆕 最新" },
    { id: "popular", label: "⭐ 热榜" },
    { id: "starred", label: "🔖 我的收藏" },
    { id: "new", label: "＋ 新建清单" },
  ];
  for (const d of defs) {
    const btn = el("button", { type: "button" }, d.label);
    btn.style.cssText =
      "padding:4px 10px;border-radius:999px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
    btn.addEventListener("click", () => {
      mode = d.id;
      selectedId = null;
      syncTabs();
      renderBody();
    });
    modeBtns.set(d.id, btn);
    tabBar.append(btn);
  }
  head.append(titleBox, tabBar);

  const body = el("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px;";
  wrap.append(head, body);
  container.append(wrap);

  function syncTabs() {
    for (const [id, btn] of modeBtns) {
      const on = id === mode && !selectedId;
      btn.style.background = on ? "rgba(99,102,241,.30)" : "rgba(255,255,255,.06)";
      btn.style.borderColor = on ? "rgba(99,102,241,.60)" : "rgba(148,163,184,.28)";
      btn.style.fontWeight = on ? "600" : "400";
    }
  }

  async function refreshStats() {
    try {
      const s = await api.getCollectionStats();
      badge.textContent = `${s.totalCollections} 份清单 · ${s.totalItems} 条宝藏 · ${s.totalStars} 收藏`;
    } catch {
      badge.textContent = "结构化资源共建";
    }
  }

  function emitUpdated() {
    window.dispatchEvent(new CustomEvent("guandao:collections-updated"));
  }

  const inputStyle =
    "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.26);color:inherit;font:inherit;font-size:12.5px;outline:none;";

  function renderCreateForm() {
    body.replaceChildren();
    if (!opts.loggedIn) {
      const notice = el("div", undefined, "登录后即可创建个人或社区共建的宝藏资源清单。");
      notice.style.cssText = "font-size:12px;opacity:.82;padding:6px 0;";
      const loginBtn = el("button", { type: "button" }, "前往登录");
      loginBtn.style.cssText =
        "align-self:flex-start;padding:6px 14px;border-radius:10px;border:0;background:rgba(99,102,241,.38);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
      loginBtn.addEventListener("click", () => opts.onLoginRequired?.());
      body.append(notice, loginBtn);
      return;
    }

    const catRow = el("div");
    catRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const catBtns = new Map<api.CollectionCategoryKey, HTMLButtonElement>();
    const syncCats = () => {
      for (const [id, b] of catBtns) {
        const on = id === createCat;
        b.style.background = on ? "rgba(99,102,241,.28)" : "rgba(255,255,255,.06)";
        b.style.borderColor = on ? "rgba(99,102,241,.58)" : "rgba(148,163,184,.25)";
      }
    };
    for (const c of CATS) {
      const b = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      b.style.cssText =
        "padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
      b.addEventListener("click", () => {
        createCat = c.id;
        syncCats();
      });
      catBtns.set(c.id, b);
      catRow.append(b);
    }
    syncCats();

    const titleInput = el("input", {
      type: "text",
      maxlength: "80",
      placeholder: "清单标题（如：独立开发者必用免费工具清单 / 科幻必看书单）",
    });
    titleInput.style.cssText = inputStyle;

    const descArea = el("textarea", {
      rows: "2",
      maxlength: "400",
      placeholder: "简介：这份清单适合谁？收录标准是什么？（选填）",
    });
    descArea.style.cssText = `${inputStyle}resize:vertical;`;

    const initLines = el("textarea", {
      rows: "3",
      placeholder: "初始条目（每行一条，支持格式：标题 | https://链接 | 一句话推荐语，选填）",
    });
    initLines.style.cssText = `${inputStyle}resize:vertical;`;

    const contribLabel = el("label");
    contribLabel.style.cssText = "display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;";
    const contribCb = el("input", { type: "checkbox" });
    contribCb.checked = true;
    contribLabel.append(contribCb, el("span", undefined, "允许其他社区成员向此清单补充推荐条目"));

    const submitBtn = el("button", { type: "button" }, "📚 发布宝藏清单");
    submitBtn.style.cssText =
      "align-self:flex-end;padding:7px 16px;border-radius:10px;border:0;background:linear-gradient(135deg,#6366f1,#0ea5e9);color:#fff;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;";
    submitBtn.addEventListener("click", async () => {
      const t = titleInput.value.trim();
      if (t.length < 2) {
        toast("请填写至少 2 个字的清单标题");
        return;
      }
      const parsedItems = initLines.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 15)
        .map((line) => {
          const [itTitle, itUrl = "", itNote = ""] = line.split("|").map((s) => s.trim());
          return { title: itTitle, url: itUrl, note: itNote };
        })
        .filter((x) => x.title.length >= 1);

      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      try {
        const res = await api.createCollection({
          title: t,
          category: createCat,
          description: descArea.value.trim(),
          allowContribute: contribCb.checked,
          items: parsedItems,
        });
        toast("宝藏清单已发布！");
        emitUpdated();
        refreshStats();
        selectedId = res.collection.id;
        mode = "latest";
        syncTabs();
        renderDetail(res.collection.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
        submitBtn.disabled = false;
        submitBtn.textContent = "📚 发布宝藏清单";
      }
    });

    body.append(catRow, titleInput, descArea, initLines, contribLabel, submitBtn);
  }

  async function renderDetail(id: string) {
    body.replaceChildren();
    const loading = el("div", undefined, "加载清单条目中…");
    loading.style.cssText = "font-size:12px;opacity:.75;padding:8px 0;";
    body.append(loading);
    try {
      const res = await api.getCollectionDetail(id);
      const col = res.collection;
      body.replaceChildren();

      const topBar = el("div");
      topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      const backBtn = el("button", { type: "button" }, "← 返回清单广场");
      backBtn.style.cssText =
        "padding:4px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
      backBtn.addEventListener("click", () => {
        selectedId = null;
        syncTabs();
        renderBody();
      });

      const rightActs = el("div");
      rightActs.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      if (opts.allowSaveToNotes !== false) {
        const saveBtn = el("button", { type: "button" }, "📝 清单存 Notes");
        saveBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        saveBtn.addEventListener("click", () => {
          saveMarkdownToNotes({
            title: `宝藏清单：${col.title}`,
            body: buildCollectionMarkdown(col, res.items, checkedSet),
            tags: ["宝藏清单", col.categoryLabel],
          });
          toast("已导出 Markdown 待办清单到 Guandao Notes");
        });
        rightActs.append(saveBtn);
      }
      if (col.isOwn) {
        const delBtn = el("button", { type: "button" }, "删除");
        delBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.14);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        delBtn.addEventListener("click", async () => {
          try {
            await api.deleteCollection(col.id);
            toast("清单已删除");
            selectedId = null;
            emitUpdated();
            refreshStats();
            syncTabs();
            renderBody();
          } catch (err) {
            toast(err instanceof Error ? err.message : "删除失败");
          }
        });
        rightActs.append(delBtn);
      }
      topBar.append(backBtn, rightActs);

      const doneCount = res.items.filter((it) => checkedSet.has(it.id)).length;
      const pct = res.items.length ? Math.round((doneCount / res.items.length) * 100) : 0;

      const card = el("div");
      card.style.cssText =
        "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:6px;";
      const hTitle = el("div", undefined, `${col.categoryEmoji} ${col.title}`);
      hTitle.style.cssText = "font-size:14px;font-weight:700;";
      const meta = el(
        "div",
        undefined,
        `${col.author.displayName} 创建 · ${res.items.length} 条目 · 我的本地勾选 ${doneCount}/${res.items.length} (${pct}%)`,
      );
      meta.style.cssText = "font-size:11.5px;opacity:.82;";
      card.append(hTitle, meta);
      if (col.description) {
        const d = el("div", undefined, col.description);
        d.style.cssText = "font-size:12px;opacity:.88;line-height:1.5;white-space:pre-wrap;";
        card.append(d);
      }
      const starBtn = el(
        "button",
        { type: "button" },
        `${col.starredByMe ? "⭐ 已收藏" : "☆ 收藏清单"} (${col.starCount})`,
      );
      starBtn.style.cssText = `align-self:flex-start;padding:4px 12px;border-radius:999px;border:1px solid rgba(99,102,241,.48);background:${col.starredByMe ? "rgba(99,102,241,.28)" : "rgba(255,255,255,.06)"};color:inherit;font:inherit;font-size:11.5px;cursor:pointer;`;
      starBtn.addEventListener("click", async () => {
        if (!opts.loggedIn) {
          opts.onLoginRequired?.();
          return;
        }
        try {
          await api.toggleStarCollection(col.id);
          renderDetail(col.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "收藏失败");
        }
      });
      card.append(starBtn);

      const listEl = el("div");
      listEl.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      if (!res.items.length) {
        const empty = el("div", undefined, "还没有条目，在下方添加第一条推荐资源吧！");
        empty.style.cssText = "font-size:12px;opacity:.72;padding:6px 2px;";
        listEl.append(empty);
      } else {
        for (const it of res.items) {
          const row = el("div");
          row.style.cssText =
            "padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.22);border:1px solid rgba(148,163,184,.18);display:flex;align-items:flex-start;justify-content:space-between;gap:8px;";
          const left = el("div");
          left.style.cssText = "display:flex;gap:8px;align-items:flex-start;flex:1;min-width:0;";
          const cb = el("input", { type: "checkbox" });
          cb.checked = checkedSet.has(it.id);
          cb.style.marginTop = "3px";
          cb.addEventListener("change", () => {
            if (cb.checked) checkedSet.add(it.id);
            else checkedSet.delete(it.id);
            saveCheckedSet(checkedSet);
            renderDetail(col.id);
          });
          const textCol = el("div");
          textCol.style.cssText = "display:flex;flex-direction:column;gap:2px;min-width:0;";
          const tLine = el("div", undefined, it.title);
          tLine.style.cssText = `font-size:12.5px;font-weight:600;${cb.checked ? "text-decoration:line-through;opacity:.6;" : ""}`;
          textCol.append(tLine);
          if (it.note) {
            const nLine = el("div", undefined, it.note);
            nLine.style.cssText = "font-size:11.5px;opacity:.82;line-height:1.45;";
            textCol.append(nLine);
          }
          const byLine = el("div", undefined, `贡献者：${it.author.displayName}`);
          byLine.style.cssText = "font-size:10.5px;opacity:.65;";
          textCol.append(byLine);
          left.append(cb, textCol);

          const right = el("div");
          right.style.cssText = "display:flex;gap:5px;flex-shrink:0;";
          if (it.url && it.url.startsWith("https://")) {
            const openBtn = el("button", { type: "button" }, "↗ 打开");
            openBtn.style.cssText =
              "padding:3px 8px;border-radius:7px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.14);color:inherit;font-size:11px;cursor:pointer;";
            openBtn.addEventListener("click", () => {
              window.open(it.url, "_blank", "noopener,noreferrer");
            });
            right.append(openBtn);
          }
          if (it.isOwn || col.isOwn) {
            const rmBtn = el("button", { type: "button" }, "×");
            rmBtn.style.cssText =
              "padding:3px 7px;border-radius:7px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.14);color:inherit;font-size:11px;cursor:pointer;";
            rmBtn.addEventListener("click", async () => {
              try {
                await api.deleteCollectionItem(it.id);
                emitUpdated();
                refreshStats();
                renderDetail(col.id);
              } catch (err) {
                toast(err instanceof Error ? err.message : "删除失败");
              }
            });
            right.append(rmBtn);
          }
          row.append(left, right);
          listEl.append(row);
        }
      }

      body.append(topBar, card, listEl);

      if (res.canContribute) {
        const addBox = el("div");
        addBox.style.cssText =
          "display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(148,163,184,.2);";
        addBox.append(el("strong", undefined, "＋ 补充推荐条目"));
        const itTitle = el("input", { type: "text", maxlength: "100", placeholder: "资源或条目标题 *" });
        itTitle.style.cssText = inputStyle;
        const itUrl = el("input", { type: "url", maxlength: "500", placeholder: "可选安全外链（仅限 https://...）" });
        itUrl.style.cssText = inputStyle;
        const itNote = el("input", { type: "text", maxlength: "240", placeholder: "一句话推荐理由或用法提示（选填）" });
        itNote.style.cssText = inputStyle;
        const addBtn = el("button", { type: "button" }, "追加到清单");
        addBtn.style.cssText =
          "align-self:flex-end;padding:6px 14px;border-radius:9px;border:0;background:linear-gradient(135deg,#6366f1,#0ea5e9);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";
        addBtn.addEventListener("click", async () => {
          if (itTitle.value.trim().length < 2) {
            toast("请填写至少 2 个字的条目标题");
            return;
          }
          addBtn.disabled = true;
          try {
            await api.addCollectionItem(col.id, {
              title: itTitle.value.trim(),
              url: itUrl.value.trim(),
              note: itNote.value.trim(),
            });
            toast("已补充到清单！");
            emitUpdated();
            refreshStats();
            renderDetail(col.id);
          } catch (err) {
            toast(err instanceof Error ? err.message : "添加失败");
            addBtn.disabled = false;
          }
        });
        addBox.append(itTitle, itUrl, itNote, addBtn);
        body.append(addBox);
      }
    } catch (err) {
      body.replaceChildren(el("div", undefined, err instanceof Error ? err.message : "加载清单失败"));
    }
  }

  async function renderList() {
    body.replaceChildren();
    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const chipCss = (on: boolean) =>
      `padding:3px 9px;border-radius:999px;border:1px solid ${on ? "rgba(99,102,241,.58)" : "rgba(148,163,184,.24)"};background:${on ? "rgba(99,102,241,.24)" : "rgba(255,255,255,.05)"};color:inherit;font:inherit;font-size:11px;cursor:pointer;`;
    const allChip = el("button", { type: "button" }, "全部");
    allChip.style.cssText = chipCss(catFilter === "");
    allChip.addEventListener("click", () => {
      catFilter = "";
      renderList();
    });
    filterRow.append(allChip);
    for (const c of CATS) {
      const chip = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      chip.style.cssText = chipCss(catFilter === c.id);
      chip.addEventListener("click", () => {
        catFilter = c.id;
        renderList();
      });
      filterRow.append(chip);
    }
    body.append(filterRow);

    const listBox = el("div");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    const loading = el("div", undefined, "加载宝藏清单中…");
    loading.style.cssText = "font-size:12px;opacity:.72;padding:6px 0;";
    listBox.append(loading);
    body.append(listBox);

    try {
      const res = await api.listCollections({
        sort: mode === "popular" ? "popular" : "latest",
        starred: mode === "starred",
        category: catFilter,
      });
      listBox.replaceChildren();
      if (!res.items.length) {
        const empty = el(
          "div",
          undefined,
          mode === "starred"
            ? "你还没有收藏清单，去广场逛逛或点「＋ 新建清单」吧！"
            : "当前分类下还没有宝藏清单，来创建第一份吧！",
        );
        empty.style.cssText = "font-size:12px;opacity:.74;padding:10px 4px;";
        listBox.append(empty);
        return;
      }

      for (const col of res.items) {
        const card = el("div");
        card.style.cssText =
          "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.22);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:5px;cursor:pointer;";
        card.addEventListener("click", () => {
          selectedId = col.id;
          syncTabs();
          renderDetail(col.id);
        });
        const top = el("div");
        top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
        const titleEl = el("div", undefined, `${col.categoryEmoji} ${col.title}`);
        titleEl.style.cssText = "font-size:13px;font-weight:600;";
        const countEl = el("span", undefined, `${col.itemCount} 条 · ⭐ ${col.starCount}`);
        countEl.style.cssText =
          "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(99,102,241,.22);flex-shrink:0;";
        top.append(titleEl, countEl);
        card.append(top);
        if (col.description) {
          const desc = el("div", undefined, col.description.slice(0, 90));
          desc.style.cssText = "font-size:11.5px;opacity:.8;";
          card.append(desc);
        }
        const foot = el(
          "div",
          undefined,
          `${col.author.displayName} · ${col.allowContribute ? "🤝 开放共建" : "🔒 作者维护"}`,
        );
        foot.style.cssText = "font-size:11px;opacity:.72;";
        card.append(foot);
        listBox.append(card);
      }
    } catch {
      listBox.replaceChildren(el("div", undefined, "暂时无法加载清单，请稍后重试。"));
    }
  }

  function renderBody() {
    if (selectedId) {
      renderDetail(selectedId);
      return;
    }
    if (mode === "new") renderCreateForm();
    else renderList();
  }

  syncTabs();
  refreshStats();
  renderBody();
}
