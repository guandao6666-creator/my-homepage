/**
 * Guandao OS 1.2 · 星光漂流瓶（Drift Bottle）后端
 *
 * 玩法闭环：
 * - 扔瓶：写下心情/许愿/灵感/提问/祝福（支持匿名或实名）投入星海；
 * - 捞瓶：随机捞起一只活跃漂流瓶（自动跳过已屏蔽用户，优先跳过自己的瓶子）；
 * - 共鸣：点亮/取消瓶子星光；
 * - 回信：给捞到的瓶子写一封回信（支持匿名），原主人立即收到站内互动通知；
 * - 我的瓶子：查看我扔出的瓶子及其收到的所有回信。
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const BOTTLE_TOPICS = {
  wish: { emoji: "🌠", label: "许愿" },
  mood: { emoji: "🌙", label: "心事" },
  idea: { emoji: "💡", label: "灵感" },
  question: { emoji: "❓", label: "提问" },
  blessing: { emoji: "🍀", label: "祝福" },
};

export const BOTTLE_TOPIC_KEYS = Object.keys(BOTTLE_TOPICS);

/** 归一化主题标签，非法值回退为 wish。 */
export function normalizeBottleTopic(raw) {
  const key = String(raw || "wish").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BOTTLE_TOPICS, key) ? key : "wish";
}

/** 校验并清洗漂流瓶正文（2~280 字）。 */
export function normalizeBottleContent(raw, maxLen = 280) {
  const text = cleanText(raw, maxLen);
  if (!text || text.length < 2) {
    throw new ApiError("INVALID_INPUT", "内容至少需要 2 个字", 400);
  }
  return text;
}

/** 格式化作者信息：匿名时隐藏真实身份（仅本人查看自己的瓶子时附带 isOwn 标记）。 */
export function formatBottleAuthor(row, viewerId) {
  const isOwn = Boolean(viewerId && row.author_id === viewerId);
  const anonymous = Number(row.anonymous || 0) === 1;
  if (anonymous) {
    return {
      isOwn,
      anonymous: true,
      author: {
        id: null,
        handle: "anonymous",
        displayName: isOwn ? "匿名旅人（我）" : "匿名星海旅人",
        avatarUrl: null,
      },
    };
  }
  return {
    isOwn,
    anonymous: false,
    author: {
      id: row.author_id,
      handle: row.handle || "user",
      displayName: row.display_name || row.handle || "旅人",
      avatarUrl: row.avatar_url || null,
    },
  };
}

function mapBottleRow(row, viewerId, { starredByMe = false, replies = [] } = {}) {
  const topicKey = normalizeBottleTopic(row.topic);
  const meta = BOTTLE_TOPICS[topicKey];
  const { isOwn, anonymous, author } = formatBottleAuthor(row, viewerId);
  return {
    id: row.id,
    topic: topicKey,
    topicLabel: meta.label,
    topicEmoji: meta.emoji,
    content: row.content,
    anonymous,
    isOwn,
    author,
    starCount: Number(row.star_count || 0),
    replyCount: Number(row.reply_count || 0),
    starredByMe: Boolean(starredByMe),
    createdAt: Number(row.created_at || 0),
    replies,
  };
}

function mapReplyRow(row, viewerId) {
  const { isOwn, anonymous, author } = formatBottleAuthor(row, viewerId);
  return {
    id: row.id,
    bottleId: row.bottle_id,
    content: row.content,
    anonymous,
    isOwn,
    author,
    createdAt: Number(row.created_at || 0),
  };
}

async function listRepliesForBottles(env, bottleIds, viewerId) {
  const map = new Map();
  if (!bottleIds.length) return map;
  const placeholders = bottleIds.map(() => "?").join(", ");
  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT r.id, r.bottle_id, r.author_id, r.content, r.anonymous, r.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_drift_bottle_replies r
         LEFT JOIN creator_profiles p ON p.user_id = r.author_id
        WHERE r.bottle_id IN (${placeholders})
        ORDER BY r.created_at ASC
        LIMIT 200`,
    )
      .bind(...bottleIds)
      .all(),
  );
  for (const row of rows?.results || []) {
    const arr = map.get(row.bottle_id) || [];
    if (arr.length < 20) arr.push(mapReplyRow(row, viewerId));
    map.set(row.bottle_id, arr);
  }
  return map;
}

async function isStarredBy(env, bottleId, viewerId) {
  if (!viewerId) return false;
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT 1 AS ok FROM community_drift_bottle_stars WHERE bottle_id = ? AND user_id = ?`,
    )
      .bind(bottleId, viewerId)
      .first(),
  );
  return Boolean(row);
}

/* ============================================================
   GET /api/community/bottles/stats
   ============================================================ */

