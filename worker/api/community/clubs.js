/**
 * Guandao OS 1.14 · 社区共读与书影音评（Community Book & Media Club）后端
 *
 * 定位：支持社区成员按「书籍 / 影视 / 公开课 / 播客 / 游戏」5 大媒介分享在读/已看完/想看清单，
 *       支持 1~5 星评分、进度更新、金句摘录与防剧透书评、同好共鸣推荐及站内通知联动。
 *
 * 路由：
 *   - GET    /api/community/clubs/stats                 公开统计与近期热门共读条目
 *   - GET    /api/community/clubs                       列表（mediaType/progress/sort/q/mine/page）
 *   - POST   /api/community/clubs                       发布新书影音条目
 *   - GET    /api/community/clubs/:id                   条目详情 + 书评/金句/进度笔记列表
 *   - PATCH  /api/community/clubs/:id                   作者/管理员更新进度状态、评分或推荐语
 *   - DELETE /api/community/clubs/:id                   作者/管理员删除条目
 *   - POST   /api/community/clubs/:id/endorse           切换「📖 想读/共鸣」推荐
 *   - POST   /api/community/clubs/:id/notes             发表书评 / 金句摘录 / 共读进度打卡
 *   - DELETE /api/community/clubs/notes/:noteId         作者/条目主人/管理员删除笔记
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const CLUB_MEDIA_TYPES = {
  book: { emoji: "📚", label: "书籍" },
  film: { emoji: "🎬", label: "影视" },
  course: { emoji: "🎓", label: "课程" },
  podcast: { emoji: "🎧", label: "播客" },
  game: { emoji: "🎮", label: "游戏" },
};

export const CLUB_PROGRESS_STATES = {
  reading: { emoji: "📖", label: "在读/在看" },
  finished: { emoji: "✅", label: "已看完" },
  wishlist: { emoji: "🔖", label: "想读/想看" },
};

export const CLUB_NOTE_KINDS = {
  review: { emoji: "📝", label: "读后感/短评" },
  quote: { emoji: "✨", label: "金句摘录" },
  progress: { emoji: "📌", label: "共读进度" },
};

export function normalizeClubMediaType(raw) {
  const key = String(raw || "book").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CLUB_MEDIA_TYPES, key) ? key : "book";
}

export function normalizeClubProgress(raw) {
  const key = String(raw || "reading").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CLUB_PROGRESS_STATES, key) ? key : "reading";
}

export function normalizeClubNoteKind(raw) {
  const key = String(raw || "review").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CLUB_NOTE_KINDS, key) ? key : "review";
}

export function normalizeClubRating(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(5, n));
}

export function normalizeClubYear(raw) {
  if (raw === undefined || raw === null || raw === "") return 0;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1800 || n > 2100) return 0;
  return n;
}

export function sanitizeClubHttpsUrl(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 320) {
    throw new ApiError("BAD_REQUEST", "参考链接长度不能超过 320 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("BAD_REQUEST", "请填写合法的 https:// 参考链接", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("BAD_REQUEST", "出于安全规范，参考链接仅支持 https:// 协议", 400);
  }
  return parsed.toString();
}

export function normalizeClubTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(/[,，、\s]+/)
        .filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const t = cleanText(String(item || ""), 20).replace(/^#+/, "").trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= 6) break;
  }
  return out;
}

function mapAuthor(row) {
  return {
    id: row.author_id,
    handle: row.author_handle || "",
    displayName: row.author_name || "社区成员",
    avatarUrl: row.author_avatar || null,
  };
}

function mapClubEntry(row, { endorsed = false, viewer = null } = {}) {
  const mediaMeta = CLUB_MEDIA_TYPES[row.media_type] || CLUB_MEDIA_TYPES.book;
  const progMeta = CLUB_PROGRESS_STATES[row.progress_state] || CLUB_PROGRESS_STATES.reading;
  const tags = String(row.tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    mediaType: row.media_type,
    mediaEmoji: mediaMeta.emoji,
    mediaLabel: mediaMeta.label,
    title: row.title,
    creatorName: row.creator_name || "",
    releaseYear: Number(row.release_year || 0),
    rating: normalizeClubRating(row.rating),
    progressState: row.progress_state,
    progressEmoji: progMeta.emoji,
    progressLabel: progMeta.label,
    summary: row.summary || "",
    refUrl: row.ref_url || "",
    tags,
    endorseCount: Number(row.endorse_count || 0),
    noteCount: Number(row.note_count || 0),
    endorsed: Boolean(endorsed),
    canManage: Boolean(viewerId && (viewerId === row.author_id || staff)),
    author: mapAuthor(row),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function mapClubNote(row, { entryAuthorId = null, viewer = null } = {}) {
  const kindMeta = CLUB_NOTE_KINDS[row.kind] || CLUB_NOTE_KINDS.review;
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    entryId: row.entry_id,
    kind: row.kind,
    kindEmoji: kindMeta.emoji,
    kindLabel: kindMeta.label,
    progressPct: Math.max(0, Math.min(100, Number(row.progress_pct || 0))),
    spoiler: Number(row.spoiler || 0) === 1,
    body: row.body,
    canDelete: Boolean(
      viewerId && (viewerId === row.author_id || viewerId === entryAuthorId || staff),
    ),
    author: mapAuthor(row),
    createdAt: Number(row.created_at || 0),
  };
}

/* ============================================================
   GET /api/community/clubs/stats
   ============================================================ */

