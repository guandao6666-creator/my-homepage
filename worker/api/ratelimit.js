/**
 * Guandao OS · 请求频率限制
 *
 * 设计取舍：
 * 1. 计数落在 D1（固定窗口），跨 isolate、跨 colo 生效；不用 Durable Object，
 *    避免为「每 IP 一个计数器」引入额外的付费资源与迁移成本。
 * 2. 身份只保存 SHA-256 前缀（带窗口起点一起哈希），不落库 IP 原文，
 *    窗口结束后哈希不可关联，降低日志隐私风险。
 * 3. D1 写入失败时退化为 isolate 内存计数，fail-open 但会在安全中心标记
 *    「限流降级」，不假装已经完全生效。
 * 4. 规则只覆盖高风险与高成本接口；普通读接口走一个宽松的全局上限，
 *    避免把正常使用误伤成 429。
 */

import { sha256Hex } from "./auth/crypto.js";
import { withDbRetry } from "./db.js";

/** 全局兜底：同一 IP 每分钟最多 600 次 /api/* 请求。 */
export const GLOBAL_RULE = {
  rule: "api-global",
  label: "API 总请求",
  limit: 600,
  windowMs: 60_000,
};

/**
 * 健康检查：供监控探活，额度给得宽但不无限。
 * 1.x 直接把 /api/health 排除在限流之外，等于一个免费且不限量的 D1 + R2 探针。
 */
export const HEALTH_RULE = {
  rule: "api-health",
  label: "健康检查",
  method: "GET",
  test: (path) => path === "/api/health",
  limit: 120,
  windowMs: 60_000,
};

/**
 * 敏感接口规则。
 * test(path) 只匹配路径，method 为空表示不限制方法。
 */
