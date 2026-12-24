/**
 * Guandao OS 1.13 · 社区活动与共创日程（Community Events & Meetup Hub）后端
 *
 * 定位：支持社区发起线上/线下/混合技术工作坊、共学自习、聚会、AMA 分享与黑客松，
 *       支持名额容量校验的 Going / Interested 报名 RSVP、组织者公告与讨论、站内通知与 .ics 日历联动。
 *
 * 路由：
 *   - GET    /api/community/events/stats                 公开统计与下一场即将开始的活动
 *   - GET    /api/community/events                       活动列表（category/mode/when/q/mine/page）
 *   - POST   /api/community/events                       发起新活动
 *   - GET    /api/community/events/:id                   活动详情 + 报名成员列表 + 公告与讨论
 *   - PATCH  /api/community/events/:id                   组织者/管理员更新状态（取消/恢复）或地点/链接/容量
 *   - DELETE /api/community/events/:id                   组织者/管理员删除活动
 *   - POST   /api/community/events/:id/rsvp              切换报名状态（going / interested / none）
 *   - POST   /api/community/events/:id/comments          发表活动讨论或组织者公告
 *   - DELETE /api/community/events/comments/:commentId   作者/组织者/管理员删除评论
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const EVENT_CATEGORIES = {
  workshop: { emoji: "🛠️", label: "技术工作坊" },
  study: { emoji: "📚", label: "共学自习" },
  meetup: { emoji: "☕", label: "社区聚会" },
  ama: { emoji: "🎙️", label: "分享与 AMA" },
  hackathon: { emoji: "⚡", label: "共创黑客松" },
};

export const EVENT_MODES = {
  online: { emoji: "🌐", label: "线上活动" },
  offline: { emoji: "📍", label: "线下见面" },
  hybrid: { emoji: "🔀", label: "线上+线下" },
};

export const EVENT_RSVP_STATUSES = {
  going: { emoji: "✅", label: "已报名参加" },
  interested: { emoji: "⭐", label: "感兴趣" },
};

export function normalizeEventCategory(raw) {
  const key = String(raw || "meetup").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(EVENT_CATEGORIES, key) ? key : "meetup";
}

export function normalizeEventMode(raw) {
  const key = String(raw || "online").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(EVENT_MODES, key) ? key : "online";
}

export function normalizeEventRsvpStatus(raw) {
  const key = String(raw || "going").trim().toLowerCase();
  if (key === "none" || key === "cancel" || key === "") return "none";
  return Object.prototype.hasOwnProperty.call(EVENT_RSVP_STATUSES, key) ? key : "going";
}

export function sanitizeEventHttpsUrl(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 320) {
    throw new ApiError("BAD_REQUEST", "活动链接长度不能超过 320 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("BAD_REQUEST", "请填写合法的 https:// 会议或报名链接", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("BAD_REQUEST", "出于安全规范，活动链接仅支持 https:// 协议", 400);
  }
  return parsed.toString();
}

export function normalizeEventTags(raw) {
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

export function computeEventLifecycle(row, now = Date.now()) {
  if (row.event_state === "cancelled") {
    return { lifecycle: "cancelled", lifecycleEmoji: "🚫", lifecycleLabel: "已取消" };
  }
  const startsAt = Number(row.starts_at || 0);
  const endsAt = Number(row.ends_at || startsAt + 3600_000);
  if (now >= endsAt) {
    return { lifecycle: "ended", lifecycleEmoji: "🏁", lifecycleLabel: "已结束" };
  }
  if (now >= startsAt && now < endsAt) {
    return { lifecycle: "live", lifecycleEmoji: "🟢", lifecycleLabel: "进行中" };
  }
  return { lifecycle: "upcoming", lifecycleEmoji: "📅", lifecycleLabel: "即将开始" };
}

function mapEventRow(row, viewerId, myRsvp = "none", now = Date.now()) {
  const category = normalizeEventCategory(row.category);
  const catMeta = EVENT_CATEGORIES[category];
  const mode = normalizeEventMode(row.mode);
  const modeMeta = EVENT_MODES[mode];
  const lc = computeEventLifecycle(row, now);
  const tags = String(row.tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  const capacity = Math.max(0, Number(row.capacity || 0));
  const goingCount = Math.max(0, Number(row.going_count || 0));
  return {
    id: row.id,
    title: row.title,
    summary: row.summary || "",
    description: row.description || "",
    category,
    categoryEmoji: catMeta.emoji,
    categoryLabel: catMeta.label,
    mode,
    modeEmoji: modeMeta.emoji,
    modeLabel: modeMeta.label,
    location: row.location || "",
    joinUrl: row.join_url || "",
    startsAt: Number(row.starts_at || 0),
    endsAt: Number(row.ends_at || 0),
    capacity,
    isFull: capacity > 0 && goingCount >= capacity,
    goingCount,
    interestedCount: Math.max(0, Number(row.interested_count || 0)),
    commentCount: Math.max(0, Number(row.comment_count || 0)),
    tags,
    eventState: row.event_state === "cancelled" ? "cancelled" : "scheduled",
    lifecycle: lc.lifecycle,
    lifecycleEmoji: lc.lifecycleEmoji,
    lifecycleLabel: lc.lifecycleLabel,
    myRsvp: myRsvp === "going" || myRsvp === "interested" ? myRsvp : "none",
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "host",
      displayName: row.display_name || row.handle || "社区成员",
      avatarUrl: row.avatar_url || null,
    },
  };
}

function mapAttendeeRow(row) {
  const status = row.rsvp_status === "interested" ? "interested" : "going";
  return {
    userId: row.user_id,
    rsvpStatus: status,
    note: row.note || "",
    updatedAt: Number(row.updated_at || row.created_at || 0),
    user: {
      id: row.user_id,
      handle: row.handle || "member",
      displayName: row.display_name || row.handle || "社区成员",
      avatarUrl: row.avatar_url || null,
    },
  };
}

function mapCommentRow(row, viewerId) {
  return {
    id: row.id,
    eventId: row.event_id,
    isAnnouncement: Boolean(Number(row.is_announcement || 0)),
    body: row.body,
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "member",
      displayName: row.display_name || row.handle || "社区成员",
      avatarUrl: row.avatar_url || null,
    },
  };
}

async function recalcRsvpCounts(env, eventId) {
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT
         SUM(CASE WHEN rsvp_status = 'going' THEN 1 ELSE 0 END) AS going_n,
         SUM(CASE WHEN rsvp_status = 'interested' THEN 1 ELSE 0 END) AS interested_n
       FROM community_event_rsvps
       WHERE event_id = ?`,
    )
      .bind(eventId)
      .first(),
  );
  const goingCount = Math.max(0, Number(row?.going_n || 0));
  const interestedCount = Math.max(0, Number(row?.interested_n || 0));
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_events SET going_count = ?, interested_count = ? WHERE id = ?`)
      .bind(goingCount, interestedCount, eventId)
      .run(),
  );
  return { goingCount, interestedCount };
}

async function recalcCommentCount(env, eventId) {
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM community_event_comments WHERE event_id = ? AND status = 'active'`,
    )
      .bind(eventId)
      .first(),
  );
  const n = Math.max(0, Number(row?.n || 0));
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_events SET comment_count = ? WHERE id = ?`)
      .bind(n, eventId)
      .run(),
  );
  return n;
}

/** GET /api/community/events/stats */
export async function getEventStats({ env }) {
  const now = Date.now();
  const [agg, nextRow] = await Promise.all([
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN event_state != 'cancelled' AND starts_at > ? THEN 1 ELSE 0 END) AS upcoming_n,
           SUM(CASE WHEN event_state != 'cancelled' AND starts_at <= ? AND ends_at > ? THEN 1 ELSE 0 END) AS live_n,
           COALESCE(SUM(going_count), 0) AS total_going,
           COALESCE(SUM(comment_count), 0) AS total_comments
         FROM community_events
         WHERE status = 'active'`,
      )
        .bind(now, now, now)
        .first(),
    ),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT id, title, category, mode, starts_at, ends_at, going_count, capacity, event_state
         FROM community_events
         WHERE status = 'active' AND event_state != 'cancelled' AND ends_at > ?
         ORDER BY starts_at ASC, going_count DESC
         LIMIT 1`,
      )
        .bind(now)
        .first(),
    ),
  ]);

  let nextEvent = null;
  if (nextRow) {
    const category = normalizeEventCategory(nextRow.category);
    const mode = normalizeEventMode(nextRow.mode);
    const lc = computeEventLifecycle(nextRow, now);
    nextEvent = {
      id: nextRow.id,
      title: nextRow.title,
      category,
      categoryEmoji: EVENT_CATEGORIES[category].emoji,
      mode,
      modeLabel: EVENT_MODES[mode].label,
      startsAt: Number(nextRow.starts_at || 0),
      endsAt: Number(nextRow.ends_at || 0),
      goingCount: Math.max(0, Number(nextRow.going_count || 0)),
      capacity: Math.max(0, Number(nextRow.capacity || 0)),
      lifecycle: lc.lifecycle,
      lifecycleLabel: lc.lifecycleLabel,
    };
  }

  return ok({
    totalEvents: Number(agg?.total || 0),
    upcomingCount: Number(agg?.upcoming_n || 0),
    liveCount: Number(agg?.live_n || 0),
    totalGoing: Number(agg?.total_going || 0),
    totalComments: Number(agg?.total_comments || 0),
    nextEvent,
  });
}

