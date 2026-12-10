/**
 * Guandao OS 1.6 · 社区实用百宝箱共享面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 支持按「实用热榜 / 最新分享 / 我的收藏 / 贡献干货」切换
 * - 支持 6 大高频实用分类筛选与关键词即时搜索
 * - 每张卡片均支持：📋 一键复制正文、📝 一键存入 Guandao Notes、👍 实用点赞、🔖 收藏与安全 https 外链打开
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "./notes-bridge";

export interface VaultViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const CATEGORIES: Array<{ id: api.VaultCategoryKey; emoji: string; label: string }> = [
  { id: "prompt", emoji: "🤖", label: "AI 提示词" },
  { id: "snippet", emoji: "💻", label: "代码片段" },
  { id: "shortcut", emoji: "⚡", label: "效率技巧" },
  { id: "tool", emoji: "🛠️", label: "宝藏工具" },
  { id: "study", emoji: "📚", label: "学习干货" },
  { id: "life", emoji: "🌿", label: "生活妙招" },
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

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function mountVaultPanel(container: HTMLElement, opts: VaultViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type VaultMode = "hot" | "latest" | "saved" | "add";
  let mode: VaultMode = "hot";
  let categoryFilter: api.VaultCategoryKey | "" = "";
  let searchQuery = "";
  let addCategory: api.VaultCategoryKey = "prompt";

  const wrap = el("div", { class: "gd-vault-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(56,189,248,.12),rgba(168,85,247,.10));border:1px solid rgba(148,163,184,.26);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🧰 实用百宝箱");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "百宝箱加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,.18);opacity:.9;";
  titleBox.append(title, badge);

  const nav = el("div");
  nav.style.cssText = "display:inline-flex;gap:4px;flex-wrap:wrap;";
  const navSpecs: Array<{ id: VaultMode; label: string }> = [
    { id: "hot", label: "🔥 实用热榜" },
    { id: "latest", label: "✨ 最新分享" },
    { id: "saved", label: "🔖 我的收藏" },
    { id: "add", label: "➕ 贡献干货" },
  ];
  const navBtns = new Map<VaultMode, HTMLButtonElement>();
  const styleNav = () => {
    for (const s of navSpecs) {
      const b = navBtns.get(s.id);
      if (!b) continue;
      const active = mode === s.id;
      b.style.cssText = active
        ? "padding:4px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;"
        : "padding:4px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.05);color:inherit;font-size:11.5px;cursor:pointer;";
    }
  };
  for (const s of navSpecs) {
    const b = el("button", { type: "button" }, s.label);
    b.addEventListener("click", () => switchMode(s.id));
    navBtns.set(s.id, b);
    nav.append(b);
  }
  head.append(titleBox, nav);

  const body = el("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px;";
  wrap.append(head, body);
  container.append(wrap);

  const refreshStats = async () => {
    try {
      const st = await api.getVaultStats();
      badge.textContent = `${st.totalItems} 张干货 · ${st.totalHelpful} 次实用`;
    } catch {
      badge.textContent = "实用百宝箱已就绪";
    }
  };

  const renderCard = (item: api.VaultItem): HTMLElement => {
    const card = el("div");
    card.style.cssText =
      "padding:10px 12px;border-radius:14px;background:rgba(15,23,42,.44);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:7px;";

    const top = el("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const heading = el("strong", undefined, `${item.categoryEmoji} ${item.title}`);
    heading.style.cssText = "font-size:13px;";
    const catTag = el("span", undefined, `#${item.categoryLabel}`);
    catTag.style.cssText =
      "font-size:10.5px;padding:2px 7px;border-radius:999px;background:rgba(56,189,248,.16);opacity:.88;";
    top.append(heading, catTag);
    card.append(top);

    const isCodeLike = item.category === "snippet" || item.category === "prompt";
    const previewLimit = opts.compact ? 180 : 280;
    let expanded = item.body.length <= previewLimit;

    const contentEl = el(isCodeLike ? "pre" : "div");
    contentEl.style.cssText = isCodeLike
      ? "margin:0;padding:8px 10px;border-radius:10px;background:rgba(2,6,23,.55);border:1px solid rgba(148,163,184,.15);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;"
      : "font-size:12.5px;line-height:1.6;opacity:.92;white-space:pre-wrap;word-break:break-word;";

    const syncBodyText = () => {
      contentEl.textContent = expanded ? item.body : `${item.body.slice(0, previewLimit)}…`;
    };
    syncBodyText();
    card.append(contentEl);

    if (item.body.length > previewLimit) {
      const toggleBtn = el("button", { type: "button" }, "展开全文");
      toggleBtn.style.cssText =
        "align-self:flex-start;padding:2px 8px;border-radius:8px;border:none;background:rgba(148,163,184,.16);color:inherit;font-size:11px;cursor:pointer;";
      toggleBtn.addEventListener("click", () => {
        expanded = !expanded;
        syncBodyText();
        toggleBtn.textContent = expanded ? "收起" : "展开全文";
      });
      card.append(toggleBtn);
    }

    if (item.tags.length) {
      const tagRow = el("div");
      tagRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
      for (const tg of item.tags) {
        const chip = el("span", undefined, `#${tg}`);
        chip.style.cssText =
          "font-size:10.5px;padding:1px 7px;border-radius:999px;background:rgba(168,85,247,.16);opacity:.85;";
        tagRow.append(chip);
      }
      card.append(tagRow);
    }

    const foot = el("div");
    foot.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;opacity:.88;";
    const who = el("span", undefined, `贡献者：${item.author.displayName}`);
    const acts = el("div");
    acts.style.cssText = "display:inline-flex;gap:6px;flex-wrap:wrap;";

    const copyBtn = el("button", { type: "button" }, "📋 复制");
    copyBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.14);color:inherit;font-size:11px;cursor:pointer;";
    copyBtn.addEventListener("click", async () => {
      const ok = await copyTextSafe(item.body);
      toast(ok ? `已复制「${item.title}」正文到剪贴板` : "复制失败，请手动选中复制");
    });
    acts.append(copyBtn);

    if (opts.allowSaveToNotes !== false) {
      const noteBtn = el("button", { type: "button" }, "📝 存笔记");
      noteBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(168,85,247,.38);background:rgba(168,85,247,.14);color:inherit;font-size:11px;cursor:pointer;";
      noteBtn.addEventListener("click", () => {
        const mdBody = [
          `> 来源：Guandao 实用百宝箱 · ${item.categoryLabel} · 作者：${item.author.displayName}`,
          "",
          isCodeLike ? "```\n" + item.body + "\n```" : item.body,
          item.linkUrl ? `\n参考链接：${item.linkUrl}` : "",
        ].join("\n");
        saveMarkdownToNotes({
          title: `[百宝箱] ${item.title}`,
          body: mdBody,
          tags: [item.categoryLabel, ...item.tags],
          folder: "inbox",
        });
        toast(`已将「${item.title}」存入 Guandao Notes 收集箱`);
      });
      acts.append(noteBtn);
    }

    if (item.linkUrl && item.linkUrl.startsWith("https://")) {
      const linkBtn = el("button", { type: "button" }, "🔗 打开链接");
      linkBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(52,211,153,.35);background:rgba(52,211,153,.12);color:inherit;font-size:11px;cursor:pointer;";
      linkBtn.addEventListener("click", () => {
        window.open(item.linkUrl, "_blank", "noopener,noreferrer");
      });
      acts.append(linkBtn);
    }

    const helpBtn = el(
      "button",
      { type: "button" },
      `${item.helpfulByMe ? "👍" : "🤍"} 实用 ${item.helpfulCount}`,
    );
    helpBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(251,191,36,.35);background:rgba(251,191,36,.12);color:inherit;font-size:11px;cursor:pointer;";
    helpBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        toast("登录后即可标记「实用」");
        opts.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleVaultHelpful(item.id);
        item.helpfulByMe = res.helpfulByMe;
        item.helpfulCount = res.helpfulCount;
        helpBtn.textContent = `${item.helpfulByMe ? "👍" : "🤍"} 实用 ${item.helpfulCount}`;
        void refreshStats();
      } catch (e) {
        toast((e as Error).message || "操作失败");
      }
    });
    acts.append(helpBtn);

    const bmBtn = el(
      "button",
      { type: "button" },
      `${item.bookmarkedByMe ? "🔖" : "📑"} 收藏 ${item.bookmarkCount}`,
    );
    bmBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.1);color:inherit;font-size:11px;cursor:pointer;";
    bmBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        toast("登录后即可收藏实用卡片");
        opts.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleVaultBookmark(item.id);
        item.bookmarkedByMe = res.bookmarkedByMe;
        item.bookmarkCount = res.bookmarkCount;
        bmBtn.textContent = `${item.bookmarkedByMe ? "🔖" : "📑"} 收藏 ${item.bookmarkCount}`;
        if (mode === "saved" && !res.bookmarkedByMe) {
          void renderList("saved");
        }
      } catch (e) {
        toast((e as Error).message || "收藏失败");
      }
    });
    acts.append(bmBtn);

    if (item.isOwn) {
      const delBtn = el("button", { type: "button" }, "下架");
      delBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:inherit;font-size:11px;cursor:pointer;";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteVaultItem(item.id);
          toast("已下架该实用卡片");
          void refreshStats();
          void renderList(mode === "latest" ? "latest" : mode === "saved" ? "saved" : "hot");
        } catch (e) {
          toast((e as Error).message || "下架失败");
        }
      });
      acts.append(delBtn);
    }

    foot.append(who, acts);
    card.append(foot);
    return card;
  };

  const renderList = async (listMode: "hot" | "latest" | "saved") => {
    body.replaceChildren();

    if (listMode === "saved" && !opts.loggedIn) {
      const tip = el("div", undefined, "登录后可查看与跨设备同步你收藏的实用干货卡片。");
      tip.style.cssText = "padding:12px;text-align:center;font-size:12px;opacity:.85;";
      const loginBtn = el("button", { type: "button" }, "去登录");
      loginBtn.style.cssText =
        "align-self:center;padding:6px 14px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12px;cursor:pointer;";
      loginBtn.addEventListener("click", () => opts.onLoginRequired?.());
      body.append(tip, loginBtn);
      return;
    }

    const toolbar = el("div");
    toolbar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const searchInput = el("input", {
      type: "search",
      placeholder: "搜索提示词、代码片段、工具关键词…",
    }) as HTMLInputElement;
    searchInput.value = searchQuery;
    searchInput.style.cssText =
      "flex:1;min-width:150px;padding:6px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.38);color:inherit;font-size:12px;";
    const searchBtn = el("button", { type: "button" }, "搜索");
    searchBtn.style.cssText =
      "padding:6px 12px;border-radius:10px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.16);color:inherit;font-size:12px;cursor:pointer;";
    const triggerSearch = () => {
      searchQuery = searchInput.value.trim();
      void renderList(listMode);
    };
    searchBtn.addEventListener("click", triggerSearch);
    searchInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        triggerSearch();
      }
    });
    toolbar.append(searchInput, searchBtn);

    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const allChip = el("button", { type: "button" }, "全部分类");
    allChip.style.cssText = `padding:3px 8px;border-radius:999px;border:1px solid ${categoryFilter === "" ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${categoryFilter === "" ? "rgba(56,189,248,.22)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
    allChip.addEventListener("click", () => {
      categoryFilter = "";
      void renderList(listMode);
    });
    filterRow.append(allChip);

    for (const c of CATEGORIES) {
      const active = categoryFilter === c.id;
      const b = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      b.style.cssText = `padding:3px 8px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${active ? "rgba(56,189,248,.22)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
      b.addEventListener("click", () => {
        categoryFilter = c.id;
        void renderList(listMode);
      });
      filterRow.append(b);
    }

    const listBox = el("div", undefined, "正在读取实用百宝箱…");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:8px;font-size:12px;";
    body.append(toolbar, filterRow, listBox);

    try {
      const res = await api.listVaultItems({
        sort: listMode === "latest" ? "latest" : "hot",
        category: categoryFilter,
        q: searchQuery,
        bookmarked: listMode === "saved",
      });
      listBox.replaceChildren();
      if (!res.items.length) {
        const empty = el(
          "div",
          undefined,
          listMode === "saved"
            ? "还没有收藏的干货卡片，去「实用热榜」逛逛吧 🔖"
            : "暂时没有匹配的实用卡片，点击「贡献干货」分享你的压箱底技巧 🧰",
        );
        empty.style.cssText = "padding:14px;text-align:center;opacity:.82;";
        listBox.append(empty);
        return;
      }
      for (const item of res.items) listBox.append(renderCard(item));
    } catch {
      listBox.textContent = "加载百宝箱失败，请稍后重试";
    }
  };

  const renderAddForm = () => {
    body.replaceChildren();
    if (!opts.loggedIn) {
      const tip = el("div", undefined, "登录后即可向社区实用百宝箱贡献 AI 提示词、代码片段或高效技巧。");
      tip.style.cssText = "padding:12px;text-align:center;font-size:12px;opacity:.85;";
      const loginBtn = el("button", { type: "button" }, "去登录");
      loginBtn.style.cssText =
        "align-self:center;padding:6px 14px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12px;cursor:pointer;";
      loginBtn.addEventListener("click", () => opts.onLoginRequired?.());
      body.append(tip, loginBtn);
      return;
    }

    const catRow = el("div");
    catRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const catBtns = new Map<api.VaultCategoryKey, HTMLButtonElement>();
    const paintCats = () => {
      for (const c of CATEGORIES) {
        const b = catBtns.get(c.id);
        if (!b) continue;
        const active = addCategory === c.id;
        b.style.cssText = `padding:4px 9px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${active ? "rgba(56,189,248,.22)" : "transparent"};color:inherit;font-size:11.5px;cursor:pointer;`;
      }
    };
    for (const c of CATEGORIES) {
      const b = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      b.addEventListener("click", () => {
        addCategory = c.id;
        paintCats();
      });
      catBtns.set(c.id, b);
      catRow.append(b);
    }
    paintCats();

    const inputStyle =
      "padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.38);color:inherit;font-size:12.5px;";
    const titleInput = el("input", {
      type: "text",
      maxlength: "80",
      placeholder: "标题（例如：代码 Review 高质量 Prompt / Git 撤销暂存速查）",
    }) as HTMLInputElement;
    titleInput.style.cssText = inputStyle;

    const bodyInput = el("textarea", {
      rows: "5",
      maxlength: "2000",
      placeholder: "粘贴可直接复用的提示词、命令代码片段或分步实用攻略（6~2000 字）…",
    }) as HTMLTextAreaElement;
    bodyInput.style.cssText = `${inputStyle}resize:vertical;font-family:inherit;line-height:1.55;`;

    const metaRow = el("div");
    metaRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const tagsInput = el("input", {
      type: "text",
      maxlength: "60",
      placeholder: "标签（空格或逗号分隔，最多 3 个）",
    }) as HTMLInputElement;
    tagsInput.style.cssText = inputStyle;
    const linkInput = el("input", {
      type: "url",
      maxlength: "360",
      placeholder: "可选参考链接（仅支持 https://）",
    }) as HTMLInputElement;
    linkInput.style.cssText = inputStyle;
    metaRow.append(tagsInput, linkInput);

    const submitBtn = el("button", { type: "button" }, "🚀 发布到实用百宝箱");
    submitBtn.style.cssText =
      "padding:8px 14px;border-radius:11px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12.5px;font-weight:700;cursor:pointer;";
    submitBtn.addEventListener("click", async () => {
      const t = titleInput.value.trim();
      const b = bodyInput.value.trim();
      if (t.length < 2) {
        toast("标题至少需要 2 个字");
        return;
      }
      if (b.length < 6) {
        toast("正文内容至少需要 6 个字");
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.createVaultItem({
          title: t,
          category: addCategory,
          body: b,
          tags: tagsInput.value.trim(),
          linkUrl: linkInput.value.trim() || undefined,
        });
        toast("干货已发布到社区实用百宝箱 🧰");
        window.dispatchEvent(new CustomEvent("guandao:vault-updated"));
        void refreshStats();
        switchMode("latest");
      } catch (e) {
        toast((e as Error).message || "发布失败");
      } finally {
        submitBtn.disabled = false;
      }
    });

    body.append(catRow, titleInput, bodyInput, metaRow, submitBtn);
  };

  const switchMode = (next: VaultMode) => {
    mode = next;
    styleNav();
    if (next === "add") renderAddForm();
    else void renderList(next);
  };

  void refreshStats();
  switchMode("hot");
}
