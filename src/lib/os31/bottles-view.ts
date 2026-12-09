/**
 * Guandao OS 1.2 · 星光漂流瓶共享互动面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，无 innerHTML，支持：
 * - 捞一只随机漂流瓶（按主题筛选 / 换一只）
 * - 点亮星光 & 匿名/实名回信
 * - 扔一只新漂流瓶（5 种主题 + 匿名开关）
 * - 查看「我扔出的瓶子」与收到的回信（支持收回）
 */

import * as api from "../community/api";

export interface BottlesViewOptions {
  loggedIn: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
  compact?: boolean;
}

const TOPICS: Array<{ id: api.BottleTopicKey; emoji: string; label: string }> = [
  { id: "wish", emoji: "🌠", label: "许愿" },
  { id: "mood", emoji: "🌙", label: "心事" },
  { id: "idea", emoji: "💡", label: "灵感" },
  { id: "question", emoji: "❓", label: "提问" },
  { id: "blessing", emoji: "🍀", label: "祝福" },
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

function fmtTime(ts: number): string {
  try {
    const d = new Date(ts);
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${m}-${day} ${hh}:${mm}`;
  } catch {
    return "";
  }
}

export function mountDriftBottlesPanel(container: HTMLElement, opts: BottlesViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  let mode: "pick" | "throw" | "mine" = "pick";
  let filterTopic: api.BottleTopicKey | "" = "";
  let currentBottle: api.DriftBottleItem | null = null;
  let throwTopic: api.BottleTopicKey = "wish";
  let stats: api.DriftBottleStats | null = null;

  const wrap = el("div", { class: "gd-bottles-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(56,189,248,.10),rgba(129,140,248,.10));border:1px solid rgba(148,163,184,.22);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";

  const titleWrap = el("div");
  titleWrap.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🍾 星光漂流瓶");
  title.style.cssText = "font-size:14px;";
  const statBadge = el("span", undefined, "星海加载中…");
  statBadge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,.14);opacity:.85;";
  titleWrap.append(title, statBadge);

  const nav = el("div");
  nav.style.cssText = "display:inline-flex;gap:4px;";
  const pickBtn = el("button", { type: "button" }, "🌊 捞一个");
  const throwBtn = el("button", { type: "button" }, "✉️ 扔一个");
  const mineBtn = el("button", { type: "button" }, "📦 我的");

  const styleNavBtn = (btn: HTMLButtonElement, active: boolean) => {
    btn.style.cssText = active
      ? "padding:5px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
      : "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.05);color:inherit;font-size:12px;cursor:pointer;";
  };
  nav.append(pickBtn, throwBtn, mineBtn);
  head.append(titleWrap, nav);

  const body = el("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:10px;";

  wrap.append(head, body);
  container.append(wrap);

  const refreshStats = async () => {
    try {
      stats = await api.getBottleStats();
      statBadge.textContent = `星海 ${stats.totalBottles} 只瓶 · ${stats.totalReplies} 封回信`;
    } catch {
      statBadge.textContent = "星海已就绪";
    }
  };

  const renderBottleCard = (bottle: api.DriftBottleItem, allowReply: boolean, allowDelete: boolean): HTMLElement => {
    const card = el("div");
    card.style.cssText =
      "padding:12px;border-radius:14px;background:rgba(15,23,42,.38);border:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:8px;";

    const meta = el("div");
    meta.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;opacity:.85;";
    const leftMeta = el("span", undefined, `${bottle.topicEmoji} #${bottle.topicLabel} · ${bottle.author.displayName}`);
    const rightMeta = el("span", undefined, fmtTime(bottle.createdAt));
    meta.append(leftMeta, rightMeta);

    const content = el("div", undefined, bottle.content);
    content.style.cssText = "font-size:13.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;";

    const actions = el("div");
    actions.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";

    const starBtn = el(
      "button",
      { type: "button" },
      `${bottle.starredByMe ? "🌟" : "✨"} 点亮 ${bottle.starCount}`,
    );
    starBtn.style.cssText =
      "padding:4px 10px;border-radius:999px;border:1px solid rgba(251,191,36,.35);background:rgba(251,191,36,.12);color:inherit;font-size:12px;cursor:pointer;";
    starBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        toast("登录后即可点亮星光");
        opts.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleBottleStar(bottle.id);
        bottle.starredByMe = res.starredByMe;
        bottle.starCount = res.starCount;
        starBtn.textContent = `${bottle.starredByMe ? "🌟" : "✨"} 点亮 ${bottle.starCount}`;
      } catch (e) {
        toast((e as Error).message || "点亮失败");
      }
    });
    actions.append(starBtn);

    if (allowDelete) {
      const delBtn = el("button", { type: "button" }, "收回");
      delBtn.style.cssText =
        "padding:4px 10px;border-radius:999px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:inherit;font-size:12px;cursor:pointer;";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteDriftBottle(bottle.id);
          toast("已从星海收回这只漂流瓶");
          void refreshStats();
          void renderMine();
        } catch (e) {
          toast((e as Error).message || "收回失败");
        }
      });
      actions.append(delBtn);
    }

    card.append(meta, content, actions);

    // 回信列表
    const replyList = el("div");
    replyList.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    const renderReplies = () => {
      replyList.replaceChildren();
      for (const r of bottle.replies || []) {
        const rBox = el("div");
        rBox.style.cssText =
          "padding:7px 10px;border-radius:10px;background:rgba(255,255,255,.05);font-size:12px;line-height:1.5;";
        const rHead = el("div", undefined, `💌 ${r.author.displayName} · ${fmtTime(r.createdAt)}`);
        rHead.style.cssText = "opacity:.7;font-size:11px;margin-bottom:2px;";
        const rBody = el("div", undefined, r.content);
        rBox.append(rHead, rBody);
        replyList.append(rBox);
      }
    };
    renderReplies();
    if (bottle.replies?.length) card.append(replyList);

    if (allowReply) {
      const form = el("form");
      form.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:2px;";
      const input = el("input", {
        type: "text",
        placeholder: opts.loggedIn ? "写一句温暖的回信…" : "登录后即可写回信…",
        maxlength: "240",
      });
      input.style.cssText =
        "flex:1;min-width:150px;padding:6px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
      const anonLabel = el("label");
      anonLabel.style.cssText = "display:inline-flex;align-items:center;gap:4px;font-size:11px;opacity:.85;cursor:pointer;";
      const anonCheck = el("input", { type: "checkbox" });
      anonLabel.append(anonCheck, el("span", undefined, "匿名"));
      const sendBtn = el("button", { type: "submit" }, "回信");
      sendBtn.style.cssText =
        "padding:6px 12px;border-radius:9px;border:none;background:rgba(56,189,248,.22);color:inherit;font-size:12px;font-weight:700;cursor:pointer;";
      form.append(input, anonLabel, sendBtn);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!opts.loggedIn) {
          toast("登录后即可回复漂流瓶");
          opts.onLoginRequired?.();
          return;
        }
        const text = input.value.trim();
        if (text.length < 2) {
          toast("回信至少 2 个字");
          return;
        }
        sendBtn.disabled = true;
        try {
          const res = await api.replyDriftBottle(bottle.id, { content: text, anonymous: anonCheck.checked });
          bottle.replies = [...(bottle.replies || []), res.reply];
          bottle.replyCount += 1;
          input.value = "";
          if (!replyList.isConnected) card.insertBefore(replyList, form);
          renderReplies();
          toast("💌 回信已随星光送达！");
          void refreshStats();
        } catch (err) {
          toast((err as Error).message || "回信失败");
        } finally {
          sendBtn.disabled = false;
        }
      });
      card.append(form);
    }

    return card;
  };

  const renderPick = async () => {
    body.replaceChildren();
    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const allChip = el("button", { type: "button" }, "全部星海");
    allChip.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${filterTopic === "" ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${filterTopic === "" ? "rgba(56,189,248,.2)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
    allChip.addEventListener("click", () => {
      filterTopic = "";
      void renderPick();
    });
    filterRow.append(allChip);
    for (const t of TOPICS) {
      const chip = el("button", { type: "button" }, `${t.emoji} ${t.label}`);
      const active = filterTopic === t.id;
      chip.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,.25)"};background:${active ? "rgba(56,189,248,.2)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
      chip.addEventListener("click", () => {
        filterTopic = t.id;
        void renderPick();
      });
      filterRow.append(chip);
    }
    const nextBtn = el("button", { type: "button" }, "🔄 再捞一只");
    nextBtn.style.cssText =
      "margin-left:auto;padding:4px 10px;border-radius:9px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.14);color:inherit;font-size:12px;font-weight:600;cursor:pointer;";
    nextBtn.addEventListener("click", () => void renderPick());
    filterRow.append(nextBtn);

    const slot = el("div", undefined, "正在星海打捞漂流瓶…");
    slot.style.cssText = "font-size:12px;opacity:.8;";
    body.append(filterRow, slot);

    try {
      const res = await api.pickDriftBottle({
        exclude: currentBottle?.id || "",
        topic: filterTopic,
      });
      currentBottle = res.bottle;
      slot.replaceChildren();
      if (!currentBottle) {
        const empty = el("div", undefined, "这片星海暂时还很安静，不如先扔出第一只漂流瓶吧 ✨");
        empty.style.cssText = "padding:14px;text-align:center;opacity:.8;font-size:13px;";
        slot.append(empty);
      } else {
        slot.append(renderBottleCard(currentBottle, true, false));
      }
    } catch {
      slot.textContent = "暂时无法连接星海，请稍后再试";
    }
  };

  const renderThrow = () => {
    body.replaceChildren();
    const form = el("form");
    form.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const topicRow = el("div");
    topicRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const renderTopicPills = () => {
      topicRow.replaceChildren();
      for (const t of TOPICS) {
        const active = throwTopic === t.id;
        const b = el("button", { type: "button" }, `${t.emoji} ${t.label}`);
        b.style.cssText = `padding:4px 10px;border-radius:999px;border:1px solid ${active ? "#818cf8" : "rgba(148,163,184,.25)"};background:${active ? "rgba(129,140,248,.24)" : "transparent"};color:inherit;font-size:12px;cursor:pointer;`;
        b.addEventListener("click", () => {
          throwTopic = t.id;
          renderTopicPills();
        });
        topicRow.append(b);
      }
    };
    renderTopicPills();

    const textarea = el("textarea", {
      rows: opts.compact ? "3" : "4",
      maxlength: "280",
      placeholder: "写下一个愿望、一段心事、一条灵感或一个问题，投入星海等待有缘人捞起…",
    });
    textarea.style.cssText =
      "width:100%;box-sizing:border-box;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.5);color:inherit;font-size:13px;resize:vertical;";

    const foot = el("div");
    foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const anonLabel = el("label");
    anonLabel.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:12px;opacity:.88;cursor:pointer;";
    const anonCheck = el("input", { type: "checkbox" });
    anonLabel.append(anonCheck, el("span", undefined, "匿名投入星海"));

    const submitBtn = el("button", { type: "submit" }, "🚀 投入星海");
    submitBtn.style.cssText =
      "padding:7px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12.5px;font-weight:700;cursor:pointer;";
    foot.append(anonLabel, submitBtn);

    form.append(topicRow, textarea, foot);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!opts.loggedIn) {
        toast("登录后即可投入星光漂流瓶");
        opts.onLoginRequired?.();
        return;
      }
      const text = textarea.value.trim();
      if (text.length < 2) {
        toast("漂流瓶内容至少 2 个字");
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.throwDriftBottle({ topic: throwTopic, content: text, anonymous: anonCheck.checked });
        textarea.value = "";
        toast("🍾 你的漂流瓶已漂向星海！");
        window.dispatchEvent(
          new CustomEvent("guandao:island-toast", {
            detail: { title: "星光漂流瓶", body: "已投入星海，静候有缘人捞起 ✨", accent: "#38bdf8" },
          }),
        );
        void refreshStats();
        switchMode("mine");
      } catch (err) {
        toast((err as Error).message || "扔出失败");
      } finally {
        submitBtn.disabled = false;
      }
    });

    body.append(form);
  };

  const renderMine = async () => {
    body.replaceChildren();
    if (!opts.loggedIn) {
      const tip = el("div", undefined, "登录后可查看你扔出的漂流瓶和收到的回信");
      tip.style.cssText = "padding:12px;font-size:12.5px;opacity:.8;text-align:center;";
      body.append(tip);
      return;
    }
    const loading = el("div", undefined, "加载我的漂流瓶…");
    loading.style.cssText = "font-size:12px;opacity:.75;";
    body.append(loading);
    try {
      const res = await api.getMyDriftBottles();
      body.replaceChildren();
      if (!res.items.length) {
        const empty = el("div", undefined, "你还没有扔出过漂流瓶，点击「扔一个」试试看！");
        empty.style.cssText = "padding:12px;font-size:12.5px;opacity:.78;text-align:center;";
        body.append(empty);
        return;
      }
      for (const b of res.items) {
        body.append(renderBottleCard(b, false, true));
      }
    } catch {
      body.replaceChildren(el("div", undefined, "加载失败，请稍后重试"));
    }
  };

  const switchMode = (next: "pick" | "throw" | "mine") => {
    mode = next;
    styleNavBtn(pickBtn, mode === "pick");
    styleNavBtn(throwBtn, mode === "throw");
    styleNavBtn(mineBtn, mode === "mine");
    if (mode === "pick") void renderPick();
    else if (mode === "throw") renderThrow();
    else void renderMine();
  };

  pickBtn.addEventListener("click", () => switchMode("pick"));
  throwBtn.addEventListener("click", () => switchMode("throw"));
  mineBtn.addEventListener("click", () => switchMode("mine"));

  void refreshStats();
  switchMode("pick");
}
