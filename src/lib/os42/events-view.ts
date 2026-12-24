/**
 * Guandao OS 1.13 · 社区活动与共创日程（Community Events & Meetup Hub）共享纯 DOM 视图
 *
 * 桌面社交中心（social-views.ts）与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 5 大活动分类（技术工作坊 / 共学自习 / 社区聚会 / 分享与 AMA / 共创黑客松）+ 线上/线下/混合筛选
 *   - 实时名额容量校验的「✅ 确认参加 / ⭐ 感兴趣 / 取消报名」RSVP 机制与报名名单
 *   - 支持组织者置顶公告、活动讨论、取消/恢复状态控制、安全 https:// 会议直达
 *   - 支持一键导出标准 RFC 5545 `.ics` 日历日程与一键整理活动简报存入 Guandao Notes
 */

import * as api from "../community/api";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type EventsPanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const CATEGORIES: Array<{ key: api.EventCategoryKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "workshop", emoji: "🛠️", label: "技术工作坊" },
  { key: "study", emoji: "📚", label: "共学自习" },
  { key: "meetup", emoji: "☕", label: "社区聚会" },
  { key: "ama", emoji: "🎙️", label: "分享 AMA" },
  { key: "hackathon", emoji: "⚡", label: "黑客松" },
];

const MODES: Array<{ key: api.EventModeKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "🧭", label: "全部形式" },
  { key: "online", emoji: "🌐", label: "线上" },
  { key: "offline", emoji: "📍", label: "线下" },
  { key: "hybrid", emoji: "🔀", label: "混合" },
];

const LIFECYCLE_COLOR: Record<api.EventLifecycleKey, string> = {
  live: "#34d399",
  upcoming: "#38bdf8",
  ended: "#94a3b8",
  cancelled: "#f87171",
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

function fmtDateRange(startsAt: number, endsAt: number): string {
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const sd = `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`;
  const st = `${pad(s.getHours())}:${pad(s.getMinutes())}`;
  const ed = `${e.getFullYear()}-${pad(e.getMonth() + 1)}-${pad(e.getDate())}`;
  const et = `${pad(e.getHours())}:${pad(e.getMinutes())}`;
  return sd === ed ? `${sd} ${st} ~ ${et}` : `${sd} ${st} ~ ${ed} ${et}`;
}

function fmtCountdown(startsAt: number, endsAt: number, lifecycle: api.EventLifecycleKey): string {
  if (lifecycle === "cancelled") return "已取消";
  if (lifecycle === "ended") return "已结束";
  if (lifecycle === "live") return "正在进行中";
  const diffMin = Math.max(1, Math.round((startsAt - Date.now()) / 60_000));
  if (diffMin < 60) return `${diffMin} 分钟后开始`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr} 小时后开始`;
  return `${Math.round(diffHr / 24)} 天后开始`;
}

function openSafeHttps(url: string, toast: (m: string) => void): void {
  if (!url || !url.startsWith("https://")) {
    toast("仅支持打开安全的 https:// 链接");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function escapeIcsText(raw: string): string {
  return String(raw || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function toIcsUtc(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

export function buildEventIcs(ev: api.CommunityEventItem): string {
  const descParts = [ev.summary, ev.description, ev.joinUrl ? `会议/参与链接: ${ev.joinUrl}` : ""]
    .filter(Boolean)
    .join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guandao OS//Community Events 1.13//ZH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:guandao-event-${ev.id}@guandao.xin`,
    `DTSTAMP:${toIcsUtc(ev.updatedAt || ev.createdAt || Date.now())}`,
    `DTSTART:${toIcsUtc(ev.startsAt)}`,
    `DTEND:${toIcsUtc(ev.endsAt)}`,
    `SUMMARY:${escapeIcsText(`${ev.categoryEmoji} ${ev.title}`)}`,
    `DESCRIPTION:${escapeIcsText(descParts)}`,
    `LOCATION:${escapeIcsText(ev.location || ev.joinUrl || ev.modeLabel)}`,
    `STATUS:${ev.eventState === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return lines.join("\r\n");
}

export function buildEventMarkdown(
  ev: api.CommunityEventItem,
  attendees: api.EventAttendeeItem[],
  comments: api.EventCommentItem[],
): string {
  const capText = ev.capacity > 0 ? `${ev.goingCount}/${ev.capacity} 人` : `${ev.goingCount} 人（不限人数）`;
  const lines: string[] = [
    `# ${ev.categoryEmoji} ${ev.title}`,
    "",
    `> ${ev.summary || ev.categoryLabel}`,
    "",
    `- **状态**：${ev.lifecycleEmoji} ${ev.lifecycleLabel}`,
    `- **时间**：${fmtDateRange(ev.startsAt, ev.endsAt)}`,
    `- **分类 / 形式**：${ev.categoryEmoji} ${ev.categoryLabel} · ${ev.modeEmoji} ${ev.modeLabel}`,
    `- **地点**：${ev.location || "线上活动"}`,
    `- **报名进度**：✅ ${capText} · ⭐ ${ev.interestedCount} 人感兴趣`,
    `- **发起人**：${ev.author.displayName}`,
  ];
  if (ev.joinUrl) lines.push(`- **会议 / 参与链接**：${ev.joinUrl}`);
  if (ev.tags.length) lines.push(`- **标签**：${ev.tags.map((t) => `\`#${t}\``).join(" ")}`);
  lines.push("", "## 活动详情", "", ev.description || ev.summary || "（暂无补充说明）", "");

  const going = attendees.filter((a) => a.rsvpStatus === "going");
  if (going.length > 0) {
    lines.push("## 已确认参与成员", "");
    lines.push(going.map((a) => `- ${a.user.displayName}${a.note ? `（${a.note}）` : ""}`).join("\n"), "");
  }
  if (comments.length > 0) {
    lines.push("## 公告与讨论记录", "");
    for (const c of comments) {
      const prefix = c.isAnnouncement ? "[📢 组织者公告] " : "";
      lines.push(`- ${prefix}**${c.author.displayName}**：${c.body}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function defaultStartLocalInput(): { start: string; end: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const start = new Date(Date.now() + 24 * 3600_000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 90 * 60_000);
  return { start: fmt(start), end: fmt(end) };
}