export async function getClubStats({ env }) {
  const counts = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT
         COUNT(*) AS total_entries,
         SUM(CASE WHEN progress_state = 'reading' THEN 1 ELSE 0 END) AS reading_count,
         SUM(CASE WHEN progress_state = 'finished' THEN 1 ELSE 0 END) AS finished_count,
         COALESCE(SUM(endorse_count), 0) AS total_endorses,
         COALESCE(SUM(note_count), 0) AS total_notes
       FROM community_club_entries
       WHERE status = 'active'`,
    ).first(),
  );

  const featured = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.id, e.media_type, e.title, e.creator_name, e.rating, e.progress_state, e.endorse_count, e.note_count
       FROM community_club_entries e
       WHERE e.status = 'active'
       ORDER BY e.endorse_count DESC, e.rating DESC, e.created_at DESC
       LIMIT 1`,
    ).first(),
  );

  const topPick = featured
    ? {
        id: featured.id,
        mediaType: featured.media_type,
        mediaEmoji: (CLUB_MEDIA_TYPES[featured.media_type] || CLUB_MEDIA_TYPES.book).emoji,
        mediaLabel: (CLUB_MEDIA_TYPES[featured.media_type] || CLUB_MEDIA_TYPES.book).label,
        title: featured.title,
        creatorName: featured.creator_name || "",
        rating: normalizeClubRating(featured.rating),
        progressState: featured.progress_state,
        progressLabel: (CLUB_PROGRESS_STATES[featured.progress_state] || CLUB_PROGRESS_STATES.reading).label,
        endorseCount: Number(featured.endorse_count || 0),
        noteCount: Number(featured.note_count || 0),
      }
    : null;

  return ok({
    totalEntries: Number(counts?.total_entries || 0),
    readingCount: Number(counts?.reading_count || 0),
    finishedCount: Number(counts?.finished_count || 0),
    totalEndorses: Number(counts?.total_endorses || 0),
    totalNotes: Number(counts?.total_notes || 0),
    topPick,
  });
}

/* ============================================================
   GET /api/community/clubs
   ============================================================ */

