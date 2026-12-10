/**
 * Guandao OS 1.7 · 社区互助答疑台共享面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 模式切换：待解答 / 已解决 / 全部问题 / 我要提问
 * - 5 大分类筛选 + 关键词搜索 + 详情展开查看所有回答
 * - 支持直接写回答、提问者一键「✓ 采纳最佳答案」、回答「▲ 有帮助」投票
 * - 任何已解答或高价值问答支持「📝 存入 Notes」一键沉淀进 Guandao Notes 收集箱
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export interface QaViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const QA_CATS: Array<{ id: api.QaCategoryKey; emoji: string; label: string }> = [
  { id: "dev", emoji: "💻", label: "编程开发" },
  { id: "study", emoji: "📚", label: "学习考证" },
  { id: "design", emoji: "🎨", label: "设计创作" },
  { id: "os", emoji: "✨", label: "系统玩法" },
  { id: "life", emoji: "🌿", label: "生活效率" },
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

export function buildQaMarkdown(
  question: api.QaQuestionItem,
  answers: api.QaAnswerItem[],
): string {
  const lines = [
    `# ${question.title}`,
    "",
    `- 分类：${question.categoryEmoji} ${question.categoryLabel}`,
    `- 状态：${question.solved ? "✅ 已解决" : "⏳ 待解答"}`,
    `- 提问者：${question.author.displayName}`,
  ];
  if (question.tags.length) lines.push(`- 标签：${question.tags.map((t) => `#${t}`).join(" ")}`);
  lines.push("", "## 问题描述", "", question.body, "", `## 社区回答（${answers.length}）`, "");
  if (!answers.length) {
    lines.push("暂无回答。");
  } else {
    for (const a of answers) {
      const mark = a.isAccepted ? " ✅【已采纳最佳答案】" : "";
      lines.push(`### ${a.author.displayName}${mark}（▲ ${a.upvoteCount}）`, "", a.body, "");
    }
  }
  return lines.join("\n");
}

export function mountQaPanel(container: HTMLElement, opts: QaViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type QaMode = "open" | "solved" | "all" | "ask";
  let mode: QaMode = "open";
  let categoryFilter: api.QaCategoryKey | "" = "";
  let searchQuery = "";
  let askCategory: api.QaCategoryKey = "dev";
  let selectedId: string | null = null;

  const wrap = el("div", { class: "gd-qa-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(16,185,129,.12),rgba(59,130,246,.10));border:1px solid rgba(148,163,184,.26);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "💬 互助答疑台");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "答疑台加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,.18);opacity:.9;";
  titleBox.append(title, badge);

  const tabBar = el("div");
  tabBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const modeBtns = new Map<QaMode, HTMLButtonElement>();
  const modeDefs: Array<{ id: QaMode; label: string }> = [
    { id: "open", label: "⏳ 待解答" },
    { id: "solved", label: "✅ 已解决" },
    { id: "all", label: "📋 全部" },
    { id: "ask", label: "＋ 提问" },
  ];
  for (const def of modeDefs) {
    const btn = el("button", { type: "button" }, def.label);
    btn.style.cssText =
      "padding:4px 10px;border-radius:999px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
    btn.addEventListener("click", () => {
      mode = def.id;
      selectedId = null;
      syncTabs();
      renderBody();
    });
    modeBtns.set(def.id, btn);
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
      btn.style.background = on ? "rgba(16,185,129,.28)" : "rgba(255,255,255,.06)";
      btn.style.borderColor = on ? "rgba(16,185,129,.55)" : "rgba(148,163,184,.28)";
      btn.style.fontWeight = on ? "600" : "400";
    }
  }

  async function refreshStats() {
    try {
      const s = await api.getQaStats();
      badge.textContent = `${s.openCount} 待解答 · ${s.solvedCount} 已解决 · ${s.totalAnswers} 回答`;
    } catch {
      badge.textContent = "社区问答互助";
    }
  }

  function emitUpdated() {
    window.dispatchEvent(new CustomEvent("guandao:qa-updated"));
  }

  function renderAskForm() {
    body.replaceChildren();
    if (!opts.loggedIn) {
      const notice = el("div", undefined, "登录后即可向社区提问并采纳最佳答案。");
      notice.style.cssText = "font-size:12px;opacity:.82;padding:8px 0;";
      const loginBtn = el("button", { type: "button" }, "前往登录");
      loginBtn.style.cssText =
        "align-self:flex-start;padding:6px 14px;border-radius:10px;border:0;background:rgba(16,185,129,.35);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
      loginBtn.addEventListener("click", () => opts.onLoginRequired?.());
      body.append(notice, loginBtn);
      return;
    }

    const catRow = el("div");
    catRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const catBtns = new Map<api.QaCategoryKey, HTMLButtonElement>();
    const syncCats = () => {
      for (const [id, btn] of catBtns) {
        const on = id === askCategory;
        btn.style.background = on ? "rgba(16,185,129,.28)" : "rgba(255,255,255,.06)";
        btn.style.borderColor = on ? "rgba(16,185,129,.55)" : "rgba(148,163,184,.25)";
      }
    };
    for (const c of QA_CATS) {
      const btn = el("button", { type: "button" }, `${c.emoji} ${c.label}`);
      btn.style.cssText =
        "padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
      btn.addEventListener("click", () => {
        askCategory = c.id;
        syncCats();
      });
      catBtns.set(c.id, btn);
      catRow.append(btn);
    }
    syncCats();

    const inputStyle =
      "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.26);color:inherit;font:inherit;font-size:12.5px;outline:none;";
    const titleInput = el("input", {
      type: "text",
      maxlength: "120",
      placeholder: "一句话概括你的问题（例如：Cloudflare Worker D1 批量写入怎么防超时？）",
    });
    titleInput.style.cssText = inputStyle;

    const detailArea = el("textarea", {
      rows: "4",
      maxlength: "2400",
      placeholder: "描述你遇到的背景、已尝试的方法、报错信息或期望效果…",
    });
    detailArea.style.cssText = `${inputStyle}resize:vertical;`;

    const tagsInput = el("input", {
      type: "text",
      maxlength: "60",
      placeholder: "可选标签，空格或逗号分隔（最多 3 个，如：TypeScript D1 排错）",
    });
    tagsInput.style.cssText = inputStyle;

    const foot = el("div");
    foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const hint = el("span", undefined, "提问后可随时采纳最佳答案，帮助后来者快速找到解法");
    hint.style.cssText = "font-size:11px;opacity:.72;";
    const submitBtn = el("button", { type: "button" }, "🚀 发布提问");
    submitBtn.style.cssText =
      "padding:6px 14px;border-radius:10px;border:0;background:linear-gradient(135deg,#10b981,#3b82f6);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";

    let busy = false;
    submitBtn.addEventListener("click", async () => {
      if (busy) return;
      const t = titleInput.value.trim();
      const b = detailArea.value.trim();
      if (t.length < 3) {
        toast("问题标题至少需要 3 个字");
        return;
      }
      if (b.length < 6) {
        toast("请补充至少 6 个字的问题描述");
        return;
      }
      busy = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      try {
        const res = await api.createQaQuestion({
          title: t,
          category: askCategory,
          body: b,
          tags: tagsInput.value.trim(),
        });
        toast("提问已发布到互助答疑台");
        selectedId = res.question.id;
        mode = "open";
        syncTabs();
        emitUpdated();
        void refreshStats();
        void renderDetail(res.question.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
      } finally {
        busy = false;
        submitBtn.disabled = false;
        submitBtn.textContent = "🚀 发布提问";
      }
    });

    foot.append(hint, submitBtn);
    body.append(catRow, titleInput, detailArea, tagsInput, foot);
  }

  async function renderDetail(questionId: string) {
    body.replaceChildren();
    const loading = el("div", undefined, "正在加载问题与回答…");
    loading.style.cssText = "font-size:12px;opacity:.75;padding:12px 0;";
    body.append(loading);

    try {
      const data = await api.getQaQuestionDetail(questionId);
      const { question, answers, canAccept } = data;
      body.replaceChildren();

      const topBar = el("div");
      topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      const backBtn = el("button", { type: "button" }, "← 返回问题列表");
      backBtn.style.cssText =
        "padding:4px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
      backBtn.addEventListener("click", () => {
        selectedId = null;
        syncTabs();
        void renderList();
      });

      const actionGroup = el("div");
      actionGroup.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      if (opts.allowSaveToNotes !== false) {
        const saveBtn = el("button", { type: "button" }, "📝 存入 Notes");
        saveBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.14);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        saveBtn.addEventListener("click", () => {
          saveMarkdownToNotes({
            title: `问答：${question.title}`,
            body: buildQaMarkdown(question, answers),
            tags: ["互助答疑", question.categoryLabel, ...question.tags].slice(0, 5),
          });
          toast("已将完整问答存入 Guandao Notes 收集箱");
        });
        actionGroup.append(saveBtn);
      }

      if (question.isOwn) {
        const delBtn = el("button", { type: "button" }, "删除问题");
        delBtn.style.cssText =
          "padding:4px 10px;border-radius:8px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.12);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        delBtn.addEventListener("click", async () => {
          try {
            await api.deleteQaQuestion(question.id);
            toast("已删除该问题");
            selectedId = null;
            syncTabs();
            emitUpdated();
            void refreshStats();
            void renderList();
          } catch (err) {
            toast(err instanceof Error ? err.message : "删除失败");
          }
        });
        actionGroup.append(delBtn);
      }
      topBar.append(backBtn, actionGroup);

      const qCard = el("div");
      qCard.style.cssText =
        "padding:11px 12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.24);display:flex;flex-direction:column;gap:6px;";
      const qHead = el("div");
      qHead.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
      const statusChip = el(
        "span",
        undefined,
        question.solved ? "✅ 已解决" : "⏳ 待解答",
      );
      statusChip.style.cssText = `font-size:11px;padding:2px 8px;border-radius:999px;font-weight:600;background:${
        question.solved ? "rgba(16,185,129,.25)" : "rgba(245,158,11,.22)"
      };`;
      const catChip = el("span", undefined, `${question.categoryEmoji} ${question.categoryLabel}`);
      catChip.style.cssText = "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.08);";
      const qMeta = el("span", undefined, `${question.author.displayName} · ${fmtShortTime(question.createdAt)}`);
      qMeta.style.cssText = "font-size:11px;opacity:.7;margin-left:auto;";
      qHead.append(statusChip, catChip, qMeta);

      const qTitle = el("div", undefined, question.title);
      qTitle.style.cssText = "font-size:14px;font-weight:600;line-height:1.4;";
      const qBody = el("pre", undefined, question.body);
      qBody.style.cssText =
        "margin:0;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:12.5px;line-height:1.6;opacity:.92;";
      qCard.append(qHead, qTitle, qBody);

      if (question.tags.length) {
        const tagRow = el("div");
        tagRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
        for (const tg of question.tags) {
          const tEl = el("span", undefined, `#${tg}`);
          tEl.style.cssText = "font-size:11px;opacity:.78;padding:1px 7px;border-radius:999px;background:rgba(255,255,255,.06);";
          tagRow.append(tEl);
        }
        qCard.append(tagRow);
      }

      const ansHeader = el("div", undefined, `回答（${answers.length}）`);
      ansHeader.style.cssText = "font-size:12px;font-weight:600;opacity:.85;margin-top:2px;";

      const ansList = el("div");
      ansList.style.cssText = "display:flex;flex-direction:column;gap:8px;";
      if (!answers.length) {
        const empty = el("div", undefined, "还没有人回答，来做第一个热心解答者吧 ✨");
        empty.style.cssText = "font-size:12px;opacity:.72;padding:8px 0;";
        ansList.append(empty);
      } else {
        for (const ans of answers) {
          const card = el("div");
          card.style.cssText = `padding:10px 12px;border-radius:12px;background:${
            ans.isAccepted ? "rgba(16,185,129,.14)" : "rgba(255,255,255,.04)"
          };border:1px solid ${
            ans.isAccepted ? "rgba(16,185,129,.45)" : "rgba(148,163,184,.2)"
          };display:flex;flex-direction:column;gap:6px;`;

          const aTop = el("div");
          aTop.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;";
          const author = el("strong", undefined, ans.author.displayName);
          const time = el("span", undefined, fmtShortTime(ans.createdAt));
          time.style.opacity = ".68";
          aTop.append(author, time);
          if (ans.isAccepted) {
            const acc = el("span", undefined, "✓ 最佳答案");
            acc.style.cssText =
              "margin-left:auto;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(16,185,129,.28);";
            aTop.append(acc);
          }

          const aBody = el("pre", undefined, ans.body);
          aBody.style.cssText =
            "margin:0;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:12.5px;line-height:1.58;opacity:.94;";

          const aFoot = el("div");
          aFoot.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
          const upBtn = el("button", { type: "button" }, `▲ 有帮助 ${ans.upvoteCount}`);
          upBtn.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${
            ans.upvotedByMe ? "rgba(59,130,246,.5)" : "rgba(148,163,184,.25)"
          };background:${
            ans.upvotedByMe ? "rgba(59,130,246,.22)" : "rgba(255,255,255,.05)"
          };color:inherit;font:inherit;font-size:11px;cursor:pointer;`;
          upBtn.addEventListener("click", async () => {
            if (!opts.loggedIn) {
              opts.onLoginRequired?.();
              return;
            }
            try {
              const r = await api.toggleQaAnswerUpvote(ans.id);
              ans.upvotedByMe = r.upvotedByMe;
              ans.upvoteCount = r.upvoteCount;
              upBtn.textContent = `▲ 有帮助 ${r.upvoteCount}`;
              upBtn.style.background = r.upvotedByMe ? "rgba(59,130,246,.22)" : "rgba(255,255,255,.05)";
            } catch (err) {
              toast(err instanceof Error ? err.message : "操作失败");
            }
          });
          aFoot.append(upBtn);

          if (canAccept) {
            const accBtn = el(
              "button",
              { type: "button" },
              ans.isAccepted ? "取消采纳" : "✓ 采纳最佳答案",
            );
            accBtn.style.cssText =
              "padding:3px 9px;border-radius:999px;border:1px solid rgba(16,185,129,.42);background:rgba(16,185,129,.14);color:inherit;font:inherit;font-size:11px;cursor:pointer;";
            accBtn.addEventListener("click", async () => {
              try {
                const r = await api.toggleAcceptQaAnswer(question.id, ans.id);
                toast(r.solved ? "已采纳为最佳答案并通知回答者" : "已取消采纳状态");
                emitUpdated();
                void refreshStats();
                void renderDetail(question.id);
              } catch (err) {
                toast(err instanceof Error ? err.message : "操作失败");
              }
            });
            aFoot.append(accBtn);
          }

          if (ans.isOwn) {
            const rmBtn = el("button", { type: "button" }, "删除");
            rmBtn.style.cssText =
              "margin-left:auto;padding:3px 8px;border-radius:8px;border:1px solid rgba(248,113,113,.3);background:transparent;color:inherit;font:inherit;font-size:11px;opacity:.8;cursor:pointer;";
            rmBtn.addEventListener("click", async () => {
              try {
                await api.deleteQaAnswer(ans.id);
                toast("已删除回答");
                emitUpdated();
                void refreshStats();
                void renderDetail(question.id);
              } catch (err) {
                toast(err instanceof Error ? err.message : "删除失败");
              }
            });
            aFoot.append(rmBtn);
          }

          card.append(aTop, aBody, aFoot);
          ansList.append(card);
        }
      }

      const replyBox = el("div");
      replyBox.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:4px;";
      if (opts.loggedIn) {
        const replyArea = el("textarea", {
          rows: "3",
          maxlength: "2400",
          placeholder: "写下你的思路、步骤或代码片段，帮 TA 解决问题…",
        });
        replyArea.style.cssText =
          "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.26);color:inherit;font:inherit;font-size:12.5px;resize:vertical;outline:none;";
        const sendBtn = el("button", { type: "button" }, "发送回答");
        sendBtn.style.cssText =
          "align-self:flex-end;padding:6px 14px;border-radius:10px;border:0;background:linear-gradient(135deg,#10b981,#3b82f6);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";
        let sending = false;
        sendBtn.addEventListener("click", async () => {
          if (sending) return;
          const text = replyArea.value.trim();
          if (text.length < 4) {
            toast("回答内容至少需要 4 个字");
            return;
          }
          sending = true;
          sendBtn.disabled = true;
          sendBtn.textContent = "提交中…";
          try {
            await api.createQaAnswer(question.id, text);
            toast("回答已发布");
            emitUpdated();
            void refreshStats();
            void renderDetail(question.id);
          } catch (err) {
            toast(err instanceof Error ? err.message : "提交失败");
          } finally {
            sending = false;
            sendBtn.disabled = false;
            sendBtn.textContent = "发送回答";
          }
        });
        replyBox.append(replyArea, sendBtn);
      } else {
        const loginTip = el("button", { type: "button" }, "登录后参与解答");
        loginTip.style.cssText =
          "align-self:flex-start;padding:5px 12px;border-radius:9px;border:1px solid rgba(148,163,184,.3);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
        loginTip.addEventListener("click", () => opts.onLoginRequired?.());
        replyBox.append(loginTip);
      }

      body.append(topBar, qCard, ansHeader, ansList, replyBox);
    } catch (err) {
      body.replaceChildren();
      const errEl = el("div", undefined, err instanceof Error ? err.message : "加载问题详情失败");
      errEl.style.cssText = "font-size:12px;opacity:.8;padding:8px 0;";
      body.append(errEl);
    }
  }

  async function renderList() {
    body.replaceChildren();

    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const allCatBtn = el("button", { type: "button" }, "全部分类");
    const catButtons: Array<{ id: api.QaCategoryKey | ""; btn: HTMLButtonElement }> = [
      { id: "", btn: allCatBtn },
    ];
    for (const c of QA_CATS) {
      catButtons.push({ id: c.id, btn: el("button", { type: "button" }, `${c.emoji} ${c.label}`) });
    }
    for (const entry of catButtons) {
      const on = entry.id === categoryFilter;
      entry.btn.style.cssText = `padding:3px 8px;border-radius:999px;border:1px solid ${
        on ? "rgba(16,185,129,.5)" : "rgba(148,163,184,.22)"
      };background:${on ? "rgba(16,185,129,.22)" : "rgba(255,255,255,.05)"};color:inherit;font:inherit;font-size:11px;cursor:pointer;`;
      entry.btn.addEventListener("click", () => {
        categoryFilter = entry.id;
        void renderList();
      });
      filterRow.append(entry.btn);
    }

    const searchInput = el("input", {
      type: "search",
      value: searchQuery,
      placeholder: "搜索问题关键词…",
    });
    searchInput.style.cssText =
      "margin-left:auto;min-width:130px;flex:1 1 140px;max-width:220px;padding:4px 9px;border-radius:999px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.25);color:inherit;font:inherit;font-size:11.5px;outline:none;";
    searchInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        searchQuery = searchInput.value.trim();
        void renderList();
      }
    });
    filterRow.append(searchInput);

    const listBox = el("div");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:7px;";
    const loading = el("div", undefined, "加载问题列表中…");
    loading.style.cssText = "font-size:12px;opacity:.72;padding:8px 0;";
    listBox.append(loading);
    body.append(filterRow, listBox);

    try {
      const statusArg: "all" | "open" | "solved" = mode === "open" ? "open" : mode === "solved" ? "solved" : "all";
      const res = await api.listQaQuestions({
        status: statusArg,
        category: categoryFilter,
        q: searchQuery,
      });
      listBox.replaceChildren();
      if (!res.items.length) {
        const empty = el(
          "div",
          undefined,
          mode === "open"
            ? "当前没有待解答的问题，遇到难题随时点击「＋ 提问」发起互助！"
            : "暂时没有符合条件的问题记录。",
        );
        empty.style.cssText = "font-size:12px;opacity:.75;padding:12px 4px;";
        listBox.append(empty);
        return;
      }

      const limit = opts.compact ? 6 : 14;
      for (const item of res.items.slice(0, limit)) {
        const row = el("button", { type: "button" });
        row.style.cssText =
          "text-align:left;width:100%;padding:9px 11px;border-radius:12px;border:1px solid rgba(148,163,184,.22);background:rgba(15,23,42,.22);color:inherit;font:inherit;cursor:pointer;display:flex;flex-direction:column;gap:5px;";

        const top = el("div");
        top.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
        const st = el("span", undefined, item.solved ? "✅ 已解决" : "⏳ 待解答");
        st.style.cssText = `font-size:10.5px;padding:1px 7px;border-radius:999px;font-weight:600;background:${
          item.solved ? "rgba(16,185,129,.22)" : "rgba(245,158,11,.20)"
        };`;
        const cat = el("span", undefined, `${item.categoryEmoji} ${item.categoryLabel}`);
        cat.style.cssText = "font-size:10.5px;opacity:.8;";
        const ansCount = el("span", undefined, `💬 ${item.answerCount} 回答`);
        ansCount.style.cssText = "font-size:10.5px;opacity:.82;margin-left:auto;";
        top.append(st, cat, ansCount);

        const qTitle = el("div", undefined, item.title);
        qTitle.style.cssText = "font-size:13px;font-weight:600;line-height:1.38;";

        const excerpt = el("div", undefined, item.body.slice(0, 96) + (item.body.length > 96 ? "…" : ""));
        excerpt.style.cssText = "font-size:11.5px;opacity:.76;line-height:1.45;";

        const meta = el("div", undefined, `${item.author.displayName} · ${fmtShortTime(item.updatedAt)}`);
        meta.style.cssText = "font-size:10.5px;opacity:.62;";

        row.append(top, qTitle, excerpt, meta);
        row.addEventListener("click", () => {
          selectedId = item.id;
          syncTabs();
          void renderDetail(item.id);
        });
        listBox.append(row);
      }
    } catch {
      listBox.replaceChildren();
      const err = el("div", undefined, "答疑台暂时无法连接社区服务，请稍后重试。");
      err.style.cssText = "font-size:12px;opacity:.75;padding:10px 0;";
      listBox.append(err);
    }
  }

  function renderBody() {
    if (selectedId) {
      void renderDetail(selectedId);
      return;
    }
    if (mode === "ask") {
      renderAskForm();
      return;
    }
    void renderList();
  }

  syncTabs();
  void refreshStats();
  renderBody();
}
