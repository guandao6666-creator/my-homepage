/**
 * Guandao OS 1.6 · 社区实用百宝箱（Community Vault）后端
 *
 * 定位：真正高频实用的社区知识卡片共享库，支持分享可一键复制或一键存入 Guandao Notes 的：
 *   - AI 提示词（prompt）
 *   - 代码片段（snippet）
 *   - 效率技巧（shortcut）
 *   - 宝藏工具（tool）
 *   - 学习干货（study）
 *   - 生活妙招（life）
 *
 * 路由：
 *   - GET    /api/community/vault/stats         公开统计与热榜精选
 *   - GET    /api/community/vault               列表（支持 sort/category/q/bookmarked/mine）
 *   - POST   /api/community/vault               发布实用卡片（严格校验 https 外链与标签）
 *   - POST   /api/community/vault/:id/helpful   切换「👍 实用」（触发站内通知）
 *   - POST   /api/community/vault/:id/bookmark  切换「🔖 收藏」
 *   - DELETE /api/community/vault/:id           作者或管理员下架
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const VAULT_CATEGORIES = {
  prompt: { emoji: "🤖", label: "AI 提示词" },
  snippet: { emoji: "💻", label: "代码片段" },
  shortcut: { emoji: "⚡", label: "效率技巧" },
  tool: { emoji: "🛠️", label: "宝藏工具" },
  study: { emoji: "📚", label: "学习干货" },
  life: { emoji: "🌿", label: "生活妙招" },
};

export function normalizeVaultCategory(raw) {
  const key = String(raw || "prompt").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(VAULT_CATEGORIES, key) ? key : "prompt";
}

/** 严格校验可选的外部参考链接：仅允许空串或 https:// 协议。 */
export function normalizeVaultLink(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 360) {
    throw new ApiError("INVALID_INPUT", "外链长度不能超过 360 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("INVALID_INPUT", "请输入合法的 https:// 链接", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("INVALID_INPUT", "参考链接仅支持 https:// 安全协议", 400);
  }
  return parsed.toString();
}

/** 清洗并去重标签数组（最多 3 个，每个最多 16 字）。 */
export function normalizeVaultTags(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string") {
    list = raw.split(/[,，\s]+/);
  }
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

function mapVaultRow(row, viewerId, { helpfulByMe = false, bookmarkedByMe = false } = {}) {
  const category = normalizeVaultCategory(row.category);
  const meta = VAULT_CATEGORIES[category];
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: meta.emoji,
    categoryLabel: meta.label,
    body: row.body,
    tags: parseTagsJson(row.tags_json),
    linkUrl: row.link_url || "",
    helpfulCount: Number(row.helpful_count || 0),
    bookmarkCount: Number(row.bookmark_count || 0),
    helpfulByMe: Boolean(helpfulByMe),
    bookmarkedByMe: Boolean(bookmarkedByMe),
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "creator",
      displayName: row.display_name || row.handle || "社区创作者",
      avatarUrl: row.avatar_url || null,
    },
  };
}

async function loadInteractionSets(env, ids, viewerId) {
  const helpful = new Set();
  const bookmarked = new Set();
  if (!viewerId || !ids.length) return { helpful, bookmarked };
  const placeholders = ids.map(() => "?").join(", ");
  const [hRows, bRows] = await Promise.all([
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT item_id FROM community_vault_helpful WHERE user_id = ? AND item_id IN (${placeholders})`,
      )
        .bind(viewerId, ...ids)
        .all(),
    ),
    withDbRetry(() =>
      env.DB.prepare(
        `SELECT item_id FROM community_vault_bookmarks WHERE user_id = ? AND item_id IN (${placeholders})`,
      )
        .bind(viewerId, ...ids)
        .all(),
    ),
  ]);
  for (const r of hRows?.results || []) helpful.add(r.item_id);
  for (const r of bRows?.results || []) bookmarked.add(r.item_id);
  return { helpful, bookmarked };
}

/* ============================================================
   GET /api/community/vault/stats
   ============================================================ */

export async function getVaultStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_vault_items WHERE status = 'active') AS totalItems,
           (SELECT COUNT(*) FROM community_vault_helpful) AS totalHelpful,
           (SELECT COUNT(*) FROM community_vault_bookmarks) AS totalBookmarks`,
      ).first(),
    );
    const topRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT v.id, v.author_id, v.title, v.category, v.body, v.tags_json, v.link_url,
                v.helpful_count, v.bookmark_count, v.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_vault_items v
           LEFT JOIN creator_profiles p ON p.user_id = v.author_id
          WHERE v.status = 'active'
          ORDER BY v.helpful_count DESC, v.bookmark_count DESC, v.created_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalItems: Number(counts?.totalItems || 0),
      totalHelpful: Number(counts?.totalHelpful || 0),
      totalBookmarks: Number(counts?.totalBookmarks || 0),
      categories: VAULT_CATEGORIES,
      topItem: topRow ? mapVaultRow(topRow, null) : null,
    });
  } catch {
    return ok({
      totalItems: 0,
      totalHelpful: 0,
      totalBookmarks: 0,
      categories: VAULT_CATEGORIES,
      topItem: null,
    });
  }
}

