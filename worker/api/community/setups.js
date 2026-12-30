/**
 * Guandao OS 2.0.1 · 社区桌面装备与工作流陈列馆（Community Desk Setups & Gear Lab）后端
 *
 * 定位：支持社区成员按「桌搭主力 / EDC 随身 / Homelab / 书房学习 / 移动办公」5 大场景展示装备清单、
 *       分项装备预算汇总、风格标签、灵感收藏与装备交流问答，并联动站内通知。
 *
 * 路由：
 *   - GET    /api/community/setups/stats                 公开统计与人气桌搭精选
 *   - GET    /api/community/setups                       列表（category/style/sort/q/mine/page）
 *   - POST   /api/community/setups                       发布新装备清单
 *   - GET    /api/community/setups/:id                   详情 + 交流笔记列表
 *   - PATCH  /api/community/setups/:id                   作者/管理员更新装备或简介
 *   - DELETE /api/community/setups/:id                   作者/管理员删除
 *   - POST   /api/community/setups/:id/inspire           切换「✨ 灵感收藏/点赞」
 *   - POST   /api/community/setups/:id/notes             发表提问 / 夸夸 / 同款心得
 *   - DELETE /api/community/setups/notes/:noteId         作者/清单主人/管理员删除笔记
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const SETUP_CATEGORIES = {
  desk: { emoji: "🖥️", label: "桌搭主力" },
  edc: { emoji: "🎒", label: "EDC 随身" },
  homelab: { emoji: "🛰️", label: "Homelab 机柜" },
  study: { emoji: "📚", label: "书房学习" },
  mobile: { emoji: "💻", label: "移动办公" },
};

export const SETUP_STYLES = {
  minimal: { emoji: "🤍", label: "极简留白" },
  cyber: { emoji: "🌌", label: "赛博极光" },
  warm: { emoji: "🪵", label: "暖木治愈" },
  portable: { emoji: "⚡", label: "轻装便携" },
  pro: { emoji: "🛠️", label: "硬核生产力" },
};

export const SETUP_CURRENCIES = {
  CNY: "¥",
  USD: "$",
  EUR: "€",
  JPY: "¥",
  HKD: "HK$",
};

export const SETUP_NOTE_KINDS = {
  question: { emoji: "❓", label: "求同款/提问" },
  praise: { emoji: "✨", label: "点赞夸夸" },
  tip: { emoji: "💡", label: "升级建议" },
};

export function normalizeSetupCategory(raw) {
  const key = String(raw || "desk").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SETUP_CATEGORIES, key) ? key : "desk";
}

export function normalizeSetupStyle(raw) {
  const key = String(raw || "minimal").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SETUP_STYLES, key) ? key : "minimal";
}

export function normalizeSetupCurrency(raw) {
  const key = String(raw || "CNY").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(SETUP_CURRENCIES, key) ? key : "CNY";
}

export function normalizeSetupNoteKind(raw) {
  const key = String(raw || "question").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SETUP_NOTE_KINDS, key) ? key : "question";
}

export function sanitizeSetupHttpsUrl(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 320) {
    throw new ApiError("BAD_REQUEST", "装备参考链接长度不能超过 320 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("BAD_REQUEST", "装备参考链接必须为合法的 https:// 地址", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("BAD_REQUEST", "出于安全规范，装备链接仅支持 https:// 协议", 400);
  }
  return parsed.toString();
}

export function normalizeSetupTags(raw) {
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

export function normalizeGearItems(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const name = cleanText(String(entry.name || ""), 80).trim();
    if (!name) continue;
    const slot = cleanText(String(entry.slot || "装备"), 24).trim() || "装备";
    const note = cleanText(String(entry.note || ""), 140).trim();
    const rawPrice = Number(entry.price || 0);
    const price = Number.isFinite(rawPrice) ? Math.max(0, Math.min(9_999_999, Math.round(rawPrice))) : 0;
    const rawRating = Number(entry.rating ?? 5);
    const rating = Number.isFinite(rawRating) ? Math.max(1, Math.min(5, Math.round(rawRating))) : 5;
    const link = sanitizeSetupHttpsUrl(entry.link || "");
    out.push({ slot, name, price, rating, note, link });
    if (out.length >= 20) break;
  }
  return out;
}

function parseGearJson(str) {
  try {
    const parsed = JSON.parse(String(str || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapAuthor(row) {
  return {
    id: row.author_id,
    handle: row.author_handle || "",
    displayName: row.author_name || "社区成员",
    avatarUrl: row.author_avatar || null,
  };
}

function mapSetup(row, { inspired = false, viewer = null } = {}) {
  const catMeta = SETUP_CATEGORIES[row.category] || SETUP_CATEGORIES.desk;
  const styleMeta = SETUP_STYLES[row.style_tag] || SETUP_STYLES.minimal;
  const currency = normalizeSetupCurrency(row.currency);
  const tags = String(row.tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const gear = parseGearJson(row.gear_json);
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    category: row.category,
    categoryEmoji: catMeta.emoji,
    categoryLabel: catMeta.label,
    styleTag: row.style_tag,
    styleEmoji: styleMeta.emoji,
    styleLabel: styleMeta.label,
    title: row.title,
    summary: row.summary || "",
    currency,
    currencySymbol: SETUP_CURRENCIES[currency] || "¥",
    totalBudget: Number(row.total_budget || 0),
    gear,
    gearCount: Number(row.gear_count || gear.length),
    tags,
    inspireCount: Number(row.inspire_count || 0),
    noteCount: Number(row.note_count || 0),
    inspired: Boolean(inspired),
    canManage: Boolean(viewerId && (viewerId === row.author_id || staff)),
    author: mapAuthor(row),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function mapSetupNote(row, { setupAuthorId = null, viewer = null } = {}) {
  const kindMeta = SETUP_NOTE_KINDS[row.kind] || SETUP_NOTE_KINDS.question;
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    setupId: row.setup_id,
    kind: row.kind,
    kindEmoji: kindMeta.emoji,
    kindLabel: kindMeta.label,
    body: row.body,
    canDelete: Boolean(viewerId && (viewerId === row.author_id || viewerId === setupAuthorId || staff)),
    author: mapAuthor(row),
    createdAt: Number(row.created_at || 0),
  };
}

/* ============================================================
   GET /api/community/setups/stats
   ============================================================ */

