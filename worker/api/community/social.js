/**
 * Guandao OS 2.4 · 社区社交后端（动态广场 / 站内私信 / 关注关系 / 屏蔽 / @提及）
 *
 * 边界：
 * - 所有写接口均经过同源校验、登录校验、账号受限校验与内容过滤；
 * - 屏蔽关系生效于动态可见性、私信发送与关注状态；
 * - 私信采用单方软删，不暴露他人的会话或消息；
 * - 高频写路径配合 withDbRetry 应对 D1 瞬时繁忙。
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import {
  assertCommentAllowed,
  ensureProfile,
  escapeLike,
  notify,
  oneOf,
  pageParams,
  readJson,
} from "./common.js";
import { cleanText } from "./validate.js";
import { getCreatorRow, isFollowing } from "./store.js";
import { attachSparkToMoments, insertMomentPoll, normalizePollOptions } from "./spark.js";

const UUID = /^[0-9a-f-]{36}$/;

export const MOMENT_TOPICS = ["general", "showcase", "idea", "question", "devlog"];
export const MOMENT_TOPIC_LABELS = {
  general: "日常",
  showcase: "桌面展示",
  idea: "灵感想法",
  question: "求助问答",
  devlog: "开发日志",
};

const SOCIAL_BLOCKLIST = [
  "加微信", "加vx", "免费领取", "日赚", "博彩", "赌场", "代开发票", "办证",
  "刷单", "返利", "私聊出售", "vx：", "vx:",
];

const MAX_MOMENTS_PER_DAY = 30;
const MAX_MESSAGES_PER_DAY = 300;

function bad(message, code = "INVALID_INPUT", status = 400) {
  throw new ApiError(code, message, status);
}

/** 清洗并校验社交文本（动态 / 回复 / 私信）。 */
export function filterSocialText(raw, { maxLen = 800, label = "内容" } = {}) {
  let text = cleanText(raw, maxLen);
  if (!text) bad(`${label}不能为空`);
  text = text.replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "");
  if (/(.)\1{11,}/.test(text)) bad(`${label}包含过多重复字符`, "CONTENT_SPAM");
  const links = text.match(/https?:\/\//gi) || [];
  if (links.length > 3) bad(`${label}中最多允许 3 个链接`, "CONTENT_SPAM");
  const lower = text.toLowerCase();
  if (SOCIAL_BLOCKLIST.some((word) => lower.includes(word))) {
    bad(`${label}包含疑似垃圾广告内容`, "CONTENT_BLOCKED");
  }
  return text;
}

