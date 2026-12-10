/**
 * Guandao OS 1.8 · 社区目标共学室（Community Goal Sprints）后端
 *
 * 定位：立 Flag 组队共学与进度日志沉淀，支持：
 *   - 5 大高频分类（学习考证 / 编程造物 / 运动健康 / 深度阅读 / 效率养成）
 *   - 自定义目标次数与单位（天 / 题 / 章 / km / 次）+ 实时完成度进度条
 *   - 社区成员一键「🤝 一起共学」加入、提交具体进展日志、点亮「🔥 加油助威」
 *   - 防屏蔽可见性校验、站内互动通知（sprint_joined / sprint_checkin / sprint_cheered）
 *   - 前端一键导出完整打卡日记至 Guandao Notes
 *
 * 路由：
 *   - GET    /api/community/sprints/stats          公开统计与精选共学目标
 *   - GET    /api/community/sprints                目标列表（status/category/q/mine/joined/sort）
 *   - POST   /api/community/sprints                创建共学目标
 *   - GET    /api/community/sprints/:id            目标详情与近期打卡日志
 *   - DELETE /api/community/sprints/:id            发起人或管理员删除目标
 *   - POST   /api/community/sprints/:id/join       加入/退出共学
 *   - POST   /api/community/sprints/:id/logs       提交一次进度打卡日志
 *   - POST   /api/community/sprints/:id/cheer      切换「加油助威」
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const SPRINT_CATEGORIES = {
  study: { emoji: "📚", label: "学习考证" },
  code: { emoji: "💻", label: "编程造物" },
  fitness: { emoji: "🏃", label: "运动健康" },
  reading: { emoji: "📖", label: "深度阅读" },
  craft: { emoji: "✨", label: "效率养成" },
};

export function normalizeSprintCategory(raw) {
  const key = String(raw || "study").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SPRINT_CATEGORIES, key) ? key : "study";
}

export function normalizeSprintUnit(raw) {
  const text = cleanText(String(raw || "天"), 8).trim();
  return text || "天";
}

export function clampSprintTarget(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 21;
  return Math.max(1, Math.min(365, n));
}

export function clampSprintDelta(raw) {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(50, n));
}

function todayKeyUtc8(now = Date.now()) {
  const d = new Date(now + 8 * 3600_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function mapSprintRow(row, viewerId, flags = {}) {
  const category = normalizeSprintCategory(row.category);
  const meta = SPRINT_CATEGORIES[category];
  const targetCount = Math.max(1, Number(row.target_count || 21));
  const currentCount = Math.max(0, Number(row.current_count || 0));
  const progressPct = Math.min(100, Math.round((currentCount / targetCount) * 100));
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: meta.emoji,
    categoryLabel: meta.label,
    summary: row.summary || "",
    targetCount,
    unit: row.unit || "天",
    currentCount,
    progressPct,
    memberCount: Math.max(1, Number(row.member_count || 1)),
    cheerCount: Math.max(0, Number(row.cheer_count || 0)),
    completed: Boolean(Number(row.completed || 0)) || currentCount >= targetCount,
    joinedByMe: Boolean(flags.joinedByMe),
    myProgress: Math.max(0, Number(flags.myProgress || 0)),
    cheeredByMe: Boolean(flags.cheeredByMe),
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "creator",
      displayName: row.display_name || row.handle || "社区成员",
      avatarUrl: row.avatar_url || null,
    },
  };
}

function mapLogRow(row, viewerId) {
  return {
    id: row.id,
    sprintId: row.sprint_id,
    note: row.note,
    delta: Math.max(1, Number(row.delta || 1)),
    dayKey: row.day_key || "",
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "creator",
      displayName: row.display_name || row.handle || "社区成员",
      avatarUrl: row.avatar_url || null,
    },
  };
}

/* ============================================================
   GET /api/community/sprints/stats
   ============================================================ */

