/**
 * Guandao OS 1.10 · Aurora Shot & Code Card Studio 核心引擎
 *
 * 纯 TypeScript 零依赖，可独立单测：
 * - 多语言代码词法高亮器（TS/JS, Python, Rust/Go, SQL, CSS, Bash, JSON）
 * - 6 套代码卡片极光主题与高亮行区间解析
 * - 真实像素块均值马赛克隐私打码算法（直接操作 RGBA Uint8ClampedArray）
 * - 长图拼接与 2×2 / 3×3 宫格拼图自适应排版引擎
 */

export type CodeLang = "ts" | "python" | "rust" | "sql" | "css" | "bash" | "json";

export type TokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "type"
  | "fn"
  | "operator";

export interface CodeToken {
  kind: TokenKind;
  text: string;
}

export interface CodeCardTheme {
  id: string;
  name: string;
  bgStart: string;
  bgMid: string;
  bgEnd: string;
  windowBg: string;
  windowBorder: string;
  titleFg: string;
  lineNumFg: string;
  highlightBg: string;
  colors: Record<TokenKind, string>;
}

export const CODE_CARD_THEMES: CodeCardTheme[] = [
  {
    id: "aurora",
    name: "极光夜幕",
    bgStart: "#0ea5e9",
    bgMid: "#6366f1",
    bgEnd: "#0f172a",
    windowBg: "rgba(15, 23, 42, 0.9)",
    windowBorder: "rgba(148, 163, 184, 0.28)",
    titleFg: "#cbd5e1",
    lineNumFg: "#64748b",
    highlightBg: "rgba(56, 189, 248, 0.16)",
    colors: {
      plain: "#e2e8f0",
      keyword: "#38bdf8",
      string: "#34d399",
      comment: "#64748b",
      number: "#fbbf24",
      type: "#c084fc",
      fn: "#60a5fa",
      operator: "#f472b6",
    },
  },
  {
    id: "sunset",
    name: "日落琥珀",
    bgStart: "#f97316",
    bgMid: "#ec4899",
    bgEnd: "#3b0764",
    windowBg: "rgba(24, 16, 30, 0.9)",
    windowBorder: "rgba(251, 146, 60, 0.3)",
    titleFg: "#fed7aa",
    lineNumFg: "#8b6d8f",
    highlightBg: "rgba(251, 146, 60, 0.18)",
    colors: {
      plain: "#f8fafc",
      keyword: "#fb923c",
      string: "#fde047",
      comment: "#94849b",
      number: "#f472b6",
      type: "#38bdf8",
      fn: "#c084fc",
      operator: "#fda4af",
    },
  },
  {
    id: "emerald",
    name: "翡翠深林",
    bgStart: "#10b981",
    bgMid: "#0d9488",
    bgEnd: "#042f2e",
    windowBg: "rgba(6, 28, 30, 0.92)",
    windowBorder: "rgba(52, 211, 153, 0.28)",
    titleFg: "#a7f3d0",
    lineNumFg: "#5c807c",
    highlightBg: "rgba(16, 185, 129, 0.18)",
    colors: {
      plain: "#ecfdf5",
      keyword: "#34d399",
      string: "#fde68a",
      comment: "#648b84",
      number: "#67e8f9",
      type: "#a5b4fc",
      fn: "#5eead4",
      operator: "#fb7185",
    },
  },
  {
    id: "midnight",
    name: "深空星夜",
    bgStart: "#312e81",
    bgMid: "#1e1b4b",
    bgEnd: "#020617",
    windowBg: "rgba(10, 15, 34, 0.92)",
    windowBorder: "rgba(129, 140, 248, 0.28)",
    titleFg: "#c7d2fe",
    lineNumFg: "#5b6491",
    highlightBg: "rgba(129, 140, 248, 0.2)",
    colors: {
      plain: "#e2e8f0",
      keyword: "#818cf8",
      string: "#6ee7b7",
      comment: "#64748b",
      number: "#fcd34d",
      type: "#f0abfc",
      fn: "#38bdf8",
      operator: "#fb7185",
    },
  },
  {
    id: "nord",
    name: "北欧霜蓝",
    bgStart: "#5e81ac",
    bgMid: "#434c5e",
    bgEnd: "#2e3440",
    windowBg: "rgba(46, 52, 64, 0.94)",
    windowBorder: "rgba(136, 192, 208, 0.3)",
    titleFg: "#d8dee9",
    lineNumFg: "#7b88a1",
    highlightBg: "rgba(136, 192, 208, 0.16)",
    colors: {
      plain: "#eceff4",
      keyword: "#81a1c1",
      string: "#a3be8c",
      comment: "#7b88a1",
      number: "#b48ead",
      type: "#8fbcbb",
      fn: "#88c0d0",
      operator: "#ebcb8b",
    },
  },
  {
    id: "paper",
    name: "出版宣纸",
    bgStart: "#e2e8f0",
    bgMid: "#cbd5e1",
    bgEnd: "#94a3b8",
    windowBg: "rgba(255, 255, 255, 0.96)",
    windowBorder: "rgba(15, 23, 42, 0.14)",
    titleFg: "#334155",
    lineNumFg: "#94a3b8",
    highlightBg: "rgba(14, 165, 233, 0.12)",
    colors: {
      plain: "#1e293b",
      keyword: "#0284c7",
      string: "#059669",
      comment: "#94a3b8",
      number: "#d97706",
      type: "#7c3aed",
      fn: "#2563eb",
      operator: "#e11d48",
    },
  },
];

