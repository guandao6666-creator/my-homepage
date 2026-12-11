/**
 * Guandao OS 1.10 · 社区观点辩论场（Community Debates）后端
 *
 * 定位：围绕技术选型、学习方法、职业成长、产品设计与生活方式展开的结构化理性讨论：
 *   - 自定义正方/反方立场标签 + 实时立场支持率对战条（Pro / Con / Neutral）
 *   - 社区成员可一键表态投票（支持改投或撤回）并发表结构化论点（正方 / 反方 / 中立补充）
 *   - 论点支持「👍 认同」点赞，触发站内通知（debate_argued / debate_endorsed），严格遵循双向屏蔽
 *   - 前端支持一键将辩论正反观点汇总为 Markdown 决策笔记存入 Guandao Notes
 *
 * 路由：
 *   - GET    /api/community/debates/stats                  公开统计与最热议题
 *   - GET    /api/community/debates                        议题列表（category/q/mine/sort）
 *   - POST   /api/community/debates                        发起新议题
 *   - GET    /api/community/debates/:id                    议题详情与全部论点
 *   - DELETE /api/community/debates/:id                    作者或管理员删除议题
 *   - POST   /api/community/debates/:id/vote               立场投票 / 切换 / 撤回
 *   - POST   /api/community/debates/:id/args               发表正/反/中立论点
 *   - DELETE /api/community/debates/args/:argId            论点作者/议题作者/管理员删除论点
 *   - POST   /api/community/debates/args/:argId/endorse    切换论点认同
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const DEBATE_CATEGORIES = {
  tech: { emoji: "💻", label: "编程技术" },
  career: { emoji: "🧭", label: "职场成长" },
  study: { emoji: "📚", label: "学习方法" },
  design: { emoji: "🎨", label: "产品设计" },
  life: { emoji: "🌿", label: "生活方式" },
};

export const DEBATE_STANCES = {
  pro: { emoji: "🔵", label: "正方" },
  con: { emoji: "🟠", label: "反方" },
  neutral: { emoji: "⚪", label: "中立" },
};

export function normalizeDebateCategory(raw) {
  const key = String(raw || "tech").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(DEBATE_CATEGORIES, key) ? key : "tech";
}

export function normalizeDebateStance(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (key === "pro" || key === "con" || key === "neutral") return key;
  return null;
}

function mapDebateRow(row, viewerId, myStance = null) {
  const category = normalizeDebateCategory(row.category);
  const meta = DEBATE_CATEGORIES[category];
  const proVotes = Math.max(0, Number(row.pro_votes || 0));
  const conVotes = Math.max(0, Number(row.con_votes || 0));
  const neutralVotes = Math.max(0, Number(row.neutral_votes || 0));
  const totalVotes = proVotes + conVotes + neutralVotes;
  const sideTotal = proVotes + conVotes;
  const proPct = sideTotal > 0 ? Math.round((proVotes / sideTotal) * 100) : 50;
  const conPct = sideTotal > 0 ? 100 - proPct : 50;
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: meta.emoji,
    categoryLabel: meta.label,
    context: row.context || "",
    proLabel: row.pro_label || "正方支持",
    conLabel: row.con_label || "反方观点",
    proVotes,
    conVotes,
    neutralVotes,
    totalVotes,
    proPct,
    conPct,
    argCount: Math.max(0, Number(row.arg_count || 0)),
    myStance: myStance || null,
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

function mapArgRow(row, viewerId, endorsedByMe = false) {
  const stance = normalizeDebateStance(row.stance) || "neutral";
  const meta = DEBATE_STANCES[stance];
  return {
    id: row.id,
    debateId: row.debate_id,
    stance,
    stanceEmoji: meta.emoji,
    stanceLabel: meta.label,
    body: row.body,
    endorseCount: Math.max(0, Number(row.endorse_count || 0)),
    endorsedByMe: Boolean(endorsedByMe),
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

async function recalcVoteCounts(env, debateId, touchUpdatedAt = false) {
  const counts = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT
         SUM(CASE WHEN stance = 'pro' THEN 1 ELSE 0 END) AS proVotes,
         SUM(CASE WHEN stance = 'con' THEN 1 ELSE 0 END) AS conVotes,
         SUM(CASE WHEN stance = 'neutral' THEN 1 ELSE 0 END) AS neutralVotes
         FROM community_debate_votes
        WHERE debate_id = ?`,
    )
      .bind(debateId)
      .first(),
  );
  const proVotes = Number(counts?.proVotes || 0);
  const conVotes = Number(counts?.conVotes || 0);
  const neutralVotes = Number(counts?.neutralVotes || 0);
  if (touchUpdatedAt) {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_debates
            SET pro_votes = ?, con_votes = ?, neutral_votes = ?, updated_at = ?
          WHERE id = ?`,
      )
        .bind(proVotes, conVotes, neutralVotes, Date.now(), debateId)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_debates
            SET pro_votes = ?, con_votes = ?, neutral_votes = ?
          WHERE id = ?`,
      )
        .bind(proVotes, conVotes, neutralVotes, debateId)
        .run(),
    );
  }
  const sideTotal = proVotes + conVotes;
  const proPct = sideTotal > 0 ? Math.round((proVotes / sideTotal) * 100) : 50;
  return {
    proVotes,
    conVotes,
    neutralVotes,
    totalVotes: proVotes + conVotes + neutralVotes,
    proPct,
    conPct: sideTotal > 0 ? 100 - proPct : 50,
  };
}

/* ============================================================
   GET /api/community/debates/stats
   ============================================================ */

