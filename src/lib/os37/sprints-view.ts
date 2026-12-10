/**
 * Guandao OS 1.8 · 社区目标共学室共享面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 模式切换：进行中 / 已达成 / 我参与的 / 发起目标
 * - 5 大分类筛选 + 实时进度条 + 一起共学 + 进度打卡日志 + 加油助威
 * - 一键将目标进度与全部打卡日记沉淀至 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export interface SprintsViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const SPRINT_CATS: Array<{ id: api.SprintCategoryKey; emoji: string; label: string }> = [
  { id: "study", emoji: "📚", label: "学习考证" },
  { id: "code", emoji: "💻", label: "编程造物" },
  { id: "fitness", emoji: "🏃", label: "运动健康" },
  { id: "reading", emoji: "📖", label: "深度阅读" },
  { id: "craft", emoji: "✨", label: "效率养成" },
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

function fmtShortTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function buildSprintMarkdown(sprint: api.SprintItem, logs: api.SprintLogItem[]): string {
  const lines = [
    `# 🎯 ${sprint.title}`,
    "",
    `- 分类：${sprint.categoryEmoji} ${sprint.categoryLabel}`,
    `- 进度：${sprint.currentCount} / ${sprint.targetCount} ${sprint.unit}（${sprint.progressPct}%）`,
    `- 状态：${sprint.completed ? "🏆 已达成" : "🔥 进行中"}`,
    `- 共学人数：${sprint.memberCount} 人 · 加油助威：${sprint.cheerCount}`,
    `- 发起人：${sprint.author.displayName}`,
  ];
  if (sprint.summary) lines.push("", "## 目标说明", "", sprint.summary);
  lines.push("", `## 打卡进展日志（${logs.length}）`, "");
  if (!logs.length) {
    lines.push("暂无打卡记录。");
  } else {
    for (const item of logs) {
      lines.push(
        `- **${item.dayKey}** · ${item.author.displayName}（+${item.delta}${sprint.unit}）：${item.note}`,
      );
    }
  }
  return lines.join("\n");
}

export function mountSprintsPanel(container: HTMLElement, opts: SprintsViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type Mode = "active" | "completed" | "joined" | "new";
  let mode: Mode = "active";
  let categoryFilter: api.SprintCategoryKey | "" = "";
  let createCategory: api.SprintCategoryKey = "study";
  let selectedId: string | null = null;

  const wrap = el("div", { class: "gd-sprints-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(245,158,11,.13),rgba(236,72,153,.09));border:1px solid rgba(148,163,184,.26);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🎯 目标共学室");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "共学动态加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(245,158,11,.20);opacity:.92;";
  titleBox.append(title, badge);

  const tabBar = el("div");
  tabBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const modeBtns = new Map<Mode, HTMLButtonElement>();
  const defs: Array<{ id: Mode; label: string }> = [
    { id: "active", label: "🔥 进行中" },
    { id: "completed", label: "🏆 已达成" },
    { id: "joined", label: "🤝 我参与的" },
    { id: "new", label: "＋ 立 Flag" },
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
      btn.style.background = on ? "rgba(245,158,11,.30)" : "rgba(255,255,255,.06)";
      btn.style.borderColor = on ? "rgba(245,158,11,.60)" : "rgba(148,163,184,.28)";
      btn.style.fontWeight = on ? "600" : "400";
    }
  }

  async function refreshStats() {
    try {
      const s = await api.getSprintStats();
      badge.textContent = `${s.activeCount} 进行中 · ${s.completedCount} 已达成 · ${s.totalLogs} 次打卡`;
    } catch {
      badge.textContent = "组队打卡共学";
    }
  }

  function emitUpdated() {
    window.dispatchEvent(new CustomEvent("guandao:sprints-updated"));
  }

  const inputStyle =
    "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.26);color:inherit;font:inherit;font-size:12.5px;outline:none;";

  function renderCreateForm() {
    body.replaceChildren();
    if (!opts.loggedIn) {
      const notice = el("div", undefined, "登录后即可立下公开目标，邀请社区伙伴一起打卡监督。");
      notice.style.cssText = "font-size:12px;opacity:.82;padding:6px 0;";
      const loginBtn = el("button", { type: "button" }, "前往登录");
      loginBtn.style.cssText =
        "align-self:flex-start;padding:6px 14px;border-radius:10px;border:0;background:rgba(245,158,11,.35);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
      loginBtn.addEventListener("click", () => opts.onLoginRequired?.());
      body.append(notice, loginBtn);
      return;
    }

    const catRow = el("div");
    catRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const catBtns = new Map<api.SprintCategoryKey, HTMLButtonElement>();
    const syncCats = () => {
      for (const [id, b] of catBtns) {
        const on = id === createCategory;
        b.style.background = on ? "rgba(245,158,11,.28)" : "rgba(255,255,255,.06)";
        b.style.borderColor = on ? "rgba(245,158,11,.55)" : "rgba(148,163,184,.25)";
      }
    };
    for (const c of SPRINT_CATS) {
      const b = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      b.style.cssText =
        "padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
      b.addEventListener("click", () => {
        createCategory = c.id;
        syncCats();
      });
      catBtns.set(c.id, b);
      catRow.append(b);
    }
    syncCats();

    const titleInput = el("input", {
      type: "text",
      maxlength: "80",
      placeholder: "例如：21 天刷完 LeetCode Hot 100 / 30 天坚持晚跑 5km",
    });
    titleInput.style.cssText = inputStyle;

    const numRow = el("div");
    numRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const targetInput = el("input", { type: "number", min: "1", max: "365", value: "21" });
    targetInput.style.cssText = inputStyle;
    const unitInput = el("input", { type: "text", maxlength: "8", value: "天", placeholder: "单位（天/题/章/km）" });
    unitInput.style.cssText = inputStyle;
    numRow.append(targetInput, unitInput);

    const summaryArea = el("textarea", {
      rows: "3",
      maxlength: "400",
      placeholder: "写下执行计划、每日最低标准或验收条件（选填）…",
    });
    summaryArea.style.cssText = `${inputStyle}resize:vertical;`;

    const submitBtn = el("button", { type: "button" }, "🎯 发布目标并开始打卡");
    submitBtn.style.cssText =
      "align-self:flex-end;padding:7px 16px;border-radius:10px;border:0;background:linear-gradient(135deg,#f59e0b,#ec4899);color:#fff;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;";
    submitBtn.addEventListener("click", async () => {
      const t = titleInput.value.trim();
      if (t.length < 2) {
        toast("请填写至少 2 个字的目标标题");
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      try {
        const res = await api.createSprint({
          title: t,
          category: createCategory,
          summary: summaryArea.value.trim(),
          targetCount: Number(targetInput.value) || 21,
          unit: unitInput.value.trim() || "天",
        });
        toast("目标已发布！快提交第一条打卡吧");
        emitUpdated();
        refreshStats();
        selectedId = res.sprint.id;
        mode = "active";
        syncTabs();
        renderDetail(res.sprint.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
        submitBtn.disabled = false;
        submitBtn.textContent = "🎯 发布目标并开始打卡";
      }
    });

    body.append(catRow, titleInput, numRow, summaryArea, submitBtn);
  }

  async function renderDetail(id: string) {
    body.replaceChildren();
    const loading = el("div", undefined, "正在加载目标详情与打卡日志…");
    loading.style.cssText = "font-size:12px;opacity:.75;padding:8px 0;";
    body.append(loading);
    try {
      const res = await api.getSprintDetail(id);
      const sp = res.sprint;
      body.replaceChildren();

      const topBar = el("div");
      topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      const backBtn = el("button", { type: "button" }, "← 返回目标列表");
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
        const saveBtn = el("button", { type: "button" }, "📝 打卡日记存 Notes");
        saveBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        saveBtn.addEventListener("click", () => {
          saveMarkdownToNotes({
            title: `共学日记：${sp.title}`,
            body: buildSprintMarkdown(sp, res.logs),
            tags: ["目标共学", sp.categoryLabel],
          });
          toast("已保存到 Guandao Notes");
        });
        rightActs.append(saveBtn);
      }
      if (sp.isOwn) {
        const delBtn = el("button", { type: "button" }, "删除");
        delBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.14);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        delBtn.addEventListener("click", async () => {
          try {
            await api.deleteSprint(sp.id);
            toast("目标已删除");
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

      const card = el("div");
      card.style.cssText =
        "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:8px;";
      const h = el("div", undefined, `${sp.categoryEmoji} ${sp.title}`);
      h.style.cssText = "font-size:14px;font-weight:700;";
      const meta = el(
        "div",
        undefined,
        `${sp.author.displayName} 发起 · ${sp.memberCount} 人共学 · ${sp.currentCount}/${sp.targetCount}${sp.unit} (${sp.progressPct}%) ${sp.completed ? "🏆 已达成" : ""}`,
      );
      meta.style.cssText = "font-size:11.5px;opacity:.82;";

      const barTrack = el("div");
      barTrack.style.cssText = "height:8px;border-radius:999px;background:rgba(148,163,184,.22);overflow:hidden;";
      const barFill = el("div");
      barFill.style.cssText = `height:100%;width:${sp.progressPct}%;border-radius:999px;background:linear-gradient(90deg,#f59e0b,#ec4899);transition:width .25s ease;`;
      barTrack.append(barFill);

      card.append(h, meta, barTrack);
      if (sp.summary) {
        const sum = el("div", undefined, sp.summary);
        sum.style.cssText = "font-size:12px;line-height:1.55;opacity:.88;white-space:pre-wrap;";
        card.append(sum);
      }

      const actRow = el("div");
      actRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:2px;";
      if (!sp.isOwn) {
        const joinBtn = el("button", { type: "button" }, sp.joinedByMe ? "✓ 已加入共学" : "🤝 一起共学");
        joinBtn.style.cssText = `padding:5px 12px;border-radius:999px;border:1px solid rgba(245,158,11,.45);background:${sp.joinedByMe ? "rgba(245,158,11,.28)" : "rgba(255,255,255,.06)"};color:inherit;font:inherit;font-size:11.5px;cursor:pointer;`;
        joinBtn.addEventListener("click", async () => {
          if (!opts.loggedIn) {
            opts.onLoginRequired?.();
            return;
          }
          try {
            const r = await api.toggleJoinSprint(sp.id);
            toast(r.joined ? "已加入共学，一起加油！" : "已退出共学");
            renderDetail(sp.id);
          } catch (err) {
            toast(err instanceof Error ? err.message : "操作失败");
          }
        });
        actRow.append(joinBtn);
      }
      const cheerBtn = el(
        "button",
        { type: "button" },
        `${sp.cheeredByMe ? "🔥 已助威" : "🔥 加油助威"} (${sp.cheerCount})`,
      );
      cheerBtn.style.cssText = `padding:5px 12px;border-radius:999px;border:1px solid rgba(236,72,153,.45);background:${sp.cheeredByMe ? "rgba(236,72,153,.26)" : "rgba(255,255,255,.06)"};color:inherit;font:inherit;font-size:11.5px;cursor:pointer;`;
      cheerBtn.addEventListener("click", async () => {
        if (!opts.loggedIn) {
          opts.onLoginRequired?.();
          return;
        }
        try {
          await api.toggleCheerSprint(sp.id);
          renderDetail(sp.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "操作失败");
        }
      });
      actRow.append(cheerBtn);
      card.append(actRow);

      // Check-in form
      const logBox = el("div");
      logBox.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(148,163,184,.2);";
      const logTitle = el("div", undefined, "✍️ 提交今日进展打卡");
      logTitle.style.cssText = "font-size:12px;font-weight:600;";
      const logRow = el("div");
      logRow.style.cssText = "display:flex;gap:6px;align-items:center;";
      const deltaInput = el("input", { type: "number", min: "1", max: "50", value: "1", title: "本次推进量" });
      deltaInput.style.cssText = "width:66px;padding:7px 8px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.26);color:inherit;font:inherit;font-size:12px;";
      const noteInput = el("input", {
        type: "text",
        maxlength: "500",
        placeholder: `记录本次完成了什么（+${sp.unit}）…`,
      });
      noteInput.style.cssText = inputStyle;
      const sendBtn = el("button", { type: "button" }, "打卡");
      sendBtn.style.cssText =
        "flex-shrink:0;padding:7px 14px;border-radius:10px;border:0;background:linear-gradient(135deg,#f59e0b,#ec4899);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";
      sendBtn.addEventListener("click", async () => {
        if (!opts.loggedIn) {
          opts.onLoginRequired?.();
          return;
        }
        const text = noteInput.value.trim();
        if (text.length < 2) {
          toast("请写下至少 2 个字的进展记录");
          return;
        }
        sendBtn.disabled = true;
        try {
          const r = await api.createSprintLog(sp.id, { note: text, delta: Number(deltaInput.value) || 1 });
          toast(r.completed ? "🎉 恭喜达成目标！" : "打卡成功，继续保持！");
          emitUpdated();
          refreshStats();
          renderDetail(sp.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "打卡失败");
          sendBtn.disabled = false;
        }
      });
      logRow.append(deltaInput, noteInput, sendBtn);
      logBox.append(logTitle, logRow);

      const logList = el("div");
      logList.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      if (!res.logs.length) {
        const empty = el("div", undefined, "还没有打卡日志，提交第一条记录点亮进度条吧！");
        empty.style.cssText = "font-size:12px;opacity:.7;padding:6px 2px;";
        logList.append(empty);
      } else {
        for (const lg of res.logs) {
          const row = el("div");
          row.style.cssText =
            "padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.22);border:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:3px;";
          const headLine = el(
            "div",
            undefined,
            `${lg.author.displayName} · +${lg.delta}${sp.unit} · ${lg.dayKey} (${fmtShortTime(lg.createdAt)})`,
          );
          headLine.style.cssText = "font-size:11px;opacity:.76;";
          const bodyLine = el("div", undefined, lg.note);
          bodyLine.style.cssText = "font-size:12.5px;line-height:1.5;white-space:pre-wrap;";
          row.append(headLine, bodyLine);
          logList.append(row);
        }
      }

      body.append(topBar, card, logBox, logList);
    } catch (err) {
      body.replaceChildren(el("div", undefined, err instanceof Error ? err.message : "加载目标失败"));
    }
  }

  async function renderList() {
    body.replaceChildren();
    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const allChip = el("button", { type: "button" }, "全部");
    const chipStyle = (on: boolean) =>
      `padding:3px 9px;border-radius:999px;border:1px solid ${on ? "rgba(245,158,11,.55)" : "rgba(148,163,184,.24)"};background:${on ? "rgba(245,158,11,.24)" : "rgba(255,255,255,.05)"};color:inherit;font:inherit;font-size:11px;cursor:pointer;`;
    allChip.style.cssText = chipStyle(categoryFilter === "");
    allChip.addEventListener("click", () => {
      categoryFilter = "";
      renderList();
    });
    filterRow.append(allChip);
    for (const c of SPRINT_CATS) {
      const chip = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      chip.style.cssText = chipStyle(categoryFilter === c.id);
      chip.addEventListener("click", () => {
        categoryFilter = c.id;
        renderList();
      });
      filterRow.append(chip);
    }
    body.append(filterRow);

    const listBox = el("div");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    const loading = el("div", undefined, "加载共学目标中…");
    loading.style.cssText = "font-size:12px;opacity:.72;padding:6px 0;";
    listBox.append(loading);
    body.append(listBox);

    try {
      const res = await api.listSprints({
        status: mode === "completed" ? "completed" : mode === "active" ? "active" : "all",
        joined: mode === "joined",
        category: categoryFilter,
      });
      listBox.replaceChildren();
      if (!res.items.length) {
        const empty = el(
          "div",
          undefined,
          mode === "joined"
            ? "你还没有参与任何共学目标，点「＋ 立 Flag」发起一个吧！"
            : "当前分类下还没有目标，成为第一个发起人吧！",
        );
        empty.style.cssText = "font-size:12px;opacity:.74;padding:10px 4px;";
        listBox.append(empty);
        return;
      }

      for (const sp of res.items) {
        const card = el("div");
        card.style.cssText =
          "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.22);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:6px;cursor:pointer;";
        card.addEventListener("click", () => {
          selectedId = sp.id;
          syncTabs();
          renderDetail(sp.id);
        });

        const top = el("div");
        top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
        const titleEl = el("div", undefined, `${sp.categoryEmoji} ${sp.title}`);
        titleEl.style.cssText = "font-size:13px;font-weight:600;";
        const pctEl = el(
          "span",
          undefined,
          sp.completed ? "🏆 已达成" : `${sp.currentCount}/${sp.targetCount}${sp.unit} · ${sp.progressPct}%`,
        );
        pctEl.style.cssText =
          "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(245,158,11,.20);flex-shrink:0;";
        top.append(titleEl, pctEl);

        const barTrack = el("div");
        barTrack.style.cssText = "height:6px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;";
        const barFill = el("div");
        barFill.style.cssText = `height:100%;width:${sp.progressPct}%;border-radius:999px;background:linear-gradient(90deg,#f59e0b,#ec4899);`;
        barTrack.append(barFill);

        const foot = el(
          "div",
          undefined,
          `${sp.author.displayName} · 🤝 ${sp.memberCount} 人共学 · 🔥 ${sp.cheerCount} · ${fmtShortTime(sp.updatedAt)}`,
        );
        foot.style.cssText = "font-size:11px;opacity:.75;";

        card.append(top, barTrack, foot);
        listBox.append(card);
      }
    } catch {
      listBox.replaceChildren(el("div", undefined, "暂时无法读取共学目标，请稍后重试。"));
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
