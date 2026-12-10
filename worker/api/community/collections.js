/**
 * Guandao OS 1.9 · 社区宝藏清单广场（Community Curated Collections）后端
 *
 * 定位：可协作共建的结构化书单 / 工具包 / 学习路线 / 城市攻略合集：
 *   - 5 大高频分类（编程技术 / 效率工具 / 学习路线 / 书影音游 / 城市生活）
 *   - 支持开放社区成员补充条目（allowContribute）或仅作者维护
 *   - 严格校验外链协议（仅允许 https:// 或留空，拒绝 javascript:/data: 等危险协议）
 *   - 收藏通知（collection_starred）与共建补充通知（collection_contributed），遵循双向屏蔽
 *   - 前端支持个人勾选进度（本地清单模式）与一键导出 Markdown 待办清单至 Guandao Notes
 *
 * 路由：
 *   - GET    /api/community/collections/stats              公开统计与最热清单
 *   - GET    /api/community/collections                    清单列表（category/q/starred/mine/sort）
 *   - POST   /api/community/collections                    新建清单（可附带初始条目）
 *   - GET    /api/community/collections/:id                清单详情与全部条目
 *   - DELETE /api/community/collections/:id                作者或管理员删除清单
 *   - POST   /api/community/collections/:id/items          追加条目（作者或开放共建成员）
 *   - DELETE /api/community/collections/items/:itemId      条目作者/清单作者/管理员删除条目
 *   - POST   /api/community/collections/:id/star           切换收藏状态
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const COLLECTION_CATEGORIES = {
  dev: { emoji: "💻", label: "编程技术" },
  tools: { emoji: "🛠️", label: "效率工具" },
  learn: { emoji: "📚", label: "学习路线" },
  media: { emoji: "🎬", label: "书影音游" },
  life: { emoji: "🧭", label: "城市生活" },
};

export function normalizeCollectionCategory(raw) {
  const key = String(raw || "dev").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(COLLECTION_CATEGORIES, key) ? key : "dev";
}

export function sanitizeHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length > 500) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function mapCollectionRow(row, viewerId, starredByMe = false) {
  const category = normalizeCollectionCategory(row.category);
  const meta = COLLECTION_CATEGORIES[category];
  return {
    id: row.id,
    title: row.title,
    category,
    categoryEmoji: meta.emoji,
    categoryLabel: meta.label,
    description: row.description || "",
    allowContribute: Boolean(Number(row.allow_contribute ?? 1)),
    itemCount: Math.max(0, Number(row.item_count || 0)),
    starCount: Math.max(0, Number(row.star_count || 0)),
    starredByMe: Boolean(starredByMe),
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

function mapItemRow(row, viewerId) {
  return {
    id: row.id,
    collectionId: row.collection_id,
    title: row.title,
    url: row.url || "",
    note: row.note || "",
    sortOrder: Number(row.sort_order || 0),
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
   GET /api/community/collections/stats
   ============================================================ */