export const RATE_RULES = [
  HEALTH_RULE,
  {
    rule: "sync-pull",
    label: "云同步拉取",
    method: "GET",
    test: (path) => path.startsWith("/api/sync/"),
    limit: 600,
    windowMs: 60 * 60_000,
  },
  {
    rule: "sync-push",
    label: "云同步推送",
    method: "POST",
    test: (path) => path === "/api/sync/push",
    limit: 300,
    windowMs: 60 * 60_000,
  },
  {
    rule: "auth-start",
    label: "发起 GitHub 登录",
    method: "GET",
    test: (path) => path === "/api/auth/github",
    limit: 20,
    windowMs: 60_000,
  },
  {
    rule: "auth-callback",
    label: "OAuth 回调",
    method: "GET",
    test: (path) => path === "/api/auth/github/callback",
    limit: 40,
    windowMs: 60_000,
  },
  {
    rule: "auth-register",
    label: "邮箱注册",
    method: "POST",
    test: (path) => path === "/api/auth/register",
    limit: 10,
    windowMs: 60 * 60_000,
  },
  {
    rule: "auth-login",
    label: "邮箱登录",
    method: "POST",
    test: (path) => path === "/api/auth/login",
    limit: 20,
    windowMs: 10 * 60_000,
  },
  {
    rule: "auth-password",
    label: "修改登录密码",
    method: "POST",
    test: (path) => path === "/api/auth/password",
    limit: 10,
    windowMs: 60 * 60_000,
  },
  {
    rule: "auth-initialize",
    label: "初始化管理员",
    method: "POST",
    test: (path) => path === "/api/auth/initialize",
    limit: 5,
    windowMs: 10 * 60_000,
  },
  {
    // 1.9：配对码是 6 位数字，一条 20 次/10 分钟的通用额度对枚举来说仍偏宽松。
    // 单独收紧到 10 次 / 10 分钟，配合 max_attempts 一起挡住暴力尝试。
    rule: "pairing-claim",
    label: "设备配对尝试",
    method: "POST",
    test: (path) => path === "/api/pairing/claim",
    limit: 10,
    windowMs: 10 * 60_000,
  },
  {
    rule: "file-upload",
    label: "文件上传",
    method: "POST",
    test: (path) => path === "/api/files/upload",
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    // 1.9：此前落到了 600/分钟的全局兜底。下载是 R2 → Worker 的整段转发，
    // 成本远高于普通 JSON 接口，单独收紧。
    rule: "file-content",
    label: "文件下载",
    method: "GET",
    test: (path) => /^\/api\/files\/[^/]+\/download$/.test(path),
    limit: 120,
    windowMs: 10 * 60_000,
  },
  {
    rule: "file-download",
    label: "文件下载",
    method: "GET",
    test: (path) => /^\/api\/files\/[^/]+\/content$/.test(path),
    limit: 120,
    windowMs: 10 * 60_000,
  },
  {
    rule: "backup-create",
    label: "创建备份",
    method: "POST",
    test: (path) => path === "/api/backups",
    limit: 20,
    windowMs: 60 * 60_000,
  },
  {
    rule: "backup-run",
    label: "备份 / 校验分批执行",
    method: "POST",
    test: (path) => /^\/api\/backups\/[^/]+\/(run|verify)$/.test(path),
    limit: 400,
    windowMs: 60 * 60_000,
  },
  {
    rule: "backup-download",
    label: "备份下载",
    method: "GET",
    test: (path) => /^\/api\/backups\/[^/]+\/(download|export)$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    // 1.9：恢复记录的 run 与恢复预览此前都落到 600/分钟的全局兜底。
    // 3.0：置于 backup-restore 之前，避免 /restore/preview 被更宽的正则提前吞掉。
    rule: "restore-run",
    label: "恢复 / 预览分批执行",
    method: "POST",
    test: (path) => /^\/api\/backups\/restores\/[^/]+\/run$/.test(path) || /^\/api\/backups\/[^/]+\/restore\/preview$/.test(path),
    limit: 240,
    windowMs: 60 * 60_000,
  },
  {
    rule: "backup-restore",
    label: "恢复备份",
    method: "POST",
    test: (path) => /^\/api\/backups\/[^/]+\/restore(\/|$)/.test(path),
    limit: 20,
    windowMs: 60 * 60_000,
  },
  {
    rule: "export-create",
    label: "创建数据导出",
    method: "POST",
    test: (path) => path === "/api/privacy/export",
    limit: 6,
    windowMs: 60 * 60_000,
  },
  {
    rule: "export-download",
    label: "导出包下载",
    method: "GET",
    test: (path) => /^\/api\/privacy\/export\/[^/]+\/download$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "export-run",
    label: "导出分批执行",
    method: "POST",
    test: (path) => /^\/api\/privacy\/export\/[^/]+\/run$/.test(path),
    limit: 400,
    windowMs: 60 * 60_000,
  },
  {
    rule: "delete-data",
    label: "删除云端数据",
    method: "POST",
    test: (path) => path === "/api/privacy/delete-data",
    limit: 10,
    windowMs: 60 * 60_000,
  },
  {
    rule: "deletion-run",
    label: "删除任务分批执行",
    method: "POST",
    test: (path) => /^\/api\/privacy\/deletion\/[^/]+\/run$/.test(path),
    limit: 400,
    windowMs: 60 * 60_000,
  },
  {
    rule: "delete-account",
    label: "注销账号",
    method: "POST",
    test: (path) => path === "/api/privacy/delete-account",
    limit: 3,
    windowMs: 60 * 60_000,
  },
  {
    rule: "community-upload",
    label: "社区图片上传",
    method: "POST",
    test: (path) => path === "/api/community/uploads",
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-comment",
    label: "社区评论",
    method: "POST",
    test: (path) => /^\/api\/community\/posts\/[^/]+\/comments$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-moment",
    label: "发布动态",
    method: "POST",
    test: (path) => path === "/api/community/moments",
    limit: 30,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-bottle",
    label: "漂流瓶互动",
    method: "POST",
    test: (path) => path === "/api/community/bottles" || /^\/api\/community\/bottles\/[^/]+\/reply$/.test(path),
    limit: 25,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-pixel",
    label: "星云像素落笔",
    method: "POST",
    test: (path) => path === "/api/community/pixels",
    limit: 120,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-capsule",
    label: "封存时光胶囊",
    method: "POST",
    test: (path) => path === "/api/community/capsules",
    limit: 15,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-jukebox",
    label: "星河点歌推荐",
    method: "POST",
    test: (path) => path === "/api/community/jukebox",
    limit: 20,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-vault",
    label: "实用百宝箱分享",
    method: "POST",
    test: (path) => path === "/api/community/vault",
    limit: 20,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-qa",
    label: "社区互助提问",
    method: "POST",
    test: (path) => path === "/api/community/qa",
    limit: 15,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-qa-answer",
    label: "社区互助回答",
    method: "POST",
    test: (path) => /^\/api\/community\/qa\/[^/]+\/answers$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-sprint",
    label: "创建共学目标",
    method: "POST",
    test: (path) => path === "/api/community/sprints",
    limit: 12,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-sprint-log",
    label: "共学进度打卡",
    method: "POST",
    test: (path) => /^\/api\/community\/sprints\/[^/]+\/logs$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-collection",
    label: "创建宝藏清单",
    method: "POST",
    test: (path) => path === "/api/community/collections",
    limit: 12,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-collection-item",
    label: "补充清单条目",
    method: "POST",
    test: (path) => /^\/api\/community\/collections\/[^/]+\/items$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-debate",
    label: "发起观点辩题",
    method: "POST",
    test: (path) => path === "/api/community/debates",
    limit: 12,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-debate-arg",
    label: "发表辩论论点",
    method: "POST",
    test: (path) => /^\/api\/community\/debates\/[^/]+\/args$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-wish",
    label: "发起灵感心愿",
    method: "POST",
    test: (path) => path === "/api/community/wishes",
    limit: 12,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-wish-note",
    label: "发表心愿反馈",
    method: "POST",
    test: (path) => /^\/api\/community\/wishes\/[^/]+\/notes$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-showcase",
    label: "发布作品展厅项目",
    method: "POST",
    test: (path) => path === "/api/community/showcases",
    limit: 10,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-showcase-update",
    label: "发布作品更新日志",
    method: "POST",
    test: (path) => /^\/api\/community\/showcases\/[^/]+\/updates$/.test(path),
    limit: 20,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-showcase-feedback",
    label: "发表作品评测反馈",
    method: "POST",
    test: (path) => /^\/api\/community\/showcases\/[^/]+\/feedback$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-event",
    label: "发起社区活动",
    method: "POST",
    test: (path) => path === "/api/community/events",
    limit: 10,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-event-rsvp",
    label: "社区活动报名",
    method: "POST",
    test: (path) => /^\/api\/community\/events\/[^/]+\/rsvp$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-event-comment",
    label: "发表活动留言",
    method: "POST",
    test: (path) => /^\/api\/community\/events\/[^/]+\/comments$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-club",
    label: "发布书影音共读条目",
    method: "POST",
    test: (path) => path === "/api/community/clubs",
    limit: 12,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-club-endorse",
    label: "书影音共鸣推荐",
    method: "POST",
    test: (path) => /^\/api\/community\/clubs\/[^/]+\/endorse$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-club-note",
    label: "发表书评与金句摘录",
    method: "POST",
    test: (path) => /^\/api\/community\/clubs\/[^/]+\/notes$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-setup",
    label: "发布桌面装备清单",
    method: "POST",
    test: (path) => path === "/api/community/setups",
    limit: 10,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-setup-inspire",
    label: "装备清单灵感收藏",
    method: "POST",
    test: (path) => /^\/api\/community\/setups\/[^/]+\/inspire$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-setup-note",
    label: "装备清单留言",
    method: "POST",
    test: (path) => /^\/api\/community\/setups\/[^/]+\/notes$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-bounty",
    label: "发布微任务与技能互换",
    method: "POST",
    test: (path) => path === "/api/community/bounties",
    limit: 10,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-bounty-cheer",
    label: "互助需求帮顶加油",
    method: "POST",
    test: (path) => /^\/api\/community\/bounties\/[^/]+\/cheer$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-bounty-claim",
    label: "提交技能互换应征",
    method: "POST",
    test: (path) => /^\/api\/community\/bounties\/[^/]+\/claims$/.test(path),
    limit: 30,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-moment-reply",
    label: "动态回复",
    method: "POST",
    test: (path) => /^\/api\/community\/moments\/[^/]+\/replies$/.test(path),
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-message",
    label: "发送私信",
    method: "POST",
    test: (path) => /^\/api\/community\/messages\/with\/[^/]+$/.test(path),
    limit: 80,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-block",
    label: "屏蔽用户",
    methods: ["POST", "DELETE"],
    test: (path) => /^\/api\/community\/creators\/[^/]+\/block$/.test(path),
    limit: 40,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-write",
    label: "社区写入",
    methods: ["POST", "PATCH", "DELETE"],
    test: (path) =>
      path.startsWith("/api/community/") &&
      path !== "/api/community/uploads" &&
      !path.startsWith("/api/community/media/"),
    limit: 240,
    windowMs: 10 * 60_000,
  },
  {
    rule: "community-media",
    label: "社区图片读取",
    method: "GET",
    test: (path) => path.startsWith("/api/community/media/"),
    limit: 6000,
    windowMs: 10 * 60_000,
  },
  {
    rule: "plugin-upload",
    label: "插件包上传",
    method: "POST",
    test: (path) => /^\/api\/developer\/plugins\/[^/]+\/versions$/.test(path),
    limit: 20,
    windowMs: 60 * 60_000,
  },
  {
    rule: "plugin-package",
    label: "插件包下载",
    method: "GET",
    test: (path) => /^\/api\/plugins\/[^/]+\/package$/.test(path),
    limit: 120,
    windowMs: 10 * 60_000,
  },
  {
    rule: "plugin-install",
    label: "安装插件",
    method: "POST",
    test: (path) => path === "/api/plugins/install",
    limit: 30,
    windowMs: 10 * 60_000,
  },
  {
    rule: "plugin-net",
    label: "插件外部请求",
    method: "POST",
    test: (path) => path === "/api/plugins/net",
    limit: 300,
    windowMs: 10 * 60_000,
  },
  {
    rule: "plugin-review",
    label: "插件审核",
    method: "POST",
    test: (path) => /^\/api\/plugins\/admin\/[^/]+\/(review|takedown|feature|restore)$/.test(path),
    limit: 120,
    windowMs: 60 * 60_000,
  },
  {
    rule: "pairing-create",
    label: "生成配对码",
    method: "POST",
    test: (path) => path === "/api/pairing/create",
    limit: 12,
    windowMs: 60 * 60_000,
  },
  {
    rule: "continuity-send",
    label: "发送接力内容",
    method: "POST",
    test: (path) => path === "/api/continuity/send",
    limit: 120,
    windowMs: 10 * 60_000,
  },
  {
    rule: "clipboard-send",
    label: "发送剪贴板",
    method: "POST",
    test: (path) => path === "/api/clipboard/send",
    limit: 60,
    windowMs: 10 * 60_000,
  },
  {
    rule: "plugin-write",
    label: "插件写入",
    methods: ["POST", "PATCH", "DELETE"],
    test: (path) =>
      (path.startsWith("/api/plugins/") && path !== "/api/plugins/install" && path !== "/api/plugins/net") ||
      path.startsWith("/api/developer/"),
    limit: 240,
    windowMs: 10 * 60_000,
  },
];