export async function getDebateStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_debates WHERE status = 'active') AS totalDebates,
           (SELECT COUNT(*) FROM community_debate_args WHERE status = 'active') AS totalArgs,
           (SELECT COUNT(*) FROM community_debate_votes) AS totalVotes`,
      ).first(),
    );
    const topRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT d.*, p.handle, p.display_name, p.avatar_url
           FROM community_debates d
           LEFT JOIN creator_profiles p ON p.user_id = d.author_id
          WHERE d.status = 'active'
          ORDER BY (d.arg_count * 3 + d.pro_votes + d.con_votes + d.neutral_votes) DESC, d.updated_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalDebates: Number(counts?.totalDebates || 0),
      totalArgs: Number(counts?.totalArgs || 0),
      totalVotes: Number(counts?.totalVotes || 0),
      categories: DEBATE_CATEGORIES,
      featuredDebate: topRow ? mapDebateRow(topRow, null) : null,
    });
  } catch {
    return ok({
      totalDebates: 0,
      totalArgs: 0,
      totalVotes: 0,
      categories: DEBATE_CATEGORIES,
      featuredDebate: null,
    });
  }
}

/* ============================================================
   GET /api/community/debates
   ============================================================ */

export async function listDebates({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const sortParam = String(url?.searchParams?.get("sort") || "hot").trim().toLowerCase();
  const categoryParam = String(url?.searchParams?.get("category") || "").trim().toLowerCase();
  const hasCategory =
    categoryParam && Object.prototype.hasOwnProperty.call(DEBATE_CATEGORIES, categoryParam);
  const query = String(url?.searchParams?.get("q") || "").trim().slice(0, 60);
  const onlyMine = url?.searchParams?.get("mine") === "1";

  if (onlyMine && !viewerId) {
    return ok({ items: [], categories: DEBATE_CATEGORIES });
  }

  const where = ["d.status = 'active'"];
  const binds = [];

  if (hasCategory) {
    where.push("d.category = ?");
    binds.push(categoryParam);
  }
  if (onlyMine && viewerId) {
    where.push("d.author_id = ?");
    binds.push(viewerId);
  }
  if (query) {
    const like = `%${query.replace(/[%_\\]/g, "\\$&")}%`;
    where.push(
      "(d.title LIKE ? ESCAPE '\\' OR d.context LIKE ? ESCAPE '\\' OR d.pro_label LIKE ? ESCAPE '\\' OR d.con_label LIKE ? ESCAPE '\\')",
    );
    binds.push(like, like, like, like);
  }

  const orderBy =
    sortParam === "latest"
      ? "d.updated_at DESC, d.created_at DESC"
      : "(d.arg_count * 3 + d.pro_votes + d.con_votes + d.neutral_votes) DESC, d.updated_at DESC";

  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT d.*, p.handle, p.display_name, p.avatar_url
         FROM community_debates d
         LEFT JOIN creator_profiles p ON p.user_id = d.author_id
        WHERE ${where.join(" AND ")}
        ORDER BY ${orderBy}
        LIMIT 40`,
    )
      .bind(...binds)
      .all(),
  );

  const rawItems = rows?.results || [];
  const myStances = new Map();
  if (viewerId && rawItems.length) {
    const placeholders = rawItems.map(() => "?").join(",");
    const voteRows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT debate_id, stance FROM community_debate_votes WHERE user_id = ? AND debate_id IN (${placeholders})`,
      )
        .bind(viewerId, ...rawItems.map((r) => r.id))
        .all(),
    );
    for (const r of voteRows?.results || []) myStances.set(r.debate_id, r.stance);
  }

  return ok({
    items: rawItems.map((r) => mapDebateRow(r, viewerId, myStances.get(r.id) || null)),
    categories: DEBATE_CATEGORIES,
  });
}

/* ============================================================
   POST /api/community/debates
   ============================================================ */

export async function createDebate({ env, request, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, viewer.user);

  const body = await readJson(request, 12_000);
  const title = cleanText(body?.title, 100);
  if (title.length < 4) {
    throw new ApiError("BAD_REQUEST", "辩题标题至少需要 4 个字", 400);
  }
  const category = normalizeDebateCategory(body?.category);
  const context = cleanText(body?.context || "", 600);
  const proLabel = cleanText(body?.proLabel || "", 24) || "正方支持";
  const conLabel = cleanText(body?.conLabel || "", 24) || "反方观点";
  const initialStance = normalizeDebateStance(body?.initialStance);
  const initialArgument = cleanText(body?.initialArgument || "", 800);

  const now = Date.now();
  const id = crypto.randomUUID();
  const userId = viewer.user.id;

  const initPro = initialStance === "pro" ? 1 : 0;
  const initCon = initialStance === "con" ? 1 : 0;
  const initNeutral = initialStance === "neutral" ? 1 : 0;
  const hasInitArg = Boolean(initialStance && initialArgument.length >= 2);

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_debates
         (id, author_id, title, category, context, pro_label, con_label, pro_votes, con_votes, neutral_votes, arg_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
      .bind(
        id,
        userId,
        title,
        category,
        context,
        proLabel,
        conLabel,
        initPro,
        initCon,
        initNeutral,
        hasInitArg ? 1 : 0,
        now,
        now,
      )
      .run(),
  );

  if (initialStance) {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT INTO community_debate_votes (debate_id, user_id, stance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(id, userId, initialStance, now, now)
        .run(),
    );
  }

  if (hasInitArg) {
    const argId = crypto.randomUUID();
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT INTO community_debate_args (id, debate_id, author_id, stance, body, endorse_count, status, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 'active', ?)`,
      )
        .bind(argId, id, userId, initialStance, initialArgument, now)
        .run(),
    );
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT d.*, p.handle, p.display_name, p.avatar_url
         FROM community_debates d
         LEFT JOIN creator_profiles p ON p.user_id = d.author_id
        WHERE d.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ debate: mapDebateRow(row, userId, initialStance) }, 201);
}

