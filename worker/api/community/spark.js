/**
 * Guandao OS 1.1 · Social Spark 后端（表情表态 / 动态投票 / 每日心情打卡 / 拍一拍）
 *
 * 原则：
 * - 所有写接口经过同源校验、登录校验、内容清洗与限流；
 * - 列表聚合采用按 momentId 集合批量查询，避免 N+1；
 * - 读路径对尚未迁移的旧表容错，确保灰度与单元测试平滑兼容。
 */

import { ApiError, ok } from "../http.js";
import { withDbRetry } from "../db.js";
import { assertCommentAllowed, ensureProfile, notify, readJson } from "./common.js";
import { cleanText } from "./validate.js";
import { getCreatorRow } from "./store.js";
import { isBlockedEither } from "./social.js";

const UUID = /^[0-9a-f-]{36}$/;

export const REACTION_EMOJIS = ["❤️", "🔥", "😂", "👏", "✨", "🤯"];

export const CHECKIN_MOODS = {
  spark: { emoji: "✨", label: "灵感满满" },
  chill: { emoji: "☕", label: "轻松摸鱼" },
  coding: { emoji: "💻", label: "专注码字" },
  create: { emoji: "🎨", label: "创意构思" },
  music: { emoji: "🎧", label: "听歌放松" },
  night: { emoji: "🌙", label: "深夜电台" },
};

export const CHECKIN_MOOD_KEYS = Object.keys(CHECKIN_MOODS);

export const POKE_MESSAGES = [
  "拍了拍你的桌面，送来一颗星星 ✨",
  "拍了拍你并递来一杯热拿铁 ☕",
  "拍了拍你的灵动岛，打了个招呼 👋",
  "拍了拍你：今天也在认真发光 🚀",
];

const POKE_COOLDOWN_MS = 60 * 60 * 1000;

/** 按北京时间（UTC+8）生成 YYYY-MM-DD 打卡日期键，避免 00:00~08:00 跨日偏差。 */
export function utc8DayKey(ts = Date.now()) {
  const d = new Date(Number(ts) + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 计算连续打卡天数：当天不变，昨天 +1，断签重置为 1。 */
export function computeStreak(prevDayKey, prevStreak, todayKey) {
  if (!prevDayKey) return 1;
  if (prevDayKey === todayKey) return Math.max(1, Number(prevStreak || 1));
  const prevMs = Date.parse(`${prevDayKey}T00:00:00Z`);
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
  if (!Number.isFinite(prevMs) || !Number.isFinite(todayMs)) return 1;
  const diffDays = Math.round((todayMs - prevMs) / 86_400_000);
  if (diffDays === 1) return Math.max(1, Number(prevStreak || 1)) + 1;
  return 1;
}

/** 校验并清洗投票选项（可选；若传入则必须为 2~4 个去重非空选项）。 */
export function normalizePollOptions(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw)) {
    throw new ApiError("INVALID_INPUT", "投票选项必须是数组", 400);
  }
  const cleaned = [];
  const seen = new Set();
  for (const item of raw) {
    const label = cleanText(item, 36);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(label);
    if (cleaned.length >= 4) break;
  }
  if (cleaned.length === 0) return null;
  if (cleaned.length < 2) {
    throw new ApiError("INVALID_INPUT", "投票至少需要 2 个不同选项", 400);
  }
  return cleaned;
}

/** 汇总投票结果与百分比。 */
export function summarizePoll(options, countsMap, myVote) {
  const counts = options.map((_, idx) => Number(countsMap.get(idx) || 0));
  const totalVotes = counts.reduce((sum, n) => sum + n, 0);
  return {
    totalVotes,
    myVote: typeof myVote === "number" && myVote >= 0 && myVote < options.length ? myVote : null,
    options: options.map((label, index) => {
      const votes = counts[index];
      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      return { index, label, votes, pct };
    }),
  };
}

