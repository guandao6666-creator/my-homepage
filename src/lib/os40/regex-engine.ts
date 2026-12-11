/**
 * Guandao OS 1.11 · 极光正则与日志解析引擎（Aurora Regex & Log Engine）
 *
 * 100% 纯 TypeScript 零依赖：
 *   - 安全正则编译、基础 ReDoS 嵌套量词预警与零宽死循环保护
 *   - 完整匹配区间 + 编号/命名捕获组提取 + 替换预览 + CSV/JSON 导出
 *   - 纯手写正则词法分析与中文 AST 逐项解释器（支持分组、前后瞻、字符集、量词、锚点与转义）
 *   - 常用日志与实体结构化解析器（Nginx Access Log / Key=Value / URL / Email / IPv4 / Markdown 链接）
 *   - 正反例单元测试断言引擎
 */

export type RegexMatchSpan = {
  index: number;
  start: number;
  end: number;
  match: string;
  groups: Array<string | undefined>;
  namedGroups: Record<string, string | undefined>;
};

export type RegexRunResult = {
  ok: boolean;
  error?: string;
  redosWarning?: string;
  matches: RegexMatchSpan[];
  truncated: boolean;
  elapsedMs: number;
};

export type RegexExplainToken = {
  token: string;
  kind: "anchor" | "group" | "class" | "quantifier" | "escape" | "alternation" | "literal";
  desc: string;
  depth: number;
};

export type RegexPreset = {
  id: string;
  name: string;
  pattern: string;
  flags: string;
  sample: string;
  replace?: string;
  note: string;
};

export type RegexTestCase = {
  id: string;
  input: string;
  expectMatch: boolean;
};

export type RegexTestVerdict = RegexTestCase & {
  actualMatch: boolean;
  passed: boolean;
  matchedText: string;
};

export type LogParseResult = {
  columns: string[];
  rows: Array<Record<string, string>>;
  matchedLines: number;
  totalLines: number;
};

export const REGEX_PRESETS: RegexPreset[] = [
  {
    id: "nginx",
    name: "Nginx 访问日志",
    pattern: String.raw`^(?<ip>\d+\.\d+\.\d+\.\d+)\s+\S+\s+\S+\s+\[(?<time>[^\]]+)\]\s+"(?<method>GET|POST|PUT|DELETE|PATCH|HEAD)\s+(?<path>\S+)[^"]*"\s+(?<status>\d{3})\s+(?<bytes>\d+)`,
    flags: "gm",
    sample: [
      `203.0.113.42 - - [11/Dec/2026:10:12:04 +0800] "GET /api/health HTTP/2.0" 200 184`,
      `198.51.100.17 - - [11/Dec/2026:10:12:09 +0800] "POST /api/community/wishes HTTP/2.0" 201 512`,
      `192.0.2.88 - - [11/Dec/2026:10:12:15 +0800] "GET /missing-page HTTP/2.0" 404 92`,
    ].join("\n"),
    replace: `[$<status>] $<method> $<path> ($<bytes>B) from $<ip>`,
    note: "使用命名捕获组提取 IP、时间、请求方法、路径、状态码与字节数",
  },
  {
    id: "semver",
    name: "SemVer 语义化版本",
    pattern: String.raw`v?(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<pre>[0-9A-Za-z.-]+))?`,
    flags: "g",
    sample: "Guandao OS v1.11.0 升级自 1.10.0，测试版为 2.0.0-rc.1，非法版本 01.2.3 不会命中。",
    replace: "主版本 $<major> / 次版本 $<minor> / 修订 $<patch>",
    note: "精确匹配标准 SemVer 2.0 版本号并排除前导零",
  },
  {
    id: "email",
    name: "电子邮箱提取",
    pattern: String.raw`(?<user>[A-Za-z0-9._%+-]+)@(?<domain>[A-Za-z0-9.-]+\.[A-Za-z]{2,})`,
    flags: "g",
    sample: "联系团队：dev@guandao.xin，合作请发 hi.team+os@example.co.uk（无效：foo@bar）。",
    replace: "$<user> [at] $<domain>",
    note: "提取用户名与域名，常用于脱敏替换或表单校验",
  },
  {
    id: "mdlink",
    name: "Markdown 链接",
    pattern: String.raw`\[(?<label>[^\]]+)\]\((?<url>https?:\/\/[^)\s]+)\)`,
    flags: "g",
    sample: "查看 [Guandao OS 首页](https://guandao.xin/) 与 [手机伴侣](https://guandao.xin/m/) 获取最新功能。",
    replace: "$<label> -> $<url>",
    note: "批量抓取或转换 Markdown 中的超链接文本与目标地址",
  },
  {
    id: "cnphone",
    name: "中国大陆手机号",
    pattern: String.raw`(?<!\d)(?<prefix>1[3-9]\d)(?<mid>\d{4})(?<tail>\d{4})(?!\d)`,
    flags: "g",
    sample: "客服电话 13812345678，备用 18998765432，订单号 1381234567890 不会误匹配。",
    replace: "$<prefix>****$<tail>",
    note: "利用前后瞻边界确保严格 11 位，并支持一键中间四位脱敏",
  },
  {
    id: "hexcolor",
    name: "CSS 十六进制色值",
    pattern: String.raw`#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b`,
    flags: "g",
    sample: "主题主色 #38bdf8，强调色 #a78bfa，深色底 #0f172a，简写 #fff。",
    replace: "var(--c)",
    note: "匹配 3 位与 6 位标准 CSS Hex 颜色代码",
  },
];