/** 提取文本中的 @提及 标识（去重，最多前 5 个）。 */
export function extractMentions(text) {
  const matches = String(text ?? "").matchAll(/(?:^|[\s(（[【])@([A-Za-z0-9_.\-\u4e00-\u9fa5]{2,30})/g);
  const unique = [];
  const seen = new Set();
  for (const match of matches) {
    const token = match[1].trim();
    const key = token.toLowerCase();
    if (!token || seen.has(key)) continue;
    seen.add(key);
    unique.push(token);
    if (unique.length >= 5) break;
  }
  return unique;
}

/** 为文本里的 @提及 发送通知（忽略自己与已屏蔽用户）。 */
export async function notifyMentions(env, { text, actorId, postId = null, payload = {} }) {
  const handles = extractMentions(text);
  if (!handles.length || !actorId) return 0;

  let sent = 0;
  const notifiedIds = new Set([actorId]);
  for (const handle of handles) {
    const target = await env.DB.prepare(
      `SELECT u.id
         FROM users u
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
        WHERE u.status = 'active'
          AND (LOWER(COALESCE(pr.display_name, '')) = LOWER(?) OR LOWER(COALESCE(u.github_username, '')) = LOWER(?))
        LIMIT 1`,
    )
      .bind(handle, handle)
      .first();
    if (!target?.id || notifiedIds.has(target.id)) continue;
    if (await isBlockedEither(env, actorId, target.id)) continue;
    notifiedIds.add(target.id);
    await notify(env, {
      userId: target.id,
      type: "mention",
      actorId,
      postId,
      payload,
    });
    sent += 1;
  }
  return sent;
}

/** 构造稳定的双方私信会话键。 */
export function conversationKey(userA, userB) {
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

/** 检查 A 与 B 之间是否存在任意方向的屏蔽关系。 */
export async function isBlockedEither(env, userA, userB) {
  if (!userA || !userB || userA === userB) return false;
  try {
    const row = await env.DB.prepare(
      `SELECT 1 AS ok FROM community_blocks
        WHERE (blocker_id = ? AND blocked_id = ?)
           OR (blocker_id = ? AND blocked_id = ?)
        LIMIT 1`,
    )
      .bind(userA, userB, userB, userA)
      .first();
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function isBlocking(env, blockerId, blockedId) {
  if (!blockerId || !blockedId || blockerId === blockedId) return false;
  try {
    const row = await env.DB.prepare(
      "SELECT 1 AS ok FROM community_blocks WHERE blocker_id = ? AND blocked_id = ? LIMIT 1",
    )
      .bind(blockerId, blockedId)
      .first();
    return Boolean(row);
  } catch {
    return false;
  }
}

/** 查询当前用户的未读私信总数（若尚未执行 0021 迁移则安全返回 0）。 */
export async function unreadMessageCount(env, userId) {
  if (!userId) return 0;
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM community_messages
        WHERE recipient_id = ? AND read_at IS NULL AND deleted_by_recipient = 0`,
    )
      .bind(userId)
      .first();
    return Number(row?.total || 0);
  } catch {
    return 0;
  }
}

function mapUserBrief(row, prefix = "author_") {
  return {
    id: row[`${prefix}id`],
    displayName: row[`${prefix}display_name`] || row[`${prefix}username`] || "创作者",
    avatarUrl: row[`${prefix}avatar_asset_id`] ? `/api/community/media/${row[`${prefix}avatar_asset_id`]}` : null,
    creatorTitle: row[`${prefix}creator_title`] || "",
    role: row[`${prefix}user_role`] === "admin" ? "admin" : row[`${prefix}moderator_role`] ? "moderator" : "member",
  };
}

function mapMoment(row, viewer) {
  return {
    id: row.id,
    content: row.content,
    topic: row.topic,
    topicLabel: MOMENT_TOPIC_LABELS[row.topic] || "日常",
    visibility: row.visibility,
    likeCount: Number(row.like_count || 0),
    replyCount: Number(row.reply_count || 0),
    liked: Boolean(row.viewer_liked),
    canDelete: Boolean(viewer?.id && (row.author_id === viewer.id || viewer.staff)),
    author: mapUserBrief(row, "author_"),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/* ============================================================
   动态广场（Moments）
   ============================================================ */

export async function listMoments({ env, viewer, url }) {
  const page = pageParams(url, { defaultLimit: 20, maxLimit: 40 });
  const tab = oneOf(url.searchParams.get("tab"), ["all", "following"], "all");
  const topic = oneOf(url.searchParams.get("topic"), MOMENT_TOPICS, null);
  const sort = oneOf(url.searchParams.get("sort"), ["latest", "hot"], "latest");
  const authorId = url.searchParams.get("authorId");
  const q = cleanText(url.searchParams.get("q") || "", 60);

  if (tab === "following" && !viewer.id) {
    throw new ApiError("UNAUTHENTICATED", "请先登录后查看关注动态", 401);
  }

  const where = ["m.status = 'active'", "u.status = 'active'"];
  const binds = [];

  if (viewer.id) {
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = m.author_id)
             OR (b.blocker_id = m.author_id AND b.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
    if (!viewer.staff) {
      where.push(
        `(m.visibility = 'public' OR m.author_id = ? OR EXISTS (
            SELECT 1 FROM community_follows f WHERE f.follower_id = ? AND f.following_id = m.author_id
          ))`,
      );
      binds.push(viewer.id, viewer.id);
    }
  } else {
    where.push("m.visibility = 'public'");
  }

  if (tab === "following") {
    where.push(
      `(m.author_id = ? OR EXISTS (
          SELECT 1 FROM community_follows f WHERE f.follower_id = ? AND f.following_id = m.author_id
        ))`,
    );
    binds.push(viewer.id, viewer.id);
  }

  if (topic) {
    where.push("m.topic = ?");
    binds.push(topic);
  }

  if (authorId && UUID.test(authorId)) {
    where.push("m.author_id = ?");
    binds.push(authorId);
  }

  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    where.push("(m.content LIKE ? ESCAPE '\\' OR COALESCE(pr.display_name, u.display_name) LIKE ? ESCAPE '\\')");
    binds.push(pattern, pattern);
  }

  const viewerLikeSelect = viewer.id
    ? "EXISTS (SELECT 1 FROM community_moment_likes ml WHERE ml.moment_id = m.id AND ml.user_id = ?) AS viewer_liked"
    : "0 AS viewer_liked";
  const selectBinds = viewer.id ? [viewer.id, ...binds] : [...binds];

  const [rows, totalRow, topicRows] = await Promise.all([
    env.DB.prepare(
      `SELECT m.*,
              ${viewerLikeSelect},
              u.id AS author_id,
              u.role AS author_user_role,
              u.github_username AS author_username,
              COALESCE(pr.display_name, u.display_name, u.github_username) AS author_display_name,
              pr.avatar_asset_id AS author_avatar_asset_id,
              COALESCE(pr.creator_title, '') AS author_creator_title,
              cr.role AS author_moderator_role
         FROM community_moments m
         JOIN users u ON u.id = m.author_id
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
         LEFT JOIN community_roles cr ON cr.user_id = u.id
        WHERE ${where.join(" AND ")}
        ORDER BY ${sort === "hot" ? "(m.like_count * 2 + m.reply_count * 3) DESC, m.created_at DESC" : "m.created_at DESC"}
        LIMIT ? OFFSET ?`,
    )
      .bind(...selectBinds, page.limit, page.offset)
      .all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total
         FROM community_moments m
         JOIN users u ON u.id = m.author_id
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
        WHERE ${where.join(" AND ")}`,
    )
      .bind(...binds)
      .first(),
    env.DB.prepare(
      `SELECT topic, COUNT(*) AS count
         FROM community_moments
        WHERE status = 'active' AND visibility = 'public'
        GROUP BY topic`,
    ).all(),
  ]);

  const topicCounts = {};
  for (const t of MOMENT_TOPICS) topicCounts[t] = 0;
  for (const row of topicRows.results || []) {
    if (row.topic in topicCounts) topicCounts[row.topic] = Number(row.count || 0);
  }

  const items = (rows.results || []).map((row) => mapMoment(row, viewer));
  await attachSparkToMoments(env, items, viewer?.id || null);
  const total = Number(totalRow?.total || 0);
  return ok({
    items,
    total,
    page: page.page,
    limit: page.limit,
    hasMore: page.offset + items.length < total,
    topics: MOMENT_TOPICS.map((id) => ({ id, label: MOMENT_TOPIC_LABELS[id], count: topicCounts[id] })),
  });
}

export async function createMoment({ env, request, session, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const quotaRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM community_moments WHERE author_id = ? AND created_at >= ?",
  )
    .bind(viewer.id, since)
    .first();
  if (Number(quotaRow?.n || 0) >= MAX_MOMENTS_PER_DAY) {
    throw new ApiError("QUOTA_EXCEEDED", `每天最多发布 ${MAX_MOMENTS_PER_DAY} 条动态`, 429);
  }

  const body = await readJson(request, 16 * 1024);
  const content = filterSocialText(body?.content, { maxLen: 800, label: "动态内容" });
  const topic = oneOf(body?.topic, MOMENT_TOPICS, "general");
  const visibility = oneOf(body?.visibility, ["public", "followers"], "public");
  const pollOptions = normalizePollOptions(body?.pollOptions);

  const id = crypto.randomUUID();
  const now = Date.now();
  const profile = await ensureProfile(env, session.user);

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_moments (id, author_id, content, topic, visibility, like_count, reply_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, 'active', ?, ?)`,
    )
      .bind(id, viewer.id, content, topic, visibility, now, now)
      .run(),
  );

  const poll = pollOptions ? await insertMomentPoll(env, id, pollOptions, now) : null;

  await notifyMentions(env, {
    text: content,
    actorId: viewer.id,
    payload: { kind: "moment", momentId: id, excerpt: content.slice(0, 120) },
  });

  return ok(
    {
      moment: {
        id,
        content,
        topic,
        topicLabel: MOMENT_TOPIC_LABELS[topic],
        visibility,
        likeCount: 0,
        replyCount: 0,
        liked: false,
        canDelete: true,
        reactions: [],
        poll,
        author: {
          id: viewer.id,
          displayName: profile.display_name,
          avatarUrl: profile.avatar_asset_id ? `/api/community/media/${profile.avatar_asset_id}` : null,
          creatorTitle: profile.creator_title || "",
          role: viewer.role,
        },
        createdAt: now,
        updatedAt: now,
      },
    },
    { status: 201 },
  );
}

export async function deleteMoment({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "动态不存在", 404);
  const row = await env.DB.prepare("SELECT id, author_id, status FROM community_moments WHERE id = ?").bind(id).first();
  if (!row || row.status === "deleted") throw new ApiError("NOT_FOUND", "动态不存在", 404);
  if (row.author_id !== viewer.id && !viewer.staff) {
    throw new ApiError("FORBIDDEN", "只能删除自己的动态", 403);
  }
  await env.DB.prepare("UPDATE community_moments SET status = 'deleted', updated_at = ? WHERE id = ?")
    .bind(Date.now(), id)
    .run();
  return ok({ deleted: true, id });
}

async function loadActiveMoment(env, id, viewer) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "动态不存在", 404);
  const row = await env.DB.prepare("SELECT * FROM community_moments WHERE id = ? AND status = 'active'").bind(id).first();
  if (!row) throw new ApiError("NOT_FOUND", "动态不存在", 404);
  if (viewer?.id && (await isBlockedEither(env, viewer.id, row.author_id))) {
    throw new ApiError("NOT_FOUND", "动态不存在", 404);
  }
  if (row.visibility === "followers" && row.author_id !== viewer?.id && !viewer?.staff) {
    const follows = viewer?.id ? await isFollowing(env, viewer.id, row.author_id) : false;
    if (!follows) throw new ApiError("FORBIDDEN", "该动态仅对关注者可见", 403);
  }
  return row;
}

async function recomputeMomentCounters(env, momentId) {
  const [likes, replies] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM community_moment_likes WHERE moment_id = ?").bind(momentId).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM community_moment_replies WHERE moment_id = ? AND status = 'visible'")
      .bind(momentId)
      .first(),
  ]);
  const likeCount = Number(likes?.n || 0);
  const replyCount = Number(replies?.n || 0);
  await env.DB.prepare("UPDATE community_moments SET like_count = ?, reply_count = ? WHERE id = ?")
    .bind(likeCount, replyCount, momentId)
    .run();
  return { likeCount, replyCount };
}

export async function likeMoment({ env, viewer, id }) {
  const moment = await loadActiveMoment(env, id, viewer);
  await withDbRetry(() =>
    env.DB.prepare(
      "INSERT INTO community_moment_likes (moment_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    )
      .bind(id, viewer.id, Date.now())
      .run(),
  );
  const counters = await recomputeMomentCounters(env, id);
  if (moment.author_id !== viewer.id) {
    await notify(env, {
      userId: moment.author_id,
      type: "moment_like",
      actorId: viewer.id,
      payload: { momentId: id, excerpt: moment.content.slice(0, 80) },
    });
  }
  return ok({ liked: true, likeCount: counters.likeCount });
}

export async function unlikeMoment({ env, viewer, id }) {
  await loadActiveMoment(env, id, viewer);
  await env.DB.prepare("DELETE FROM community_moment_likes WHERE moment_id = ? AND user_id = ?")
    .bind(id, viewer.id)
    .run();
  const counters = await recomputeMomentCounters(env, id);
  return ok({ liked: false, likeCount: counters.likeCount });
}

export async function listMomentReplies({ env, viewer, id, url }) {
  await loadActiveMoment(env, id, viewer);
  const page = pageParams(url, { defaultLimit: 30, maxLimit: 60 });
  const rows = await env.DB.prepare(
    `SELECT r.*,
            u.id AS author_id,
            u.role AS author_user_role,
            u.github_username AS author_username,
            COALESCE(pr.display_name, u.display_name, u.github_username) AS author_display_name,
            pr.avatar_asset_id AS author_avatar_asset_id,
            COALESCE(pr.creator_title, '') AS author_creator_title,
            cr.role AS author_moderator_role,
            COALESCE(rpr.display_name, ru.display_name, ru.github_username) AS reply_to_name
       FROM community_moment_replies r
       JOIN users u ON u.id = r.author_id
       LEFT JOIN community_profiles pr ON pr.user_id = u.id
       LEFT JOIN community_roles cr ON cr.user_id = u.id
       LEFT JOIN users ru ON ru.id = r.reply_to_user_id
       LEFT JOIN community_profiles rpr ON rpr.user_id = ru.id
      WHERE r.moment_id = ? AND r.status = 'visible'
      ORDER BY r.created_at ASC
      LIMIT ? OFFSET ?`,
  )
    .bind(id, page.limit, page.offset)
    .all();

  const items = (rows.results || []).map((row) => ({
    id: row.id,
    momentId: row.moment_id,
    body: row.body,
    replyToUserId: row.reply_to_user_id || null,
    replyToName: row.reply_to_name || null,
    canDelete: Boolean(viewer?.id && (row.author_id === viewer.id || viewer.staff)),
    author: mapUserBrief(row, "author_"),
    createdAt: Number(row.created_at),
  }));
  return ok({ items, page: page.page, hasMore: items.length >= page.limit });
}

export async function createMomentReply({ env, request, session, viewer, id }) {
  await assertCommentAllowed(env, viewer.id);
  const moment = await loadActiveMoment(env, id, viewer);
  const body = await readJson(request, 12 * 1024);
  const text = filterSocialText(body?.body, { maxLen: 500, label: "回复内容" });
  const replyToUserId = body?.replyToUserId && UUID.test(String(body.replyToUserId)) ? String(body.replyToUserId) : null;

  const replyId = crypto.randomUUID();
  const now = Date.now();
  const profile = await ensureProfile(env, session.user);

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_moment_replies (id, moment_id, author_id, reply_to_user_id, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'visible', ?)`,
    )
      .bind(replyId, id, viewer.id, replyToUserId, text, now)
      .run(),
  );

  const counters = await recomputeMomentCounters(env, id);

  if (moment.author_id !== viewer.id) {
    await notify(env, {
      userId: moment.author_id,
      type: "moment_reply",
      actorId: viewer.id,
      payload: { momentId: id, excerpt: text.slice(0, 120) },
    });
  }
  if (replyToUserId && replyToUserId !== viewer.id && replyToUserId !== moment.author_id) {
    const blocked = await isBlockedEither(env, viewer.id, replyToUserId);
    const targetExists = !blocked && Boolean(await getCreatorRow(env, replyToUserId));
    if (targetExists) {
      await notify(env, {
        userId: replyToUserId,
        type: "moment_reply",
        actorId: viewer.id,
        payload: { momentId: id, excerpt: text.slice(0, 120) },
      });
    }
  }
  await notifyMentions(env, {
    text,
    actorId: viewer.id,
    payload: { kind: "moment_reply", momentId: id, excerpt: text.slice(0, 120) },
  });

  return ok(
    {
      reply: {
        id: replyId,
        momentId: id,
        body: text,
        replyToUserId,
        replyToName: null,
        canDelete: true,
        author: {
          id: viewer.id,
          displayName: profile.display_name,
          avatarUrl: profile.avatar_asset_id ? `/api/community/media/${profile.avatar_asset_id}` : null,
          creatorTitle: profile.creator_title || "",
          role: viewer.role,
        },
        createdAt: now,
      },
      replyCount: counters.replyCount,
    },
    { status: 201 },
  );
}