export async function getSetupStats({ env }) {
  const counts = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT
         COUNT(*) AS total_setups,
         COALESCE(SUM(gear_count), 0) AS total_gear,
         COALESCE(SUM(inspire_count), 0) AS total_inspires,
         COALESCE(SUM(note_count), 0) AS total_notes
       FROM community_setups
       WHERE status = 'active'`,
    ).first(),
  );

  const featured = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, category, style_tag, title, currency, total_budget, gear_count, inspire_count
       FROM community_setups
       WHERE status = 'active'
       ORDER BY inspire_count DESC, created_at DESC
       LIMIT 1`,
    ).first(),
  );

  const topSetup = featured
    ? {
        id: featured.id,
        category: featured.category,
        categoryEmoji: (SETUP_CATEGORIES[featured.category] || SETUP_CATEGORIES.desk).emoji,
        categoryLabel: (SETUP_CATEGORIES[featured.category] || SETUP_CATEGORIES.desk).label,
        styleLabel: (SETUP_STYLES[featured.style_tag] || SETUP_STYLES.minimal).label,
        title: featured.title,
        currency: normalizeSetupCurrency(featured.currency),
        currencySymbol: SETUP_CURRENCIES[normalizeSetupCurrency(featured.currency)] || "¥",
        totalBudget: Number(featured.total_budget || 0),
        gearCount: Number(featured.gear_count || 0),
        inspireCount: Number(featured.inspire_count || 0),
      }
    : null;

  return ok({
    totalSetups: Number(counts?.total_setups || 0),
    totalGear: Number(counts?.total_gear || 0),
    totalInspires: Number(counts?.total_inspires || 0),
    totalNotes: Number(counts?.total_notes || 0),
    topSetup,
  });
}

/* ============================================================
   GET /api/community/setups
   ============================================================ */