export async function getSprintStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_sprints WHERE status = 'active') AS totalSprints,
           (SELECT COUNT(*) FROM community_sprints WHERE status = 'active' AND completed = 0) AS activeCount,
           (SELECT COUNT(*) FROM community_sprints WHERE status = 'active' AND completed = 1) AS completedCount,
           (SELECT COUNT(*) FROM community_sprint_logs WHERE status = 'active') AS totalLogs`,
      ).first(),
    );
    const featuredRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT s.*, p.handle, p.display_name, p.avatar_url
           FROM community_sprints s
           LEFT JOIN creator_profiles p ON p.user_id = s.author_id
          WHERE s.status = 'active'
          ORDER BY s.completed ASC, s.cheer_count DESC, s.updated_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalSprints: Number(counts?.totalSprints || 0),
      activeCount: Number(counts?.activeCount || 0),
      completedCount: Number(counts?.completedCount || 0),
      totalLogs: Number(counts?.totalLogs || 0),
      categories: SPRINT_CATEGORIES,
      featuredSprint: featuredRow ? mapSprintRow(featuredRow, null) : null,
    });
  } catch {
    return ok({
      totalSprints: 0,
      activeCount: 0,
      completedCount: 0,
      totalLogs: 0,
      categories: SPRINT_CATEGORIES,
      featuredSprint: null,
    });
  }
}

/* ============================================================
   GET /api/community/sprints
   ============================================================ */

export async function listSprints({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const statusParam = String(url?.searchParams?.get("status") || "active").trim().toLowerCase();
  const sortParam = String(url?.searchParams?.get("sort") || "latest").trim().toLowerCase();
  const categoryParam = String(url?.searchParams?.get("category") || "").trim().toLowerCase();
  const hasCategory = categoryParam && Object.prototype.hasOwnProperty.call(SPRINT_CATEGORIES, categoryParam);
  const query = String(url?.searchParams?.get("q") || "").trim().slice(0, 60);
  const onlyMine = url?.searchParams?.get("mine") === "1";
  const onlyJoined = url?.searchParams?.get("joined") === "1";

  if ((onlyMine || onlyJoined) && !viewerId) {
    return ok({ items: [], categories: SPRINT_CATEGORIES });
  }

  const where = ["s.status = 'active'"];
  const binds = [];

  if (statusParam === "active") where.push("s.completed = 0");
  else if (statusParam === "completed") where.push("s.completed = 1");

  if (hasCategory) {
    where.push("s.category = ?");
    binds.push(categoryParam);
  }
  if (onlyMine && viewerId) {
    where.push("s.author_id = ?");
    binds.push(viewerId);
  }
  if (onlyJoined && viewerId) {
    where.push("EXISTS (SELECT 1 FROM community_sprint_members m WHERE m.sprint_id = s.id AND m.user_id = ?)");
    binds.push(viewerId);
  }
  if (query) {
    const like = `%${query.replace(/[%_\\]/g, "\\$&")}%`;
    where.push("(s.title LIKE ? ESCAPE '\\' OR s.summary LIKE ? ESCAPE '\\')");
    binds.push(like, like);
  }
  if (viewerId) {
    where.push(
      `NOT EXISTS (
        SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = s.author_id)
            OR (b.blocker_id = s.author_id AND b.blocked_id = ?)
      )`,
    );
    binds.push(viewerId, viewerId);
  }

  const orderSql =
    sortParam === "popular"
      ? "s.cheer_count DESC, s.member_count DESC, s.updated_at DESC"
      : "s.updated_at DESC, s.created_at DESC";

  try {
    const res = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT s.*, p.handle, p.display_name, p.avatar_url
           FROM community_sprints s
           LEFT JOIN creator_profiles p ON p.user_id = s.author_id
          WHERE ${where.join(" AND ")}
          ORDER BY ${orderSql}
          LIMIT 40`,
      )
        .bind(...binds)
        .all(),
    );
    const rows = res?.results || [];
    const memberMap = new Map();
    const cheeredSet = new Set();

    if (viewerId && rows.length) {
      const ids = rows.map((r) => r.id);
      const ph = ids.map(() => "?").join(",");
      const [mRes, cRes] = await Promise.all([
        withDbRetry(() =>
          env.DB.prepare(
            `SELECT sprint_id, progress_count FROM community_sprint_members WHERE user_id = ? AND sprint_id IN (${ph})`,
          )
            .bind(viewerId, ...ids)
            .all(),
        ),
        withDbRetry(() =>
          env.DB.prepare(
            `SELECT sprint_id FROM community_sprint_cheers WHERE user_id = ? AND sprint_id IN (${ph})`,
          )
            .bind(viewerId, ...ids)
            .all(),
        ),
      ]);
      for (const m of mRes?.results || []) memberMap.set(m.sprint_id, Number(m.progress_count || 0));
      for (const c of cRes?.results || []) cheeredSet.add(c.sprint_id);
    }

    return ok({
      items: rows.map((r) =>
        mapSprintRow(r, viewerId, {
          joinedByMe: memberMap.has(r.id),
          myProgress: memberMap.get(r.id) || 0,
          cheeredByMe: cheeredSet.has(r.id),
        }),
      ),
      categories: SPRINT_CATEGORIES,
    });
  } catch {
    return ok({ items: [], categories: SPRINT_CATEGORIES });
  }
}