export async function getCollectionStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_collections WHERE status = 'active') AS totalCollections,
           (SELECT COUNT(*) FROM community_collection_items WHERE status = 'active') AS totalItems,
           (SELECT COUNT(*) FROM community_collection_stars) AS totalStars`,
      ).first(),
    );
    const topRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT c.*, p.handle, p.display_name, p.avatar_url
           FROM community_collections c
           LEFT JOIN creator_profiles p ON p.user_id = c.author_id
          WHERE c.status = 'active'
          ORDER BY c.star_count DESC, c.item_count DESC, c.updated_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalCollections: Number(counts?.totalCollections || 0),
      totalItems: Number(counts?.totalItems || 0),
      totalStars: Number(counts?.totalStars || 0),
      categories: COLLECTION_CATEGORIES,
      featuredCollection: topRow ? mapCollectionRow(topRow, null) : null,
    });
  } catch {
    return ok({
      totalCollections: 0,
      totalItems: 0,
      totalStars: 0,
      categories: COLLECTION_CATEGORIES,
      featuredCollection: null,
    });
  }
}

/* ============================================================
   GET /api/community/collections
   ============================================================ */

export async function listCollections({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const sortParam = String(url?.searchParams?.get("sort") || "latest").trim().toLowerCase();
  const categoryParam = String(url?.searchParams?.get("category") || "").trim().toLowerCase();
  const hasCategory =
    categoryParam && Object.prototype.hasOwnProperty.call(COLLECTION_CATEGORIES, categoryParam);
  const query = String(url?.searchParams?.get("q") || "").trim().slice(0, 60);
  const onlyMine = url?.searchParams?.get("mine") === "1";
  const onlyStarred = url?.searchParams?.get("starred") === "1";

  if ((onlyMine || onlyStarred) && !viewerId) {
    return ok({ items: [], categories: COLLECTION_CATEGORIES });
  }

  const where = ["c.status = 'active'"];
  const binds = [];

  if (hasCategory) {
    where.push("c.category = ?");
    binds.push(categoryParam);
  }
  if (onlyMine && viewerId) {
    where.push("c.author_id = ?");
    binds.push(viewerId);
  }
  if (onlyStarred && viewerId) {
    where.push(
      "EXISTS (SELECT 1 FROM community_collection_stars s WHERE s.collection_id = c.id AND s.user_id = ?)",
    );
    binds.push(viewerId);
  }
  if (query) {
    const like = `%${query.replace(/[%_\\]/g, "\\$&")}%`;
    where.push("(c.title LIKE ? ESCAPE '\\' OR c.description LIKE ? ESCAPE '\\')");
    binds.push(like, like);
  }
  if (viewerId) {
    where.push(
      `NOT EXISTS (
        SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = c.author_id)
            OR (b.blocker_id = c.author_id AND b.blocked_id = ?)
      )`,
    );
    binds.push(viewerId, viewerId);
  }

  const orderSql =
    sortParam === "popular"
      ? "c.star_count DESC, c.item_count DESC, c.updated_at DESC"
      : "c.updated_at DESC, c.created_at DESC";

  try {
    const res = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT c.*, p.handle, p.display_name, p.avatar_url
           FROM community_collections c
           LEFT JOIN creator_profiles p ON p.user_id = c.author_id
          WHERE ${where.join(" AND ")}
          ORDER BY ${orderSql}
          LIMIT 40`,
      )
        .bind(...binds)
        .all(),
    );
    const rows = res?.results || [];
    const starredSet = new Set();
    if (viewerId && rows.length) {
      const ids = rows.map((r) => r.id);
      const ph = ids.map(() => "?").join(",");
      const sRes = await withDbRetry(() =>
        env.DB.prepare(
          `SELECT collection_id FROM community_collection_stars WHERE user_id = ? AND collection_id IN (${ph})`,
        )
          .bind(viewerId, ...ids)
          .all(),
      );
      for (const s of sRes?.results || []) starredSet.add(s.collection_id);
    }

    return ok({
      items: rows.map((r) => mapCollectionRow(r, viewerId, starredSet.has(r.id))),
      categories: COLLECTION_CATEGORIES,
    });
  } catch {
    return ok({ items: [], categories: COLLECTION_CATEGORIES });
  }
}

/* ============================================================
   POST /api/community/collections
   ============================================================ */

