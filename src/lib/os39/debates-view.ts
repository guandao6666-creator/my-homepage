/**
 * Guandao OS 1.10 · 社区观点辩论场共享面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 模式切换：热门辩题 / 最新发起 / 我发起的 / 发起新辩题
 * - 5 大分类筛选 + 关键词检索 + 实时正反方支持率对战条
 * - 支持一键立场投票（正方 / 反方 / 中立，可改投或再次点击撤回）
 * - 辩题详情：按立场分栏浏览论点、发表结构化论点、👍 认同投票、一键导出正反决策笔记存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export interface DebatesViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const CATS: Array<{ id: api.DebateCategoryKey; emoji: string; label: string }> = [
  { id: "tech", emoji: "💻", label: "编程技术" },
  { id: "career", emoji: "🧭", label: "职场成长" },
  { id: "study", emoji: "📚", label: "学习方法" },
  { id: "design", emoji: "🎨", label: "产品设计" },
  { id: "life", emoji: "🌿", label: "生活方式" },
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

function fmtRelTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN");
}

function stanceColors(stance: api.DebateStanceKey): { bg: string; border: string; fg: string } {
  if (stance === "pro") {
    return { bg: "rgba(56,189,248,0.16)", border: "rgba(56,189,248,0.42)", fg: "#38bdf8" };
  }
  if (stance === "con") {
    return { bg: "rgba(251,146,60,0.16)", border: "rgba(251,146,60,0.42)", fg: "#fb923c" };
  }
  return { bg: "rgba(148,163,184,0.15)", border: "rgba(148,163,184,0.36)", fg: "#cbd5e1" };
}

function buildDebateMarkdown(debate: api.DebateTopicItem, args: api.DebateArgItem[]): string {
  const proArgs = args.filter((a) => a.stance === "pro");
  const conArgs = args.filter((a) => a.stance === "con");
  const neuArgs = args.filter((a) => a.stance === "neutral");
  const lines: string[] = [
    `# ⚖️ ${debate.title}`,
    "",
    `> 分类：${debate.categoryEmoji} ${debate.categoryLabel} · 发起人：${debate.author.displayName}`,
    `> 立场统计：🔵 ${debate.proLabel} ${debate.proPct}%（${debate.proVotes} 票） vs 🟠 ${debate.conLabel} ${debate.conPct}%（${debate.conVotes} 票） · ⚪ 中立 ${debate.neutralVotes} 票`,
    "",
  ];
  if (debate.context) {
    lines.push("## 议题背景", "", debate.context, "");
  }
  lines.push(`## 🔵 正方论点：${debate.proLabel}（${proArgs.length} 条）`, "");
  if (proArgs.length) {
    for (const a of proArgs) {
      lines.push(`- **${a.author.displayName}**（👍 ${a.endorseCount}）：${a.body}`);
    }
  } else {
    lines.push("- 暂无正方论点");
  }
  lines.push("", `## 🟠 反方论点：${debate.conLabel}（${conArgs.length} 条）`, "");
  if (conArgs.length) {
    for (const a of conArgs) {
      lines.push(`- **${a.author.displayName}**（👍 ${a.endorseCount}）：${a.body}`);
    }
  } else {
    lines.push("- 暂无反方论点");
  }
  if (neuArgs.length) {
    lines.push("", `## ⚪ 中立补充与折中视角（${neuArgs.length} 条）`, "");
    for (const a of neuArgs) {
      lines.push(`- **${a.author.displayName}**（👍 ${a.endorseCount}）：${a.body}`);
    }
  }
  return lines.join("\n");
}

function renderBattleBar(debate: api.DebateTopicItem): HTMLElement {
  const wrap = el("div", {
    style: "display:flex;flex-direction:column;gap:5px;margin:6px 0 4px",
  });
  const labels = el("div", {
    style: "display:flex;justify-content:space-between;align-items:center;font-size:11px;gap:8px",
  });
  const left = el("span", { style: "color:#38bdf8;font-weight:600" }, `🔵 ${debate.proLabel} ${debate.proPct}% (${debate.proVotes})`);
  const right = el("span", { style: "color:#fb923c;font-weight:600" }, `${debate.conLabel} ${debate.conPct}% (${debate.conVotes}) 🟠`);
  labels.append(left, right);

  const track = el("div", {
    style:
      "display:flex;height:8px;border-radius:999px;overflow:hidden;background:rgba(148,163,184,0.18);border:1px solid rgba(255,255,255,0.08)",
  });
  const proBar = el("div", {
    style: `width:${Math.max(4, Math.min(96, debate.proPct))}%;background:linear-gradient(90deg,#0ea5e9,#38bdf8);transition:width .25s ease`,
  });
  const conBar = el("div", {
    style: `flex:1;background:linear-gradient(90deg,#fb923c,#f97316)`,
  });
  track.append(proBar, conBar);
  wrap.append(labels, track);
  return wrap;
}

export function mountDebatesPanel(host: HTMLElement, opts: DebatesViewOptions): void {
  const toast = (m: string) => opts.onToast?.(m);
  let mode: "hot" | "latest" | "mine" | "create" = "hot";
  let activeCat: api.DebateCategoryKey | "" = "";
  let searchQ = "";
  let items: api.DebateTopicItem[] = [];
  let loading = false;
  let stats: api.DebateStats | null = null;
  let selectedId: string | null = null;
  let detailDebate: api.DebateTopicItem | null = null;
  let detailArgs: api.DebateArgItem[] = [];
  let detailLoading = false;
  let argFilter: "all" | api.DebateStanceKey = "all";
  const busyKeys = new Set<string>();

  const card = el("section", {
    style:
      "border-radius:16px;padding:14px 16px;background:rgba(15,23,42,0.52);border:1px solid rgba(148,163,184,0.22);backdrop-filter:blur(16px);color:var(--os-fg,#f1f5f9)",
  });
  host.replaceChildren(card);

  const notifyUpdated = () => {
    window.dispatchEvent(new CustomEvent("guandao:debates-updated"));
  };

  async function refreshStats() {
    try {
      stats = await api.getDebateStats();
    } catch {
      stats = null;
    }
  }

  async function refreshList() {
    loading = true;
    render();
    try {
      const res = await api.listDebates({
        sort: mode === "latest" ? "latest" : "hot",
        category: activeCat,
        q: searchQ,
        mine: mode === "mine",
      });
      items = res.items || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载观点辩论场失败");
      items = [];
    } finally {
      loading = false;
      render();
    }
  }

  async function openDetail(id: string) {
    selectedId = id;
    detailLoading = true;
    argFilter = "all";
    render();
    try {
      const res = await api.getDebateDetail(id);
      detailDebate = res.debate;
      detailArgs = res.arguments || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载辩题详情失败");
      selectedId = null;
      detailDebate = null;
      detailArgs = [];
    } finally {
      detailLoading = false;
      render();
    }
  }

  async function handleVote(debateId: string, stance: api.DebateStanceKey) {
    if (!opts.loggedIn) {
      opts.onLoginRequired?.();
      toast("请先登录后参与立场投票");
      return;
    }
    const key = `vote:${debateId}`;
    if (busyKeys.has(key)) return;
    busyKeys.add(key);
    try {
      const res = await api.voteDebateStance(debateId, stance);
      const patch = (d: api.DebateTopicItem) => {
        if (d.id !== debateId) return d;
        return {
          ...d,
          myStance: res.myStance,
          proVotes: res.proVotes,
          conVotes: res.conVotes,
          neutralVotes: res.neutralVotes,
          totalVotes: res.totalVotes,
          proPct: res.proPct,
          conPct: res.conPct,
        };
      };
      items = items.map(patch);
      if (detailDebate && detailDebate.id === debateId) {
        detailDebate = patch(detailDebate);
      }
      toast(res.myStance ? "已更新你的立场表态" : "已撤回本次表态");
      notifyUpdated();
      void refreshStats().then(() => render());
    } catch (err) {
      toast(err instanceof Error ? err.message : "表态失败");
    } finally {
      busyKeys.delete(key);
      render();
    }
  }

  function pillStyle(active: boolean): string {
    return active
      ? "padding:5px 11px;border-radius:999px;border:1px solid rgba(56,189,248,0.55);background:rgba(56,189,248,0.2);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer"
      : "padding:5px 11px;border-radius:999px;border:1px solid rgba(148,163,184,0.24);background:rgba(255,255,255,0.04);color:inherit;font-size:12px;cursor:pointer";
  }

  function renderCreateForm(): HTMLElement {
    const form = el("form", {
      style: "display:flex;flex-direction:column;gap:10px;margin-top:10px",
    });

    const inputStyle =
      "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.62);color:inherit;font:inherit;font-size:13px";

    const titleInput = el("input", {
      type: "text",
      maxlength: "100",
      required: "true",
      placeholder: "输入清晰的辩题（如：个人知识库选本地 Markdown 还是云端 Notion？）",
      style: inputStyle,
    });

    const row1 = el("div", { style: "display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px" });
    const catSelect = el("select", { style: inputStyle });
    for (const c of CATS) {
      catSelect.appendChild(el("option", { value: c.id }, `${c.emoji} ${c.label}`));
    }
    const proInput = el("input", {
      type: "text",
      maxlength: "24",
      placeholder: "正方标签（默认：正方支持）",
      value: "支持正方",
      style: inputStyle,
    });
    const conInput = el("input", {
      type: "text",
      maxlength: "24",
      placeholder: "反方标签（默认：反方观点）",
      value: "支持反方",
      style: inputStyle,
    });
    row1.append(catSelect, proInput, conInput);

    const ctxInput = el("textarea", {
      rows: "2",
      maxlength: "600",
      placeholder: "补充背景与限定条件（选填，例如：针对个人开发者 / 大学生日常场景…）",
      style: inputStyle,
    });

    const row2 = el("div", { style: "display:grid;grid-template-columns:140px 1fr;gap:8px" });
    const stanceSelect = el("select", { style: inputStyle });
    stanceSelect.append(
      el("option", { value: "" }, "暂不发表首条论点"),
      el("option", { value: "pro" }, "🔵 站正方开辩"),
      el("option", { value: "con" }, "🟠 站反方开辩"),
      el("option", { value: "neutral" }, "⚪ 中立视角"),
    );
    const firstArgInput = el("input", {
      type: "text",
      maxlength: "800",
      placeholder: "（选填）顺手写出你的第一条核心论点",
      style: inputStyle,
    });
    row2.append(stanceSelect, firstArgInput);

    const actions = el("div", { style: "display:flex;justify-content:flex-end;gap:8px" });
    const cancelBtn = el("button", { type: "button", style: pillStyle(false) }, "取消");
    cancelBtn.addEventListener("click", () => {
      mode = "hot";
      render();
    });
    const submitBtn = el(
      "button",
      {
        type: "submit",
        style:
          "padding:7px 14px;border-radius:10px;border:1px solid rgba(56,189,248,0.55);background:linear-gradient(135deg,#0284c7,#38bdf8);color:#fff;font-size:12px;font-weight:600;cursor:pointer",
      },
      "⚖️ 发起辩题",
    );
    actions.append(cancelBtn, submitBtn);

    form.append(titleInput, row1, ctxInput, row2, actions);

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后发起辩题");
        return;
      }
      const title = titleInput.value.trim();
      if (title.length < 4) {
        toast("辩题标题至少需要 4 个字");
        return;
      }
      submitBtn.disabled = true;
      void (async () => {
        try {
          const initStanceVal = stanceSelect.value as api.DebateStanceKey | "";
          const res = await api.createDebate({
            title,
            category: catSelect.value as api.DebateCategoryKey,
            context: ctxInput.value.trim(),
            proLabel: proInput.value.trim() || "正方支持",
            conLabel: conInput.value.trim() || "反方观点",
            initialStance: initStanceVal || undefined,
            initialArgument: initStanceVal ? firstArgInput.value.trim() : undefined,
          });
          toast("新辩题已发布！");
          mode = "latest";
          notifyUpdated();
          await Promise.all([refreshStats(), refreshList()]);
          if (res.debate?.id) void openDetail(res.debate.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "发布辩题失败");
        } finally {
          submitBtn.disabled = false;
        }
      })();
    });

    return form;
  }

  function renderDetail(): HTMLElement {
    const wrap = el("div", { style: "display:flex;flex-direction:column;gap:10px;margin-top:10px" });
    const topBar = el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" });
    const backBtn = el("button", { type: "button", style: pillStyle(false) }, "← 返回辩题列表");
    backBtn.addEventListener("click", () => {
      selectedId = null;
      detailDebate = null;
      detailArgs = [];
      render();
    });
    topBar.appendChild(backBtn);

    if (detailLoading || !detailDebate) {
      wrap.append(topBar, el("div", { style: "padding:18px;text-align:center;opacity:0.75;font-size:12px" }, "正在加载辩题详情与论点…"));
      return wrap;
    }

    const d = detailDebate;
    const rightActs = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    if (opts.allowSaveToNotes !== false) {
      const saveBtn = el("button", { type: "button", style: pillStyle(false) }, "📝 存为决策笔记");
      saveBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `辩论纪要 · ${d.title}`,
          body: buildDebateMarkdown(d, detailArgs),
          tags: ["观点辩论", d.categoryLabel],
          folder: "收集箱",
        });
        toast("已将正反论点纪要存入 Guandao Notes");
      });
      rightActs.appendChild(saveBtn);
    }
    if (d.isOwn) {
      const delBtn = el(
        "button",
        {
          type: "button",
          style:
            "padding:5px 10px;border-radius:999px;border:1px solid rgba(248,113,113,0.45);background:rgba(248,113,113,0.14);color:#fca5a5;font-size:12px;cursor:pointer",
        },
        "删除辩题",
      );
      delBtn.addEventListener("click", () => {
        void (async () => {
          try {
            await api.deleteDebate(d.id);
            toast("已删除辩题");
            selectedId = null;
            detailDebate = null;
            notifyUpdated();
            await Promise.all([refreshStats(), refreshList()]);
          } catch (err) {
            toast(err instanceof Error ? err.message : "删除失败");
          }
        })();
      });
      rightActs.appendChild(delBtn);
    }
    topBar.appendChild(rightActs);
    wrap.appendChild(topBar);

    const headBox = el("div", {
      style:
        "padding:12px 14px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2)",
    });
    headBox.append(
      el(
        "div",
        { style: "font-size:11px;opacity:0.76;margin-bottom:4px" },
        `${d.categoryEmoji} ${d.categoryLabel} · 由 ${d.author.displayName} 发起 · ${fmtRelTime(d.createdAt)}`,
      ),
      el("div", { style: "font-size:15px;font-weight:700;line-height:1.4" }, d.title),
    );
    if (d.context) {
      headBox.appendChild(
        el("p", { style: "margin:6px 0 0;font-size:12px;opacity:0.86;line-height:1.55;white-space:pre-wrap" }, d.context),
      );
    }
    headBox.appendChild(renderBattleBar(d));

    // Stance vote buttons
    const voteRow = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:8px" });
    const stances: Array<{ id: api.DebateStanceKey; label: string }> = [
      { id: "pro", label: `🔵 站正方 · ${d.proLabel}` },
      { id: "con", label: `🟠 站反方 · ${d.conLabel}` },
      { id: "neutral", label: `⚪ 保持中立 (${d.neutralVotes})` },
    ];
    for (const st of stances) {
      const active = d.myStance === st.id;
      const col = stanceColors(st.id);
      const btn = el(
        "button",
        {
          type: "button",
          style: active
            ? `padding:6px 11px;border-radius:10px;border:1px solid ${col.border};background:${col.bg};color:${col.fg};font-size:12px;font-weight:600;cursor:pointer`
            : "padding:6px 11px;border-radius:10px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.03);color:inherit;font-size:12px;cursor:pointer",
        },
        active ? `✓ ${st.label}` : st.label,
      );
      btn.addEventListener("click", () => void handleVote(d.id, st.id));
      voteRow.appendChild(btn);
    }
    headBox.appendChild(voteRow);
    wrap.appendChild(headBox);

    // Argument compose box
    const argForm = el("form", {
      style:
        "display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.46);border:1px solid rgba(148,163,184,0.2)",
    });
    const argTop = el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" });
    argTop.appendChild(el("span", { style: "font-size:12px;font-weight:600" }, "发表我的论点："));
    const stSelect = el("select", {
      style:
        "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px",
    });
    stSelect.append(
      el("option", { value: "pro" }, `🔵 正方 · ${d.proLabel}`),
      el("option", { value: "con" }, `🟠 反方 · ${d.conLabel}`),
      el("option", { value: "neutral" }, "⚪ 中立补充"),
    );
    if (d.myStance) stSelect.value = d.myStance;
    argTop.appendChild(stSelect);

    const argTextarea = el("textarea", {
      rows: "2",
      maxlength: "800",
      placeholder: "写下你的核心依据、亲身实践或反例（至少 2 个字）…",
      style:
        "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.26);background:rgba(15,23,42,0.62);color:inherit;font:inherit;font-size:12px",
    });
    const argSubmitRow = el("div", { style: "display:flex;justify-content:flex-end" });
    const postBtn = el(
      "button",
      {
        type: "submit",
        style:
          "padding:6px 13px;border-radius:9px;border:1px solid rgba(56,189,248,0.5);background:rgba(56,189,248,0.22);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer",
      },
      "发布论点",
    );
    argSubmitRow.appendChild(postBtn);
    argForm.append(argTop, argTextarea, argSubmitRow);
    argForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后发表论点");
        return;
      }
      const text = argTextarea.value.trim();
      if (text.length < 2) {
        toast("论点至少需要 2 个字");
        return;
      }
      postBtn.disabled = true;
      void (async () => {
        try {
          const res = await api.createDebateArg(d.id, {
            stance: stSelect.value as api.DebateStanceKey,
            body: text,
          });
          argTextarea.value = "";
          detailArgs = [res.argument, ...detailArgs];
          detailDebate = {
            ...d,
            argCount: res.argCount,
            myStance: res.myStance,
            proVotes: res.proVotes,
            conVotes: res.conVotes,
            neutralVotes: res.neutralVotes,
            totalVotes: res.totalVotes,
            proPct: res.proPct,
            conPct: res.conPct,
          };
          items = items.map((x) => (x.id === d.id && detailDebate ? detailDebate : x));
          toast("论点已发布！");
          notifyUpdated();
          void refreshStats().then(() => render());
        } catch (err) {
          toast(err instanceof Error ? err.message : "发表论点失败");
        } finally {
          postBtn.disabled = false;
          render();
        }
      })();
    });
    wrap.appendChild(argForm);

    // Filter tabs for arguments
    const filterRow = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" });
    const proCount = detailArgs.filter((a) => a.stance === "pro").length;
    const conCount = detailArgs.filter((a) => a.stance === "con").length;
    const neuCount = detailArgs.filter((a) => a.stance === "neutral").length;
    const fDefs: Array<{ id: "all" | api.DebateStanceKey; label: string }> = [
      { id: "all", label: `全部论点 (${detailArgs.length})` },
      { id: "pro", label: `🔵 正方 (${proCount})` },
      { id: "con", label: `🟠 反方 (${conCount})` },
      { id: "neutral", label: `⚪ 中立 (${neuCount})` },
    ];
    for (const f of fDefs) {
      const btn = el("button", { type: "button", style: pillStyle(argFilter === f.id) }, f.label);
      btn.addEventListener("click", () => {
        argFilter = f.id;
        render();
      });
      filterRow.appendChild(btn);
    }
    wrap.appendChild(filterRow);

    const visibleArgs = argFilter === "all" ? detailArgs : detailArgs.filter((a) => a.stance === argFilter);
    if (!visibleArgs.length) {
      wrap.appendChild(
        el(
          "div",
          { style: "padding:16px;text-align:center;opacity:0.7;font-size:12px" },
          "该立场还没有论点，来发表第一条精彩观点吧！",
        ),
      );
    } else {
      const list = el("div", { style: "display:flex;flex-direction:column;gap:8px" });
      for (const a of visibleArgs) {
        const col = stanceColors(a.stance);
        const box = el("article", {
          style: `padding:10px 12px;border-radius:11px;background:rgba(255,255,255,0.035);border:1px solid ${col.border}`,
        });
        const meta = el("div", {
          style: "display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;margin-bottom:5px",
        });
        const leftMeta = el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap" });
        const badge = el(
          "span",
          {
            style: `padding:2px 7px;border-radius:999px;background:${col.bg};color:${col.fg};font-weight:600;font-size:11px`,
          },
          `${a.stanceEmoji} ${a.stanceLabel}`,
        );
        leftMeta.append(
          badge,
          el("strong", { style: "font-size:12px" }, a.author.displayName),
          el("span", { style: "opacity:0.65" }, fmtRelTime(a.createdAt)),
        );
        const acts = el("div", { style: "display:flex;align-items:center;gap:6px" });
        const endorseBtn = el(
          "button",
          {
            type: "button",
            style: a.endorsedByMe
              ? "padding:3px 9px;border-radius:999px;border:1px solid rgba(56,189,248,0.55);background:rgba(56,189,248,0.2);color:#e0f2fe;font-size:11px;font-weight:600;cursor:pointer"
              : "padding:3px 9px;border-radius:999px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.04);color:inherit;font-size:11px;cursor:pointer",
          },
          `👍 认同 ${a.endorseCount}`,
        );
        endorseBtn.addEventListener("click", () => {
          if (!opts.loggedIn) {
            opts.onLoginRequired?.();
            toast("请先登录后点赞认同");
            return;
          }
          const key = `end:${a.id}`;
          if (busyKeys.has(key)) return;
          busyKeys.add(key);
          void (async () => {
            try {
              const res = await api.toggleEndorseDebateArg(a.id);
              detailArgs = detailArgs.map((x) =>
                x.id === a.id
                  ? { ...x, endorsedByMe: res.endorsed, endorseCount: res.endorseCount }
                  : x,
              );
            } catch (err) {
              toast(err instanceof Error ? err.message : "操作失败");
            } finally {
              busyKeys.delete(key);
              render();
            }
          })();
        });
        acts.appendChild(endorseBtn);

        if (a.isOwn || d.isOwn) {
          const delArgBtn = el(
            "button",
            {
              type: "button",
              style:
                "padding:3px 8px;border-radius:999px;border:1px solid rgba(248,113,113,0.35);background:transparent;color:#fca5a5;font-size:11px;cursor:pointer",
            },
            "删",
          );
          delArgBtn.addEventListener("click", () => {
            void (async () => {
              try {
                const res = await api.deleteDebateArg(a.id);
                detailArgs = detailArgs.filter((x) => x.id !== a.id);
                if (detailDebate) detailDebate = { ...detailDebate, argCount: res.argCount };
                items = items.map((x) => (x.id === d.id ? { ...x, argCount: res.argCount } : x));
                toast("已删除论点");
                notifyUpdated();
                render();
              } catch (err) {
                toast(err instanceof Error ? err.message : "删除失败");
              }
            })();
          });
          acts.appendChild(delArgBtn);
        }
        meta.append(leftMeta, acts);
        box.append(
          meta,
          el("div", { style: "font-size:13px;line-height:1.58;white-space:pre-wrap;word-break:break-word" }, a.body),
        );
        list.appendChild(box);
      }
      wrap.appendChild(list);
    }

    return wrap;
  }

  function render() {
    card.replaceChildren();

    const header = el("div", {
      style: "display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap",
    });
    const titleWrap = el("div");
    titleWrap.append(
      el("div", { style: "font-size:15px;font-weight:700;display:flex;align-items:center;gap:6px" }, "⚖️ 观点辩论场 · Polaris Debates"),
      el(
        "div",
        { style: "font-size:11px;opacity:0.75;margin-top:2px" },
        stats
          ? `共 ${stats.totalDebates} 个议题 · ${stats.totalVotes} 次表态 · ${stats.totalArgs} 条正反论点`
          : "正反观点交锋、理性立场投票，一键沉淀决策笔记",
      ),
    );
    const tabs = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const tabDefs: Array<{ id: typeof mode; label: string }> = [
      { id: "hot", label: "🔥 热门" },
      { id: "latest", label: "🕒 最新" },
      { id: "mine", label: "👤 我发起的" },
      { id: "create", label: "＋ 发起辩题" },
    ];
    for (const t of tabDefs) {
      const btn = el("button", { type: "button", style: pillStyle(!selectedId && mode === t.id) }, t.label);
      btn.addEventListener("click", () => {
        selectedId = null;
        detailDebate = null;
        mode = t.id;
        if (mode === "create") {
          render();
        } else {
          void refreshList();
        }
      });
      tabs.appendChild(btn);
    }
    header.append(titleWrap, tabs);
    card.appendChild(header);

    if (selectedId) {
      card.appendChild(renderDetail());
      return;
    }

    if (mode === "create") {
      card.appendChild(renderCreateForm());
      return;
    }

    // Category + search filter bar
    const filterBar = el("div", {
      style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px",
    });
    const allBtn = el("button", { type: "button", style: pillStyle(activeCat === "") }, "全部");
    allBtn.addEventListener("click", () => {
      activeCat = "";
      void refreshList();
    });
    filterBar.appendChild(allBtn);
    for (const c of CATS) {
      const btn = el("button", { type: "button", style: pillStyle(activeCat === c.id) }, `${c.emoji} ${c.label}`);
      btn.addEventListener("click", () => {
        activeCat = c.id;
        void refreshList();
      });
      filterBar.appendChild(btn);
    }
    if (!opts.compact) {
      const searchInput = el("input", {
        type: "search",
        value: searchQ,
        placeholder: "搜索辩题关键词…",
        style:
          "margin-left:auto;min-width:150px;padding:5px 10px;border-radius:999px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;font-size:12px",
      });
      searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          searchQ = searchInput.value.trim();
          void refreshList();
        }
      });
      filterBar.appendChild(searchInput);
    }
    card.appendChild(filterBar);

    if (loading) {
      card.appendChild(el("div", { style: "padding:18px;text-align:center;opacity:0.75;font-size:12px" }, "正在加载观点辩论场…"));
      return;
    }

    if (!items.length) {
      const empty = el("div", {
        style: "padding:20px 12px;text-align:center;opacity:0.8;font-size:12px;display:flex;flex-direction:column;gap:8px;align-items:center",
      });
      empty.appendChild(
        el("div", undefined, mode === "mine" ? "你还没有发起过辩题。" : "当前还没有观点辩题，来抛出第一个好问题吧！"),
      );
      const cta = el("button", { type: "button", style: pillStyle(true) }, "⚖️ 发起第一个辩题");
      cta.addEventListener("click", () => {
        mode = "create";
        render();
      });
      empty.appendChild(cta);
      card.appendChild(empty);
      return;
    }

    const list = el("div", {
      style: opts.compact
        ? "display:flex;flex-direction:column;gap:9px;margin-top:10px"
        : "display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px;margin-top:10px",
    });

    for (const d of items) {
      const itemCard = el("article", {
        style:
          "padding:11px 13px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:6px",
      });
      const topMeta = el("div", {
        style: "display:flex;justify-content:space-between;align-items:center;font-size:11px;opacity:0.78",
      });
      topMeta.append(
        el("span", undefined, `${d.categoryEmoji} ${d.categoryLabel} · ${d.author.displayName}`),
        el("span", undefined, fmtRelTime(d.updatedAt)),
      );
      const titleBtn = el(
        "button",
        {
          type: "button",
          style:
            "text-align:left;background:none;border:0;padding:0;color:inherit;font:inherit;font-size:14px;font-weight:700;cursor:pointer;line-height:1.4",
        },
        d.title,
      );
      titleBtn.addEventListener("click", () => void openDetail(d.id));

      itemCard.append(topMeta, titleBtn);
      if (d.context) {
        itemCard.appendChild(
          el(
            "div",
            {
              style:
                "font-size:12px;opacity:0.78;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden",
            },
            d.context,
          ),
        );
      }
      itemCard.appendChild(renderBattleBar(d));

      const foot = el("div", {
        style: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px",
      });
      const quickVotes = el("div", { style: "display:flex;gap:5px" });
      for (const st of ["pro", "con"] as const) {
        const active = d.myStance === st;
        const col = stanceColors(st);
        const btn = el(
          "button",
          {
            type: "button",
            style: active
              ? `padding:3px 8px;border-radius:8px;border:1px solid ${col.border};background:${col.bg};color:${col.fg};font-size:11px;font-weight:600;cursor:pointer`
              : "padding:3px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.24);background:rgba(255,255,255,0.03);color:inherit;font-size:11px;cursor:pointer",
          },
          st === "pro" ? `🔵 挺正方` : `🟠 挺反方`,
        );
        btn.addEventListener("click", () => void handleVote(d.id, st));
        quickVotes.appendChild(btn);
      }

      const openBtn = el(
        "button",
        {
          type: "button",
          style: pillStyle(false),
        },
        `💬 进场辩论 (${d.argCount})`,
      );
      openBtn.addEventListener("click", () => void openDetail(d.id));
      foot.append(quickVotes, openBtn);
      itemCard.appendChild(foot);
      list.appendChild(itemCard);
    }

    card.appendChild(list);
  }

  void Promise.all([refreshStats(), refreshList()]);
}