export function mountEventsPanel(host: HTMLElement, opts: EventsPanelOptions): void {
  const toast = opts.onToast || (() => {});
  const compact = Boolean(opts.compact);

  let category: api.EventCategoryKey | "all" = "all";
  let mode: api.EventModeKey | "all" = "all";
  let when: "upcoming" | "past" | "all" = "upcoming";
  let searchQ = "";
  let onlyMine = false;
  let showComposer = false;
  let loading = false;
  let items: api.CommunityEventItem[] = [];
  let total = 0;
  let stats: api.EventStats | null = null;
  let activeDetail: {
    event: api.CommunityEventItem;
    attendees: api.EventAttendeeItem[];
    comments: api.EventCommentItem[];
  } | null = null;

  const wrap = el("div", {
    css:
      "border:1px solid rgba(255,255,255,0.12);border-radius:16px;" +
      "background:linear-gradient(145deg,rgba(56,189,248,0.10),rgba(129,140,248,0.08));" +
      `padding:${compact ? "12px" : "14px 16px"};display:flex;flex-direction:column;gap:10px;`,
  });
  host.replaceChildren(wrap);

  const notifyWidgets = () => {
    window.dispatchEvent(new CustomEvent("guandao:events-updated"));
  };

  async function refresh() {
    loading = true;
    render();
    try {
      const [sRes, lRes] = await Promise.all([
        api.getEventStats().catch(() => null),
        api.listEvents({ category, mode, when, q: searchQ, mine: onlyMine }),
      ]);
      if (sRes) stats = sRes;
      items = lRes.items || [];
      total = lRes.total || 0;
    } catch (err) {
      toast(`加载社区活动失败：${err instanceof Error ? err.message : "网络异常"}`);
    } finally {
      loading = false;
      render();
    }
  }

  async function openDetail(id: string) {
    try {
      activeDetail = await api.getEventDetail(id);
      render();
    } catch (err) {
      toast(`加载活动详情失败：${err instanceof Error ? err.message : "请重试"}`);
    }
  }

  async function handleRsvp(ev: api.CommunityEventItem, nextStatus: "going" | "interested" | "none") {
    if (!opts.loggedIn) {
      opts.onLoginRequired?.();
      toast("请先登录后再报名社区活动");
      return;
    }
    try {
      const res = await api.setEventRsvp(ev.id, { rsvpStatus: nextStatus });
      ev.myRsvp = res.myRsvp;
      ev.goingCount = res.goingCount;
      ev.interestedCount = res.interestedCount;
      if (typeof res.isFull === "boolean") ev.isFull = res.isFull;
      toast(
        nextStatus === "going"
          ? `已报名参加「${ev.title}」 ✅`
          : nextStatus === "interested"
            ? `已标记对「${ev.title}」感兴趣 ⭐`
            : "已取消报名",
      );
      notifyWidgets();
      if (activeDetail && activeDetail.event.id === ev.id) {
        await openDetail(ev.id);
      } else {
        render();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "操作失败");
    }
  }

  function renderHeader(): HTMLElement {
    const head = el("div", {
      css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;",
    });
    const left = el("div", { css: "display:flex;flex-direction:column;gap:2px;" });
    left.appendChild(
      el("div", {
        text: "📅 社区活动与共创日程 · Events Hub",
        css: "font-weight:700;font-size:14px;",
      }),
    );
    const statLine = stats
      ? `共 ${stats.totalEvents} 场活动 · ${stats.upcomingCount} 场即将开始${stats.liveCount ? ` · ${stats.liveCount} 场进行中` : ""} · 累计 ${stats.totalGoing} 人次报名`
      : "发起技术工作坊、共学自习、线上聚会与黑客松，支持一键报名与 .ics 日历导入";
    left.appendChild(el("div", { text: statLine, css: "font-size:11.5px;opacity:0.75;" }));

    const right = el("div", { css: "display:flex;gap:6px;align-items:center;" });
    const createBtn = el("button", {
      text: showComposer ? "收起表单" : "＋ 发起活动",
      css:
        "border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.18);color:inherit;" +
        "border-radius:10px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer;",
    });
    createBtn.type = "button";
    createBtn.addEventListener("click", () => {
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后发起社区活动");
        return;
      }
      showComposer = !showComposer;
      activeDetail = null;
      render();
    });

    const reloadBtn = el("button", {
      text: "刷新",
      css:
        "border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:inherit;" +
        "border-radius:10px;padding:5px 9px;font-size:12px;cursor:pointer;",
    });
    reloadBtn.type = "button";
    reloadBtn.addEventListener("click", () => void refresh());

    right.append(createBtn, reloadBtn);
    head.append(left, right);
    return head;
  }

  function renderComposer(): HTMLElement {
    const box = el("div", {
      css:
        "border:1px solid rgba(56,189,248,0.3);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.32);display:flex;flex-direction:column;gap:8px;",
    });
    const inputCss =
      "width:100%;box-sizing:border-box;border:1px solid rgba(255,255,255,0.15);border-radius:8px;" +
      "background:rgba(255,255,255,0.06);color:inherit;padding:7px 9px;font-size:12.5px;font-family:inherit;";

    const titleIn = el("input", { css: inputCss });
    titleIn.placeholder = "活动标题（例如：周末 TypeScript 与 Cloudflare Workers 实战共学）";
    titleIn.maxLength = 80;

    const summaryIn = el("input", { css: inputCss });
    summaryIn.placeholder = "一句话亮点介绍（可选）";
    summaryIn.maxLength = 160;

    const row1 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;" });
    const catSel = el("select", { css: inputCss });
    for (const c of CATEGORIES.filter((x) => x.key !== "all")) {
      const opt = document.createElement("option");
      opt.value = c.key;
      opt.textContent = `${c.emoji} ${c.label}`;
      catSel.appendChild(opt);
    }
    const modeSel = el("select", { css: inputCss });
    for (const m of MODES.filter((x) => x.key !== "all")) {
      const opt = document.createElement("option");
      opt.value = m.key;
      opt.textContent = `${m.emoji} ${m.label}`;
      modeSel.appendChild(opt);
    }
    const capIn = el("input", { css: inputCss });
    capIn.type = "number";
    capIn.min = "0";
    capIn.max = "2000";
    capIn.placeholder = "人数上限（0 不限）";
    row1.append(catSel, modeSel, capIn);

    const defTime = defaultStartLocalInput();
    const row2 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    const startIn = el("input", { css: inputCss });
    startIn.type = "datetime-local";
    startIn.value = defTime.start;
    const endIn = el("input", { css: inputCss });
    endIn.type = "datetime-local";
    endIn.value = defTime.end;
    row2.append(startIn, endIn);

    const row3 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" });
    const locIn = el("input", { css: inputCss });
    locIn.placeholder = "活动地点（如：腾讯会议 / 上海徐汇咖啡馆）";
    locIn.maxLength = 120;
    const urlIn = el("input", { css: inputCss });
    urlIn.placeholder = "会议或详情链接（仅支持 https://，可选）";
    urlIn.maxLength = 320;
    row3.append(locIn, urlIn);

    const tagsIn = el("input", { css: inputCss });
    tagsIn.placeholder = "标签（逗号或空格分隔，如：Rust, 前端, 共学，最多 6 个）";

    const descIn = el("textarea", { css: `${inputCss}min-height:66px;resize:vertical;` });
    descIn.placeholder = "活动议程、面向人群与准备工作说明…";
    descIn.maxLength = 2000;

    const submitRow = el("div", { css: "display:flex;justify-content:flex-end;gap:8px;" });
    const submitBtn = el("button", {
      text: "发布活动日程",
      css:
        "border:0;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#fff;font-weight:600;" +
        "border-radius:9px;padding:7px 14px;font-size:12.5px;cursor:pointer;",
    });
    submitBtn.type = "button";
    submitBtn.addEventListener("click", async () => {
      const startsAt = Date.parse(startIn.value);
      const endsAt = Date.parse(endIn.value);
      if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) {
        toast("请选择有效的开始与结束时间");
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.createEvent({
          title: titleIn.value.trim(),
          summary: summaryIn.value.trim(),
          description: descIn.value.trim(),
          category: catSel.value as api.EventCategoryKey,
          mode: modeSel.value as api.EventModeKey,
          location: locIn.value.trim(),
          joinUrl: urlIn.value.trim(),
          startsAt,
          endsAt,
          capacity: Number(capIn.value || 0),
          tags: tagsIn.value.trim(),
        });
        showComposer = false;
        when = "upcoming";
        toast("社区活动已发布 🎉");
        notifyWidgets();
        await refresh();
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
      } finally {
        submitBtn.disabled = false;
      }
    });
    submitRow.appendChild(submitBtn);

    box.append(titleIn, summaryIn, row1, row2, row3, tagsIn, descIn, submitRow);
    return box;
  }

  function renderFilters(): HTMLElement {
    const bar = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
    const cats = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
    for (const c of CATEGORIES) {
      const active = category === c.key;
      const b = el("button", {
        text: `${c.emoji} ${c.label}`,
        css:
          `border:1px solid ${active ? "rgba(56,189,248,0.65)" : "rgba(255,255,255,0.12)"};` +
          `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.05)"};` +
          "color:inherit;border-radius:999px;padding:3px 9px;font-size:11.5px;cursor:pointer;",
      });
      b.type = "button";
      b.addEventListener("click", () => {
        category = c.key;
        void refresh();
      });
      cats.appendChild(b);
    }

    const row = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const whenOpts: Array<["upcoming" | "past" | "all", string]> = [
      ["upcoming", "即将/进行中"],
      ["all", "全部时间"],
      ["past", "往期回顾"],
    ];
    for (const [k, label] of whenOpts) {
      const active = when === k;
      const b = el("button", {
        text: label,
        css:
          `border:1px solid ${active ? "rgba(129,140,248,0.65)" : "rgba(255,255,255,0.12)"};` +
          `background:${active ? "rgba(129,140,248,0.22)" : "rgba(255,255,255,0.05)"};` +
          "color:inherit;border-radius:8px;padding:3px 8px;font-size:11.5px;cursor:pointer;",
      });
      b.type = "button";
      b.addEventListener("click", () => {
        when = k;
        void refresh();
      });
      row.appendChild(b);
    }

    const modeSel = el("select", {
      css:
        "border:1px solid rgba(255,255,255,0.14);border-radius:8px;background:rgba(255,255,255,0.06);" +
        "color:inherit;padding:3px 7px;font-size:11.5px;",
    });
    for (const m of MODES) {
      const opt = document.createElement("option");
      opt.value = m.key;
      opt.textContent = `${m.emoji} ${m.label}`;
      if (m.key === mode) opt.selected = true;
      modeSel.appendChild(opt);
    }
    modeSel.addEventListener("change", () => {
      mode = modeSel.value as api.EventModeKey | "all";
      void refresh();
    });
    row.appendChild(modeSel);

    if (opts.loggedIn) {
      const mineBtn = el("button", {
        text: onlyMine ? "✓ 我的活动" : "我的活动",
        css:
          `border:1px solid ${onlyMine ? "rgba(52,211,153,0.65)" : "rgba(255,255,255,0.12)"};` +
          `background:${onlyMine ? "rgba(52,211,153,0.18)" : "rgba(255,255,255,0.05)"};` +
          "color:inherit;border-radius:8px;padding:3px 8px;font-size:11.5px;cursor:pointer;",
      });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        onlyMine = !onlyMine;
        void refresh();
      });
      row.appendChild(mineBtn);
    }

    const qIn = el("input", {
      css:
        "flex:1;min-width:120px;border:1px solid rgba(255,255,255,0.14);border-radius:8px;" +
        "background:rgba(255,255,255,0.06);color:inherit;padding:4px 8px;font-size:11.5px;",
    });
    qIn.placeholder = "搜索标题、地点或标签…";
    qIn.value = searchQ;
    qIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = qIn.value.trim();
        void refresh();
      }
    });
    row.appendChild(qIn);

    bar.append(cats, row);
    return bar;
  }

  function renderDetailView(detail: NonNullable<typeof activeDetail>): HTMLElement {
    const ev = detail.event;
    const panel = el("div", {
      css:
        "border:1px solid rgba(255,255,255,0.14);border-radius:12px;padding:12px;" +
        "background:rgba(15,23,42,0.34);display:flex;flex-direction:column;gap:10px;",
    });

    const topBar = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" });
    const backBtn = el("button", {
      text: "← 返回活动列表",
      css:
        "border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:inherit;" +
        "border-radius:8px;padding:4px 9px;font-size:12px;cursor:pointer;",
    });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      activeDetail = null;
      render();
    });

    const actionBtns = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const icsBtn = el("button", {
      text: "📆 导出 .ics 日历",
      css:
        "border:1px solid rgba(56,189,248,0.4);background:rgba(56,189,248,0.14);color:inherit;" +
        "border-radius:8px;padding:4px 9px;font-size:11.5px;cursor:pointer;",
    });
    icsBtn.type = "button";
    icsBtn.addEventListener("click", () => {
      const ics = buildEventIcs(ev);
      downloadBlob(`event-${ev.id.slice(0, 8)}.ics`, new Blob([ics], { type: "text/calendar;charset=utf-8" }));
      toast("已导出标准 .ics 日历文件");
    });
    actionBtns.appendChild(icsBtn);

    if (opts.allowSaveToNotes) {
      const noteBtn = el("button", {
        text: "📝 存至 Notes",
        css:
          "border:1px solid rgba(129,140,248,0.4);background:rgba(129,140,248,0.14);color:inherit;" +
          "border-radius:8px;padding:4px 9px;font-size:11.5px;cursor:pointer;",
      });
      noteBtn.type = "button";
      noteBtn.addEventListener("click", () => {
        const md = buildEventMarkdown(ev, detail.attendees, detail.comments);
        saveMarkdownToNotes({
          title: `活动：${ev.title}`,
          body: md,
          tags: ["社区活动", ev.categoryLabel, ...ev.tags.slice(0, 3)],
        });
        toast("已将活动日程与讨论存入 Guandao Notes");
      });
      actionBtns.appendChild(noteBtn);
    }

    if (ev.isOwn) {
      const toggleCancelBtn = el("button", {
        text: ev.eventState === "cancelled" ? "恢复活动" : "取消活动",
        css:
          "border:1px solid rgba(251,191,36,0.45);background:rgba(251,191,36,0.14);color:inherit;" +
          "border-radius:8px;padding:4px 9px;font-size:11.5px;cursor:pointer;",
      });
      toggleCancelBtn.type = "button";
      toggleCancelBtn.addEventListener("click", async () => {
        try {
          await api.updateEvent(ev.id, {
            eventState: ev.eventState === "cancelled" ? "scheduled" : "cancelled",
          });
          toast(ev.eventState === "cancelled" ? "已恢复该活动" : "已取消该活动");
          notifyWidgets();
          await openDetail(ev.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "操作失败");
        }
      });

      const delBtn = el("button", {
        text: "删除",
        css:
          "border:1px solid rgba(248,113,113,0.45);background:rgba(248,113,113,0.15);color:#fca5a5;" +
          "border-radius:8px;padding:4px 9px;font-size:11.5px;cursor:pointer;",
      });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteEvent(ev.id);
          activeDetail = null;
          toast("已删除活动");
          notifyWidgets();
          await refresh();
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败");
        }
      });
      actionBtns.append(toggleCancelBtn, delBtn);
    }

    topBar.append(backBtn, actionBtns);

    const titleLine = el("div", { css: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" });
    titleLine.appendChild(
      el("span", {
        text: `${ev.lifecycleEmoji} ${ev.lifecycleLabel}`,
        css: `font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:${LIFECYCLE_COLOR[ev.lifecycle]}28;color:${LIFECYCLE_COLOR[ev.lifecycle]};`,
      }),
    );
    titleLine.appendChild(
      el("strong", { text: `${ev.categoryEmoji} ${ev.title}`, css: "font-size:15px;" }),
    );

    const meta = el("div", {
      css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px;font-size:12px;opacity:0.88;",
    });
    meta.appendChild(el("div", { text: `🕒 ${fmtDateRange(ev.startsAt, ev.endsAt)}` }));
    meta.appendChild(el("div", { text: `${ev.modeEmoji} ${ev.modeLabel} · ${ev.location || "线上"}` }));
    meta.appendChild(
      el("div", {
        text: `👥 ${ev.goingCount}${ev.capacity > 0 ? `/${ev.capacity}` : ""} 参加 · ⭐ ${ev.interestedCount} 感兴趣`,
      }),
    );
    meta.appendChild(el("div", { text: `👤 发起人：${ev.author.displayName}` }));

    const rsvpRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
    const goingBtn = el("button", {
      text: ev.myRsvp === "going" ? "✅ 已报名（点击取消）" : ev.isFull ? "名额已满" : "✅ 确认参加",
      css:
        `border:1px solid ${ev.myRsvp === "going" ? "rgba(52,211,153,0.7)" : "rgba(56,189,248,0.45)"};` +
        `background:${ev.myRsvp === "going" ? "rgba(52,211,153,0.22)" : "rgba(56,189,248,0.16)"};` +
        "color:inherit;border-radius:9px;padding:5px 11px;font-size:12px;font-weight:600;cursor:pointer;",
    });
    goingBtn.type = "button";
    goingBtn.disabled = ev.lifecycle === "cancelled" || ev.lifecycle === "ended" || (ev.isFull && ev.myRsvp !== "going");
    goingBtn.addEventListener("click", () => void handleRsvp(ev, ev.myRsvp === "going" ? "none" : "going"));

    const intBtn = el("button", {
      text: ev.myRsvp === "interested" ? "⭐ 已感兴趣（点击取消）" : "⭐ 感兴趣",
      css:
        `border:1px solid ${ev.myRsvp === "interested" ? "rgba(251,191,36,0.7)" : "rgba(255,255,255,0.16)"};` +
        `background:${ev.myRsvp === "interested" ? "rgba(251,191,36,0.2)" : "rgba(255,255,255,0.06)"};` +
        "color:inherit;border-radius:9px;padding:5px 11px;font-size:12px;cursor:pointer;",
    });
    intBtn.type = "button";
    intBtn.disabled = ev.lifecycle === "cancelled" || ev.lifecycle === "ended";
    intBtn.addEventListener("click", () =>
      void handleRsvp(ev, ev.myRsvp === "interested" ? "none" : "interested"),
    );
    rsvpRow.append(goingBtn, intBtn);

    if (ev.joinUrl) {
      const linkBtn = el("button", {
        text: "🔗 打开会议 / 活动链接",
        css:
          "border:1px solid rgba(167,139,250,0.45);background:rgba(167,139,250,0.16);color:inherit;" +
          "border-radius:9px;padding:5px 11px;font-size:12px;cursor:pointer;",
      });
      linkBtn.type = "button";
      linkBtn.addEventListener("click", () => openSafeHttps(ev.joinUrl, toast));
      rsvpRow.appendChild(linkBtn);
    }

    const descBox = el("div", {
      text: ev.description || ev.summary || "暂无详细说明。",
      css: "font-size:12.5px;line-height:1.65;white-space:pre-wrap;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);",
    });

    const attWrap = el("div", { css: "display:flex;flex-direction:column;gap:5px;" });
    attWrap.appendChild(
      el("div", {
        text: `报名成员 (${detail.attendees.length})`,
        css: "font-size:12px;font-weight:700;opacity:0.85;",
      }),
    );
    const attChips = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    if (detail.attendees.length === 0) {
      attChips.appendChild(el("span", { text: "还没有成员报名，快来抢占第一个席位！", css: "font-size:11.5px;opacity:0.65;" }));
    } else {
      for (const a of detail.attendees) {
        attChips.appendChild(
          el("span", {
            text: `${a.rsvpStatus === "going" ? "✅" : "⭐"} ${a.user.displayName}`,
            css: "font-size:11.5px;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.1);",
          }),
        );
      }
    }
    attWrap.appendChild(attChips);

    const comWrap = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
    comWrap.appendChild(
      el("div", {
        text: `公告与活动讨论 (${detail.comments.length})`,
        css: "font-size:12px;font-weight:700;opacity:0.85;",
      }),
    );
    for (const c of detail.comments) {
      const card = el("div", {
        css:
          `padding:7px 10px;border-radius:9px;border:1px solid ${c.isAnnouncement ? "rgba(251,191,36,0.45)" : "rgba(255,255,255,0.1)"};` +
          `background:${c.isAnnouncement ? "rgba(251,191,36,0.10)" : "rgba(255,255,255,0.04)"};` +
          "display:flex;justify-content:space-between;gap:8px;align-items:flex-start;",
      });
      const leftC = el("div", { css: "display:flex;flex-direction:column;gap:2px;" });
      leftC.appendChild(
        el("div", {
          text: `${c.isAnnouncement ? "📢 [组织者公告] " : ""}${c.author.displayName}`,
          css: "font-size:11.5px;font-weight:600;opacity:0.88;",
        }),
      );
      leftC.appendChild(el("div", { text: c.body, css: "font-size:12px;line-height:1.5;white-space:pre-wrap;" }));
      card.appendChild(leftC);
      if (c.isOwn || ev.isOwn) {
        const rm = el("button", {
          text: "删除",
          css: "border:0;background:none;color:#fca5a5;font-size:11px;cursor:pointer;flex-shrink:0;",
        });
        rm.type = "button";
        rm.addEventListener("click", async () => {
          try {
            await api.deleteEventComment(c.id);
            await openDetail(ev.id);
          } catch (err) {
            toast(err instanceof Error ? err.message : "删除失败");
          }
        });
        card.appendChild(rm);
      }
      comWrap.appendChild(card);
    }

    const formRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const cInput = el("input", {
      css:
        "flex:1;min-width:160px;border:1px solid rgba(255,255,255,0.15);border-radius:8px;" +
        "background:rgba(255,255,255,0.06);color:inherit;padding:6px 9px;font-size:12px;",
    });
    cInput.placeholder = "提问、讨论或补充会前准备…";
    cInput.maxLength = 600;

    let announceCb: HTMLInputElement | null = null;
    if (ev.isOwn) {
      const lbl = el("label", { css: "display:flex;align-items:center;gap:4px;font-size:11.5px;cursor:pointer;" });
      announceCb = document.createElement("input");
      announceCb.type = "checkbox";
      lbl.append(announceCb, document.createTextNode("置顶公告"));
      formRow.append(cInput, lbl);
    } else {
      formRow.appendChild(cInput);
    }

    const sendBtn = el("button", {
      text: "发送",
      css:
        "border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.2);color:inherit;" +
        "border-radius:8px;padding:6px 12px;font-size:12px;cursor:pointer;",
    });
    sendBtn.type = "button";
    sendBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        opts.onLoginRequired?.();
        toast("请先登录后留言");
        return;
      }
      const txt = cInput.value.trim();
      if (txt.length < 2) {
        toast("留言至少 2 个字");
        return;
      }
      sendBtn.disabled = true;
      try {
        await api.createEventComment(ev.id, {
          body: txt,
          isAnnouncement: Boolean(announceCb?.checked),
        });
        cInput.value = "";
        notifyWidgets();
        await openDetail(ev.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发送失败");
      } finally {
        sendBtn.disabled = false;
      }
    });
    formRow.appendChild(sendBtn);
    comWrap.appendChild(formRow);

    panel.append(topBar, titleLine, meta, rsvpRow, descBox, attWrap, comWrap);
    return panel;
  }

  function renderList(): HTMLElement {
    const list = el("div", { css: "display:flex;flex-direction:column;gap:8px;" });
    if (loading) {
      list.appendChild(el("div", { text: "正在加载社区活动日程…", css: "font-size:12px;opacity:0.7;padding:8px 0;" }));
      return list;
    }
    if (items.length === 0) {
      list.appendChild(
        el("div", {
          text: "当前筛选下暂无活动。点击右上角「＋ 发起活动」组织第一场共学、分享或黑客松吧！",
          css: "font-size:12px;opacity:0.72;padding:10px;border-radius:10px;background:rgba(255,255,255,0.04);",
        }),
      );
      return list;
    }

    for (const ev of items) {
      const card = el("div", {
        css:
          "border:1px solid rgba(255,255,255,0.11);border-radius:12px;padding:10px 12px;" +
          "background:rgba(15,23,42,0.26);display:flex;flex-direction:column;gap:6px;",
      });

      const top = el("div", { css: "display:flex;justify-content:space-between;align-items:flex-start;gap:8px;" });
      const titleBtn = el("button", {
        text: `${ev.categoryEmoji} ${ev.title}`,
        css:
          "border:0;background:none;color:inherit;font:inherit;font-size:13.5px;font-weight:700;" +
          "text-align:left;cursor:pointer;padding:0;",
      });
      titleBtn.type = "button";
      titleBtn.addEventListener("click", () => void openDetail(ev.id));

      const badge = el("span", {
        text: fmtCountdown(ev.startsAt, ev.endsAt, ev.lifecycle),
        css:
          `font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;flex-shrink:0;` +
          `background:${LIFECYCLE_COLOR[ev.lifecycle]}24;color:${LIFECYCLE_COLOR[ev.lifecycle]};`,
      });
      top.append(titleBtn, badge);

      const info = el("div", {
        text: `🕒 ${fmtDateRange(ev.startsAt, ev.endsAt)} · ${ev.modeEmoji} ${ev.location || ev.modeLabel}`,
        css: "font-size:11.5px;opacity:0.82;",
      });

      if (ev.summary) {
        card.append(top, info, el("div", { text: ev.summary, css: "font-size:12px;opacity:0.78;" }));
      } else {
        card.append(top, info);
      }

      const foot = el("div", {
        css: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px;",
      });
      const statsText = el("span", {
        text: `✅ ${ev.goingCount}${ev.capacity > 0 ? `/${ev.capacity}` : ""} 参加 · ⭐ ${ev.interestedCount} · 💬 ${ev.commentCount} · by ${ev.author.displayName}`,
        css: "font-size:11px;opacity:0.72;",
      });
      const btns = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;" });
      const quickGoing = el("button", {
        text: ev.myRsvp === "going" ? "✅ 已报名" : ev.isFull ? "已满" : "报名参加",
        css:
          `border:1px solid ${ev.myRsvp === "going" ? "rgba(52,211,153,0.65)" : "rgba(56,189,248,0.4)"};` +
          `background:${ev.myRsvp === "going" ? "rgba(52,211,153,0.2)" : "rgba(56,189,248,0.14)"};` +
          "color:inherit;border-radius:8px;padding:3px 8px;font-size:11px;cursor:pointer;",
      });
      quickGoing.type = "button";
      quickGoing.disabled = ev.lifecycle === "cancelled" || ev.lifecycle === "ended" || (ev.isFull && ev.myRsvp !== "going");
      quickGoing.addEventListener("click", () => void handleRsvp(ev, ev.myRsvp === "going" ? "none" : "going"));

      const detailBtn = el("button", {
        text: "详情 / .ics",
        css:
          "border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:inherit;" +
          "border-radius:8px;padding:3px 8px;font-size:11px;cursor:pointer;",
      });
      detailBtn.type = "button";
      detailBtn.addEventListener("click", () => void openDetail(ev.id));

      btns.append(quickGoing, detailBtn);
      foot.append(statsText, btns);
      card.appendChild(foot);
      list.appendChild(card);
    }

    if (total > items.length) {
      list.appendChild(
        el("div", {
          text: `已显示 ${items.length} / ${total} 场活动，可通过上方分类或搜索精准定位。`,
          css: "font-size:11px;opacity:0.65;text-align:center;",
        }),
      );
    }
    return list;
  }

  function render() {
    wrap.replaceChildren();
    wrap.appendChild(renderHeader());
    if (showComposer) wrap.appendChild(renderComposer());
    if (activeDetail) {
      wrap.appendChild(renderDetailView(activeDetail));
    } else {
      wrap.appendChild(renderFilters());
      wrap.appendChild(renderList());
    }
  }

  void refresh();
}