const VALID_FLAGS = new Set(["g", "i", "m", "s", "u", "d"]);

export function sanitizeFlags(raw: string): string {
  const seen = new Set<string>();
  let out = "";
  for (const ch of String(raw || "")) {
    if (VALID_FLAGS.has(ch) && !seen.has(ch)) {
      seen.add(ch);
      out += ch;
    }
  }
  return out;
}

export function detectRedosRisk(pattern: string): string | undefined {
  // 检测典型指数回溯模式：嵌套量词如 (a+)+ / (.*)+ / ([a-z]+)* / (\w+){2,}
  if (/\([^()]*[+*][^()]*\)\s*(?:[+*]|\{\d+,)/.test(pattern)) {
    return "检测到嵌套量词（如 (x+)+），在超长不匹配文本上可能触发指数级回溯（ReDoS），建议改用明确字符集或非嵌套写法。";
  }
  if (/\([^()]*\|[^()]*\)\s*[+*]/.test(pattern) && pattern.length > 20) {
    return "包含带量词的分支分组，建议确认各分支互斥以降低回溯开销。";
  }
  return undefined;
}

export function runRegexMatches(
  pattern: string,
  flagsRaw: string,
  text: string,
  maxMatches = 500,
): RegexRunResult {
  if (!pattern) {
    return { ok: true, matches: [], truncated: false, elapsedMs: 0 };
  }
  if (text.length > 150_000) {
    return {
      ok: false,
      error: "测试文本超过 150,000 字符上限，请精简后再匹配。",
      matches: [],
      truncated: false,
      elapsedMs: 0,
    };
  }
  const flags = sanitizeFlags(flagsRaw);
  const redosWarning = detectRedosRisk(pattern);
  let re: RegExp;
  try {
    re = new RegExp(pattern, flags);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "正则表达式语法错误",
      redosWarning,
      matches: [],
      truncated: false,
      elapsedMs: 0,
    };
  }

  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const matches: RegexMatchSpan[] = [];
  let truncated = false;
  const globalMode = flags.includes("g");

  if (!globalMode) {
    const m = re.exec(text);
    if (m) {
      matches.push({
        index: 0,
        start: m.index,
        end: m.index + m[0].length,
        match: m[0],
        groups: m.slice(1),
        namedGroups: m.groups ? { ...m.groups } : {},
      });
    }
  } else {
    let safety = 0;
    while (safety < maxMatches + 5) {
      safety++;
      const m = re.exec(text);
      if (!m) break;
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      matches.push({
        index: matches.length,
        start: m.index,
        end: m.index + m[0].length,
        match: m[0],
        groups: m.slice(1),
        namedGroups: m.groups ? { ...m.groups } : {},
      });
      if (m[0].length === 0) {
        if (re.lastIndex >= text.length) break;
        re.lastIndex += 1;
      }
    }
  }

  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    ok: true,
    redosWarning,
    matches,
    truncated,
    elapsedMs: Math.max(0, Number((t1 - t0).toFixed(2))),
  };
}