/* ============================================================
   GET /api/community/debates/:id
   ============================================================ */

export async function getDebateDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的辩题 ID", 400);
  const viewerId = viewer?.user?.id || null;

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT d.*, p.handle, p.display_name, p.avatar_url
         FROM community_debates d
         LEFT JOIN creator_profiles p ON p.user_id = d.author_id
        WHERE d.id = ? AND d.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "该辩题不存在或已删除", 404);

  let myStance = null;
  if (viewerId) {
    const voteRow = await withDbRetry(() =>
      env.DB.prepare("SELECT stance FROM community_debate_votes WHERE debate_id = ? AND user_id = ?")
        .bind(id, viewerId)
        .first(),
    );
    myStance = voteRow?.stance || null;
  }

  const argRows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.*, p.handle, p.display_name, p.avatar_url
         FROM community_debate_args a
         LEFT JOIN creator_profiles p ON p.user_id = a.author_id
        WHERE a.debate_id = ? AND a.status = 'active'
        ORDER BY a.endorse_count DESC, a.created_at ASC
        LIMIT 120`,
    )
      .bind(id)
      .all(),
  );

  const rawArgs = argRows?.results || [];
  const endorsedSet = new Set();
  if (viewerId && rawArgs.length) {
    const placeholders = rawArgs.map(() => "?").join(",");
    const upRows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT arg_id FROM community_debate_arg_upvotes WHERE user_id = ? AND arg_id IN (${placeholders})`,
      )
        .bind(viewerId, ...rawArgs.map((a) => a.id))
        .all(),
    );
    for (const r of upRows?.results || []) endorsedSet.add(r.arg_id);
  }

  return ok({
    debate: mapDebateRow(row, viewerId, myStance),
    arguments: rawArgs.map((a) => mapArgRow(a, viewerId, endorsedSet.has(a.id))),
  });
}

/* ============================================================
   DELETE /api/community/debates/:id
   ============================================================ */

