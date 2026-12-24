/**
 * Guandao OS 1.13 · 极光 API 调试与协议工坊（Aurora API & HTTP Workbench）核心引擎
 *
 * 100% 纯 TypeScript 零依赖、零 eval：
 *   - 请求 URL 与 QueryString 双向构建、cURL / Fetch / Python / HTTPie / Markdown 文档代码生成
 *   - 离线 HTTP 协议头体检引擎：Cache-Control 指令拆解、Set-Cookie 安全标记审计、
 *     Authorization（Basic 解码与 Bearer JWT 头/载荷透视）以及 CORS 预检冲突诊断
 *   - 确定性种子驱动的离线 REST Mock 数据生成器（JSON / NDJSON / SQL INSERT）
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
export type BodyMode = "none" | "json" | "form" | "raw";

export type KeyValRow = {
  key: string;
  value: string;
  enabled: boolean;
};

export type ApiRequestDraft = {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  queryParams: KeyValRow[];
  headers: KeyValRow[];
  bodyMode: BodyMode;
  bodyText: string;
};

export type HeaderAuditFinding = {
  section: "cache" | "cookie" | "auth" | "cors" | "security";
  severity: "ok" | "info" | "warn" | "error";
  title: string;
  detail: string;
};

export type HeaderInspectionReport = {
  headerCount: number;
  parsedHeaders: Array<{ name: string; value: string }>;
  findings: HeaderAuditFinding[];
  jwtPreview: { header: Record<string, unknown>; payload: Record<string, unknown>; expStatus: string } | null;
};

export const HTTP_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export const DEFAULT_API_COLLECTION: ApiRequestDraft[] = [
  {
    id: "preset-health",
    name: "Guandao OS · 健康探测",
    method: "GET",
    url: "/api/health",
    queryParams: [],
    headers: [{ key: "Accept", value: "application/json", enabled: true }],
    bodyMode: "none",
    bodyText: "",
  },
  {
    id: "preset-events",
    name: "社区活动日程统计",
    method: "GET",
    url: "/api/community/events/stats",
    queryParams: [],
    headers: [{ key: "Accept", value: "application/json", enabled: true }],
    bodyMode: "none",
    bodyText: "",
  },
  {
    id: "preset-showcases",
    name: "社区作品展厅列表",
    method: "GET",
    url: "/api/community/showcases",
    queryParams: [
      { key: "sort", value: "hot", enabled: true },
      { key: "page", value: "1", enabled: true },
    ],
    headers: [{ key: "Accept", value: "application/json", enabled: true }],
    bodyMode: "none",
    bodyText: "",
  },
  {
    id: "preset-post-json",
    name: "POST JSON 调试模板",
    method: "POST",
    url: "https://httpbin.org/post",
    queryParams: [{ key: "source", value: "guandao-os", enabled: true }],
    headers: [
      { key: "Content-Type", value: "application/json", enabled: true },
      { key: "X-Client-Version", value: "1.13.0", enabled: true },
    ],
    bodyMode: "json",
    bodyText: JSON.stringify(
      {
        project: "Guandao OS",
        release: "1.13.0 Deneb Deck",
        features: ["apilab", "fontlab", "healthlab", "okrlab"],
      },
      null,
      2,
    ),
  },
];

export const HEADER_AUDIT_SAMPLES: Array<{ name: string; raw: string }> = [
  {
    name: "典型生产 API 响应头",
    raw: [
      "HTTP/2 200",
      "Content-Type: application/json; charset=utf-8",
      "Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      "Set-Cookie: sid=demo_session; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400",
      "Access-Control-Allow-Origin: https://guandao.xin",
      "Access-Control-Allow-Credentials: true",
      "Strict-Transport-Security: max-age=31536000; includeSubDomains",
    ].join("\n"),
  },
  {
    name: "存在安全隐患的配置示例",
    raw: [
      "Cache-Control: public, max-age=3600",
      "Set-Cookie: auth_token=plain123; Path=/",
      "Access-Control-Allow-Origin: *",
      "Access-Control-Allow-Credentials: true",
      "Authorization: Basic YWRtaW46cGFzc3dvcmQxMjM=",
    ].join("\n"),
  },
  {
    name: "Bearer JWT 请求头示例",
    raw: [
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIiwibmFtZSI6Ikd1YW5kYW8iLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTk5OTk5OTk5OX0.signature_placeholder",
      "Accept: application/json",
      "Cache-Control: no-cache, no-store",
    ].join("\n"),
  },
];

export function buildRequestUrl(rawUrl: string, queryParams: KeyValRow[]): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  const active = queryParams.filter((p) => p.enabled && p.key.trim().length > 0);
  if (active.length === 0) return trimmed;
  const hashIdx = trimmed.indexOf("#");
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : "";
  const qIdx = withoutHash.indexOf("?");
  const base = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const sp = new URLSearchParams(qIdx >= 0 ? withoutHash.slice(qIdx + 1) : "");
  for (const row of active) {
    sp.set(row.key.trim(), row.value);
  }
  const qs = sp.toString();
  return `${base}${qs ? `?${qs}` : ""}${hash}`;
}

export function parseUrlToQueryParams(rawUrl: string): { baseUrl: string; params: KeyValRow[] } {
  const trimmed = rawUrl.trim();
  const qIdx = trimmed.indexOf("?");
  if (qIdx < 0) return { baseUrl: trimmed, params: [] };
  const hashIdx = trimmed.indexOf("#", qIdx);
  const baseUrl = trimmed.slice(0, qIdx);
  const qs = hashIdx >= 0 ? trimmed.slice(qIdx + 1, hashIdx) : trimmed.slice(qIdx + 1);
  const sp = new URLSearchParams(qs);
  const params: KeyValRow[] = [];
  sp.forEach((value, key) => {
    params.push({ key, value, enabled: true });
  });
  return { baseUrl, params };
}

function shellSingleQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function generateCodeSnippet(
  draft: ApiRequestDraft,
  target: "curl" | "fetch" | "python" | "httpie" | "markdown",
): string {
  const fullUrl = buildRequestUrl(draft.url, draft.queryParams) || "/api/health";
  const headers = draft.headers.filter((h) => h.enabled && h.key.trim());
  const hasBody =
    draft.method !== "GET" &&
    draft.method !== "HEAD" &&
    draft.bodyMode !== "none" &&
    draft.bodyText.trim().length > 0;

  if (target === "curl") {
    const parts = [`curl -X ${draft.method} ${shellSingleQuote(fullUrl)}`];
    for (const h of headers) {
      parts.push(`  -H ${shellSingleQuote(`${h.key.trim()}: ${h.value}`)}`);
    }
    if (hasBody) {
      parts.push(`  -d ${shellSingleQuote(draft.bodyText)}`);
    }
    return parts.join(" \\\n");
  }

  if (target === "httpie") {
    const parts = [`http ${draft.method} ${shellSingleQuote(fullUrl)}`];
    for (const h of headers) {
      parts.push(`  ${shellSingleQuote(`${h.key.trim()}:${h.value}`)}`);
    }
    if (hasBody) {
      return `echo ${shellSingleQuote(draft.bodyText)} | \\\n${parts.join(" \\\n")}`;
    }
    return parts.join(" \\\n");
  }

  if (target === "fetch") {
    const hdrObj: Record<string, string> = {};
    for (const h of headers) hdrObj[h.key.trim()] = h.value;
    const initLines = [`  method: ${JSON.stringify(draft.method)},`];
    if (Object.keys(hdrObj).length > 0) {
      initLines.push(`  headers: ${JSON.stringify(hdrObj, null, 2).replace(/\n/g, "\n  ")},`);
    }
    if (hasBody) {
      initLines.push(
        draft.bodyMode === "json"
          ? `  body: JSON.stringify(${draft.bodyText.trim()}),`
          : `  body: ${JSON.stringify(draft.bodyText)},`,
      );
    }
    return [
      `const res = await fetch(${JSON.stringify(fullUrl)}, {`,
      ...initLines,
      `});`,
      `const data = await res.json();`,
      `console.log(res.status, data);`,
    ].join("\n");
  }

  if (target === "python") {
    const hdrLines = headers.map((h) => `    ${JSON.stringify(h.key.trim())}: ${JSON.stringify(h.value)},`);
    const lines = [
      `import requests`,
      ``,
      `url = ${JSON.stringify(fullUrl)}`,
      `headers = {`,
      ...hdrLines,
      `}`,
    ];
    if (hasBody && draft.bodyMode === "json") {
      lines.push(`payload = ${draft.bodyText.trim()}`);
      lines.push(`res = requests.request(${JSON.stringify(draft.method)}, url, headers=headers, json=payload, timeout=15)`);
    } else if (hasBody) {
      lines.push(`res = requests.request(${JSON.stringify(draft.method)}, url, headers=headers, data=${JSON.stringify(draft.bodyText)}, timeout=15)`);
    } else {
      lines.push(`res = requests.request(${JSON.stringify(draft.method)}, url, headers=headers, timeout=15)`);
    }
    lines.push(`print(res.status_code, res.text)`);
    return lines.join("\n");
  }

  // markdown
  const md = [
    `# API 接口文档：${draft.name || fullUrl}`,
    "",
    `- **Method**：\`${draft.method}\``,
    `- **Endpoint**：\`${fullUrl}\``,
    "",
  ];
  if (headers.length > 0) {
    md.push("## 请求头（Headers）", "", "| Header | Value |", "| --- | --- |");
    for (const h of headers) md.push(`| \`${h.key.trim()}\` | \`${h.value}\` |`);
    md.push("");
  }
  if (hasBody) {
    md.push("## 请求体（Body）", "", "```" + (draft.bodyMode === "json" ? "json" : "text"), draft.bodyText, "```", "");
  }
  md.push("## cURL 示例", "", "```bash", generateCodeSnippet(draft, "curl"), "```", "");
  return md.join("\n");
}

function decodeBase64Url(input: string): string {
  const norm = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function inspectHttpHeaders(rawHeaders: string): HeaderInspectionReport {
  const lines = rawHeaders.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parsedHeaders: Array<{ name: string; value: string }> = [];
  for (const line of lines) {
    if (/^HTTP\/\d/i.test(line)) continue;
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    parsedHeaders.push({
      name: line.slice(0, idx).trim(),
      value: line.slice(idx + 1).trim(),
    });
  }

  const findings: HeaderAuditFinding[] = [];
  let jwtPreview: HeaderInspectionReport["jwtPreview"] = null;

  let acao = "";
  let acac = "";
  let hasHsts = false;
  let hasCsp = false;

  for (const h of parsedHeaders) {
    const lname = h.name.toLowerCase();
    if (lname === "cache-control") {
      const directives = h.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const explanations: string[] = [];
      for (const d of directives) {
        const dl = d.toLowerCase();
        if (dl === "no-store") explanations.push("no-store：严禁浏览器与 CDN 缓存任何副本（适合隐私/API 写响应）");
        else if (dl === "no-cache") explanations.push("no-cache：每次使用前须向源站校验 ETag/Last-Modified");
        else if (dl === "public") explanations.push("public：允许共享代理与 CDN 缓存");
        else if (dl === "private") explanations.push("private：仅限终端用户浏览器缓存，禁止 CDN 共享缓存");
        else if (dl.startsWith("max-age=")) explanations.push(`${d}：浏览器本地缓存有效秒数`);
        else if (dl.startsWith("s-maxage=")) explanations.push(`${d}：CDN / 共享代理专用缓存时长（覆盖 max-age）`);
        else if (dl.startsWith("stale-while-revalidate=")) explanations.push(`${d}：过期宽限期内先返回旧缓存并后台静默刷新`);
        else explanations.push(d);
      }
      findings.push({
        section: "cache",
        severity: "info",
        title: `Cache-Control 解析（${directives.length} 项指令）`,
        detail: explanations.join("；"),
      });
    }

    if (lname === "set-cookie") {
      const parts = h.value.split(";").map((s) => s.trim());
      const cookieName = (parts[0] || "").split("=")[0] || "(unnamed)";
      const flags = new Set(parts.slice(1).map((p) => p.split("=")[0].toLowerCase()));
      const missing: string[] = [];
      if (!flags.has("httponly")) missing.push("HttpOnly（易受 XSS 窃取）");
      if (!flags.has("secure")) missing.push("Secure（可能经明文 HTTP 泄漏）");
      if (!flags.has("samesite")) missing.push("SameSite（建议 Lax 或 Strict 防 CSRF）");
      findings.push({
        section: "cookie",
        severity: missing.length === 0 ? "ok" : "warn",
        title: `Set-Cookie「${cookieName}」安全审计`,
        detail:
          missing.length === 0
            ? "已完整配置 HttpOnly、Secure 与 SameSite 安全属性。"
            : `缺少推荐属性：${missing.join("、")}。`,
      });
    }

    if (lname === "authorization") {
      if (/^Basic\s+/i.test(h.value)) {
        const b64 = h.value.replace(/^Basic\s+/i, "").trim();
        let decoded = "";
        try {
          decoded = decodeBase64Url(b64);
        } catch {
          decoded = "(Base64 解码失败)";
        }
        const colon = decoded.indexOf(":");
        const userPart = colon >= 0 ? decoded.slice(0, colon) : decoded;
        findings.push({
          section: "auth",
          severity: "warn",
          title: "Authorization · Basic 认证解析",
          detail: `用户名：${userPart}（密码长度 ${colon >= 0 ? decoded.length - colon - 1 : 0} 位）。Basic 仅做 Base64 编码而非加密，必须配合 HTTPS 使用。`,
        });
      } else if (/^Bearer\s+/i.test(h.value)) {
        const token = h.value.replace(/^Bearer\s+/i, "").trim();
        const segs = token.split(".");
        if (segs.length === 3) {
          try {
            const header = JSON.parse(decodeBase64Url(segs[0])) as Record<string, unknown>;
            const payload = JSON.parse(decodeBase64Url(segs[1])) as Record<string, unknown>;
            let expStatus = "未声明 exp 过期时间";
            if (typeof payload.exp === "number") {
              const expMs = payload.exp * 1000;
              expStatus =
                expMs > Date.now()
                  ? `有效（到期：${new Date(expMs).toISOString()}）`
                  : `已过期（到期：${new Date(expMs).toISOString()}）`;
            }
            jwtPreview = { header, payload, expStatus };
            findings.push({
              section: "auth",
              severity: header.alg === "none" ? "error" : "info",
              title: `Authorization · Bearer JWT（alg=${String(header.alg || "unknown")}）`,
              detail: `sub=${String(payload.sub || "-")} · ${expStatus}（仅离线解析载荷，未验签）。`,
            });
          } catch {
            findings.push({
              section: "auth",
              severity: "info",
              title: "Authorization · Bearer Token",
              detail: `检测到非标准 JWT 或加密 Opaque Token（长度 ${token.length} 字符）。`,
            });
          }
        } else {
          findings.push({
            section: "auth",
            severity: "info",
            title: "Authorization · Bearer Token",
            detail: `Opaque Token（长度 ${token.length} 字符）。`,
          });
        }
      }
    }

    if (lname === "access-control-allow-origin") acao = h.value;
    if (lname === "access-control-allow-credentials") acac = h.value.toLowerCase();
    if (lname === "strict-transport-security") hasHsts = true;
    if (lname === "content-security-policy") hasCsp = true;
  }

  if (acao) {
    if (acao === "*" && acac === "true") {
      findings.push({
        section: "cors",
        severity: "error",
        title: "CORS 致命冲突：Allow-Origin: * 与 Allow-Credentials: true 不可共存",
        detail: "Fetch 规范禁止携带凭证时使用通配符 *，浏览器将直接拦截该响应，请返回精确的受信任 Origin。",
      });
    } else {
      findings.push({
        section: "cors",
        severity: acao === "*" ? "info" : "ok",
        title: `CORS 允许来源：${acao}`,
        detail:
          acac === "true"
            ? "已启用凭证携带（Cookie / Auth），请确认源站已校验白名单并设置 Vary: Origin。"
            : "标准无凭证跨域策略。",
      });
    }
  }

  if (hasHsts || hasCsp) {
    findings.push({
      section: "security",
      severity: "ok",
      title: "传输与脚本安全头检测通过",
      detail: [hasHsts ? "已开启 HSTS" : "", hasCsp ? "已配置 CSP" : ""].filter(Boolean).join(" · "),
    });
  }

  return {
    headerCount: parsedHeaders.length,
    parsedHeaders,
    findings,
    jwtPreview,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MOCK_NAMES = ["林川", "苏晚", "陈默", "周予安", "陆知夏", "顾清风", "许言", "沈星遥", "Alice Lin", "Kenji Sato", "Elena Park", "Noah Chen"];
const MOCK_CITIES = ["上海", "北京", "深圳", "杭州", "成都", "苏州", "东京", "新加坡", "旧金山", "伦敦"];
const MOCK_WORDS = ["aurora", "nebula", "deneb", "cloud", "signal", "canvas", "matrix", "stream", "vector", "pulse", "studio", "horizon"];

export const DEFAULT_MOCK_SCHEMA = [
  "id: id",
  "uid: uuid",
  "name: name",
  "email: email",
  "city: city",
  "plan: enum:free|pro|team",
  "score: int:60:100",
  "price: float:9.9:299.9",
  "active: bool",
  "createdAt: date",
].join("\n");

export function generateMockRecords(
  schemaText: string,
  count: number,
  seed: number,
): Array<Record<string, string | number | boolean>> {
  const safeCount = Math.max(1, Math.min(100, Math.floor(count || 5)));
  const rand = mulberry32(Math.floor(seed || 2026));
  const fields = schemaText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx < 0) return { name: line, spec: "sentence" };
      return { name: line.slice(0, idx).trim(), spec: line.slice(idx + 1).trim() };
    })
    .filter((f) => f.name.length > 0);

  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length) % arr.length];
  const hex = (len: number) =>
    Array.from({ length: len }, () => Math.floor(rand() * 16).toString(16)).join("");

  const rows: Array<Record<string, string | number | boolean>> = [];
  for (let i = 0; i < safeCount; i++) {
    const row: Record<string, string | number | boolean> = {};
    for (const f of fields) {
      const spec = f.spec;
      if (spec === "id") {
        row[f.name] = i + 1;
      } else if (spec === "uuid") {
        row[f.name] = `${hex(8)}-${hex(4)}-4${hex(3)}-${["8", "9", "a", "b"][Math.floor(rand() * 4)]}${hex(3)}-${hex(12)}`;
      } else if (spec === "name") {
        row[f.name] = pick(MOCK_NAMES);
      } else if (spec === "email") {
        row[f.name] = `${pick(MOCK_WORDS)}${Math.floor(rand() * 900 + 100)}@example.dev`;
      } else if (spec === "city") {
        row[f.name] = pick(MOCK_CITIES);
      } else if (spec === "phone") {
        row[f.name] = `13${Math.floor(rand() * 9)}${String(Math.floor(rand() * 100000000)).padStart(8, "0")}`;
      } else if (spec === "bool") {
        row[f.name] = rand() >= 0.45;
      } else if (spec === "date") {
        const dayOffset = Math.floor(rand() * 180);
        const ts = Date.UTC(2026, 5, 1) + dayOffset * 86400_000 + Math.floor(rand() * 86400_000);
        row[f.name] = new Date(ts).toISOString();
      } else if (spec === "url") {
        row[f.name] = `https://${pick(MOCK_WORDS)}.example.dev/${pick(MOCK_WORDS)}/${i + 1}`;
      } else if (spec.startsWith("enum:")) {
        const opts = spec.slice(5).split("|").map((s) => s.trim()).filter(Boolean);
        row[f.name] = opts.length ? pick(opts) : "default";
      } else if (spec.startsWith("int:")) {
        const [, minS, maxS] = spec.split(":");
        const lo = Number(minS ?? 0);
        const hi = Number(maxS ?? 100);
        row[f.name] = Math.floor(lo + rand() * (Math.max(lo, hi) - lo + 1));
      } else if (spec.startsWith("float:")) {
        const [, minS, maxS] = spec.split(":");
        const lo = Number(minS ?? 0);
        const hi = Number(maxS ?? 100);
        row[f.name] = Number((lo + rand() * (Math.max(lo, hi) - lo)).toFixed(2));
      } else {
        row[f.name] = `${pick(MOCK_WORDS)} ${pick(MOCK_WORDS)} ${pick(MOCK_WORDS)}`;
      }
    }
    rows.push(row);
  }
  return rows;
}

export function formatMockOutput(
  rows: Array<Record<string, string | number | boolean>>,
  format: "json" | "ndjson" | "sql",
  tableName = "mock_items",
): string {
  if (format === "json") return JSON.stringify(rows, null, 2);
  if (format === "ndjson") return rows.map((r) => JSON.stringify(r)).join("\n");
  if (rows.length === 0) return "-- 空数据集";
  const safeTable = tableName.replace(/[^a-zA-Z0-9_]/g, "_") || "mock_items";
  const cols = Object.keys(rows[0]);
  const sqlVal = (v: string | number | boolean) => {
    if (typeof v === "number") return String(v);
    if (typeof v === "boolean") return v ? "1" : "0";
    return `'${String(v).replace(/'/g, "''")}'`;
  };
  return rows
    .map(
      (r) =>
        `INSERT INTO ${safeTable} (${cols.join(", ")}) VALUES (${cols.map((c) => sqlVal(r[c])).join(", ")});`,
    )
    .join("\n");
}