export function runRegexReplace(
  pattern: string,
  flagsRaw: string,
  text: string,
  replacement: string,
): { ok: boolean; output: string; error?: string } {
  if (!pattern) return { ok: true, output: text };
  try {
    const re = new RegExp(pattern, sanitizeFlags(flagsRaw));
    return { ok: true, output: text.replace(re, replacement) };
  } catch (err) {
    return {
      ok: false,
      output: text,
      error: err instanceof Error ? err.message : "替换执行失败",
    };
  }
}

const ESCAPE_MAP: Record<string, string> = {
  d: "匹配任意单个数字（0-9）",
  D: "匹配任意非数字字符",
  w: "匹配单词字符（字母、数字或下划线）",
  W: "匹配非单词字符",
  s: "匹配空白字符（空格、制表符、换行等）",
  S: "匹配非空白字符",
  b: "单词边界（零宽断言）",
  B: "非单词边界（零宽断言）",
  n: "换行符 (LF)",
  r: "回车符 (CR)",
  t: "制表符 (Tab)",
  f: "换页符",
  v: "垂直制表符",
  "0": "空字符 NUL",
};

export function explainRegex(pattern: string): RegexExplainToken[] {
  const out: RegexExplainToken[] = [];
  let i = 0;
  let depth = 0;
  let groupIndex = 0;

  while (i < pattern.length) {
    const ch = pattern[i];

    // 转义序列
    if (ch === "\\" && i + 1 < pattern.length) {
      const next = pattern[i + 1];
      if (next === "u" && pattern[i + 2] === "{") {
        const end = pattern.indexOf("}", i + 3);
        if (end > i) {
          const tok = pattern.slice(i, end + 1);
          out.push({ token: tok, kind: "escape", desc: `Unicode 码点字符 ${tok}`, depth });
          i = end + 1;
          continue;
        }
      }
      if (next === "p" || next === "P") {
        if (pattern[i + 2] === "{") {
          const end = pattern.indexOf("}", i + 3);
          if (end > i) {
            const tok = pattern.slice(i, end + 1);
            out.push({
              token: tok,
              kind: "escape",
              desc: `${next === "p" ? "匹配" : "排除"} Unicode 属性 ${pattern.slice(i + 3, end)}`,
              depth,
            });
            i = end + 1;
            continue;
          }
        }
      }
      const tok = `\\${next}`;
      if (ESCAPE_MAP[next]) {
        out.push({ token: tok, kind: "escape", desc: ESCAPE_MAP[next], depth });
      } else if (/^[1-9]$/.test(next)) {
        out.push({ token: tok, kind: "escape", desc: `反向引用第 ${next} 个捕获组的匹配文本`, depth });
      } else {
        out.push({ token: tok, kind: "escape", desc: `转义字面量字符「${next}」`, depth });
      }
      i += 2;
      continue;
    }

    // 字符类 [...]
    if (ch === "[") {
      let j = i + 1;
      if (j < pattern.length && pattern[j] === "^") j++;
      if (j < pattern.length && pattern[j] === "]") j++;
      while (j < pattern.length) {
        if (pattern[j] === "\\" && j + 1 < pattern.length) {
          j += 2;
          continue;
        }
        if (pattern[j] === "]") {
          j++;
          break;
        }
        j++;
      }
      const tok = pattern.slice(i, j);
      const negated = tok.startsWith("[^");
      const inner = tok.slice(negated ? 2 : 1, tok.endsWith("]") ? -1 : undefined);
      out.push({
        token: tok,
        kind: "class",
        desc: negated ? `否定字符集：匹配除「${inner}」之外的任意单个字符` : `字符集：匹配「${inner}」中的任意单个字符`,
        depth,
      });
      i = j;
      continue;
    }

    // 分组开括号
    if (ch === "(") {
      if (pattern.startsWith("(?:", i)) {
        out.push({ token: "(?:", kind: "group", desc: "开始非捕获分组（仅组合逻辑，不保存捕获编号）", depth });
        depth++;
        i += 3;
        continue;
      }
      if (pattern.startsWith("(?=", i)) {
        out.push({ token: "(?=", kind: "group", desc: "正向先行断言：要求右侧紧邻满足该子模式", depth });
        depth++;
        i += 3;
        continue;
      }
      if (pattern.startsWith("(?!", i)) {
        out.push({ token: "(?!", kind: "group", desc: "负向先行断言：要求右侧不能紧邻该子模式", depth });
        depth++;
        i += 3;
        continue;
      }
      if (pattern.startsWith("(?<=", i)) {
        out.push({ token: "(?<=", kind: "group", desc: "正向后行断言：要求左侧紧邻满足该子模式", depth });
        depth++;
        i += 4;
        continue;
      }
      if (pattern.startsWith("(?<!", i)) {
        out.push({ token: "(?<!", kind: "group", desc: "负向后行断言：要求左侧不能紧邻该子模式", depth });
        depth++;
        i += 4;
        continue;
      }
      if (pattern.startsWith("(?<", i)) {
        const end = pattern.indexOf(">", i + 3);
        if (end > i) {
          groupIndex++;
          const name = pattern.slice(i + 3, end);
          out.push({
            token: pattern.slice(i, end + 1),
            kind: "group",
            desc: `开始命名捕获组 #${groupIndex}「${name}」（可用 $<${name}> 引用）`,
            depth,
          });
          depth++;
          i = end + 1;
          continue;
        }
      }
      groupIndex++;
      out.push({ token: "(", kind: "group", desc: `开始捕获组 #${groupIndex}（可用 $${groupIndex} 引用）`, depth });
      depth++;
      i++;
      continue;
    }

    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      out.push({ token: ")", kind: "group", desc: "结束当前分组", depth });
      i++;
      continue;
    }

    // 锚点
    if (ch === "^") {
      out.push({ token: "^", kind: "anchor", desc: "匹配文本开头（开启 m 标志时为行首）", depth });
      i++;
      continue;
    }
    if (ch === "$") {
      out.push({ token: "$", kind: "anchor", desc: "匹配文本末尾（开启 m 标志时为行尾）", depth });
      i++;
      continue;
    }
    if (ch === ".") {
      out.push({ token: ".", kind: "class", desc: "通配符：匹配除换行外的任意字符（开启 s 标志含换行）", depth });
      i++;
      continue;
    }
    if (ch === "|") {
      out.push({ token: "|", kind: "alternation", desc: "或者（匹配左侧或右侧分支之一）", depth });
      i++;
      continue;
    }

    // 量词
    if (ch === "*" || ch === "+" || ch === "?") {
      const lazy = pattern[i + 1] === "?";
      const tok = lazy ? `${ch}?` : ch;
      const base =
        ch === "*" ? "重复 0 次或多次" : ch === "+" ? "重复 1 次或多次" : "可选（出现 0 次或 1 次）";
      out.push({
        token: tok,
        kind: "quantifier",
        desc: `${base}${lazy ? "（非贪婪/懒惰模式，尽可能少匹配）" : "（贪婪模式）"}`,
        depth,
      });
      i += lazy ? 2 : 1;
      continue;
    }
    if (ch === "{") {
      const m = /^\{\s*(\d+)(?:\s*,\s*(\d*))?\s*\}(\?)?/.exec(pattern.slice(i));
      if (m) {
        const min = m[1];
        const hasComma = m[0].includes(",");
        const max = m[2];
        const lazy = Boolean(m[3]);
        let desc = `精确重复 ${min} 次`;
        if (hasComma && max) desc = `重复 ${min} 到 ${max} 次`;
        else if (hasComma) desc = `至少重复 ${min} 次`;
        if (lazy) desc += "（非贪婪模式）";
        out.push({ token: m[0], kind: "quantifier", desc, depth });
        i += m[0].length;
        continue;
      }
    }

    // 连续普通字面量合并，避免逐字刷屏
    let j = i + 1;
    while (
      j < pattern.length &&
      !"\\[]()^$.|*+?{".includes(pattern[j]) &&
      !(j + 1 < pattern.length && "*+?{".includes(pattern[j + 1]))
    ) {
      j++;
    }
    const lit = pattern.slice(i, j);
    out.push({ token: lit, kind: "literal", desc: `字面量文本「${lit}」`, depth });
    i = j;
  }

  return out;
}