export async function deleteDebate({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的辩题 ID", 400);
  const row = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id, status FROM community_debates WHERE id = ?").bind(id).first(),
  );
  if (!row || row.status !== "active") throw new ApiError("NOT_FOUND", "该辩题不存在", 404);
  const isAdmin = viewer.user.role === "admin" || viewer.user.role === "moderator";
  if (row.author_id !== viewer.user.id && !isAdmin) {
    throw new ApiError("FORBIDDEN", "只有发起人或管理员可以删除辩题", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_debates SET status = 'deleted', updated_at = ? WHERE id = ?")
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ id, deleted: true });
}

/* ============================================================
   POST /api/community/debates/:id/vote
   ============================================================ */

export async function voteDebateStance({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的辩题 ID", 400);
  assertCommentAllowed(viewer);
  await ensureProfile(env, viewer.user);

  const body = await readJson(request, 2000);
  const stance = normalizeDebateStance(body?.stance);
  if (!stance) throw new ApiError("BAD_REQUEST", "立场必须为 pro / con / neutral", 400);

  const debate = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id, status FROM community_debates WHERE id = ?").bind(id).first(),
  );
  if (!debate || debate.status !== "active") throw new ApiError("NOT_FOUND", "该辩题不存在", 404);

  const userId = viewer.user.id;
  const existing = await withDbRetry(() =>
    env.DB.prepare("SELECT stance FROM community_debate_votes WHERE debate_id = ? AND user_id = ?")
      .bind(id, userId)
      .first(),
  );

  let nextStance = stance;
  const now = Date.now();
  if (existing && existing.stance === stance) {
    await withDbRetry(() =>
      env.DB.prepare("DELETE FROM community_debate_votes WHERE debate_id = ? AND user_id = ?")
        .bind(id, userId)
        .run(),
    );
    nextStance = null;
  } else if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(
        "UPDATE community_debate_votes SET stance = ?, updated_at = ? WHERE debate_id = ? AND user_id = ?",
      )
        .bind(stance, now, id, userId)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT INTO community_debate_votes (debate_id, user_id, stance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(id, userId, stance, now, now)
        .run(),
    );
  }

  const stats = await recalcVoteCounts(env, id, true);
  return ok({ id, myStance: nextStance, ...stats });
}

/* ============================================================
   POST /api/community/debates/:id/args
   ============================================================ */

export async function createDebateArg({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的辩题 ID", 400);
  assertCommentAllowed(viewer);
  await ensureProfile(env, viewer.user);

  const debate = await withDbRetry(() =>
    env.DB.prepare("SELECT id, author_id, title, status FROM community_debates WHERE id = ?")
      .bind(id)
      .first(),
  );
  if (!debate || debate.status !== "active") throw new ApiError("NOT_FOUND", "该辩题不存在", 404);

  if (debate.author_id !== viewer.user.id) {
    const blocked = await isBlockedEither(env, viewer.user.id, debate.author_id);
    if (blocked) throw new ApiError("FORBIDDEN", "由于屏蔽关系，无法在此辩题发表论点", 403);
  }

  const body = await readJson(request, 8000);
  const stance = normalizeDebateStance(body?.stance);
  if (!stance) throw new ApiError("BAD_REQUEST", "请选择正方、反方或中立立场", 400);

  const text = cleanText(body?.body || "", 800);
  if (text.length < 2) throw new ApiError("BAD_REQUEST", "论点内容至少需要 2 个字", 400);

  const countRow = await withDbRetry(() =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM community_debate_args WHERE debate_id = ? AND status = 'active'")
      .bind(id)
      .first(),
  );
  if (Number(countRow?.n || 0) >= 120) {
    throw new ApiError("BAD_REQUEST", "该辩题论点已达上限（120 条）", 400);
  }

  const now = Date.now();
  const argId = crypto.randomUUID();
  const userId = viewer.user.id;

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_debate_args (id, debate_id, author_id, stance, body, endorse_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 'active', ?)`,
    )
      .bind(argId, id, userId, stance, text, now)
      .run(),
  );

  // 若发言者尚未投票，自动同步立场票
  const existingVote = await withDbRetry(() =>
    env.DB.prepare("SELECT stance FROM community_debate_votes WHERE debate_id = ? AND user_id = ?")
      .bind(id, userId)
      .first(),
  );
  let myStance = existingVote?.stance || null;
  if (!existingVote) {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT INTO community_debate_votes (debate_id, user_id, stance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(id, userId, stance, now, now)
        .run(),
    );
    myStance = stance;
  }

  const nextArgCount = Number(countRow?.n || 0) + 1;
  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_debates SET arg_count = ?, updated_at = ? WHERE id = ?")
      .bind(nextArgCount, now, id)
      .run(),
  );
  const voteStats = await recalcVoteCounts(env, id, false);

  if (debate.author_id !== userId) {
    await notify(env, {
      userId: debate.author_id,
      type: "debate_argued",
      actorId: userId,
      targetType: "debate",
      targetId: id,
      payload: {
        title: debate.title,
        stance,
        excerpt: text.slice(0, 60),
      },
    });
  }

  const argRow = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.*, p.handle, p.display_name, p.avatar_url
         FROM community_debate_args a
         LEFT JOIN creator_profiles p ON p.user_id = a.author_id
        WHERE a.id = ?`,
    )
      .bind(argId)
      .first(),
  );

  return ok(
    {
      argument: mapArgRow(argRow, userId, false),
      argCount: nextArgCount,
      myStance,
      ...voteStats,
    },
    201,
  );
}

