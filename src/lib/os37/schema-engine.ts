/**
 * Guandao OS 1.8 · 数据结构生成、Cron 表达式仿真与 cURL 转换引擎（零外部依赖）
 *
 * 核心能力：
 * 1. JSON 深度类型推断 → TypeScript / Zod / JSON Schema / Go Struct / Python Dataclass / SQL DDL
 * 2. 5 段标准 Cron 解析器 + 自然中文解释 + 精确未来 N 次触发时间仿真（支持时区偏移）
 * 3. cURL 命令解析 → JavaScript fetch / TypeScript / Python requests / Go net/http 代码转换
 */

/* ============================================================
   1. JSON → 6 种目标语言 Schema 代码生成
   ============================================================ */

export type SchemaTarget = "typescript" | "zod" | "jsonschema" | "go" | "python" | "sql";

type TypeNode =
  | { kind: "null" }
  | { kind: "boolean" }
  | { kind: "integer" }
  | { kind: "number" }
  | { kind: "string"; format?: "date-time" | "email" | "uuid" | "uri" }
  | { kind: "array"; element: TypeNode }
  | { kind: "object"; fields: Record<string, { type: TypeNode; optional: boolean }> }
  | { kind: "union"; variants: TypeNode[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URI_RE = /^https?:\/\/\S+$/i;

function detectStringFormat(s: string): "date-time" | "email" | "uuid" | "uri" | undefined {
  if (ISO_DT_RE.test(s)) return "date-time";
  if (UUID_RE.test(s)) return "uuid";
  if (EMAIL_RE.test(s)) return "email";
  if (URI_RE.test(s)) return "uri";
  return undefined;
}

function mergeNodes(a: TypeNode, b: TypeNode): TypeNode {
  if (a.kind === b.kind) {
    if (a.kind === "string" && b.kind === "string") {
      return a.format === b.format ? a : { kind: "string" };
    }
    if (a.kind === "array" && b.kind === "array") {
      return { kind: "array", element: mergeNodes(a.element, b.element) };
    }
    if (a.kind === "object" && b.kind === "object") {
      const keys = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)]);
      const fields: Record<string, { type: TypeNode; optional: boolean }> = {};
      for (const k of keys) {
        const fa = a.fields[k];
        const fb = b.fields[k];
        if (fa && fb) {
          fields[k] = { type: mergeNodes(fa.type, fb.type), optional: fa.optional || fb.optional };
        } else if (fa) {
          fields[k] = { type: fa.type, optional: true };
        } else if (fb) {
          fields[k] = { type: fb.type, optional: true };
        }
      }
      return { kind: "object", fields };
    }
    return a;
  }
  if ((a.kind === "integer" && b.kind === "number") || (a.kind === "number" && b.kind === "integer")) {
    return { kind: "number" };
  }
  const flat: TypeNode[] = [];
  const pushUnique = (n: TypeNode) => {
    if (n.kind === "union") {
      for (const v of n.variants) pushUnique(v);
      return;
    }
    const idx = flat.findIndex((x) => x.kind === n.kind);
    if (idx >= 0) flat[idx] = mergeNodes(flat[idx], n);
    else flat.push(n);
  };
  pushUnique(a);
  pushUnique(b);
  return flat.length === 1 ? flat[0] : { kind: "union", variants: flat };
}

export function inferTypeNode(value: unknown): TypeNode {
  if (value === null || value === undefined) return { kind: "null" };
  if (typeof value === "boolean") return { kind: "boolean" };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { kind: "integer" } : { kind: "number" };
  }
  if (typeof value === "string") {
    return { kind: "string", format: detectStringFormat(value) };
  }
  if (Array.isArray(value)) {
    if (!value.length) return { kind: "array", element: { kind: "null" } };
    let acc = inferTypeNode(value[0]);
    for (let i = 1; i < value.length; i++) acc = mergeNodes(acc, inferTypeNode(value[i]));
    return { kind: "array", element: acc };
  }
  if (typeof value === "object") {
    const fields: Record<string, { type: TypeNode; optional: boolean }> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      fields[k] = { type: inferTypeNode(v), optional: v === null || v === undefined };
    }
    return { kind: "object", fields };
  }
  return { kind: "string" };
}