export async function createCollection({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer);
  const body = await readJson(request, 24 * 1024);
  const title = cleanText(String(body?.title || ""), 80).trim();
  const description = cleanText(String(body?.description || ""), 400).trim();
  const category = normalizeCollectionCategory(body?.category);
  const allowContribute = body?.allowContribute === false ? 0 : 1;

  if (title.length < 2) {
    throw new ApiError(400, "COLLECTION_TITLE_SHORT", "清单标题至少需要 2 个字");
  }

  const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 15) : [];
  const preparedItems = [];
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    const itTitle = cleanText(String(it?.title || ""), 100).trim();
    if (!itTitle) continue;
    const itUrl = sanitizeHttpsUrl(it?.url);
    const itNote = cleanText(String(it?.note || ""), 240).trim();
    preparedItems.push({ title: itTitle, url: itUrl, note: itNote, sortOrder: i });
  }

  await ensureProfile(env, viewer.user);
  const id = crypto.randomUUID();
  const now = Date.now();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO community_collections
         (id, author_id, title, category, description, allow_contribute, item_count, star_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?)`,
    ).bind(
      id,
      viewer.user.id,
      title,
      category,
      description,
      allowContribute,
      preparedItems.length,
      now,
      now,
    ),
  ];

  for (const it of preparedItems) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO community_collection_items
           (id, collection_id, author_id, title, url, note, sort_order, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      ).bind(crypto.randomUUID(), id, viewer.user.id, it.title, it.url, it.note, it.sortOrder, now),
    );
  }

  await withDbRetry(() => env.DB.batch(stmts));

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*, p.handle, p.display_name, p.avatar_url
         FROM community_collections c
         LEFT JOIN creator_profiles p ON p.user_id = c.author_id
        WHERE c.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ collection: mapCollectionRow(row, viewer.user.id, false) });
}

/* ============================================================
   GET /api/community/collections/:id
   ============================================================ */

export async function getCollectionDetail({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  }
  const viewerId = viewer?.user?.id || null;
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*, p.handle, p.display_name, p.avatar_url
         FROM community_collections c
         LEFT JOIN creator_profiles p ON p.user_id = c.author_id
        WHERE c.id = ? AND c.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在或已删除");
  if (viewerId && (await isBlockedEither(env, viewerId, row.author_id))) {
    throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不可访问");
  }

  let starredByMe = false;
  if (viewerId) {
    const sRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT 1 AS ok FROM community_collection_stars WHERE collection_id = ? AND user_id = ?`,
      )
        .bind(id, viewerId)
        .first(),
    );
    starredByMe = Boolean(sRow);
  }

  const itemWhere = ["i.collection_id = ?", "i.status = 'active'"];
  const itemBinds = [id];
  if (viewerId) {
    itemWhere.push(
      `NOT EXISTS (
        SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = i.author_id)
            OR (b.blocker_id = i.author_id AND b.blocked_id = ?)
      )`,
    );
    itemBinds.push(viewerId, viewerId);
  }

  const itemsRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT i.*, p.handle, p.display_name, p.avatar_url
         FROM community_collection_items i
         LEFT JOIN creator_profiles p ON p.user_id = i.author_id
        WHERE ${itemWhere.join(" AND ")}
        ORDER BY i.sort_order ASC, i.created_at ASC
        LIMIT 80`,
    )
      .bind(...itemBinds)
      .all(),
  );

  const canContribute = Boolean(
    viewerId && (row.author_id === viewerId || Number(row.allow_contribute ?? 1) === 1),
  );

  return ok({
    collection: mapCollectionRow(row, viewerId, starredByMe),
    items: (itemsRes?.results || []).map((r) => mapItemRow(r, viewerId)),
    canContribute,
  });
}

/* ============================================================
   DELETE /api/community/collections/:id
   ============================================================ */

export async function deleteCollection({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_collections WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  const isAdmin = viewer.user.role === "admin" || viewer.user.role === "moderator";
  if (row.author_id !== viewer.user.id && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "仅发起人或管理员可删除清单");
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_collections SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ id, deleted: true });
}

/* ============================================================
   POST /api/community/collections/:id/items
   ============================================================ */

export async function addCollectionItem({ env, request, viewer, id }) {
  await assertCommentAllowed(env, viewer);
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  }
  const col = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, author_id, title, allow_contribute, item_count FROM community_collections WHERE id = ? AND status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!col) throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  if (await isBlockedEither(env, viewer.user.id, col.author_id)) {
    throw new ApiError(403, "BLOCKED", "无法向该清单补充条目");
  }
  const isOwner = col.author_id === viewer.user.id;
  if (!isOwner && Number(col.allow_contribute ?? 1) !== 1) {
    throw new ApiError(403, "CONTRIBUTE_CLOSED", "该清单已关闭社区共建，仅发起人可添加");
  }
  if (Number(col.item_count || 0) >= 80) {
    throw new ApiError(400, "COLLECTION_FULL", "单个清单最多收录 80 条资源");
  }

  const body = await readJson(request, 8 * 1024);
  const title = cleanText(String(body?.title || ""), 100).trim();
  if (title.length < 2) {
    throw new ApiError(400, "ITEM_TITLE_SHORT", "条目标题至少需要 2 个字");
  }
  const rawUrl = String(body?.url || "").trim();
  const url = sanitizeHttpsUrl(rawUrl);
  if (rawUrl && !url) {
    throw new ApiError(400, "INVALID_URL", "外链仅支持安全的 https:// 网址");
  }
  const note = cleanText(String(body?.note || ""), 240).trim();

  await ensureProfile(env, viewer.user);
  const itemId = crypto.randomUUID();
  const now = Date.now();
  const sortOrder = Number(col.item_count || 0) + 1;

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_collection_items
           (id, collection_id, author_id, title, url, note, sort_order, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      ).bind(itemId, id, viewer.user.id, title, url, note, sortOrder, now),
      env.DB.prepare(
        `UPDATE community_collections
            SET item_count = (SELECT COUNT(*) FROM community_collection_items WHERE collection_id = ? AND status = 'active'),
                updated_at = ?
          WHERE id = ?`,
      ).bind(id, now, id),
    ]),
  );

  if (!isOwner) {
    await notify(env, {
      userId: col.author_id,
      type: "collection_contributed",
      actorId: viewer.user.id,
      payload: { collectionId: id, title: col.title, excerpt: title },
    });
  }

  const itemRow = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT i.*, p.handle, p.display_name, p.avatar_url
         FROM community_collection_items i
         LEFT JOIN creator_profiles p ON p.user_id = i.author_id
        WHERE i.id = ?`,
    )
      .bind(itemId)
      .first(),
  );

  return ok({ item: mapItemRow(itemRow, viewer.user.id) });
}