/* ============================================================
   DELETE /api/community/debates/args/:argId
   ============================================================ */

export async function deleteDebateArg({ env, viewer, argId }) {
  if (!UUID.test(argId)) throw new ApiError("BAD_REQUEST", "无效的论点 ID", 400);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.id, a.debate_id, a.author_id, a.status, d.author_id AS debate_author_id
         FROM community_debate_args a
         JOIN community_debates d ON d.id = a.debate_id
        WHERE a.id = ?`,
    )
      .bind(argId)
      .first(),
  );
  if (!row || row.status !== "active") throw new ApiError("NOT_FOUND", "该论点不存在", 404);

  const isAdmin = viewer.user.role === "admin" || viewer.user.role === "moderator";
  if (
    row.author_id !== viewer.user.id &&
    row.debate_author_id !== viewer.user.id &&
    !isAdmin
  ) {
    throw new ApiError("FORBIDDEN", "只有论点作者、辩题发起人或管理员可删除", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_debate_args SET status = 'deleted' WHERE id = ?")
      .bind(argId)
      .run(),
  );

  const countRow = await withDbRetry(() =>
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM community_debate_args WHERE debate_id = ? AND status = 'active'",
    )
      .bind(row.debate_id)
      .first(),
  );
  const argCount = Number(countRow?.n || 0);
  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_debates SET arg_count = ? WHERE id = ?")
      .bind(argCount, row.debate_id)
      .run(),
  );

  return ok({ id: argId, deleted: true, argCount });
}

/* ============================================================
   POST /api/community/debates/args/:argId/endorse
   ============================================================ */

export async function toggleEndorseDebateArg({ env, viewer, argId }) {
  if (!UUID.test(argId)) throw new ApiError("BAD_REQUEST", "无效的论点 ID", 400);
  assertCommentAllowed(viewer);
  await ensureProfile(env, viewer.user);

  const arg = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.id, a.debate_id, a.author_id, a.body, a.status, d.title AS debate_title
         FROM community_debate_args a
         JOIN community_debates d ON d.id = a.debate_id
        WHERE a.id = ? AND a.status = 'active' AND d.status = 'active'`,
    )
      .bind(argId)
      .first(),
  );
  if (!arg) throw new ApiError("NOT_FOUND", "该论点不存在", 404);

  const userId = viewer.user.id;
  const existing = await withDbRetry(() =>
    env.DB.prepare("SELECT 1 FROM community_debate_arg_upvotes WHERE arg_id = ? AND user_id = ?")
      .bind(argId, userId)
      .first(),
  );

  let endorsed = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare("DELETE FROM community_debate_arg_upvotes WHERE arg_id = ? AND user_id = ?")
        .bind(argId, userId)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        "INSERT INTO community_debate_arg_upvotes (arg_id, user_id, created_at) VALUES (?, ?, ?)",
      )
        .bind(argId, userId, Date.now())
        .run(),
    );
    endorsed = true;
  }

  const cntRow = await withDbRetry(() =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM community_debate_arg_upvotes WHERE arg_id = ?")
      .bind(argId)
      .first(),
  );
  const endorseCount = Number(cntRow?.n || 0);
  await withDbRetry(() =>
    env.DB.prepare("UPDATE community_debate_args SET endorse_count = ? WHERE id = ?")
      .bind(endorseCount, argId)
      .run(),
  );

  if (endorsed && arg.author_id !== userId) {
    const blocked = await isBlockedEither(env, userId, arg.author_id);
    if (!blocked) {
      await notify(env, {
        userId: arg.author_id,
        type: "debate_endorsed",
        actorId: userId,
        targetType: "debate",
        targetId: arg.debate_id,
        payload: {
          title: arg.debate_title,
          excerpt: String(arg.body || "").slice(0, 60),
        },
      });
    }
  }

  return ok({ id: argId, endorsed, endorseCount });
}
