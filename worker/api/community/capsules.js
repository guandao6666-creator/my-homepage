/**
 * Guandao OS 1.4 · 时光胶囊（Time Capsule Vault）后端
 *
 * 严格服务端时间锁设计：
 * - 公开胶囊在 unlock_at > now 时，服务端绝不下发正文 content（返回 null + locked: true）；
 * - 到达解封时刻（unlock_at <= now）自动开放正文，社区成员可送出祝福；
 * - 私人胶囊（visibility = 'private'）仅作者本人可在「我的胶囊」查看，同样遵守时间锁直到解封；
 * - 所有写接口均经过登录、同源、内容长度与限流保护。
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;
const MIN_LOCK_MS = 60 * 1000; // 最短封存 1 分钟（方便体验与测试）
const MAX_LOCK_MS = 5 * 365 * 24 * 60 * 60 * 1000; // 最长封存 5 年

export const CAPSULE_MOODS = {
  hope: { emoji: "🌠", label: "期许" },
  memory: { emoji: "📷", label: "留念" },
  dream: { emoji: "🚀", label: "梦想" },
  gratitude: { emoji: "🌿", label: "感恩" },
  secret: { emoji: "🔐", label: "秘密" },
};

export function normalizeCapsuleMood(raw) {
  const key = String(raw || "hope").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CAPSULE_MOODS, key) ? key : "hope";
}

export function normalizeCapsuleVisibility(raw) {
  return String(raw || "public").trim().toLowerCase() === "private" ? "private" : "public";
}

export function validateUnlockAt(rawUnlockAt, now = Date.now()) {
  const ts = Number(rawUnlockAt);
  if (!Number.isFinite(ts)) {
    throw new ApiError("INVALID_INPUT", "请提供有效的解封时间", 400);
  }
  if (ts < now + MIN_LOCK_MS) {
    throw new ApiError("INVALID_INPUT", "解封时间至少需要在 1 分钟以后", 400);
  }
  if (ts > now + MAX_LOCK_MS) {
    throw new ApiError("INVALID_INPUT", "解封时间最长支持 5 年以内", 400);
  }
  return Math.floor(ts);
}

/** 格式化单枚胶囊：未到解封时间严格屏蔽正文内容。 */
export function serializeCapsule(row, viewerId, { cheeredByMe = false, now = Date.now() } = {}) {
  const unlockAt = Number(row.unlock_at || 0);
  const locked = unlockAt > now;
  const moodKey = normalizeCapsuleMood(row.mood);
  const moodMeta = CAPSULE_MOODS[moodKey];
  const isOwn = Boolean(viewerId && row.author_id === viewerId);
  return {
    id: row.id,
    title: row.title,
    content: locked ? null : row.content,
    locked,
    remainingMs: locked ? Math.max(0, unlockAt - now) : 0,
    mood: moodKey,
    moodEmoji: moodMeta.emoji,
    moodLabel: moodMeta.label,
    visibility: row.visibility === "private" ? "private" : "public",
    unlockAt,
    createdAt: Number(row.created_at || 0),
    cheerCount: Number(row.cheer_count || 0),
    cheeredByMe: Boolean(cheeredByMe),
    isOwn,
    author: {
      id: row.author_id,
      handle: row.handle || "traveler",
      displayName: row.display_name || row.handle || "时空旅人",
      avatarUrl: row.avatar_url || null,
    },
  };
}