export async function listClubEntries({ env, viewer, url }) {
  const mediaParam = String(url.searchParams.get("mediaType") || "all").trim().toLowerCase();
  const progressParam = String(url.searchParams.get("progress") || "all").trim().toLowerCase();
  const sortParam = String(url.searchParams.get("sort") || "recent").trim().toLowerCase();
  const q = cleanText(String(url.searchParams.get("q") || ""), 60).trim();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number(url.searchParams.get("page") || 1) || 1));
  const limit = 16;
  const offset = (page - 1) * limit;

  const where = ["e.status = 'active'"];
  const binds = [];

  if (mediaParam !== "all" && Object.prototype.hasOwnProperty.call(CLUB_MEDIA_TYPES, mediaParam)) {
    where.push("e.media_type = ?");
    binds.push(mediaParam);
  }
  if (progressParam !== "all" && Object.prototype.hasOwnProperty.call(CLUB_PROGRESS_STATES, progressParam)) {
    where.push("e.progress_state = ?");
    binds.push(progressParam);
  }
  if (mine) {
    if (!viewer?.id) {
      return ok({ items: [], total: 0, page, hasMore: false });
    }
    where.push(
      "(e.author_id = ? OR EXISTS (SELECT 1 FROM community_club_endorses ce WHERE ce.entry_id = e.id AND ce.user_id = ?))",
    );
    binds.push(viewer.id, viewer.id);
  }
  if (q) {
    where.push("(e.title LIKE ? OR e.creator_name LIKE ? OR e.summary LIKE ? OR e.tags LIKE ?)");
    const like = `%${q}%`;
    binds.push(like, like, like, like);
  }
  if (viewer?.id) {
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = e.author_id)
            OR (b.blocker_id = e.author_id AND b.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
  }

  const orderSql =
    sortParam === "top"
      ? "e.endorse_count DESC, e.rating DESC, e.created_at DESC"
      : sortParam === "discussed"
        ? "e.note_count DESC, e.endorse_count DESC, e.created_at DESC"
        : "e.created_at DESC";

  const whereSql = where.join(" AND ");

  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM community_club_entries e WHERE ${whereSql}`)
      .bind(...binds)
      .first(),
  );
  const total = Number(countRow?.cnt || 0);

  const res = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_entries e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
    )
      .bind(...binds, limit, offset)
      .all(),
  );
  const rows = res?.results || [];

  const endorsedSet = new Set();
  if (viewer?.id && rows.length > 0) {
    const placeholders = rows.map(() => "?").join(",");
    const eRes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT entry_id FROM community_club_endorses
         WHERE user_id = ? AND entry_id IN (${placeholders})`,
      )
        .bind(viewer.id, ...rows.map((r) => r.id))
        .all(),
    );
    for (const r of eRes?.results || []) endorsedSet.add(r.entry_id);
  }

  return ok({
    items: rows.map((r) => mapClubEntry(r, { endorsed: endorsedSet.has(r.id), viewer })),
    total,
    page,
    hasMore: offset + rows.length < total,
  });
}

/* ============================================================
   POST /api/community/clubs
   ============================================================ */