function toPascalCase(s: string): string {
  const cleaned = s.replace(/[^a-zA-Z0-9]+/g, " ").trim();
  if (!cleaned) return "Item";
  const out = cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return /^\d/.test(out) ? `T${out}` : out;
}

function toSnakeCase(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase() || "field";
}

function safePropKey(k: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
}

export function generateSchemaCode(
  jsonText: string,
  target: SchemaTarget,
  rootName = "RootPayload",
): string {
  const parsed = JSON.parse(jsonText);
  const rootType = inferTypeNode(parsed);
  const baseName = toPascalCase(rootName);

  if (target === "typescript") {
    const defs: string[] = [];
    const renderTs = (node: TypeNode, nameHint: string): string => {
      switch (node.kind) {
        case "null": return "null";
        case "boolean": return "boolean";
        case "integer":
        case "number": return "number";
        case "string": return "string";
        case "array": {
          const el = renderTs(node.element, `${nameHint}Item`);
          return el.includes("|") ? `Array<${el}>` : `${el}[]`;
        }
        case "union":
          return node.variants.map((v) => renderTs(v, nameHint)).join(" | ");
        case "object": {
          const iface = toPascalCase(nameHint);
          const lines = [`export interface ${iface} {`];
          for (const [k, f] of Object.entries(node.fields)) {
            const prop = safePropKey(k);
            const t = renderTs(f.type, `${iface}${toPascalCase(k)}`);
            lines.push(`  ${prop}${f.optional ? "?" : ""}: ${t};`);
          }
          lines.push("}");
          defs.push(lines.join("\n"));
          return iface;
        }
      }
    };
    const top = renderTs(rootType, baseName);
    if (rootType.kind !== "object") {
      defs.push(`export type ${baseName} = ${top};`);
    }
    return defs.join("\n\n");
  }

  if (target === "zod") {
    const renderZod = (node: TypeNode, indent = 0): string => {
      const pad = "  ".repeat(indent);
      switch (node.kind) {
        case "null": return "z.null()";
        case "boolean": return "z.boolean()";
        case "integer": return "z.number().int()";
        case "number": return "z.number()";
        case "string":
          if (node.format === "email") return "z.string().email()";
          if (node.format === "uuid") return "z.string().uuid()";
          if (node.format === "uri") return "z.string().url()";
          if (node.format === "date-time") return "z.string().datetime()";
          return "z.string()";
        case "array": return `z.array(${renderZod(node.element, indent)})`;
        case "union": {
          const parts = node.variants.map((v) => renderZod(v, indent));
          return `z.union([${parts.join(", ")}])`;
        }
        case "object": {
          const entries = Object.entries(node.fields);
          if (!entries.length) return "z.object({})";
          const lines = ["z.object({"];
          for (const [k, f] of entries) {
            const zt = renderZod(f.type, indent + 1);
            lines.push(`${pad}  ${safePropKey(k)}: ${zt}${f.optional ? ".optional()" : ""},`);
          }
          lines.push(`${pad}})`);
          return lines.join("\n");
        }
      }
    };
    return [
      `import { z } from "zod";`,
      "",
      `export const ${baseName}Schema = ${renderZod(rootType)};`,
      "",
      `export type ${baseName} = z.infer<typeof ${baseName}Schema>;`,
    ].join("\n");
  }

  if (target === "jsonschema") {
    const toJs = (node: TypeNode): Record<string, unknown> => {
      switch (node.kind) {
        case "null": return { type: "null" };
        case "boolean": return { type: "boolean" };
        case "integer": return { type: "integer" };
        case "number": return { type: "number" };
        case "string":
          return node.format ? { type: "string", format: node.format } : { type: "string" };
        case "array": return { type: "array", items: toJs(node.element) };
        case "union": return { anyOf: node.variants.map(toJs) };
        case "object": {
          const properties: Record<string, unknown> = {};
          const required: string[] = [];
          for (const [k, f] of Object.entries(node.fields)) {
            properties[k] = toJs(f.type);
            if (!f.optional) required.push(k);
          }
          return {
            type: "object",
            properties,
            ...(required.length ? { required } : {}),
            additionalProperties: false,
          };
        }
      }
    };
    return JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        title: baseName,
        ...toJs(rootType),
      },
      null,
      2,
    );
  }

  if (target === "go") {
    const defs: string[] = [];
    const renderGo = (node: TypeNode, nameHint: string): string => {
      switch (node.kind) {
        case "null": return "any";
        case "boolean": return "bool";
        case "integer": return "int64";
        case "number": return "float64";
        case "string": return "string";
        case "array": return `[]${renderGo(node.element, `${nameHint}Item`)}`;
        case "union": return "any";
        case "object": {
          const st = toPascalCase(nameHint);
          const lines = [`type ${st} struct {`];
          for (const [k, f] of Object.entries(node.fields)) {
            const ft = renderGo(f.type, `${st}${toPascalCase(k)}`);
            const omit = f.optional ? ",omitempty" : "";
            lines.push(`\t${toPascalCase(k)} ${f.optional && ft !== "any" ? `*${ft}` : ft} \`json:"${k}${omit}"\``);
          }
          lines.push("}");
          defs.push(lines.join("\n"));
          return st;
        }
      }
    };
    const top = renderGo(rootType, baseName);
    if (rootType.kind !== "object") defs.push(`type ${baseName} = ${top}`);
    return `package schema\n\n${defs.join("\n\n")}`;
  }

  if (target === "python") {
    const defs: string[] = [];
    const renderPy = (node: TypeNode, nameHint: string): string => {
      switch (node.kind) {
        case "null": return "None";
        case "boolean": return "bool";
        case "integer": return "int";
        case "number": return "float";
        case "string": return "str";
        case "array": return `list[${renderPy(node.element, `${nameHint}Item`)}]`;
        case "union": return node.variants.map((v) => renderPy(v, nameHint)).join(" | ");
        case "object": {
          const cls = toPascalCase(nameHint);
          const lines = ["@dataclass", `class ${cls}:`];
          const entries = Object.entries(node.fields);
          if (!entries.length) {
            lines.push("    pass");
          } else {
            const req = entries.filter(([, f]) => !f.optional);
            const opt = entries.filter(([, f]) => f.optional);
            for (const [k, f] of req) {
              lines.push(`    ${toSnakeCase(k)}: ${renderPy(f.type, `${cls}${toPascalCase(k)}`)}`);
            }
            for (const [k, f] of opt) {
              lines.push(`    ${toSnakeCase(k)}: ${renderPy(f.type, `${cls}${toPascalCase(k)}`)} | None = None`);
            }
          }
          defs.push(lines.join("\n"));
          return cls;
        }
      }
    };
    const top = renderPy(rootType, baseName);
    if (rootType.kind !== "object") defs.push(`${baseName} = ${top}`);
    return `from __future__ import annotations\nfrom dataclasses import dataclass\n\n\n${defs.join("\n\n\n")}`;
  }

  // SQL CREATE TABLE
  const tableName = toSnakeCase(baseName);
  const objNode =
    rootType.kind === "object"
      ? rootType
      : rootType.kind === "array" && rootType.element.kind === "object"
        ? rootType.element
        : null;
  if (!objNode) {
    return `-- JSON 根节点需为对象或对象数组以生成 SQL 表结构\nCREATE TABLE ${tableName} (\n  id INTEGER PRIMARY KEY,\n  payload TEXT NOT NULL\n);`;
  }
  const sqlType = (node: TypeNode): string => {
    switch (node.kind) {
      case "integer": return "INTEGER";
      case "number": return "REAL";
      case "boolean": return "INTEGER";
      case "string": return node.format === "date-time" ? "TIMESTAMP" : "TEXT";
      default: return "TEXT";
    }
  };
  const colLines = Object.entries(objNode.fields).map(([k, f], idx) => {
    const col = toSnakeCase(k);
    const pk = idx === 0 && col === "id" ? " PRIMARY KEY" : "";
    const nn = f.optional ? "" : " NOT NULL";
    return `  ${col} ${sqlType(f.type)}${pk}${nn}`;
  });
  return `CREATE TABLE IF NOT EXISTS ${tableName} (\n${colLines.join(",\n")}\n);`;
}