export async function deleteMomentReply({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "回复不存在", 404);
  const row = await env.DB.prepare(
    `SELECT r.id, r.moment_id, r.author_id, m.author_id AS moment_author_id
       FROM community_moment_replies r
       JOIN community_moments m ON m.id = r.moment_id
      WHERE r.id = ? AND r.status = 'visible'`,
  )
    .bind(id)
    .first();
  if (!row) throw new ApiError("NOT_FOUND", "回复不存在", 404);
  if (row.author_id !== viewer.id && row.moment_author_id !== viewer.id && !viewer.staff) {
    throw new ApiError("FORBIDDEN", "没有权限删除这条回复", 403);
  }
  await env.DB.prepare("UPDATE community_moment_replies SET status = 'deleted' WHERE id = ?").bind(id).run();
  const counters = await recomputeMomentCounters(env, row.moment_id);
  return ok({ deleted: true, id, replyCount: counters.replyCount });
}

/* ============================================================
   站内私信（Direct Messages）
   ============================================================ */

export async function listConversations({ env, viewer }) {
  const rows = await env.DB.prepare(
    `SELECT m.*,
            CASE WHEN m.sender_id = ? THEN m.recipient_id ELSE m.sender_id END AS peer_id
       FROM community_messages m
      WHERE (m.sender_id = ? AND m.deleted_by_sender = 0)
         OR (m.recipient_id = ? AND m.deleted_by_recipient = 0)
      ORDER BY m.created_at DESC
      LIMIT 400`,
  )
    .bind(viewer.id, viewer.id, viewer.id)
    .all();

  /** @type {Map<string, { peerId: string, lastMessage: any, unread: number }>} */
  const convMap = new Map();
  for (const row of rows.results || []) {
    const peerId = row.peer_id;
    let conv = convMap.get(peerId);
    if (!conv) {
      conv = {
        peerId,
        lastMessage: {
          id: row.id,
          body: row.body,
          senderId: row.sender_id,
          createdAt: Number(row.created_at),
        },
        unread: 0,
      };
      convMap.set(peerId, conv);
    }
    if (row.recipient_id === viewer.id && !row.read_at) {
      conv.unread += 1;
    }
  }

  const peerIds = [...convMap.keys()].slice(0, 50);
  if (!peerIds.length) {
    return ok({ items: [], totalUnread: 0 });
  }

  const placeholders = peerIds.map(() => "?").join(", ");
  const [peerRows, followingRows, followerRows] = await Promise.all([
    env.DB.prepare(
      `SELECT u.id, u.role AS user_role, u.github_username AS username, u.status,
              COALESCE(pr.display_name, u.display_name, u.github_username) AS display_name,
              pr.avatar_asset_id, COALESCE(pr.creator_title, '') AS creator_title,
              cr.role AS moderator_role
         FROM users u
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
         LEFT JOIN community_roles cr ON cr.user_id = u.id
        WHERE u.id IN (${placeholders})`,
    )
      .bind(...peerIds)
      .all(),
    env.DB.prepare(
      `SELECT following_id FROM community_follows WHERE follower_id = ? AND following_id IN (${placeholders})`,
    )
      .bind(viewer.id, ...peerIds)
      .all(),
    env.DB.prepare(
      `SELECT follower_id FROM community_follows WHERE following_id = ? AND follower_id IN (${placeholders})`,
    )
      .bind(viewer.id, ...peerIds)
      .all(),
  ]);

  const peerById = new Map((peerRows.results || []).map((r) => [r.id, r]));
  const iFollow = new Set((followingRows.results || []).map((r) => r.following_id));
  const followsMe = new Set((followerRows.results || []).map((r) => r.follower_id));

  let totalUnread = 0;
  const items = [];
  for (const peerId of peerIds) {
    const conv = convMap.get(peerId);
    const peer = peerById.get(peerId);
    if (!conv || !peer || peer.status !== "active") continue;
    totalUnread += conv.unread;
    items.push({
      peer: {
        id: peer.id,
        displayName: peer.display_name || peer.username || "创作者",
        avatarUrl: peer.avatar_asset_id ? `/api/community/media/${peer.avatar_asset_id}` : null,
        creatorTitle: peer.creator_title || "",
        role: peer.user_role === "admin" ? "admin" : peer.moderator_role ? "moderator" : "member",
      },
      lastMessage: conv.lastMessage,
      unread: conv.unread,
      isFollowing: iFollow.has(peerId),
      isMutual: iFollow.has(peerId) && followsMe.has(peerId),
    });
  }

  return ok({ items, totalUnread });
}