async function loadCheeredSet(env, ids, viewerId) {
  const set = new Set();
  if (!viewerId || !ids.length) return set;
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT capsule_id FROM community_time_capsule_cheers
        WHERE user_id = ? AND capsule_id IN (${placeholders})`,
    )
      .bind(viewerId, ...ids)
      .all(),
  );
  for (const r of rows?.results || []) set.add(r.capsule_id);
  return set;
}

/* ============================================================
   GET /api/community/capsules/stats
   ============================================================ */

export async function getCapsuleStats({ env }) {
  const now = Date.now();
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_time_capsules WHERE status = 'active' AND visibility = 'public') AS totalPublic,
           (SELECT COUNT(*) FROM community_time_capsules WHERE status = 'active' AND visibility = 'public' AND unlock_at <= ?) AS unlockedCount,
           (SELECT COUNT(*) FROM community_time_capsules WHERE status = 'active' AND visibility = 'public' AND unlock_at > ?) AS sealedCount`,
      )
        .bind(now, now)
        .first(),
    );

    const nextRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_time_capsules c
           LEFT JOIN creator_profiles p ON p.user_id = c.author_id
          WHERE c.status = 'active' AND c.visibility = 'public' AND c.unlock_at > ?
          ORDER BY c.unlock_at ASC
          LIMIT 1`,
      )
        .bind(now)
        .first(),
    );

    return ok({
      totalPublic: Number(counts?.totalPublic || 0),
      unlockedCount: Number(counts?.unlockedCount || 0),
      sealedCount: Number(counts?.sealedCount || 0),
      moods: CAPSULE_MOODS,
      nextUnlock: nextRow ? serializeCapsule(nextRow, null, { now }) : null,
    });
  } catch {
    return ok({
      totalPublic: 0,
      unlockedCount: 0,
      sealedCount: 0,
      moods: CAPSULE_MOODS,
      nextUnlock: null,
    });
  }
}

/* ============================================================
   GET /api/community/capsules?filter=all|unlocked|sealed|mine
   ============================================================ */

export async function listTimeCapsules({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const filter = String(url?.searchParams?.get("filter") || "all").toLowerCase();
  const now = Date.now();

  if (filter === "mine" && !viewerId) {
    return ok({ items: [], moods: CAPSULE_MOODS });
  }

  try {
    let sql = "";
    const binds = [];
    if (filter === "mine") {
      sql = `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
                    p.handle, p.display_name, p.avatar_url
               FROM community_time_capsules c
               LEFT JOIN creator_profiles p ON p.user_id = c.author_id
              WHERE c.status = 'active' AND c.author_id = ?
              ORDER BY c.created_at DESC
              LIMIT 30`;
      binds.push(viewerId);
    } else if (filter === "unlocked") {
      sql = `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
                    p.handle, p.display_name, p.avatar_url
               FROM community_time_capsules c
               LEFT JOIN creator_profiles p ON p.user_id = c.author_id
              WHERE c.status = 'active' AND c.visibility = 'public' AND c.unlock_at <= ?
              ORDER BY c.unlock_at DESC
              LIMIT 30`;
      binds.push(now);
    } else if (filter === "sealed") {
      sql = `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
                    p.handle, p.display_name, p.avatar_url
               FROM community_time_capsules c
               LEFT JOIN creator_profiles p ON p.user_id = c.author_id
              WHERE c.status = 'active' AND c.visibility = 'public' AND c.unlock_at > ?
              ORDER BY c.unlock_at ASC
              LIMIT 30`;
      binds.push(now);
    } else {
      sql = `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
                    p.handle, p.display_name, p.avatar_url
               FROM community_time_capsules c
               LEFT JOIN creator_profiles p ON p.user_id = c.author_id
              WHERE c.status = 'active' AND c.visibility = 'public'
              ORDER BY c.created_at DESC
              LIMIT 30`;
    }

    const rows = await withDbRetry(() => env.DB.prepare(sql).bind(...binds).all());
    const visibleRows = [];
    for (const row of rows?.results || []) {
      if (viewerId && row.author_id !== viewerId && (await isBlockedEither(env, viewerId, row.author_id))) {
        continue;
      }
      visibleRows.push(row);
    }

    const cheeredSet = await loadCheeredSet(
      env,
      visibleRows.map((r) => r.id),
      viewerId,
    );

    return ok({
      items: visibleRows.map((r) =>
        serializeCapsule(r, viewerId, { cheeredByMe: cheeredSet.has(r.id), now }),
      ),
      moods: CAPSULE_MOODS,
    });
  } catch {
    return ok({ items: [], moods: CAPSULE_MOODS });
  }
}

/* ============================================================
   POST /api/community/capsules
   ============================================================ */

export async function createTimeCapsule({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, session.user);
  const body = await readJson(request, 12 * 1024);

  const title = cleanText(body?.title, 60);
  if (!title || title.length < 2) {
    throw new ApiError("INVALID_INPUT", "胶囊标题至少需要 2 个字", 400);
  }
  const content = cleanText(body?.content, 800);
  if (!content || content.length < 4) {
    throw new ApiError("INVALID_INPUT", "胶囊信件正文至少需要 4 个字", 400);
  }
  const mood = normalizeCapsuleMood(body?.mood);
  const visibility = normalizeCapsuleVisibility(body?.visibility);
  const now = Date.now();
  const unlockAt = validateUnlockAt(body?.unlockAt, now);

  const id = crypto.randomUUID();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_time_capsules
        (id, author_id, title, content, mood, visibility, unlock_at, cheer_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'active', ?)`,
    )
      .bind(id, viewer.user.id, title, content, mood, visibility, unlockAt, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.id, c.author_id, c.title, c.content, c.mood, c.visibility, c.unlock_at, c.cheer_count, c.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_time_capsules c
         LEFT JOIN creator_profiles p ON p.user_id = c.author_id
        WHERE c.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ capsule: serializeCapsule(row, viewer.user.id, { now }) }, 201);
}

