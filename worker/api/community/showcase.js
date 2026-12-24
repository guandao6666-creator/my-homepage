/**
 * Guandao OS 1.12 · 社区作品展厅与更新日志（Community Showcase & Ship Log）后端
 *
 * 定位：创作者与独立开发者展示已完成/迭代中的真实作品（网页应用、效率工具、设计作品、开源项目、内容专栏、硬件 DIY），
 *       支持版本更新日志（Ship Log）、一键「🌟 推荐点赞」与结构化评测反馈（体验评测 / Bug 线索 / 改进建议 / 合作交流）。
 *
 * 路由：
 *   - GET    /api/community/showcases/stats                 公开统计与精选作品
 *   - GET    /api/community/showcases                       作品列表（category/stage/q/mine/sort）
 *   - POST   /api/community/showcases                       发布作品
 *   - GET    /api/community/showcases/:id                   作品详情 + 更新日志 + 反馈列表
 *   - DELETE /api/community/showcases/:id                   作者或管理员删除作品
 *   - POST   /api/community/showcases/:id/applaud           切换推荐点赞
 *   - POST   /api/community/showcases/:id/updates           作者发布版本更新日志（可同步更新版本号/阶段）
 *   - POST   /api/community/showcases/:id/feedback          发表结构化评测反馈
 *   - DELETE /api/community/showcases/feedback/:feedbackId  反馈作者/作品作者/管理员删除反馈
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const SHOWCASE_CATEGORIES = {
  webapp: { emoji: "🌐", label: "Web 应用" },
  tool: { emoji: "🧰", label: "实用工具" },
  design: { emoji: "🎨", label: "设计创意" },
  content: { emoji: "📖", label: "内容专栏" },
  hardware: { emoji: "🔧", label: "硬件 DIY" },
};

export const SHOWCASE_STAGES = {
  wip: { emoji: "🚧", label: "打磨中" },
  beta: { emoji: "🧪", label: "公测中" },
  launched: { emoji: "🚀", label: "已发布" },
};

export const SHOWCASE_FEEDBACK_KINDS = {
  review: { emoji: "⭐", label: "体验评测" },
  idea: { emoji: "💡", label: "优化建议" },
  bug: { emoji: "🐞", label: "Bug 线索" },
  praise: { emoji: "🤝", label: "点赞交流" },
};

export function normalizeShowcaseCategory(raw) {
  const key = String(raw || "webapp").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SHOWCASE_CATEGORIES, key) ? key : "webapp";
}

export function normalizeShowcaseStage(raw) {
  const key = String(raw || "launched").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SHOWCASE_STAGES, key) ? key : "launched";
}

export function normalizeShowcaseFeedbackKind(raw) {
  const key = String(raw || "review").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SHOWCASE_FEEDBACK_KINDS, key) ? key : "review";
}

export function sanitizeHttpsUrl(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 320) {
    throw new ApiError("BAD_REQUEST", "链接长度不能超过 320 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("BAD_REQUEST", "请填写合法的 https:// 链接地址", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("BAD_REQUEST", "出于安全规范，作品链接仅支持 https:// 协议", 400);
  }
  return parsed.toString();
}

export function normalizeStackTags(raw) {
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

export function normalizeVersionLabel(raw) {
  const cleaned = cleanText(String(raw || "v1.0"), 24).trim();
  return cleaned || "v1.0";
}

function mapShowcaseRow(row, viewerId, applaudedByMe = false) {
  const category = normalizeShowcaseCategory(row.category);
  const catMeta = SHOWCASE_CATEGORIES[category];
  const stage = normalizeShowcaseStage(row.stage);
  const stageMeta = SHOWCASE_STAGES[stage];
  const stackTags = String(row.stack_tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  return {
    id: row.id,
    title: row.title,
    tagline: row.tagline || "",
    description: row.description || "",
    category,
    categoryEmoji: catMeta.emoji,
    categoryLabel: catMeta.label,
    stage,
    stageEmoji: stageMeta.emoji,
    stageLabel: stageMeta.label,
    versionLabel: row.version_label || "v1.0",
    demoUrl: row.demo_url || "",
    repoUrl: row.repo_url || "",
    stackTags,
    applaudCount: Math.max(0, Number(row.applaud_count || 0)),
    feedbackCount: Math.max(0, Number(row.feedback_count || 0)),
    updateCount: Math.max(0, Number(row.update_count || 0)),
    applaudedByMe: Boolean(applaudedByMe),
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

function mapUpdateRow(row) {
  return {
    id: row.id,
    showcaseId: row.showcase_id,
    versionLabel: row.version_label || "v1.0",
    notes: row.notes || "",
    createdAt: Number(row.created_at || 0),
  };
}

function mapFeedbackRow(row, viewerId) {
  const kind = normalizeShowcaseFeedbackKind(row.kind);
  const meta = SHOWCASE_FEEDBACK_KINDS[kind];
  return {
    id: row.id,
    showcaseId: row.showcase_id,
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

async function recalcApplaudCount(env, showcaseId) {
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM community_showcase_applauds WHERE showcase_id = ?`)
      .bind(showcaseId)
      .first(),
  );
  const count = Number(row?.n || 0);
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_showcases SET applaud_count = ? WHERE id = ?`)
      .bind(count, showcaseId)
      .run(),
  );
  return count;
}

async function recalcFeedbackCount(env, showcaseId, touchUpdatedAt = false) {
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM community_showcase_feedback WHERE showcase_id = ? AND status = 'active'`,
    )
      .bind(showcaseId)
      .first(),
  );
  const count = Number(row?.n || 0);
  if (touchUpdatedAt) {
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_showcases SET feedback_count = ?, updated_at = ? WHERE id = ?`)
        .bind(count, Date.now(), showcaseId)
        .run(),
    );
  } else {
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_showcases SET feedback_count = ? WHERE id = ?`)
        .bind(count, showcaseId)
        .run(),
    );
  }
  return count;
}

export async function getShowcaseStats({ env }) {
  try {
    const totals = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           COUNT(*) AS totalShowcases,
           SUM(CASE WHEN stage = 'launched' THEN 1 ELSE 0 END) AS launchedCount,
           SUM(applaud_count) AS totalApplauds,
           SUM(feedback_count) AS totalFeedback,
           SUM(update_count) AS totalUpdates
           FROM community_showcases
          WHERE status = 'active'`,
      ).first(),
    );
    const featured = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT id, title, tagline, category, stage, version_label, applaud_count, feedback_count
           FROM community_showcases
          WHERE status = 'active'
          ORDER BY applaud_count DESC, update_count DESC, updated_at DESC
          LIMIT 1`,
      ).first(),
    );
    let topShowcase = null;
    if (featured) {
      const cat = normalizeShowcaseCategory(featured.category);
      const st = normalizeShowcaseStage(featured.stage);
      topShowcase = {
        id: featured.id,
        title: featured.title,
        tagline: featured.tagline || "",
        category: cat,
        categoryEmoji: SHOWCASE_CATEGORIES[cat].emoji,
        stage: st,
        stageLabel: SHOWCASE_STAGES[st].label,
        versionLabel: featured.version_label || "v1.0",
        applaudCount: Number(featured.applaud_count || 0),
        feedbackCount: Number(featured.feedback_count || 0),
      };
    }
    return ok({
      totalShowcases: Number(totals?.totalShowcases || 0),
      launchedCount: Number(totals?.launchedCount || 0),
      totalApplauds: Number(totals?.totalApplauds || 0),
      totalFeedback: Number(totals?.totalFeedback || 0),
      totalUpdates: Number(totals?.totalUpdates || 0),
      topShowcase,
    });
  } catch {
    return ok({
      totalShowcases: 0,
      launchedCount: 0,
      totalApplauds: 0,
      totalFeedback: 0,
      totalUpdates: 0,
      topShowcase: null,
    });
  }
}

export async function listShowcases({ env, viewer, url }) {
  const categoryParam = String(url.searchParams.get("category") || "all").trim().toLowerCase();
  const stageParam = String(url.searchParams.get("stage") || "all").trim().toLowerCase();
  const sortParam = String(url.searchParams.get("sort") || "hot").trim().toLowerCase();
  const q = cleanText(url.searchParams.get("q") || "", 60).toLowerCase();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const limit = Math.max(1, Math.min(30, Number.parseInt(url.searchParams.get("limit") || "15", 10) || 15));
  const offset = (page - 1) * limit;

  const where = ["s.status = 'active'"];
  const binds = [];

  if (categoryParam !== "all" && Object.prototype.hasOwnProperty.call(SHOWCASE_CATEGORIES, categoryParam)) {
    where.push("s.category = ?");
    binds.push(categoryParam);
  }
  if (stageParam !== "all" && Object.prototype.hasOwnProperty.call(SHOWCASE_STAGES, stageParam)) {
    where.push("s.stage = ?");
    binds.push(stageParam);
  }
  if (mine) {
    if (!viewer?.id) {
      return ok({ items: [], total: 0, page, hasMore: false });
    }
    where.push("s.author_id = ?");
    binds.push(viewer.id);
  }
  if (q) {
    const like = `%${q}%`;
    where.push(
      "(LOWER(s.title) LIKE ? OR LOWER(s.tagline) LIKE ? OR LOWER(s.description) LIKE ? OR LOWER(s.stack_tags) LIKE ?)",
    );
    binds.push(like, like, like, like);
  }
  if (viewer?.id) {
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = s.author_id)
             OR (b.blocker_id = s.author_id AND b.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
  }

  let orderBy = "s.applaud_count DESC, s.feedback_count DESC, s.updated_at DESC";
  if (sortParam === "new") {
    orderBy = "s.created_at DESC";
  } else if (sortParam === "active") {
    orderBy = "s.updated_at DESC";
  }

  const whereSql = where.join(" AND ");
  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS n FROM community_showcases s WHERE ${whereSql}`)
      .bind(...binds)
      .first(),
  );
  const total = Number(countRow?.n || 0);

  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle, p.display_name, p.avatar_url
         FROM community_showcases s
         LEFT JOIN creator_profiles p ON p.user_id = s.author_id
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?`,
    )
      .bind(...binds, limit, offset)
      .all(),
  );

  const list = rows.results || [];
  const applaudedSet = new Set();
  if (viewer?.id && list.length > 0) {
    const placeholders = list.map(() => "?").join(", ");
    const ids = list.map((r) => r.id);
    const votes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT showcase_id FROM community_showcase_applauds
          WHERE user_id = ? AND showcase_id IN (${placeholders})`,
      )
        .bind(viewer.id, ...ids)
        .all(),
    );
    for (const v of votes.results || []) {
      applaudedSet.add(v.showcase_id);
    }
  }

  return ok({
    items: list.map((row) => mapShowcaseRow(row, viewer?.id, applaudedSet.has(row.id))),
    total,
    page,
    hasMore: offset + list.length < total,
  });
}

export async function createShowcase({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request);
  const title = cleanText(body?.title || "", 80).trim();
  if (title.length < 2) {
    throw new ApiError("BAD_REQUEST", "作品名称至少需要 2 个字符", 400);
  }
  const tagline = cleanText(body?.tagline || "", 140).trim();
  if (tagline.length < 4) {
    throw new ApiError("BAD_REQUEST", "请用一句话简介作品亮点（至少 4 个字符）", 400);
  }
  const description = cleanText(body?.description || "", 1500).trim();
  const category = normalizeShowcaseCategory(body?.category);
  const stage = normalizeShowcaseStage(body?.stage);
  const versionLabel = normalizeVersionLabel(body?.versionLabel);
  const demoUrl = sanitizeHttpsUrl(body?.demoUrl);
  const repoUrl = sanitizeHttpsUrl(body?.repoUrl);
  const stackTags = normalizeStackTags(body?.stackTags);
  const now = Date.now();
  const id = crypto.randomUUID();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_showcases
         (id, author_id, title, tagline, description, category, stage, version_label, demo_url, repo_url, stack_tags,
          applaud_count, feedback_count, update_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, 'active', ?, ?)`,
    )
      .bind(
        id,
        viewer.id,
        title,
        tagline,
        description,
        category,
        stage,
        versionLabel,
        demoUrl,
        repoUrl,
        stackTags.join(","),
        now,
        now,
      )
      .run(),
  );

  // 作者默认自带首赞，并写入第一条初始 Ship Log
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO community_showcase_applauds (showcase_id, user_id, created_at)
       VALUES (?, ?, ?)`,
    )
      .bind(id, viewer.id, now)
      .run(),
  );

  const initUpdateId = crypto.randomUUID();
  const initNote = cleanText(body?.initialLog || `首次上线展示：${tagline}`, 600).trim();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_showcase_updates (id, showcase_id, author_id, version_label, notes, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(initUpdateId, id, viewer.id, versionLabel, initNote, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle, p.display_name, p.avatar_url
         FROM community_showcases s
         LEFT JOIN creator_profiles p ON p.user_id = s.author_id
        WHERE s.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ showcase: mapShowcaseRow(row, viewer.id, true) }, 201);
}

export async function getShowcaseDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle, p.display_name, p.avatar_url
         FROM community_showcases s
         LEFT JOIN creator_profiles p ON p.user_id = s.author_id
        WHERE s.id = ? AND s.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "作品不存在或已下架", 404);
  if (viewer?.id && (await isBlockedEither(env, viewer.id, row.author_id))) {
    throw new ApiError("FORBIDDEN", "当前不可查看该作品", 403);
  }

  let applaudedByMe = false;
  if (viewer?.id) {
    const v = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT 1 FROM community_showcase_applauds WHERE showcase_id = ? AND user_id = ?`,
      )
        .bind(id, viewer.id)
        .first(),
    );
    applaudedByMe = Boolean(v);
  }

  const updatesRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, showcase_id, version_label, notes, created_at
         FROM community_showcase_updates
        WHERE showcase_id = ? AND status = 'active'
        ORDER BY created_at DESC
        LIMIT 30`,
    )
      .bind(id)
      .all(),
  );

  const fbWhere = ["f.showcase_id = ?", "f.status = 'active'"];
  const fbBinds = [id];
  if (viewer?.id) {
    fbWhere.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks b
          WHERE (b.blocker_id = ? AND b.blocked_id = f.author_id)
             OR (b.blocker_id = f.author_id AND b.blocked_id = ?)
       )`,
    );
    fbBinds.push(viewer.id, viewer.id);
  }

  const fbRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT f.*, p.handle, p.display_name, p.avatar_url
         FROM community_showcase_feedback f
         LEFT JOIN creator_profiles p ON p.user_id = f.author_id
        WHERE ${fbWhere.join(" AND ")}
        ORDER BY f.created_at ASC
        LIMIT 80`,
    )
      .bind(...fbBinds)
      .all(),
  );

  return ok({
    showcase: mapShowcaseRow(row, viewer?.id, applaudedByMe),
    updates: (updatesRes.results || []).map(mapUpdateRow),
    feedback: (fbRes.results || []).map((r) => mapFeedbackRow(r, viewer?.id)),
  });
}

export async function deleteShowcase({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_showcases WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  if (row.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有作品作者或管理员可以删除该作品", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_showcases SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ id, deleted: true });
}

export async function toggleShowcaseApplaud({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_showcases WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  if (await isBlockedEither(env, viewer.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "当前不可互动该作品", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 FROM community_showcase_applauds WHERE showcase_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  let applauded = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_showcase_applauds WHERE showcase_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .run(),
    );
  } else {
    applauded = true;
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_showcase_applauds (showcase_id, user_id, created_at)
         VALUES (?, ?, ?)`,
      )
        .bind(id, viewer.id, Date.now())
        .run(),
    );
    if (row.author_id !== viewer.id) {
      await notify(env, {
        userId: row.author_id,
        type: "showcase_applauded",
        actorId: viewer.id,
        targetType: "showcase",
        targetId: id,
        payload: { title: row.title },
      });
    }
  }

  const applaudCount = await recalcApplaudCount(env, id);
  return ok({ id, applauded, applaudCount });
}

export async function createShowcaseUpdate({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, stage FROM community_showcases WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  if (row.author_id !== viewer.id && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有作品作者可以发布版本更新日志", 403);
  }

  const body = await readJson(request);
  const versionLabel = normalizeVersionLabel(body?.versionLabel);
  const notes = cleanText(body?.notes || "", 800).trim();
  if (notes.length < 4) {
    throw new ApiError("BAD_REQUEST", "更新内容至少需要 4 个字符", 400);
  }
  const nextStage = body?.stage ? normalizeShowcaseStage(body.stage) : normalizeShowcaseStage(row.stage);
  const now = Date.now();
  const updateId = crypto.randomUUID();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_showcase_updates (id, showcase_id, author_id, version_label, notes, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(updateId, id, viewer.id, versionLabel, notes, now)
      .run(),
  );

  const countRow = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM community_showcase_updates WHERE showcase_id = ? AND status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  const updateCount = Number(countRow?.n || 1);

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_showcases
          SET version_label = ?, stage = ?, update_count = ?, updated_at = ?
        WHERE id = ?`,
    )
      .bind(versionLabel, nextStage, updateCount, now, id)
      .run(),
  );

  return ok(
    {
      update: {
        id: updateId,
        showcaseId: id,
        versionLabel,
        notes,
        createdAt: now,
      },
      versionLabel,
      stage: nextStage,
      stageLabel: SHOWCASE_STAGES[nextStage].label,
      stageEmoji: SHOWCASE_STAGES[nextStage].emoji,
      updateCount,
    },
    201,
  );
}

export async function createShowcaseFeedback({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_showcases WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "作品不存在", 404);
  if (await isBlockedEither(env, viewer.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "当前不可反馈该作品", 403);
  }

  const body = await readJson(request);
  const kind = normalizeShowcaseFeedbackKind(body?.kind);
  const text = cleanText(body?.body || "", 600).trim();
  if (text.length < 3) {
    throw new ApiError("BAD_REQUEST", "反馈内容至少需要 3 个字符", 400);
  }

  const now = Date.now();
  const feedbackId = crypto.randomUUID();
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_showcase_feedback (id, showcase_id, author_id, kind, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    )
      .bind(feedbackId, id, viewer.id, kind, text, now)
      .run(),
  );

  const feedbackCount = await recalcFeedbackCount(env, id, true);

  if (row.author_id !== viewer.id) {
    await notify(env, {
      userId: row.author_id,
      type: "showcase_feedback",
      actorId: viewer.id,
      targetType: "showcase",
      targetId: id,
      payload: {
        title: row.title,
        kind,
        kindLabel: SHOWCASE_FEEDBACK_KINDS[kind].label,
        excerpt: text.slice(0, 60),
      },
    });
  }

  const created = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT f.*, p.handle, p.display_name, p.avatar_url
         FROM community_showcase_feedback f
         LEFT JOIN creator_profiles p ON p.user_id = f.author_id
        WHERE f.id = ?`,
    )
      .bind(feedbackId)
      .first(),
  );

  return ok({ feedback: mapFeedbackRow(created, viewer.id), feedbackCount }, 201);
}

export async function deleteShowcaseFeedback({ env, viewer, feedbackId }) {
  if (!UUID.test(feedbackId)) throw new ApiError("NOT_FOUND", "反馈不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT f.id, f.showcase_id, f.author_id, s.author_id AS showcase_author_id
         FROM community_showcase_feedback f
         LEFT JOIN community_showcases s ON s.id = f.showcase_id
        WHERE f.id = ? AND f.status = 'active'`,
    )
      .bind(feedbackId)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "反馈不存在", 404);
  if (
    row.author_id !== viewer.id &&
    row.showcase_author_id !== viewer.id &&
    !isStaff(viewer.role)
  ) {
    throw new ApiError("FORBIDDEN", "没有权限删除这条反馈", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_showcase_feedback SET status = 'deleted' WHERE id = ?`)
      .bind(feedbackId)
      .run(),
  );

  const feedbackCount = await recalcFeedbackCount(env, row.showcase_id, false);
  return ok({ id: feedbackId, deleted: true, feedbackCount });
}