/** GET /api/community/events */
export async function listEvents({ env, viewer, url }) {
  const now = Date.now();
  const categoryRaw = (url.searchParams.get("category") || "all").trim().toLowerCase();
  const modeRaw = (url.searchParams.get("mode") || "all").trim().toLowerCase();
  const whenRaw = (url.searchParams.get("when") || "upcoming").trim().toLowerCase();
  const qRaw = cleanText(url.searchParams.get("q") || "", 60).trim();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number(url.searchParams.get("page") || 1) || 1));
  const limit = 16;
  const offset = (page - 1) * limit;

  const where = ["e.status = 'active'"];
  const binds = [];

  if (categoryRaw !== "all" && Object.prototype.hasOwnProperty.call(EVENT_CATEGORIES, categoryRaw)) {
    where.push("e.category = ?");
    binds.push(categoryRaw);
  }
  if (modeRaw !== "all" && Object.prototype.hasOwnProperty.call(EVENT_MODES, modeRaw)) {
    where.push("e.mode = ?");
    binds.push(modeRaw);
  }
  if (whenRaw === "upcoming") {
    where.push("e.event_state != 'cancelled' AND e.ends_at > ?");
    binds.push(now);
  } else if (whenRaw === "past") {
    where.push("(e.ends_at <= ? OR e.event_state = 'cancelled')");
    binds.push(now);
  }
  if (qRaw) {
    const like = `%${qRaw.toLowerCase()}%`;
    where.push(
      "(LOWER(e.title) LIKE ? OR LOWER(e.summary) LIKE ? OR LOWER(e.location) LIKE ? OR LOWER(e.tags) LIKE ?)",
    );
    binds.push(like, like, like, like);
  }
  if (mine) {
    if (!viewer?.id) {
      return ok({ items: [], total: 0, page, hasMore: false });
    }
    where.push(
      "(e.author_id = ? OR EXISTS (SELECT 1 FROM community_event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?))",
    );
    binds.push(viewer.id, viewer.id);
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

  const whereSql = where.join(" AND ");
  const orderSql =
    whenRaw === "past"
      ? "ORDER BY e.starts_at DESC, e.created_at DESC"
      : "ORDER BY CASE WHEN e.event_state = 'cancelled' THEN 2 WHEN e.ends_at <= ? THEN 1 ELSE 0 END ASC, e.starts_at ASC, e.going_count DESC";

  const orderBinds = whenRaw === "past" ? [] : [now];

  const [countRow, listRes] = await Promise.all([
    withDbRetry(() =>
      env.DB.prepare(`SELECT COUNT(*) AS n FROM community_events e WHERE ${whereSql}`)
        .bind(...binds)
        .first(),
    ),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT e.*, p.handle, p.display_name, p.avatar_url
         FROM community_events e
         LEFT JOIN creator_profiles p ON p.user_id = e.author_id
         WHERE ${whereSql}
         ${orderSql}
         LIMIT ? OFFSET ?`,
      )
        .bind(...binds, ...orderBinds, limit + 1, offset)
        .all(),
    ),
  ]);

  const rawRows = listRes?.results || [];
  const hasMore = rawRows.length > limit;
  const rows = hasMore ? rawRows.slice(0, limit) : rawRows;

  const rsvpMap = new Map();
  if (viewer?.id && rows.length > 0) {
    const ph = rows.map(() => "?").join(",");
    const rsvpRes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT event_id, rsvp_status FROM community_event_rsvps WHERE user_id = ? AND event_id IN (${ph})`,
      )
        .bind(viewer.id, ...rows.map((r) => r.id))
        .all(),
    );
    for (const r of rsvpRes?.results || []) {
      rsvpMap.set(r.event_id, r.rsvp_status);
    }
  }

  return ok({
    items: rows.map((r) => mapEventRow(r, viewer?.id, rsvpMap.get(r.id) || "none", now)),
    total: Number(countRow?.n || 0),
    page,
    hasMore,
  });
}

