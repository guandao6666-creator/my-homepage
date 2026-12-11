/**
 * Guandao OS 1.12 · 极光配置与数据格式全能转换工坊（Aurora Config & Format Studio）纯逻辑引擎
 *
 * 100% 离线零依赖手写解析与序列化器：
 *   - 支持 JSON / JSONC、YAML、TOML、.env、XML、QueryString 六大格式互转与键名排序美化
 *   - 支持 JSONPath / 点路径查询（$.a.b[0].c / $.items[*].name / $..port）与全量扁平化键值表
 *   - 支持跨格式语义结构化 Diff（忽略空白与键序噪声，精确标出新增/删除/变更/类型变化路径）
 *   - 支持离线敏感密钥与配置体检（AWS / GitHub / OpenAI / Stripe / JWT / Private Key / DB 密码）与一键脱敏
 */

export type ConfigFormat = "json" | "yaml" | "toml" | "env" | "xml" | "query";

export interface FormatMeta {
  id: ConfigFormat;
  label: string;
  ext: string;
  mime: string;
}

export const CONFIG_FORMATS: Record<ConfigFormat, FormatMeta> = {
  json: { id: "json", label: "JSON / JSONC", ext: "json", mime: "application/json" },
  yaml: { id: "yaml", label: "YAML", ext: "yaml", mime: "text/yaml" },
  toml: { id: "toml", label: "TOML", ext: "toml", mime: "application/toml" },
  env: { id: "env", label: ".env 环境变量", ext: "env", mime: "text/plain" },
  xml: { id: "xml", label: "XML", ext: "xml", mime: "application/xml" },
  query: { id: "query", label: "URL Query", ext: "txt", mime: "text/plain" },
};

/* ============================================================
   工具函数：JSONC 清洗、标量解析与排序
   ============================================================ */

export function stripJsonCommentsAndTrailingCommas(input: string): string {
  let out = "";
  let inStr = false;
  let quote = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (inStr) {
      out += ch;
      if (ch === "\\" && i + 1 < input.length) {
        out += input[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) inStr = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < input.length && input[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

function parseScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === "" || s === "null" || s === "~") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s);
      } catch {
        return s.slice(1, -1);
      }
    }
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function splitTopLevel(str: string, sep: string): string[] {
  const res: string[] = [];
  let cur = "";
  let depth = 0;
  let inQ = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQ) {
      cur += ch;
      if (ch === "\\" && inQ === '"' && i + 1 < str.length) {
        cur += str[++i];
      } else if (ch === inQ) {
        inQ = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQ = ch;
      cur += ch;
    } else if (ch === "[" || ch === "{") {
      depth++;
      cur += ch;
    } else if (ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === sep && depth === 0) {
      res.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) res.push(cur);
  return res;
}

function stripInlineComment(line: string): string {
  let inQ = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === "\\" && inQ === '"') {
        i++;
      } else if (ch === inQ) {
        inQ = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQ = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function parseInlineCollection(raw: string): unknown {
  const s = raw.trim();
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ",").map((part) => parseInlineCollection(part));
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj: Record<string, unknown> = {};
    for (const part of splitTopLevel(inner, ",")) {
      const idx = findKeySep(part, ":");
      const eqIdx = idx >= 0 ? idx : findKeySep(part, "=");
      if (eqIdx < 0) continue;
      const k = String(parseScalar(part.slice(0, eqIdx))).trim();
      const v = parseInlineCollection(part.slice(eqIdx + 1));
      if (k) obj[k] = v;
    }
    return obj;
  }
  return parseScalar(s);
}

function findKeySep(line: string, sep: ":" | "="): number {
  let inQ = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === "\\" && inQ === '"') i++;
      else if (ch === inQ) inQ = "";
      continue;
    }
    if (ch === '"' || ch === "'") inQ = ch;
    else if (ch === sep) {
      if (sep === ":" && i + 1 < line.length && !/\s/.test(line[i + 1])) continue;
      return i;
    }
  }
  return -1;
}