export async function listSetups({ env, viewer, url }) {
  const catParam = String(url.searchParams.get("category") || "all").trim().toLowerCase();
  const styleParam = String(url.searchParams.get("style") || "all").trim().toLowerCase();
  const sortParam = String(url.searchParams.get("sort") || "recent").trim().toLowerCase();
  const q = cleanText(String(url.searchParams.get("q") || ""), 60).trim();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number(url.searchParams.get("page") || 1) || 1));
  const limit = 16;
  const offset = (page - 1) * limit;

  const where = ["s.status = 'active'"];
  const binds = [];

  if (catParam !== "all" && Object.prototype.hasOwnProperty.call(SETUP_CATEGORIES, catParam)) {
    where.push("s.category = ?");
    binds.push(catParam);
  }
  if (styleParam !== "all" && Object.prototype.hasOwnProperty.call(SETUP_STYLES, styleParam)) {
    where.push("s.style_tag = ?");
    binds.push(styleParam);
  }
  if (mine) {
    if (!viewer?.id) return ok({ items: [], total: 0, page, hasMore: false });
    where.push(
      "(s.author_id = ? OR EXISTS (SELECT 1 FROM community_setup_inspires si WHERE si.setup_id = s.id AND si.user_id = ?))",
    );
    binds.push(viewer.id, viewer.id);
  }
  if (q) {
    where.push("(s.title LIKE ? OR s.summary LIKE ? OR s.tags LIKE ? OR s.gear_json LIKE ?)");
    const like = `%${q}%`;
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

  const orderSql =
    sortParam === "top"
      ? "s.inspire_count DESC, s.created_at DESC"
      : sortParam === "budget"
        ? "s.total_budget DESC, s.created_at DESC"
        : "s.created_at DESC";

  const whereSql = where.join(" AND ");
  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM community_setups s WHERE ${whereSql}`)
      .bind(...binds)
      .first(),
  );
  const total = Number(countRow?.cnt || 0);

  const res = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_setups s
       LEFT JOIN creator_profiles p ON p.user_id = s.author_id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
    )
      .bind(...binds, limit, offset)
      .all(),
  );
  const rows = res?.results || [];

  const inspiredSet = new Set();
  if (viewer?.id && rows.length > 0) {
    const placeholders = rows.map(() => "?").join(",");
    const iRes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT setup_id FROM community_setup_inspires
         WHERE user_id = ? AND setup_id IN (${placeholders})`,
      )
        .bind(viewer.id, ...rows.map((r) => r.id))
        .all(),
    );
    for (const r of iRes?.results || []) inspiredSet.add(r.setup_id);
  }

  return ok({
    items: rows.map((r) => mapSetup(r, { inspired: inspiredSet.has(r.id), viewer })),
    total,
    page,
    hasMore: offset + rows.length < total,
  });
}

/* ============================================================
   POST /api/community/setups
   ============================================================ */

export async function createSetup({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request, 24_576);
  const category = normalizeSetupCategory(body.category);
  const styleTag = normalizeSetupStyle(body.styleTag || body.style_tag);
  const currency = normalizeSetupCurrency(body.currency);
  const title = cleanText(String(body.title || ""), 80).trim();
  const summary = cleanText(String(body.summary || ""), 800).trim();
  const tags = normalizeSetupTags(body.tags);
  const gear = normalizeGearItems(body.gear);

  if (title.length < 2) throw new ApiError("BAD_REQUEST", "请填写至少 2 个字的装备清单标题", 400);
  if (summary.length < 4) throw new ApiError("BAD_REQUEST", "请简单介绍一下你的桌面/工作流思路（至少 4 字）", 400);
  if (gear.length < 1) throw new ApiError("BAD_REQUEST", "请至少添加 1 件核心装备条目", 400);

  const totalBudget = gear.reduce((sum, item) => sum + item.price, 0);
  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_setups
       (id, author_id, category, style_tag, title, summary, currency, total_budget, gear_json, gear_count, tags, inspire_count, note_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'active', ?, ?)`,
    )
      .bind(
        id,
        viewer.id,
        category,
        styleTag,
        title,
        summary,
        currency,
        totalBudget,
        JSON.stringify(gear),
        gear.length,
        tags.join(","),
        now,
        now,
      )
      .run(),
  );

  const created = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_setups s
       LEFT JOIN creator_profiles p ON p.user_id = s.author_id
       WHERE s.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ setup: mapSetup(created, { inspired: false, viewer }) }, 201);
}

/* ============================================================
   GET /api/community/setups/:id
   ============================================================ */

export async function getSetupDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的装备清单 ID", 400);

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_setups s
       LEFT JOIN creator_profiles p ON p.user_id = s.author_id
       WHERE s.id = ? AND s.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "该装备清单不存在或已删除", 404);

  if (viewer?.id && viewer.id !== row.author_id && (await isBlockedEither(env, viewer.id, row.author_id))) {
    throw new ApiError("NOT_FOUND", "该装备清单不存在或不可见", 404);
  }

  let inspired = false;
  if (viewer?.id) {
    const iRow = await withDbRetry(() =>
      env.DB.prepare(`SELECT 1 FROM community_setup_inspires WHERE setup_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .first(),
    );
    inspired = Boolean(iRow);
  }

  const noteWhere = ["n.setup_id = ?", "n.status = 'active'"];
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
      `SELECT n.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_setup_notes n
       LEFT JOIN creator_profiles p ON p.user_id = n.author_id
       WHERE ${noteWhere.join(" AND ")}
       ORDER BY n.created_at ASC
       LIMIT 100`,
    )
      .bind(...noteBinds)
      .all(),
  );

  return ok({
    setup: mapSetup(row, { inspired, viewer }),
    notes: (notesRes?.results || []).map((r) => mapSetupNote(r, { setupAuthorId: row.author_id, viewer })),
  });
}