export async function getConversationMessages({ env, viewer, targetId, url }) {
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  if (targetId === viewer.id) bad("不能与自己发起私信会话");
  const peer = await getCreatorRow(env, targetId);
  if (!peer || peer.status !== "active") throw new ApiError("NOT_FOUND", "用户不存在", 404);

  const page = pageParams(url, { defaultLimit: 40, maxLimit: 80 });
  const key = conversationKey(viewer.id, targetId);
  const now = Date.now();

  // 将对方发来的未读消息标记为已读
  await env.DB.prepare(
    `UPDATE community_messages
        SET read_at = ?
      WHERE conversation_key = ? AND recipient_id = ? AND read_at IS NULL`,
  )
    .bind(now, key, viewer.id)
    .run();

  const [rows, iFollow, followsMe, blockedByMe, blockedByPeer] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM community_messages
        WHERE conversation_key = ?
          AND ((sender_id = ? AND deleted_by_sender = 0) OR (recipient_id = ? AND deleted_by_recipient = 0))
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?`,
    )
      .bind(key, viewer.id, viewer.id, page.limit, page.offset)
      .all(),
    isFollowing(env, viewer.id, targetId),
    isFollowing(env, targetId, viewer.id),
    isBlocking(env, viewer.id, targetId),
    isBlocking(env, targetId, viewer.id),
  ]);

  const messages = (rows.results || [])
    .map((r) => ({
      id: r.id,
      senderId: r.sender_id,
      recipientId: r.recipient_id,
      isSelf: r.sender_id === viewer.id,
      body: r.body,
      readAt: r.read_at ? Number(r.read_at) : null,
      createdAt: Number(r.created_at),
    }))
    .reverse();

  return ok({
    peer: {
      id: peer.id,
      displayName: peer.display_name,
      avatarUrl: peer.avatar_asset_id ? `/api/community/media/${peer.avatar_asset_id}` : null,
      creatorTitle: peer.creator_title || "",
      role: peer.role === "admin" ? "admin" : peer.moderator_role ? "moderator" : "member",
    },
    isFollowing: iFollow,
    isMutual: iFollow && followsMe,
    isBlocked: blockedByMe,
    blockedByPeer,
    messages,
    page: page.page,
    hasMore: (rows.results || []).length >= page.limit,
  });
}

export async function sendDirectMessage({ env, request, viewer, targetId }) {
  await assertCommentAllowed(env, viewer.id);
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  if (targetId === viewer.id) bad("不能给自己发送私信");
  const peer = await getCreatorRow(env, targetId);
  if (!peer || peer.status !== "active") throw new ApiError("NOT_FOUND", "用户不存在", 404);

  if (await isBlocking(env, viewer.id, targetId)) {
    throw new ApiError("USER_BLOCKED", "你已屏蔽该用户，取消屏蔽后才能发送私信", 403);
  }
  if (await isBlocking(env, targetId, viewer.id)) {
    throw new ApiError("BLOCKED_BY_USER", "对方已屏蔽私信，暂时无法发送", 403);
  }

  const since = Date.now() - 24 * 60 * 60 * 1000;
  const quotaRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM community_messages WHERE sender_id = ? AND created_at >= ?",
  )
    .bind(viewer.id, since)
    .first();
  if (Number(quotaRow?.n || 0) >= MAX_MESSAGES_PER_DAY) {
    throw new ApiError("QUOTA_EXCEEDED", `每天最多发送 ${MAX_MESSAGES_PER_DAY} 条私信`, 429);
  }

  const body = await readJson(request, 12 * 1024);
  const text = filterSocialText(body?.body, { maxLen: 1000, label: "私信内容" });
  const id = crypto.randomUUID();
  const now = Date.now();
  const key = conversationKey(viewer.id, targetId);

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_messages (id, conversation_key, sender_id, recipient_id, body, read_at, deleted_by_sender, deleted_by_recipient, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 0, 0, ?)`,
    )
      .bind(id, key, viewer.id, targetId, text, now)
      .run(),
  );

  await notify(env, {
    userId: targetId,
    type: "direct_message",
    actorId: viewer.id,
    payload: { senderId: viewer.id, excerpt: text.slice(0, 100) },
  });

  return ok(
    {
      message: {
        id,
        senderId: viewer.id,
        recipientId: targetId,
        isSelf: true,
        body: text,
        readAt: null,
        createdAt: now,
      },
    },
    { status: 201 },
  );
}