/* ============================================================
   YAML 解析与序列化
   ============================================================ */

interface YamlLine {
  indent: number;
  text: string;
}

export function parseYaml(input: string): unknown {
  const rawLines = input.replace(/\r\n/g, "\n").split("\n");
  const lines: YamlLine[] = [];
  for (const raw of rawLines) {
    const cleaned = stripInlineComment(raw);
    if (!cleaned.trim() || cleaned.trim() === "---" || cleaned.trim() === "...") continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: cleaned.trim() });
  }
  if (!lines.length) return {};

  let idx = 0;

  function parseBlock(minIndent: number): unknown {
    if (idx >= lines.length) return null;
    const first = lines[idx];
    if (first.text.startsWith("- ") || first.text === "-") {
      const arr: unknown[] = [];
      const seqIndent = first.indent;
      while (idx < lines.length && lines[idx].indent === seqIndent && (lines[idx].text.startsWith("- ") || lines[idx].text === "-")) {
        const afterDash = lines[idx].text === "-" ? "" : lines[idx].text.slice(2).trim();
        idx++;
        if (!afterDash) {
          if (idx < lines.length && lines[idx].indent > seqIndent) {
            arr.push(parseBlock(lines[idx].indent));
          } else {
            arr.push(null);
          }
        } else {
          const colon = findKeySep(afterDash, ":");
          if (colon >= 0) {
            const k = String(parseScalar(afterDash.slice(0, colon))).trim();
            const valPart = afterDash.slice(colon + 1).trim();
            const itemObj: Record<string, unknown> = {};
            if (valPart === "|" || valPart === ">") {
              itemObj[k] = readBlockScalar(seqIndent + 2, valPart === ">");
            } else if (valPart) {
              itemObj[k] = parseInlineCollection(valPart);
            } else if (idx < lines.length && lines[idx].indent > seqIndent + 2) {
              itemObj[k] = parseBlock(lines[idx].indent);
            } else {
              itemObj[k] = null;
            }
            while (idx < lines.length && lines[idx].indent > seqIndent) {
              const subLine = lines[idx];
              const subColon = findKeySep(subLine.text, ":");
              if (subColon < 0) break;
              const sk = String(parseScalar(subLine.text.slice(0, subColon))).trim();
              const sv = subLine.text.slice(subColon + 1).trim();
              const subInd = subLine.indent;
              idx++;
              if (sv === "|" || sv === ">") {
                itemObj[sk] = readBlockScalar(subInd, sv === ">");
              } else if (sv) {
                itemObj[sk] = parseInlineCollection(sv);
              } else if (idx < lines.length && lines[idx].indent > subInd) {
                itemObj[sk] = parseBlock(lines[idx].indent);
              } else {
                itemObj[sk] = null;
              }
            }
            arr.push(itemObj);
          } else {
            arr.push(parseInlineCollection(afterDash));
          }
        }
      }
      return arr;
    }

    const obj: Record<string, unknown> = {};
    const mapIndent = first.indent;
    while (idx < lines.length && lines[idx].indent >= minIndent && lines[idx].indent === mapIndent) {
      const line = lines[idx];
      if (line.text.startsWith("- ")) break;
      const colon = findKeySep(line.text, ":");
      if (colon < 0) {
        idx++;
        continue;
      }
      const key = String(parseScalar(line.text.slice(0, colon))).trim();
      const valPart = line.text.slice(colon + 1).trim();
      idx++;
      if (valPart === "|" || valPart === ">") {
        obj[key] = readBlockScalar(mapIndent, valPart === ">");
      } else if (valPart) {
        obj[key] = parseInlineCollection(valPart);
      } else if (idx < lines.length && lines[idx].indent > mapIndent) {
        obj[key] = parseBlock(lines[idx].indent);
      } else {
        obj[key] = null;
      }
    }
    return obj;
  }

  function readBlockScalar(parentIndent: number, fold: boolean): string {
    const parts: string[] = [];
    while (idx < lines.length && lines[idx].indent > parentIndent) {
      parts.push(lines[idx].text);
      idx++;
    }
    return parts.join(fold ? " " : "\n");
  }

  return parseBlock(lines[0].indent);
}