export async function createClubEntry({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request);
  const title = cleanText(String(body.title || ""), 100).trim();
  if (title.length < 2) {
    throw new ApiError("BAD_REQUEST", "作品标题至少需要 2 个字", 400);
  }
  const creatorName = cleanText(String(body.creatorName || ""), 60).trim();
  const mediaType = normalizeClubMediaType(body.mediaType);
  const progressState = normalizeClubProgress(body.progressState);
  const rating = normalizeClubRating(body.rating);
  const releaseYear = normalizeClubYear(body.releaseYear);
  const summary = cleanText(String(body.summary || ""), 600).trim();
  if (summary.length < 6) {
    throw new ApiError("BAD_REQUEST", "请写至少 6 个字的简评或推荐语", 400);
  }
  const refUrl = sanitizeClubHttpsUrl(body.refUrl);
  const tags = normalizeClubTags(body.tags);

  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_club_entries
         (id, author_id, media_type, title, creator_name, release_year, rating, progress_state, summary, ref_url, tags, endorse_count, note_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'active', ?, ?)`,
    )
      .bind(
        id,
        viewer.id,
        mediaType,
        title,
        creatorName,
        releaseYear,
        rating,
        progressState,
        summary,
        refUrl,
        tags.join(","),
        now,
        now,
      )
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_entries e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ entry: mapClubEntry(row, { endorsed: false, viewer }) }, 201);
}

/* ============================================================
   GET /api/community/clubs/:id
   ============================================================ */

export async function getClubEntryDetail({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError("NOT_FOUND", "条目不存在", 404);
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_entries e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ? AND e.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "条目不存在或已删除", 404);

  if (viewer?.id && viewer.id !== row.author_id) {
    if (await isBlockedEither(env, viewer.id, row.author_id)) {
      throw new ApiError("FORBIDDEN", "由于屏蔽设置，无法查看该条目", 403);
    }
  }

  let endorsed = false;
  if (viewer?.id) {
    const eRow = await withDbRetry(() =>
      env.DB.prepare("SELECT 1 AS ok FROM community_club_endorses WHERE entry_id = ? AND user_id = ?")
        .bind(id, viewer.id)
        .first(),
    );
    endorsed = Boolean(eRow);
  }

  const notesWhere = ["n.entry_id = ?", "n.status = 'active'"];
  const notesBinds = [id];
  if (viewer?.id) {
    notesWhere.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = n.author_id)
            OR (b.blocker_id = n.author_id AND b.blocked_id = ?)
       )`,
    );
    notesBinds.push(viewer.id, viewer.id);
  }

  const nRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_notes n
       LEFT JOIN creator_profiles p ON p.user_id = n.author_id
       WHERE ${notesWhere.join(" AND ")}
       ORDER BY n.created_at ASC
       LIMIT 100`,
    )
      .bind(...notesBinds)
      .all(),
  );

  return ok({
    entry: mapClubEntry(row, { endorsed, viewer }),
    notes: (nRes?.results || []).map((n) =>
      mapClubNote(n, { entryAuthorId: row.author_id, viewer }),
    ),
  });
}

/* ============================================================
   PATCH /api/community/clubs/:id
   ============================================================ */

export async function updateClubEntry({ env, request, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError("NOT_FOUND", "条目不存在", 404);
  }
  const existing = await withDbRetry(() =>
    env.DB.prepare("SELECT * FROM community_club_entries WHERE id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "条目不存在", 404);
  if (existing.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有条目作者或管理员可以更新", 403);
  }

  const body = await readJson(request);
  const progressState =
    body.progressState !== undefined
      ? normalizeClubProgress(body.progressState)
      : existing.progress_state;
  const rating =
    body.rating !== undefined ? normalizeClubRating(body.rating) : existing.rating;
  const summary =
    body.summary !== undefined
      ? cleanText(String(body.summary || ""), 600).trim()
      : existing.summary;
  if (summary.length < 6) {
    throw new ApiError("BAD_REQUEST", "简评或推荐语至少需要 6 个字", 400);
  }
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_club_entries
       SET progress_state = ?, rating = ?, summary = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(progressState, rating, summary, now, id)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_entries e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ?`,
    )
      .bind(id)
      .first(),
  );

  const eRow = await withDbRetry(() =>
    env.DB.prepare("SELECT 1 AS ok FROM community_club_endorses WHERE entry_id = ? AND user_id = ?")
      .bind(id, viewer.id)
      .first(),
  );

  return ok({ entry: mapClubEntry(row, { endorsed: Boolean(eRow), viewer }) });
}

/* ============================================================
   DELETE /api/community/clubs/:id
   ============================================================ */

export async function deleteClubEntry({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError("NOT_FOUND", "条目不存在", 404);
  }
  const existing = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id FROM community_club_entries WHERE id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "条目不存在", 404);
  if (existing.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "无权删除该条目", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_club_entries SET status = 'deleted', updated_at = ? WHERE id = ?")
      .bind(Date.now(), id)
      .run(),
  );

  return ok({ id, deleted: true });
}

/* ============================================================
   POST /api/community/clubs/:id/endorse
   ============================================================ */

export async function toggleClubEndorse({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError("NOT_FOUND", "条目不存在", 404);
  }
  await ensureProfile(env, viewer.user || viewer);

  const entry = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id, title FROM community_club_entries WHERE id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  if (!entry) throw new ApiError("NOT_FOUND", "条目不存在", 404);

  if (viewer.id !== entry.author_id && (await isBlockedEither(env, viewer.id, entry.author_id))) {
    throw new ApiError("FORBIDDEN", "由于屏蔽设置，无法进行此操作", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare("SELECT 1 AS ok FROM community_club_endorses WHERE entry_id = ? AND user_id = ?")
      .bind(id, viewer.id)
      .first(),
  );

  let endorsed = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare("DELETE FROM community_club_endorses WHERE entry_id = ? AND user_id = ?")
        .bind(id, viewer.id)
        .run(),
    );
    endorsed = false;
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO community_club_endorses (entry_id, user_id, created_at) VALUES (?, ?, ?)",
      )
        .bind(id, viewer.id, Date.now())
        .run(),
    );
    endorsed = true;
  }

  const countRow = await withDbRetry(() =>
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM community_club_endorses WHERE entry_id = ?")
      .bind(id)
      .first(),
  );
  const endorseCount = Number(countRow?.cnt || 0);

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_club_entries SET endorse_count = ? WHERE id = ?")
      .bind(endorseCount, id)
      .run(),
  );

  if (endorsed && entry.author_id !== viewer.id) {
    await notify(env, {
      userId: entry.author_id,
      type: "club_endorse",
      actorId: viewer.id,
      payload: { entryId: id, title: entry.title },
    });
  }

  return ok({ id, endorsed, endorseCount });
}