/* ============================================================
   GET /api/community/vault
   ============================================================ */

export async function listVaultItems({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const sort = String(url?.searchParams?.get("sort") || "hot").toLowerCase() === "latest" ? "latest" : "hot";
  const categoryParam = String(url?.searchParams?.get("category") || "").trim().toLowerCase();
  const hasCategory = categoryParam && Object.prototype.hasOwnProperty.call(VAULT_CATEGORIES, categoryParam);
  const query = String(url?.searchParams?.get("q") || "").trim().slice(0, 60);
  const onlyBookmarked = url?.searchParams?.get("bookmarked") === "1";
  const onlyMine = url?.searchParams?.get("mine") === "1";

  if ((onlyBookmarked || onlyMine) && !viewerId) {
    return ok({ items: [], categories: VAULT_CATEGORIES });
  }

  try {
    const conds = ["v.status = 'active'"];
    const binds = [];
    let joinBookmark = "";

    if (onlyBookmarked && viewerId) {
      joinBookmark = "INNER JOIN community_vault_bookmarks mb ON mb.item_id = v.id AND mb.user_id = ?";
      binds.push(viewerId);
    }
    if (onlyMine && viewerId) {
      conds.push("v.author_id = ?");
      binds.push(viewerId);
    }
    if (hasCategory) {
      conds.push("v.category = ?");
      binds.push(categoryParam);
    }
    if (query) {
      const like = `%${query}%`;
      conds.push("(v.title LIKE ? OR v.body LIKE ? OR v.tags_json LIKE ?)");
      binds.push(like, like, like);
    }

    const orderBy =
      sort === "latest"
        ? "v.created_at DESC"
        : "v.helpful_count DESC, v.bookmark_count DESC, v.created_at DESC";

    const rows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT v.id, v.author_id, v.title, v.category, v.body, v.tags_json, v.link_url,
                v.helpful_count, v.bookmark_count, v.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_vault_items v
           ${joinBookmark}
           LEFT JOIN creator_profiles p ON p.user_id = v.author_id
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
      visible.push(row);
    }

    const { helpful, bookmarked } = await loadInteractionSets(
      env,
      visible.map((r) => r.id),
      viewerId,
    );

    return ok({
      items: visible.map((r) =>
        mapVaultRow(r, viewerId, {
          helpfulByMe: helpful.has(r.id),
          bookmarkedByMe: bookmarked.has(r.id),
        }),
      ),
      categories: VAULT_CATEGORIES,
    });
  } catch {
    return ok({ items: [], categories: VAULT_CATEGORIES });
  }
}

/* ============================================================
   POST /api/community/vault
   ============================================================ */