const MEMORY_LIMIT = 4000;
/** @type {Map<string, { hits: number, exp: number }>} */
const memory = new Map();

export function matchRateRule(path, method) {
  for (const rule of RATE_RULES) {
    if (rule.method && rule.method !== method) continue;
    if (rule.methods && !rule.methods.includes(method)) continue;
    if (rule.test(path)) return rule;
  }
  return GLOBAL_RULE;
}

export function clientIdentity(request) {
  const direct = (request.headers.get("cf-connecting-ip") || "").trim();
  if (direct) return direct;
  const forwarded = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return forwarded || "unknown";
}

function memoryHit(bucket, now, windowMs = 60 * 60_000) {
  const entry = memory.get(bucket);
  if (!entry || entry.exp <= now) {
    if (memory.size >= MEMORY_LIMIT) {
      for (const [key, value] of memory) {
        if (value.exp <= now) memory.delete(key);
      }
      // 2.4：若清理过期项后仍超上限，仅按插入顺序淘汰最旧的 25%，
      // 绝不整表 clear()，防止 D1 降级期间被海量随机 IP 洪泛重置所有限额。
      if (memory.size >= MEMORY_LIMIT) {
        const dropCount = Math.max(1, Math.floor(MEMORY_LIMIT * 0.25));
        let dropped = 0;
        for (const key of memory.keys()) {
          memory.delete(key);
          dropped += 1;
          if (dropped >= dropCount) break;
        }
      }
    }
    const ttl = Math.max(60_000, Math.min(2 * 60 * 60_000, windowMs));
    memory.set(bucket, { hits: 1, exp: now + ttl });
    return 1;
  }
  entry.hits += 1;
  return entry.hits;
}