/* ============================================================
   2. 标准 5 段 Cron 表达式解析、中文解释与未来触发仿真
   ============================================================ */

export interface ParsedCron {
  expr: string;
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domWild: boolean;
  dowWild: boolean;
}

const MONTH_ALIASES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};
const DOW_ALIASES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

function parseCronField(
  token: string,
  min: number,
  max: number,
  aliases?: Record<string, number>,
  isDow = false,
): Set<number> {
  const out = new Set<number>();
  const replaceAlias = (s: string): number => {
    const up = s.toUpperCase();
    if (aliases && Object.prototype.hasOwnProperty.call(aliases, up)) return aliases[up];
    if (!/^\d+$/.test(s)) throw new Error(`无效 Cron 字段值: ${s}`);
    return Number(s);
  };
  for (const part of token.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) throw new Error(`空的 Cron 段落: ${token}`);
    const [rangePart, stepStr] = trimmed.split("/");
    const step = stepStr !== undefined ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step <= 0) throw new Error(`步长必须为正整数: ${trimmed}`);

    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-");
        start = replaceAlias(a);
        end = replaceAlias(b);
      } else {
        start = replaceAlias(rangePart);
        end = stepStr !== undefined ? max : start;
      }
    }
    if (isDow) {
      if (start === 7) start = 0;
      if (end === 7) end = 6;
    }
    if (start < min || end > max || start > end) {
      throw new Error(`Cron 范围越界 (${min}-${max}): ${trimmed}`);
    }
    for (let v = start; v <= end; v += step) out.add(isDow && v === 7 ? 0 : v);
  }
  if (!out.size) throw new Error(`Cron 字段未匹配任何值: ${token}`);
  return out;
}

