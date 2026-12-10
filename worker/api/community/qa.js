/**
 * Guandao OS 1.7 · 社区互助答疑台（Community Q&A Desk）后端
 *
 * 定位：高频实用的结构化社区问答与经验沉淀，支持：
 *   - 5 大高频分类（编程开发 / 学习考证 / 设计创作 / 系统玩法 / 生活效率）
 *   - 待解答 / 已解决 状态流转与提问者一键「✓ 采纳最佳答案」
 *   - 回答「▲ 有帮助」投票、防屏蔽交叉可见性校验与站内通知（qa_answered / qa_accepted）
 *   - 任何高价值问答均可由前端一键沉淀为 Guandao Notes 笔记
 *
 * 路由：
 *   - GET    /api/community/qa/stats                      公开统计与最新待解答
 *   - GET    /api/community/qa                            问题列表（status/category/q/mine/sort）
 *   - POST   /api/community/qa                            发起新提问
 *   - GET    /api/community/qa/:id                        问题详情与回答列表
 *   - DELETE /api/community/qa/:id                        作者或管理员撤回问题
 *   - POST   /api/community/qa/:id/answers                提交回答
 *   - DELETE /api/community/qa/answers/:answerId          作者或管理员删除回答
 *   - POST   /api/community/qa/:id/accept/:answerId       提问者或管理员采纳/取消最佳答案
 *   - POST   /api/community/qa/answers/:answerId/upvote   切换回答「有帮助」投票
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const QA_CATEGORIES = {
  dev: { emoji: "💻", label: "编程开发" },
  study: { emoji: "📚", label: "学习考证" },
  design: { emoji: "🎨", label: "设计创作" },
  os: { emoji: "✨", label: "系统玩法" },
  life: { emoji: "🌿", label: "生活效率" },
};

export function normalizeQaCategory(raw) {
  const key = String(raw || "dev").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(QA_CATEGORIES, key) ? key : "dev";
}

export function normalizeQaTags(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") list = raw.split(/[,，\s]+/);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const cleaned = String(item || "")
      .replace(/^#+/, "")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 16);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 3) break;
  }
  return out;
}

function parseTagsJson(raw) {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((t) => typeof t === "string").slice(0, 3) : [];
  } catch {
    return [];
  }
}

function mapQuestionRow(row, viewerId) {
  const category = normalizeQaCategory(row.category);
  const meta = QA_CATEGORIES[category];
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: meta.emoji,
    categoryLabel: meta.label,
    body: row.body,
    tags: parseTagsJson(row.tags_json),
    solved: Boolean(Number(row.solved || 0)),
    acceptedAnswerId: row.accepted_answer_id || null,
    answerCount: Number(row.answer_count || 0),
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

function mapAnswerRow(row, viewerId, upvotedByMe = false) {
  return {
    id: row.id,
    questionId: row.question_id,
    body: row.body,
    upvoteCount: Number(row.upvote_count || 0),
    upvotedByMe: Boolean(upvotedByMe),
    isAccepted: Boolean(Number(row.is_accepted || 0)),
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
   GET /api/community/qa/stats
   ============================================================ */