/** 为新创建的动态写入可选投票。 */
export async function insertMomentPoll(env, momentId, options, now = Date.now()) {
  if (!options || options.length < 2) return null;
  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_moment_polls (moment_id, options_json, closes_at, created_at)
       VALUES (?, ?, NULL, ?)`,
    )
      .bind(momentId, JSON.stringify(options), now)
      .run(),
  );
  return summarizePoll(options, new Map(), null);
}

/** 批量为动态列表附加表情表态（reactions）与投票（poll）。 */
export async function attachSparkToMoments(env, items, viewerId) {
  if (!items.length) return items;
  const ids = items.map((m) => m.id);
  const placeholders = ids.map(() => "?").join(", ");

  let reactionRows = [];
  let myReactionRows = [];
  let pollRows = [];
  let voteRows = [];
  let myVoteRows = [];

  try {
    const queries = [
      env.DB.prepare(
        `SELECT moment_id, emoji, COUNT(*) AS cnt
           FROM community_moment_reactions
          WHERE moment_id IN (${placeholders})
          GROUP BY moment_id, emoji`,
      )
        .bind(...ids)
        .all(),
      env.DB.prepare(
        `SELECT moment_id, options_json
           FROM community_moment_polls
          WHERE moment_id IN (${placeholders})`,
      )
        .bind(...ids)
        .all(),
      env.DB.prepare(
        `SELECT moment_id, option_index, COUNT(*) AS cnt
           FROM community_moment_poll_votes
          WHERE moment_id IN (${placeholders})
          GROUP BY moment_id, option_index`,
      )
        .bind(...ids)
        .all(),
    ];
    if (viewerId) {
      queries.push(
        env.DB.prepare(
          `SELECT moment_id, emoji
             FROM community_moment_reactions
            WHERE user_id = ? AND moment_id IN (${placeholders})`,
        )
          .bind(viewerId, ...ids)
          .all(),
        env.DB.prepare(
          `SELECT moment_id, option_index
             FROM community_moment_poll_votes
            WHERE user_id = ? AND moment_id IN (${placeholders})`,
        )
          .bind(viewerId, ...ids)
          .all(),
      );
    }
    const results = await Promise.all(queries);
    reactionRows = results[0]?.results || [];
    pollRows = results[1]?.results || [];
    voteRows = results[2]?.results || [];
    if (viewerId) {
      myReactionRows = results[3]?.results || [];
      myVoteRows = results[4]?.results || [];
    }
  } catch {
    // 兼容未应用 0023 迁移的旧测试库
    for (const item of items) {
      item.reactions = [];
      item.poll = null;
    }
    return items;
  }

  const reactByMoment = new Map();
  for (const r of reactionRows) {
    if (!reactByMoment.has(r.moment_id)) reactByMoment.set(r.moment_id, new Map());
    reactByMoment.get(r.moment_id).set(r.emoji, Number(r.cnt || 0));
  }
  const myReactSet = new Set(myReactionRows.map((r) => `${r.moment_id}|${r.emoji}`));

  const pollOptionsMap = new Map();
  for (const p of pollRows) {
    try {
      const parsed = JSON.parse(p.options_json);
      if (Array.isArray(parsed) && parsed.length >= 2) pollOptionsMap.set(p.moment_id, parsed);
    } catch {
      /* 忽略异常 JSON */
    }
  }
  const votesByMoment = new Map();
  for (const v of voteRows) {
    if (!votesByMoment.has(v.moment_id)) votesByMoment.set(v.moment_id, new Map());
    votesByMoment.get(v.moment_id).set(Number(v.option_index), Number(v.cnt || 0));
  }
  const myVoteMap = new Map(myVoteRows.map((v) => [v.moment_id, Number(v.option_index)]));

  for (const item of items) {
    const counts = reactByMoment.get(item.id) || new Map();
    item.reactions = REACTION_EMOJIS.filter((e) => (counts.get(e) || 0) > 0 || myReactSet.has(`${item.id}|${e}`)).map(
      (emoji) => ({
        emoji,
        count: counts.get(emoji) || 0,
        reacted: myReactSet.has(`${item.id}|${emoji}`),
      }),
    );

    const opts = pollOptionsMap.get(item.id);
    if (opts) {
      item.poll = summarizePoll(opts, votesByMoment.get(item.id) || new Map(), myVoteMap.get(item.id) ?? null);
    } else {
      item.poll = null;
    }
  }
  return items;
}

/* ============================================================
   POST /api/community/moments/:id/react
   ============================================================ */

export async function toggleMomentReaction({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "动态不存在", 404);
  await assertCommentAllowed(env, viewer.id);
  const body = await readJson(request, 2048);
  const emoji = typeof body?.emoji === "string" ? body.emoji.trim() : "";
  if (!REACTION_EMOJIS.includes(emoji)) {
    throw new ApiError("INVALID_INPUT", "不支持的表情表态", 400);
  }

  const moment = await env.DB.prepare("SELECT id, author_id, status, content FROM community_moments WHERE id = ?")
    .bind(id)
    .first();
  if (!moment || moment.status !== "active") throw new ApiError("NOT_FOUND", "动态不存在", 404);
  if (await isBlockedEither(env, viewer.id, moment.author_id)) {
    throw new ApiError("FORBIDDEN", "无法对该动态表态", 403);
  }

  const existing = await env.DB.prepare(
    "SELECT 1 AS hit FROM community_moment_reactions WHERE moment_id = ? AND user_id = ? AND emoji = ?",
  )
    .bind(id, viewer.id, emoji)
    .first();

  let reacted = false;
  if (existing) {
    await withDbRetry(() =>
      env.DB.prepare("DELETE FROM community_moment_reactions WHERE moment_id = ? AND user_id = ? AND emoji = ?")
        .bind(id, viewer.id, emoji)
        .run(),
    );
  } else {
    reacted = true;
    await withDbRetry(() =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO community_moment_reactions (moment_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)",
      )
        .bind(id, viewer.id, emoji, Date.now())
        .run(),
    );
    if (moment.author_id !== viewer.id) {
      await notify(env, {
        userId: moment.author_id,
        type: "moment_reaction",
        actorId: viewer.id,
        payload: { momentId: id, emoji, excerpt: String(moment.content || "").slice(0, 80) },
      });
    }
  }

  const [rows, mine] = await Promise.all([
    env.DB.prepare(
      "SELECT emoji, COUNT(*) AS cnt FROM community_moment_reactions WHERE moment_id = ? GROUP BY emoji",
    )
      .bind(id)
      .all(),
    env.DB.prepare("SELECT emoji FROM community_moment_reactions WHERE moment_id = ? AND user_id = ?")
      .bind(id, viewer.id)
      .all(),
  ]);
  const counts = new Map((rows.results || []).map((r) => [r.emoji, Number(r.cnt || 0)]));
  const mySet = new Set((mine.results || []).map((r) => r.emoji));
  const reactions = REACTION_EMOJIS.filter((e) => (counts.get(e) || 0) > 0).map((e) => ({
    emoji: e,
    count: counts.get(e) || 0,
    reacted: mySet.has(e),
  }));

  return ok({ momentId: id, emoji, reacted, reactions });
}

/* ============================================================
   POST /api/community/moments/:id/vote
   ============================================================ */

export async function voteMomentPoll({ env, request, viewer, id }) {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "动态不存在", 404);
  await assertCommentAllowed(env, viewer.id);
  const body = await readJson(request, 2048);
  const optionIndex = Number(body?.optionIndex);
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3) {
    throw new ApiError("INVALID_INPUT", "投票选项编号无效", 400);
  }

  const moment = await env.DB.prepare("SELECT id, author_id, status FROM community_moments WHERE id = ?")
    .bind(id)
    .first();
  if (!moment || moment.status !== "active") throw new ApiError("NOT_FOUND", "动态不存在", 404);
  if (await isBlockedEither(env, viewer.id, moment.author_id)) {
    throw new ApiError("FORBIDDEN", "无法参与该投票", 403);
  }

  const pollRow = await env.DB.prepare("SELECT options_json FROM community_moment_polls WHERE moment_id = ?")
    .bind(id)
    .first();
  if (!pollRow) throw new ApiError("NOT_FOUND", "该动态没有附带投票", 404);
  let options = [];
  try {
    options = JSON.parse(pollRow.options_json);
  } catch {
    throw new ApiError("INTERNAL_ERROR", "投票数据损坏", 500);
  }
  if (!Array.isArray(options) || optionIndex >= options.length) {
    throw new ApiError("INVALID_INPUT", "投票选项越界", 400);
  }

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_moment_poll_votes (moment_id, user_id, option_index, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(moment_id, user_id) DO UPDATE SET option_index = excluded.option_index, created_at = excluded.created_at`,
    )
      .bind(id, viewer.id, optionIndex, Date.now())
      .run(),
  );

  const voteRows = await env.DB.prepare(
    "SELECT option_index, COUNT(*) AS cnt FROM community_moment_poll_votes WHERE moment_id = ? GROUP BY option_index",
  )
    .bind(id)
    .all();
  const countsMap = new Map((voteRows.results || []).map((r) => [Number(r.option_index), Number(r.cnt || 0)]));
  const poll = summarizePoll(options, countsMap, optionIndex);

  return ok({ momentId: id, poll });
}