export function parseCron(raw: string): ParsedCron {
  const expr = raw.trim().replace(/\s+/g, " ");
  const parts = expr.split(" ");
  if (parts.length !== 5) {
    throw new Error("标准 Cron 表达式需包含 5 段：分 时 日 月 周（例如 30 9 * * 1-5）");
  }
  const [m, h, dom, mon, dow] = parts;
  return {
    expr,
    minute: parseCronField(m, 0, 59),
    hour: parseCronField(h, 0, 23),
    dom: parseCronField(dom, 1, 31),
    month: parseCronField(mon, 1, 12, MONTH_ALIASES),
    dow: parseCronField(dow, 0, 7, DOW_ALIASES, true),
    domWild: dom === "*",
    dowWild: dow === "*",
  };
}

const DOW_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function describeCronZh(raw: string): string {
  const parts = raw.trim().replace(/\s+/g, " ").split(" ");
  if (parts.length !== 5) return "请输入 5 段标准 Cron（分 时 日 月 周）";
  parseCron(raw);
  const [m, h, dom, mon, dow] = parts;

  const monDesc = mon === "*" ? "" : `${mon} 月 `;
  let dayDesc = "每天";
  if (dom !== "*" && dow !== "*") dayDesc = `每月 ${dom} 日或${dow} `;
  else if (dom !== "*") dayDesc = `每月 ${dom} 日`;
  else if (dow === "1-5") dayDesc = "每个工作日（周一至周五）";
  else if (dow === "0,6" || dow === "6,0") dayDesc = "每个周末（周六、周日）";
  else if (dow !== "*") {
    const names = Array.from(parseCronField(dow, 0, 7, DOW_ALIASES, true))
      .sort((a, b) => a - b)
      .map((d) => DOW_ZH[d]);
    dayDesc = `每${names.join("、")}`;
  }

  let timeDesc = "";
  if (m.startsWith("*/") && h === "*") timeDesc = `每隔 ${m.slice(2)} 分钟`;
  else if (m === "*" && h === "*") timeDesc = "每分钟";
  else if (h.startsWith("*/") && /^\d+$/.test(m)) timeDesc = `每隔 ${h.slice(2)} 小时的第 ${m} 分`;
  else if (/^\d+$/.test(h) && /^\d+$/.test(m)) {
    timeDesc = `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  } else {
    timeDesc = `${h} 时 ${m} 分`;
  }
  return `${monDesc}${dayDesc} ${timeDesc} 执行`.replace(/\s+/g, " ").trim();
}

export function nextCronRuns(
  raw: string,
  count = 10,
  fromDate: Date = new Date(),
  tzOffsetMinutes = 480,
): string[] {
  const cron = parseCron(raw);
  const out: string[] = [];
  const offsetMs = tzOffsetMinutes * 60_000;
  // Move to next whole minute in target timezone
  let cursorMs = Math.floor((fromDate.getTime() + offsetMs) / 60_000) * 60_000 + 60_000;
  const maxCursorMs = cursorMs + 4 * 366 * 86_400_000;

  while (out.length < count && cursorMs <= maxCursorMs) {
    const d = new Date(cursorMs);
    const mon = d.getUTCMonth() + 1;
    if (!cron.month.has(mon)) {
      cursorMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0);
      continue;
    }
    const day = d.getUTCDate();
    const dow = d.getUTCDay();
    const dayMatches =
      cron.domWild && cron.dowWild
        ? true
        : cron.domWild
          ? cron.dow.has(dow)
          : cron.dowWild
            ? cron.dom.has(day)
            : cron.dom.has(day) || cron.dow.has(dow);
    if (!dayMatches) {
      cursorMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day + 1, 0, 0);
      continue;
    }
    const hr = d.getUTCHours();
    if (!cron.hour.has(hr)) {
      cursorMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day, hr + 1, 0);
      continue;
    }
    const min = d.getUTCMinutes();
    if (!cron.minute.has(min)) {
      cursorMs += 60_000;
      continue;
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    out.push(
      `${d.getUTCFullYear()}-${pad(mon)}-${pad(day)} ${pad(hr)}:${pad(min)} (${DOW_ZH[dow]})`,
    );
    cursorMs += 60_000;
  }
  return out;
}

/* ============================================================
   3. cURL 解析与多语言 HTTP 客户端代码转换
   ============================================================ */

export interface ParsedCurl {
  method: string;
  url: string;
  headers: Array<{ key: string; value: string }>;
  body: string | null;
}

function tokenizeShell(input: string): string[] {
  const cleaned = input.replace(/\\\r?\n/g, " ").trim();
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < cleaned.length) {
        cur += cleaned[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
    } else if (ch === "\\" && i + 1 < cleaned.length) {
      cur += cleaned[++i];
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

export function parseCurlCommand(cmd: string): ParsedCurl {
  const tokens = tokenizeShell(cmd);
  let method = "";
  let url = "";
  const headers: Array<{ key: string; value: string }> = [];
  const bodies: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (i === 0 && t.toLowerCase() === "curl") continue;
    if ((t === "-X" || t === "--request") && tokens[i + 1]) {
      method = tokens[++i].toUpperCase();
    } else if ((t === "-H" || t === "--header") && tokens[i + 1]) {
      const raw = tokens[++i];
      const idx = raw.indexOf(":");
      if (idx > 0) {
        headers.push({ key: raw.slice(0, idx).trim(), value: raw.slice(idx + 1).trim() });
      }
    } else if (
      (t === "-d" || t === "--data" || t === "--data-raw" || t === "--data-binary" || t === "--json") &&
      tokens[i + 1]
    ) {
      if (t === "--json") {
        headers.push({ key: "Content-Type", value: "application/json" });
      }
      bodies.push(tokens[++i]);
    } else if ((t === "-A" || t === "--user-agent") && tokens[i + 1]) {
      headers.push({ key: "User-Agent", value: tokens[++i] });
    } else if (!t.startsWith("-") && !url) {
      url = t;
    }
  }

  const body = bodies.length ? bodies.join("&") : null;
  if (!method) method = body ? "POST" : "GET";
  if (!url) url = "https://api.example.com/v1/resource";
  return { method, url, headers, body };
}

export function convertCurlToCode(
  parsed: ParsedCurl,
  lang: "fetch" | "python" | "go",
): string {
  if (lang === "fetch") {
    const opts: string[] = [`  method: ${JSON.stringify(parsed.method)},`];
    if (parsed.headers.length) {
      const hLines = parsed.headers.map(
        (h) => `    ${JSON.stringify(h.key)}: ${JSON.stringify(h.value)},`,
      );
      opts.push(`  headers: {\n${hLines.join("\n")}\n  },`);
    }
    if (parsed.body !== null) {
      let bodyExpr = JSON.stringify(parsed.body);
      try {
        const obj = JSON.parse(parsed.body);
        bodyExpr = `JSON.stringify(${JSON.stringify(obj, null, 2).replace(/\n/g, "\n  ")})`;
      } catch {
        // plain string body
      }
      opts.push(`  body: ${bodyExpr},`);
    }
    return [
      `const res = await fetch(${JSON.stringify(parsed.url)}, {`,
      ...opts,
      `});`,
      `if (!res.ok) throw new Error(\`HTTP \${res.status}\`);`,
      `const data = await res.json();`,
      `console.log(data);`,
    ].join("\n");
  }

  if (lang === "python") {
    const lines = ["import requests", ""];
    if (parsed.headers.length) {
      lines.push("headers = {");
      for (const h of parsed.headers) {
        lines.push(`    ${JSON.stringify(h.key)}: ${JSON.stringify(h.value)},`);
      }
      lines.push("}");
    }
    let bodyArg = "";
    if (parsed.body !== null) {
      try {
        JSON.parse(parsed.body);
        lines.push(`payload = ${parsed.body}`);
        bodyArg = ", json=payload";
      } catch {
        lines.push(`payload = ${JSON.stringify(parsed.body)}`);
        bodyArg = ", data=payload";
      }
    }
    const hdrArg = parsed.headers.length ? ", headers=headers" : "";
    lines.push(
      `resp = requests.${parsed.method.toLowerCase()}(${JSON.stringify(parsed.url)}${hdrArg}${bodyArg}, timeout=15)`,
      "resp.raise_for_status()",
      "print(resp.json())",
    );
    return lines.join("\n");
  }

  // Go net/http
  const lines = [
    "package main",
    "",
    "import (",
    '\t"fmt"',
    '\t"io"',
    '\t"net/http"',
    ...(parsed.body !== null ? ['\t"strings"'] : []),
    ")",
    "",
    "func main() {",
    parsed.body !== null
      ? `\treq, _ := http.NewRequest(${JSON.stringify(parsed.method)}, ${JSON.stringify(parsed.url)}, strings.NewReader(${JSON.stringify(parsed.body)}))`
      : `\treq, _ := http.NewRequest(${JSON.stringify(parsed.method)}, ${JSON.stringify(parsed.url)}, nil)`,
  ];
  for (const h of parsed.headers) {
    lines.push(`\treq.Header.Set(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`);
  }
  lines.push(
    "\tresp, err := http.DefaultClient.Do(req)",
    "\tif err != nil { panic(err) }",
    "\tdefer resp.Body.Close()",
    "\tbody, _ := io.ReadAll(resp.Body)",
    "\tfmt.Println(resp.StatusCode, string(body))",
    "}",
  );
  return lines.join("\n");
}

