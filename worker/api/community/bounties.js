/**
 * Guandao OS 2.0.1 · 社区微任务与技能互换广场（Community Skill Swap & Micro-Bounties）后端
 *
 * 定位：支持社区成员发布「求助微任务 / 技能互换 / 共创招募」，提供耗时预估、可提供的回馈/技能、
 *       一键顶帖加油（cheer）、成员提交方案应征接力（claim）、发起者确认结对与完结流转，并联动站内通知。
 *
 * 路由：
 *   - GET    /api/community/bounties/stats                   公开统计与活跃微任务精选
 *   - GET    /api/community/bounties                         列表（mode/domain/state/sort/q/mine/page）
 *   - POST   /api/community/bounties                         发布新微任务或技能互换
 *   - GET    /api/community/bounties/:id                     详情 + 应征接力列表
 *   - PATCH  /api/community/bounties/:id                     作者/管理员更新状态（open/matched/done）或内容
 *   - DELETE /api/community/bounties/:id                     作者/管理员删除
 *   - POST   /api/community/bounties/:id/cheer               切换「🔥 帮顶/加油」
 *   - POST   /api/community/bounties/:id/claims              提交应征接力自荐
 *   - PATCH  /api/community/bounties/claims/:claimId         发起者采纳/取消采纳某个应征
 *   - DELETE /api/community/bounties/claims/:claimId         应征者/发起者/管理员撤回删除
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, isStaff, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const BOUNTY_MODES = {
  help: { emoji: "🆘", label: "微任务求助" },
  swap: { emoji: "🤝", label: "技能互换" },
  collab: { emoji: "🚀", label: "共创招募" },
};

export const BOUNTY_DOMAINS = {
  code: { emoji: "💻", label: "编程开发" },
  design: { emoji: "🎨", label: "视觉设计" },
  writing: { emoji: "✍️", label: "文案翻译" },
  career: { emoji: "💼", label: "简历求职" },
  life: { emoji: "🌱", label: "生活兴趣" },
};

export const BOUNTY_EFFORTS = {
  quick: { emoji: "⚡", label: "15~30 分钟" },
  medium: { emoji: "⏱️", label: "1~3 小时" },
  deep: { emoji: "🗓️", label: "周末/持续" },
};

export const BOUNTY_STATES = {
  open: { emoji: "🟢", label: "招募中" },
  matched: { emoji: "🤝", label: "已结对进行中" },
  done: { emoji: "✅", label: "已完成" },
};

export function normalizeBountyMode(raw) {
  const key = String(raw || "help").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BOUNTY_MODES, key) ? key : "help";
}

export function normalizeBountyDomain(raw) {
  const key = String(raw || "code").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BOUNTY_DOMAINS, key) ? key : "code";
}

export function normalizeBountyEffort(raw) {
  const key = String(raw || "quick").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BOUNTY_EFFORTS, key) ? key : "quick";
}

export function normalizeBountyState(raw) {
  const key = String(raw || "open").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BOUNTY_STATES, key) ? key : "open";
}

export function normalizeBountyTags(raw) {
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

function mapAuthor(row, prefix = "author") {
  return {
    id: row[`${prefix}_id`],
    handle: row[`${prefix}_handle`] || "",
    displayName: row[`${prefix}_name`] || "社区成员",
    avatarUrl: row[`${prefix}_avatar`] || null,
  };
}

function mapBounty(row, { cheered = false, viewer = null } = {}) {
  const modeMeta = BOUNTY_MODES[row.mode] || BOUNTY_MODES.help;
  const domainMeta = BOUNTY_DOMAINS[row.domain] || BOUNTY_DOMAINS.code;
  const effortMeta = BOUNTY_EFFORTS[row.effort] || BOUNTY_EFFORTS.quick;
  const stateMeta = BOUNTY_STATES[row.state] || BOUNTY_STATES.open;
  const tags = String(row.tags || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    mode: row.mode,
    modeEmoji: modeMeta.emoji,
    modeLabel: modeMeta.label,
    domain: row.domain,
    domainEmoji: domainMeta.emoji,
    domainLabel: domainMeta.label,
    effort: row.effort,
    effortEmoji: effortMeta.emoji,
    effortLabel: effortMeta.label,
    state: row.state,
    stateEmoji: stateMeta.emoji,
    stateLabel: stateMeta.label,
    title: row.title,
    needDetail: row.need_detail || "",
    offerDetail: row.offer_detail || "",
    tags,
    claimCount: Number(row.claim_count || 0),
    cheerCount: Number(row.cheer_count || 0),
    cheered: Boolean(cheered),
    canManage: Boolean(viewerId && (viewerId === row.author_id || staff)),
    author: mapAuthor(row),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function mapClaim(row, { bountyAuthorId = null, viewer = null } = {}) {
  const viewerId = viewer?.id || null;
  const staff = Boolean(viewer && (viewer.staff || isStaff(viewer.role)));
  return {
    id: row.id,
    bountyId: row.bounty_id,
    pitch: row.pitch || "",
    claimStatus: row.claim_status === "accepted" ? "accepted" : "pending",
    canAccept: Boolean(viewerId && (viewerId === bountyAuthorId || staff)),
    canDelete: Boolean(viewerId && (viewerId === row.user_id || viewerId === bountyAuthorId || staff)),
    applicant: mapAuthor(row, "user"),
    createdAt: Number(row.created_at || 0),
  };
}

/* ============================================================
   GET /api/community/bounties/stats
   ============================================================ */