/* ============================================================
   GET /api/community/checkins/today & POST /api/community/checkins
   ============================================================ */

async function loadTodayCheckinsPayload(env, viewerId) {
  const today = utc8DayKey();
  const [rows, totalRow, myToday, myLatest] = await Promise.all([
    env.DB.prepare(
      `SELECT c.user_id, c.day_key, c.mood, c.note, c.streak, c.created_at,
              COALESCE(pr.display_name, u.display_name, u.github_username) AS display_name,
              pr.avatar_asset_id,
              COALESCE(pr.creator_title, '') AS creator_title
         FROM community_checkins c
         JOIN users u ON u.id = c.user_id
         LEFT JOIN community_profiles pr ON pr.user_id = u.id
        WHERE c.day_key = ? AND u.status = 'active'
        ORDER BY c.streak DESC, c.created_at DESC
        LIMIT 16`,
    )
      .bind(today)
      .all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM community_checkins WHERE day_key = ?").bind(today).first(),
    viewerId
      ? env.DB.prepare("SELECT mood, note, streak, created_at FROM community_checkins WHERE user_id = ? AND day_key = ?")
          .bind(viewerId, today)
          .first()
      : Promise.resolve(null),
    viewerId
      ? env.DB.prepare(
          "SELECT day_key, streak FROM community_checkins WHERE user_id = ? ORDER BY day_key DESC LIMIT 1",
        )
          .bind(viewerId)
          .first()
      : Promise.resolve(null),
  ]);

  const items = (rows.results || []).map((r) => {
    const moodInfo = CHECKIN_MOODS[r.mood] || CHECKIN_MOODS.spark;
    return {
      userId: r.user_id,
      displayName: r.display_name || "社区成员",
      avatarUrl: r.avatar_asset_id ? `/api/community/media/${r.avatar_asset_id}` : null,
      creatorTitle: r.creator_title || "",
      mood: r.mood,
      moodEmoji: moodInfo.emoji,
      moodLabel: moodInfo.label,
      note: r.note || "",
      streak: Number(r.streak || 1),
      createdAt: Number(r.created_at),
    };
  });

  const me = myToday
    ? {
        checkedIn: true,
        mood: myToday.mood,
        moodEmoji: (CHECKIN_MOODS[myToday.mood] || CHECKIN_MOODS.spark).emoji,
        moodLabel: (CHECKIN_MOODS[myToday.mood] || CHECKIN_MOODS.spark).label,
        note: myToday.note || "",
        streak: Number(myToday.streak || 1),
      }
    : {
        checkedIn: false,
        mood: null,
        moodEmoji: null,
        moodLabel: null,
        note: "",
        streak: myLatest ? Number(myLatest.streak || 0) : 0,
      };

  return {
    dayKey: today,
    todayCount: Number(totalRow?.n || 0),
    me,
    moods: CHECKIN_MOOD_KEYS.map((id) => ({ id, ...CHECKIN_MOODS[id] })),
    items,
  };
}

