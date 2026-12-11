/**
 * Guandao OS 1.12 · 社区作品展厅与更新日志（Community Showcase & Ship Log）共享纯 DOM 视图
 *
 * 桌面社交中心（social-views.ts）与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 5 大作品分类（Web 应用 / 实用工具 / 设计创意 / 内容专栏 / 硬件 DIY）+ 3 阶段筛选（打磨中 / 公测中 / 已发布）
 *   - 支持技术栈标签、严格 https:// 在线体验/源码仓库外链、作者版本更新日志（Ship Log）时间线
 *   - 一键「🌟 推荐」点赞、4 类结构化评测反馈（体验评测 / 优化建议 / Bug 线索 / 点赞交流）
 *   - 一键导出作品介绍与社区评测汇总为 Markdown 文档存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type ShowcasePanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const CATEGORIES: Array<{ key: api.ShowcaseCategoryKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "webapp", emoji: "🌐", label: "Web 应用" },
  { key: "tool", emoji: "🧰", label: "实用工具" },
  { key: "design", emoji: "🎨", label: "设计创意" },
  { key: "content", emoji: "📖", label: "内容专栏" },
  { key: "hardware", emoji: "🔧", label: "硬件 DIY" },
];

const STAGES: Array<{ key: api.ShowcaseStageKey | "all"; emoji: string; label: string; color: string }> = [
  { key: "all", emoji: "📋", label: "全部状态", color: "#94a3b8" },
  { key: "launched", emoji: "🚀", label: "已发布", color: "#34d399" },
  { key: "beta", emoji: "🧪", label: "公测中", color: "#38bdf8" },
  { key: "wip", emoji: "🚧", label: "打磨中", color: "#fbbf24" },
];

const FEEDBACK_KINDS: Array<{ key: api.ShowcaseFeedbackKindKey; emoji: string; label: string }> = [
  { key: "review", emoji: "⭐", label: "体验评测" },
  { key: "idea", emoji: "💡", label: "优化建议" },
  { key: "bug", emoji: "🐞", label: "Bug 线索" },
  { key: "praise", emoji: "🤝", label: "点赞交流" },
];

const STAGE_COLOR: Record<api.ShowcaseStageKey, string> = {
  launched: "#34d399",
  beta: "#38bdf8",
  wip: "#fbbf24",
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

function openSafeHttps(url: string, toast: (m: string) => void): void {
  if (!url || !url.startsWith("https://")) {
    toast("仅支持打开安全的 https:// 链接");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function buildShowcaseMarkdown(
  item: api.ShowcaseItem,
  updates: api.ShowcaseUpdateItem[],
  feedback: api.ShowcaseFeedbackItem[],
): string {
  const lines: string[] = [
    `# ${item.categoryEmoji} ${item.title} (${item.versionLabel})`,
    "",
    `> ${item.tagline}`,
    "",
    `- **分类**：${item.categoryEmoji} ${item.categoryLabel}`,
    `- **发布状态**：${item.stageEmoji} ${item.stageLabel}`,
    `- **社区热度**：🌟 ${item.applaudCount} 推荐 · ${item.feedbackCount} 条评测 · ${item.updateCount} 次更新`,
    `- **创作者**：${item.author.displayName}`,
  ];
  if (item.stackTags.length) {
    lines.push(`- **技术栈 / 标签**：${item.stackTags.map((t) => `\`${t}\``).join(" ")}`);
  }
  if (item.demoUrl) lines.push(`- **在线体验**：${item.demoUrl}`);
  if (item.repoUrl) lines.push(`- **源码 / 主页**：${item.repoUrl}`);
  lines.push("", "## 作品介绍", "", item.description || item.tagline, "");

  if (updates.length > 0) {
    lines.push("## 版本更新日志（Ship Log）", "");
    for (const u of updates) {
      const d = new Date(u.createdAt);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      lines.push(`- **${u.versionLabel}** (${dateStr})：${u.notes}`);
    }
    lines.push("");
  }

  if (feedback.length > 0) {
    lines.push("## 社区评测与建议", "");
    for (const f of feedback) {
      lines.push(`- [${f.kindEmoji} ${f.kindLabel}] **${f.author.displayName}**：${f.body}`);
    }
    lines.push("");
  }

  lines.push("---", "_导出自 Guandao OS · 社区作品展厅_");
  return lines.join("\n");
}

export function mountShowcasePanel(container: HTMLElement, opts: ShowcasePanelOptions): void {
  const toast = (m: string) => opts.onToast?.(m);
  const compact = Boolean(opts.compact);

  let category: api.ShowcaseCategoryKey | "all" = "all";
  let stage: api.ShowcaseStageKey | "all" = "all";
  let sort: "hot" | "new" | "active" = "hot";
  let mineOnly = false;
  let searchQ = "";
  let showComposer = false;
  let activeDetailId: string | null = null;
  let items: api.ShowcaseItem[] = [];
  let stats: api.ShowcaseStats | null = null;
  let loading = false;
  let busyKey = "";

  const wrap = el("section", {
    css: `border-radius:16px;padding:${compact ? "12px" : "14px 16px"};background:linear-gradient(135deg,rgba(16,185,129,.12),rgba(56,189,248,.10) 52%,rgba(168,85,247,.10));border:1px solid rgba(52,211,153,.28);backdrop-filter:blur(12px);color:inherit;font-size:12.5px;`,
  });

  const head = el("div", {
    css: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;",
  });
  const headLeft = el("div", { css: "display:flex;flex-direction:column;gap:2px;" });
  const titleRow = el("div", { css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" });
  titleRow.append(
    el("strong", { text: "🚀 社区作品展厅与更新日志", css: "font-size:14px;font-weight:700;letter-spacing:.2px;" }),
    el("span", {
      text: "Showcase & Ship Log",
      css: "font-size:10.5px;padding:2px 7px;border-radius:999px;background:rgba(52,211,153,.18);border:1px solid rgba(52,211,153,.35);opacity:.92;",
    }),
  );
  const statLine = el("div", {
    text: "展示你造出的项目、持续记录版本迭代，收获真实社区评测…",
    css: "font-size:11.5px;opacity:.76;",
  });
  headLeft.append(titleRow, statLine);

  const headBtns = el("div", { css: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" });
  const publishBtn = el("button", {
    text: "＋ 发布作品",
    css: "padding:6px 12px;border-radius:10px;border:1px solid rgba(52,211,153,.45);background:rgba(52,211,153,.2);color:inherit;font-size:12px;font-weight:600;cursor:pointer;",
  });
  publishBtn.type = "button";
  const refreshBtn = el("button", {
    text: "↻",
    css: "padding:6px 9px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;",
  });
  refreshBtn.type = "button";
  refreshBtn.title = "刷新展厅";
  headBtns.append(publishBtn, refreshBtn);
  head.append(headLeft, headBtns);

  const composerBox = el("div", { css: "display:none;margin-bottom:12px;" });
  const filterBox = el("div", { css: "display:flex;flex-direction:column;gap:7px;margin-bottom:10px;" });
  const listBox = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
  const detailBox = el("div", { css: "display:none;" });

  wrap.append(head, composerBox, filterBox, listBox, detailBox);
  container.replaceChildren(wrap);

  function notifyGlobal() {
    window.dispatchEvent(new CustomEvent("guandao:showcases-updated"));
  }

  function renderStats() {
    if (!stats) return;
    const top = stats.topShowcase
      ? ` · 热门：${stats.topShowcase.title} (🌟${stats.topShowcase.applaudCount})`
      : "";
    statLine.textContent = `共 ${stats.totalShowcases} 个作品 · ${stats.launchedCount} 已发布 · ${stats.totalUpdates} 次更新 · ${stats.totalApplauds} 次推荐${top}`;
  }

  function renderComposer() {
    composerBox.style.display = showComposer ? "block" : "none";
    if (!showComposer) {
      composerBox.replaceChildren();
      return;
    }
    const card = el("div", {
      css: "padding:12px;border-radius:12px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.14);display:flex;flex-direction:column;gap:8px;",
    });
    const row1 = el("div", { css: "display:grid;grid-template-columns:1.2fr .9fr .7fr;gap:8px;" });
    const titleInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    titleInput.placeholder = "作品名称（如：极光离线字幕编辑器）";
    titleInput.maxLength = 80;

    const catSel = el("select", {
      css: "padding:7px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.85);color:inherit;font-size:12px;",
    });
    for (const c of CATEGORIES.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${c.emoji} ${c.label}` });
      o.value = c.key;
      catSel.append(o);
    }

    const stageSel = el("select", {
      css: "padding:7px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.85);color:inherit;font-size:12px;",
    });
    for (const s of STAGES.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${s.emoji} ${s.label}` });
      o.value = s.key;
      stageSel.append(o);
    }
    row1.append(titleInput, catSel, stageSel);

    const row2 = el("div", { css: "display:grid;grid-template-columns:2fr .8fr;gap:8px;" });
    const taglineInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    taglineInput.placeholder = "一句话亮点介绍（必填，4~140 字）";
    taglineInput.maxLength = 140;

    const verInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    verInput.placeholder = "版本号 (v1.0)";
    verInput.value = "v1.0";
    verInput.maxLength = 24;
    row2.append(taglineInput, verInput);

    const descInput = el("textarea", {
      css: "padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;min-height:66px;resize:vertical;font-family:inherit;",
    });
    descInput.placeholder = "详细介绍：解决了什么痛点？核心功能、架构思路或设计故事（选填）";
    descInput.maxLength = 1500;

    const row3 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    const demoInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    demoInput.placeholder = "在线体验链接（选填，仅 https://）";

    const repoInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    repoInput.placeholder = "源码 / 主页链接（选填，仅 https://）";
    row3.append(demoInput, repoInput);

    const stackInput = el("input", {
      css: "padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.24);color:inherit;font-size:12px;",
    });
    stackInput.placeholder = "技术栈 / 标签（逗号分隔，最多 6 个，如 TypeScript, Canvas, Cloudflare）";

    const actions = el("div", { css: "display:flex;justify-content:flex-end;gap:8px;" });
    const cancelBtn = el("button", {
      text: "取消",
      css: "padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:transparent;color:inherit;font-size:12px;cursor:pointer;",
    });
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      showComposer = false;
      renderComposer();
    });

    const submitBtn = el("button", {
      text: "🚀 发布到展厅",
      css: "padding:6px 14px;border-radius:8px;border:1px solid rgba(52,211,153,.5);background:rgba(52,211,153,.24);color:inherit;font-size:12px;font-weight:600;cursor:pointer;",
    });
    submitBtn.type = "button";
    submitBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后发布作品");
        return;
      }
      const title = titleInput.value.trim();
      const tagline = taglineInput.value.trim();
      if (title.length < 2) {
        toast("作品名称至少 2 个字符");
        return;
      }
      if (tagline.length < 4) {
        toast("一句话亮点至少 4 个字符");
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      try {
        const res = await api.createShowcase({
          title,
          tagline,
          description: descInput.value.trim(),
          category: catSel.value as api.ShowcaseCategoryKey,
          stage: stageSel.value as api.ShowcaseStageKey,
          versionLabel: verInput.value.trim() || "v1.0",
          demoUrl: demoInput.value.trim(),
          repoUrl: repoInput.value.trim(),
          stackTags: stackInput.value.trim(),
        });
        toast(`作品「${res.showcase.title}」已上架展厅 🚀`);
        showComposer = false;
        renderComposer();
        notifyGlobal();
        await loadAll();
        await openDetail(res.showcase.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布作品失败");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "🚀 发布到展厅";
      }
    });

    actions.append(cancelBtn, submitBtn);
    card.append(row1, row2, descInput, row3, stackInput, actions);
    composerBox.replaceChildren(card);
  }

  function renderFilters() {
    filterBox.replaceChildren();
    const catRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
    for (const c of CATEGORIES) {
      const on = category === c.key;
      const b = el("button", {
        text: `${c.emoji} ${c.label}`,
        css: `padding:4px 9px;border-radius:999px;border:1px solid ${on ? "rgba(52,211,153,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(52,211,153,.22)" : "rgba(255,255,255,.05)"};color:inherit;font-size:11.5px;cursor:pointer;`,
      });
      b.type = "button";
      b.addEventListener("click", () => {
        category = c.key;
        renderFilters();
        void loadList();
      });
      catRow.append(b);
    }

    const row2 = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    for (const s of STAGES) {
      const on = stage === s.key;
      const b = el("button", {
        text: `${s.emoji} ${s.label}`,
        css: `padding:3px 8px;border-radius:8px;border:1px solid ${on ? s.color : "rgba(255,255,255,.12)"};background:${on ? "rgba(255,255,255,.14)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`,
      });
      b.type = "button";
      b.addEventListener("click", () => {
        stage = s.key;
        renderFilters();
        void loadList();
      });
      row2.append(b);
    }

    const sortSel = el("select", {
      css: "padding:3px 7px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(15,23,42,.8);color:inherit;font-size:11px;margin-left:auto;",
    });
    for (const [val, label] of [
      ["hot", "🔥 最热推荐"],
      ["active", "⚡ 最近更新"],
      ["new", "🆕 最新发布"],
    ] as const) {
      const o = el("option", { text: label });
      o.value = val;
      o.selected = sort === val;
      sortSel.append(o);
    }
    sortSel.addEventListener("change", () => {
      sort = sortSel.value as "hot" | "new" | "active";
      void loadList();
    });

    if (opts.loggedIn) {
      const mineBtn = el("button", {
        text: mineOnly ? "✓ 仅看我的" : "我的作品",
        css: `padding:3px 8px;border-radius:8px;border:1px solid ${mineOnly ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${mineOnly ? "rgba(56,189,248,.2)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`,
      });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        mineOnly = !mineOnly;
        renderFilters();
        void loadList();
      });
      row2.append(mineBtn);
    }

    const searchInput = el("input", {
      css: "padding:4px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.2);color:inherit;font-size:11.5px;width:130px;",
    });
    searchInput.placeholder = "搜索作品/技术栈…";
    searchInput.value = searchQ;
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = searchInput.value.trim();
        void loadList();
      }
    });
    row2.append(sortSel, searchInput);
    filterBox.append(catRow, row2);
  }

  function renderList() {
    if (activeDetailId) {
      listBox.style.display = "none";
      filterBox.style.display = "none";
      detailBox.style.display = "block";
      return;
    }
    detailBox.style.display = "none";
    filterBox.style.display = "flex";
    listBox.style.display = "flex";
    listBox.replaceChildren();

    if (loading) {
      listBox.append(el("div", { text: "正在加载展厅作品…", css: "padding:14px;text-align:center;opacity:.7;" }));
      return;
    }
    if (!items.length) {
      const empty = el("div", {
        css: "padding:18px;border-radius:12px;border:1px dashed rgba(255,255,255,.16);text-align:center;opacity:.78;",
      });
      empty.textContent = "展厅还没有符合条件的作品 — 点右上角「＋ 发布作品」展示你的第一个创作！";
      listBox.append(empty);
      return;
    }

    for (const item of items) {
      const card = el("article", {
        css: "display:flex;align-items:stretch;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.32);border:1px solid rgba(255,255,255,.10);",
      });

      const applaudBtn = el("button", {
        css: `min-width:52px;padding:6px 4px;border-radius:10px;border:1px solid ${item.applaudedByMe ? "rgba(251,191,36,.6)" : "rgba(255,255,255,.14)"};background:${item.applaudedByMe ? "rgba(251,191,36,.2)" : "rgba(255,255,255,.04)"};color:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer;flex-shrink:0;`,
      });
      applaudBtn.type = "button";
      applaudBtn.append(
        el("span", { text: "🌟", css: "font-size:13px;line-height:1;" }),
        el("strong", { text: String(item.applaudCount), css: "font-size:13px;" }),
      );
      applaudBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!opts.loggedIn) {
          opts.onLoginRequired?.();
          toast("请先登录后点赞推荐");
          return;
        }
        if (busyKey === `app:${item.id}`) return;
        busyKey = `app:${item.id}`;
        try {
          const r = await api.toggleShowcaseApplaud(item.id);
          item.applaudedByMe = r.applauded;
          item.applaudCount = r.applaudCount;
          renderList();
          notifyGlobal();
          void loadStats();
        } catch (err) {
          toast(err instanceof Error ? err.message : "操作失败");
        } finally {
          busyKey = "";
        }
      });

      const body = el("div", { css: "flex:1;min-width:0;cursor:pointer;display:flex;flex-direction:column;gap:4px;" });
      body.addEventListener("click", () => void openDetail(item.id));

      const top = el("div", { css: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" });
      top.append(
        el("span", {
          text: `${item.categoryEmoji} ${item.categoryLabel}`,
          css: "font-size:10.5px;padding:1px 6px;border-radius:6px;background:rgba(255,255,255,.08);",
        }),
        el("span", {
          text: `${item.stageEmoji} ${item.stageLabel}`,
          css: `font-size:10.5px;padding:1px 6px;border-radius:6px;border:1px solid ${STAGE_COLOR[item.stage]};color:${STAGE_COLOR[item.stage]};`,
        }),
        el("span", {
          text: item.versionLabel,
          css: "font-size:10.5px;padding:1px 6px;border-radius:6px;background:rgba(56,189,248,.16);font-family:monospace;",
        }),
        el("strong", { text: item.title, css: "font-size:13.5px;font-weight:700;" }),
      );

      const tagLine = el("div", { text: item.tagline, css: "font-size:12px;opacity:.86;line-height:1.45;" });

      const meta = el("div", {
        css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;opacity:.72;margin-top:2px;",
      });
      meta.append(
        el("span", { text: `by ${item.author.displayName}` }),
        el("span", { text: `· ${item.updateCount} 次更新` }),
        el("span", { text: `· ${item.feedbackCount} 条评测` }),
        el("span", { text: `· ${fmtRelTime(item.updatedAt)}` }),
      );
      if (item.stackTags.length) {
        for (const t of item.stackTags.slice(0, 4)) {
          meta.append(
            el("span", {
              text: `#${t}`,
              css: "padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.08);font-size:10.5px;",
            }),
          );
        }
      }

      body.append(top, tagLine, meta);
      card.append(applaudBtn, body);
      listBox.append(card);
    }
  }

  async function openDetail(id: string) {
    activeDetailId = id;
    renderList();
    detailBox.replaceChildren(el("div", { text: "加载作品详情与更新日志…", css: "padding:12px;opacity:.75;" }));
    try {
      const res = await api.getShowcaseDetail(id);
      renderDetail(res.showcase, res.updates, res.feedback);
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载详情失败");
      activeDetailId = null;
      renderList();
    }
  }

  function renderDetail(
    item: api.ShowcaseItem,
    updates: api.ShowcaseUpdateItem[],
    feedback: api.ShowcaseFeedbackItem[],
  ) {
    detailBox.replaceChildren();

    const bar = el("div", {
      css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;",
    });
    const backBtn = el("button", {
      text: "← 返回展厅列表",
      css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;",
    });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      activeDetailId = null;
      renderList();
    });

    const rightBtns = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    if (opts.allowSaveToNotes !== false) {
      const saveBtn = el("button", {
        text: "📝 存介绍至 Notes",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `作品展厅：${item.title} (${item.versionLabel})`,
          body: buildShowcaseMarkdown(item, updates, feedback),
          tags: ["作品展厅", item.categoryLabel, ...item.stackTags.slice(0, 3)],
        });
        toast("已保存作品卡片与更新日志到 Guandao Notes");
      });
      rightBtns.append(saveBtn);
    }
    if (item.isOwn) {
      const delBtn = el("button", {
        text: "删除作品",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(248,113,113,.4);background:rgba(248,113,113,.14);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteShowcase(item.id);
          toast("作品已从展厅移除");
          activeDetailId = null;
          notifyGlobal();
          await loadAll();
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败");
        }
      });
      rightBtns.append(delBtn);
    }
    bar.append(backBtn, rightBtns);

    const hero = el("div", {
      css: "padding:12px;border-radius:12px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:8px;margin-bottom:10px;",
    });
    const heroHead = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" });
    const titleWrap = el("div", { css: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" });
    titleWrap.append(
      el("span", {
        text: `${item.categoryEmoji} ${item.categoryLabel}`,
        css: "font-size:11px;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.08);",
      }),
      el("span", {
        text: `${item.stageEmoji} ${item.stageLabel}`,
        css: `font-size:11px;padding:2px 7px;border-radius:6px;border:1px solid ${STAGE_COLOR[item.stage]};color:${STAGE_COLOR[item.stage]};`,
      }),
      el("span", {
        text: item.versionLabel,
        css: "font-size:11px;padding:2px 7px;border-radius:6px;background:rgba(56,189,248,.18);font-family:monospace;",
      }),
      el("h3", { text: item.title, css: "margin:0;font-size:15px;font-weight:700;" }),
    );

    const applaudBtn = el("button", {
      text: `${item.applaudedByMe ? "🌟 已推荐" : "☆ 推荐作品"} (${item.applaudCount})`,
      css: `padding:5px 11px;border-radius:9px;border:1px solid ${item.applaudedByMe ? "rgba(251,191,36,.6)" : "rgba(255,255,255,.2)"};background:${item.applaudedByMe ? "rgba(251,191,36,.2)" : "rgba(255,255,255,.06)"};color:inherit;font-size:12px;font-weight:600;cursor:pointer;`,
    });
    applaudBtn.type = "button";
    applaudBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后推荐作品");
        return;
      }
      try {
        const r = await api.toggleShowcaseApplaud(item.id);
        item.applaudedByMe = r.applauded;
        item.applaudCount = r.applaudCount;
        notifyGlobal();
        renderDetail(item, updates, feedback);
        void loadAll();
      } catch (err) {
        toast(err instanceof Error ? err.message : "操作失败");
      }
    });
    heroHead.append(titleWrap, applaudBtn);

    const tagP = el("div", { text: item.tagline, css: "font-size:13px;font-weight:500;opacity:.95;" });
    const descP = el("div", {
      text: item.description || "作者暂未补充详细介绍。",
      css: "font-size:12px;opacity:.82;white-space:pre-wrap;line-height:1.6;",
    });

    const linkRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
    if (item.demoUrl) {
      const b = el("button", {
        text: "🔗 在线体验 (HTTPS)",
        css: "padding:4px 10px;border-radius:8px;border:1px solid rgba(52,211,153,.45);background:rgba(52,211,153,.16);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      b.type = "button";
      b.addEventListener("click", () => openSafeHttps(item.demoUrl, toast));
      linkRow.append(b);
    }
    if (item.repoUrl) {
      const b = el("button", {
        text: "📦 源码 / 项目主页",
        css: "padding:4px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.4);background:rgba(255,255,255,.08);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      b.type = "button";
      b.addEventListener("click", () => openSafeHttps(item.repoUrl, toast));
      linkRow.append(b);
    }
    for (const t of item.stackTags) {
      linkRow.append(
        el("span", {
          text: `#${t}`,
          css: "font-size:11px;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.08);",
        }),
      );
    }

    hero.append(heroHead, tagP, descP, linkRow);

    // Ship Log 区块
    const logSec = el("div", {
      css: "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.3);border:1px solid rgba(255,255,255,.10);margin-bottom:10px;display:flex;flex-direction:column;gap:8px;",
    });
    logSec.append(
      el("strong", { text: `📜 版本更新日志（Ship Log · ${updates.length}）`, css: "font-size:12.5px;" }),
    );
    if (item.isOwn) {
      const form = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      const verIn = el("input", {
        css: "width:88px;padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.22);color:inherit;font-size:11.5px;",
      });
      verIn.placeholder = "v1.1";
      verIn.maxLength = 24;
      const stSel = el("select", {
        css: "padding:5px 7px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.85);color:inherit;font-size:11.5px;",
      });
      for (const s of STAGES.filter((x) => x.key !== "all")) {
        const o = el("option", { text: `${s.emoji} ${s.label}` });
        o.value = s.key;
        o.selected = item.stage === s.key;
        stSel.append(o);
      }
      const noteIn = el("input", {
        css: "flex:1;min-width:160px;padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.22);color:inherit;font-size:11.5px;",
      });
      noteIn.placeholder = "记录这次迭代的新特性或修复…";
      const addLogBtn = el("button", {
        text: "发布更新",
        css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(52,211,153,.45);background:rgba(52,211,153,.2);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      addLogBtn.type = "button";
      addLogBtn.addEventListener("click", async () => {
        const notes = noteIn.value.trim();
        if (notes.length < 4) {
          toast("更新说明至少 4 个字符");
          return;
        }
        addLogBtn.disabled = true;
        try {
          await api.createShowcaseUpdate(item.id, {
            versionLabel: verIn.value.trim() || item.versionLabel,
            notes,
            stage: stSel.value as api.ShowcaseStageKey,
          });
          toast("版本更新日志已发布 ✨");
          notifyGlobal();
          await openDetail(item.id);
          void loadAll();
        } catch (err) {
          toast(err instanceof Error ? err.message : "发布日志失败");
        } finally {
          addLogBtn.disabled = false;
        }
      });
      form.append(verIn, stSel, noteIn, addLogBtn);
      logSec.append(form);
    }

    for (const u of updates) {
      const row = el("div", {
        css: "display:flex;gap:8px;align-items:baseline;font-size:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.06);",
      });
      row.append(
        el("span", {
          text: u.versionLabel,
          css: "font-family:monospace;padding:1px 6px;border-radius:6px;background:rgba(56,189,248,.16);font-size:11px;flex-shrink:0;",
        }),
        el("span", { text: u.notes, css: "flex:1;line-height:1.45;" }),
        el("span", { text: fmtRelTime(u.createdAt), css: "font-size:10.5px;opacity:.6;flex-shrink:0;" }),
      );
      logSec.append(row);
    }

    // 评测反馈区块
    const fbSec = el("div", {
      css: "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.3);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:8px;",
    });
    fbSec.append(el("strong", { text: `💬 社区评测与交流（${feedback.length}）`, css: "font-size:12.5px;" }));

    const fbForm = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const kindSel = el("select", {
      css: "padding:5px 7px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.85);color:inherit;font-size:11.5px;",
    });
    for (const k of FEEDBACK_KINDS) {
      const o = el("option", { text: `${k.emoji} ${k.label}` });
      o.value = k.key;
      kindSel.append(o);
    }
    const fbInput = el("input", {
      css: "flex:1;min-width:160px;padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.22);color:inherit;font-size:12px;",
    });
    fbInput.placeholder = "留下你的真实体验、优化建议或 Bug 线索…";
    const fbBtn = el("button", {
      text: "发送反馈",
      css: "padding:5px 12px;border-radius:8px;border:1px solid rgba(56,189,248,.45);background:rgba(56,189,248,.2);color:inherit;font-size:11.5px;cursor:pointer;",
    });
    fbBtn.type = "button";
    fbBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后发表反馈");
        return;
      }
      const text = fbInput.value.trim();
      if (text.length < 3) {
        toast("反馈至少 3 个字符");
        return;
      }
      fbBtn.disabled = true;
      try {
        await api.createShowcaseFeedback(item.id, {
          kind: kindSel.value as api.ShowcaseFeedbackKindKey,
          body: text,
        });
        toast("感谢你的评测反馈！");
        notifyGlobal();
        await openDetail(item.id);
        void loadAll();
      } catch (err) {
        toast(err instanceof Error ? err.message : "提交反馈失败");
      } finally {
        fbBtn.disabled = false;
      }
    });
    fbForm.append(kindSel, fbInput, fbBtn);
    fbSec.append(fbForm);

    if (!feedback.length) {
      fbSec.append(el("div", { text: "还没有评测反馈，来做第一位体验官吧！", css: "font-size:11.5px;opacity:.68;" }));
    } else {
      for (const f of feedback) {
        const fRow = el("div", {
          css: "padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:4px;",
        });
        const fTop = el("div", { css: "display:flex;align-items:center;gap:6px;font-size:11px;opacity:.8;" });
        fTop.append(
          el("span", {
            text: `${f.kindEmoji} ${f.kindLabel}`,
            css: "padding:1px 6px;border-radius:5px;background:rgba(255,255,255,.09);",
          }),
          el("strong", { text: f.author.displayName }),
          el("span", { text: fmtRelTime(f.createdAt), css: "margin-left:auto;opacity:.7;" }),
        );
        if (f.isOwn || item.isOwn) {
          const dBtn = el("button", {
            text: "删除",
            css: "border:0;background:none;color:#f87171;font-size:11px;cursor:pointer;padding:0 4px;",
          });
          dBtn.type = "button";
          dBtn.addEventListener("click", async () => {
            try {
              await api.deleteShowcaseFeedback(f.id);
              toast("反馈已删除");
              await openDetail(item.id);
              void loadAll();
            } catch (err) {
              toast(err instanceof Error ? err.message : "删除失败");
            }
          });
          fTop.append(dBtn);
        }
        fRow.append(fTop, el("div", { text: f.body, css: "font-size:12px;line-height:1.5;white-space:pre-wrap;" }));
        fbSec.append(fRow);
      }
    }

    detailBox.append(bar, hero, logSec, fbSec);
  }

  async function loadStats() {
    try {
      stats = await api.getShowcaseStats();
      renderStats();
    } catch {
      /* ignore */
    }
  }

  async function loadList() {
    loading = true;
    renderList();
    try {
      const res = await api.listShowcases({
        category,
        stage,
        sort,
        q: searchQ,
        mine: mineOnly,
      });
      items = res.items;
    } catch (err) {
      items = [];
      toast(err instanceof Error ? err.message : "展厅加载失败");
    } finally {
      loading = false;
      renderList();
    }
  }

  async function loadAll() {
    await Promise.all([loadStats(), loadList()]);
  }

  publishBtn.addEventListener("click", () => {
    if (!opts.loggedIn) {
      opts.onLoginRequired?.();
      toast("请先登录后发布作品");
      return;
    }
    activeDetailId = null;
    showComposer = !showComposer;
    renderComposer();
    renderList();
  });

  refreshBtn.addEventListener("click", () => void loadAll());

  renderFilters();
  void loadAll();
}
