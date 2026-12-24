/**
 * Guandao OS 1.11 · 社区灵感与心愿墙（Community Wishlist & Build Board）后端
 *
 * 定位：公开收集 OS 新功能许愿、实用工具点子、独立项目构想与体验优化建议：
 *   - 支持 5 大分类（feature / tool / creative / improve / project）与 4 阶段流转（open / planned / building / shipped）
 *   - 社区成员可一键「▲ 想要」热度投票、按类型发表结构化反馈（方案建议 / 使用场景 / 加油支持）
 *   - 触发站内通知（wish_upvoted / wish_commented / wish_status），严格遵循双向屏蔽
 *   - 前端支持一键将心愿详情与社区反馈整理为 Markdown 需求提案（RFC/PRD）存入 Guandao Notes
 *
 * 路由：
 *   - GET    /api/community/wishes/stats             公开统计与最热心愿
 *   - GET    /api/community/wishes                   心愿列表（category/stage/q/mine/sort）
 *   - POST   /api/community/wishes                   发起新心愿
 *   - GET    /api/community/wishes/:id               心愿详情与全部反馈
 *   - DELETE /api/community/wishes/:id               作者或管理员删除心愿
 *   - PATCH  /api/community/wishes/:id/stage         作者或管理员更新推进阶段
 *   - POST   /api/community/wishes/:id/upvote        切换「想要」投票
 *   - POST   /api/community/wishes/:id/notes         发表结构化反馈
 *   - DELETE /api/community/wishes/notes/:noteId     反馈作者/心愿作者/管理员删除反馈
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const WISH_CATEGORIES = {
  feature: { emoji: "🚀", label: "OS 新功能" },
  tool: { emoji: "🧰", label: "实用工具" },
  creative: { emoji: "✨", label: "创意玩法" },
  improve: { emoji: "⚡", label: "体验优化" },
  project: { emoji: "🌱", label: "独立项目" },
};

export const WISH_STAGES = {
  open: { emoji: "💡", label: "征集中" },
  planned: { emoji: "📌", label: "已排期" },
  building: { emoji: "🔨", label: "开发中" },
  shipped: { emoji: "✅", label: "已上线" },
};

export const WISH_NOTE_KINDS = {
  suggestion: { emoji: "💡", label: "方案建议" },
  usecase: { emoji: "🎯", label: "使用场景" },
  support: { emoji: "👏", label: "加油支持" },
};

export function normalizeWishCategory(raw) {
  const key = String(raw || "feature").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WISH_CATEGORIES, key) ? key : "feature";
}

export function normalizeWishStage(raw) {
  const key = String(raw || "open").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WISH_STAGES, key) ? key : null;
}

export function normalizeWishNoteKind(raw) {
  const key = String(raw || "suggestion").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WISH_NOTE_KINDS, key) ? key : "suggestion";
}

export function normalizeWishTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(/[,，、\s]+/)
        .filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const t = cleanText(String(item || ""), 18).replace(/^#+/, "").trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= 5) break;
  }
  return out;
}

function mapWishRow(row, viewerId, upvotedByMe = false) {
  const category = normalizeWishCategory(row.category);
  const catMeta = WISH_CATEGORIES[category];
  const stage = normalizeWishStage(row.stage) || "open";
  const stageMeta = WISH_STAGES[stage];
  const tags = String(row.tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: catMeta.emoji,
    categoryLabel: catMeta.label,
    stage,
    stageEmoji: stageMeta.emoji,
    stageLabel: stageMeta.label,
    summary: row.summary || "",
    tags,
    upvoteCount: Math.max(0, Number(row.upvote_count || 0)),
    noteCount: Math.max(0, Number(row.note_count || 0)),
    upvotedByMe: Boolean(upvotedByMe),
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

function mapNoteRow(row, viewerId) {
  const kind = normalizeWishNoteKind(row.kind);
  const meta = WISH_NOTE_KINDS[kind];
  return {
    id: row.id,
    wishId: row.wish_id,
    kind,
    kindEmoji: meta.emoji,
    kindLabel: meta.label,
    body: row.body,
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

async function recalcUpvoteCount(env, wishId) {
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM community_wish_votes WHERE wish_id = ?`)
      .bind(wishId)
      .first(),
  );
  const count = Number(row?.n || 0);
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_wishes SET upvote_count = ? WHERE id = ?`)
      .bind(count, wishId)
      .run(),
  );
  return count;
}

async function recalcNoteCount(env, wishId, touchUpdatedAt = false) {
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM community_wish_notes WHERE wish_id = ? AND status = 'active'`)
      .bind(wishId)
      .first(),
  );
  const count = Number(row?.n || 0);
  if (touchUpdatedAt) {
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_wishes SET note_count = ?, updated_at = ? WHERE id = ?`)
        .bind(count, Date.now(), wishId)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_wishes SET note_count = ? WHERE id = ?`)
        .bind(count, wishId)
        .run(),
    );
  }
  return count;
}

export async function getWishStats({ env }) {
  try {
    const totals = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           COUNT(*) AS totalWishes,
           SUM(CASE WHEN stage = 'building' THEN 1 ELSE 0 END) AS buildingCount,
           SUM(CASE WHEN stage = 'shipped' THEN 1 ELSE 0 END) AS shippedCount,
           SUM(upvote_count) AS totalVotes,
           SUM(note_count) AS totalNotes
           FROM community_wishes
          WHERE status = 'active'`,
      ).first(),
    );
    const featured = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT id, title, category, stage, upvote_count, note_count
           FROM community_wishes
          WHERE status = 'active'
          ORDER BY upvote_count DESC, note_count DESC, updated_at DESC
          LIMIT 1`,
      ).first(),
    );
    let topWish = null;
    if (featured) {
      const st = normalizeWishStage(featured.stage) || "open";
      const cat = normalizeWishCategory(featured.category);
      topWish = {
        id: featured.id,
        title: featured.title,
        category: cat,
        categoryEmoji: WISH_CATEGORIES[cat].emoji,
        stage: st,
        stageLabel: WISH_STAGES[st].label,
        upvoteCount: Number(featured.upvote_count || 0),
        noteCount: Number(featured.note_count || 0),
      };
    }
    return ok({
      totalWishes: Number(totals?.totalWishes || 0),
      buildingCount: Number(totals?.buildingCount || 0),
      shippedCount: Number(totals?.shippedCount || 0),
      totalVotes: Number(totals?.totalVotes || 0),
      totalNotes: Number(totals?.totalNotes || 0),
      topWish,
    });
  } catch {
    return ok({
      totalWishes: 0,
      buildingCount: 0,
      shippedCount: 0,
      totalVotes: 0,
      totalNotes: 0,
      topWish: null,
    });
  }
}

export async function listWishes({ env, viewer, url }) {
  const categoryParam = String(url.searchParams.get("category") || "all").trim().toLowerCase();
  const stageParam = String(url.searchParams.get("stage") || "all").trim().toLowerCase();
  const sortParam = String(url.searchParams.get("sort") || "hot").trim().toLowerCase();
  const q = cleanText(url.searchParams.get("q") || "", 60).toLowerCase();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const limit = Math.max(1, Math.min(30, Number.parseInt(url.searchParams.get("limit") || "15", 10) || 15));
  const offset = (page - 1) * limit;

  const where = ["w.status = 'active'"];
  const binds = [];

  if (categoryParam !== "all" && Object.prototype.hasOwnProperty.call(WISH_CATEGORIES, categoryParam)) {
    where.push("w.category = ?");
    binds.push(categoryParam);
  }
  if (stageParam !== "all" && Object.prototype.hasOwnProperty.call(WISH_STAGES, stageParam)) {
    where.push("w.stage = ?");
    binds.push(stageParam);
  }
  if (mine) {
    if (!viewer?.id) {
      return ok({ items: [], total: 0, page, hasMore: false });
    }
    where.push("w.author_id = ?");
    binds.push(viewer.id);
  }
  if (q) {
    const like = `%${q}%`;
    where.push("(LOWER(w.title) LIKE ? OR LOWER(w.summary) LIKE ? OR LOWER(w.tags) LIKE ?)");
    binds.push(like, like, like);
  }
  if (viewer?.id) {
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = w.author_id)
             OR (b.blocker_id = w.author_id AND b.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
  }

  let orderBy = "w.upvote_count DESC, w.note_count DESC, w.updated_at DESC";
  if (sortParam === "new") {
    orderBy = "w.created_at DESC";
  } else if (sortParam === "active") {
    orderBy = "w.updated_at DESC";
  }

  const whereSql = where.join(" AND ");
  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM community_wishes w WHERE ${whereSql}`)
      .bind(...binds)
      .first(),
  );
  const total = Number(countRow?.n || 0);

  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT w.*, p.handle, p.display_name, p.avatar_url
         FROM community_wishes w
         LEFT JOIN creator_profiles p ON p.user_id = w.author_id
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?`,
    )
      .bind(...binds, limit, offset)
      .all(),
  );

  const list = rows.results || [];
  const votedSet = new Set();
  if (viewer?.id && list.length > 0) {
    const placeholders = list.map(() => "?").join(",");
    const votesRes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT wish_id FROM community_wish_votes
          WHERE user_id = ? AND wish_id IN (${placeholders})`,
      )
        .bind(viewer.id, ...list.map((r) => r.id))
        .all(),
    );
    for (const v of votesRes.results || []) {
      votedSet.add(v.wish_id);
    }
  }

  const items = list.map((row) => mapWishRow(row, viewer?.id || null, votedSet.has(row.id)));
  return ok({
    items,
    total,
    page,
    hasMore: offset + items.length < total,
  });
}

export async function createWish({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request, 12 * 1024);
  const title = cleanText(body.title || "", 90);
  const summary = cleanText(body.summary || "", 1200);
  const category = normalizeWishCategory(body.category);
  const tags = normalizeWishTags(body.tags);

  if (title.length < 4) {
    throw new ApiError(400, "心愿标题请至少填写 4 个字", "TITLE_TOO_SHORT");
  }
  if (summary.length < 6) {
    throw new ApiError(400, "请简单描述你的使用场景或想法（至少 6 个字）", "SUMMARY_TOO_SHORT");
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_wishes
         (id, author_id, title, category, stage, summary, tags, upvote_count, note_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'open', ?, ?, 0, 0, 'active', ?, ?)`,
    )
      .bind(id, viewer.id, title, category, summary, tags.join(","), now, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT w.*, p.handle, p.display_name, p.avatar_url
         FROM community_wishes w
         LEFT JOIN creator_profiles p ON p.user_id = w.author_id
        WHERE w.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ wish: mapWishRow(row, viewer.id, false) }, { status: 201 });
}

export async function getWishDetail({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(400, "心愿编号格式不正确", "INVALID_ID");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT w.*, p.handle, p.display_name, p.avatar_url
         FROM community_wishes w
         LEFT JOIN creator_profiles p ON p.user_id = w.author_id
        WHERE w.id = ? AND w.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) {
    throw new ApiError(404, "该灵感心愿不存在或已删除", "NOT_FOUND");
  }
  if (viewer?.id && row.author_id !== viewer.id) {
    if (await isBlockedEither(env, viewer.id, row.author_id)) {
      throw new ApiError(404, "该灵感心愿不存在或已删除", "NOT_FOUND");
    }
  }

  let upvotedByMe = false;
  if (viewer?.id) {
    const v = await withDbRetry(() =>
      env.DB.prepare(`SELECT 1 AS ok FROM community_wish_votes WHERE wish_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .first(),
    );
    upvotedByMe = Boolean(v);
  }

  const noteWhere = ["n.wish_id = ?", "n.status = 'active'"];
  const noteBinds = [id];
  if (viewer?.id) {
    noteWhere.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = n.author_id)
             OR (b.blocker_id = n.author_id AND b.blocked_id = ?)
       )`,
    );
    noteBinds.push(viewer.id, viewer.id);
  }
  const notesRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.*, p.handle, p.display_name, p.avatar_url
         FROM community_wish_notes n
         LEFT JOIN creator_profiles p ON p.user_id = n.author_id
        WHERE ${noteWhere.join(" AND ")}
        ORDER BY n.created_at ASC
        LIMIT 120`,
    )
      .bind(...noteBinds)
      .all(),
  );

  const canManageStage = Boolean(viewer?.id && (row.author_id === viewer.id || isStaff(viewer.role)));
  return ok({
    wish: mapWishRow(row, viewer?.id || null, upvotedByMe),
    canManageStage,
    notes: (notesRes.results || []).map((n) => mapNoteRow(n, viewer?.id || null)),
  });
}

export async function updateWishStage({ env, request, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(400, "心愿编号格式不正确", "INVALID_ID");
  }
  const wish = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title, stage FROM community_wishes WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!wish) {
    throw new ApiError(404, "该灵感心愿不存在", "NOT_FOUND");
  }
  if (wish.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError(403, "仅发起人或管理员可更新推进状态", "FORBIDDEN");
  }

  const body = await readJson(request, 4 * 1024);
  const nextStage = normalizeWishStage(body.stage);
  if (!nextStage) {
    throw new ApiError(400, "无效的阶段状态（可选 open / planned / building / shipped）", "INVALID_STAGE");
  }

  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_wishes SET stage = ?, updated_at = ? WHERE id = ?`)
      .bind(nextStage, now, id)
      .run(),
  );

  if (wish.author_id !== viewer.id && wish.stage !== nextStage) {
    try {
      await notify(env, {
        userId: wish.author_id,
        actorId: viewer.id,
        type: "wish_status",
        payload: {
          wishId: id,
          title: wish.title,
          stage: nextStage,
          stageLabel: WISH_STAGES[nextStage].label,
        },
      });
    } catch {
      // 通知失败不阻断状态更新
    }
  }

  return ok({
    id,
    stage: nextStage,
    stageEmoji: WISH_STAGES[nextStage].emoji,
    stageLabel: WISH_STAGES[nextStage].label,
  });
}

export async function deleteWish({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(400, "心愿编号格式不正确", "INVALID_ID");
  }
  const wish = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_wishes WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!wish) {
    throw new ApiError(404, "该灵感心愿不存在", "NOT_FOUND");
  }
  if (wish.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError(403, "仅发起人或管理员可删除心愿", "FORBIDDEN");
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_wishes SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ deleted: true, id });
}

export async function toggleWishUpvote({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(400, "心愿编号格式不正确", "INVALID_ID");
  }
  await ensureProfile(env, viewer.user || viewer);
  const wish = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_wishes WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!wish) {
    throw new ApiError(404, "该灵感心愿不存在", "NOT_FOUND");
  }
  if (wish.author_id !== viewer.id && (await isBlockedEither(env, viewer.id, wish.author_id))) {
    throw new ApiError(403, "无法对该内容操作", "BLOCKED");
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_wish_votes WHERE wish_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  let upvoted = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_wish_votes WHERE wish_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .run(),
    );
    upvoted = false;
  } else {
    await withDbRetry(() =>
      env.DB.prepare(`INSERT OR IGNORE INTO community_wish_votes (wish_id, user_id, created_at) VALUES (?, ?, ?)`)
        .bind(id, viewer.id, Date.now())
        .run(),
    );
    upvoted = true;
    if (wish.author_id !== viewer.id) {
      try {
        await notify(env, {
          userId: wish.author_id,
          actorId: viewer.id,
          type: "wish_upvoted",
          payload: { wishId: id, title: wish.title },
        });
      } catch {
        // 通知失败不阻断投票
      }
    }
  }

  const upvoteCount = await recalcUpvoteCount(env, id);
  return ok({ id, upvoted, upvoteCount });
}

export async function createWishNote({ env, request, viewer, id }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(400, "心愿编号格式不正确", "INVALID_ID");
  }

  const wish = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_wishes WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!wish) {
    throw new ApiError(404, "该灵感心愿不存在", "NOT_FOUND");
  }
  if (wish.author_id !== viewer.id && (await isBlockedEither(env, viewer.id, wish.author_id))) {
    throw new ApiError(403, "无法对该内容发表反馈", "BLOCKED");
  }

  const payload = await readJson(request, 8 * 1024);
  const kind = normalizeWishNoteKind(payload.kind);
  const body = cleanText(payload.body || "", 600);
  if (body.length < 2) {
    throw new ApiError(400, "反馈内容请至少输入 2 个字", "BODY_TOO_SHORT");
  }

  const noteId = crypto.randomUUID();
  const now = Date.now();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_wish_notes (id, wish_id, author_id, kind, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(noteId, id, viewer.id, kind, body, now)
      .run(),
  );

  const noteCount = await recalcNoteCount(env, id, true);

  if (wish.author_id !== viewer.id) {
    try {
      await notify(env, {
        userId: wish.author_id,
        actorId: viewer.id,
        type: "wish_commented",
        payload: {
          wishId: id,
          title: wish.title,
          kind,
          excerpt: body.slice(0, 60),
        },
      });
    } catch {
      // 通知失败不阻断反馈发布
    }
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.*, p.handle, p.display_name, p.avatar_url
         FROM community_wish_notes n
         LEFT JOIN creator_profiles p ON p.user_id = n.author_id
        WHERE n.id = ?`,
    )
      .bind(noteId)
      .first(),
  );

  return ok({ note: mapNoteRow(row, viewer.id), noteCount }, { status: 201 });
}

export async function deleteWishNote({ env, viewer, noteId }) {
  if (!UUID.test(String(noteId || ""))) {
    throw new ApiError(400, "反馈编号格式不正确", "INVALID_ID");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.id, n.wish_id, n.author_id, w.author_id AS wish_author_id
         FROM community_wish_notes n
         JOIN community_wishes w ON w.id = n.wish_id
        WHERE n.id = ? AND n.status = 'active'`,
    )
      .bind(noteId)
      .first(),
  );
  if (!row) {
    throw new ApiError(404, "该反馈不存在", "NOT_FOUND");
  }
  if (row.author_id !== viewer.id && row.wish_author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError(403, "仅反馈作者、心愿发起人或管理员可删除", "FORBIDDEN");
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_wish_notes SET status = 'deleted' WHERE id = ?`)
      .bind(noteId)
      .run(),
  );
  const noteCount = await recalcNoteCount(env, row.wish_id, false);
  return ok({ deleted: true, id: noteId, noteCount });
}