/* ============================================================
   POST /api/community/sprints
   ============================================================ */

export async function createSprint({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer);
  const body = await readJson(request, 8 * 1024);
  const title = cleanText(String(body?.title || ""), 80).trim();
  const summary = cleanText(String(body?.summary || ""), 400).trim();
  const category = normalizeSprintCategory(body?.category);
  const targetCount = clampSprintTarget(body?.targetCount);
  const unit = normalizeSprintUnit(body?.unit);

  if (title.length < 2) {
    throw new ApiError(400, "SPRINT_TITLE_SHORT", "目标标题至少需要 2 个字");
  }

  await ensureProfile(env, viewer.user);
  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_sprints
           (id, author_id, title, category, summary, target_count, unit, current_count, member_count, cheer_count, completed, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0, 0, 'active', ?, ?)`,
      ).bind(id, viewer.user.id, title, category, summary, targetCount, unit, now, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_sprint_members (sprint_id, user_id, progress_count, joined_at, last_checkin_at)
         VALUES (?, ?, 0, ?, 0)`,
      ).bind(id, viewer.user.id, now),
    ]),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle, p.display_name, p.avatar_url
         FROM community_sprints s
         LEFT JOIN creator_profiles p ON p.user_id = s.author_id
        WHERE s.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({
    sprint: mapSprintRow(row, viewer.user.id, { joinedByMe: true, myProgress: 0, cheeredByMe: false }),
  });
}

/* ============================================================
   GET /api/community/sprints/:id
   ============================================================ */