export async function createVaultItem({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, session.user);
  const body = await readJson(request, 16 * 1024);

  const title = cleanText(body?.title, 80);
  if (!title || title.length < 2) {
    throw new ApiError("INVALID_INPUT", "标题至少需要 2 个字", 400);
  }
  const content = cleanText(body?.body, 2000);
  if (!content || content.length < 6) {
    throw new ApiError("INVALID_INPUT", "正文内容至少需要 6 个字", 400);
  }
  const category = normalizeVaultCategory(body?.category);
  const tags = normalizeVaultTags(body?.tags);
  const linkUrl = normalizeVaultLink(body?.linkUrl);

  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_vault_items
        (id, author_id, title, category, body, tags_json, link_url, helpful_count, bookmark_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'active', ?)`,
    )
      .bind(id, viewer.user.id, title, category, content, JSON.stringify(tags), linkUrl, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT v.id, v.author_id, v.title, v.category, v.body, v.tags_json, v.link_url,
              v.helpful_count, v.bookmark_count, v.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_vault_items v
         LEFT JOIN creator_profiles p ON p.user_id = v.author_id
        WHERE v.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ item: mapVaultRow(row, viewer.user.id) }, 201);
}

/* ============================================================
   POST /api/community/vault/:id/helpful
   ============================================================ */

export async function toggleVaultHelpful({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "卡片不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title, status FROM community_vault_items WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") throw new ApiError("NOT_FOUND", "卡片不存在", 404);
  if (await isBlockedEither(env, viewer.user.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_vault_helpful WHERE item_id = ? AND user_id = ?`)
      .bind(id, viewer.user.id)
      .first(),
  );

  let helpfulByMe = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_vault_helpful WHERE item_id = ? AND user_id = ?`)
        .bind(id, viewer.user.id)
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_vault_items SET helpful_count = MAX(0, helpful_count - 1) WHERE id = ?`)
        .bind(id)
        .run(),
    );
  } else {
    helpfulByMe = true;
    await withDbRetry(() =>
      env.DB.prepare(`INSERT OR IGNORE INTO community_vault_helpful (item_id, user_id, created_at) VALUES (?, ?, ?)`)
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_vault_items SET helpful_count = helpful_count + 1 WHERE id = ?`)
        .bind(id)
        .run(),
    );
    if (row.author_id !== viewer.user.id) {
      await notify(env, {
        userId: row.author_id,
        type: "vault_helpful",
        actorId: viewer.user.id,
        payload: { title: row.title },
      }).catch(() => {});
    }
  }

  const latest = await withDbRetry(() =>
    env.DB.prepare(`SELECT helpful_count FROM community_vault_items WHERE id = ?`).bind(id).first(),
  );

  return ok({ id, helpfulByMe, helpfulCount: Number(latest?.helpful_count || 0) });
}

/* ============================================================
   POST /api/community/vault/:id/bookmark
   ============================================================ */

export async function toggleVaultBookmark({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "卡片不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_vault_items WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") throw new ApiError("NOT_FOUND", "卡片不存在", 404);
  if (await isBlockedEither(env, viewer.user.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_vault_bookmarks WHERE item_id = ? AND user_id = ?`)
      .bind(id, viewer.user.id)
      .first(),
  );

  let bookmarkedByMe = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_vault_bookmarks WHERE item_id = ? AND user_id = ?`)
        .bind(id, viewer.user.id)
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_vault_items SET bookmark_count = MAX(0, bookmark_count - 1) WHERE id = ?`)
        .bind(id)
        .run(),
    );
  } else {
    bookmarkedByMe = true;
    await withDbRetry(() =>
      env.DB.prepare(`INSERT OR IGNORE INTO community_vault_bookmarks (item_id, user_id, created_at) VALUES (?, ?, ?)`)
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_vault_items SET bookmark_count = bookmark_count + 1 WHERE id = ?`)
        .bind(id)
        .run(),
    );
  }

  const latest = await withDbRetry(() =>
    env.DB.prepare(`SELECT bookmark_count FROM community_vault_items WHERE id = ?`).bind(id).first(),
  );

  return ok({ id, bookmarkedByMe, bookmarkCount: Number(latest?.bookmark_count || 0) });
}

/* ============================================================
   DELETE /api/community/vault/:id
   ============================================================ */

export async function deleteVaultItem({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "卡片不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_vault_items WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") throw new ApiError("NOT_FOUND", "卡片不存在", 404);

  const isAdmin = viewer.user.role === "admin" || viewer.moderatorRole === "moderator";
  if (row.author_id !== viewer.user.id && !isAdmin) {
    throw new ApiError("FORBIDDEN", "只有作者或管理员可以下架此卡片", 403);
  }

  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_vault_items SET status = 'deleted' WHERE id = ?`).bind(id).run(),
  );

  return ok({ id, deleted: true });
}