export async function getBountyStats({ env }) {
  const counts = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT
         COUNT(*) AS total_bounties,
         SUM(CASE WHEN state = 'open' THEN 1 ELSE 0 END) AS open_count,
         SUM(CASE WHEN state = 'matched' THEN 1 ELSE 0 END) AS matched_count,
         SUM(CASE WHEN state = 'done' THEN 1 ELSE 0 END) AS done_count,
         COALESCE(SUM(claim_count), 0) AS total_claims,
         COALESCE(SUM(cheer_count), 0) AS total_cheers
       FROM community_bounties
       WHERE status = 'active'`,
    ).first(),
  );

  const spotlight = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT id, mode, domain, state, title, claim_count, cheer_count
       FROM community_bounties
       WHERE status = 'active'
       ORDER BY CASE WHEN state = 'open' THEN 0 ELSE 1 END, cheer_count DESC, created_at DESC
       LIMIT 1`,
    ).first(),
  );

  const topBounty = spotlight
    ? {
        id: spotlight.id,
        mode: spotlight.mode,
        modeEmoji: (BOUNTY_MODES[spotlight.mode] || BOUNTY_MODES.help).emoji,
        modeLabel: (BOUNTY_MODES[spotlight.mode] || BOUNTY_MODES.help).label,
        domainLabel: (BOUNTY_DOMAINS[spotlight.domain] || BOUNTY_DOMAINS.code).label,
        state: spotlight.state,
        stateLabel: (BOUNTY_STATES[spotlight.state] || BOUNTY_STATES.open).label,
        title: spotlight.title,
        claimCount: Number(spotlight.claim_count || 0),
        cheerCount: Number(spotlight.cheer_count || 0),
      }
    : null;

  return ok({
    totalBounties: Number(counts?.total_bounties || 0),
    openCount: Number(counts?.open_count || 0),
    matchedCount: Number(counts?.matched_count || 0),
    doneCount: Number(counts?.done_count || 0),
    totalClaims: Number(counts?.total_claims || 0),
    totalCheers: Number(counts?.total_cheers || 0),
    topBounty,
  });
}

/* ============================================================
   GET /api/community/bounties
   ============================================================ */

