/**
 * Guandao OS 2.0.1 · 社区微任务与技能互换广场（Community Skill Swap & Micro-Bounties）共享纯 DOM 视图
 *
 * 桌面社交中心与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 3 大模式（微任务求助 / 技能互换 / 共创招募）+ 5 大领域 + 招募中/已结对/已完成状态流转
 *   - 一键「🔥 帮顶加油」、提交应征方案自荐、发起者一键确认结对与完结归档
 *   - 支持一键将协作备忘录整理为 Markdown 存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type BountiesPanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const MODES: Array<{ key: api.BountyModeKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "help", emoji: "🆘", label: "微任务求助" },
  { key: "swap", emoji: "🤝", label: "技能互换" },
  { key: "collab", emoji: "🚀", label: "共创招募" },
];

const DOMAINS: Array<{ key: api.BountyDomainKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "🧭", label: "全部领域" },
  { key: "code", emoji: "💻", label: "编程开发" },
  { key: "design", emoji: "🎨", label: "视觉设计" },
  { key: "writing", emoji: "✍️", label: "文案翻译" },
  { key: "career", emoji: "💼", label: "简历求职" },
  { key: "life", emoji: "🌱", label: "生活兴趣" },
];

const EFFORTS: Array<{ key: api.BountyEffortKey; emoji: string; label: string }> = [
  { key: "quick", emoji: "⚡", label: "15~30 分钟" },
  { key: "medium", emoji: "⏱️", label: "1~3 小时" },
  { key: "deep", emoji: "🗓️", label: "周末/持续" },
];

const STATE_COLOR: Record<api.BountyStateKey, string> = {
  open: "#34d399",
  matched: "#fbbf24",
  done: "#94a3b8",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function buildBountyMarkdown(b: api.CommunityBountyItem, claims: api.BountyClaimItem[]): string {
  const lines: string[] = [
    `# ${b.modeEmoji} ${b.title}`,
    "",
    `- **类型**：${b.modeLabel} · **领域**：${b.domainEmoji} ${b.domainLabel} · **预计耗时**：${b.effortEmoji} ${b.effortLabel}`,
    `- **当前状态**：${b.stateEmoji} ${b.stateLabel}`,
    `- **发起人**：${b.author.displayName} · 应征 ${b.claimCount} · 帮顶 ${b.cheerCount}`,
  ];
  if (b.tags.length) lines.push(`- **标签**：${b.tags.map((t) => `#${t}`).join(" ")}`);
  lines.push("", "## 需求说明", "", b.needDetail);
  if (b.offerDetail) {
    lines.push("", "## 可提供的技能互换 / 回馈", "", b.offerDetail);
  }
  if (claims.length) {
    lines.push("", "## 社区应征接力记录", "");
    for (const c of claims) {
      const badge = c.claimStatus === "accepted" ? "✅ 已结对" : "⏳ 应征中";
      lines.push(`- **${c.applicant.displayName}** [${badge}]（${fmtTime(c.createdAt)}）：${c.pitch}`);
    }
  }
  return lines.join("\n");
}

export function mountBountiesPanel(host: HTMLElement, options: BountiesPanelOptions): void {
  const toast = options.onToast || (() => {});
  const compact = Boolean(options.compact);

  let expanded = false;
  let modeFilter: api.BountyModeKey | "all" = "all";
  let domainFilter: api.BountyDomainKey | "all" = "all";
  let stateFilter: api.BountyStateKey | "all" = "all";
  let sortMode: "recent" | "hot" | "open" = "open";
  let mineOnly = false;
  let searchQ = "";
  let loading = false;
  let busy = false;
  let showComposer = false;

  let stats: api.BountyStats | null = null;
  let items: api.CommunityBountyItem[] = [];
  let selectedId: string | null = null;
  let detailBounty: api.CommunityBountyItem | null = null;
  let detailClaims: api.BountyClaimItem[] = [];

  const chipCss = (active: boolean) =>
    `border:1px solid ${active ? "rgba(52,211,153,0.75)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(52,211,153,0.22)" : "rgba(255,255,255,0.05)"};` +
    "color:inherit;border-radius:999px;padding:3px 9px;font-size:11.5px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  async function refreshStats(): Promise<void> {
    try {
      stats = await api.getBountyStats();
    } catch {
      /* ignore */
    }
    render();
  }

  async function loadList(): Promise<void> {
    loading = true;
    render();
    try {
      const res = await api.getBounties({
        mode: modeFilter,
        domain: domainFilter,
        state: stateFilter,
        sort: sortMode,
        q: searchQ || undefined,
        mine: mineOnly,
      });
      items = res.items || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载技能互换广场失败");
    } finally {
      loading = false;
      render();
    }
  }

  async function openDetail(id: string): Promise<void> {
    selectedId = id;
    busy = true;
    render();
    try {
      const res = await api.getBountyDetail(id);
      detailBounty = res.bounty;
      detailClaims = res.claims || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载互助详情失败");
      selectedId = null;
    } finally {
      busy = false;
      render();
    }
  }

  function render(): void {
    host.replaceChildren();
    const card = el("section", {
      css:
        "border-radius:14px;border:1px solid rgba(52,211,153,0.28);" +
        "background:linear-gradient(135deg,rgba(16,185,129,0.11),rgba(245,158,11,0.07));" +
        `padding:${compact ? "11px 12px" : "13px 16px"};color:inherit;`,
    });

    const head = el("div", {
      css: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;",
    });
    const headLeft = el("div", { css: "display:flex;flex-direction:column;gap:3px;min-width:0;" });
    headLeft.appendChild(
      el("div", {
        text: "🤝 社区微任务与技能互换广场 · Skill Swap & Micro-Bounties",
        css: "font-weight:700;font-size:13.5px;",
      }),
    );
    const sub = stats
      ? `招募中 ${stats.openCount} · 已结对 ${stats.matchedCount} · 已完成 ${stats.doneCount} · 累计应征 ${stats.totalClaims}` +
        (stats.topBounty ? ` · 热门：${stats.topBounty.modeEmoji} ${stats.topBounty.title}` : "")
      : "发起 15 分钟微任务求助、1v1 技能互换或周末共创招募，让社区真正互相搭把手";
    headLeft.appendChild(el("div", { text: sub, css: "font-size:11.5px;opacity:0.78;line-height:1.45;" }));

    const headRight = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const toggleBtn = el("button", {
      text: expanded ? "收起互换广场" : "进入互换广场",
      css: chipCss(expanded),
    });
    toggleBtn.type = "button";
    toggleBtn.addEventListener("click", () => {
      expanded = !expanded;
      if (expanded && items.length === 0) void loadList();
      else render();
    });
    headRight.appendChild(toggleBtn);

    if (expanded) {
      const addBtn = el("button", {
        text: showComposer ? "取消发布" : "+ 发起互助/互换",
        css: chipCss(showComposer),
      });
      addBtn.type = "button";
      addBtn.addEventListener("click", () => {
        if (!options.loggedIn) {
          options.onLoginRequired?.();
          toast("请先登录后再发起互助或技能互换");
          return;
        }
        showComposer = !showComposer;
        selectedId = null;
        render();
      });
      headRight.appendChild(addBtn);
    }

    head.append(headLeft, headRight);
    card.appendChild(head);

    if (!expanded) {
      host.appendChild(card);
      return;
    }

    if (showComposer) {
      card.appendChild(buildComposer());
    }

    if (selectedId && detailBounty) {
      card.appendChild(buildDetailView(detailBounty, detailClaims));
      host.appendChild(card);
      return;
    }

    // Filters
    const filterBar = el("div", { css: "margin-top:10px;display:flex;flex-direction:column;gap:6px;" });
    const modeRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
    for (const m of MODES) {
      const b = el("button", { text: `${m.emoji} ${m.label}`, css: chipCss(modeFilter === m.key) });
      b.type = "button";
      b.addEventListener("click", () => {
        modeFilter = m.key;
        void loadList();
      });
      modeRow.appendChild(b);
    }
    filterBar.appendChild(modeRow);

    const subRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const domSel = el("select", { css: inputCss });
    for (const d of DOMAINS) {
      const o = el("option", { text: `${d.emoji} ${d.label}` });
      o.value = d.key;
      o.selected = domainFilter === d.key;
      domSel.appendChild(o);
    }
    domSel.addEventListener("change", () => {
      domainFilter = domSel.value as api.BountyDomainKey | "all";
      void loadList();
    });

    const stateSel = el("select", { css: inputCss });
    for (const [val, lbl] of [
      ["all", "全部状态"],
      ["open", "🟢 招募中"],
      ["matched", "🤝 已结对"],
      ["done", "✅ 已完成"],
    ] as const) {
      const o = el("option", { text: lbl });
      o.value = val;
      o.selected = stateFilter === val;
      stateSel.appendChild(o);
    }
    stateSel.addEventListener("change", () => {
      stateFilter = stateSel.value as api.BountyStateKey | "all";
      void loadList();
    });

    const sortSel = el("select", { css: inputCss });
    for (const [val, lbl] of [
      ["open", "招募优先"],
      ["recent", "最新发布"],
      ["hot", "最多帮顶"],
    ] as const) {
      const o = el("option", { text: lbl });
      o.value = val;
      o.selected = sortMode === val;
      sortSel.appendChild(o);
    }
    sortSel.addEventListener("change", () => {
      sortMode = sortSel.value as "recent" | "hot" | "open";
      void loadList();
    });

    const qIn = el("input", { css: `${inputCss}flex:1;min-width:120px;` });
    qIn.type = "search";
    qIn.placeholder = "搜索技能、问题或标签…";
    qIn.value = searchQ;
    qIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = qIn.value.trim();
        void loadList();
      }
    });

    const sBtn = el("button", { text: "搜索", css: chipCss(false) });
    sBtn.type = "button";
    sBtn.addEventListener("click", () => {
      searchQ = qIn.value.trim();
      void loadList();
    });

    subRow.append(domSel, stateSel, sortSel, qIn, sBtn);
    if (options.loggedIn) {
      const mineBtn = el("button", { text: mineOnly ? "★ 仅看我参与" : "☆ 我的参与", css: chipCss(mineOnly) });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        mineOnly = !mineOnly;
        void loadList();
      });
      subRow.appendChild(mineBtn);
    }
    filterBar.appendChild(subRow);
    card.appendChild(filterBar);

    const grid = el("div", {
      css: `margin-top:10px;display:grid;grid-template-columns:${compact ? "1fr" : "repeat(auto-fill,minmax(270px,1fr))"};gap:9px;`,
    });

    if (loading) {
      grid.appendChild(el("div", { text: "正在加载微任务与技能互换广场…", css: "font-size:12px;opacity:0.75;padding:12px 0;" }));
    } else if (items.length === 0) {
      grid.appendChild(
        el("div", {
          text: "暂无匹配的互助需求，点击「+ 发起互助/互换」发出第一条吧！",
          css: "font-size:12px;opacity:0.75;padding:12px 0;grid-column:1/-1;",
        }),
      );
    } else {
      for (const b of items) {
        const box = el("article", {
          css:
            "border:1px solid rgba(255,255,255,0.12);border-radius:11px;padding:10px 11px;" +
            "background:rgba(15,23,42,0.42);display:flex;flex-direction:column;gap:6px;",
        });
        const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11px;" });
        top.appendChild(el("span", { text: `${b.modeEmoji} ${b.modeLabel} · ${b.domainEmoji} ${b.domainLabel}`, css: "opacity:0.86;" }));
        top.appendChild(
          el("span", {
            text: `${b.stateEmoji} ${b.stateLabel}`,
            css: `font-weight:700;color:${STATE_COLOR[b.state] || "#34d399"};`,
          }),
        );
        box.appendChild(top);

        const titleBtn = el("button", {
          text: b.title,
          css: "text-align:left;background:none;border:0;color:inherit;font-weight:700;font-size:13px;padding:0;cursor:pointer;",
        });
        titleBtn.type = "button";
        titleBtn.addEventListener("click", () => void openDetail(b.id));
        box.appendChild(titleBtn);

        box.appendChild(
          el("div", {
            text: b.needDetail.length > 86 ? `${b.needDetail.slice(0, 86)}…` : b.needDetail,
            css: "font-size:11.5px;opacity:0.8;line-height:1.45;",
          }),
        );

        if (b.offerDetail) {
          box.appendChild(
            el("div", {
              text: `🎁 回馈/可换：${b.offerDetail.slice(0, 64)}`,
              css: "font-size:11px;color:#fcd34d;background:rgba(251,191,36,0.09);padding:4px 7px;border-radius:7px;",
            }),
          );
        }

        const foot = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:auto;padding-top:4px;font-size:11px;" });
        foot.appendChild(el("span", { text: `${b.author.displayName} · ${b.effortEmoji} ${b.effortLabel}`, css: "opacity:0.72;" }));
        const acts = el("div", { css: "display:flex;gap:5px;" });

        const cheerBtn = el("button", {
          text: `🔥 ${b.cheerCount}`,
          css: chipCss(b.cheered),
        });
        cheerBtn.type = "button";
        cheerBtn.addEventListener("click", async () => {
          if (!options.loggedIn) {
            options.onLoginRequired?.();
            return;
          }
          try {
            const res = await api.toggleBountyCheer(b.id);
            b.cheered = res.cheered;
            b.cheerCount = res.cheerCount;
            render();
            void refreshStats();
          } catch (err) {
            toast(err instanceof Error ? err.message : "操作失败");
          }
        });
        acts.appendChild(cheerBtn);

        const detBtn = el("button", { text: `应征 (${b.claimCount})`, css: chipCss(false) });
        detBtn.type = "button";
        detBtn.addEventListener("click", () => void openDetail(b.id));
        acts.appendChild(detBtn);
        foot.appendChild(acts);
        box.appendChild(foot);
        grid.appendChild(box);
      }
    }

    card.appendChild(grid);
    host.appendChild(card);
  }

  function buildComposer(): HTMLElement {
    const form = el("div", {
      css: "margin-top:10px;border:1px solid rgba(52,211,153,0.3);border-radius:11px;padding:11px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;gap:8px;",
    });
    form.appendChild(el("div", { text: "🤝 发起新的微任务求助 / 技能互换 / 共创招募", css: "font-weight:700;font-size:12.5px;" }));

    const row1 = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:7px;" });
    const modeSel = el("select", { css: inputCss });
    for (const m of MODES.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${m.emoji} ${m.label}` });
      o.value = m.key;
      modeSel.appendChild(o);
    }
    const domSel = el("select", { css: inputCss });
    for (const d of DOMAINS.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${d.emoji} ${d.label}` });
      o.value = d.key;
      domSel.appendChild(o);
    }
    const effSel = el("select", { css: inputCss });
    for (const e of EFFORTS) {
      const o = el("option", { text: `${e.emoji} ${e.label}` });
      o.value = e.key;
      effSel.appendChild(o);
    }
    row1.append(modeSel, domSel, effSel);

    const titleIn = el("input", { css: `${inputCss}width:100%;` });
    titleIn.placeholder = "标题（如：求帮看一份前端实习简历 / 摄影调色换 Docker 入门指导）";
    titleIn.maxLength = 80;
    const needIn = el("textarea", { css: `${inputCss}width:100%;min-height:56px;resize:vertical;` });
    needIn.placeholder = "具体需要什么样的帮助、目标产出或共创方向…";
    needIn.maxLength = 800;
    const offerIn = el("input", { css: `${inputCss}width:100%;` });
    offerIn.placeholder = "我可以提供的技能互换 / 回馈（选填，如：我可以帮你做 TypeScript 审查或写英文润色）";
    offerIn.maxLength = 400;
    const tagsIn = el("input", { css: `${inputCss}width:100%;` });
    tagsIn.placeholder = "标签（逗号分隔，如：Rust, 简历, 摄影, 开源）";

    const submitRow = el("div", { css: "display:flex;justify-content:flex-end;" });
    const submitBtn = el("button", { text: busy ? "发布中…" : "发布到互换广场", css: chipCss(true) });
    submitBtn.type = "button";
    submitBtn.disabled = busy;
    submitBtn.addEventListener("click", async () => {
      busy = true;
      render();
      try {
        await api.createBounty({
          mode: modeSel.value as api.BountyModeKey,
          domain: domSel.value as api.BountyDomainKey,
          effort: effSel.value as api.BountyEffortKey,
          title: titleIn.value.trim(),
          needDetail: needIn.value.trim(),
          offerDetail: offerIn.value.trim(),
          tags: tagsIn.value.trim(),
        });
        toast("已发布至技能互换广场！");
        showComposer = false;
        await Promise.all([loadList(), refreshStats()]);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
      } finally {
        busy = false;
        render();
      }
    });
    submitRow.appendChild(submitBtn);
    form.append(row1, titleIn, needIn, offerIn, tagsIn, submitRow);
    return form;
  }

  function buildDetailView(b: api.CommunityBountyItem, claims: api.BountyClaimItem[]): HTMLElement {
    const wrap = el("div", {
      css: "margin-top:10px;border:1px solid rgba(52,211,153,0.28);border-radius:12px;padding:12px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;gap:10px;",
    });

    const bar = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;" });
    const backBtn = el("button", { text: "← 返回列表", css: chipCss(false) });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      selectedId = null;
      detailBounty = null;
      render();
    });
    bar.appendChild(backBtn);

    const acts = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const cheerBtn = el("button", { text: `🔥 帮顶 (${b.cheerCount})`, css: chipCss(b.cheered) });
    cheerBtn.type = "button";
    cheerBtn.addEventListener("click", async () => {
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleBountyCheer(b.id);
        b.cheered = res.cheered;
        b.cheerCount = res.cheerCount;
        render();
        void refreshStats();
      } catch (err) {
        toast(err instanceof Error ? err.message : "操作失败");
      }
    });
    acts.appendChild(cheerBtn);

    if (options.allowSaveToNotes !== false) {
      const saveBtn = el("button", { text: "📝 存协作备忘录至 Notes", css: chipCss(false) });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `社区互助 · ${b.title}`,
          body: buildBountyMarkdown(b, claims),
          tags: ["技能互换", b.modeLabel, b.domainLabel],
          folder: "社区精选",
        });
        toast("已保存协作备忘录至 Guandao Notes");
      });
      acts.appendChild(saveBtn);
    }

    if (b.canManage) {
      const nextState: api.BountyStateKey = b.state === "done" ? "open" : "done";
      const stateBtn = el("button", {
        text: b.state === "done" ? "重新开放招募" : "✅ 标记已完成",
        css: chipCss(true),
      });
      stateBtn.type = "button";
      stateBtn.addEventListener("click", async () => {
        try {
          await api.updateBounty(b.id, { state: nextState });
          toast(nextState === "done" ? "已标记为完成！" : "已重新开放招募");
          await Promise.all([openDetail(b.id), refreshStats()]);
        } catch (err) {
          toast(err instanceof Error ? err.message : "更新失败");
        }
      });
      acts.appendChild(stateBtn);

      const delBtn = el("button", { text: "删除", css: "border:1px solid rgba(248,113,113,0.45);background:rgba(248,113,113,0.14);color:#fca5a5;border-radius:999px;padding:3px 9px;font-size:11.5px;cursor:pointer;" });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteBounty(b.id);
          toast("已删除该互助需求");
          selectedId = null;
          detailBounty = null;
          await Promise.all([loadList(), refreshStats()]);
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败");
        }
      });
      acts.appendChild(delBtn);
    }
    bar.appendChild(acts);
    wrap.appendChild(bar);

    wrap.appendChild(el("h3", { text: `${b.modeEmoji} ${b.title}`, css: "margin:0;font-size:15px;" }));
    wrap.appendChild(
      el("div", {
        text: `${b.author.displayName} · ${b.domainEmoji} ${b.domainLabel} · ${b.effortEmoji} ${b.effortLabel} · ${b.stateEmoji} ${b.stateLabel} · ${fmtTime(b.createdAt)}`,
        css: "font-size:11.5px;opacity:0.78;",
      }),
    );
    wrap.appendChild(el("p", { text: b.needDetail, css: "margin:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap;" }));
    if (b.offerDetail) {
      wrap.appendChild(
        el("div", {
          text: `🎁 可提供的技能互换 / 回馈：${b.offerDetail}`,
          css: "font-size:12px;color:#fcd34d;background:rgba(251,191,36,0.1);padding:7px 10px;border-radius:9px;",
        }),
      );
    }

    const claimBox = el("div", { css: "border-top:1px solid rgba(255,255,255,0.1);padding-top:8px;display:flex;flex-direction:column;gap:7px;" });
    claimBox.appendChild(el("div", { text: `🙋 应征接力（${claims.length}）`, css: "font-weight:700;font-size:12.5px;" }));
    for (const c of claims) {
      const cc = el("div", {
        css: `padding:8px 10px;border-radius:9px;background:${c.claimStatus === "accepted" ? "rgba(52,211,153,0.14)" : "rgba(255,255,255,0.04)"};border:1px solid ${c.claimStatus === "accepted" ? "rgba(52,211,153,0.4)" : "transparent"};font-size:12px;`,
      });
      const ch = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11px;margin-bottom:4px;" });
      ch.appendChild(
        el("span", {
          text: `${c.claimStatus === "accepted" ? "✅ 已确认结对 · " : ""}${c.applicant.displayName} · ${fmtTime(c.createdAt)}`,
          css: "opacity:0.86;font-weight:600;",
        }),
      );
      const cActs = el("div", { css: "display:flex;gap:6px;" });
      if (c.canAccept) {
        const accBtn = el("button", {
          text: c.claimStatus === "accepted" ? "取消结对" : "✓ 确认结对",
          css: chipCss(c.claimStatus === "accepted"),
        });
        accBtn.type = "button";
        accBtn.addEventListener("click", async () => {
          try {
            await api.toggleAcceptBountyClaim(c.id);
            await Promise.all([openDetail(b.id), refreshStats()]);
          } catch (err) {
            toast(err instanceof Error ? err.message : "操作失败");
          }
        });
        cActs.appendChild(accBtn);
      }
      if (c.canDelete) {
        const rm = el("button", { text: "撤回", css: "background:none;border:0;color:#fca5a5;cursor:pointer;font-size:11px;" });
        rm.type = "button";
        rm.addEventListener("click", async () => {
          try {
            await api.deleteBountyClaim(c.id);
            await Promise.all([openDetail(b.id), refreshStats()]);
          } catch (err) {
            toast(err instanceof Error ? err.message : "撤回失败");
          }
        });
        cActs.appendChild(rm);
      }
      ch.appendChild(cActs);
      cc.append(ch, el("div", { text: c.pitch, css: "line-height:1.5;white-space:pre-wrap;" }));
      claimBox.appendChild(cc);
    }

    if (options.loggedIn && b.state !== "done") {
      const pRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;" });
      const pIn = el("input", { css: `${inputCss}flex:1;min-width:180px;` });
      pIn.placeholder = "自我介绍你能提供的帮助、可用时间或交换方案…";
      pIn.maxLength = 500;
      const sendBtn = el("button", { text: "🙋 我来接力应征", css: chipCss(true) });
      sendBtn.type = "button";
      sendBtn.addEventListener("click", async () => {
        const pitch = pIn.value.trim();
        if (pitch.length < 4) {
          toast("请至少填写 4 个字的应征说明");
          return;
        }
        try {
          await api.createBountyClaim(b.id, { pitch });
          toast("应征已提交，等待发起者确认结对！");
          await Promise.all([openDetail(b.id), refreshStats()]);
        } catch (err) {
          toast(err instanceof Error ? err.message : "提交失败");
        }
      });
      pRow.append(pIn, sendBtn);
      claimBox.appendChild(pRow);
    }

    wrap.appendChild(claimBox);
    return wrap;
  }

  render();
  void refreshStats();
}
