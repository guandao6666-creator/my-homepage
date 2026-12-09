/**
 * Guandao OS 1.3 · 星云像素画板（Community Pixel Wall）后端
 *
 * 全社区共创的 24×16 实时像素壁画：
 * - GET  /api/community/pixels       读取整块画布、涂色格数、贡献 Top 5 创作者与 16 色调色板
 * - POST /api/community/pixels       登录用户落笔涂色（严格校验坐标、16 色白名单与轻量冷却）
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, readJson } from "./common.js";

export const PIXEL_WIDTH = 24;
export const PIXEL_HEIGHT = 16;

export const PIXEL_PALETTE = [
  "#0f172a", // 深夜星幕
  "#f8fafc", // 纯白星光
  "#38bdf8", // 极光天蓝
  "#818cf8", // 星云靛蓝
  "#c084fc", // 梦幻紫罗兰
  "#f472b6", // 樱花粉红
  "#fb7185", // 珊瑚绯红
  "#ef4444", // 炽热赤红
  "#fb923c", // 日落橘橙
  "#fbbf24", // 琥珀暖金
  "#fde047", // 星尘柠檬
  "#4ade80", // 极光翠绿
  "#2dd4bf", // 碧海青绿
  "#06b6d4", // 赛博青蓝
  "#94a3b8", // 银灰岩石
  "#a16207", // 暖棕大地
];

const PALETTE_SET = new Set(PIXEL_PALETTE.map((c) => c.toLowerCase()));
const COOLDOWN_MS = 1200;

/** 校验并归一化像素坐标与颜色。 */
export function validatePixelInput(body) {
  const x = Number(body?.x);
  const y = Number(body?.y);
  if (!Number.isInteger(x) || x < 0 || x >= PIXEL_WIDTH) {
    throw new ApiError("INVALID_INPUT", `横向坐标 x 必须在 0~${PIXEL_WIDTH - 1} 之间`, 400);
  }
  if (!Number.isInteger(y) || y < 0 || y >= PIXEL_HEIGHT) {
    throw new ApiError("INVALID_INPUT", `纵向坐标 y 必须在 0~${PIXEL_HEIGHT - 1} 之间`, 400);
  }
  const color = String(body?.color || "").trim().toLowerCase();
  if (!PALETTE_SET.has(color)) {
    throw new ApiError("INVALID_INPUT", "请选择调色板中的合法颜色", 400);
  }
  return { x, y, color };
}

/* ============================================================
   GET /api/community/pixels
   ============================================================ */

export async function getPixelWall({ env }) {
  try {
    const [cellRows, topRows] = await Promise.all([
      withDbRetry(() =>
        env.DB.prepare(
          `SELECT c.x, c.y, c.color, c.author_id, c.updated_at,
                  p.handle, p.display_name
             FROM community_pixel_cells c
             LEFT JOIN creator_profiles p ON p.user_id = c.author_id
            ORDER BY c.updated_at DESC
            LIMIT 400`,
        ).all(),
      ),
      withDbRetry(() =>
        env.DB.prepare(
          `SELECT c.author_id AS id, COUNT(*) AS pixels,
                  p.handle, p.display_name
             FROM community_pixel_cells c
             LEFT JOIN creator_profiles p ON p.user_id = c.author_id
            GROUP BY c.author_id
            ORDER BY pixels DESC
            LIMIT 5`,
        ).all(),
      ),
    ]);

    const cells = (cellRows?.results || []).map((r) => ({
      x: Number(r.x),
      y: Number(r.y),
      color: String(r.color),
      authorName: r.display_name || r.handle || "星云画师",
      updatedAt: Number(r.updated_at || 0),
    }));

    const contributors = (topRows?.results || []).map((r) => ({
      id: r.id,
      displayName: r.display_name || r.handle || "星云画师",
      pixels: Number(r.pixels || 0),
    }));

    return ok({
      width: PIXEL_WIDTH,
      height: PIXEL_HEIGHT,
      palette: PIXEL_PALETTE,
      totalPainted: cells.length,
      cells,
      contributors,
    });
  } catch {
    return ok({
      width: PIXEL_WIDTH,
      height: PIXEL_HEIGHT,
      palette: PIXEL_PALETTE,
      totalPainted: 0,
      cells: [],
      contributors: [],
    });
  }
}

/* ============================================================
   POST /api/community/pixels
   ============================================================ */

export async function paintPixelCell({ env, request, session, viewer }) {
  assertCommentAllowed(viewer);
  await ensureProfile(env, session.user);
  const body = await readJson(request, 4 * 1024);
  const { x, y, color } = validatePixelInput(body);
  const now = Date.now();

  // 轻量防刷冷却（单用户 1.2 秒内最多落笔 1 次）
  const last = await withDbRetry(() =>
    env.DB.prepare(
      `SELECT MAX(updated_at) AS lastAt FROM community_pixel_cells WHERE author_id = ?`,
    )
      .bind(viewer.user.id)
      .first(),
  );
  if (last?.lastAt && now - Number(last.lastAt) < COOLDOWN_MS) {
    throw new ApiError("RATE_LIMITED", "画笔冷却中，请稍候 1 秒再落笔 ✨", 429);
  }

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_pixel_cells (x, y, color, author_id, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(x, y) DO UPDATE SET
         color = excluded.color,
         author_id = excluded.author_id,
         updated_at = excluded.updated_at`,
    )
      .bind(x, y, color, viewer.user.id, now)
      .run(),
  );

  const profile = await withDbRetry(() =>
    env.DB.prepare(`SELECT handle, display_name FROM creator_profiles WHERE user_id = ?`)
      .bind(viewer.user.id)
      .first(),
  );

  return ok({
    cell: {
      x,
      y,
      color,
      authorName: profile?.display_name || profile?.handle || "星云画师",
      updatedAt: now,
    },
  });
}