export async function deleteDirectMessage({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "消息不存在", 404);
  const row = await env.DB.prepare("SELECT id, sender_id, recipient_id FROM community_messages WHERE id = ?")
    .bind(id)
    .first();
  if (!row) throw new ApiError("NOT_FOUND", "消息不存在", 404);
  if (row.sender_id === viewer.id) {
    await env.DB.prepare("UPDATE community_messages SET deleted_by_sender = 1 WHERE id = ?").bind(id).run();
    return ok({ deleted: true, id });
  }
  if (row.recipient_id === viewer.id) {
    await env.DB.prepare("UPDATE community_messages SET deleted_by_recipient = 1 WHERE id = ?").bind(id).run();
    return ok({ deleted: true, id });
  }
  throw new ApiError("FORBIDDEN", "只能删除自己的私信记录", 403);
}

export async function messagesUnreadHandler({ env, viewer }) {
  const unread = await unreadMessageCount(env, viewer.id);
  return ok({ unread });
}

/* ============================================================
   关注 / 粉丝列表 与 屏蔽管理
   ============================================================ */

export async function creatorFollowers({ env, viewer, targetId, url }) {
  return listFollowRelation({ env, viewer, targetId, url, direction: "followers" });
}

export async function creatorFollowing({ env, viewer, targetId, url }) {
  return listFollowRelation({ env, viewer, targetId, url, direction: "following" });
}

