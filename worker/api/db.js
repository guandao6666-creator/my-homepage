/**
 * D1 数据库稳健封装（2.4 稳定性升级）。
 *
 * Cloudflare D1 在边缘切换或并发写高峰时偶发瞬时错误（SQLITE_BUSY、overloaded、
 * database is locked、network connection lost 等）。
 *
 * 规则：
 * - 仅对明确的瞬时数据库/网络错误重试（默认最多重试 2 次，短指数退避）；
 * - 业务错误（ApiError）、唯一/外键约束冲突、语法错误绝不重试，立即抛出；
 * - 供限流、社交、社区等高频读写路径复用，并在 router 兜底将持续瞬时故障转为 503。
 */

import { ApiError } from "./http.js";

const TRANSIENT_PATTERNS = [
  /SQLITE_BUSY/i,
  /SQLITE_LOCKED/i,
  /database is locked/i,
  /database table is locked/i,
  /D1_ERROR.*overload/i,
  /overloaded/i,
  /temporarily unavailable/i,
  /network connection lost/i,
  /connection reset/i,
  /timed out/i,
  /internal error.*retry/i,
];

const NON_TRANSIENT_PATTERNS = [
  /UNIQUE constraint failed/i,
  /FOREIGN KEY constraint failed/i,
  /CHECK constraint failed/i,
  /NOT NULL constraint failed/i,
  /no such table/i,
  /no such column/i,
  /syntax error/i,
];

/** 判断一个异常是否属于可重试的 D1 瞬时错误。 */
export function isTransientDbError(error) {
  if (!error || error instanceof ApiError) return false;
  const message = String(error?.message ?? error ?? "");
  if (!message) return false;
  if (NON_TRANSIENT_PATTERNS.some((re) => re.test(message))) return false;
  return TRANSIENT_PATTERNS.some((re) => re.test(message));
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 对 D1 操作执行有界指数退避重试。
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ maxRetries?: number, baseDelayMs?: number, sleep?: (ms: number) => Promise<void> }} [options]
 * @returns {Promise<T>}
 */
export async function withDbRetry(fn, options = {}) {
  const maxRetries = Math.max(0, Math.min(4, Number(options.maxRetries ?? 2)));
  const baseDelayMs = Math.max(5, Number(options.baseDelayMs ?? 40));
  const sleep = options.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientDbError(error)) {
        throw error;
      }
      attempt += 1;
      const delay = baseDelayMs * 2 ** (attempt - 1);
      await sleep(delay);
    }
  }
}