export async function getTodayCheckins({ env, viewer }) {
  try {
    return ok(await loadTodayCheckinsPayload(env, viewer?.id || null));
  } catch {
    return ok({
      dayKey: utc8DayKey(),
      todayCount: 0,
      me: { checkedIn: false, mood: null, moodEmoji: null, moodLabel: null, note: "", streak: 0 },
      moods: CHECKIN_MOOD_KEYS.map((id) => ({ id, ...CHECKIN_MOODS[id] })),
      items: [],
    });
  }
}

export async function submitDailyCheckin({ env, request, session, viewer }) {
  await assertCommentAllowed(env, viewer.id);
  const body = await readJson(request, 2048);
  const mood = CHECKIN_MOOD_KEYS.includes(body?.mood) ? body.mood : "spark";
  const note = cleanText(body?.note ?? "", 80);

  await ensureProfile(env, session.user);
  const today = utc8DayKey();
  const now = Date.now();

  const prev = await env.DB.prepare(
    "SELECT day_key, streak FROM community_checkins WHERE user_id = ? ORDER BY day_key DESC LIMIT 1",
  )
    .bind(viewer.id)
    .first();

  const streak = computeStreak(prev?.day_key ?? null, prev?.streak ?? 0, today);

  await withDbRetry(() =>
    env.DB.prepare(
      `INSERT INTO community_checkins (user_id, day_key, mood, note, streak, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, day_key) DO UPDATE SET mood = excluded.mood, note = excluded.note, created_at = excluded.created_at`,
    )
      .bind(viewer.id, today, mood, note, streak, now)
      .run(),
  );

  return ok(await loadTodayCheckinsPayload(env, viewer.id));
}