async function listFollowRelation({ env, viewer, targetId, url, direction }) {
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "创作者不存在", 404);
  const target = await getCreatorRow(env, targetId);
  if (!target || target.status !== "active") throw new ApiError("NOT_FOUND", "创作者不存在", 404);
  if (target.visibility === "private" && viewer?.id !== targetId && !viewer?.staff) {
    throw new ApiError("PROFILE_PRIVATE", "该创作者将主页设为私密", 403);
  }

  const page = pageParams(url, { defaultLimit: 24, maxLimit: 48 });
  const joinCol = direction === "followers" ? "f.follower_id" : "f.following_id";
  const filterCol = direction === "followers" ? "f.following_id" : "f.follower_id";

  const viewerFollowSelect = viewer?.id
    ? `EXISTS (SELECT 1 FROM community_follows vf WHERE vf.follower_id = ? AND vf.following_id = u.id) AS viewer_following,
       EXISTS (SELECT 1 FROM community_follows mf WHERE mf.follower_id = u.id AND mf.following_id = ?) AS follows_viewer`
    : "0 AS viewer_following, 0 AS follows_viewer";
  const binds = viewer?.id ? [viewer.id, viewer.id, targetId] : [targetId];

  const [rows, totalRow] = await Promise.all([
    env.DB.prepare(
      `SELECT u.id, u.role AS user_role, u.github_username AS username,
              COALESCE(pr.display_name, u.display_name, u.github_username) AS display_name,
              COALESCE(pr.bio, '') AS bio,
              COALESCE(pr.creator_title, '') AS creator_title,
              pr.avatar_asset_id,
              cr.role AS moderator_role,
              f.created_at AS followed_at,
              ${viewerFollowSelect}
         FROM community_follows f
         JOIN users u ON u.id = ${joinCol}
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
         LEFT JOIN community_roles cr ON cr.user_id = u.id
        WHERE ${filterCol} = ? AND u.status = 'active'
        ORDER BY f.created_at DESC
        LIMIT ? OFFSET ?`,
    )
      .bind(...binds, page.limit, page.offset)
      .all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total
         FROM community_follows f
         JOIN users u ON u.id = ${joinCol}
        WHERE ${filterCol} = ? AND u.status = 'active'`,
    )
      .bind(targetId)
      .first(),
  ]);

  const items = (rows.results || []).map((row) => ({
    id: row.id,
    displayName: row.display_name || row.username || "创作者",
    bio: row.bio || "",
    creatorTitle: row.creator_title || "",
    avatarUrl: row.avatar_asset_id ? `/api/community/media/${row.avatar_asset_id}` : null,
    role: row.user_role === "admin" ? "admin" : row.moderator_role ? "moderator" : "member",
    isSelf: Boolean(viewer?.id && row.id === viewer.id),
    isFollowing: Boolean(row.viewer_following),
    isMutual: Boolean(row.viewer_following && row.follows_viewer),
    followedAt: Number(row.followed_at),
  }));

  const total = Number(totalRow?.total || 0);
  return ok({
    items,
    total,
    page: page.page,
    hasMore: page.offset + items.length < total,
  });
}

export async function blockCreator({ env, viewer, targetId }) {
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  if (targetId === viewer.id) bad("不能屏蔽自己");
  const target = await getCreatorRow(env, targetId);
  if (!target || target.status !== "active") throw new ApiError("NOT_FOUND", "用户不存在", 404);

  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(
      "INSERT INTO community_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    )
      .bind(viewer.id, targetId, now)
      .run(),
  );
  // 屏蔽同时解除双方关注关系
  await env.DB.prepare(
    `DELETE FROM community_follows
      WHERE (follower_id = ? AND following_id = ?)
         OR (follower_id = ? AND following_id = ?)`,
  )
    .bind(viewer.id, targetId, targetId, viewer.id)
    .run();

  return ok({ blocked: true, userId: targetId });
}

export async function unblockCreator({ env, viewer, targetId }) {
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  await env.DB.prepare("DELETE FROM community_blocks WHERE blocker_id = ? AND blocked_id = ?")
    .bind(viewer.id, targetId)
    .run();
  return ok({ blocked: false, userId: targetId });
}

export async function myBlocks({ env, viewer }) {
  const rows = await env.DB.prepare(
    `SELECT u.id, u.role AS user_role, u.github_username AS username,
            COALESCE(pr.display_name, u.display_name, u.github_username) AS display_name,
            pr.avatar_asset_id, COALESCE(pr.creator_title, '') AS creator_title,
            cr.role AS moderator_role, b.created_at AS blocked_at
       FROM community_blocks b
       JOIN users u ON u.id = b.blocked_id
       LEFT JOIN community_profiles pr ON pr.user_id = u.id
       LEFT JOIN community_roles cr ON cr.user_id = u.id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC
      LIMIT 100`,
  )
    .bind(viewer.id)
    .all();

  const items = (rows.results || []).map((row) => ({
    id: row.id,
    displayName: row.display_name || row.username || "创作者",
    avatarUrl: row.avatar_asset_id ? `/api/community/media/${row.avatar_asset_id}` : null,
    creatorTitle: row.creator_title || "",
    role: row.user_role === "admin" ? "admin" : row.moderator_role ? "moderator" : "member",
    blockedAt: Number(row.blocked_at),
  }));
  return ok({ items });
}

/* ================================================================== */
/* 用户发现与好友搜索                                                   */
/* ================================================================== */

export async function discoverUsers({ env, viewer, url }) {
  const q = cleanText(url.searchParams.get("q") || "", 60);
  const rawLimit = Number.parseInt(url.searchParams.get("limit") || "18", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(36, Math.max(1, rawLimit)) : 18;

  const where = ["u.status = 'active'"];
  const binds = [];

  if (viewer.id) {
    where.push("u.id != ?");
    binds.push(viewer.id);
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
             OR (b.blocker_id = u.id AND b.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
  }

  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    where.push(
      `(COALESCE(pr.display_name, u.display_name, '') LIKE ? ESCAPE '\\'
        OR COALESCE(u.github_username, '') LIKE ? ESCAPE '\\'
        OR COALESCE(pr.bio, '') LIKE ? ESCAPE '\\'
        OR COALESCE(pr.creator_title, '') LIKE ? ESCAPE '\\')`,
    );
    binds.push(pattern, pattern, pattern, pattern);
  }

  const followSelect = viewer.id
    ? `EXISTS (SELECT 1 FROM community_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id) AS viewer_following,
       EXISTS (SELECT 1 FROM community_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) AS follows_viewer`
    : "0 AS viewer_following, 0 AS follows_viewer";
  const selectBinds = viewer.id ? [viewer.id, viewer.id, ...binds] : [...binds];

  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT u.id, u.role AS user_role, u.github_username AS username,
              COALESCE(pr.display_name, u.display_name, u.github_username, '创作者') AS display_name,
              pr.avatar_asset_id, COALESCE(pr.bio, '') AS bio,
              COALESCE(pr.creator_title, '') AS creator_title,
              cr.role AS moderator_role,
              (SELECT COUNT(*) FROM community_follows cf WHERE cf.following_id = u.id) AS follower_count,
              (SELECT COUNT(*) FROM community_moments cm WHERE cm.author_id = u.id AND cm.status = 'active' AND cm.visibility = 'public') AS moment_count,
              ${followSelect}
         FROM users u
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
         LEFT JOIN community_roles cr ON cr.user_id = u.id
        WHERE ${where.join(" AND ")}
        ORDER BY follower_count DESC, moment_count DESC, u.created_at DESC
        LIMIT ?`,
    )
      .bind(...selectBinds, limit)
      .all(),
  );

  const items = (rows.results || []).map((row) => ({
    id: row.id,
    displayName: row.display_name || row.username || "创作者",
    username: row.username || null,
    avatarUrl: row.avatar_asset_id ? `/api/community/media/${row.avatar_asset_id}` : null,
    bio: row.bio || "",
    creatorTitle: row.creator_title || "",
    role: row.user_role === "admin" ? "admin" : row.moderator_role ? "moderator" : "member",
    followerCount: Number(row.follower_count || 0),
    momentCount: Number(row.moment_count || 0),
    isFollowing: Boolean(row.viewer_following),
    isMutual: Boolean(row.viewer_following) && Boolean(row.follows_viewer),
  }));

  return ok({ items, query: q });
}