function formatYamlScalar(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  const s = String(v);
  if (
    s === "" ||
    s === "true" ||
    s === "false" ||
    s === "null" ||
    s === "~" ||
    /^-?\d+(\.\d+)?$/.test(s) ||
    /[:#\n\r{}[\],&*!|>'"%@`]/.test(s) ||
    /^\s|\s$/.test(s)
  ) {
    return JSON.stringify(s);
  }
  return s;
}

export function stringifyYaml(value: unknown, indent = 0): string {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined || typeof value !== "object") {
    return formatYamlScalar(value);
  }
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return value
      .map((item) => {
        if (item !== null && typeof item === "object") {
          const sub = stringifyYaml(item, indent + 2);
          if (Array.isArray(item)) {
            return `${pad}-\n${sub}`;
          }
          const lines = sub.split("\n");
          const firstLine = lines[0].trimStart();
          const rest = lines.slice(1).join("\n");
          return rest ? `${pad}- ${firstLine}\n${rest}` : `${pad}- ${firstLine}`;
        }
        return `${pad}- ${formatYamlScalar(item)}`;
      })
      .join("\n");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return "{}";
  return entries
    .map(([k, v]) => {
      const safeKey = /^[A-Za-z0-9_.-]+$/.test(k) ? k : JSON.stringify(k);
      if (v !== null && typeof v === "object") {
        if (Array.isArray(v) && v.length === 0) return `${pad}${safeKey}: []`;
        if (!Array.isArray(v) && Object.keys(v).length === 0) return `${pad}${safeKey}: {}`;
        return `${pad}${safeKey}:\n${stringifyYaml(v, indent + 2)}`;
      }
      return `${pad}${safeKey}: ${formatYamlScalar(v)}`;
    })
    .join("\n");
}

/* ============================================================
   TOML 解析与序列化
   ============================================================ */

function setNestedPath(root: Record<string, unknown>, path: string[], value: unknown): void {
  let cur: Record<string, unknown> = root;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    if (cur[seg] === undefined || typeof cur[seg] !== "object" || cur[seg] === null) {
      cur[seg] = {};
    }
    const next = cur[seg];
    if (Array.isArray(next)) {
      cur = next[next.length - 1] as Record<string, unknown>;
    } else {
      cur = next as Record<string, unknown>;
    }
  }
  cur[path[path.length - 1]] = value;
}

export function parseToml(input: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let current: Record<string, unknown> = root;
  const rawLines = input.replace(/\r\n/g, "\n").split("\n");

  for (const raw of rawLines) {
    const line = stripInlineComment(raw).trim();
    if (!line) continue;

    if (line.startsWith("[[") && line.endsWith("]]")) {
      const path = splitTopLevel(line.slice(2, -2), ".").map((s) => String(parseScalar(s)).trim());
      let cur: Record<string, unknown> = root;
      for (let i = 0; i < path.length - 1; i++) {
        const seg = path[i];
        if (!cur[seg] || typeof cur[seg] !== "object") cur[seg] = {};
        const n = cur[seg];
        cur = Array.isArray(n) ? (n[n.length - 1] as Record<string, unknown>) : (n as Record<string, unknown>);
      }
      const last = path[path.length - 1];
      if (!Array.isArray(cur[last])) cur[last] = [];
      const fresh: Record<string, unknown> = {};
      (cur[last] as unknown[]).push(fresh);
      current = fresh;
      continue;
    }

    if (line.startsWith("[") && line.endsWith("]")) {
      const path = splitTopLevel(line.slice(1, -1), ".").map((s) => String(parseScalar(s)).trim());
      let cur: Record<string, unknown> = root;
      for (const seg of path) {
        if (!cur[seg] || typeof cur[seg] !== "object") cur[seg] = {};
        const n = cur[seg];
        cur = Array.isArray(n) ? (n[n.length - 1] as Record<string, unknown>) : (n as Record<string, unknown>);
      }
      current = cur;
      continue;
    }

    const eq = findKeySep(line, "=");
    if (eq < 0) continue;
    const keyPath = splitTopLevel(line.slice(0, eq), ".").map((s) => String(parseScalar(s)).trim());
    const val = parseInlineCollection(line.slice(eq + 1));
    setNestedPath(current, keyPath, val);
  }
  return root;
}