/** POST /api/community/events */
export async function createEvent({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request);
  const title = cleanText(body?.title || "", 80).trim();
  const summary = cleanText(body?.summary || "", 160).trim();
  const description = cleanText(body?.description || "", 2000).trim();
  const category = normalizeEventCategory(body?.category);
  const mode = normalizeEventMode(body?.mode);
  const location = cleanText(body?.location || "", 120).trim();
  const joinUrl = sanitizeEventHttpsUrl(body?.joinUrl || "");
  const tags = normalizeEventTags(body?.tags);

  if (title.length < 3) {
    throw new ApiError("BAD_REQUEST", "活动标题至少需要 3 个字", 400);
  }
  if (!location && !joinUrl) {
    throw new ApiError("BAD_REQUEST", "请至少填写活动地点（如线上会议室/城市地址）或安全会议链接", 400);
  }

  const now = Date.now();
  const startsAt = Number(body?.startsAt || 0);
  const endsAt = Number(body?.endsAt || 0);
  if (!Number.isFinite(startsAt) || startsAt < now - 86400_000) {
    throw new ApiError("BAD_REQUEST", "请设置有效的活动开始时间", 400);
  }
  if (!Number.isFinite(endsAt) || endsAt <= startsAt) {
    throw new ApiError("BAD_REQUEST", "活动结束时间必须晚于开始时间", 400);
  }
  if (endsAt - startsAt > 14 * 86400_000) {
    throw new ApiError("BAD_REQUEST", "单场活动持续时间最长为 14 天", 400);
  }
  if (startsAt > now + 365 * 86400_000) {
    throw new ApiError("BAD_REQUEST", "活动开始时间不能超过未来一年", 400);
  }

  const rawCap = Number(body?.capacity || 0);
  const capacity = Number.isFinite(rawCap) && rawCap > 0 ? Math.min(2000, Math.floor(rawCap)) : 0;

  const id = crypto.randomUUID();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_events
        (id, author_id, title, summary, description, category, mode, location, join_url,
         starts_at, ends_at, capacity, going_count, interested_count, comment_count,
         tags, event_state, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?, 'scheduled', 'active', ?, ?)`,
    )
      .bind(
        id,
        viewer.id,
        title,
        summary || `${EVENT_CATEGORIES[category].label} · ${EVENT_MODES[mode].label}`,
        description,
        category,
        mode,
        location,
        joinUrl,
        Math.floor(startsAt),
        Math.floor(endsAt),
        capacity,
        tags.join(","),
        now,
        now,
      )
      .run(),
  );

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO community_event_rsvps
        (event_id, user_id, rsvp_status, note, created_at, updated_at)
       VALUES (?, ?, 'going', '发起人', ?, ?)`,
    )
      .bind(id, viewer.id, now, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*, p.handle, p.display_name, p.avatar_url
       FROM community_events e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ event: mapEventRow(row, viewer.id, "going", now) }, 201);
}

