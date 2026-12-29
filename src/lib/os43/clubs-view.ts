/**
 * Guandao OS 1.14 · 社区共读与书影音评（Community Book & Media Club）共享纯 DOM 视图
 *
 * 桌面社交中心（social-views.ts）与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 5 大媒介（书籍 / 影视 / 课程 / 播客 / 游戏）+ 3 种阅读进度状态筛选与排序
 *   - 1~5 星评分、一键「📖 同好共鸣」、防剧透折叠书评、金句摘录与进度打卡
 *   - 支持一键将完整书影音卡片与金句/书评整理为 Markdown 存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type ClubsPanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const MEDIA_TYPES: Array<{ key: api.ClubMediaTypeKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "book", emoji: "📚", label: "书籍" },
  { key: "film", emoji: "🎬", label: "影视" },
  { key: "course", emoji: "🎓", label: "课程" },
  { key: "podcast", emoji: "🎧", label: "播客" },
  { key: "game", emoji: "🎮", label: "游戏" },
];

const PROGRESS_STATES: Array<{ key: api.ClubProgressKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "🧭", label: "全部状态" },
  { key: "reading", emoji: "📖", label: "在读/在看" },
  { key: "finished", emoji: "✅", label: "已看完" },
  { key: "wishlist", emoji: "🔖", label: "想读/想看" },
];

const NOTE_KINDS: Array<{ key: api.ClubNoteKindKey; emoji: string; label: string }> = [
  { key: "review", emoji: "📝", label: "读后感/短评" },
  { key: "quote", emoji: "✨", label: "金句摘录" },
  { key: "progress", emoji: "📌", label: "共读进度" },
];

const PROGRESS_COLOR: Record<api.ClubProgressKey, string> = {
  reading: "#38bdf8",
  finished: "#34d399",
  wishlist: "#c084fc",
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

function renderStars(rating: number): string {
  const n = Math.max(1, Math.min(5, Math.round(rating || 5)));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function openSafeHttps(url: string, toast: (m: string) => void): void {
  if (!url || !url.startsWith("https://")) {
    toast("仅支持打开安全的 https:// 链接");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function buildClubMarkdown(entry: api.CommunityClubEntry, notes: api.ClubNoteItem[]): string {
  const lines: string[] = [
    `# ${entry.mediaEmoji} ${entry.title}`,
    "",
    `- **媒介**：${entry.mediaLabel}${entry.creatorName ? ` · 作者/创作者：${entry.creatorName}` : ""}${entry.releaseYear ? `（${entry.releaseYear}）` : ""}`,
    `- **评分**：${renderStars(entry.rating)} (${entry.rating}/5)`,
    `- **状态**：${entry.progressEmoji} ${entry.progressLabel}`,
    `- **推荐人**：${entry.author.displayName} · 共鸣 ${entry.endorseCount} · 笔记 ${entry.noteCount}`,
  ];
  if (entry.tags.length) lines.push(`- **标签**：${entry.tags.map((t) => `#${t}`).join(" ")}`);
  if (entry.refUrl) lines.push(`- **参考链接**：${entry.refUrl}`);
  lines.push("", "## 推荐语 / 简评", "", entry.summary);
  if (notes.length) {
    lines.push("", "## 共读书评与金句摘录", "");
    for (const n of notes) {
      const pct = n.kind === "progress" && n.progressPct > 0 ? ` [${n.progressPct}%]` : "";
      const tag = n.spoiler ? " [含剧透]" : "";
      lines.push(`### ${n.kindEmoji} ${n.kindLabel}${pct}${tag} · ${n.author.displayName} (${fmtTime(n.createdAt)})`);
      lines.push("", n.kind === "quote" ? `> ${n.body}` : n.body, "");
    }
  }
  return lines.join("\n");
}

export function mountClubsPanel(host: HTMLElement, options: ClubsPanelOptions): void {
  const toast = options.onToast || (() => {});
  const compact = Boolean(options.compact);

  let expanded = false;
  let mediaFilter: api.ClubMediaTypeKey | "all" = "all";
  let progressFilter: api.ClubProgressKey | "all" = "all";
  let sortMode: "recent" | "top" | "discussed" = "recent";
  let mineOnly = false;
  let searchQ = "";
  let loading = false;
  let busy = false;
  let showComposer = false;

  let stats: api.ClubStats | null = null;
  let items: api.CommunityClubEntry[] = [];
  let selectedId: string | null = null;
  let detailEntry: api.CommunityClubEntry | null = null;
  let detailNotes: api.ClubNoteItem[] = [];
  const revealedSpoilers = new Set<string>();

  const cardCss =
    "border-radius:14px;border:1px solid rgba(255,255,255,0.12);" +
    "background:linear-gradient(135deg,rgba(192,132,252,0.10),rgba(56,189,248,0.08));" +
    `padding:${compact ? "11px" : "13px 15px"};backdrop-filter:blur(14px);`;

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(192,132,252,0.65)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(192,132,252,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:4px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.16);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:6px 9px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function notifyUpdated() {
    window.dispatchEvent(new CustomEvent("guandao:clubs-updated"));
  }

  async function refreshAll() {
    loading = true;
    render();
    try {
      const [s, list] = await Promise.all([
        api.getClubStats(),
        api.listClubEntries({
          mediaType: mediaFilter,
          progress: progressFilter,
          sort: sortMode,
          q: searchQ,
          mine: mineOnly,
        }),
      ]);
      stats = s;
      items = list.items || [];
    } catch (err) {
      toast((err as Error)?.message || "加载书影音共读失败");
    } finally {
      loading = false;
      render();
    }
  }

  async function loadDetail(id: string) {
    selectedId = id;
    busy = true;
    render();
    try {
      const res = await api.getClubEntryDetail(id);
      detailEntry = res.entry;
      detailNotes = res.notes || [];
    } catch (err) {
      toast((err as Error)?.message || "加载详情失败");
      selectedId = null;
      detailEntry = null;
      detailNotes = [];
    } finally {
      busy = false;
      render();
    }
  }

  async function handleEndorse(entry: api.CommunityClubEntry) {
    if (!options.loggedIn) {
      options.onLoginRequired?.();
      toast("请先登录后点亮共鸣");
      return;
    }
    if (busy) return;
    busy = true;
    try {
      const res = await api.toggleClubEndorse(entry.id);
      entry.endorsed = res.endorsed;
      entry.endorseCount = res.endorseCount;
      if (detailEntry && detailEntry.id === entry.id) {
        detailEntry.endorsed = res.endorsed;
        detailEntry.endorseCount = res.endorseCount;
      }
      toast(res.endorsed ? "已点亮同好共鸣 📖" : "已取消共鸣");
      notifyUpdated();
      render();
    } catch (err) {
      toast((err as Error)?.message || "操作失败");
    } finally {
      busy = false;
    }
  }

  function renderComposer(): HTMLElement {
    const form = el("form", {
      css: "margin-top:10px;padding:11px;border-radius:11px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.22);display:flex;flex-direction:column;gap:8px;",
    });

    const row1 = el("div", { css: "display:grid;grid-template-columns:1fr 120px 110px;gap:7px;" });
    const titleInp = el("input", { css: inputCss });
    titleInp.placeholder = "书名 / 影片 / 课程 / 播客 / 游戏名（必填）";
    titleInp.maxLength = 100;

    const mediaSel = el("select", { css: inputCss });
    for (const m of MEDIA_TYPES.filter((x) => x.key !== "all")) {
      const opt = el("option", { text: `${m.emoji} ${m.label}` });
      opt.value = m.key;
      mediaSel.appendChild(opt);
    }

    const progSel = el("select", { css: inputCss });
    for (const p of PROGRESS_STATES.filter((x) => x.key !== "all")) {
      const opt = el("option", { text: `${p.emoji} ${p.label}` });
      opt.value = p.key;
      progSel.appendChild(opt);
    }
    row1.append(titleInp, mediaSel, progSel);

    const row2 = el("div", { css: "display:grid;grid-template-columns:1fr 90px 110px;gap:7px;" });
    const creatorInp = el("input", { css: inputCss });
    creatorInp.placeholder = "作者 / 导演 / 讲师 / 制作团队（可选）";
    creatorInp.maxLength = 60;

    const yearInp = el("input", { css: inputCss });
    yearInp.type = "number";
    yearInp.min = "1800";
    yearInp.max = "2100";
    yearInp.placeholder = "年份";

    const ratingSel = el("select", { css: inputCss });
    for (const r of [5, 4, 3, 2, 1]) {
      const opt = el("option", { text: `${"★".repeat(r)} (${r}分)` });
      opt.value = String(r);
      ratingSel.appendChild(opt);
    }
    row2.append(creatorInp, yearInp, ratingSel);

    const summaryTa = el("textarea", { css: `${inputCss}min-height:62px;resize:vertical;` });
    summaryTa.placeholder = "写几句推荐语、看点或初步感受（6~600字）...";
    summaryTa.maxLength = 600;

    const row3 = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:7px;" });
    const tagsInp = el("input", { css: inputCss });
    tagsInp.placeholder = "标签（逗号分隔，如 科幻, 硬核, 必读）";
    const urlInp = el("input", { css: inputCss });
    urlInp.placeholder = "https:// 豆瓣/官网/课程页链接（可选）";
    row3.append(tagsInp, urlInp);

    const actions = el("div", { css: "display:flex;justify-content:flex-end;gap:8px;" });
    const cancelBtn = el("button", { text: "取消", css: btnCss(false) });
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      showComposer = false;
      render();
    });
    const submitBtn = el("button", { text: "发布到共读广场", css: btnCss(true) });
    submitBtn.type = "submit";
    actions.append(cancelBtn, submitBtn);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      const title = titleInp.value.trim();
      const summary = summaryTa.value.trim();
      if (title.length < 2) return toast("标题至少 2 个字");
      if (summary.length < 6) return toast("简评至少 6 个字");
      busy = true;
      submitBtn.disabled = true;
      try {
        await api.createClubEntry({
          title,
          creatorName: creatorInp.value.trim(),
          mediaType: mediaSel.value as api.ClubMediaTypeKey,
          progressState: progSel.value as api.ClubProgressKey,
          rating: Number(ratingSel.value || 5),
          releaseYear: yearInp.value ? Number(yearInp.value) : undefined,
          summary,
          tags: tagsInp.value.trim(),
          refUrl: urlInp.value.trim(),
        });
        showComposer = false;
        toast("已发布至书影音共读广场 📚");
        notifyUpdated();
        await refreshAll();
      } catch (err) {
        toast((err as Error)?.message || "发布失败");
      } finally {
        busy = false;
        submitBtn.disabled = false;
      }
    });

    form.append(row1, row2, summaryTa, row3, actions);
    return form;
  }

  function renderDetailView(entry: api.CommunityClubEntry): HTMLElement {
    const box = el("div", {
      css: "margin-top:10px;padding:12px;border-radius:12px;border:1px solid rgba(192,132,252,0.35);background:rgba(0,0,0,0.24);display:flex;flex-direction:column;gap:10px;",
    });

    const topBar = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" });
    const backBtn = el("button", { text: "← 返回书影音列表", css: btnCss(false) });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      selectedId = null;
      detailEntry = null;
      detailNotes = [];
      render();
    });

    const toolGroup = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const endorseBtn = el("button", {
      text: `${entry.endorsed ? "📖 已共鸣" : "📖 同好共鸣"} (${entry.endorseCount})`,
      css: btnCss(entry.endorsed),
    });
    endorseBtn.type = "button";
    endorseBtn.addEventListener("click", () => void handleEndorse(entry));
    toolGroup.appendChild(endorseBtn);

    if (options.allowSaveToNotes !== false) {
      const saveBtn = el("button", { text: "📝 书摘存 Notes", css: btnCss(false) });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        const md = buildClubMarkdown(entry, detailNotes);
        saveMarkdownToNotes({
          title: `共读书摘 · ${entry.title}`,
          body: md,
          tags: ["书影音", entry.mediaLabel, ...entry.tags.slice(0, 3)],
        });
        toast("已保存书影音书摘到 Guandao Notes");
      });
      toolGroup.appendChild(saveBtn);
    }

    if (entry.refUrl) {
      const linkBtn = el("button", { text: "🔗 原页链接", css: btnCss(false) });
      linkBtn.type = "button";
      linkBtn.addEventListener("click", () => openSafeHttps(entry.refUrl, toast));
      toolGroup.appendChild(linkBtn);
    }

    if (entry.canManage) {
      const delBtn = el("button", { text: "删除", css: `${btnCss(false)}color:#fca5a5;` });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        try {
          await api.deleteClubEntry(entry.id);
          toast("已删除该书影音条目");
          selectedId = null;
          detailEntry = null;
          notifyUpdated();
          await refreshAll();
        } catch (err) {
          toast((err as Error)?.message || "删除失败");
        } finally {
          busy = false;
        }
      });
      toolGroup.appendChild(delBtn);
    }

    topBar.append(backBtn, toolGroup);
    box.appendChild(topBar);

    const head = el("div", { css: "display:flex;flex-direction:column;gap:4px;" });
    const titleEl = el("div", {
      text: `${entry.mediaEmoji} ${entry.title}`,
      css: "font-size:16px;font-weight:700;",
    });
    const metaEl = el("div", {
      text:
        `${entry.mediaLabel}` +
        (entry.creatorName ? ` · ${entry.creatorName}` : "") +
        (entry.releaseYear ? ` (${entry.releaseYear})` : "") +
        ` · ${renderStars(entry.rating)} · ${entry.progressEmoji} ${entry.progressLabel} · 分享者 ${entry.author.displayName}`,
      css: "font-size:12px;opacity:0.8;",
    });
    const summaryEl = el("div", {
      text: entry.summary,
      css: "font-size:13px;line-height:1.65;white-space:pre-wrap;margin-top:4px;",
    });
    head.append(titleEl, metaEl, summaryEl);

    if (entry.tags.length) {
      const tagRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;" });
      for (const t of entry.tags) {
        tagRow.appendChild(
          el("span", {
            text: `#${t}`,
            css: "font-size:11px;padding:2px 7px;border-radius:999px;background:rgba(192,132,252,0.16);border:1px solid rgba(192,132,252,0.35);",
          }),
        );
      }
      head.appendChild(tagRow);
    }
    box.appendChild(head);

    // 作者快捷切换进度状态
    if (entry.canManage) {
      const progRow = el("div", { css: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;" });
      progRow.appendChild(el("span", { text: "更新阅读/观看进度：", css: "opacity:0.75;" }));
      for (const p of PROGRESS_STATES.filter((x) => x.key !== "all")) {
        const b = el("button", {
          text: `${p.emoji} ${p.label}`,
          css: btnCss(entry.progressState === p.key),
        });
        b.type = "button";
        b.addEventListener("click", async () => {
          if (busy || entry.progressState === p.key) return;
          busy = true;
          try {
            const res = await api.updateClubEntry(entry.id, {
              progressState: p.key as api.ClubProgressKey,
            });
            detailEntry = res.entry;
            const idx = items.findIndex((i) => i.id === entry.id);
            if (idx >= 0) items[idx] = res.entry;
            toast(`已更新为「${p.label}」`);
            notifyUpdated();
            render();
          } catch (err) {
            toast((err as Error)?.message || "更新失败");
          } finally {
            busy = false;
          }
        });
        progRow.appendChild(b);
      }
      box.appendChild(progRow);
    }

    // 笔记与金句列表
    const notesSec = el("div", { css: "display:flex;flex-direction:column;gap:7px;" });
    notesSec.appendChild(
      el("div", {
        text: `📝 共读书评与金句摘录 (${detailNotes.length})`,
        css: "font-size:12px;font-weight:700;opacity:0.9;",
      }),
    );

    if (!detailNotes.length) {
      notesSec.appendChild(
        el("div", {
          text: "还没有人留下书评或金句摘录，写下你的第一条共读笔记吧。",
          css: "font-size:12px;opacity:0.65;padding:6px 0;",
        }),
      );
    } else {
      for (const n of detailNotes) {
        const nCard = el("div", {
          css: "padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:4px;",
        });
        const nHead = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;opacity:0.8;" });
        const pctTag = n.kind === "progress" && n.progressPct > 0 ? ` · 进度 ${n.progressPct}%` : "";
        nHead.appendChild(
          el("span", {
            text: `${n.kindEmoji} ${n.kindLabel}${pctTag} · ${n.author.displayName} · ${fmtTime(n.createdAt)}`,
          }),
        );
        if (n.canDelete) {
          const rm = el("button", { text: "删除", css: "border:none;background:transparent;color:#fca5a5;cursor:pointer;font-size:11px;" });
          rm.type = "button";
          rm.addEventListener("click", async () => {
            if (busy) return;
            busy = true;
            try {
              const res = await api.deleteClubNote(n.id);
              detailNotes = detailNotes.filter((x) => x.id !== n.id);
              if (detailEntry) detailEntry.noteCount = res.noteCount;
              toast("已删除笔记");
              notifyUpdated();
              render();
            } catch (err) {
              toast((err as Error)?.message || "删除失败");
            } finally {
              busy = false;
            }
          });
          nHead.appendChild(rm);
        }
        nCard.appendChild(nHead);

        if (n.spoiler && !revealedSpoilers.has(n.id)) {
          const spBtn = el("button", {
            text: "⚠️ 含剧透内容 · 点击展开查看",
            css: `${btnCss(false)}align-self:flex-start;color:#fde68a;border-color:rgba(251,191,36,0.45);`,
          });
          spBtn.type = "button";
          spBtn.addEventListener("click", () => {
            revealedSpoilers.add(n.id);
            render();
          });
          nCard.appendChild(spBtn);
        } else {
          nCard.appendChild(
            el("div", {
              text: n.kind === "quote" ? `“${n.body}”` : n.body,
              css:
                n.kind === "quote"
                  ? "font-size:12.5px;line-height:1.65;border-left:3px solid rgba(192,132,252,0.7);padding-left:9px;font-style:italic;white-space:pre-wrap;"
                  : "font-size:12.5px;line-height:1.6;white-space:pre-wrap;",
            }),
          );
        }
        notesSec.appendChild(nCard);
      }
    }
    box.appendChild(notesSec);

    // 发表新笔记
    const noteForm = el("form", { css: "display:flex;flex-direction:column;gap:6px;margin-top:2px;" });
    const noteRow = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
    const kindSel = el("select", { css: inputCss });
    for (const k of NOTE_KINDS) {
      const opt = el("option", { text: `${k.emoji} ${k.label}` });
      opt.value = k.key;
      kindSel.appendChild(opt);
    }
    const pctInp = el("input", { css: `${inputCss}width:92px;` });
    pctInp.type = "number";
    pctInp.min = "0";
    pctInp.max = "100";
    pctInp.placeholder = "进度 %";

    const spLabel = el("label", { css: "display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;" });
    const spChk = el("input");
    spChk.type = "checkbox";
    spLabel.append(spChk, el("span", { text: "标记剧透" }));
    noteRow.append(kindSel, pctInp, spLabel);

    const noteTa = el("textarea", { css: `${inputCss}min-height:54px;resize:vertical;` });
    noteTa.placeholder = options.loggedIn
      ? "写下你的读后感、触动你的金句或当前共读进度..."
      : "登录后可发表书评、金句摘录与共读进度";
    noteTa.maxLength = 800;

    const noteSubmit = el("button", { text: "发表笔记", css: `${btnCss(true)}align-self:flex-end;` });
    noteSubmit.type = "submit";

    noteForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        toast("请先登录后发表书评");
        return;
      }
      const txt = noteTa.value.trim();
      if (txt.length < 2) return toast("内容至少 2 个字");
      if (busy) return;
      busy = true;
      noteSubmit.disabled = true;
      try {
        const res = await api.createClubNote(entry.id, {
          kind: kindSel.value as api.ClubNoteKindKey,
          progressPct: pctInp.value ? Number(pctInp.value) : 0,
          spoiler: spChk.checked,
          body: txt,
        });
        detailNotes = [...detailNotes, res.note];
        if (detailEntry) detailEntry.noteCount = res.noteCount;
        toast("已发表共读笔记 ✨");
        notifyUpdated();
        render();
      } catch (err) {
        toast((err as Error)?.message || "发表失败");
      } finally {
        busy = false;
        noteSubmit.disabled = false;
      }
    });

    noteForm.append(noteRow, noteTa, noteSubmit);
    box.appendChild(noteForm);

    return box;
  }

  function render() {
    host.replaceChildren();
    const wrap = el("section", { css: cardCss });

    const header = el("div", {
      css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;",
    });
    const left = el("div", { css: "display:flex;flex-direction:column;gap:2px;" });
    left.appendChild(
      el("div", {
        text: "📖 社区共读与书影音评（Book & Media Club）",
        css: "font-size:13.5px;font-weight:700;",
      }),
    );
    const statLine = stats
      ? `收录 ${stats.totalEntries} 部 · 在读/在看 ${stats.readingCount} · 书评金句 ${stats.totalNotes}` +
        (stats.topPick ? ` · 热门：${stats.topPick.mediaEmoji}《${stats.topPick.title}》` : "")
      : "分享在读好书、宝藏影视、公开课、播客与游戏，支持防剧透书评与金句摘录存 Notes";
    left.appendChild(el("div", { text: statLine, css: "font-size:11.5px;opacity:0.78;" }));

    const right = el("div", { css: "display:flex;gap:6px;align-items:center;" });
    const toggleBtn = el("button", {
      text: expanded ? "收起共读广场" : "展开书影音广场",
      css: btnCss(expanded),
    });
    toggleBtn.type = "button";
    toggleBtn.addEventListener("click", () => {
      expanded = !expanded;
      if (expanded && !stats) {
        void refreshAll();
      } else {
        render();
      }
    });
    right.appendChild(toggleBtn);
    header.append(left, right);
    wrap.appendChild(header);

    if (!expanded) {
      host.appendChild(wrap);
      return;
    }

    // 筛选工具条
    const toolbar = el("div", {
      css: "margin-top:10px;display:flex;flex-direction:column;gap:7px;",
    });

    const mediaRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
    for (const m of MEDIA_TYPES) {
      const b = el("button", {
        text: `${m.emoji} ${m.label}`,
        css: btnCss(mediaFilter === m.key),
      });
      b.type = "button";
      b.addEventListener("click", () => {
        mediaFilter = m.key;
        selectedId = null;
        void refreshAll();
      });
      mediaRow.appendChild(b);
    }

    const addBtn = el("button", {
      text: showComposer ? "收起发布" : "+ 分享书影音",
      css: `${btnCss(showComposer)}margin-left:auto;`,
    });
    addBtn.type = "button";
    addBtn.addEventListener("click", () => {
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        toast("请先登录后分享书影音");
        return;
      }
      showComposer = !showComposer;
      render();
    });
    mediaRow.appendChild(addBtn);
    toolbar.appendChild(mediaRow);

    const subRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const progSel = el("select", { css: inputCss });
    for (const p of PROGRESS_STATES) {
      const opt = el("option", { text: `${p.emoji} ${p.label}` });
      opt.value = p.key;
      if (progressFilter === p.key) opt.selected = true;
      progSel.appendChild(opt);
    }
    progSel.addEventListener("change", () => {
      progressFilter = progSel.value as api.ClubProgressKey | "all";
      void refreshAll();
    });

    const sortSel = el("select", { css: inputCss });
    for (const [val, label] of [
      ["recent", "最新发布"],
      ["top", "共鸣最高"],
      ["discussed", "书评最多"],
    ] as const) {
      const opt = el("option", { text: label });
      opt.value = val;
      if (sortMode === val) opt.selected = true;
      sortSel.appendChild(opt);
    }
    sortSel.addEventListener("change", () => {
      sortMode = sortSel.value as "recent" | "top" | "discussed";
      void refreshAll();
    });

    const qInp = el("input", { css: `${inputCss}flex:1;min-width:130px;` });
    qInp.placeholder = "搜索书名 / 作者 / 标签...";
    qInp.value = searchQ;
    qInp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = qInp.value.trim();
        void refreshAll();
      }
    });

    const qBtn = el("button", { text: "搜索", css: btnCss(false) });
    qBtn.type = "button";
    qBtn.addEventListener("click", () => {
      searchQ = qInp.value.trim();
      void refreshAll();
    });

    if (options.loggedIn) {
      const mineBtn = el("button", { text: "我的书单", css: btnCss(mineOnly) });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        mineOnly = !mineOnly;
        void refreshAll();
      });
      subRow.append(progSel, sortSel, qInp, qBtn, mineBtn);
    } else {
      subRow.append(progSel, sortSel, qInp, qBtn);
    }
    toolbar.appendChild(subRow);
    wrap.appendChild(toolbar);

    if (showComposer) {
      wrap.appendChild(renderComposer());
    }

    if (selectedId && detailEntry) {
      wrap.appendChild(renderDetailView(detailEntry));
      host.appendChild(wrap);
      return;
    }

    if (loading) {
      wrap.appendChild(el("div", { text: "正在加载书影音共读列表...", css: "padding:14px 4px;font-size:12px;opacity:0.75;" }));
      host.appendChild(wrap);
      return;
    }

    if (!items.length) {
      wrap.appendChild(
        el("div", {
          text: "当前筛选下暂无书影音条目，点击「+ 分享书影音」推荐第一部好作品吧！",
          css: "padding:14px 4px;font-size:12px;opacity:0.75;",
        }),
      );
      host.appendChild(wrap);
      return;
    }

    const grid = el("div", {
      css: `margin-top:10px;display:grid;grid-template-columns:${compact ? "1fr" : "repeat(auto-fill,minmax(250px,1fr))"};gap:9px;`,
    });

    for (const item of items) {
      const card = el("article", {
        css: "padding:10px 11px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:6px;",
      });

      const top = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:6px;" });
      top.appendChild(
        el("span", {
          text: `${item.mediaEmoji} ${item.mediaLabel} · ${renderStars(item.rating)}`,
          css: "font-size:11.5px;color:#fde68a;font-weight:600;",
        }),
      );
      top.appendChild(
        el("span", {
          text: `${item.progressEmoji} ${item.progressLabel}`,
          css: `font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid ${PROGRESS_COLOR[item.progressState]}66;color:${PROGRESS_COLOR[item.progressState]};`,
        }),
      );

      const titleBtn = el("button", {
        text: item.title,
        css: "border:none;background:transparent;color:inherit;text-align:left;padding:0;font-size:13.5px;font-weight:700;cursor:pointer;",
      });
      titleBtn.type = "button";
      titleBtn.addEventListener("click", () => void loadDetail(item.id));

      const sub = el("div", {
        text:
          (item.creatorName ? `${item.creatorName}` : "社区推荐") +
          (item.releaseYear ? ` (${item.releaseYear})` : "") +
          ` · by ${item.author.displayName}`,
        css: "font-size:11px;opacity:0.72;",
      });

      const excerpt = el("div", {
        text: item.summary.length > 90 ? `${item.summary.slice(0, 90)}…` : item.summary,
        css: "font-size:12px;line-height:1.55;opacity:0.88;",
      });

      const foot = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:4px;" });
      const endorseBtn = el("button", {
        text: `📖 ${item.endorseCount}`,
        css: btnCss(item.endorsed),
      });
      endorseBtn.type = "button";
      endorseBtn.addEventListener("click", () => void handleEndorse(item));

      const openBtn = el("button", {
        text: `书评/金句 (${item.noteCount}) →`,
        css: btnCss(false),
      });
      openBtn.type = "button";
      openBtn.addEventListener("click", () => void loadDetail(item.id));

      foot.append(endorseBtn, openBtn);
      card.append(top, titleBtn, sub, excerpt, foot);
      grid.appendChild(card);
    }

    wrap.appendChild(grid);
    host.appendChild(wrap);
  }

  // 静默拉一次统计显示在折叠栏里
  void api
    .getClubStats()
    .then((s) => {
      stats = s;
      render();
    })
    .catch(() => {
      render();
    });
  render();
}