const KEYWORDS: Record<CodeLang, Set<string>> = {
  ts: new Set([
    "import", "export", "from", "const", "let", "var", "function", "return", "if", "else",
    "for", "while", "switch", "case", "break", "continue", "async", "await", "try", "catch",
    "finally", "throw", "new", "class", "extends", "implements", "interface", "type", "enum",
    "public", "private", "readonly", "as", "in", "of", "typeof", "keyof", "true", "false", "null", "undefined",
  ]),
  python: new Set([
    "def", "class", "return", "if", "elif", "else", "for", "while", "in", "not", "and", "or",
    "import", "from", "as", "with", "try", "except", "finally", "raise", "async", "await",
    "lambda", "yield", "pass", "break", "continue", "True", "False", "None", "self",
  ]),
  rust: new Set([
    "fn", "let", "mut", "pub", "struct", "enum", "impl", "trait", "for", "in", "while", "loop",
    "if", "else", "match", "return", "use", "mod", "crate", "async", "await", "where", "type",
    "const", "static", "ref", "move", "true", "false", "Some", "None", "Ok", "Err",
    "func", "package", "go", "defer", "chan", "select", "range", "var", "interface", "map",
  ]),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "JOIN", "INNER", "LEFT", "RIGHT", "ON", "GROUP", "BY", "HAVING",
    "ORDER", "ASC", "DESC", "LIMIT", "OFFSET", "INSERT", "INTO", "VALUES", "UPDATE", "SET",
    "DELETE", "CREATE", "TABLE", "INDEX", "PRIMARY", "KEY", "NOT", "NULL", "AND", "OR", "AS",
    "DISTINCT", "CASE", "WHEN", "THEN", "ELSE", "END", "COUNT", "SUM", "AVG", "MIN", "MAX",
  ]),
  css: new Set([
    "display", "flex", "grid", "position", "color", "background", "border", "padding", "margin",
    "backdrop-filter", "transform", "transition", "var", "calc", "rgba", "linear-gradient",
    "important", "from", "to", "media", "keyframes", "root",
  ]),
  bash: new Set([
    "if", "then", "else", "fi", "for", "do", "done", "while", "case", "esac", "function",
    "export", "local", "echo", "printf", "cd", "ls", "grep", "awk", "sed", "curl", "git", "npm", "wrangler",
  ]),
  json: new Set(["true", "false", "null"]),
};

