/**
 * Guandao OS 1.5 · 星河点歌台（Community Jukebox）后端
 *
 * - GET    /api/community/jukebox/stats    公开统计（总曲目数、总同频数与榜首曲目）
 * - GET    /api/community/jukebox          按热门/最新与风格筛选歌单
 * - POST   /api/community/jukebox          登录用户推荐一首歌（严格校验 https 外链）
 * - POST   /api/community/jukebox/:id/vibe 切换「🎧 同频共鸣」
 * - DELETE /api/community/jukebox/:id      作者或管理员下架曲目
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const JUKEBOX_GENRES = {
  lofi: { emoji: "🌙", label: "Lo-Fi 氛围" },
  indie: { emoji: "🎸", label: "独立民谣" },
  synth: { emoji: "🎹", label: "电子合成" },
  anime: { emoji: "✨", label: "动漫原声" },
  pop: { emoji: "🎤", label: "华语流行" },
  classic: { emoji: "🎻", label: "纯音乐" },
};

export function normalizeJukeboxGenre(raw) {
  const key = String(raw || "lofi").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(JUKEBOX_GENRES, key) ? key : "lofi";
}

/** 严格校验可选的外部试听链接：只允许空字符串或 https:// 协议。 */
export function normalizeTrackLink(raw) {
  const str = String(raw || "").trim();
  if (!str) return "";
  if (str.length > 300) {
    throw new ApiError("INVALID_INPUT", "外链长度不能超过 300 个字符", 400);
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ApiError("INVALID_INPUT", "请输入合法的 https:// 音乐链接", 400);
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError("INVALID_INPUT", "音乐链接仅支持 https:// 安全协议", 400);
  }
  return parsed.toString();
}

function mapTrackRow(row, viewerId, vibedByMe = false) {
  const genreKey = normalizeJukeboxGenre(row.genre);
  const meta = JUKEBOX_GENRES[genreKey];
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    genre: genreKey,
    genreEmoji: meta.emoji,
    genreLabel: meta.label,
    note: row.note || "",
    linkUrl: row.link_url || "",
    vibeCount: Number(row.vibe_count || 0),
    vibedByMe: Boolean(vibedByMe),
    isOwn: Boolean(viewerId && row.author_id === viewerId),
    createdAt: Number(row.created_at || 0),
    author: {
      id: row.author_id,
      handle: row.handle || "listener",
      displayName: row.display_name || row.handle || "星河听友",
      avatarUrl: row.avatar_url || null,
    },
  };
}

