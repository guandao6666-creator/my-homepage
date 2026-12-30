/**
 * Guandao OS 2.4 · 社区社交视图（动态广场 / 站内私信 / 关注关系 / 屏蔽管理）
 *
 * 所有用户文本均经过 esc() 转义，URL 经 safeUrl() 校验，避免任何 XSS。
 * 所有写操作带 inFlight 并发锁，防止双击重复提交。
 */

import * as api from "../../community/api";
import type { MomentTopic } from "../../community/api";
import { mountDriftBottlesPanel } from "../../os31/bottles-view";
import { mountPixelWallPanel } from "../../os32/pixel-wall-view";
import { mountTimeCapsulesPanel } from "../../os33/capsules-view";
import { mountJukeboxPanel } from "../../os34/jukebox-view";
import { mountVaultPanel } from "../../os35/vault-view";
import { mountQaPanel } from "../../os36/qa-view";
import { mountSprintsPanel } from "../../os37/sprints-view";
import { mountCollectionsPanel } from "../../os38/collections-view";
import { mountDebatesPanel } from "../../os39/debates-view";
import { mountWishesPanel } from "../../os40/wishes-view";
import { mountShowcasePanel } from "../../os41/showcase-view";
import { mountEventsPanel } from "../../os42/events-view";
import { mountClubsPanel } from "../../os43/clubs-view";
import { mountSetupsPanel } from "../../os44/setups-view";
import { mountBountiesPanel } from "../../os44/bounties-view";
import { modal } from "../core";
import type { CommunityContext } from "./context";
import { avatarHtml, esc, pageNav, roleBadge, skeleton, timeAgo } from "./ui";

export interface MomentsState {
  tab: "all" | "following";
  topic: string;
  sort?: "latest" | "hot";
  q: string;
  page: number;
}

export interface MessagesState {
  activePeerId: string | null;
}

const TOPIC_LIST: Array<{ id: MomentTopic; label: string }> = [
  { id: "general", label: "日常" },
  { id: "showcase", label: "桌面展示" },
  { id: "idea", label: "灵感想法" },
  { id: "question", label: "求助问答" },
  { id: "devlog", label: "开发日志" },
];

const inFlight = new Set<string>();

function lockKey(key: string): boolean {
  if (inFlight.has(key)) return false;
  inFlight.add(key);
  return true;
}

function unlockKey(key: string): void {
  inFlight.delete(key);
}