export async function listBounties({ env, viewer, url }) {
  const modeParam = String(url.searchParams.get("mode") || "all").trim().toLowerCase();
  const domainParam = String(url.searchParams.get("domain") || "all").trim().toLowerCase();
  const stateParam = String(url.searchParams.get("state") || "all").trim().toLowerCase();
  const sortParam = String(url.searchParams.get("sort") || "recent").trim().toLowerCase();
  const q = cleanText(String(url.searchParams.get("q") || ""), 60).trim();
  const mine = url.searchParams.get("mine") === "1";
  const page = Math.max(1, Math.min(50, Number(url.searchParams.get("page") || 1) || 1));
  const limit = 16;
  const offset = (page - 1) * limit;

  const where = ["b.status = 'active'"];
  const binds = [];

  if (modeParam !== "all" && Object.prototype.hasOwnProperty.call(BOUNTY_MODES, modeParam)) {
    where.push("b.mode = ?");
    binds.push(modeParam);
  }
  if (domainParam !== "all" && Object.prototype.hasOwnProperty.call(BOUNTY_DOMAINS, domainParam)) {
    where.push("b.domain = ?");
    binds.push(domainParam);
  }
  if (stateParam !== "all" && Object.prototype.hasOwnProperty.call(BOUNTY_STATES, stateParam)) {
    where.push("b.state = ?");
    binds.push(stateParam);
  }
  if (mine) {
    if (!viewer?.id) return ok({ items: [], total: 0, page, hasMore: false });
    where.push(
      "(b.author_id = ? OR EXISTS (SELECT 1 FROM community_bounty_claims c WHERE c.bounty_id = b.id AND c.user_id = ? AND c.status = 'active'))",
    );
    binds.push(viewer.id, viewer.id);
  }
  if (q) {
    where.push("(b.title LIKE ? OR b.need_detail LIKE ? OR b.offer_detail LIKE ? OR b.tags LIKE ?)");
    const like = `%${q}%`;
    binds.push(like, like, like, like);
  }
  if (viewer?.id) {
    where.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks bl
         WHERE (bl.blocker_id = ? AND bl.blocked_id = b.author_id)
            OR (bl.blocker_id = b.author_id AND bl.blocked_id = ?)
       )`,
    );
    binds.push(viewer.id, viewer.id);
  }

  const orderSql =
    sortParam === "hot"
      ? "b.cheer_count DESC, b.claim_count DESC, b.created_at DESC"
      : sortParam === "open"
        ? "CASE WHEN b.state = 'open' THEN 0 WHEN b.state = 'matched' THEN 1 ELSE 2 END, b.created_at DESC"
        : "b.created_at DESC";

  const whereSql = where.join(" AND ");
  const countRow = await withDbRetry(() =>
    env.DB.prepare(`SELECT COUNT(*) AS cnt FROM community_bounties b WHERE ${whereSql}`)
      .bind(...binds)
      .first(),
  );
  const total = Number(countRow?.cnt || 0);

  const res = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT b.*,
              p.handle AS author_handle,
              p.display_name AS author_name,
              p.avatar_url AS author_avatar
       FROM community_bounties b
       LEFT JOIN creator_profiles p ON p.user_id = b.author_id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
    )
      .bind(...binds, limit, offset)
      .all(),
  );
  const rows = res?.results || [];

  const cheeredSet = new Set();
  if (viewer?.id && rows.length > 0) {
    const placeholders = rows.map(() => "?").join(",");
    const cRes = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT bounty_id FROM community_bounty_cheers
         WHERE user_id = ? AND bounty_id IN (${placeholders})`,
      )
        .bind(viewer.id, ...rows.map((r) => r.id))
        .all(),
    );
    for (const r of cRes?.results || []) cheeredSet.add(r.bounty_id);
  }

  return ok({
    items: rows.map((r) => mapBounty(r, { cheered: cheeredSet.has(r.id), viewer })),
    total,
    page,
    hasMore: offset + rows.length < total,
  });
}

/* ============================================================
   POST /api/community/bounties
   ============================================================ */