export function tokenizeCodeLine(line: string, lang: CodeLang): CodeToken[] {
  const out: CodeToken[] = [];
  const kws = KEYWORDS[lang];
  let i = 0;
  const n = line.length;

  const push = (kind: TokenKind, text: string) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ kind, text });
  };

  while (i < n) {
    const ch = line[i];
    const next = line[i + 1] || "";

    // Line comments
    if (
      ((lang === "ts" || lang === "rust" || lang === "css") && ch === "/" && next === "/") ||
      ((lang === "python" || lang === "bash") && ch === "#") ||
      (lang === "sql" && ch === "-" && next === "-")
    ) {
      push("comment", line.slice(i));
      break;
    }

    // Block comment on single line
    if ((lang === "ts" || lang === "rust" || lang === "css") && ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end >= 0) {
        push("comment", line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
      push("comment", line.slice(i));
      break;
    }

    // Strings
    if (ch === '"' || ch === "'" || (ch === "`" && lang === "ts")) {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (line[j] === "\\" && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      push("string", line.slice(i, j));
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._]/.test(line[j])) j++;
      push("number", line.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers / keywords / types / functions
    if (/[A-Za-z_@$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$-]/.test(line[j])) {
        if (line[j] === "-" && lang !== "css") break;
        j++;
      }
      const word = line.slice(i, j);
      const checkWord = lang === "sql" ? word.toUpperCase() : word;
      if (kws.has(checkWord)) {
        push("keyword", word);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && lang !== "sql") {
        push("type", word);
      } else if (line[j] === "(") {
        push("fn", word);
      } else {
        push("plain", word);
      }
      i = j;
      continue;
    }

    // Operators
    if (/[=<>!+\-*/%&|^~?:]/.test(ch)) {
      push("operator", ch);
      i++;
      continue;
    }

    push("plain", ch);
    i++;
  }

  return out;
}

export function tokenizeCode(code: string, lang: CodeLang): CodeToken[][] {
  return code.replace(/\r\n/g, "\n").split("\n").map((line) => tokenizeCodeLine(line, lang));
}

export function parseLineSpec(spec: string): Set<number> {
  const result = new Set<number>();
  const parts = spec.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
  for (const p of parts) {
    const m = /^(\d+)-(\d+)$/.exec(p);
    if (m) {
      const a = Math.min(Number(m[1]), Number(m[2]));
      const b = Math.min(500, Math.max(Number(m[1]), Number(m[2])));
      for (let k = Math.max(1, a); k <= b; k++) result.add(k);
    } else if (/^\d+$/.test(p)) {
      const v = Number(p);
      if (v >= 1 && v <= 500) result.add(v);
    }
  }
  return result;
}

export function classifyDiffLine(line: string): "add" | "del" | null {
  if (line.startsWith("+") && !line.startsWith("+++")) return "add";
  if (line.startsWith("-") && !line.startsWith("---")) return "del";
  return null;
}

/**
 * 真实像素块均值马赛克打码：直接在 RGBA 字节数组上对目标矩形做 blockSize×blockSize 平均化，
 * 不可逆清除敏感文本与人脸细节。
 */
export function pixelateRegion(
  data: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  blockSize = 12,
): void {
  const x0 = Math.max(0, Math.floor(Math.min(rx, rx + rw)));
  const y0 = Math.max(0, Math.floor(Math.min(ry, ry + rh)));
  const x1 = Math.min(imgWidth, Math.ceil(Math.max(rx, rx + rw)));
  const y1 = Math.min(imgHeight, Math.ceil(Math.max(ry, ry + rh)));
  const step = Math.max(2, Math.min(64, Math.floor(blockSize)));

  for (let by = y0; by < y1; by += step) {
    for (let bx = x0; bx < x1; bx += step) {
      const ex = Math.min(x1, bx + step);
      const ey = Math.min(y1, by + step);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let py = by; py < ey; py++) {
        for (let px = bx; px < ex; px++) {
          const idx = (py * imgWidth + px) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          a += data[idx + 3];
          count++;
        }
      }
      if (!count) continue;
      const mr = Math.round(r / count);
      const mg = Math.round(g / count);
      const mb = Math.round(b / count);
      const ma = Math.round(a / count);
      for (let py = by; py < ey; py++) {
        for (let px = bx; px < ex; px++) {
          const idx = (py * imgWidth + px) * 4;
          data[idx] = mr;
          data[idx + 1] = mg;
          data[idx + 2] = mb;
          data[idx + 3] = ma;
        }
      }
    }
  }
}