/* ============================================================
   PATCH /api/community/setups/:id
   ============================================================ */

export async function updateSetup({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的装备清单 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT * FROM community_setups WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "该装备清单不存在", 404);
  if (existing.author_id !== viewer.id && !viewer.staff && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有作者或管理员可以编辑该装备清单", 403);
  }

  const body = await readJson(request, 24_576);
  const category = body.category !== undefined ? normalizeSetupCategory(body.category) : existing.category;
  const styleTag = body.styleTag !== undefined ? normalizeSetupStyle(body.styleTag) : existing.style_tag;
  const currency = body.currency !== undefined ? normalizeSetupCurrency(body.currency) : existing.currency;
  const title = body.title !== undefined ? cleanText(String(body.title || ""), 80).trim() : existing.title;
  const summary = body.summary !== undefined ? cleanText(String(body.summary || ""), 800).trim() : existing.summary;
  const tags = body.tags !== undefined ? normalizeSetupTags(body.tags).join(",") : existing.tags;
  const gear = body.gear !== undefined ? normalizeGearItems(body.gear) : parseGearJson(existing.gear_json);

  if (title.length < 2) throw new ApiError("BAD_REQUEST", "标题至少 2 个字", 400);
  if (summary.length < 4) throw new ApiError("BAD_REQUEST", "简介至少 4 个字", 400);
  if (gear.length < 1) throw new ApiError("BAD_REQUEST", "请至少保留 1 件核心装备", 400);

  const totalBudget = gear.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_setups
       SET category = ?, style_tag = ?, title = ?, summary = ?, currency = ?, total_budget = ?, gear_json = ?, gear_count = ?, tags = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(category, styleTag, title, summary, currency, totalBudget, JSON.stringify(gear), gear.length, tags, now, id)
      .run(),
  );

  const updated = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT s.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_setups s
       LEFT JOIN creator_profiles p ON p.user_id = s.author_id
       WHERE s.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ setup: mapSetup(updated, { viewer }) });
}

/* ============================================================
   DELETE /api/community/setups/:id
   ============================================================ */