/** 将文本中的 @用户名 高亮渲染（先整体转义再包 span，无 XSS 风险）。 */
function renderSocialText(raw: string): string {
  const escaped = esc(raw).replace(/\n/g, "<br/>");
  return escaped.replace(/(^|[\s(（[【])@([A-Za-z0-9_.\-\u4e00-\u9fa5]{2,30})/g, '$1<span class="cx-mention">@$2</span>');
}

const REACTION_PALETTE = ["❤️", "🔥", "😂", "👏", "✨", "🤯"] as const;

function renderPollBlock(momentId: string, poll: api.MomentPoll | null | undefined): string {
  if (!poll || !poll.options?.length) return "";
  return `<div class="cx-poll" data-moment-poll="${esc(momentId)}">
    ${poll.options
      .map(
        (opt) => `<button type="button" class="cx-poll-opt ${poll.myVote === opt.index ? "is-picked" : ""}" data-poll-vote="${esc(momentId)}" data-poll-idx="${opt.index}">
          <span class="cx-poll-fill" style="width:${Math.max(0, Math.min(100, opt.pct))}%"></span>
          <span class="cx-poll-label">${poll.myVote === opt.index ? "✓ " : ""}${esc(opt.label)}</span>
          <span class="cx-poll-stat">${opt.votes} 票 · ${opt.pct}%</span>
        </button>`,
      )
      .join("")}
    <div class="cx-poll-foot">共 ${poll.totalVotes} 人参与投票${poll.myVote !== null ? " · 点击可改投" : " · 点击选项立即投票"}</div>
  </div>`;
}

function renderReactionsBar(momentId: string, reactions: api.MomentReaction[] = []): string {
  const byEmoji = new Map(reactions.map((r) => [r.emoji, r]));
  return `<div class="cx-react-bar" data-moment-reacts="${esc(momentId)}">
    ${REACTION_PALETTE.map((emoji) => {
      const info = byEmoji.get(emoji);
      const count = info?.count ?? 0;
      const reacted = Boolean(info?.reacted);
      return `<button type="button" class="cx-react-chip ${reacted ? "is-on" : ""} ${count === 0 ? "is-zero" : ""}" data-moment-react="${esc(momentId)}" data-emoji="${esc(emoji)}" title="用 ${esc(emoji)} 表态">${esc(emoji)}${count > 0 ? `<b>${count}</b>` : ""}</button>`;
    }).join("")}
  </div>`;
}

function renderCheckinCard(checkins: api.TodayCheckinsResult | null, loggedIn: boolean): string {
  if (!checkins) return "";
  const me = checkins.me;
  const activeMood = me.mood || "spark";
  return `<section class="cx-checkin-card" data-checkin-card>
    <div class="cx-checkin-head">
      <div>
        <strong>✨ 今日星火打卡</strong>
        <span class="cx-muted">今日已有 <b>${checkins.todayCount}</b> 位小伙伴点亮星火${me.streak > 0 ? ` · 你已连签 <b>${me.streak}</b> 天` : ""}</span>
      </div>
      ${
        me.checkedIn
          ? `<span class="cx-badge is-mutual">${esc(me.moodEmoji || "✨")} 已打卡 · ${esc(me.moodLabel || "灵感满满")}</span>`
          : ""
      }
    </div>
    ${
      loggedIn
        ? `<form class="cx-checkin-form" data-checkin-form>
            <div class="cx-mood-row">
              ${checkins.moods
                .map(
                  (m) => `<label class="cx-mood-pill">
                    <input type="radio" name="mood" value="${esc(m.id)}" ${activeMood === m.id ? "checked" : ""} />
                    <span>${esc(m.emoji)} ${esc(m.label)}</span>
                  </label>`,
                )
                .join("")}
            </div>
            <div class="cx-checkin-submit-row">
              <input class="cx-input" type="text" name="note" maxlength="80" value="${esc(me.note || "")}" placeholder="顺便写一句今日状态（选填，例如：正在折腾新主题…）" />
              <button type="submit" class="cx-btn is-primary">${me.checkedIn ? "更新心情" : "🔥 立即打卡"}</button>
            </div>
          </form>`
        : `<div class="cx-muted" style="font-size:11px">登录后即可选择今日心情打卡并累计连续签到天数。</div>`
    }
    ${
      checkins.items.length
        ? `<div class="cx-checkin-wall">
            ${checkins.items
              .slice(0, 10)
              .map(
                (c) => `<button type="button" class="cx-checkin-chip" data-creator="${esc(c.userId)}" title="${esc(c.note || c.moodLabel)}">
                  <span>${esc(c.moodEmoji)}</span>
                  <b>${esc(c.displayName)}</b>
                  <em>🔥${c.streak}</em>
                  ${c.note ? `<small>${esc(c.note.slice(0, 20))}</small>` : ""}
                </button>`,
              )
              .join("")}
          </div>`
        : ""
    }
  </section>`;
}

function renderMomentCard(item: api.MomentItem, loggedIn: boolean): string {
  return `<article class="cx-moment-card" data-moment-card="${esc(item.id)}">
    <div class="cx-moment-head">
      <button type="button" class="cx-author" data-creator="${esc(item.author.id)}">
        ${avatarHtml(item.author, "sm")}
        <span><b>${esc(item.author.displayName)}</b> ${roleBadge(item.author.role)}</span>
      </button>
      <div class="cx-moment-meta">
        <span class="cx-badge is-type">${esc(item.topicLabel)}</span>
        ${item.visibility === "followers" ? `<span class="cx-badge is-status">仅关注者</span>` : ""}
        <span class="cx-time">${timeAgo(item.createdAt)}</span>
      </div>
    </div>
    <p class="cx-moment-body">${renderSocialText(item.content)}</p>
    ${renderPollBlock(item.id, item.poll)}
    ${renderReactionsBar(item.id, item.reactions)}
    <div class="cx-moment-foot">
      <button type="button" class="cx-metric ${item.liked ? "is-on" : ""}" data-moment-like="${esc(item.id)}" data-liked="${item.liked ? "1" : "0"}">
        ♥ <b data-moment-like-count="${esc(item.id)}">${item.likeCount}</b>
      </button>
      <button type="button" class="cx-metric" data-moment-replies-toggle="${esc(item.id)}">
        💬 回复 <b data-moment-reply-count="${esc(item.id)}">${item.replyCount}</b>
      </button>
      ${
        loggedIn && !item.canDelete
          ? `<button type="button" class="cx-metric" data-poke-user="${esc(item.author.id)}" data-poke-name="${esc(item.author.displayName)}">👋 拍一拍</button>
             <button type="button" class="cx-metric" data-action="open-dm" data-id="${esc(item.author.id)}">✉ 私信</button>`
          : ""
      }
      ${
        item.canDelete
          ? `<button type="button" class="cx-metric is-danger" data-moment-delete="${esc(item.id)}">删除</button>`
          : ""
      }
    </div>
    <div class="cx-moment-replies" data-moment-replies-box="${esc(item.id)}" hidden></div>
  </article>`;
}

export async function loadMomentsImpl(
  ctx: CommunityContext,
  state: MomentsState,
  options: { resetPage?: boolean } = {},
): Promise<void> {
  ctx.setActiveNav("moments");
  if (options.resetPage) state.page = 1;
  if (state.tab === "following" && ctx.needLogin()) return;

  const token = ctx.nextToken();
  ctx.setBody(skeleton("正在加载动态广场…"));
  try {
    await ctx.ensureMeta();
    const [res, checkins] = await Promise.all([
      api.getMoments({
        tab: state.tab,
        topic: state.topic || undefined,
        sort: state.sort || "latest",
        q: state.q || undefined,
        page: state.page,
      }),
      api.getTodayCheckins().catch(() => null),
    ]);
    if (ctx.isStale(token)) return;
    const viewer = ctx.getViewer();
    const topics = res.topics?.length ? res.topics : TOPIC_LIST.map((t) => ({ ...t, count: 0 }));

    ctx.setBody(`
      <section class="cx-page-head">
        <div>
          <p class="cx-eyebrow">Moments · Social Spark</p>
          <h1>动态广场</h1>
          <p>每日心情打卡、表情表态、发起互动投票，并支持 @用户名 提及与拍一拍。</p>
        </div>
        <div class="cx-tabs" style="margin:0;border:0">
          <button type="button" class="${state.tab === "all" ? "is-active" : ""}" data-moment-tab="all">全部动态</button>
          <button type="button" class="${state.tab === "following" ? "is-active" : ""}" data-moment-tab="following">我关注的</button>
        </div>
      </section>

      ${renderCheckinCard(checkins, Boolean(viewer))}

      <div data-setups-slot style="margin-bottom:14px"></div>
      <div data-bounties-slot style="margin-bottom:14px"></div>
      <div data-clubs-slot style="margin-bottom:14px"></div>
      <div data-events-slot style="margin-bottom:14px"></div>
      <div data-showcase-slot style="margin-bottom:14px"></div>
      <div data-wishes-slot style="margin-bottom:14px"></div>
      <div data-debates-slot style="margin-bottom:14px"></div>
      <div data-collections-slot style="margin-bottom:14px"></div>
      <div data-sprints-slot style="margin-bottom:14px"></div>
      <div data-qa-slot style="margin-bottom:14px"></div>
      <div data-vault-slot style="margin-bottom:14px"></div>
      <div data-drift-bottles-slot style="margin-bottom:14px"></div>
      <div data-pixel-wall-slot style="margin-bottom:14px"></div>
      <div data-time-capsules-slot style="margin-bottom:14px"></div>
      <div data-jukebox-slot style="margin-bottom:14px"></div>

      ${
        viewer
          ? `<form class="cx-moment-composer" data-moment-form>
              <textarea class="cx-input" name="content" rows="3" maxlength="800" placeholder="此刻在折腾什么桌面主题或想法？输入 @用户名 可提醒对方…" required></textarea>
              <div class="cx-poll-editor" data-poll-editor hidden>
                <div class="cx-poll-editor-head">
                  <span>📊 附带互动投票（填写 2~4 个选项）</span>
                  <button type="button" class="cx-btn is-ghost" data-poll-toggle>收起投票</button>
                </div>
                <div class="cx-poll-editor-grid">
                  <input class="cx-input" type="text" name="pollOpt1" maxlength="36" placeholder="选项 1（如：极光流云）" />
                  <input class="cx-input" type="text" name="pollOpt2" maxlength="36" placeholder="选项 2（如：星尘微粒）" />
                  <input class="cx-input" type="text" name="pollOpt3" maxlength="36" placeholder="选项 3（选填）" />
                  <input class="cx-input" type="text" name="pollOpt4" maxlength="36" placeholder="选项 4（选填）" />
                </div>
              </div>
              <div class="cx-moment-composer-bar">
                <div class="cx-moment-composer-opts">
                  <select class="cx-select" name="topic" aria-label="话题">
                    ${TOPIC_LIST.map((t) => `<option value="${t.id}" ${state.topic === t.id ? "selected" : ""}>#${esc(t.label)}</option>`).join("")}
                  </select>
                  <select class="cx-select" name="visibility" aria-label="可见性">
                    <option value="public">公开可见</option>
                    <option value="followers">仅关注者可见</option>
                  </select>
                  <button type="button" class="cx-btn is-ghost" data-poll-toggle>📊 发起投票</button>
                </div>
                <div class="cx-moment-composer-acts">
                  <span class="cx-muted" data-moment-counter>0 / 800</span>
                  <button type="submit" class="cx-btn is-primary">发布动态</button>
                </div>
              </div>
            </form>`
          : `<div class="cx-status-banner">登录后即可每日打卡、发布动态/投票、表情表态并与社区成员私信交流。<button type="button" class="cx-btn is-ghost" data-action="login">去登录</button></div>`
      }

      <div class="cx-toolbar">
        <div class="cx-chip-row">
          <button type="button" class="cx-chip ${state.topic === "" ? "is-active" : ""}" data-moment-topic="">全部话题</button>
          ${topics
            .map(
              (t) =>
                `<button type="button" class="cx-chip ${state.topic === t.id ? "is-active" : ""}" data-moment-topic="${esc(t.id)}">#${esc(t.label)} <em>${t.count}</em></button>`,
            )
            .join("")}
        </div>
        <div class="cx-sort-pills">
          <button type="button" class="cx-chip ${(state.sort || "latest") === "latest" ? "is-active" : ""}" data-moment-sort="latest">最新</button>
          <button type="button" class="cx-chip ${state.sort === "hot" ? "is-active" : ""}" data-moment-sort="hot">热门</button>
        </div>
      </div>

      ${
        res.items.length
          ? `<div class="cx-moment-list">${res.items.map((item) => renderMomentCard(item, Boolean(viewer))).join("")}</div>`
          : ctx.emptyState("还没有动态", state.tab === "following" ? "你关注的创作者还没有发布动态，去全部动态看看吧。" : "来发布第一条社区动态吧。", "✦")
      }
      ${pageNav(res.page, res.hasMore, res.total, "条动态")}
    `);
    const setupsSlot = ctx.win.querySelector<HTMLElement>("[data-setups-slot]");
    if (setupsSlot) {
      mountSetupsPanel(setupsSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const bountiesSlot = ctx.win.querySelector<HTMLElement>("[data-bounties-slot]");
    if (bountiesSlot) {
      mountBountiesPanel(bountiesSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const clubsSlot = ctx.win.querySelector<HTMLElement>("[data-clubs-slot]");
    if (clubsSlot) {
      mountClubsPanel(clubsSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const eventsSlot = ctx.win.querySelector<HTMLElement>("[data-events-slot]");
    if (eventsSlot) {
      mountEventsPanel(eventsSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const showcaseSlot = ctx.win.querySelector<HTMLElement>("[data-showcase-slot]");
    if (showcaseSlot) {
      mountShowcasePanel(showcaseSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const wishesSlot = ctx.win.querySelector<HTMLElement>("[data-wishes-slot]");
    if (wishesSlot) {
      mountWishesPanel(wishesSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const debatesSlot = ctx.win.querySelector<HTMLElement>("[data-debates-slot]");
    if (debatesSlot) {
      mountDebatesPanel(debatesSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const collectionsSlot = ctx.win.querySelector<HTMLElement>("[data-collections-slot]");
    if (collectionsSlot) {
      mountCollectionsPanel(collectionsSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const sprintsSlot = ctx.win.querySelector<HTMLElement>("[data-sprints-slot]");
    if (sprintsSlot) {
      mountSprintsPanel(sprintsSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const qaSlot = ctx.win.querySelector<HTMLElement>("[data-qa-slot]");
    if (qaSlot) {
      mountQaPanel(qaSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const vaultSlot = ctx.win.querySelector<HTMLElement>("[data-vault-slot]");
    if (vaultSlot) {
      mountVaultPanel(vaultSlot, {
        loggedIn: Boolean(viewer),
        allowSaveToNotes: true,
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const bottlesSlot = ctx.win.querySelector<HTMLElement>("[data-drift-bottles-slot]");
    if (bottlesSlot) {
      mountDriftBottlesPanel(bottlesSlot, {
        loggedIn: Boolean(viewer),
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const pixelSlot = ctx.win.querySelector<HTMLElement>("[data-pixel-wall-slot]");
    if (pixelSlot) {
      mountPixelWallPanel(pixelSlot, {
        loggedIn: Boolean(viewer),
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const capsuleSlot = ctx.win.querySelector<HTMLElement>("[data-time-capsules-slot]");
    if (capsuleSlot) {
      mountTimeCapsulesPanel(capsuleSlot, {
        loggedIn: Boolean(viewer),
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
    const jukeboxSlot = ctx.win.querySelector<HTMLElement>("[data-jukebox-slot]");
    if (jukeboxSlot) {
      mountJukeboxPanel(jukeboxSlot, {
        loggedIn: Boolean(viewer),
        onToast: (m) => ctx.toast(m),
        onLoginRequired: () => {
          ctx.needLogin();
        },
      });
    }
  } catch (error) {
    if (!ctx.isStale(token)) ctx.showError(error);
  }
}

async function paintMomentReplies(ctx: CommunityContext, momentId: string, box: HTMLElement): Promise<void> {
  box.innerHTML = `<p class="cx-muted" style="padding:6px 0">正在读取回复…</p>`;
  try {
    const res = await api.getMomentReplies(momentId, 1);
    const viewer = ctx.getViewer();
    const listHtml = res.items.length
      ? res.items
          .map(
            (r) => `<div class="cx-moment-reply-item">
              <div class="cx-moment-reply-head">
                <button type="button" class="cx-author" data-creator="${esc(r.author.id)}">
                  ${avatarHtml(r.author, "sm")}
                  <span>${esc(r.author.displayName)}</span>
                </button>
                <span class="cx-time">${timeAgo(r.createdAt)}</span>
                ${r.canDelete ? `<button type="button" class="cx-metric is-danger" data-moment-reply-delete="${esc(r.id)}" data-moment-id="${esc(momentId)}">删除</button>` : ""}
              </div>
              <p class="cx-moment-reply-body">${r.replyToName ? `<span class="cx-mention">@${esc(r.replyToName)}</span> ` : ""}${renderSocialText(r.body)}</p>
            </div>`,
          )
          .join("")
      : `<p class="cx-muted">还没有回复，来写第一条吧。</p>`;

    const formHtml = viewer
      ? `<form class="cx-moment-reply-form" data-moment-reply-form="${esc(momentId)}">
          <input class="cx-input" name="body" maxlength="500" placeholder="写下你的回复…（支持 @用户名）" required autocomplete="off"/>
          <button type="submit" class="cx-btn is-primary">回复</button>
        </form>`
      : "";

    box.innerHTML = `${listHtml}${formHtml}`;
  } catch (error) {
    box.innerHTML = `<p class="cx-muted">${esc(error instanceof Error ? error.message : "加载回复失败")}</p>`;
  }
}

/* ============================================================
   站内私信（Direct Messages）
   ============================================================ */

export async function loadMessagesImpl(
  ctx: CommunityContext,
  state: MessagesState,
  peerId?: string | null,
): Promise<void> {
  ctx.setActiveNav("messages");
  if (ctx.needLogin()) return;
  if (peerId !== undefined) state.activePeerId = peerId;

  const token = ctx.nextToken();
  ctx.setBody(skeleton("正在读取私信会话…"));
  try {
    await ctx.ensureMeta();
    const convRes = await api.getConversations();
    if (ctx.isStale(token)) return;

    const activeId = state.activePeerId || convRes.items[0]?.peer.id || null;
    state.activePeerId = activeId;

    let thread: Awaited<ReturnType<typeof api.getConversationMessages>> | null = null;
    if (activeId) {
      try {
        thread = await api.getConversationMessages(activeId, 1);
      } catch (err) {
        if (!ctx.isStale(token)) ctx.toast(err instanceof Error ? err.message : "无法打开会话");
      }
    }
    if (ctx.isStale(token)) return;

    // 读完会话后同步刷新未读私信数
    const unreadRes = await api.getUnreadMessagesCount().catch(() => ({ unread: convRes.totalUnread }));
    if (ctx.isStale(token)) return;
    ctx.setMetaUnreadMessages(unreadRes.unread);
    ctx.applyViewerChrome();

    const convListHtml = convRes.items.length
      ? convRes.items
          .map(
            (c) => `<button type="button" class="cx-dm-conv ${c.peer.id === activeId ? "is-active" : ""}" data-dm-peer="${esc(c.peer.id)}">
              ${avatarHtml(c.peer, "sm")}
              <div class="cx-dm-conv-copy">
                <div class="cx-dm-conv-top">
                  <b>${esc(c.peer.displayName)}</b>
                  ${c.isMutual ? `<span class="cx-mutual-tag">互关</span>` : ""}
                  <span>${timeAgo(c.lastMessage.createdAt)}</span>
                </div>
                <p>${esc(c.lastMessage.body)}</p>
              </div>
              ${c.unread > 0 && c.peer.id !== activeId ? `<span class="cx-unread">${c.unread > 99 ? "99+" : c.unread}</span>` : ""}
            </button>`,
          )
          .join("")
      : `<div class="cx-dm-empty-side">暂无会话。<br/>去创作者主页或动态广场点击「私信」即可发起对话。</div>`;

    const threadHtml = thread
      ? `<div class="cx-dm-thread">
          <header class="cx-dm-thread-head">
            <button type="button" class="cx-author" data-creator="${esc(thread.peer.id)}">
              ${avatarHtml(thread.peer, "sm")}
              <span><b>${esc(thread.peer.displayName)}</b> ${roleBadge(thread.peer.role)} ${thread.isMutual ? `<em class="cx-mutual-tag">互相关注</em>` : ""}</span>
            </button>
            <div class="cx-dm-thread-acts">
              <button type="button" class="cx-btn is-ghost" data-creator="${esc(thread.peer.id)}">主页</button>
              <button type="button" class="cx-btn is-ghost" data-block-toggle="${esc(thread.peer.id)}" data-blocked="${thread.isBlocked ? "1" : "0"}">${thread.isBlocked ? "取消屏蔽" : "屏蔽"}</button>
            </div>
          </header>
          <div class="cx-dm-messages" data-dm-scroll>
            ${
              thread.messages.length
                ? thread.messages
                    .map(
                      (m) => `<div class="cx-dm-bubble-row ${m.isSelf ? "is-self" : ""}" data-dm-msg="${esc(m.id)}">
                        <div class="cx-dm-bubble">
                          <p>${renderSocialText(m.body)}</p>
                          <footer>
                            <span>${timeAgo(m.createdAt)}</span>
                            ${m.isSelf && m.readAt ? `<span>已读</span>` : ""}
                            <button type="button" class="cx-dm-del" data-dm-delete="${esc(m.id)}" title="删除此消息">×</button>
                          </footer>
                        </div>
                      </div>`,
                    )
                    .join("")
                : `<p class="cx-muted" style="text-align:center;margin:auto">和 ${esc(thread.peer.displayName)} 打个招呼吧！</p>`
            }
          </div>
          ${
            thread.isBlocked || thread.blockedByPeer
              ? `<div class="cx-dm-blocked-tip">${thread.isBlocked ? "你已屏蔽该用户，取消屏蔽后才能继续发私信。" : "对方已开启私信屏蔽，暂时无法发送消息。"}</div>`
              : `<form class="cx-dm-composer" data-dm-form="${esc(thread.peer.id)}">
                  <textarea class="cx-input" name="body" rows="2" maxlength="1000" placeholder="输入私信内容…（Ctrl+Enter 发送）" required></textarea>
                  <button type="submit" class="cx-btn is-primary">发送</button>
                </form>`
          }
        </div>`
      : `<div class="cx-dm-thread is-empty">${ctx.emptyState("选择一个会话", "从左侧选择好友，或前往任意创作者主页点击「发私信」。", "✉")}</div>`;

    ctx.setBody(`
      <section class="cx-page-head">
        <div>
          <p class="cx-eyebrow">Direct Messages</p>
          <h1>站内私信</h1>
          <p>与社区创作者 1 对 1 交流合作、讨论主题配置或反馈建议。</p>
        </div>
        <button type="button" class="cx-btn is-ghost" data-action="manage-blocks">屏蔽名单</button>
      </section>
      <div class="cx-dm-shell">
        <aside class="cx-dm-sidebar">${convListHtml}</aside>
        ${threadHtml}
      </div>
    `);

    const scrollBox = ctx.win.querySelector<HTMLElement>("[data-dm-scroll]");
    if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight;
  } catch (error) {
    if (!ctx.isStale(token)) ctx.showError(error);
  }
}

/* ============================================================
   关注者 / 关注中弹窗 & 屏蔽名单弹窗
   ============================================================ */

export async function openFollowListModal(
  ctx: CommunityContext,
  creatorId: string,
  kind: "followers" | "following",
): Promise<void> {
  try {
    const res = kind === "followers" ? await api.getCreatorFollowers(creatorId, 1) : await api.getCreatorFollowing(creatorId, 1);
    const title = kind === "followers" ? `关注者（${res.total}）` : `关注中（${res.total}）`;
    const body = res.items.length
      ? `<div class="cx-rel-list">${res.items
          .map(
            (u) => `<div class="cx-rel-row">
              <button type="button" class="cx-author" data-creator="${esc(u.id)}" data-close-modal="1">
                ${avatarHtml(u, "sm")}
                <div>
                  <b>${esc(u.displayName)} ${roleBadge(u.role)} ${u.isMutual ? `<span class="cx-mutual-tag">互关</span>` : ""}</b>
                  <span>${esc(u.creatorTitle || u.bio || "社区创作者")}</span>
                </div>
              </button>
              ${
                !u.isSelf && ctx.getViewer()
                  ? `<button type="button" class="cx-btn ${u.isFollowing ? "" : "is-primary"}" data-follow="${esc(u.id)}" data-follow-state="${u.isFollowing ? "1" : "0"}">${u.isFollowing ? "已关注" : "关注"}</button>`
                  : ""
              }
            </div>`,
          )
          .join("")}</div>`
      : `<p class="cx-muted">${kind === "followers" ? "还没有关注者。" : "还没有关注其他创作者。"}</p>`;
    await modal(ctx.win, { title, body, actions: [{ label: "关闭", value: "ok", primary: true }] });
  } catch (error) {
    ctx.toast(error instanceof Error ? error.message : "读取列表失败");
  }
}

export async function openBlocksModal(ctx: CommunityContext): Promise<void> {
  if (ctx.needLogin()) return;
  try {
    const res = await api.getMyBlocks();
    const body = res.items.length
      ? `<div class="cx-rel-list">${res.items
          .map(
            (u) => `<div class="cx-rel-row">
              <div class="cx-author">
                ${avatarHtml(u, "sm")}
                <div>
                  <b>${esc(u.displayName)}</b>
                  <span>屏蔽于 ${timeAgo(u.blockedAt)}</span>
                </div>
              </div>
              <button type="button" class="cx-btn" data-block-toggle="${esc(u.id)}" data-blocked="1">取消屏蔽</button>
            </div>`,
          )
          .join("")}</div>`
      : `<p class="cx-muted">当前没有屏蔽任何用户。</p>`;
    await modal(ctx.win, { title: "屏蔽名单", body, actions: [{ label: "关闭", value: "ok", primary: true }] });
  } catch (error) {
    ctx.toast(error instanceof Error ? error.message : "读取屏蔽名单失败");
  }
}

/* ============================================================
   社交视图事件处理
   ============================================================ */

export function handleSocialClick(
  target: HTMLElement,
  ctx: CommunityContext,
  momentsState: MomentsState,
  messagesState: MessagesState,
  reloadCreator: (id: string) => Promise<void>,
): boolean {
  const momentTab = target.closest<HTMLElement>("[data-moment-tab]");
  if (momentTab) {
    momentsState.tab = momentTab.dataset.momentTab === "following" ? "following" : "all";
    momentsState.page = 1;
    void loadMomentsImpl(ctx, momentsState, { resetPage: true });
    return true;
  }

  const momentTopic = target.closest<HTMLElement>("[data-moment-topic]");
  if (momentTopic) {
    momentsState.topic = momentTopic.dataset.momentTopic || "";
    momentsState.page = 1;
    void loadMomentsImpl(ctx, momentsState, { resetPage: true });
    return true;
  }

  const momentSort = target.closest<HTMLElement>("[data-moment-sort]");
  if (momentSort) {
    momentsState.sort = momentSort.dataset.momentSort === "hot" ? "hot" : "latest";
    momentsState.page = 1;
    void loadMomentsImpl(ctx, momentsState, { resetPage: true });
    return true;
  }

  const pollToggle = target.closest<HTMLElement>("[data-poll-toggle]");
  if (pollToggle) {
    const editor = ctx.win.querySelector<HTMLElement>("[data-poll-editor]");
    if (editor) editor.hidden = !editor.hidden;
    return true;
  }

  const reactBtn = target.closest<HTMLElement>("[data-moment-react]");
  if (reactBtn) {
    const id = reactBtn.dataset.momentReact || "";
    const emoji = reactBtn.dataset.emoji || "";
    if (!id || !emoji) return true;
    if (!ctx.getViewer()) {
      ctx.toast("请先登录后表情表态");
      return true;
    }
    const key = `mreact:${id}:${emoji}`;
    if (!lockKey(key)) return true;
    void (async () => {
      try {
        const res = await api.toggleMomentReaction(id, emoji);
        const bar = ctx.win.querySelector<HTMLElement>(`[data-moment-reacts="${CSS.escape(id)}"]`);
        if (bar) {
          const map = new Map(res.reactions.map((r) => [r.emoji, r]));
          bar.querySelectorAll<HTMLButtonElement>("[data-moment-react]").forEach((btn) => {
            const em = btn.dataset.emoji || "";
            const info = map.get(em);
            const cnt = info?.count ?? 0;
            btn.classList.toggle("is-on", Boolean(info?.reacted));
            btn.classList.toggle("is-zero", cnt === 0);
            btn.replaceChildren(document.createTextNode(em));
            if (cnt > 0) {
              const b = document.createElement("b");
              b.textContent = String(cnt);
              btn.appendChild(b);
            }
          });
        }
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "表态失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  const voteBtn = target.closest<HTMLElement>("[data-poll-vote]");
  if (voteBtn) {
    const id = voteBtn.dataset.pollVote || "";
    const idx = Number(voteBtn.dataset.pollIdx);
    if (!id || !Number.isInteger(idx)) return true;
    if (!ctx.getViewer()) {
      ctx.toast("请先登录后参与投票");
      return true;
    }
    const key = `mvote:${id}`;
    if (!lockKey(key)) return true;
    void (async () => {
      try {
        const res = await api.voteMomentPoll(id, idx);
        const pollBox = ctx.win.querySelector<HTMLElement>(`[data-moment-poll="${CSS.escape(id)}"]`);
        if (pollBox && res.poll) {
          const nodes: HTMLElement[] = res.poll.options.map((opt) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `cx-poll-opt${res.poll.myVote === opt.index ? " is-picked" : ""}`;
            btn.dataset.pollVote = id;
            btn.dataset.pollIdx = String(opt.index);
            const fill = document.createElement("span");
            fill.className = "cx-poll-fill";
            fill.style.width = `${Math.max(0, Math.min(100, opt.pct))}%`;
            const lbl = document.createElement("span");
            lbl.className = "cx-poll-label";
            lbl.textContent = `${res.poll.myVote === opt.index ? "✓ " : ""}${opt.label}`;
            const stat = document.createElement("span");
            stat.className = "cx-poll-stat";
            stat.textContent = `${opt.votes} 票 · ${opt.pct}%`;
            btn.append(fill, lbl, stat);
            return btn;
          });
          const foot = document.createElement("div");
          foot.className = "cx-poll-foot";
          foot.textContent = `共 ${res.poll.totalVotes} 人参与投票 · 点击可改投`;
          pollBox.replaceChildren(...nodes, foot);
        }
        ctx.toast("投票成功");
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "投票失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  const pokeBtn = target.closest<HTMLElement>("[data-poke-user]");
  if (pokeBtn) {
    const uid = pokeBtn.dataset.pokeUser || "";
    const uname = pokeBtn.dataset.pokeName || "好友";
    if (!uid) return true;
    if (!ctx.getViewer()) {
      ctx.toast("请先登录后拍一拍");
      return true;
    }
    const key = `poke:${uid}`;
    if (!lockKey(key)) return true;
    void (async () => {
      try {
        const res = await api.pokeCreator(uid);
        ctx.toast(`你向 ${uname} ${res.message}`);
        window.dispatchEvent(
          new CustomEvent("guandao:island-alert", {
            detail: { icon: "👋", title: `已拍一拍 ${uname}`, body: res.message },
          }),
        );
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "拍一拍失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  const likeBtn = target.closest<HTMLElement>("[data-moment-like]");
  if (likeBtn) {
    const id = likeBtn.dataset.momentLike || "";
    if (!id) return true;
    if (!ctx.getViewer()) {
      ctx.toast("请先登录后点赞");
      return true;
    }
    const key = `mlike:${id}`;
    if (!lockKey(key)) return true;
    const currentlyLiked = likeBtn.dataset.liked === "1";
    void (async () => {
      try {
        const res = currentlyLiked ? await api.unlikeMoment(id) : await api.likeMoment(id);
        likeBtn.dataset.liked = res.liked ? "1" : "0";
        likeBtn.classList.toggle("is-on", res.liked);
        const countEl = ctx.win.querySelector<HTMLElement>(`[data-moment-like-count="${CSS.escape(id)}"]`);
        if (countEl) countEl.textContent = String(res.likeCount);
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "操作失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  const replyToggle = target.closest<HTMLElement>("[data-moment-replies-toggle]");
  if (replyToggle) {
    const id = replyToggle.dataset.momentRepliesToggle || "";
    const box = ctx.win.querySelector<HTMLElement>(`[data-moment-replies-box="${CSS.escape(id)}"]`);
    if (box) {
      const opening = box.hidden;
      box.hidden = !opening;
      if (opening) void paintMomentReplies(ctx, id, box);
    }
    return true;
  }

  const momentDel = target.closest<HTMLElement>("[data-moment-delete]");
  if (momentDel) {
    const id = momentDel.dataset.momentDelete || "";
    if (!id) return true;
    void (async () => {
      const ans = await modal(ctx.win, {
        title: "删除动态",
        body: "<p>确认删除这条动态吗？删除后将无法恢复。</p>",
        actions: [{ label: "取消", value: "" }, { label: "删除", value: "go", danger: true }],
      });
      if (ans !== "go") return;
      try {
        await api.deleteMoment(id);
        ctx.toast("动态已删除");
        await loadMomentsImpl(ctx, momentsState);
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "删除失败");
      }
    })();
    return true;
  }

  const replyDel = target.closest<HTMLElement>("[data-moment-reply-delete]");
  if (replyDel) {
    const replyId = replyDel.dataset.momentReplyDelete || "";
    const momentId = replyDel.dataset.momentId || "";
    if (!replyId || !momentId) return true;
    void (async () => {
      try {
        const res = await api.deleteMomentReply(replyId);
        const countEl = ctx.win.querySelector<HTMLElement>(`[data-moment-reply-count="${CSS.escape(momentId)}"]`);
        if (countEl) countEl.textContent = String(res.replyCount);
        const box = ctx.win.querySelector<HTMLElement>(`[data-moment-replies-box="${CSS.escape(momentId)}"]`);
        if (box) await paintMomentReplies(ctx, momentId, box);
        ctx.toast("回复已删除");
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "删除失败");
      }
    })();
    return true;
  }

  const dmPeer = target.closest<HTMLElement>("[data-dm-peer]");
  if (dmPeer) {
    const peerId = dmPeer.dataset.dmPeer || "";
    if (peerId) void loadMessagesImpl(ctx, messagesState, peerId);
    return true;
  }

  const dmDel = target.closest<HTMLElement>("[data-dm-delete]");
  if (dmDel) {
    const msgId = dmDel.dataset.dmDelete || "";
    if (!msgId) return true;
    void (async () => {
      try {
        await api.deleteDirectMessage(msgId);
        dmDel.closest("[data-dm-msg]")?.remove();
        ctx.toast("已从你的聊天记录中移除");
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "删除失败");
      }
    })();
    return true;
  }

  const blockBtn = target.closest<HTMLElement>("[data-block-toggle]");
  if (blockBtn) {
    const targetId = blockBtn.dataset.blockToggle || "";
    if (!targetId) return true;
    const currentlyBlocked = blockBtn.dataset.blocked === "1";
    const key = `block:${targetId}`;
    if (!lockKey(key)) return true;
    void (async () => {
      try {
        if (currentlyBlocked) {
          await api.unblockCreator(targetId);
          ctx.toast("已取消屏蔽");
        } else {
          await api.blockCreator(targetId);
          ctx.toast("已屏蔽该用户并解除双方关注");
        }
        const v = ctx.getView();
        if (v.kind === "creator" && v.id === targetId) {
          await reloadCreator(targetId);
        } else if (v.kind === "tab" && v.tab === "messages") {
          await loadMessagesImpl(ctx, messagesState, messagesState.activePeerId);
        }
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "操作失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  const followList = target.closest<HTMLElement>("[data-follow-list]");
  if (followList) {
    const kind = followList.dataset.followList === "following" ? "following" : "followers";
    const id = followList.dataset.creatorId || "";
    if (id) void openFollowListModal(ctx, id, kind);
    return true;
  }

  return false;
}

export function handleSocialSubmit(
  form: HTMLFormElement,
  ctx: CommunityContext,
  momentsState: MomentsState,
  messagesState: MessagesState,
): boolean {
  if (form.matches("[data-checkin-form]")) {
    const key = "submit:checkin";
    if (!lockKey(key)) return true;
    const data = new FormData(form);
    const mood = (String(data.get("mood") || "spark") || "spark") as api.CheckinMoodKey;
    const note = String(data.get("note") || "").trim();
    void (async () => {
      try {
        const res = await api.submitDailyCheckin({ mood, note });
        ctx.toast(`打卡成功！已连续点亮 ${res.me.streak} 天星火 🔥`);
        window.dispatchEvent(
          new CustomEvent("guandao:island-alert", {
            detail: {
              icon: res.me.moodEmoji || "🔥",
              title: `星火打卡 · 连签 ${res.me.streak} 天`,
              body: res.me.moodLabel || "今日心情已点亮",
            },
          }),
        );
        window.dispatchEvent(new CustomEvent("guandao:social-checkin-updated", { detail: res }));
        await loadMomentsImpl(ctx, momentsState);
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "打卡失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  if (form.matches("[data-moment-form]")) {
    const key = "submit:moment";
    if (!lockKey(key)) return true;
    const data = new FormData(form);
    const content = String(data.get("content") || "").trim();
    const topic = (String(data.get("topic") || "general") || "general") as MomentTopic;
    const visibility = data.get("visibility") === "followers" ? "followers" : "public";
    const pollEditor = form.querySelector<HTMLElement>("[data-poll-editor]");
    const pollOptions =
      pollEditor && !pollEditor.hidden
        ? [1, 2, 3, 4]
            .map((n) => String(data.get(`pollOpt${n}`) || "").trim())
            .filter(Boolean)
        : undefined;
    if (!content) {
      unlockKey(key);
      return true;
    }
    if (pollOptions && pollOptions.length === 1) {
      ctx.toast("发起投票至少需要填写 2 个选项");
      unlockKey(key);
      return true;
    }
    void (async () => {
      try {
        await api.createMoment({
          content,
          topic,
          visibility,
          pollOptions: pollOptions && pollOptions.length >= 2 ? pollOptions : undefined,
        });
        ctx.toast(pollOptions && pollOptions.length >= 2 ? "投票动态已发布" : "动态已发布");
        momentsState.page = 1;
        await loadMomentsImpl(ctx, momentsState, { resetPage: true });
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "发布失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  if (form.matches("[data-moment-reply-form]")) {
    const momentId = form.getAttribute("data-moment-reply-form") || "";
    const key = `submit:reply:${momentId}`;
    if (!momentId || !lockKey(key)) return true;
    const data = new FormData(form);
    const body = String(data.get("body") || "").trim();
    if (!body) {
      unlockKey(key);
      return true;
    }
    void (async () => {
      try {
        const res = await api.createMomentReply(momentId, body);
        const countEl = ctx.win.querySelector<HTMLElement>(`[data-moment-reply-count="${CSS.escape(momentId)}"]`);
        if (countEl) countEl.textContent = String(res.replyCount);
        const box = ctx.win.querySelector<HTMLElement>(`[data-moment-replies-box="${CSS.escape(momentId)}"]`);
        if (box) await paintMomentReplies(ctx, momentId, box);
        ctx.toast("回复已发送");
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "回复失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  if (form.matches("[data-dm-form]")) {
    const peerId = form.getAttribute("data-dm-form") || "";
    const key = `submit:dm:${peerId}`;
    if (!peerId || !lockKey(key)) return true;
    const data = new FormData(form);
    const body = String(data.get("body") || "").trim();
    if (!body) {
      unlockKey(key);
      return true;
    }
    void (async () => {
      try {
        await api.sendDirectMessage(peerId, body);
        await loadMessagesImpl(ctx, messagesState, peerId);
      } catch (error) {
        ctx.toast(error instanceof Error ? error.message : "发送失败");
      } finally {
        unlockKey(key);
      }
    })();
    return true;
  }

  return false;
}

/* ============================================================
   发现好友（用户搜索与推荐）
   ============================================================ */

export async function loadDiscoverUsersImpl(ctx: CommunityContext, query = ""): Promise<void> {
  ctx.setActiveNav("creators");
  const token = ctx.nextToken();
  ctx.setBody(skeleton("正在发现社区好友…"));
  try {
    await ctx.ensureMeta();
    const res = await api.discoverUsers({ q: query || undefined, limit: 24 });
    if (ctx.isStale(token)) return;
    const viewer = ctx.getViewer();

    ctx.setBody(`
      <section class="cx-page-head">
        <div>
          <p class="cx-eyebrow">People</p>
          <h1>发现好友</h1>
          <p>${query ? `关键词「${esc(query)}」匹配到 ${res.items.length} 位成员` : "搜索昵称或用户名，关注感兴趣的朋友并随时发起私信。"}</p>
        </div>
      </section>

      <form class="cx-user-search" data-discover-form>
        <input class="cx-input" type="search" name="q" value="${esc(query)}" maxlength="60" placeholder="输入昵称、用户名或简介关键词搜索好友…" autocomplete="off" />
        <button type="submit" class="cx-btn is-primary">搜索好友</button>
        ${query ? `<button type="button" class="cx-btn is-ghost" data-discover-clear>清空</button>` : ""}
      </form>

      ${
        res.items.length
          ? `<div class="cx-user-grid">
              ${res.items
                .map(
                  (u) => `<article class="cx-user-card">
                    <button type="button" class="cx-user-head" data-creator="${esc(u.id)}">
                      ${avatarHtml(u, "md")}
                      <div class="cx-user-info">
                        <b>${esc(u.displayName)} ${roleBadge(u.role)} ${u.isMutual ? `<span class="cx-badge is-mutual">互相关注</span>` : ""}</b>
                        <span>${esc(u.creatorTitle || (u.username ? `@${u.username}` : "社区成员"))}</span>
                      </div>
                    </button>
                    ${u.bio ? `<p class="cx-user-bio">${esc(u.bio)}</p>` : `<p class="cx-user-bio is-empty">这个人很低调，还没有写简介。</p>`}
                    <div class="cx-user-foot">
                      <span class="cx-muted">${u.followerCount} 粉丝 · ${u.momentCount} 动态</span>
                      <div class="cx-user-acts">
                        <button type="button" class="cx-btn ${u.isFollowing ? "is-ghost" : "is-primary"}" data-follow="${esc(u.id)}" data-follow-state="${u.isFollowing ? "1" : "0"}">${u.isFollowing ? "已关注" : "关注"}</button>
                        ${
                          viewer
                            ? `<button type="button" class="cx-btn is-ghost" data-poke-user="${esc(u.id)}" data-poke-name="${esc(u.displayName)}">👋 拍一拍</button>
                               <button type="button" class="cx-btn is-ghost" data-action="open-dm" data-id="${esc(u.id)}">✉ 私信</button>`
                            : ""
                        }
                      </div>
                    </div>
                  </article>`,
                )
                .join("")}
            </div>`
          : ctx.emptyState("没有找到匹配的成员", query ? "换个关键词试试，或清空查看全部推荐成员。" : "社区里暂时还没有其他注册成员。", "◎")
      }
    `);
  } catch (error) {
    if (!ctx.isStale(token)) ctx.showError(error);
  }
}