export async function createBounty({ env, request, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const body = await readJson(request, 12_288);
  const mode = normalizeBountyMode(body.mode);
  const domain = normalizeBountyDomain(body.domain);
  const effort = normalizeBountyEffort(body.effort);
  const title = cleanText(String(body.title || ""), 80).trim();
  const needDetail = cleanText(String(body.needDetail || body.need_detail || ""), 800).trim();
  const offerDetail = cleanText(String(body.offerDetail || body.offer_detail || ""), 400).trim();
  const tags = normalizeBountyTags(body.tags);

  if (title.length < 3) throw new ApiError("BAD_REQUEST", "请填写至少 3 个字的互助标题", 400);
  if (needDetail.length < 6) throw new ApiError("BAD_REQUEST", "请清楚描述你的需求或互换内容（至少 6 字）", 400);

  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_bounties
       (id, author_id, mode, domain, effort, state, title, need_detail, offer_detail, tags, claim_count, cheer_count, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, 0, 0, 'active', ?, ?)`,
    )
      .bind(id, viewer.id, mode, domain, effort, title, needDetail, offerDetail, tags.join(","), now, now)
      .run(),
  );

  const created = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT b.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_bounties b
       LEFT JOIN creator_profiles p ON p.user_id = b.author_id
       WHERE b.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ bounty: mapBounty(created, { cheered: false, viewer }) }, 201);
}

/* ============================================================
   GET /api/community/bounties/:id
   ============================================================ */

export async function getBountyDetail({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的互助 ID", 400);
  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT b.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_bounties b
       LEFT JOIN creator_profiles p ON p.user_id = b.author_id
       WHERE b.id = ? AND b.status = 'active'`,
    )
      .bind(id)
      .first(),
  );
  if (!row) throw new ApiError("NOT_FOUND", "该互助需求不存在或已删除", 404);
  if (viewer?.id && viewer.id !== row.author_id && (await isBlockedEither(env, viewer.id, row.author_id))) {
    throw new ApiError("NOT_FOUND", "该互助需求不可见", 404);
  }

  let cheered = false;
  if (viewer?.id) {
    const cRow = await withDbRetry(() =>
      env.DB.prepare(`SELECT 1 FROM community_bounty_cheers WHERE bounty_id = ? AND user_id = ?`)
        .bind(id, viewer.id)
        .first(),
    );
    cheered = Boolean(cRow);
  }

  const claimWhere = ["c.bounty_id = ?", "c.status = 'active'"];
  const claimBinds = [id];
  if (viewer?.id) {
    claimWhere.push(
      `NOT EXISTS (
         SELECT 1 FROM community_blocks bl
         WHERE (bl.blocker_id = ? AND bl.blocked_id = c.user_id)
            OR (bl.blocker_id = c.user_id AND bl.blocked_id = ?)
       )`,
    );
    claimBinds.push(viewer.id, viewer.id);
  }

  const claimsRes = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*,
              p.handle AS user_handle,
              p.display_name AS user_name,
              p.avatar_url AS user_avatar
       FROM community_bounty_claims c
       LEFT JOIN creator_profiles p ON p.user_id = c.user_id
       WHERE ${claimWhere.join(" AND ")}
       ORDER BY CASE WHEN c.claim_status = 'accepted' THEN 0 ELSE 1 END, c.created_at ASC
       LIMIT 60`,
    )
      .bind(...claimBinds)
      .all(),
  );

  return ok({
    bounty: mapBounty(row, { cheered, viewer }),
    claims: (claimsRes?.results || []).map((r) => mapClaim(r, { bountyAuthorId: row.author_id, viewer })),
  });
}

/* ============================================================
   PATCH /api/community/bounties/:id
   ============================================================ */

export async function updateBounty({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的互助 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT * FROM community_bounties WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "该互助需求不存在", 404);
  if (existing.author_id !== viewer.id && !viewer.staff && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有发起者或管理员可以修改", 403);
  }

  const body = await readJson(request, 8192);
  const state = body.state !== undefined ? normalizeBountyState(body.state) : existing.state;
  const title = body.title !== undefined ? cleanText(String(body.title || ""), 80).trim() : existing.title;
  const needDetail =
    body.needDetail !== undefined ? cleanText(String(body.needDetail || ""), 800).trim() : existing.need_detail;
  const offerDetail =
    body.offerDetail !== undefined ? cleanText(String(body.offerDetail || ""), 400).trim() : existing.offer_detail;

  if (title.length < 3) throw new ApiError("BAD_REQUEST", "标题至少 3 个字", 400);
  if (needDetail.length < 6) throw new ApiError("BAD_REQUEST", "需求说明至少 6 个字", 400);

  await withDbRetry(() =>
    env.DB.prepare(
      `UPDATE community_bounties
       SET state = ?, title = ?, need_detail = ?, offer_detail = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(state, title, needDetail, offerDetail, Date.now(), id)
      .run(),
  );

  const updated = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT b.*, p.handle AS author_handle, p.display_name AS author_name, p.avatar_url AS author_avatar
       FROM community_bounties b
       LEFT JOIN creator_profiles p ON p.user_id = b.author_id
       WHERE b.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ bounty: mapBounty(updated, { viewer }) });
}