export async function getBottleStats({ env, viewer }) {
  const viewerId = viewer?.user?.id || null;
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_drift_bottles WHERE status = 'active') AS totalBottles,
           (SELECT COUNT(*) FROM community_drift_bottle_replies) AS totalReplies`,
      ).first(),
    );

    let featured = null;
    const sample = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT b.id, b.author_id, b.topic, b.content, b.anonymous, b.star_count, b.reply_count, b.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_drift_bottles b
           LEFT JOIN creator_profiles p ON p.user_id = b.author_id
          WHERE b.status = 'active'
          ORDER BY b.created_at DESC
          LIMIT 8`,
      ).all(),
    );
    const list = sample?.results || [];
    for (const row of list) {
      if (viewerId && (await isBlockedEither(env, viewerId, row.author_id))) continue;
      featured = mapBottleRow(row, viewerId);
      break;
    }

    return ok({
      totalBottles: Number(counts?.totalBottles || 0),
      totalReplies: Number(counts?.totalReplies || 0),
      topics: BOTTLE_TOPICS,
      featured,
    });
  } catch {
    return ok({
      totalBottles: 0,
      totalReplies: 0,
      topics: BOTTLE_TOPICS,
      featured: null,
    });
  }
}

/* ============================================================
   GET /api/community/bottles/pick
   ============================================================ */

export async function pickDriftBottle({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const excludeId = url?.searchParams?.get("exclude") || "";
  const topicFilter = url?.searchParams?.get("topic") || "";
  const hasTopic = topicFilter && Object.prototype.hasOwnProperty.call(BOTTLE_TOPICS, topicFilter);

  try {
    const conds = ["b.status = 'active'"];
    const binds = [];
    if (hasTopic) {
      conds.push("b.topic = ?");
      binds.push(topicFilter);
    }
    const rows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT b.id, b.author_id, b.topic, b.content, b.anonymous, b.star_count, b.reply_count, b.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_drift_bottles b
           LEFT JOIN creator_profiles p ON p.user_id = b.author_id
          WHERE ${conds.join(" AND ")}
          ORDER BY b.created_at DESC
          LIMIT 60`,
      )
        .bind(...binds)
        .all(),
    );

    const candidates = [];
    for (const row of rows?.results || []) {
      if (viewerId && (await isBlockedEither(env, viewerId, row.author_id))) continue;
      candidates.push(row);
    }
    if (!candidates.length) {
      return ok({ bottle: null, topics: BOTTLE_TOPICS });
    }

    // 优先跳过自己扔的与上一只刚捞到的瓶子
    let pool = candidates.filter((r) => (!viewerId || r.author_id !== viewerId) && r.id !== excludeId);
    if (!pool.length) pool = candidates.filter((r) => r.id !== excludeId);
    if (!pool.length) pool = candidates;

    const picked = pool[Math.floor(Math.random() * pool.length)];
    const [starred, repliesMap] = await Promise.all([
      isStarredBy(env, picked.id, viewerId),
      listRepliesForBottles(env, [picked.id], viewerId),
    ]);

    return ok({
      bottle: mapBottleRow(picked, viewerId, {
        starredByMe: starred,
        replies: repliesMap.get(picked.id) || [],
      }),
      topics: BOTTLE_TOPICS,
    });
  } catch {
    return ok({ bottle: null, topics: BOTTLE_TOPICS });
  }
}

/* ============================================================
   POST /api/community/bottles
   ============================================================ */

export async function throwDriftBottle({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, session.user);
  const body = await readJson(request, 8 * 1024);
  const topic = normalizeBottleTopic(body?.topic);
  const content = normalizeBottleContent(body?.content, 280);
  const anonymous = body?.anonymous ? 1 : 0;

  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_drift_bottles
        (id, author_id, topic, content, anonymous, star_count, reply_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, 'active', ?)`,
    )
      .bind(id, viewer.user.id, topic, content, anonymous, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT b.id, b.author_id, b.topic, b.content, b.anonymous, b.star_count, b.reply_count, b.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_drift_bottles b
         LEFT JOIN creator_profiles p ON p.user_id = b.author_id
        WHERE b.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ bottle: mapBottleRow(row, viewer.user.id) }, 201);
}

/* ============================================================
   GET /api/community/bottles/mine
   ============================================================ */