export async function deleteSetup({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的装备清单 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_setups WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "该装备清单不存在", 404);
  if (existing.author_id !== viewer.id && !viewer.staff && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有作者或管理员可以删除", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_setups SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ deleted: true, id });
}

/* ============================================================
   POST /api/community/setups/:id/inspire
   ============================================================ */

export async function toggleSetupInspire({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的装备清单 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const setup = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title, inspire_count FROM community_setups WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!setup) throw new ApiError("NOT_FOUND", "该装备清单不存在", 404);
  if (viewer.id !== setup.author_id && (await isBlockedEither(env, viewer.id, setup.author_id))) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 FROM community_setup_inspires WHERE setup_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  let inspired = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.batch([
        env.DB.prepare(`DELETE FROM community_setup_inspires WHERE setup_id = ? AND user_id = ?`).bind(id, viewer.id),
        env.DB.prepare(`UPDATE community_setups SET inspire_count = MAX(0, inspire_count - 1) WHERE id = ?`).bind(id),
      ]),
    );
  } else {
    inspired = true;
    await withDbRetry(() =>
      env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO community_setup_inspires (setup_id, user_id, created_at) VALUES (?, ?, ?)`)
          .bind(id, viewer.id, Date.now()),
        env.DB.prepare(`UPDATE community_setups SET inspire_count = inspire_count + 1 WHERE id = ?`).bind(id),
      ]),
    );
    if (setup.author_id !== viewer.id) {
      await notify(env, {
        userId: setup.author_id,
        actorId: viewer.id,
        type: "setup_inspired",
        targetType: "setup",
        targetId: id,
        payload: { title: setup.title },
      }).catch(() => {});
    }
  }

  const fresh = await withDbRetry(() =>
    env.DB.prepare(`SELECT inspire_count FROM community_setups WHERE id = ?`).bind(id).first(),
  );
  return ok({ inspired, inspireCount: Number(fresh?.inspire_count || 0) });
}

/* ============================================================
   POST /api/community/setups/:id/notes
   ============================================================ */

export async function createSetupNote({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的装备清单 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const setup = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_setups WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!setup) throw new ApiError("NOT_FOUND", "该装备清单不存在", 404);
  if (viewer.id !== setup.author_id && (await isBlockedEither(env, viewer.id, setup.author_id))) {
    throw new ApiError("FORBIDDEN", "无法在该装备清单下留言", 403);
  }

  const body = await readJson(request, 8192);
  const kind = normalizeSetupNoteKind(body.kind);
  const text = cleanText(String(body.body || ""), 600).trim();
  if (text.length < 2) throw new ApiError("BAD_REQUEST", "留言内容至少 2 个字", 400);

  const noteId = crypto.randomUUID();
  const now = Date.now();
  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_setup_notes (id, setup_id, author_id, kind, body, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
      ).bind(noteId, id, viewer.id, kind, text, now),
      env.DB.prepare(`UPDATE community_setups SET note_count = note_count + 1, updated_at = ? WHERE id = ?`)
        .bind(now, id),
    ]),
  );

  if (setup.author_id !== viewer.id) {
    const kindMeta = SETUP_NOTE_KINDS[kind] || SETUP_NOTE_KINDS.question;
    await notify(env, {
      userId: setup.author_id,
      actorId: viewer.id,
      type: "setup_note",
      targetType: "setup",
      targetId: id,
      payload: { title: setup.title, kindLabel: kindMeta.label, excerpt: text.slice(0, 48) },
    }).catch(() => {});
  }

  const created = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_setup_notes n
       LEFT JOIN creator_profiles p ON p.user_id = n.author_id
       WHERE n.id = ?`,
    )
      .bind(noteId)
      .first(),
  );

  return ok({ note: mapSetupNote(created, { setupAuthorId: setup.author_id, viewer }) }, 201);
}

/* ============================================================
   DELETE /api/community/setups/notes/:noteId
   ============================================================ */

export async function deleteSetupNote({ env, viewer, noteId }) {
  if (!UUID.test(noteId)) throw new ApiError("BAD_REQUEST", "无效的留言 ID", 400);
  const note = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT n.id, n.setup_id, n.author_id, s.author_id AS setup_author_id
       FROM community_setup_notes n
       JOIN community_setups s ON s.id = n.setup_id
       WHERE n.id = ? AND n.status = 'active'`,
    )
      .bind(noteId)
      .first(),
  );
  if (!note) throw new ApiError("NOT_FOUND", "留言不存在或已删除", 404);
  if (
    note.author_id !== viewer.id &&
    note.setup_author_id !== viewer.id &&
    !viewer.staff &&
    !isStaff(viewer.role)
  ) {
    throw new ApiError("FORBIDDEN", "无权删除该留言", 403);
  }

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(`UPDATE community_setup_notes SET status = 'deleted' WHERE id = ?`).bind(noteId),
      env.DB.prepare(`UPDATE community_setups SET note_count = MAX(0, note_count - 1) WHERE id = ?`).bind(note.setup_id),
    ]),
  );
  return ok({ deleted: true, id: noteId });
}