/* ============================================================
   POST /api/community/clubs/:id/notes
   ============================================================ */

export async function createClubNote({ env, request, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError("NOT_FOUND", "条目不存在", 404);
  }
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const entry = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id, title FROM community_club_entries WHERE id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  if (!entry) throw new ApiError("NOT_FOUND", "条目不存在", 404);

  if (viewer.id !== entry.author_id && (await isBlockedEither(env, viewer.id, entry.author_id))) {
    throw new ApiError("FORBIDDEN", "由于屏蔽设置，无法发表书评或笔记", 403);
  }

  const body = await readJson(request);
  const kind = normalizeClubNoteKind(body.kind);
  const progressPct = Math.max(0, Math.min(100, Math.round(Number(body.progressPct || 0)) || 0));
  const spoiler = body.spoiler ? 1 : 0;
  const text = cleanText(String(body.body || ""), 800).trim();
  if (text.length < 2) {
    throw new ApiError("BAD_REQUEST", "书评或摘录内容至少需要 2 个字", 400);
  }

  const noteId = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_club_notes
         (id, entry_id, author_id, kind, progress_pct, spoiler, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(noteId, id, viewer.id, kind, progressPct, spoiler, text, now)
      .run(),
  );

  const cntRow = await withDbRetry(() =>
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM community_club_notes WHERE entry_id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  const noteCount = Number(cntRow?.cnt || 0);

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_club_entries SET note_count = ?, updated_at = ? WHERE id = ?")
      .bind(noteCount, now, id)
      .run(),
  );

  if (entry.author_id !== viewer.id) {
    await notify(env, {
      userId: entry.author_id,
      type: "club_note",
      actorId: viewer.id,
      payload: {
        entryId: id,
        title: entry.title,
        kindLabel: (CLUB_NOTE_KINDS[kind] || CLUB_NOTE_KINDS.review).label,
        excerpt: text.slice(0, 60),
      },
    });
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_club_notes n
       LEFT JOIN creator_profiles p ON p.user_id = n.author_id
       WHERE n.id = ?`,
    )
      .bind(noteId)
      .first(),
  );

  return ok(
    {
      note: mapClubNote(row, { entryAuthorId: entry.author_id, viewer }),
      noteCount,
    },
    201,
  );
}

/* ============================================================
   DELETE /api/community/clubs/notes/:noteId
   ============================================================ */

export async function deleteClubNote({ env, viewer, noteId }) {
  if (!UUID.test(String(noteId || ""))) {
    throw new ApiError("NOT_FOUND", "笔记不存在", 404);
  }
  const existing = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.id, n.entry_id, n.author_id, e.author_id AS entry_author_id
       FROM community_club_notes n
       JOIN community_club_entries e ON e.id = n.entry_id
       WHERE n.id = ? AND n.status = 'active'`,
    )
      .bind(noteId)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "笔记不存在", 404);
  if (
    existing.author_id !== viewer.id &&
    existing.entry_author_id !== viewer.id &&
    !isStaff(viewer.role)
  ) {
    throw new ApiError("FORBIDDEN", "无权删除该笔记", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_club_notes SET status = 'deleted' WHERE id = ?")
      .bind(noteId)
      .run(),
  );

  const cntRow = await withDbRetry(() =>
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM community_club_notes WHERE entry_id = ? AND status = 'active'")
      .bind(existing.entry_id)
      .first(),
  );
  const noteCount = Number(cntRow?.cnt || 0);

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_club_entries SET note_count = ? WHERE id = ?")
      .bind(noteCount, existing.entry_id)
      .run(),
  );

  return ok({ id: noteId, deleted: true, noteCount });
}