export async function getQaStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_qa_questions WHERE status = 'active') AS totalQuestions,
           (SELECT COUNT(*) FROM community_qa_questions WHERE status = 'active' AND solved = 0) AS openCount,
           (SELECT COUNT(*) FROM community_qa_questions WHERE status = 'active' AND solved = 1) AS solvedCount,
           (SELECT COUNT(*) FROM community_qa_answers WHERE status = 'active') AS totalAnswers`,
      ).first(),
    );
    const latestRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT q.id, q.author_id, q.title, q.category, q.body, q.tags_json,
                q.solved, q.accepted_answer_id, q.answer_count, q.created_at, q.updated_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_qa_questions q
           LEFT JOIN creator_profiles p ON p.user_id = q.author_id
          WHERE q.status = 'active'
          ORDER BY q.solved ASC, q.created_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalQuestions: Number(counts?.totalQuestions || 0),
      openCount: Number(counts?.openCount || 0),
      solvedCount: Number(counts?.solvedCount || 0),
      totalAnswers: Number(counts?.totalAnswers || 0),
      categories: QA_CATEGORIES,
      latestQuestion: latestRow ? mapQuestionRow(latestRow, null) : null,
    });
  } catch {
    return ok({
      totalQuestions: 0,
      openCount: 0,
      solvedCount: 0,
      totalAnswers: 0,
      categories: QA_CATEGORIES,
      latestQuestion: null,
    });
  }
}

/* ============================================================
   GET /api/community/qa
   ============================================================ */

export async function listQaQuestions({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const statusParam = String(url?.searchParams?.get("status") || "all").trim().toLowerCase();
  const sortParam = String(url?.searchParams?.get("sort") || "latest").trim().toLowerCase();
  const categoryParam = String(url?.searchParams?.get("category") || "").trim().toLowerCase();
  const hasCategory = categoryParam && Object.prototype.hasOwnProperty.call(QA_CATEGORIES, categoryParam);
  const query = String(url?.searchParams?.get("q") || "").trim().slice(0, 60);
  const onlyMine = url?.searchParams?.get("mine") === "1";

  if (onlyMine && !viewerId) {
    return ok({ items: [], categories: QA_CATEGORIES });
  }

  try {
    const conds = ["q.status = 'active'"];
    const binds = [];

    if (onlyMine && viewerId) {
      conds.push("q.author_id = ?");
      binds.push(viewerId);
    }
    if (statusParam === "open") {
      conds.push("q.solved = 0");
    } else if (statusParam === "solved") {
      conds.push("q.solved = 1");
    }
    if (hasCategory) {
      conds.push("q.category = ?");
      binds.push(categoryParam);
    }
    if (query) {
      const like = `%${query}%`;
      conds.push("(q.title LIKE ? OR q.body LIKE ? OR q.tags_json LIKE ?)");
      binds.push(like, like, like);
    }

    const orderBy =
      sortParam === "hot"
        ? "q.answer_count DESC, q.updated_at DESC"
        : "q.updated_at DESC, q.created_at DESC";

    const rows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT q.id, q.author_id, q.title, q.category, q.body, q.tags_json,
                q.solved, q.accepted_answer_id, q.answer_count, q.created_at, q.updated_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_qa_questions q
           LEFT JOIN creator_profiles p ON p.user_id = q.author_id
          WHERE ${conds.join(" AND ")}
          ORDER BY ${orderBy}
          LIMIT 36`,
      )
        .bind(...binds)
        .all(),
    );

    const visible = [];
    for (const row of rows?.results || []) {
      if (viewerId && row.author_id !== viewerId && (await isBlockedEither(env, viewerId, row.author_id))) {
        continue;
      }
      visible.push(mapQuestionRow(row, viewerId));
    }

    return ok({ items: visible, categories: QA_CATEGORIES });
  } catch {
    return ok({ items: [], categories: QA_CATEGORIES });
  }
}

/* ============================================================
   POST /api/community/qa
   ============================================================ */

export async function createQaQuestion({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  const body = await readJson(request, 12_288);
  const title = cleanText(body?.title || "", 120);
  const detail = cleanText(body?.body || "", 2400);
  const category = normalizeQaCategory(body?.category);
  const tags = normalizeQaTags(body?.tags);

  if (title.length < 3) {
    throw new ApiError("INVALID_INPUT", "问题标题至少需要 3 个字，方便大家快速定位", 400);
  }
  if (detail.length < 6) {
    throw new ApiError("INVALID_INPUT", "请补充至少 6 个字的问题背景或复现描述", 400);
  }

  await ensureProfile(env, viewer.user);
  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_qa_questions
         (id, author_id, title, category, body, tags_json, solved, answer_count, upvote_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 'active', ?, ?)`,
    )
      .bind(id, viewer.user.id, title, category, detail, JSON.stringify(tags), now, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT q.id, q.author_id, q.title, q.category, q.body, q.tags_json,
              q.solved, q.accepted_answer_id, q.answer_count, q.created_at, q.updated_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_qa_questions q
         LEFT JOIN creator_profiles p ON p.user_id = q.author_id
        WHERE q.id = ?`,
    )
      .bind(id)
      .first(),
  );

  void session;
  return ok({ question: mapQuestionRow(row, viewer.user.id) }, 201);
}

/* ============================================================
   GET /api/community/qa/:id
   ============================================================ */