function formatTomlScalar(v: unknown): string {
  if (v === null || v === undefined) return '""';
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (Array.isArray(v)) {
    return `[${v.map((x) => formatTomlScalar(x)).join(", ")}]`;
  }
  if (typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>);
    return `{ ${entries.map(([k, val]) => `${formatTomlKey(k)} = ${formatTomlScalar(val)}`).join(", ")} }`;
  }
  return JSON.stringify(String(v));
}

function formatTomlKey(k: string): string {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
}

export function stringifyToml(value: unknown): string {
  const root =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : { value };
  const lines: string[] = [];

  function emitTable(obj: Record<string, unknown>, prefix: string[]): void {
    const primitives: Array<[string, unknown]> = [];
    const tables: Array<[string, Record<string, unknown>]> = [];
    const tableArrays: Array<[string, Record<string, unknown>[]]> = [];

    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined || typeof v !== "object") {
        primitives.push([k, v]);
      } else if (Array.isArray(v)) {
        if (v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x))) {
          tableArrays.push([k, v as Record<string, unknown>[]]);
        } else {
          primitives.push([k, v]);
        }
      } else {
        tables.push([k, v as Record<string, unknown>]);
      }
    }

    if (prefix.length > 0 && (primitives.length > 0 || (tables.length === 0 && tableArrays.length === 0))) {
      lines.push(`[${prefix.map(formatTomlKey).join(".")}]`);
    }
    for (const [k, v] of primitives) {
      lines.push(`${formatTomlKey(k)} = ${formatTomlScalar(v)}`);
    }
    if (primitives.length > 0 && (tables.length > 0 || tableArrays.length > 0)) {
      lines.push("");
    }
    for (const [k, sub] of tables) {
      emitTable(sub, [...prefix, k]);
      lines.push("");
    }
    for (const [k, arr] of tableArrays) {
      const path = [...prefix, k].map(formatTomlKey).join(".");
      for (const item of arr) {
        lines.push(`[[${path}]]`);
        for (const [ik, iv] of Object.entries(item)) {
          lines.push(`${formatTomlKey(ik)} = ${formatTomlScalar(iv)}`);
        }
        lines.push("");
      }
    }
  }

  emitTable(root, []);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* ============================================================
   .env 与 QueryString 解析与序列化
   ============================================================ */

export function parseEnv(input: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const raw of input.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eq = body.indexOf("=");
    if (eq <= 0) continue;
    const key = body.slice(0, eq).trim();
    let val = body.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\n/g, "\n");
    } else {
      val = stripInlineComment(val).trim();
    }
    out[key] = parseScalar(val);
  }
  return out;
}