/** 仅供单元测试重置内存限流桶。 */
export function resetMemoryBuckets() {
  memory.clear();
}

/** 仅供单元测试检查当前内存限流桶数量。 */
export function memoryBucketCount() {
  return memory.size;
}

/**
 * @returns {Promise<{allowed: boolean, limit: number, hits: number, remaining: number,
 *   retryAfter: number, resetAt: number, degraded: boolean, source: "d1" | "memory"}>}
 */
export async function rateLimit(env, request, rule, { scope = "ip", subject = null } = {}) {
  const now = Date.now();
  const windowStart = Math.floor(now / rule.windowMs) * rule.windowMs;
  const resetAt = windowStart + rule.windowMs;
  const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));

  const identity = subject || clientIdentity(request);
  // 窗口起点参与哈希：同一 IP 在不同窗口得到不同 bucket，无法跨窗口关联。
  const salt = env?.RATE_LIMIT_SALT || "guandao-rate-v1";
  const digest = await sha256Hex(`${rule.rule}|${scope}|${identity}|${windowStart}|${salt}`);
  const bucket = `${rule.rule}:${digest.slice(0, 28)}`;

  const localHits = memoryHit(bucket, now, rule.windowMs);
  if (localHits > rule.limit) {
    return {
      allowed: false,
      limit: rule.limit,
      hits: localHits,
      remaining: 0,
      retryAfter,
      resetAt,
      degraded: false,
      source: "memory",
    };
  }

  if (!env?.DB) {
    return {
      allowed: localHits <= rule.limit,
      limit: rule.limit,
      hits: localHits,
      remaining: Math.max(0, rule.limit - localHits),
      retryAfter,
      resetAt,
      degraded: true,
      source: "memory",
    };
  }

  try {
    const row = await withDbRetry(async () => {
      await env.DB.prepare(
        `INSERT INTO rate_limits (bucket, rule, scope, window_start, hits, blocked, updated_at)
         VALUES (?, ?, ?, ?, 1, 0, ?)
         ON CONFLICT (bucket) DO UPDATE SET hits = hits + 1, updated_at = excluded.updated_at`,
      )
        .bind(bucket, rule.rule, scope, windowStart, now)
        .run();

      return env.DB.prepare("SELECT hits FROM rate_limits WHERE bucket = ?")
        .bind(bucket)
        .first();
    }, { maxRetries: 1, baseDelayMs: 25 });
    const hits = Math.max(Number(row?.hits || 0), localHits);

    if (hits > rule.limit) {
      await env.DB.prepare("UPDATE rate_limits SET blocked = blocked + 1 WHERE bucket = ?")
        .bind(bucket)
        .run();
      return {
        allowed: false,
        limit: rule.limit,
        hits,
        remaining: 0,
        retryAfter,
        resetAt,
        degraded: false,
        source: "d1",
      };
    }

    return {
      allowed: true,
      limit: rule.limit,
      hits,
      remaining: Math.max(0, rule.limit - hits),
      retryAfter,
      resetAt,
      degraded: false,
      source: "d1",
    };
  } catch (error) {
    console.error("[ratelimit] d1 write failed, degraded to memory:", error?.message ?? error);
    return {
      allowed: localHits <= rule.limit,
      limit: rule.limit,
      hits: localHits,
      remaining: Math.max(0, rule.limit - localHits),
      retryAfter,
      resetAt,
      degraded: true,
      source: "memory",
    };
  }
}

/** 安全中心用的真实统计：过去 24 小时的窗口、请求与拦截次数。 */
export async function rateLimitStats(env) {
  const since = Date.now() - 24 * 60 * 60_000;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS buckets,
            COALESCE(SUM(hits), 0) AS hits,
            COALESCE(SUM(blocked), 0) AS blocked
       FROM rate_limits WHERE window_start >= ?`,
  )
    .bind(since)
    .first();

  return {
    buckets: Number(row?.buckets || 0),
    hits: Number(row?.hits || 0),
    blocked24h: Number(row?.blocked || 0),
    degraded: false,
  };
}

/** 供界面展示的规则清单（不包含内部实现细节）。 */
export function publicRateLimitRules() {
  const toView = (rule) => ({
    id: rule.rule,
    label: rule.label ?? "API 总请求",
    limit: rule.limit,
    windowSeconds: Math.round(rule.windowMs / 1000),
  });
  return {
    global: toView(GLOBAL_RULE),
    rules: RATE_RULES.map(toView),
  };
}
