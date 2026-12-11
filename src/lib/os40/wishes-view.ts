/**
 * Guandao OS 1.11 · 社区灵感与心愿墙（Community Wishlist & Build Board）共享纯 DOM 视图
 *
 * 桌面社交中心（social-views.ts）与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 5 大分类 + 4 推进阶段筛选（征集中 / 已排期 / 开发中 / 已上线）+ 热度/最新排序 + 关键词检索
 *   - 一键「▲ 想要」热度投票 + 发起人/管理员实时更新阶段流转
 *   - 结构化反馈讨论（💡 方案建议 / 🎯 使用场景 / 👏 加油支持）
 *   - 一键将心愿与社区反馈整理为 Markdown 需求提案（RFC/PRD）存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type WishesPanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const CATEGORIES: Array<{ key: api.WishCategoryKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "feature", emoji: "🚀", label: "OS 新功能" },
  { key: "tool", emoji: "🧰", label: "实用工具" },
  { key: "creative", emoji: "✨", label: "创意玩法" },
  { key: "improve", emoji: "⚡", label: "体验优化" },
  { key: "project", emoji: "🌱", label: "独立项目" },
];

const STAGES: Array<{ key: api.WishStageKey | "all"; emoji: string; label: string; color: string }> = [
  { key: "all", emoji: "📋", label: "全部阶段", color: "#94a3b8" },
  { key: "open", emoji: "💡", label: "征集中", color: "#38bdf8" },
  { key: "planned", emoji: "📌", label: "已排期", color: "#a78bfa" },
  { key: "building", emoji: "🔨", label: "开发中", color: "#fbbf24" },
  { key: "shipped", emoji: "✅", label: "已上线", color: "#34d399" },
];

const NOTE_KINDS: Array<{ key: api.WishNoteKindKey; emoji: string; label: string }> = [
  { key: "suggestion", emoji: "💡", label: "方案建议" },
  { key: "usecase", emoji: "🎯", label: "使用场景" },
  { key: "support", emoji: "👏", label: "加油支持" },
];

const STAGE_COLOR: Record<api.WishStageKey, string> = {
  open: "#38bdf8",
  planned: "#a78bfa",
  building: "#fbbf24",
  shipped: "#34d399",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { cls?: string; text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts?.cls) node.className = opts.cls;
  if (opts?.text !== undefined) node.textContent = opts.text;
  if (opts?.css) node.style.cssText = opts.css;
  return node;
}

function fmtRelTime(ts: number): string {
  if (!ts) return "";
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function buildWishMarkdown(wish: api.WishItem, notes: api.WishNoteItem[]): string {
  const lines: string[] = [
    `# ${wish.categoryEmoji} 灵感提案：${wish.title}`,
    "",
    `- **分类**：${wish.categoryEmoji} ${wish.categoryLabel}`,
    `- **当前阶段**：${wish.stageEmoji} ${wish.stageLabel}`,
    `- **热度支持**：▲ ${wish.upvoteCount} 人想要 · ${wish.noteCount} 条社区反馈`,
    `- **发起人**：${wish.author.displayName}`,
  ];
  if (wish.tags.length > 0) {
    lines.push(`- **标签**：${wish.tags.map((t) => `#${t}`).join(" ")}`);
  }
  lines.push("", "## 核心描述与目标", "", wish.summary || "（暂无补充说明）", "");

  const usecases = notes.filter((n) => n.kind === "usecase");
  const suggestions = notes.filter((n) => n.kind === "suggestion");
  const supports = notes.filter((n) => n.kind === "support");

  lines.push("## 🎯 社区使用场景");
  if (usecases.length === 0) {
    lines.push("- 暂未收集到具体场景。");
  } else {
    for (const n of usecases) {
      lines.push(`- **${n.author.displayName}**：${n.body}`);
    }
  }
  lines.push("", "## 💡 实现方案与建议");
  if (suggestions.length === 0) {
    lines.push("- 暂未收集到具体方案建议。");
  } else {
    for (const n of suggestions) {
      lines.push(`- **${n.author.displayName}**：${n.body}`);
    }
  }
  if (supports.length > 0) {
    lines.push("", "## 👏 社区加油声");
    for (const n of supports) {
      lines.push(`- **${n.author.displayName}**：${n.body}`);
    }
  }
  lines.push("", "---", "*由 Guandao OS「灵感与心愿墙」一键整理导出*");
  return lines.join("\n");
}

function notifyUpdated() {
  try {
    window.dispatchEvent(new CustomEvent("guandao:wishes-updated"));
  } catch {
    // non-browser
  }
}

export function mountWishesPanel(host: HTMLElement, options: WishesPanelOptions): () => void {
  const toast = (m: string) => options.onToast?.(m);
  const compact = Boolean(options.compact);

  let category: api.WishCategoryKey | "all" = "all";
  let stage: api.WishStageKey | "all" = "all";
  let sort: "hot" | "new" = "hot";
  let searchQ = "";
  let mineOnly = false;
  let showComposer = false;
  let loading = false;
  let items: api.WishItem[] = [];
  let stats: api.WishStats | null = null;
  let selectedId: string | null = null;
  let detailData: { wish: api.WishItem; canManageStage: boolean; notes: api.WishNoteItem[] } | null = null;
  let detailLoading = false;
  let disposed = false;

  const wrap = el("div", {
    css: `border-radius:16px;padding:${compact ? "12px" : "14px 16px"};background:linear-gradient(135deg,rgba(56,189,248,0.10),rgba(167,139,250,0.08));border:1px solid rgba(148,163,184,0.22);color:inherit;font-size:${compact ? "12.5px" : "13px"};`,
  });
  host.replaceChildren(wrap);

  const loadList = async () => {
    loading = true;
    render();
    try {
      const [sRes, lRes] = await Promise.all([
        api.getWishStats().catch(() => null),
        api.listWishes({ category, stage, sort, q: searchQ, mine: mineOnly }),
      ]);
      if (disposed) return;
      if (sRes) stats = sRes;
      items = lRes.items || [];
    } catch (err) {
      if (!disposed) toast(err instanceof Error ? err.message : "加载灵感心愿失败");
    } finally {
      loading = false;
      if (!disposed) render();
    }
  };

  const loadDetail = async (id: string) => {
    selectedId = id;
    detailLoading = true;
    render();
    try {
      const res = await api.getWishDetail(id);
      if (disposed) return;
      detailData = res;
    } catch (err) {
      if (!disposed) {
        toast(err instanceof Error ? err.message : "读取心愿详情失败");
        selectedId = null;
        detailData = null;
      }
    } finally {
      detailLoading = false;
      if (!disposed) render();
    }
  };

  const handleUpvote = async (wish: api.WishItem) => {
    if (!options.loggedIn) {
      options.onLoginRequired?.();
      toast("请先登录后再为心愿投票");
      return;
    }
    try {
      const res = await api.toggleWishUpvote(wish.id);
      wish.upvotedByMe = res.upvoted;
      wish.upvoteCount = res.upvoteCount;
      if (detailData && detailData.wish.id === wish.id) {
        detailData.wish.upvotedByMe = res.upvoted;
        detailData.wish.upvoteCount = res.upvoteCount;
      }
      toast(res.upvoted ? "已点亮「▲ 想要」支持" : "已取消投票");
      notifyUpdated();
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : "投票失败");
    }
  };

  const renderComposer = (): HTMLElement => {
    const form = el("form", {
      css: "display:flex;flex-direction:column;gap:8px;margin-top:10px;padding:12px;border-radius:12px;background:rgba(15,23,42,0.34);border:1px solid rgba(148,163,184,0.2);",
    });

    const row1 = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
    const titleInput = el("input", {
      css: "flex:1 1 220px;min-width:0;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font:inherit;",
    });
    titleInput.placeholder = "一句话标题（例：支持全局快捷键一键截图贴图）";
    titleInput.maxLength = 90;

    const catSel = el("select", {
      css: "padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font:inherit;",
    });
    for (const c of CATEGORIES.filter((x) => x.key !== "all")) {
      const opt = el("option", { text: `${c.emoji} ${c.label}` });
      opt.value = c.key;
      catSel.appendChild(opt);
    }
    row1.append(titleInput, catSel);

    const summaryInput = el("textarea", {
      css: "width:100%;box-sizing:border-box;min-height:68px;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font:inherit;resize:vertical;",
    });
    summaryInput.placeholder = "描述痛点场景、期望体验或实现思路，帮助大家共鸣与共建…";
    summaryInput.maxLength = 1200;

    const row2 = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    const tagsInput = el("input", {
      css: "flex:1 1 180px;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.45);color:inherit;font:inherit;font-size:12px;",
    });
    tagsInput.placeholder = "可选标签（逗号分隔，如 效率, 快捷键, 离线）";

    const cancelBtn = el("button", {
      text: "取消",
      css: "padding:7px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:transparent;color:inherit;cursor:pointer;font:inherit;",
    });
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      showComposer = false;
      render();
    });

    const submitBtn = el("button", {
      text: "💡 发布灵感心愿",
      css: "padding:7px 14px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font:inherit;",
    });
    submitBtn.type = "submit";
    row2.append(tagsInput, cancelBtn, submitBtn);

    form.append(row1, summaryInput, row2);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        toast("请先登录后再发起心愿");
        return;
      }
      const title = titleInput.value.trim();
      const summary = summaryInput.value.trim();
      if (title.length < 4) {
        toast("标题至少需要 4 个字");
        return;
      }
      if (summary.length < 6) {
        toast("请至少填写 6 个字的场景说明");
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.createWish({
          title,
          category: catSel.value as api.WishCategoryKey,
          summary,
          tags: tagsInput.value,
        });
        showComposer = false;
        toast("灵感心愿已发布到广场 💡");
        notifyUpdated();
        await loadList();
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
      } finally {
        submitBtn.disabled = false;
      }
    });
    return form;
  };

  const renderDetail = (): HTMLElement => {
    const box = el("div", {
      css: "margin-top:10px;padding:12px;border-radius:12px;background:rgba(15,23,42,0.36);border:1px solid rgba(148,163,184,0.22);display:flex;flex-direction:column;gap:10px;",
    });
    const backBtn = el("button", {
      text: "← 返回心愿列表",
      css: "align-self:flex-start;padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.4);color:inherit;cursor:pointer;font-size:12px;",
    });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      selectedId = null;
      detailData = null;
      render();
    });
    box.appendChild(backBtn);

    if (detailLoading || !detailData) {
      box.appendChild(el("div", { text: "正在加载心愿详情与社区反馈…", css: "opacity:.72;padding:16px 0;" }));
      return box;
    }

    const { wish, canManageStage, notes } = detailData;
    const header = el("div", { css: "display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;" });
    const left = el("div", { css: "flex:1 1 240px;min-width:0;" });
    const badges = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;align-items:center;" });
    badges.appendChild(
      el("span", {
        text: `${wish.categoryEmoji} ${wish.categoryLabel}`,
        css: "padding:2px 8px;border-radius:999px;background:rgba(148,163,184,0.16);font-size:11px;",
      }),
    );
    badges.appendChild(
      el("span", {
        text: `${wish.stageEmoji} ${wish.stageLabel}`,
        css: `padding:2px 8px;border-radius:999px;background:rgba(15,23,42,0.55);border:1px solid ${STAGE_COLOR[wish.stage]};color:${STAGE_COLOR[wish.stage]};font-size:11px;font-weight:600;`,
      }),
    );
    for (const tag of wish.tags) {
      badges.appendChild(
        el("span", {
          text: `#${tag}`,
          css: "padding:2px 7px;border-radius:999px;background:rgba(56,189,248,0.12);color:#7dd3fc;font-size:11px;",
        }),
      );
    }
    left.append(
      badges,
      el("div", { text: wish.title, css: "font-size:15px;font-weight:700;line-height:1.4;" }),
      el("div", {
        text: `由 ${wish.author.displayName} 发起 · ${fmtRelTime(wish.createdAt)}`,
        css: "font-size:11.5px;opacity:.7;margin-top:3px;",
      }),
    );

    const voteBtn = el("button", {
      text: `${wish.upvotedByMe ? "▲ 已支持" : "▲ 想要"} ${wish.upvoteCount}`,
      css: `padding:8px 14px;border-radius:10px;border:1px solid ${wish.upvotedByMe ? "#38bdf8" : "rgba(148,163,184,0.32)"};background:${wish.upvotedByMe ? "rgba(56,189,248,0.22)" : "rgba(15,23,42,0.5)"};color:inherit;font-weight:700;cursor:pointer;font-size:12.5px;`,
    });
    voteBtn.type = "button";
    voteBtn.addEventListener("click", () => handleUpvote(wish));
    header.append(left, voteBtn);

    const summaryEl = el("div", {
      text: wish.summary,
      css: "white-space:pre-wrap;line-height:1.6;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.14);",
    });

    const actionBar = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
    if (options.allowSaveToNotes) {
      const saveBtn = el("button", {
        text: "📝 导出提案至 Notes",
        css: "padding:6px 11px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.12);color:inherit;cursor:pointer;font-size:12px;",
      });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        const md = buildWishMarkdown(wish, notes);
        saveMarkdownToNotes({
          title: `灵感提案 - ${wish.title.slice(0, 36)}`,
          body: md,
          tags: ["灵感心愿墙", wish.categoryLabel, wish.stageLabel],
        });
        toast("已整理为 Markdown 需求提案存入 Guandao Notes");
      });
      actionBar.appendChild(saveBtn);
    }

    if (canManageStage) {
      const stageSel = el("select", {
        css: "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.78);color:inherit;font-size:12px;",
      });
      for (const st of STAGES.filter((x) => x.key !== "all")) {
        const opt = el("option", { text: `推进状态：${st.emoji} ${st.label}` });
        opt.value = st.key;
        if (st.key === wish.stage) opt.selected = true;
        stageSel.appendChild(opt);
      }
      stageSel.addEventListener("change", async () => {
        try {
          const res = await api.updateWishStage(wish.id, stageSel.value as api.WishStageKey);
          wish.stage = res.stage;
          wish.stageEmoji = res.stageEmoji;
          wish.stageLabel = res.stageLabel;
          toast(`已将心愿推进至「${res.stageLabel}」`);
          notifyUpdated();
          render();
        } catch (err) {
          toast(err instanceof Error ? err.message : "更新状态失败");
        }
      });
      actionBar.appendChild(stageSel);
    }

    if (wish.isOwn) {
      const delBtn = el("button", {
        text: "删除心愿",
        css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(248,113,113,0.35);background:rgba(248,113,113,0.1);color:#fca5a5;cursor:pointer;font-size:12px;margin-left:auto;",
      });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteWish(wish.id);
          toast("心愿已删除");
          selectedId = null;
          detailData = null;
          notifyUpdated();
          await loadList();
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败");
        }
      });
      actionBar.appendChild(delBtn);
    }

    // 反馈列表
    const notesTitle = el("div", {
      text: `社区方案与反馈（${notes.length}）`,
      css: "font-weight:700;font-size:12.5px;margin-top:4px;",
    });
    const notesList = el("div", { css: "display:flex;flex-direction:column;gap:7px;" });
    if (notes.length === 0) {
      notesList.appendChild(
        el("div", {
          text: "还没有反馈，来补充第一个使用场景或实现思路吧～",
          css: "opacity:.68;font-size:12px;padding:8px 0;",
        }),
      );
    } else {
      for (const n of notes) {
        const card = el("div", {
          css: "padding:8px 10px;border-radius:10px;background:rgba(15,23,42,0.38);border:1px solid rgba(148,163,184,0.16);display:flex;flex-direction:column;gap:4px;",
        });
        const meta = el("div", { css: "display:flex;align-items:center;gap:6px;font-size:11.5px;opacity:.8;" });
        meta.append(
          el("span", {
            text: `${n.kindEmoji} ${n.kindLabel}`,
            css: "padding:1px 7px;border-radius:999px;background:rgba(148,163,184,0.18);",
          }),
          el("strong", { text: n.author.displayName }),
          el("span", { text: fmtRelTime(n.createdAt), css: "opacity:.7;" }),
        );
        if (n.isOwn || wish.isOwn) {
          const rm = el("button", {
            text: "删除",
            css: "margin-left:auto;border:0;background:none;color:#fca5a5;cursor:pointer;font-size:11px;",
          });
          rm.type = "button";
          rm.addEventListener("click", async () => {
            try {
              await api.deleteWishNote(n.id);
              toast("已删除反馈");
              await loadDetail(wish.id);
            } catch (err) {
              toast(err instanceof Error ? err.message : "删除失败");
            }
          });
          meta.appendChild(rm);
        }
        card.append(meta, el("div", { text: n.body, css: "white-space:pre-wrap;line-height:1.5;" }));
        notesList.appendChild(card);
      }
    }

    // 补充反馈表单
    const noteForm = el("form", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;" });
    const kindSel = el("select", {
      css: "padding:7px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px;",
    });
    for (const k of NOTE_KINDS) {
      const opt = el("option", { text: `${k.emoji} ${k.label}` });
      opt.value = k.key;
      kindSel.appendChild(opt);
    }
    const noteInput = el("input", {
      css: "flex:1 1 200px;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font-size:12.5px;",
    });
    noteInput.placeholder = "补充你的使用场景、实现方案或支持…";
    noteInput.maxLength = 600;
    const sendBtn = el("button", {
      text: "发送反馈",
      css: "padding:7px 12px;border-radius:8px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
    });
    sendBtn.type = "submit";
    noteForm.append(kindSel, noteInput, sendBtn);
    noteForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        toast("请先登录后再发表反馈");
        return;
      }
      const txt = noteInput.value.trim();
      if (txt.length < 2) {
        toast("反馈内容至少 2 个字");
        return;
      }
      sendBtn.disabled = true;
      try {
        await api.createWishNote(wish.id, { kind: kindSel.value as api.WishNoteKindKey, body: txt });
        noteInput.value = "";
        toast("反馈已发布");
        notifyUpdated();
        await loadDetail(wish.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布反馈失败");
      } finally {
        sendBtn.disabled = false;
      }
    });

    box.append(header, summaryEl, actionBar, notesTitle, notesList, noteForm);
    return box;
  };

  const render = () => {
    wrap.replaceChildren();

    // Top bar
    const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" });
    const titleBox = el("div");
    titleBox.append(
      el("div", { text: "💡 灵感与心愿墙 · Community Wishlist", css: "font-weight:700;font-size:14px;" }),
      el("div", {
        text: stats
          ? `${stats.totalWishes} 个心愿 · ${stats.buildingCount} 开发中 · ${stats.shippedCount} 已上线 · ${stats.totalVotes} 次想要`
          : "提出你最想要的 OS 新功能、工具点子或项目构想，按热度共创推进",
        css: "font-size:11.5px;opacity:.76;margin-top:2px;",
      }),
    );

    const actions = el("div", { css: "display:flex;gap:6px;align-items:center;" });
    const newBtn = el("button", {
      text: showComposer ? "收起表单" : "+ 许下新心愿",
      css: "padding:6px 11px;border-radius:9px;border:0;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:12px;",
    });
    newBtn.type = "button";
    newBtn.addEventListener("click", () => {
      if (!options.loggedIn && !showComposer) {
        options.onLoginRequired?.();
        toast("请先登录后再发起心愿");
        return;
      }
      showComposer = !showComposer;
      selectedId = null;
      render();
    });
    const refreshBtn = el("button", {
      text: "刷新",
      css: "padding:6px 9px;border-radius:9px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.35);color:inherit;cursor:pointer;font-size:12px;",
    });
    refreshBtn.type = "button";
    refreshBtn.addEventListener("click", () => {
      if (selectedId) loadDetail(selectedId);
      else loadList();
    });
    actions.append(newBtn, refreshBtn);
    top.append(titleBox, actions);
    wrap.appendChild(top);

    if (showComposer) {
      wrap.appendChild(renderComposer());
    }

    if (selectedId) {
      wrap.appendChild(renderDetail());
      return;
    }

    // Filter bar
    const filterRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;margin-top:10px;align-items:center;" });
    for (const c of CATEGORIES) {
      const active = category === c.key;
      const btn = el("button", {
        text: `${c.emoji} ${c.label}`,
        css: `padding:4px 9px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,0.22)"};background:${active ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.28)"};color:inherit;cursor:pointer;font-size:11.5px;`,
      });
      btn.type = "button";
      btn.addEventListener("click", () => {
        category = c.key;
        loadList();
      });
      filterRow.appendChild(btn);
    }
    wrap.appendChild(filterRow);

    const subRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center;" });
    const stageSel = el("select", {
      css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.26);background:rgba(15,23,42,0.7);color:inherit;font-size:11.5px;",
    });
    for (const st of STAGES) {
      const opt = el("option", { text: `${st.emoji} ${st.label}` });
      opt.value = st.key;
      if (st.key === stage) opt.selected = true;
      stageSel.appendChild(opt);
    }
    stageSel.addEventListener("change", () => {
      stage = stageSel.value as api.WishStageKey | "all";
      loadList();
    });

    const sortSel = el("select", {
      css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.26);background:rgba(15,23,42,0.7);color:inherit;font-size:11.5px;",
    });
    const optHot = el("option", { text: "🔥 最多想要" });
    optHot.value = "hot";
    optHot.selected = sort === "hot";
    const optNew = el("option", { text: "🕒 最新发布" });
    optNew.value = "new";
    optNew.selected = sort === "new";
    sortSel.append(optHot, optNew);
    sortSel.addEventListener("change", () => {
      sort = sortSel.value as "hot" | "new";
      loadList();
    });

    const qInput = el("input", {
      css: "flex:1 1 130px;min-width:0;padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.45);color:inherit;font-size:11.5px;",
    });
    qInput.placeholder = "搜索心愿关键词…";
    qInput.value = searchQ;
    qInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = qInput.value.trim();
        loadList();
      }
    });

    subRow.append(stageSel, sortSel, qInput);
    if (options.loggedIn) {
      const mineBtn = el("button", {
        text: mineOnly ? "★ 我的心愿" : "☆ 我的心愿",
        css: `padding:5px 9px;border-radius:8px;border:1px solid ${mineOnly ? "#a78bfa" : "rgba(148,163,184,0.25)"};background:${mineOnly ? "rgba(167,139,250,0.2)" : "transparent"};color:inherit;cursor:pointer;font-size:11.5px;`,
      });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        mineOnly = !mineOnly;
        loadList();
      });
      subRow.appendChild(mineBtn);
    }
    wrap.appendChild(subRow);

    // List
    const listEl = el("div", { css: "display:flex;flex-direction:column;gap:8px;margin-top:10px;" });
    if (loading) {
      listEl.appendChild(el("div", { text: "正在加载灵感心愿墙…", css: "opacity:.7;padding:12px 0;" }));
    } else if (items.length === 0) {
      listEl.appendChild(
        el("div", {
          text: "当前筛选下还没有心愿，点击右上角「+ 许下新心愿」成为第一位共创者吧 ✨",
          css: "opacity:.72;padding:16px 8px;text-align:center;",
        }),
      );
    } else {
      for (const item of items) {
        const card = el("div", {
          css: "display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.34);border:1px solid rgba(148,163,184,0.18);",
        });

        const voteBtn = el("button", {
          css: `min-width:52px;padding:6px 6px;border-radius:10px;border:1px solid ${item.upvotedByMe ? "#38bdf8" : "rgba(148,163,184,0.28)"};background:${item.upvotedByMe ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.45)"};color:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;flex-shrink:0;`,
        });
        voteBtn.type = "button";
        voteBtn.append(
          el("span", { text: "▲", css: `font-size:10px;color:${item.upvotedByMe ? "#38bdf8" : "inherit"};` }),
          el("strong", { text: String(item.upvoteCount), css: "font-size:13px;" }),
        );
        voteBtn.addEventListener("click", () => handleUpvote(item));

        const body = el("div", { css: "flex:1 1 auto;min-width:0;cursor:pointer;" });
        body.addEventListener("click", () => loadDetail(item.id));
        const head = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
        head.append(
          el("span", {
            text: `${item.stageEmoji} ${item.stageLabel}`,
            css: `padding:1px 7px;border-radius:999px;font-size:10.5px;border:1px solid ${STAGE_COLOR[item.stage]};color:${STAGE_COLOR[item.stage]};font-weight:600;`,
          }),
          el("span", {
            text: `${item.categoryEmoji} ${item.categoryLabel}`,
            css: "font-size:11px;opacity:.75;",
          }),
        );
        const titleEl = el("div", {
          text: item.title,
          css: "font-weight:700;font-size:13.5px;margin-top:4px;line-height:1.35;",
        });
        const sumEl = el("div", {
          text: item.summary.length > 96 ? `${item.summary.slice(0, 96)}…` : item.summary,
          css: "font-size:12px;opacity:.78;margin-top:3px;line-height:1.45;",
        });
        const foot = el("div", {
          text: `${item.author.displayName} · ${fmtRelTime(item.createdAt)} · 💬 ${item.noteCount} 条反馈`,
          css: "font-size:11px;opacity:.65;margin-top:5px;",
        });
        body.append(head, titleEl, sumEl, foot);
        card.append(voteBtn, body);
        listEl.appendChild(card);
      }
    }
    wrap.appendChild(listEl);
  };

  loadList();
  return () => {
    disposed = true;
  };
}