/* ============================================================
   DELETE /api/community/bounties/:id
   ============================================================ */

export async function deleteBounty({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的互助 ID", 400);
  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id FROM community_bounties WHERE id = ? AND status = 'active'`).bind(id).first(),
  );
  if (!existing) throw new ApiError("NOT_FOUND", "该互助需求不存在", 404);
  if (existing.author_id !== viewer.id && !viewer.staff && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有发起者或管理员可以删除", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_bounties SET status = 'deleted', updated_at = ? WHERE id = ?`)
      .bind(Date.now(), id)
      .run(),
  );
  return ok({ deleted: true, id });
}

/* ============================================================
   POST /api/community/bounties/:id/cheer
   ============================================================ */

export async function toggleBountyCheer({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的互助 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const bounty = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title FROM community_bounties WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!bounty) throw new ApiError("NOT_FOUND", "该互助需求不存在", 404);
  if (viewer.id !== bounty.author_id && (await isBlockedEither(env, viewer.id, bounty.author_id))) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 FROM community_bounty_cheers WHERE bounty_id = ? AND user_id = ?`)
      .bind(id, viewer.id)
      .first(),
  );

  let cheered = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.batch([
        env.DB.prepare(`DELETE FROM community_bounty_cheers WHERE bounty_id = ? AND user_id = ?`).bind(id, viewer.id),
        env.DB.prepare(`UPDATE community_bounties SET cheer_count = MAX(0, cheer_count - 1) WHERE id = ?`).bind(id),
      ]),
    );
  } else {
    cheered = true;
    await withDbRetry(() =>
      env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO community_bounty_cheers (bounty_id, user_id, created_at) VALUES (?, ?, ?)`)
          .bind(id, viewer.id, Date.now()),
        env.DB.prepare(`UPDATE community_bounties SET cheer_count = cheer_count + 1 WHERE id = ?`).bind(id),
      ]),
    );
    if (bounty.author_id !== viewer.id) {
      await notify(env, {
        userId: bounty.author_id,
        actorId: viewer.id,
        type: "bounty_cheered",
        targetType: "bounty",
        targetId: id,
        payload: { title: bounty.title },
      }).catch(() => {});
    }
  }

  const fresh = await withDbRetry(() =>
    env.DB.prepare(`SELECT cheer_count FROM community_bounties WHERE id = ?`).bind(id).first(),
  );
  return ok({ cheered, cheerCount: Number(fresh?.cheer_count || 0) });
}

/* ============================================================
   POST /api/community/bounties/:id/claims
   ============================================================ */