export async function getSprintDetail({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  }
  const viewerId = viewer?.user?.id || null;
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle, p.display_name, p.avatar_url
         FROM community_sprints s
         LEFT JOIN creator_profiles p ON p.user_id = s.author_id
        WHERE s.id = ? AND s.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在或已删除");
  if (viewerId && (await isBlockedEither(env, viewerId, row.author_id))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不可访问");
  }

  let joinedByMe = false;
  let myProgress = 0;
  let cheeredByMe = false;
  if (viewerId) {
    const [mRow, cRow] = await Promise.all([
      withDbRetry(() =>
        env.DB.prepare(
          `SELECT progress_count FROM community_sprint_members WHERE sprint_id = ? AND user_id = ?`,
        )
          .bind(id, viewerId)
          .first(),
      ),
      withDbRetry(() =>
        env.DB.prepare(
          `SELECT 1 AS ok FROM community_sprint_cheers WHERE sprint_id = ? AND user_id = ?`,
        )
          .bind(id, viewerId)
          .first(),
      ),
    ]);
    if (mRow) {
      joinedByMe = true;
      myProgress = Number(mRow.progress_count || 0);
    }
    cheeredByMe = Boolean(cRow);
  }

  const logWhere = ["l.sprint_id = ?", "l.status = 'active'"];
  const logBinds = [id];
  if (viewerId) {
    logWhere.push(
      `NOT EXISTS (
        SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = l.author_id)
            OR (b.blocker_id = l.author_id AND b.blocked_id = ?)
      )`,
    );
    logBinds.push(viewerId, viewerId);
  }

  const logsRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT l.*, p.handle, p.display_name, p.avatar_url
         FROM community_sprint_logs l
         LEFT JOIN creator_profiles p ON p.user_id = l.author_id
        WHERE ${logWhere.join(" AND ")}
        ORDER BY l.created_at DESC
        LIMIT 50`,
    )
      .bind(...logBinds)
      .all(),
  );

  return ok({
    sprint: mapSprintRow(row, viewerId, { joinedByMe, myProgress, cheeredByMe }),
    logs: (logsRes?.results || []).map((r) => mapLogRow(r, viewerId)),
  });
}

/* ============================================================
   DELETE /api/community/sprints/:id
   ============================================================ */

export async function deleteSprint({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_sprints WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  const isAdmin = viewer.user.role === "admin" || viewer.user.role === "moderator";
  if (row.author_id !== viewer.user.id && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "仅发起人或管理员可删除此目标");
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_sprints SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ id, deleted: true });
}

/* ============================================================
   POST /api/community/sprints/:id/join
   ============================================================ */

export async function toggleJoinSprint({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_sprints WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  if (await isBlockedEither(env, viewer.user.id, row.author_id)) {
    throw new ApiError(403, "BLOCKED", "无法加入该目标");
  }
  if (row.author_id === viewer.user.id) {
    return ok({ joined: true, memberCount: null, message: "你是发起人，已默认在共学列表中" });
  }

  await ensureProfile(env, viewer.user);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_sprint_members WHERE sprint_id = ? AND user_id = ?`)
      .bind(id, viewer.user.id)
      .first(),
  );

  const now = Date.now();
  let joined = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_sprint_members WHERE sprint_id = ? AND user_id = ?`)
        .bind(id, viewer.user.id)
        .run(),
    );
    joined = false;
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_sprint_members (sprint_id, user_id, progress_count, joined_at, last_checkin_at)
         VALUES (?, ?, 0, ?, 0)`,
      )
        .bind(id, viewer.user.id, now)
        .run(),
    );
    joined = true;
    await notify(env, {
      userId: row.author_id,
      type: "sprint_joined",
      actorId: viewer.user.id,
      payload: { sprintId: id, title: row.title },
    });
  }

  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS c FROM community_sprint_members WHERE sprint_id = ?`)
      .bind(id)
      .first(),
  );
  const memberCount = Math.max(1, Number(countRow?.c || 1));
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_sprints SET member_count = ?, updated_at = ? WHERE id = ?`)
      .bind(memberCount, now, id)
      .run(),
  );

  return ok({ joined, memberCount });
}

/* ============================================================
   POST /api/community/sprints/:id/logs
   ============================================================ */