/** GET /api/community/events/:id */
export async function getEventDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的活动 ID", 400);
  const now = Date.now();

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*, p.handle, p.display_name, p.avatar_url
       FROM community_events e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ? AND e.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "活动不存在或已删除", 404);
  if (viewer?.id && (await isBlockedEither(env, viewer.id, row.author_id))) {
    throw new ApiError("FORBIDDEN", "当前不可查看该活动", 403);
  }

  const [rsvpSelf, attendeesRes, commentsRes] = await Promise.all([
    viewer?.id
      ? withDbRetry(() =>
          env.DB.prepare(`SELECT rsvp_status FROM community_event_rsvps WHERE event_id = ? AND user_id = ?`)
            .bind(id, viewer.id)
            .first(),
        )
      : Promise.resolve(null),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT r.*, p.handle, p.display_name, p.avatar_url
         FROM community_event_rsvps r
         LEFT JOIN creator_profiles p ON p.user_id = r.user_id
         WHERE r.event_id = ?
         ORDER BY CASE WHEN r.rsvp_status = 'going' THEN 0 ELSE 1 END ASC, r.created_at ASC
         LIMIT 40`,
      )
        .bind(id)
        .all(),
    ),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT c.*, p.handle, p.display_name, p.avatar_url
         FROM community_event_comments c
         LEFT JOIN creator_profiles p ON p.user_id = c.author_id
         WHERE c.event_id = ? AND c.status = 'active'
         ORDER BY c.is_announcement DESC, c.created_at ASC
         LIMIT 80`,
      )
        .bind(id)
        .all(),
    ),
  ]);

  return ok({
    event: mapEventRow(row, viewer?.id, rsvpSelf?.rsvp_status || "none", now),
    attendees: (attendeesRes?.results || []).map(mapAttendeeRow),
    comments: (commentsRes?.results || []).map((c) => mapCommentRow(c, viewer?.id)),
  });
}