async function loadVibedSet(env, ids, viewerId) {
  const set = new Set();
  if (!viewerId || !ids.length) return set;
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT track_id FROM community_jukebox_vibes
        WHERE user_id = ? AND track_id IN (${placeholders})`,
    )
      .bind(viewerId, ...ids)
      .all(),
  );
  for (const r of rows?.results || []) set.add(r.track_id);
  return set;
}

/* ============================================================
   GET /api/community/jukebox/stats
   ============================================================ */

export async function getJukeboxStats({ env }) {
  try {
    const counts = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM community_jukebox_tracks WHERE status = 'active') AS totalTracks,
           (SELECT COUNT(*) FROM community_jukebox_vibes) AS totalVibes`,
      ).first(),
    );
    const topRow = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT t.id, t.author_id, t.title, t.artist, t.genre, t.note, t.link_url, t.vibe_count, t.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_jukebox_tracks t
           LEFT JOIN creator_profiles p ON p.user_id = t.author_id
          WHERE t.status = 'active'
          ORDER BY t.vibe_count DESC, t.created_at DESC
          LIMIT 1`,
      ).first(),
    );
    return ok({
      totalTracks: Number(counts?.totalTracks || 0),
      totalVibes: Number(counts?.totalVibes || 0),
      genres: JUKEBOX_GENRES,
      topTrack: topRow ? mapTrackRow(topRow, null, false) : null,
    });
  } catch {
    return ok({
      totalTracks: 0,
      totalVibes: 0,
      genres: JUKEBOX_GENRES,
      topTrack: null,
    });
  }
}

/* ============================================================
   GET /api/community/jukebox?sort=hot|latest&genre=...
   ============================================================ */

export async function listJukeboxTracks({ env, viewer, url }) {
  const viewerId = viewer?.user?.id || null;
  const sort = String(url?.searchParams?.get("sort") || "hot").toLowerCase() === "latest" ? "latest" : "hot";
  const genreParam = String(url?.searchParams?.get("genre") || "").trim().toLowerCase();
  const hasGenre = genreParam && Object.prototype.hasOwnProperty.call(JUKEBOX_GENRES, genreParam);

  try {
    const conds = ["t.status = 'active'"];
    const binds = [];
    if (hasGenre) {
      conds.push("t.genre = ?");
      binds.push(genreParam);
    }
    const orderBy = sort === "latest" ? "t.created_at DESC" : "t.vibe_count DESC, t.created_at DESC";
    const rows = await withDbRetry(() =>
      env.DB.prepare(
        `SELECT t.id, t.author_id, t.title, t.artist, t.genre, t.note, t.link_url, t.vibe_count, t.created_at,
                p.handle, p.display_name, p.avatar_url
           FROM community_jukebox_tracks t
           LEFT JOIN creator_profiles p ON p.user_id = t.author_id
          WHERE ${conds.join(" AND ")}
          ORDER BY ${orderBy}
          LIMIT 30`,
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

    const vibedSet = await loadVibedSet(
      env,
      visible.map((r) => r.id),
      viewerId,
    );

    return ok({
      items: visible.map((r) => mapTrackRow(r, viewerId, vibedSet.has(r.id))),
      genres: JUKEBOX_GENRES,
    });
  } catch {
    return ok({ items: [], genres: JUKEBOX_GENRES });
  }
}

/* ============================================================
   POST /api/community/jukebox
   ============================================================ */

export async function createJukeboxTrack({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, session.user);
  const body = await readJson(request, 8 * 1024);

  const title = cleanText(body?.title, 60);
  if (!title || title.length < 1) {
    throw new ApiError("INVALID_INPUT", "请填写歌曲名称", 400);
  }
  const artist = cleanText(body?.artist, 50);
  if (!artist || artist.length < 1) {
    throw new ApiError("INVALID_INPUT", "请填写歌手或创作者", 400);
  }
  const genre = normalizeJukeboxGenre(body?.genre);
  const note = body?.note ? cleanText(body.note, 180) : "";
  const linkUrl = normalizeTrackLink(body?.linkUrl);

  const id = crypto.randomUUID();
  const now = Date.now();

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_jukebox_tracks
        (id, author_id, title, artist, genre, note, link_url, vibe_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'active', ?)`,
    )
      .bind(id, viewer.user.id, title, artist, genre, note, linkUrl, now)
      .run(),
  );

  const row = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT t.id, t.author_id, t.title, t.artist, t.genre, t.note, t.link_url, t.vibe_count, t.created_at,
              p.handle, p.display_name, p.avatar_url
         FROM community_jukebox_tracks t
         LEFT JOIN creator_profiles p ON p.user_id = t.author_id
        WHERE t.id = ?`,
    )
      .bind(id)
      .first(),
  );

  return ok({ track: mapTrackRow(row, viewer.user.id, false) }, 201);
}

/* ============================================================
   POST /api/community/jukebox/:id/vibe
   ============================================================ */

export async function toggleJukeboxVibe({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "曲目不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_jukebox_tracks WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") {
    throw new ApiError("NOT_FOUND", "曲目不存在", 404);
  }
  if (await isBlockedEither(env, viewer.user.id, row.author_id)) {
    throw new ApiError("FORBIDDEN", "无法与该用户互动", 403);
  }

  const existing = await withDbRetry(() =>
    env.DB.prepare(`SELECT 1 AS ok FROM community_jukebox_vibes WHERE track_id = ? AND user_id = ?`)
      .bind(id, viewer.user.id)
      .first(),
  );

  let vibed = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare(`DELETE FROM community_jukebox_vibes WHERE track_id = ? AND user_id = ?`)
        .bind(id, viewer.user.id)
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_jukebox_tracks SET vibe_count = MAX(0, vibe_count - 1) WHERE id = ?`)
        .bind(id)
        .run(),
    );
  } else {
    vibed = true;
    await withDbRetry(() =>
      env.DB.prepare(`INSERT OR IGNORE INTO community_jukebox_vibes (track_id, user_id, created_at) VALUES (?, ?, ?)`)
        .bind(id, viewer.user.id, Date.now())
        .run(),
    );
    await withDbRetry(() =>
      env.DB.prepare(`UPDATE community_jukebox_tracks SET vibe_count = vibe_count + 1 WHERE id = ?`)
        .bind(id)
        .run(),
    );
  }

  const updated = await withDbRetry(() =>
    env.DB.prepare(`SELECT vibe_count FROM community_jukebox_tracks WHERE id = ?`).bind(id).first(),
  );
  return ok({
    id,
    vibedByMe: vibed,
    vibeCount: Number(updated?.vibe_count || 0),
  });
}

/* ============================================================
   DELETE /api/community/jukebox/:id
   ============================================================ */

export async function deleteJukeboxTrack({ env, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "曲目不存在", 404);
  const row = await withDbRetry(() =>
    env.DB.prepare(`SELECT id, author_id, status FROM community_jukebox_tracks WHERE id = ?`)
      .bind(id)
      .first(),
  );
  if (!row || row.status !== "active") {
    throw new ApiError("NOT_FOUND", "曲目不存在", 404);
  }
  const staff = viewer.role === "admin" || viewer.role === "moderator";
  if (row.author_id !== viewer.user.id && !staff) {
    throw new ApiError("FORBIDDEN", "只能下架自己推荐的曲目", 403);
  }
  await withDbRetry(() =>
    env.DB.prepare(`UPDATE community_jukebox_tracks SET status = 'deleted' WHERE id = ?`)
      .bind(id)
      .run(),
  );
  return ok({ id, deleted: true });
}