export async function createBountyClaim({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("BAD_REQUEST", "无效的互助 ID", 400);
  await assertCommentAllowed(env, viewer.id);
  await ensureProfile(env, viewer.user || viewer);

  const bounty = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, title, state FROM community_bounties WHERE id = ? AND status = 'active'`)
      .bind(id)
      .first(),
  );
  if (!bounty) throw new ApiError("NOT_FOUND", "该互助需求不存在", 404);
  if (bounty.state === "done") throw new ApiError("BAD_REQUEST", "该互助需求已完结，无需再应征", 400);
  if (viewer.id !== bounty.author_id && (await isBlockedEither(env, viewer.id, bounty.author_id))) {
    throw new ApiError("FORBIDDEN", "无法应征该需求", 403);
  }

  const body = await readJson(request, 8192);
  const pitch = cleanText(String(body.pitch || ""), 500).trim();
  if (pitch.length < 4) throw new ApiError("BAD_REQUEST", "请简单说明你能提供的帮助或互换方案（至少 4 字）", 400);

  const claimId = crypto.randomUUID();
  const now = Date.now();
  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_bounty_claims (id, bounty_id, user_id, pitch, claim_status, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', 'active', ?, ?)`,
      ).bind(claimId, id, viewer.id, pitch, now, now),
      env.DB.prepare(`UPDATE community_bounties SET claim_count = claim_count + 1, updated_at = ? WHERE id = ?`)
        .bind(now, id),
    ]),
  );

  if (bounty.author_id !== viewer.id) {
    await notify(env, {
      userId: bounty.author_id,
      actorId: viewer.id,
      type: "bounty_claimed",
      targetType: "bounty",
      targetId: id,
      payload: { title: bounty.title, excerpt: pitch.slice(0, 48) },
    }).catch(() => {});
  }

  const created = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*, p.handle AS user_handle, p.display_name AS user_name, p.avatar_url AS user_avatar
       FROM community_bounty_claims c
       LEFT JOIN creator_profiles p ON p.user_id = c.user_id
       WHERE c.id = ?`,
    )
      .bind(claimId)
      .first(),
  );

  return ok({ claim: mapClaim(created, { bountyAuthorId: bounty.author_id, viewer }) }, 201);
}

/* ============================================================
   PATCH /api/community/bounties/claims/:claimId
   ============================================================ */

export async function toggleAcceptBountyClaim({ env, viewer, claimId }) {
  if (!UUID.test(claimId)) throw new ApiError("BAD_REQUEST", "无效的应征 ID", 400);
  const claim = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.*, b.author_id AS bounty_author_id, b.title AS bounty_title, b.state AS bounty_state
       FROM community_bounty_claims c
       JOIN community_bounties b ON b.id = c.bounty_id
       WHERE c.id = ? AND c.status = 'active' AND b.status = 'active'`,
    )
      .bind(claimId)
      .first(),
  );
  if (!claim) throw new ApiError("NOT_FOUND", "应征记录不存在", 404);
  if (claim.bounty_author_id !== viewer.id && !viewer.staff && !isStaff(viewer.role)) {
    throw new ApiError("FORBIDDEN", "只有需求发起者或管理员可以确认结对", 403);
  }

  const nextStatus = claim.claim_status === "accepted" ? "pending" : "accepted";
  const nextBountyState = nextStatus === "accepted" ? "matched" : claim.bounty_state === "done" ? "done" : "open";
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(`UPDATE community_bounty_claims SET claim_status = ?, updated_at = ? WHERE id = ?`)
        .bind(nextStatus, now, claimId),
      env.DB.prepare(`UPDATE community_bounties SET state = ?, updated_at = ? WHERE id = ?`)
        .bind(nextBountyState, now, claim.bounty_id),
    ]),
  );

  if (nextStatus === "accepted" && claim.user_id !== viewer.id) {
    await notify(env, {
      userId: claim.user_id,
      actorId: viewer.id,
      type: "bounty_accepted",
      targetType: "bounty",
      targetId: claim.bounty_id,
      payload: { title: claim.bounty_title },
    }).catch(() => {});
  }

  return ok({ claimId, claimStatus: nextStatus, bountyState: nextBountyState });
}

/* ============================================================
   DELETE /api/community/bounties/claims/:claimId
   ============================================================ */

export async function deleteBountyClaim({ env, viewer, claimId }) {
  if (!UUID.test(claimId)) throw new ApiError("BAD_REQUEST", "无效的应征 ID", 400);
  const claim = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT c.id, c.bounty_id, c.user_id, b.author_id AS bounty_author_id
       FROM community_bounty_claims c
       JOIN community_bounties b ON b.id = c.bounty_id
       WHERE c.id = ? AND c.status = 'active'`,
    )
      .bind(claimId)
      .first(),
  );
  if (!claim) throw new ApiError("NOT_FOUND", "应征记录不存在", 404);
  if (
    claim.user_id !== viewer.id &&
    claim.bounty_author_id !== viewer.id &&
    !viewer.staff &&
    !isStaff(viewer.role)
  ) {
    throw new ApiError("FORBIDDEN", "无权撤回该应征", 403);
  }

  await withDbRetry(() =>
    env.DB.batch([
      env.DB.prepare(`UPDATE community_bounty_claims SET status = 'deleted', updated_at = ? WHERE id = ?`)
        .bind(Date.now(), claimId),
      env.DB.prepare(`UPDATE community_bounties SET claim_count = MAX(0, claim_count - 1) WHERE id = ?`)
        .bind(claim.bounty_id),
    ]),
  );
  return ok({ deleted: true, id: claimId });
}