/* ============================================================
   POST /api/community/capsules/:id/cheer
   ============================================================ */

export async function toggleCapsuleCheer({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "时光胶囊不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, visibility, status FROM community_time_capsules WHERE id = ?`,
    )
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") {
    throw new ApiError("NOT_FOUND", "时光胶囊不存在", 404);
  }
  if (row.visibility === "private" && row.author_id !== viewer.user.id) {
    throw new ApiError("FORBIDDEN", "无权互动私密胶囊", 403);
  }
  if (await isBlockedEither(env, viewer.user.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT 1 AS ok FROM community_time_capsule_cheers WHERE capsule_id = ? AND user_id = ?`,
    )
      .bind(id, viewer.user.id)
      .first(),
  );

  let cheered = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(
        `DELETE FROM community_time_capsule_cheers WHERE capsule_id = ? AND user_id = ?`,
      )
        .bind(id, viewer.user.id)
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_time_capsules SET cheer_count = MAX(0, cheer_count - 1) WHERE id = ?`,
      )
        .bind(id)
        .run(),
    );
  } else {
    cheered = true;
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_time_capsule_cheers (capsule_id, user_id, created_at)
         VALUES (?, ?, ?)`,
      )
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_time_capsules SET cheer_count = cheer_count + 1 WHERE id = ?`,
      )
        .bind(id)
        .run(),
    );
  }

  const updated = await withDbRetry(() =>
    env.DB.prepare(`SELECT cheer_count FROM community_time_capsules WHERE id = ?`).bind(id).first(),
  );
  return ok({
    id,
    cheeredByMe: cheered,
    cheerCount: Number(updated?.cheer_count || 0),
  });
}

/* ============================================================
   DELETE /api/community/capsules/:id
   ============================================================ */

export async function deleteTimeCapsule({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "时光胶囊不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_time_capsules WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") {
    throw new ApiError("NOT_FOUND", "时光胶囊不存在", 404);
  }
  const staff = viewer.role === "admin" || viewer.role === "moderator";
  if (row.author_id !== viewer.user.id && !staff) {
    throw new ApiError("FORBIDDEN", "只能销毁自己封存的时光胶囊", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_time_capsules SET status = 'deleted' WHERE id = ?`)
      .bind(id)
      .run(),
  );
  return ok({ id, deleted: true });
}