export const HTTP_STATUS_REF: Array<{ code: number; name: string; desc: string }> = [
  { code: 200, name: "OK", desc: "请求成功，返回目标资源或处理结果" },
  { code: 201, name: "Created", desc: "已成功创建新资源（常见于 POST 创建接口）" },
  { code: 204, name: "No Content", desc: "处理成功但无响应体（常见于 DELETE / OPTIONS）" },
  { code: 301, name: "Moved Permanently", desc: "永久重定向，浏览器与搜索引擎会缓存新地址" },
  { code: 304, name: "Not Modified", desc: "资源未变更，客户端直接复用本地缓存（ETag/If-Modified-Since）" },
  { code: 400, name: "Bad Request", desc: "请求参数格式错误或业务校验失败" },
  { code: 401, name: "Unauthorized", desc: "未登录或凭证失效，需要重新认证" },
  { code: 403, name: "Forbidden", desc: "已认证但无权限访问目标资源，或触发 Origin/CSRF 防护" },
  { code: 404, name: "Not Found", desc: "接口路径或目标数据不存在" },
  { code: 409, name: "Conflict", desc: "资源状态冲突（如唯一键重复或乐观锁版本不一致）" },
  { code: 422, name: "Unprocessable Entity", desc: "语法合法但字段语义校验未通过" },
  { code: 429, name: "Too Many Requests", desc: "触发频率限制，应遵循 Retry-After 退避重试" },
  { code: 500, name: "Internal Server Error", desc: "服务端未捕获异常" },
  { code: 502, name: "Bad Gateway", desc: "上游网关或后端节点返回无效响应" },
  { code: 503, name: "Service Unavailable", desc: "服务过载或维护中，稍后可重试" },
  { code: 504, name: "Gateway Timeout", desc: "上游服务响应超时" },
];