/* ============================================================
   DELETE /api/community/collections/items/:itemId
   ============================================================ */

export async function deleteCollectionItem({ env, viewer, itemId }) {
  if (!UUID.test(String(itemId || ""))) {
    throw new ApiError(404, "ITEM_NOT_FOUND", "条目不存在");
  }
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT i.id, i.collection_id, i.author_id, c.author_id AS owner_id
         FROM community_collection_items i
         JOIN community_collections c ON c.id = i.collection_id
        WHERE i.id = ? AND i.status = 'active'`,
    )
      .bind(itemId)
      .first(),
  );
  if (!row) throw new ApiError(404, "ITEM_NOT_FOUND", "条目不存在");
  const isAdmin = viewer.user.role === "admin" || viewer.user.role === "moderator";
  if (row.author_id !== viewer.user.id && row.owner_id !== viewer.user.id && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "无权删除该条目");
  }

  const now = Date.now();
  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(`UPDATE community_collection_items SET status = 'deleted' WHERE id = ?`).bind(
        itemId,
      ),
      env.DB.prepare(
        `UPDATE community_collections
            SET item_count = (SELECT COUNT(*) FROM community_collection_items WHERE collection_id = ? AND status = 'active'),
                updated_at = ?
          WHERE id = ?`,
      ).bind(row.collection_id, now, row.collection_id),
    ]),
  );

  return ok({ id: itemId, deleted: true });
}

/* ============================================================
   POST /api/community/collections/:id/star
   ============================================================ */

export async function toggleStarCollection({ env, viewer, id }) {
  if (!UUID.test(String(id || ""))) {
    throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  }
  const col = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_collections WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!col) throw new ApiError(404, "COLLECTION_NOT_FOUND", "清单不存在");
  if (await isBlockedEither(env, viewer.user.id, col.author_id)) {
    throw new ApiError(403, "BLOCKED", "无法收藏该清单");
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT 1 AS ok FROM community_collection_stars WHERE collection_id = ? AND user_id = ?`,
    )
      .bind(id, viewer.user.id)
      .first(),
  );

  let starred = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(
        `DELETE FROM community_collection_stars WHERE collection_id = ? AND user_id = ?`,
      )
        .bind(id, viewer.user.id)
        .run(),
    );
    starred = false;
  } else {
    await withDbRetry(() =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO community_collection_stars (collection_id, user_id, created_at) VALUES (?, ?, ?)`,
      )
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    starred = true;
    if (col.author_id !== viewer.user.id) {
      await notify(env, {
        userId: col.author_id,
        type: "collection_starred",
        actorId: viewer.user.id,
        payload: { collectionId: id, title: col.title },
      });
    }
  }

  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS c FROM community_collection_stars WHERE collection_id = ?`)
      .bind(id)
      .first(),
  );
  const starCount = Number(countRow?.c || 0);
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_collections SET star_count = ? WHERE id = ?`)
      .bind(starCount, id)
      .run(),
  );

  return ok({ starred, starCount });
}