export function stringifyEnv(value: unknown): string {
  const flat = flattenConfig(value);
  return flat
    .map((row) => {
      const key = row.path
        .replace(/^\$\.?/, "")
        .replace(/\[(\d+)\]/g, "_$1")
        .replace(/[^A-Za-z0-9_]+/g, "_")
        .toUpperCase();
      const raw = row.value;
      const needsQuote = /[\s#="'\n]/.test(raw);
      const val = needsQuote ? JSON.stringify(raw) : raw;
      return `${key || "VALUE"}=${val}`;
    })
    .join("\n");
}

export function parseQueryString(input: string): Record<string, unknown> {
  const clean = input.trim().replace(/^\?/, "");
  const params = new URLSearchParams(clean);
  const out: Record<string, unknown> = {};
  for (const [k, v] of params.entries()) {
    const parsed = parseScalar(v);
    if (Object.prototype.hasOwnProperty.call(out, k)) {
      const prev = out[k];
      out[k] = Array.isArray(prev) ? [...prev, parsed] : [prev, parsed];
    } else {
      out[k] = parsed;
    }
  }
  return out;
}

export function stringifyQueryString(value: unknown): string {
  const params = new URLSearchParams();
  for (const row of flattenConfig(value)) {
    const k = row.path.replace(/^\$\.?/, "");
    params.append(k || "value", row.value);
  }
  return params.toString();
}

/* ============================================================
   XML 轻量解析与序列化（纯字符串，零 DOMParser 依赖）
   ============================================================ */

export function parseXml(input: string): Record<string, unknown> {
  const src = input
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  let pos = 0;

  function skipWs() {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  }

  function decodeEntities(s: string): string {
    return s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  }

  function parseNode(): [string, unknown] | null {
    skipWs();
    if (pos >= src.length || src[pos] !== "<" || src[pos + 1] === "/") return null;
    pos++; // '<'
    const tagMatch = /^[A-Za-z_][\w:.-]*/.exec(src.slice(pos));
    if (!tagMatch) throw new Error("无效的 XML 标签名");
    const tag = tagMatch[0];
    pos += tag.length;

    const attrs: Record<string, unknown> = {};
    while (pos < src.length) {
      skipWs();
      if (src.startsWith("/>", pos)) {
        pos += 2;
        return [tag, Object.keys(attrs).length ? attrs : ""];
      }
      if (src[pos] === ">") {
        pos++;
        break;
      }
      const attrMatch = /^([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(src.slice(pos));
      if (!attrMatch) throw new Error(`XML 属性语法错误：${tag}`);
      attrs[`@${attrMatch[1]}`] = decodeEntities(attrMatch[2] ?? attrMatch[3] ?? "");
      pos += attrMatch[0].length;
    }

    const children: Record<string, unknown> = { ...attrs };
    let textBuf = "";

    while (pos < src.length) {
      if (src.startsWith(`</${tag}`, pos)) {
        const endGt = src.indexOf(">", pos);
        pos = endGt >= 0 ? endGt + 1 : src.length;
        break;
      }
      if (src[pos] === "<") {
        if (src[pos + 1] === "/") break;
        const child = parseNode();
        if (!child) break;
        const [ck, cv] = child;
        if (Object.prototype.hasOwnProperty.call(children, ck)) {
          const prev = children[ck];
          children[ck] = Array.isArray(prev) ? [...prev, cv] : [prev, cv];
        } else {
          children[ck] = cv;
        }
      } else {
        const nextLt = src.indexOf("<", pos);
        const chunk = nextLt >= 0 ? src.slice(pos, nextLt) : src.slice(pos);
        textBuf += chunk;
        pos = nextLt >= 0 ? nextLt : src.length;
      }
    }

    const text = decodeEntities(textBuf.trim());
    const hasKeys = Object.keys(children).length > 0;
    if (!hasKeys) return [tag, parseScalar(text)];
    if (text) children["#text"] = parseScalar(text);
    return [tag, children];
  }

  const root = parseNode();
  if (!root) return {};
  return { [root[0]]: root[1] };
}

function escXml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function emitXmlNode(tag: string, val: unknown, indent: number): string {
  const pad = "  ".repeat(indent);
  const safeTag = /^[A-Za-z_][\w:.-]*$/.test(tag) ? tag : "item";
  if (val === null || val === undefined) return `${pad}<${safeTag} />`;
  if (typeof val !== "object") {
    return `${pad}<${safeTag}>${escXml(String(val))}</${safeTag}>`;
  }
  if (Array.isArray(val)) {
    return val.map((item) => emitXmlNode(safeTag, item, indent)).join("\n");
  }
  const obj = val as Record<string, unknown>;
  const attrs: string[] = [];
  const childLines: string[] = [];
  let textVal = "";

  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("@")) {
      attrs.push(`${k.slice(1)}="${escXml(String(v ?? ""))}"`);
    } else if (k === "#text") {
      textVal = escXml(String(v ?? ""));
    } else {
      childLines.push(emitXmlNode(k, v, indent + 1));
    }
  }
  const attrStr = attrs.length ? " " + attrs.join(" ") : "";
  if (!childLines.length) {
    return textVal
      ? `${pad}<${safeTag}${attrStr}>${textVal}</${safeTag}>`
      : `${pad}<${safeTag}${attrStr} />`;
  }
  return `${pad}<${safeTag}${attrStr}>\n${childLines.join("\n")}\n${pad}</${safeTag}>`;
}

export function stringifyXml(value: unknown): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length === 1) {
      const k = keys[0];
      return `<?xml version="1.0" encoding="UTF-8"?>\n${emitXmlNode(k, (value as Record<string, unknown>)[k], 0)}`;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${emitXmlNode("config", value, 0)}`;
}

/* ============================================================
   统一解析、转换与排序入口
   ============================================================ */

export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortKeysDeep((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

export function parseConfig(input: string, format: ConfigFormat): unknown {
  switch (format) {
    case "json":
      return JSON.parse(stripJsonCommentsAndTrailingCommas(input));
    case "yaml":
      return parseYaml(input);
    case "toml":
      return parseToml(input);
    case "env":
      return parseEnv(input);
    case "xml":
      return parseXml(input);
    case "query":
      return parseQueryString(input);
  }
}

export function stringifyConfig(
  value: unknown,
  format: ConfigFormat,
  opts?: { sortKeys?: boolean; compact?: boolean },
): string {
  const data = opts?.sortKeys ? sortKeysDeep(value) : value;
  switch (format) {
    case "json":
      return JSON.stringify(data, null, opts?.compact ? 0 : 2);
    case "yaml":
      return stringifyYaml(data);
    case "toml":
      return stringifyToml(data);
    case "env":
      return stringifyEnv(data);
    case "xml":
      return stringifyXml(data);
    case "query":
      return stringifyQueryString(data);
  }
}

/* ============================================================
   扁平化、JSONPath 查询与跨格式语义 Diff
   ============================================================ */

export interface FlatEntry {
  path: string;
  type: string;
  value: string;
}

export function flattenConfig(value: unknown, prefix = "$"): FlatEntry[] {
  const out: FlatEntry[] = [];
  function walk(node: unknown, path: string): void {
    if (node === null) {
      out.push({ path, type: "null", value: "null" });
      return;
    }
    if (Array.isArray(node)) {
      if (node.length === 0) {
        out.push({ path, type: "array", value: "[]" });
        return;
      }
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`));
      return;
    }
    if (typeof node === "object") {
      const entries = Object.entries(node as Record<string, unknown>);
      if (!entries.length) {
        out.push({ path, type: "object", value: "{}" });
        return;
      }
      for (const [k, v] of entries) {
        const nextPath = /^[A-Za-z0-9_-]+$/.test(k)
          ? path === "$"
            ? `$.${k}`
            : `${path}.${k}`
          : `${path}[${JSON.stringify(k)}]`;
        walk(v, nextPath);
      }
      return;
    }
    out.push({ path, type: typeof node, value: String(node) });
  }
  walk(value, prefix);
  return out;
}