/* ============================================================
   POST /api/community/creators/:id/poke
   ============================================================ */

export async function pokeCreator({ env, viewer, targetId }) {
  if (!UUID.test(targetId)) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  if (targetId === viewer.id) throw new ApiError("INVALID_INPUT", "不能拍一拍自己哦", 400);
  await assertCommentAllowed(env, viewer.id);

  const target = await getCreatorRow(env, targetId);
  if (!target) throw new ApiError("NOT_FOUND", "用户不存在", 404);
  if (await isBlockedEither(env, viewer.id, targetId)) {
    throw new ApiError("FORBIDDEN", "无法向该用户发送拍一拍", 403);
  }

  const now = Date.now();
  const recent = await env.DB.prepare(
    "SELECT created_at FROM community_pokes WHERE sender_id = ? AND recipient_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(viewer.id, targetId)
    .first();
  if (recent && now - Number(recent.created_at) < POKE_COOLDOWN_MS) {
    const mins = Math.max(1, Math.ceil((POKE_COOLDOWN_MS - (now - Number(recent.created_at))) / 60_000));
    throw new ApiError("POKE_COOLDOWN", `刚刚已经拍过啦，${mins} 分钟后再来打招呼吧`, 429);
  }

  const message = POKE_MESSAGES[Math.floor(Math.random() * POKE_MESSAGES.length)];
  await withDbRetry(() =>
    env.DB.prepare(
      "INSERT INTO community_pokes (id, sender_id, recipient_id, message, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(crypto.randomUUID(), viewer.id, targetId, message, now)
      .run(),
  );

  await notify(env, {
    userId: targetId,
    type: "poke",
    actorId: viewer.id,
    payload: { message },
  });

  return ok({ poked: true, targetId, message });
}