export type StitchMode = "vertical" | "horizontal" | "grid2" | "grid3";

export interface StitchInput {
  width: number;
  height: number;
}

export interface StitchRect {
  index: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface StitchLayout {
  canvasWidth: number;
  canvasHeight: number;
  rects: StitchRect[];
}

export function computeStitchLayout(
  items: StitchInput[],
  mode: StitchMode,
  opts: { gap?: number; padding?: number; targetWidth?: number; targetHeight?: number } = {},
): StitchLayout {
  const gap = Math.max(0, Math.min(80, Math.round(opts.gap ?? 12)));
  const padding = Math.max(0, Math.min(100, Math.round(opts.padding ?? 20)));
  if (!items.length) {
    return { canvasWidth: 800, canvasHeight: 450, rects: [] };
  }

  if (mode === "vertical") {
    const targetW = Math.max(
      320,
      Math.min(2400, Math.round(opts.targetWidth ?? Math.max(...items.map((i) => i.width)))),
    );
    const rects: StitchRect[] = [];
    let y = padding;
    items.forEach((it, idx) => {
      const scale = targetW / Math.max(1, it.width);
      const dh = Math.max(1, Math.round(it.height * scale));
      rects.push({ index: idx, dx: padding, dy: y, dw: targetW, dh });
      y += dh + (idx < items.length - 1 ? gap : 0);
    });
    return {
      canvasWidth: targetW + padding * 2,
      canvasHeight: y + padding,
      rects,
    };
  }

  if (mode === "horizontal") {
    const targetH = Math.max(
      240,
      Math.min(2000, Math.round(opts.targetHeight ?? Math.max(...items.map((i) => i.height)))),
    );
    const rects: StitchRect[] = [];
    let x = padding;
    items.forEach((it, idx) => {
      const scale = targetH / Math.max(1, it.height);
      const dw = Math.max(1, Math.round(it.width * scale));
      rects.push({ index: idx, dx: x, dy: padding, dw, dh: targetH });
      x += dw + (idx < items.length - 1 ? gap : 0);
    });
    return {
      canvasWidth: x + padding,
      canvasHeight: targetH + padding * 2,
      rects,
    };
  }

  // Grid 2 or Grid 3
  const cols = mode === "grid3" ? 3 : 2;
  const rows = Math.ceil(items.length / cols);
  const cellW = Math.max(240, Math.min(900, Math.round((opts.targetWidth ?? 1200) / cols)));
  const cellH = Math.round(cellW * 0.72);
  const rects: StitchRect[] = [];
  items.forEach((it, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const bx = padding + c * (cellW + gap);
    const by = padding + r * (cellH + gap);
    // Contain inside cell while preserving aspect ratio
    const scale = Math.min(cellW / Math.max(1, it.width), cellH / Math.max(1, it.height));
    const dw = Math.max(1, Math.round(it.width * scale));
    const dh = Math.max(1, Math.round(it.height * scale));
    const dx = bx + Math.round((cellW - dw) / 2);
    const dy = by + Math.round((cellH - dh) / 2);
    rects.push({ index: idx, dx, dy, dw, dh });
  });
  return {
    canvasWidth: padding * 2 + cols * cellW + (cols - 1) * gap,
    canvasHeight: padding * 2 + rows * cellH + (rows - 1) * gap,
    rects,
  };
}