export async function createSprintLog({ env, request, viewer, id }) {
  await assertCommentAllowed(env, viewer);
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  }
  const sprint = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, title, target_count, current_count, unit FROM community_sprints WHERE id = ? AND status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!sprint) throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  if (await isBlockedEither(env, viewer.user.id, sprint.author_id)) {
    throw new ApiError(403, "BLOCKED", "无法在此目标下打卡");
  }

  const body = await readJson(request, 8 * 1024);
  const note = cleanText(String(body?.note || ""), 500).trim();
  const delta = clampSprintDelta(body?.delta ?? 1);
  if (note.length < 2) {
    throw new ApiError(400, "SPRINT_LOG_SHORT", "请至少写 2 个字记录本次进展");
  }

  await ensureProfile(env, viewer.user);
  const logId = crypto.randomUUID();
  const now = Date.now();
  const dayKey = todayKeyUtc8(now);

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_sprint_members (sprint_id, user_id, progress_count, joined_at, last_checkin_at)
         VALUES (?, ?, 0, ?, 0)`,
      ).bind(id, viewer.user.id, now),
      env.DB.prepare(
        `UPDATE community_sprint_members
            SET progress_count = progress_count + ?, last_checkin_at = ?
          WHERE sprint_id = ? AND user_id = ?`,
      ).bind(delta, now, id, viewer.user.id),
      env.DB.prepare(
        `INSERT INTO community_sprint_logs (id, sprint_id, author_id, note, delta, day_key, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
      ).bind(logId, id, viewer.user.id, note, delta, dayKey, now),
    ]),
  );

  const [mCountRow, sumRow] = await Promise.all([
    withDbRetry(() =>
      env.DB.prepare(`SELECT COUNT(*) AS c FROM community_sprint_members WHERE sprint_id = ?`)
        .bind(id)
        .first(),
    ),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT COALESCE(SUM(delta), 0) AS total FROM community_sprint_logs WHERE sprint_id = ? AND status = 'active' AND author_id = ?`,
      )
        .bind(id, sprint.author_id)
        .first(),
    ),
  ]);

  const memberCount = Math.max(1, Number(mCountRow?.c || 1));
  const ownerProgress = Number(sumRow?.total || 0);
  const newCurrent =
    viewer.user.id === sprint.author_id
      ? ownerProgress
      : Math.max(Number(sprint.current_count || 0), ownerProgress);
  const completed = newCurrent >= Number(sprint.target_count || 1) ? 1 : 0;

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_sprints
          SET current_count = ?, member_count = ?, completed = ?, updated_at = ?
        WHERE id = ?`,
    )
      .bind(newCurrent, memberCount, completed, now, id)
      .run(),
  );

  if (sprint.author_id !== viewer.user.id) {
    await notify(env, {
      userId: sprint.author_id,
      type: "sprint_checkin",
      actorId: viewer.user.id,
      payload: {
        sprintId: id,
        title: sprint.title,
        excerpt: `+${delta}${sprint.unit || ""}：${note.slice(0, 60)}`,
      },
    });
  }

  const logRow = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT l.*, p.handle, p.display_name, p.avatar_url
         FROM community_sprint_logs l
         LEFT JOIN creator_profiles p ON p.user_id = l.author_id
        WHERE l.id = ?`,
    )
      .bind(logId)
      .first(),
  );

  return ok({
    log: mapLogRow(logRow, viewer.user.id),
    currentCount: newCurrent,
    completed: Boolean(completed),
    memberCount,
  });
}

/* ============================================================
   POST /api/community/sprints/:id/cheer
   ============================================================ */

export async function toggleCheerSprint({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  }
  const sprint = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_sprints WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!sprint) throw new ApiError(404, "SPRINT_NOT_FOUND", "共学目标不存在");
  if (await isBlockedEither(env, viewer.user.id, sprint.author_id)) {
    throw new ApiError(403, "BLOCKED", "无法为该目标加油");
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_sprint_cheers WHERE sprint_id = ? AND user_id = ?`)
      .bind(id, viewer.user.id)
      .first(),
  );

  let cheered = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_sprint_cheers WHERE sprint_id = ? AND user_id = ?`)
        .bind(id, viewer.user.id)
        .run(),
    );
    cheered = false;
  } else {
    await withDbRetry(() =>
      env.DB.prepare(`INSERT OR IGNORE INTO community_sprint_cheers (sprint_id, user_id, created_at) VALUES (?, ?, ?)`)
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    cheered = true;
    if (sprint.author_id !== viewer.user.id) {
      await notify(env, {
        userId: sprint.author_id,
        type: "sprint_cheered",
        actorId: viewer.user.id,
        payload: { sprintId: id, title: sprint.title },
      });
    }
  }

  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS c FROM community_sprint_cheers WHERE sprint_id = ?`)
      .bind(id)
      .first(),
  );
  const cheerCount = Number(countRow?.c || 0);
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_sprints SET cheer_count = ? WHERE id = ?`)
      .bind(cheerCount, id)
      .run(),
  );

  return ok({ cheered, cheerCount });
}