export async function listMyBottles({ env, viewer }) {
  const viewerId = viewer.user.id;
  try {
    const rows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT b.id, b.author_id, b.topic, b.content, b.anonymous, b.star_count, b.reply_count, b.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_drift_bottles b
           LEFT JOIN creator_profiles p ON p.user_id = b.author_id
          WHERE b.author_id = ? AND b.status = 'active'
          ORDER BY b.created_at DESC
          LIMIT 25`,
      )
        .bind(viewerId)
        .all(),
    );
    const list = rows?.results || [];
    const ids = list.map((r) => r.id);
    const repliesMap = await listRepliesForBottles(env, ids, viewerId);
    return ok({
      items: list.map((r) => mapBottleRow(r, viewerId, { replies: repliesMap.get(r.id) || [] })),
    });
  } catch {
    return ok({ items: [] });
  }
}

/* ============================================================
   POST /api/community/bottles/:id/star
   ============================================================ */

export async function toggleBottleStar({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "漂流瓶不存在", 404);
  const bottle = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, star_count, status FROM community_drift_bottles WHERE id = ?`,
    )
      .bind(id)
      .first(),
  );
  if (!bottle || bottle.status !== "active") {
    throw new ApiError("NOT_FOUND", "漂流瓶已消失在星海", 404);
  }
  if (await isBlockedEither(env, viewer.user.id, bottle.author_id)) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT 1 AS ok FROM community_drift_bottle_stars WHERE bottle_id = ? AND user_id = ?`,
    )
      .bind(id, viewer.user.id)
      .first(),
  );

  let starred = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(
        `DELETE FROM community_drift_bottle_stars WHERE bottle_id = ? AND user_id = ?`,
      )
        .bind(id, viewer.user.id)
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_drift_bottles SET star_count = MAX(0, star_count - 1) WHERE id = ?`,
      )
        .bind(id)
        .run(),
    );
  } else {
    starred = true;
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_drift_bottle_stars (bottle_id, user_id, created_at)
         VALUES (?, ?, ?)`,
      )
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_drift_bottles SET star_count = star_count + 1 WHERE id = ?`,
      )
        .bind(id)
        .run(),
    );
    if (bottle.author_id !== viewer.user.id) {
      await notify(env, {
        userId: bottle.author_id,
        actorId: viewer.user.id,
        type: "bottle_star",
        message: "点亮了你投入星海的漂流瓶 ✨",
      });
    }
  }

  const updated = await withDbRetry(() =>
    env.DB.prepare(`SELECT star_count FROM community_drift_bottles WHERE id = ?`).bind(id).first(),
  );
  return ok({
    id,
    starredByMe: starred,
    starCount: Number(updated?.star_count || 0),
  });
}

/* ============================================================
   POST /api/community/bottles/:id/reply
   ============================================================ */

export async function replyDriftBottle({ env, request, session, viewer, id }) {
  assertCommentAllowed(viewer);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "漂流瓶不存在", 404);
  await ensureProfile(env, session.user);

  const bottle = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, status FROM community_drift_bottles WHERE id = ?`,
    )
      .bind(id)
      .first(),
  );
  if (!bottle || bottle.status !== "active") {
    throw new ApiError("NOT_FOUND", "漂流瓶已消失在星海", 404);
  }
  if (await isBlockedEither(env, viewer.user.id, bottle.author_id)) {
    throw new ApiError("FORBIDDEN", "无法回复该用户的漂流瓶", 403);
  }

  const body = await readJson(request, 8 * 1024);
  const content = normalizeBottleContent(body?.content, 240);
  const anonymous = body?.anonymous ? 1 : 0;
  const replyId = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_drift_bottle_replies
        (id, bottle_id, author_id, content, anonymous, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(replyId, id, viewer.user.id, content, anonymous, now)
      .run(),
  );
  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_drift_bottles SET reply_count = reply_count + 1 WHERE id = ?`,
    )
      .bind(id)
      .run(),
  );

  if (bottle.author_id !== viewer.user.id) {
    await notify(env, {
      userId: bottle.author_id,
      actorId: anonymous ? null : viewer.user.id,
      type: "bottle_reply",
      message: `${anonymous ? "匿名星海旅人" : ""}给你的漂流瓶写了一封回信：${content.slice(0, 60)}`,
    });
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT r.id, r.bottle_id, r.author_id, r.content, r.anonymous, r.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_drift_bottle_replies r
         LEFT JOIN creator_profiles p ON p.user_id = r.author_id
        WHERE r.id = ?`,
    )
      .bind(replyId)
      .first(),
  );

  return ok({ reply: mapReplyRow(row, viewer.user.id) }, 201);
}

/* ============================================================
   DELETE /api/community/bottles/:id
   ============================================================ */

export async function deleteDriftBottle({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "漂流瓶不存在", 404);
  const bottle = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_drift_bottles WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!bottle || bottle.status !== "active") {
    throw new ApiError("NOT_FOUND", "漂流瓶不存在", 404);
  }
  const staff = viewer.role === "admin" || viewer.role === "moderator";
  if (bottle.author_id !== viewer.user.id && !staff) {
    throw new ApiError("FORBIDDEN", "只能收回自己扔出的漂流瓶", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_drift_bottles SET status = 'deleted' WHERE id = ?`)
      .bind(id)
      .run(),
  );
  return ok({ id, deleted: true });
}