/** PATCH /api/community/events/:id */
export async function updateEvent({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的活动 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT * FROM community_events WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "活动不存在", 404);
  if (existing.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有活动发起人或管理员可以更新活动状态", 403);
  }

  const body = await readJson(request);
  const nextState =
    body?.eventState === "cancelled"
      ? "cancelled"
      : body?.eventState === "scheduled"
        ? "scheduled"
        : existing.event_state;
  const nextLocation =
    typeof body?.location === "string" ? cleanText(body.location, 120).trim() : existing.location;
  const nextJoinUrl =
    typeof body?.joinUrl === "string" ? sanitizeEventHttpsUrl(body.joinUrl) : existing.join_url;
  let nextCap = existing.capacity;
  if (body?.capacity !== undefined) {
    const raw = Number(body.capacity);
    nextCap = Number.isFinite(raw) && raw > 0 ? Math.min(2000, Math.floor(raw)) : 0;
  }

  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_events
       SET event_state = ?, location = ?, join_url = ?, capacity = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(nextState, nextLocation, nextJoinUrl, nextCap, now, id)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT e.*, p.handle, p.display_name, p.avatar_url
       FROM community_events e
       LEFT JOIN creator_profiles p ON p.user_id = e.author_id
       WHERE e.id = ?`,
    )
      .bind(id)
      .first(),
  );
  const rsvpSelf = await withDbRetry(() =>
    env.DB.prepare(`SELECT rsvp_status FROM community_event_rsvps WHERE event_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  return ok({ event: mapEventRow(row, viewer.id, rsvpSelf?.rsvp_status || "none", now) });
}