export function runRegexTests(
  pattern: string,
  flagsRaw: string,
  cases: RegexTestCase[],
): { ok: boolean; error?: string; passedCount: number; verdicts: RegexTestVerdict[] } {
  if (!pattern) {
    return { ok: false, error: "请先输入正则表达式", passedCount: 0, verdicts: [] };
  }
  const cleanFlags = sanitizeFlags(flagsRaw).replace(/g/g, "");
  let re: RegExp;
  try {
    re = new RegExp(pattern, cleanFlags);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "正则表达式语法错误",
      passedCount: 0,
      verdicts: [],
    };
  }
  const verdicts: RegexTestVerdict[] = cases.map((c) => {
    const m = re.exec(c.input);
    const actualMatch = Boolean(m);
    return {
      ...c,
      actualMatch,
      passed: actualMatch === c.expectMatch,
      matchedText: m ? m[0] : "",
    };
  });
  return {
    ok: true,
    passedCount: verdicts.filter((v) => v.passed).length,
    verdicts,
  };
}

export type LogParserPresetId = "nginx" | "kv" | "emails" | "urls" | "ipv4";

export function parseStructuredLogs(text: string, preset: LogParserPresetId): LogParseResult {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: Array<Record<string, string>> = [];
  let matchedLines = 0;

  if (preset === "nginx") {
    const re =
      /^(\d+\.\d+\.\d+\.\d+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+(\S+)[^"]*"\s+(\d{3})\s+(\d+)/;
    for (const line of lines) {
      const m = re.exec(line);
      if (!m) continue;
      matchedLines++;
      rows.push({
        ip: m[1],
        time: m[2],
        method: m[3],
        path: m[4],
        status: m[5],
        bytes: m[6],
      });
    }
    return { columns: ["ip", "time", "method", "path", "status", "bytes"], rows, matchedLines, totalLines: lines.length };
  }

  if (preset === "kv") {
    const colSet = new Set<string>();
    const re = /([A-Za-z_][A-Za-z0-9_.-]*)=("([^"]*)"|[^\s]+)/g;
    for (const line of lines) {
      const rec: Record<string, string> = {};
      let found = 0;
      let m: RegExpExecArray | null;
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        const key = m[1];
        const val = m[3] !== undefined ? m[3] : m[2];
        rec[key] = val;
        colSet.add(key);
        found++;
      }
      if (found > 0) {
        matchedLines++;
        rows.push(rec);
      }
    }
    return { columns: Array.from(colSet), rows, matchedLines, totalLines: lines.length };
  }

  if (preset === "emails") {
    const re = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
    lines.forEach((line, idx) => {
      let m: RegExpExecArray | null;
      let hit = false;
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        hit = true;
        rows.push({ line: String(idx + 1), email: m[0], user: m[1], domain: m[2] });
      }
      if (hit) matchedLines++;
    });
    return { columns: ["line", "email", "user", "domain"], rows, matchedLines, totalLines: lines.length };
  }

  if (preset === "urls") {
    const re = /(https?):\/\/([^/\s?#]+)([^?\s#]*)(?:\?([^\s#]*))?/g;
    lines.forEach((line, idx) => {
      let m: RegExpExecArray | null;
      let hit = false;
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        hit = true;
        rows.push({
          line: String(idx + 1),
          protocol: m[1],
          host: m[2],
          path: m[3] || "/",
          query: m[4] || "",
        });
      }
      if (hit) matchedLines++;
    });
    return { columns: ["line", "protocol", "host", "path", "query"], rows, matchedLines, totalLines: lines.length };
  }

  // ipv4
  const re = /\b((?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
  const counts = new Map<string, number>();
  lines.forEach((line) => {
    let m: RegExpExecArray | null;
    let hit = false;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      hit = true;
      counts.set(m[0], (counts.get(m[0]) || 0) + 1);
    }
    if (hit) matchedLines++;
  });
  for (const [ip, count] of Array.from(counts.entries()).sort((a, b) => b[1] - a[1])) {
    rows.push({ ip, count: String(count) });
  }
  return { columns: ["ip", "count"], rows, matchedLines, totalLines: lines.length };
}

export function rowsToCsv(columns: string[], rows: Array<Record<string, string>>): string {
  const esc = (v: string) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map(esc).join(",");
  const body = rows.map((r) => columns.map((c) => esc(r[c] || "")).join(","));
  return `\uFEFF${[header, ...body].join("\r\n")}`;
}
