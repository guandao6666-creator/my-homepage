/**
 * Guandao OS 1.4 · 时光胶囊共享互动面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML：
 * - 浏览星海公开胶囊（全部 / 已解封 / 封印中 / 我的胶囊）
 * - 未解封胶囊展示精确倒计时与「🔔 期待」按钮，正文由服务端严格锁定
 * - 已解封胶囊展示完整时空信件并支持「🌟 祝福」
 * - 封存新胶囊：自定义标题、正文、5 种心情、公开/私密、快速预设解封时间（1 天 / 7 天 / 30 天 / 1 年 / 自定义）
 */

import * as api from "../community/api";

export interface CapsulesViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const MOODS: Array<{ id: api.CapsuleMoodKey; emoji: string; label: string }> = [
  { id: "hope", emoji: "🌠", label: "期许" },
  { id: "memory", emoji: "📷", label: "留念" },
  { id: "dream", emoji: "🚀", label: "梦想" },
  { id: "gratitude", emoji: "🌿", label: "感恩" },
  { id: "secret", emoji: "🔐", label: "秘密" },
];

const UNLOCK_PRESETS: Array<{ label: string; ms: number }> = [
  { label: "10 分钟后", ms: 10 * 60 * 1000 },
  { label: "明天此时", ms: 24 * 60 * 60 * 1000 },
  { label: "7 天后", ms: 7 * 24 * 60 * 60 * 1000 },
  { label: "30 天后", ms: 30 * 24 * 60 * 60 * 1000 },
  { label: "一年后", ms: 365 * 24 * 60 * 60 * 1000 },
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

export function formatCountdown(ms: number): string {
  if (ms <= 0) return "已解封";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `还剩 ${days} 天 ${hours} 小时解封`;
  if (hours > 0) return `还剩 ${hours} 小时 ${mins} 分钟解封`;
  return `还剩 ${Math.max(1, mins)} 分钟解封`;
}

function fmtDate(ts: number): string {
  try {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}

export function mountTimeCapsulesPanel(container: HTMLElement, opts: CapsulesViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type CapsuleMode = "all" | "unlocked" | "sealed" | "mine" | "seal";
  let mode: CapsuleMode = "all";
  let selectedMood: api.CapsuleMoodKey = "hope";
  let selectedDelayMs = UNLOCK_PRESETS[2].ms; // 默认 7 天后

  const wrap = el("div", { class: "gd-capsules-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(129,140,248,.12),rgba(244,114,182,.09));border:1px solid rgba(148,163,184,.24);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🌌 时光胶囊");
  title.style.cssText = "font-size:14px;";
  const statBadge = el("span", undefined, "时空库连接中…");
  statBadge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(129,140,248,.18);opacity:.88;";
  titleBox.append(title, statBadge);

  const nav = el("div");
  nav.style.cssText = "display:inline-flex;gap:4px;flex-wrap:wrap;";
  const navSpecs: Array<{ id: CapsuleMode; label: string }> = [
    { id: "all", label: "全部" },
    { id: "unlocked", label: "✨ 已解封" },
    { id: "sealed", label: "⏳ 封印中" },
    { id: "mine", label: "📦 我的" },
    { id: "seal", label: "✉️ 封存新胶囊" },
  ];
  const navBtns = new Map<CapsuleMode, HTMLButtonElement>();
  const styleNav = () => {
    for (const s of navSpecs) {
      const b = navBtns.get(s.id);
      if (!b) continue;
      const active = mode === s.id;
      b.style.cssText = active
        ? "padding:4px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#818cf8,#f472b6);color:#0f172a;font-size:11.5px;font-weight:700;cursor:pointer;"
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
      const st = await api.getCapsuleStats();
      statBadge.textContent = `已解封 ${st.unlockedCount} · 封印中 ${st.sealedCount}`;
    } catch {
      statBadge.textContent = "时空库已就绪";
    }
  };

  const renderCard = (item: api.TimeCapsuleItem): HTMLElement => {
    const card = el("div");
    card.style.cssText =
      "padding:11px 12px;border-radius:14px;background:rgba(15,23,42,.42);border:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:6px;";

    const top = el("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const heading = el(
      "strong",
      undefined,
      `${item.moodEmoji} ${item.title}${item.visibility === "private" ? " · 🔒私密" : ""}`,
    );
    heading.style.cssText = "font-size:13.5px;";
    const statusPill = el(
      "span",
      undefined,
      item.locked ? `⏳ ${formatCountdown(item.remainingMs)}` : `✨ 已于 ${fmtDate(item.unlockAt)} 解封`,
    );
    statusPill.style.cssText = `font-size:11px;padding:2px 8px;border-radius:999px;background:${item.locked ? "rgba(251,191,36,.16)" : "rgba(52,211,153,.16)"};`;
    top.append(heading, statusPill);

    const content = el(
      "div",
      undefined,
      item.locked
        ? `🔐 时空锁生效中：正文将在 ${fmtDate(item.unlockAt)} 自动解封，目前无法提前剧透。`
        : item.content || "",
    );
    content.style.cssText = item.locked
      ? "font-size:12px;opacity:.75;font-style:italic;"
      : "font-size:13px;line-height:1.6;white-space:pre-wrap;word-break:break-word;";

    const foot = el("div");
    foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;opacity:.85;";
    const author = el("span", undefined, `封存者：${item.author.displayName}`);
    const acts = el("div");
    acts.style.cssText = "display:inline-flex;gap:6px;";

    const cheerBtn = el(
      "button",
      { type: "button" },
      `${item.cheeredByMe ? "🌟" : item.locked ? "🔔" : "✨"} ${item.locked ? "期待" : "祝福"} ${item.cheerCount}`,
    );
    cheerBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(129,140,248,.35);background:rgba(129,140,248,.14);color:inherit;font-size:11.5px;cursor:pointer;";
    cheerBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        toast("登录后即可为时光胶囊送上期待与祝福");
        opts.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleCapsuleCheer(item.id);
        item.cheeredByMe = res.cheeredByMe;
        item.cheerCount = res.cheerCount;
        cheerBtn.textContent = `${item.cheeredByMe ? "🌟" : item.locked ? "🔔" : "✨"} ${item.locked ? "期待" : "祝福"} ${item.cheerCount}`;
      } catch (e) {
        toast((e as Error).message || "操作失败");
      }
    });
    acts.append(cheerBtn);

    if (item.isOwn) {
      const delBtn = el("button", { type: "button" }, "销毁");
      delBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:inherit;font-size:11.5px;cursor:pointer;";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteTimeCapsule(item.id);
          toast("已销毁这枚时光胶囊");
          void refreshStats();
          void renderList(mode === "seal" ? "mine" : mode);
        } catch (e) {
          toast((e as Error).message || "销毁失败");
        }
      });
      acts.append(delBtn);
    }

    foot.append(author, acts);
    card.append(top, content, foot);
    return card;
  };

  const renderList = async (filter: "all" | "unlocked" | "sealed" | "mine") => {
    body.replaceChildren();
    if (filter === "mine" && !opts.loggedIn) {
      const tip = el("div", undefined, "登录后可查看你封存的公开与私密时光胶囊");
      tip.style.cssText = "padding:12px;text-align:center;font-size:12.5px;opacity:.8;";
      body.append(tip);
      return;
    }
    body.append(el("div", undefined, "正在读取时空胶囊库…"));
    try {
      const res = await api.listTimeCapsules(filter);
      body.replaceChildren();
      if (!res.items.length) {
        const empty = el(
          "div",
          undefined,
          filter === "unlocked"
            ? "还没有到达解封时间的胶囊，去看看「封印中」或封存一枚新的吧 ✨"
            : "这里还没有时光胶囊，点击「封存新胶囊」给未来写一封信吧 🌌",
        );
        empty.style.cssText = "padding:12px;text-align:center;font-size:12.5px;opacity:.8;";
        body.append(empty);
        return;
      }
      for (const item of res.items) body.append(renderCard(item));
    } catch {
      body.replaceChildren(el("div", undefined, "加载时光胶囊失败，请稍后重试"));
    }
  };

  const renderSealForm = () => {
    body.replaceChildren();
    const form = el("form");
    form.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const moodRow = el("div");
    moodRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const renderMoods = () => {
      moodRow.replaceChildren();
      for (const m of MOODS) {
        const active = selectedMood === m.id;
        const b = el("button", { type: "button" }, `${m.emoji} ${m.label}`);
        b.style.cssText = `padding:4px 9px;border-radius:999px;border:1px solid ${active ? "#f472b6" : "rgba(148,163,184,.25)"};background:${active ? "rgba(244,114,182,.22)" : "transparent"};color:inherit;font-size:11.5px;cursor:pointer;`;
        b.addEventListener("click", () => {
          selectedMood = m.id;
          renderMoods();
        });
        moodRow.append(b);
      }
    };
    renderMoods();

    const titleInput = el("input", { type: "text", maxlength: "60", placeholder: "胶囊标题（例如：写给明年夏天的自己）", required: "true" });
    titleInput.style.cssText =
      "padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:inherit;font-size:12.5px;";

    const contentInput = el("textarea", {
      rows: opts.compact ? "3" : "4",
      maxlength: "800",
      placeholder: "写下想封存的信件正文（到达解封时间前将被时空锁严格加密隐藏）…",
      required: "true",
    });
    contentInput.style.cssText =
      "padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:inherit;font-size:12.5px;resize:vertical;";

    const delayRow = el("div");
    delayRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;align-items:center;";
    delayRow.append(el("span", undefined, "解封时间："));
    const renderDelays = () => {
      while (delayRow.children.length > 1) delayRow.lastChild?.remove();
      for (const p of UNLOCK_PRESETS) {
        const active = selectedDelayMs === p.ms;
        const b = el("button", { type: "button" }, p.label);
        b.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${active ? "rgba(56,189,248,.22)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
        b.addEventListener("click", () => {
          selectedDelayMs = p.ms;
          renderDelays();
        });
        delayRow.append(b);
      }
    };
    renderDelays();

    const foot = el("div");
    foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const visSel = el("select");
    visSel.style.cssText =
      "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
    visSel.append(el("option", { value: "public" }, "公开胶囊（解封后社区共赏）"));
    visSel.append(el("option", { value: "private" }, "私密胶囊（仅自己可见）"));

    const submitBtn = el("button", { type: "submit" }, "🚀 立即封存");
    submitBtn.style.cssText =
      "padding:7px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#818cf8,#f472b6);color:#0f172a;font-size:12.5px;font-weight:700;cursor:pointer;";
    foot.append(visSel, submitBtn);

    form.append(moodRow, titleInput, contentInput, delayRow, foot);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!opts.loggedIn) {
        toast("登录后即可封存时光胶囊");
        opts.onLoginRequired?.();
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.createTimeCapsule({
          title: titleInput.value.trim(),
          content: contentInput.value.trim(),
          mood: selectedMood,
          visibility: visSel.value === "private" ? "private" : "public",
          unlockAt: Date.now() + selectedDelayMs,
        });
        toast("🌌 时光胶囊已成功封存！");
        window.dispatchEvent(
          new CustomEvent("guandao:island-toast", {
            detail: { title: "时光胶囊已封存", body: `「${titleInput.value.trim()}」静待未来解封 ✨`, accent: "#818cf8" },
          }),
        );
        window.dispatchEvent(new CustomEvent("guandao:capsules-updated"));
        void refreshStats();
        switchMode("mine");
      } catch (err) {
        toast((err as Error).message || "封存失败");
      } finally {
        submitBtn.disabled = false;
      }
    });
    body.append(form);
  };

  const switchMode = (next: CapsuleMode) => {
    mode = next;
    styleNav();
    if (mode === "seal") renderSealForm();
    else void renderList(mode);
  };

  void refreshStats();
  switchMode("all");
}