/** DELETE /api/community/events/:id */
export async function deleteEvent({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的活动 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_events WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "活动不存在", 404);
  if (existing.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有活动发起人或管理员可以删除活动", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_events SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ id, deleted: true });
}

/** POST /api/community/events/:id/rsvp */
export async function setEventRsvp({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的活动 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const eventRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT * FROM community_events WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!eventRow) throw new ApiError("NOT_FOUND", "活动不存在", 404);
  if (await isBlockedEither(env, viewer.id, eventRow.author_id)) {
    throw new ApiError("FORBIDDEN", "当前不可互动该活动", 403);
  }

  const body = await readJson(request);
  const rsvpStatus = normalizeEventRsvpStatus(body?.rsvpStatus);
  const note = cleanText(body?.note || "", 60).trim();
  const now = Date.now();

  if (rsvpStatus === "none") {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_event_rsvps WHERE event_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .run(),
    );
    const counts = await recalcRsvpCounts(env, id);
    return ok({ id, myRsvp: "none", ...counts });
  }

  const lc = computeEventLifecycle(eventRow, now);
  if (lc.lifecycle === "cancelled") {
    throw new ApiError("CONFLICT", "该活动已取消，暂不支持报名", 409);
  }
  if (lc.lifecycle === "ended") {
    throw new ApiError("CONFLICT", "该活动已结束，无法继续报名", 409);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT rsvp_status FROM community_event_rsvps WHERE event_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  if (rsvpStatus === "going" && Number(eventRow.capacity || 0) > 0 && existing?.rsvp_status !== "going") {
    const countRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT COUNT(*) AS n FROM community_event_rsvps WHERE event_id = ? AND rsvp_status = 'going'`,
      )
        .bind(id)
        .first(),
    );
    if (Number(countRow?.n || 0) >= Number(eventRow.capacity)) {
      throw new ApiError("CONFLICT", "该活动「确认参加」名额已满，可先标记「⭐ 感兴趣」", 409);
    }
  }

  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_event_rsvps SET rsvp_status = ?, note = ?, updated_at = ?
         WHERE event_id = ? AND user_id = ?`,
      )
        .bind(rsvpStatus, note, now, id, viewer.id)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT INTO community_event_rsvps (event_id, user_id, rsvp_status, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(id, viewer.id, rsvpStatus, note, now, now)
        .run(),
    );
  }

  const counts = await recalcRsvpCounts(env, id);

  if (eventRow.author_id !== viewer.id && existing?.rsvp_status !== rsvpStatus) {
    await notify(env, {
      userId: eventRow.author_id,
      actorId: viewer.id,
      type: "event_rsvp",
      targetType: "event",
      targetId: id,
      payload: {
        title: eventRow.title,
        rsvpStatus,
        rsvpLabel: EVENT_RSVP_STATUSES[rsvpStatus].label,
      },
    });
  }

  return ok({
    id,
    myRsvp: rsvpStatus,
    ...counts,
    isFull: Number(eventRow.capacity || 0) > 0 && counts.goingCount >= Number(eventRow.capacity),
  });
}

/** POST /api/community/events/:id/comments */
export async function createEventComment({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的活动 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const eventRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_events WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!eventRow) throw new ApiError("NOT_FOUND", "活动不存在", 404);
  if (await isBlockedEither(env, viewer.id, eventRow.author_id)) {
    throw new ApiError("FORBIDDEN", "当前不可留言", 403);
  }

  const body = await readJson(request);
  const text = cleanText(body?.body || "", 600).trim();
  if (text.length < 2) {
    throw new ApiError("BAD_REQUEST", "留言内容至少需要 2 个字", 400);
  }
  const canAnnounce = eventRow.author_id === viewer.id || isStaff(viewer.role);
  const isAnnouncement = canAnnounce && Boolean(body?.isAnnouncement) ? 1 : 0;

  const commentId = crypto.randomUUID();
  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_event_comments (id, event_id, author_id, is_announcement, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(commentId, id, viewer.id, isAnnouncement, text, now)
      .run(),
  );

  const commentCount = await recalcCommentCount(env, id);
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_events SET updated_at = ? WHERE id = ?`).bind(now, id).run(),
  );

  if (eventRow.author_id !== viewer.id) {
    await notify(env, {
      userId: eventRow.author_id,
      actorId: viewer.id,
      type: "event_comment",
      targetType: "event",
      targetId: id,
      payload: {
        title: eventRow.title,
        excerpt: text.slice(0, 48),
      },
    });
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*, p.handle, p.display_name, p.avatar_url
       FROM community_event_comments c
       LEFT JOIN creator_profiles p ON p.user_id = c.author_id
       WHERE c.id = ?`,
    )
      .bind(commentId)
      .first(),
  );

  return ok({ comment: mapCommentRow(row, viewer.id), commentCount }, 201);
}

/** DELETE /api/community/events/comments/:commentId */
export async function deleteEventComment({ env, viewer, commentId }) {
  if (!UUID.test(commentId)) throw new ApiError("BAD_REQUEST", "无效的评论 ID", 400);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.id, c.event_id, c.author_id, e.author_id AS event_author_id
       FROM community_event_comments c
       JOIN community_events e ON e.id = c.event_id
       WHERE c.id = ? AND c.status = 'active'`,
    )
      .bind(commentId)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "评论不存在", 404);
  if (row.author_id !== viewer.id && row.event_author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "无权删除该评论", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_event_comments SET status = 'deleted' WHERE id = ?`)
      .bind(commentId)
      .run(),
  );
  const commentCount = await recalcCommentCount(env, row.event_id);
  return ok({ id: commentId, deleted: true, commentCount });
}