export async function getQaQuestionDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "问题不存在", 404);
  const viewerId = viewer?.user?.id || null;

  const qRow = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT q.id, q.author_id, q.title, q.category, q.body, q.tags_json,
              q.solved, q.accepted_answer_id, q.answer_count, q.created_at, q.updated_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_qa_questions q
         LEFT JOIN creator_profiles p ON p.user_id = q.author_id
        WHERE q.id = ? AND q.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!qRow) throw new ApiError("NOT_FOUND", "问题不存在或已删除", 404);
  if (viewerId && qRow.author_id !== viewerId && (await isBlockedEither(env, viewerId, qRow.author_id))) {
    throw new ApiError("FORBIDDEN", "由于隐私或屏蔽设置，暂时无法查看该问题", 403);
  }

  const aRows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.id, a.question_id, a.author_id, a.body, a.upvote_count, a.is_accepted, a.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_qa_answers a
         LEFT JOIN creator_profiles p ON p.user_id = a.author_id
        WHERE a.question_id = ? AND a.status = 'active'
        ORDER BY a.is_accepted DESC, a.upvote_count DESC, a.created_at ASC
        LIMIT 80`,
    )
      .bind(id)
      .all(),
  );

  const visibleRows = [];
  for (const row of aRows?.results || []) {
    if (viewerId && row.author_id !== viewerId && (await isBlockedEither(env, viewerId, row.author_id))) {
      continue;
    }
    visibleRows.push(row);
  }

  const upvoted = new Set();
  if (viewerId && visibleRows.length) {
    const ids = visibleRows.map((r) => r.id);
    const placeholders = ids.map(() => "?").join(", ");
    const uRows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT answer_id FROM community_qa_answer_upvotes WHERE user_id = ? AND answer_id IN (${placeholders})`,
      )
        .bind(viewerId, ...ids)
        .all(),
    );
    for (const r of uRows?.results || []) upvoted.add(r.answer_id);
  }

  return ok({
    question: mapQuestionRow(qRow, viewerId),
    answers: visibleRows.map((r) => mapAnswerRow(r, viewerId, upvoted.has(r.id))),
    canAccept: Boolean(viewerId && (qRow.author_id === viewerId || viewer?.isStaff)),
  });
}

/* ============================================================
   DELETE /api/community/qa/:id
   ============================================================ */