export function queryJsonPath(data: unknown, expr: string): unknown[] {
  const cleaned = expr.trim();
  if (!cleaned || cleaned === "$") return [data];

  // 支持递归下降 $..key
  if (cleaned.startsWith("$..")) {
    const targetKey = cleaned.slice(3).trim();
    const hits: unknown[] = [];
    const scan = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) scan(item);
        return;
      }
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k === targetKey) hits.push(v);
        scan(v);
      }
    };
    scan(data);
    return hits;
  }

  const norm = cleaned.replace(/^\$\.?/, "");
  const tokens: Array<string | number | "*"> = [];
  const re = /([^.[\]]+)|\[(\*|\d+|"[^"]+"|'[^']+')\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(norm)) !== null) {
    if (m[1] !== undefined) {
      tokens.push(m[1]);
    } else if (m[2] !== undefined) {
      const raw = m[2];
      if (raw === "*") tokens.push("*");
      else if (/^\d+$/.test(raw)) tokens.push(Number(raw));
      else tokens.push(raw.slice(1, -1));
    }
  }

  let current: unknown[] = [data];
  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const item of current) {
      if (item === null || item === undefined || typeof item !== "object") continue;
      if (tok === "*") {
        if (Array.isArray(item)) next.push(...item);
        else next.push(...Object.values(item as Record<string, unknown>));
      } else if (typeof tok === "number") {
        if (Array.isArray(item) && tok >= 0 && tok < item.length) next.push(item[tok]);
      } else if (!Array.isArray(item) && Object.prototype.hasOwnProperty.call(item, tok)) {
        next.push((item as Record<string, unknown>)[tok]);
      }
    }
    current = next;
  }
  return current;
}

