/**
 * GET /api/health
 *
 * 只做连通性探测，不读写业务数据：
 * - D1：执行只读的 `SELECT 1 AS ok`；
 * - R2：先确认 put/get/head/delete 存在，再对固定 key 做一次只读 head 探测，
 *       不创建、不覆盖、不删除任何对象。
 *
 * 安全约束：
 * - 不返回 Binding 对象本身，也不返回其可枚举属性；
 * - 不返回 SQL 错误原文、数据库名、bucket 名或任何凭据；
 * - 单元失败只影响本接口的状态码（200 / 503），不影响静态站点。
 */

import { json } from "./http.js";
import { WORKER_VERSION, RELEASE_NAME, VERSION_HEADER } from "./version.js";

const D1_TIMEOUT_MS = 2000;
const R2_TIMEOUT_MS = 2000;
const R2_REQUIRED_METHODS = ["put", "get", "head", "delete"];
/** 固定探测 key，正常情况下不存在；head 返回 null 即视为桶可达。 */
const R2_PROBE_KEY = "__healthcheck__/probe";

/**
 * @param {{ DB?: D1Database, FILES?: R2Bucket }} env
 */
export async function healthHandler({ env }) {
  const startedAt = Date.now();

  const [d1, r2, social, auth] = await Promise.all([
    checkD1(env),
    checkR2(env),
    checkSocialSchema(env),
    checkAuthSchema(env),
  ]);
  const services = { d1: d1.status, r2: r2.status, social: social.status, auth: auth.status };
  const healthy = services.d1 === "connected" && services.r2 === "available";

  return json(
    {
      success: healthy,
      status: healthy ? "ok" : "degraded",
      // 1.9：带上版本号，任何一次线上请求都能对应到具体发布
      version: WORKER_VERSION,
      releaseName: RELEASE_NAME,
      services,
      details: { d1: d1.details, r2: r2.details, social: social.details, auth: auth.details },
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    },
    { status: healthy ? 200 : 503, headers: { [VERSION_HEADER]: WORKER_VERSION } },
  );
}

async function checkD1(env) {
  const db = env?.DB;

  if (!db || typeof db.prepare !== "function") {
    return { status: "unconfigured", details: { reason: "binding_missing" } };
  }

  const startedAt = Date.now();
  try {
    const row = await withTimeout(db.prepare("SELECT 1 AS ok").first(), D1_TIMEOUT_MS);
    const value = row && typeof row === "object" ? row.ok : null;

    if (Number(value) !== 1) {
      console.error("[api/health] d1 returned unexpected result");
      return {
        status: "error",
        details: { latencyMs: Date.now() - startedAt, reason: "unexpected_result" },
      };
    }

    return { status: "connected", details: { latencyMs: Date.now() - startedAt } };
  } catch (error) {
    // 只记录类型与简短信息，完整异常留在服务端日志里。
    console.error("[api/health] d1 query failed:", describe(error));
    return {
      status: "error",
      details: {
        latencyMs: Date.now() - startedAt,
        reason: error?.name === "TimeoutError" ? "timeout" : "query_failed",
      },
    };
  }
}

async function checkR2(env) {
  const bucket = env?.FILES;

  if (!bucket) {
    return { status: "unconfigured", details: { reason: "binding_missing" } };
  }

  /** @type {Record<string, boolean>} */
  const capabilities = {};
  const missing = [];

  for (const method of R2_REQUIRED_METHODS) {
    const present = typeof bucket[method] === "function";
    capabilities[method] = present;
    if (!present) missing.push(method);
  }

  if (missing.length > 0) {
    console.error("[api/health] r2 binding missing methods:", missing.join(","));
    return { status: "error", details: { capabilities, missing } };
  }

  // 真实可达性探测：对一个固定 key 做 head，不存在时返回 null，属正常结果。
  // 只读操作，不创建、不覆盖、不删除任何对象。
  const startedAt = Date.now();
  try {
    const object = await withTimeout(bucket.head(R2_PROBE_KEY), R2_TIMEOUT_MS);
    return {
      status: "available",
      details: {
        latencyMs: Date.now() - startedAt,
        capabilities,
        probe: object === null ? "not_found" : "ok",
      },
    };
  } catch (error) {
    console.error("[api/health] r2 head probe failed:", describe(error));
    return {
      status: "error",
      details: {
        latencyMs: Date.now() - startedAt,
        capabilities,
        reason: error?.name === "TimeoutError" ? "timeout" : "head_failed",
      },
    };
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("d1 timeout");
      error.name = "TimeoutError";
      reject(error);
    }, ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function checkSocialSchema(env) {
  const db = env?.DB;
  if (!db || typeof db.prepare !== "function") {
    return { status: "unconfigured", details: { reason: "binding_missing" } };
  }
  try {
    const row = await withTimeout(
      db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('community_moments', 'community_messages', 'community_blocks')").first(),
      D1_TIMEOUT_MS,
    );
    const tables = Number(row?.n || 0);
    return {
      status: tables >= 3 ? "ready" : "pending_migration",
      details: { tables },
    };
  } catch {
    return { status: "unknown", details: { reason: "probe_failed" } };
  }
}

async function checkAuthSchema(env) {
  const db = env?.DB;
  if (!db || typeof db.prepare !== "function") {
    return { status: "unconfigured", details: { reason: "binding_missing" } };
  }
  try {
    const rows = await withTimeout(db.prepare("PRAGMA table_info(users)").all(), D1_TIMEOUT_MS);
    const cols = new Set((rows.results || []).map((r) => r.name));
    const emailAuth = cols.has("password_hash") && cols.has("auth_provider");
    return {
      status: emailAuth ? "ready" : "github_only",
      details: { emailAuth },
    };
  } catch {
    return { status: "unknown", details: { reason: "probe_failed" } };
  }
}

function describe(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 200);
  return "unknown error";
}