export async function deleteQaQuestion({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "问题不存在", 404);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_qa_questions WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "问题不存在或已删除", 404);
  if (existing.author_id !== viewer.user.id && !viewer.isStaff) {
    throw new ApiError("FORBIDDEN", "只有提问者或社区管理员可以删除问题", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_qa_questions SET status = 'removed' WHERE id = ?`).bind(id).run(),
  );
  return ok({ id, deleted: true });
}

/* ============================================================
   POST /api/community/qa/:id/answers
   ============================================================ */

export async function createQaAnswer({ env, request, viewer, questionId }) {
  if (!UUID.test(questionId)) throw new ApiError("NOT_FOUND", "问题不存在", 404);
  assertCommentAllowed(viewer);
  const body = await readJson(request, 12_288);
  const content = cleanText(body?.body || "", 2400);
  if (content.length < 4) {
    throw new ApiError("INVALID_INPUT", "回答内容至少需要 4 个字", 400);
  }

  const question = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_qa_questions WHERE id = ? AND status = 'active'`)
      .bind(questionId)
      .first(),
  );
  if (!question) throw new ApiError("NOT_FOUND", "问题不存在或已删除", 404);
  if (question.author_id !== viewer.user.id && (await isBlockedEither(env, viewer.user.id, question.author_id))) {
    throw new ApiError("FORBIDDEN", "暂时无法回答该用户的问题", 403);
  }

  await ensureProfile(env, viewer.user);
  const answerId = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_qa_answers
         (id, question_id, author_id, body, upvote_count, is_accepted, status, created_at)
       VALUES (?, ?, ?, ?, 0, 0, 'active', ?)`,
    )
      .bind(answerId, questionId, viewer.user.id, content, now)
      .run(),
  );

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_qa_questions
          SET answer_count = (SELECT COUNT(*) FROM community_qa_answers WHERE question_id = ? AND status = 'active'),
              updated_at = ?
        WHERE id = ?`,
    )
      .bind(questionId, now, questionId)
      .run(),
  );

  if (question.author_id !== viewer.user.id) {
    await notify(env, {
      userId: question.author_id,
      actorId: viewer.user.id,
      type: "qa_answered",
      targetType: "qa_question",
      targetId: questionId,
      payload: {
        title: question.title.slice(0, 48),
        excerpt: content.slice(0, 72),
      },
    });
  }

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT a.id, a.question_id, a.author_id, a.body, a.upvote_count, a.is_accepted, a.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_qa_answers a
         LEFT JOIN creator_profiles p ON p.user_id = a.author_id
        WHERE a.id = ?`,
    )
      .bind(answerId)
      .first(),
  );

  return ok({ answer: mapAnswerRow(row, viewer.user.id, false) }, 201);
}

/* ============================================================
   DELETE /api/community/qa/answers/:answerId
   ============================================================ */

export async function deleteQaAnswer({ env, viewer, answerId }) {
  if (!UUID.test(answerId)) throw new ApiError("NOT_FOUND", "回答不存在", 404);
  const existing = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, question_id, author_id, is_accepted FROM community_qa_answers WHERE id = ? AND status = 'active'`,
    )
      .bind(answerId)
      .first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "回答不存在或已删除", 404);
  if (existing.author_id !== viewer.user.id && !viewer.isStaff) {
    throw new ApiError("FORBIDDEN", "只有回答者或社区管理员可以删除回答", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_qa_answers SET status = 'removed', is_accepted = 0 WHERE id = ?`)
      .bind(answerId)
      .run(),
  );

  const now = Date.now();
  if (Number(existing.is_accepted || 0) === 1) {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_qa_questions
            SET solved = 0,
                accepted_answer_id = NULL,
                answer_count = (SELECT COUNT(*) FROM community_qa_answers WHERE question_id = ? AND status = 'active'),
                updated_at = ?
          WHERE id = ?`,
      )
        .bind(existing.question_id, now, existing.question_id)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_qa_questions
            SET answer_count = (SELECT COUNT(*) FROM community_qa_answers WHERE question_id = ? AND status = 'active'),
                updated_at = ?
          WHERE id = ?`,
      )
        .bind(existing.question_id, now, existing.question_id)
        .run(),
    );
  }

  return ok({ id: answerId, deleted: true });
}

/* ============================================================
   POST /api/community/qa/:id/accept/:answerId
   ============================================================ */

export async function toggleAcceptQaAnswer({ env, viewer, questionId, answerId }) {
  if (!UUID.test(questionId) || !UUID.test(answerId)) {
    throw new ApiError("NOT_FOUND", "问题或回答不存在", 404);
  }
  const question = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, title, accepted_answer_id FROM community_qa_questions WHERE id = ? AND status = 'active'`,
    )
      .bind(questionId)
      .first(),
  );
  if (!question) throw new ApiError("NOT_FOUND", "问题不存在", 404);
  if (question.author_id !== viewer.user.id && !viewer.isStaff) {
    throw new ApiError("FORBIDDEN", "只有提问者或管理员可以采纳最佳答案", 403);
  }

  const answer = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id FROM community_qa_answers WHERE id = ? AND question_id = ? AND status = 'active'`,
    )
      .bind(answerId, questionId)
      .first(),
  );
  if (!answer) throw new ApiError("NOT_FOUND", "回答不存在", 404);

  const alreadyAccepted = question.accepted_answer_id === answerId;
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_qa_answers SET is_accepted = 0 WHERE question_id = ?`).bind(questionId).run(),
  );

  if (alreadyAccepted) {
    await withDbRetry(() =>
      env.DB.prepare(
        `UPDATE community_qa_questions SET solved = 0, accepted_answer_id = NULL, updated_at = ? WHERE id = ?`,
      )
        .bind(now, questionId)
        .run(),
    );
    return ok({ questionId, acceptedAnswerId: null, solved: false });
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_qa_answers SET is_accepted = 1 WHERE id = ?`).bind(answerId).run(),
  );
  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_qa_questions SET solved = 1, accepted_answer_id = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(answerId, now, questionId)
      .run(),
  );

  if (answer.author_id !== viewer.user.id) {
    await notify(env, {
      userId: answer.author_id,
      actorId: viewer.user.id,
      type: "qa_accepted",
      targetType: "qa_question",
      targetId: questionId,
      payload: {
        title: question.title.slice(0, 48),
      },
    });
  }

  return ok({ questionId, acceptedAnswerId: answerId, solved: true });
}

/* ============================================================
   POST /api/community/qa/answers/:answerId/upvote
   ============================================================ */

export async function toggleQaAnswerUpvote({ env, viewer, answerId }) {
  if (!UUID.test(answerId)) throw new ApiError("NOT_FOUND", "回答不存在", 404);
  const answer = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_qa_answers WHERE id = ? AND status = 'active'`)
      .bind(answerId)
      .first(),
  );
  if (!answer) throw new ApiError("NOT_FOUND", "回答不存在", 404);

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 FROM community_qa_answer_upvotes WHERE answer_id = ? AND user_id = ?`)
      .bind(answerId, viewer.user.id)
      .first(),
  );

  let upvotedByMe = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_qa_answer_upvotes WHERE answer_id = ? AND user_id = ?`)
        .bind(answerId, viewer.user.id)
        .run(),
    );
  } else {
    upvotedByMe = true;
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_qa_answer_upvotes (answer_id, user_id, created_at) VALUES (?, ?, ?)`,
      )
        .bind(answerId, viewer.user.id, Date.now())
        .run(),
    );
  }

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_qa_answers
          SET upvote_count = (SELECT COUNT(*) FROM community_qa_answer_upvotes WHERE answer_id = ?)
        WHERE id = ?`,
    )
      .bind(answerId, answerId)
      .run(),
  );

  const updated = await withDbRetry(() =>
    env.DB.prepare(`SELECT upvote_count FROM community_qa_answers WHERE id = ?`).bind(answerId).first(),
  );

  return ok({
    id: answerId,
    upvotedByMe,
    upvoteCount: Number(updated?.upvote_count || 0),
  });
}