export interface SemanticDiffItem {
  path: string;
  kind: "added" | "removed" | "changed" | "type_changed";
  before?: string;
  after?: string;
}

function valueType(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

export function semanticDiffConfigs(left: unknown, right: unknown): SemanticDiffItem[] {
  const diffs: SemanticDiffItem[] = [];

  function walk(a: unknown, b: unknown, path: string): void {
    const ta = valueType(a);
    const tb = valueType(b);
    if (ta !== tb) {
      diffs.push({
        path,
        kind: "type_changed",
        before: `${ta}: ${JSON.stringify(a)}`,
        after: `${tb}: ${JSON.stringify(b)}`,
      });
      return;
    }
    if (ta === "array") {
      const arrA = a as unknown[];
      const arrB = b as unknown[];
      const maxLen = Math.max(arrA.length, arrB.length);
      for (let i = 0; i < maxLen; i++) {
        const p = `${path}[${i}]`;
        if (i >= arrA.length) {
          diffs.push({ path: p, kind: "added", after: JSON.stringify(arrB[i]) });
        } else if (i >= arrB.length) {
          diffs.push({ path: p, kind: "removed", before: JSON.stringify(arrA[i]) });
        } else {
          walk(arrA[i], arrB[i], p);
        }
      }
      return;
    }
    if (ta === "object") {
      const objA = a as Record<string, unknown>;
      const objB = b as Record<string, unknown>;
      const keys = Array.from(new Set([...Object.keys(objA), ...Object.keys(objB)])).sort();
      for (const k of keys) {
        const p = path === "$" ? `$.${k}` : `${path}.${k}`;
        const inA = Object.prototype.hasOwnProperty.call(objA, k);
        const inB = Object.prototype.hasOwnProperty.call(objB, k);
        if (!inA && inB) {
          diffs.push({ path: p, kind: "added", after: JSON.stringify(objB[k]) });
        } else if (inA && !inB) {
          diffs.push({ path: p, kind: "removed", before: JSON.stringify(objA[k]) });
        } else {
          walk(objA[k], objB[k], p);
        }
      }
      return;
    }
    if (a !== b) {
      diffs.push({ path, kind: "changed", before: String(a), after: String(b) });
    }
  }

  walk(left, right, "$");
  return diffs;
}

/* ============================================================
   离线敏感密钥体检与一键脱敏
   ============================================================ */

export interface SecretFinding {
  line: number;
  severity: "high" | "medium";
  rule: string;
  snippet: string;
}

const SECRET_RULES: Array<{ name: string; severity: "high" | "medium"; re: RegExp }> = [
  { name: "AWS Access Key", severity: "high", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "GitHub Token", severity: "high", re: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: "API Secret Key (sk-...)", severity: "high", re: /\bsk-(?:live|test|proj-)?[A-Za-z0-9_-]{18,}\b/g },
  { name: "Private Key PEM", severity: "high", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: "JWT Token", severity: "medium", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: "带明文密码的数据库连接串", severity: "high", re: /\b(?:postgres|postgresql|mysql|mongodb|redis):\/\/[^:\s]+:[^@\s]+@[^\s"']+/gi },
  {
    name: "疑似明文密钥字段",
    severity: "medium",
    re: /\b([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_TOKEN|PRIVATE_KEY)[A-Z0-9_]*)\s*[:=]\s*["']?([^\s"',}#]{6,})["']?/gi,
  },
];

export function auditConfigSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  lines.forEach((line, idx) => {
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      const m = rule.re.exec(line);
      if (m) {
        const raw = m[0];
        if (/REDACTED|YOUR_|EXAMPLE|PLACEHOLDER|<.*>/i.test(raw)) continue;
        findings.push({
          line: idx + 1,
          severity: rule.severity,
          rule: rule.name,
          snippet: raw.length > 36 ? `${raw.slice(0, 12)}…${raw.slice(-6)}` : raw,
        });
      }
    }
  });
  return findings;
}

export function redactConfigSecrets(text: string): string {
  let out = text;
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, "***REDACTED_AWS_KEY***");
  out = out.replace(/\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "***REDACTED_GH_TOKEN***");
  out = out.replace(/\bsk-(?:live|test|proj-)?[A-Za-z0-9_-]{18,}\b/g, "***REDACTED_API_KEY***");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "***REDACTED_JWT***");
  out = out.replace(
    /(\b(?:postgres|postgresql|mysql|mongodb|redis):\/\/[^:\s]+:)([^@\s]+)(@[^\s"']+)/gi,
    "$1***REDACTED***$3",
  );
  out = out.replace(
    /(\b[A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_TOKEN|PRIVATE_KEY)[A-Z0-9_]*\s*[:=]\s*["']?)([^\s"',}#]{6,})(["']?)/gi,
    (_all, p1: string, val: string, p3: string) =>
      /REDACTED/i.test(val) ? `${p1}${val}${p3}` : `${p1}***REDACTED***${p3}`,
  );
  return out;
}

export const CONFIG_PRESETS: Array<{ id: string; label: string; format: ConfigFormat; content: string }> = [
  {
    id: "docker-yaml",
    label: "🐳 Docker Compose (YAML)",
    format: "yaml",
    content: `version: "3.9"
services:
  web:
    image: nginx:alpine
    ports:
      - "8080:80"
    restart: always
  api:
    image: node:22-alpine
    environment:
      NODE_ENV: production
      PORT: 3000
      DATABASE_URL: "postgres://admin:SuperSecret99@db:5432/app"
    depends_on:
      - db
`,
  },
  {
    id: "wrangler-toml",
    label: "⚡ Wrangler / Cargo (TOML)",
    format: "toml",
    content: `name = "guandao-worker"
main = "worker/index.js"
compatibility_date = "2026-12-01"

[vars]
ENVIRONMENT = "production"
ENABLE_CACHE = true
MAX_RETRIES = 3

[[d1_databases]]
binding = "DB"
database_name = "guandao-db"
`,
  },
  {
    id: "prod-env",
    label: "🔐 生产环境变量 (.env)",
    format: "env",
    content: `# 应用基础配置
APP_NAME="Guandao OS"
APP_PORT=4321
DEBUG=false
REDIS_URL=redis://default:myPass2026@127.0.0.1:6379
STRIPE_API_KEY=sk-live-99887766554433221100aabbcc
`,
  },
  {
    id: "api-json",
    label: "📦 微服务配置 (JSONC)",
    format: "json",
    content: `{
  // 支持自动剥离 JSONC 注释与尾随逗号
  "service": "aurora-gateway",
  "replicas": 3,
  "tls": { "enabled": true, "minVersion": "1.3" },
  "routes": [
    { "path": "/api/v1", "port": 8081, "timeoutMs": 5000 },
    { "path": "/api/v2", "port": 8082, "timeoutMs": 3000 },
  ],
}`,
  },
];
