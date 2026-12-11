/**
 * Guandao OS 1.12 · 极光文献引用、表格与排版清洗工坊（Aurora Citation & Prose Studio）纯逻辑引擎
 *
 * 100% 离线零依赖：
 *   - BibTeX 解析器 + 5 大国际/国内学术引文格式生成器（GB/T 7714-2015 / APA 7th / IEEE / MLA 9th / Chicago）+ BibTeX / RIS 导出
 *   - 可视化表格编译器：支持 Markdown / CSV / TSV 自动导入，输出 CJK 宽字符对齐的 GFM Markdown、LaTeX booktabs 与 Unicode 终端框线表
 *   - 中英文排版与文本清洗引擎：盘古之白（保护代码块与 URL）、标点规范化、零宽隐形字符检测清理、阅读时长与高频词统计
 */

export type CitationKind = "article" | "inproceedings" | "book" | "phdthesis" | "misc";
export type CitationStyle = "gbt7714" | "apa7" | "ieee" | "mla9" | "chicago";

export interface CitationEntry {
  key: string;
  kind: CitationKind;
  authors: string[];
  title: string;
  venue: string; // journal / booktitle / publisher / school
  year: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  url?: string;
  city?: string;
}

export const CITATION_STYLES: Record<CitationStyle, { label: string; desc: string }> = {
  gbt7714: { label: "GB/T 7714-2015", desc: "中国国家标准顺序编码制" },
  apa7: { label: "APA 7th", desc: "心理学 / 社科 / 通用英文论文" },
  ieee: { label: "IEEE", desc: "计算机 / 电子工程顶会期刊" },
  mla9: { label: "MLA 9th", desc: "人文与文学研究" },
  chicago: { label: "Chicago 17th", desc: "历史 / 商业出版" },
};

function splitAuthors(raw: string): string[] {
  return raw
    .split(/\s+and\s+|；|;/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isCjkText(s: string): boolean {
  return /[\u4e00-\u9fff]/.test(s);
}

function formatAuthorApa(name: string): string {
  if (isCjkText(name)) return name;
  if (name.includes(",")) {
    const [last, rest] = name.split(",").map((s) => s.trim());
    const initials = (rest || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => `${p[0].toUpperCase()}.`)
      .join(" ");
    return initials ? `${last}, ${initials}` : last;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name;
  const last = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");
  return `${last}, ${initials}`;
}

function formatAuthorIeee(name: string): string {
  if (isCjkText(name)) return name;
  if (name.includes(",")) {
    const [last, rest] = name.split(",").map((s) => s.trim());
    const initials = (rest || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => `${p[0].toUpperCase()}.`)
      .join(" ");
    return initials ? `${initials} ${last}` : last;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name;
  const last = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");
  return `${initials} ${last}`;
}

function formatAuthorGbt(name: string): string {
  if (isCjkText(name)) return name;
  if (name.includes(",")) {
    const [last, rest] = name.split(",").map((s) => s.trim());
    const initials = (rest || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase())
      .join(" ");
    return initials ? `${last.toUpperCase()} ${initials}` : last.toUpperCase();
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.toUpperCase();
  const last = parts[parts.length - 1].toUpperCase();
  const initials = parts
    .slice(0, -1)
    .map((p) => p[0].toUpperCase())
    .join(" ");
  return `${last} ${initials}`;
}

export function parseBibtex(raw: string): CitationEntry[] {
  const entries: CitationEntry[] = [];
  const src = raw.trim();
  let i = 0;

  while (i < src.length) {
    const at = src.indexOf("@", i);
    if (at < 0) break;
    const headMatch = /^@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/.exec(src.slice(at));
    if (!headMatch) {
      i = at + 1;
      continue;
    }
    const rawKind = headMatch[1].toLowerCase();
    const kind: CitationKind =
      rawKind === "article" ||
      rawKind === "inproceedings" ||
      rawKind === "book" ||
      rawKind === "phdthesis" ||
      rawKind === "misc"
        ? rawKind
        : rawKind === "conference"
          ? "inproceedings"
          : rawKind === "mastersthesis"
            ? "phdthesis"
            : "misc";
    const key = headMatch[2].trim();
    let pos = at + headMatch[0].length;
    let depth = 1;
    const startBody = pos;
    while (pos < src.length && depth > 0) {
      if (src[pos] === "{") depth++;
      else if (src[pos] === "}") depth--;
      pos++;
    }
    const body = src.slice(startBody, Math.max(startBody, pos - 1));
    i = pos;

    // 解析字段 key = {value} | "value" | bare
    const fields: Record<string, string> = {};
    let p = 0;
    while (p < body.length) {
      while (p < body.length && /[\s,]/.test(body[p])) p++;
      const fm = /^([a-zA-Z0-9_-]+)\s*=\s*/.exec(body.slice(p));
      if (!fm) break;
      const fName = fm[1].toLowerCase();
      p += fm[0].length;
      let val = "";
      if (body[p] === "{") {
        p++;
        let d = 1;
        const s = p;
        while (p < body.length && d > 0) {
          if (body[p] === "{") d++;
          else if (body[p] === "}") d--;
          p++;
        }
        val = body.slice(s, Math.max(s, p - 1));
      } else if (body[p] === '"') {
        p++;
        const s = p;
        while (p < body.length && body[p] !== '"') {
          if (body[p] === "\\") p++;
          p++;
        }
        val = body.slice(s, p);
        p++;
      } else {
        const s = p;
        while (p < body.length && body[p] !== ",") p++;
        val = body.slice(s, p);
      }
      fields[fName] = val.replace(/\s+/g, " ").trim();
    }

    entries.push({
      key,
      kind,
      authors: splitAuthors(fields.author || "Anonymous"),
      title: (fields.title || "Untitled").replace(/[{}]/g, ""),
      venue: fields.journal || fields.booktitle || fields.publisher || fields.school || fields.howpublished || "",
      year: fields.year || "n.d.",
      volume: fields.volume || "",
      issue: fields.number || "",
      pages: fields.pages ? fields.pages.replace(/--/g, "-") : "",
      doi: fields.doi || "",
      url: fields.url || "",
      city: fields.address || "",
    });
  }
  return entries;
}

const GBT_TYPE_CODE: Record<CitationKind, string> = {
  article: "[J]",
  inproceedings: "[C]",
  book: "[M]",
  phdthesis: "[D]",
  misc: "[EB/OL]",
};

export function formatCitation(entry: CitationEntry, style: CitationStyle, index = 1): string {
  const isZh = isCjkText(entry.title) || entry.authors.some(isCjkText);
  const doiStr = entry.doi ? `https://doi.org/${entry.doi.replace(/^https?:\/\/doi\.org\//i, "")}` : "";

  if (style === "gbt7714") {
    const authorsList = entry.authors.slice(0, 3).map(formatAuthorGbt);
    const authorStr =
      entry.authors.length > 3
        ? `${authorsList.join(", ")}, ${isZh ? "等" : "et al"}`
        : authorsList.join(", ");
    const code = GBT_TYPE_CODE[entry.kind] || "[J]";
    const volIssue = entry.volume
      ? `${entry.volume}${entry.issue ? `(${entry.issue})` : ""}`
      : entry.issue
        ? `(${entry.issue})`
        : "";
    const pages = entry.pages ? `: ${entry.pages}` : "";
    if (entry.kind === "book") {
      const pub = [entry.city, entry.venue].filter(Boolean).join(": ");
      return `[${index}] ${authorStr}. ${entry.title}${code}. ${pub ? `${pub}, ` : ""}${entry.year}${pages}.`;
    }
    const tail = [entry.year, volIssue].filter(Boolean).join(", ");
    const loc = doiStr ? ` DOI:${entry.doi}.` : entry.url ? ` ${entry.url}.` : "";
    return `[${index}] ${authorStr}. ${entry.title}${code}. ${entry.venue ? `${entry.venue}, ` : ""}${tail}${pages}.${loc}`.replace(/\.\./g, ".");
  }

  if (style === "apa7") {
    const formatted = entry.authors.map(formatAuthorApa);
    const authorStr =
      formatted.length === 1
        ? formatted[0]
        : formatted.length <= 20
          ? `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`
          : `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
    const vol = entry.volume ? `, ${entry.volume}${entry.issue ? `(${entry.issue})` : ""}` : "";
    const pages = entry.pages ? `, ${entry.pages}` : "";
    const link = doiStr || entry.url || "";
    return `${authorStr} (${entry.year}). ${entry.title}. ${entry.venue}${vol}${pages}.${link ? ` ${link}` : ""}`.replace(/\s+\./g, ".");
  }

  if (style === "ieee") {
    const formatted = entry.authors.map(formatAuthorIeee);
    const authorStr =
      formatted.length === 1
        ? formatted[0]
        : formatted.length === 2
          ? `${formatted[0]} and ${formatted[1]}`
          : `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
    const parts = [
      `[${index}] ${authorStr},`,
      `"${entry.title},"`,
      entry.kind === "inproceedings" ? `in ${entry.venue},` : entry.venue ? `${entry.venue},` : "",
      entry.volume ? `vol. ${entry.volume},` : "",
      entry.issue ? `no. ${entry.issue},` : "",
      entry.pages ? `pp. ${entry.pages},` : "",
      `${entry.year}.`,
      entry.doi ? `doi: ${entry.doi}.` : "",
    ].filter(Boolean);
    return parts.join(" ");
  }

  if (style === "mla9") {
    const first = entry.authors[0] || "Anonymous";
    const authorStr =
      entry.authors.length === 1
        ? first
        : entry.authors.length === 2
          ? `${first}, and ${entry.authors[1]}`
          : `${first}, et al.`;
    const vol = entry.volume ? `, vol. ${entry.volume}` : "";
    const no = entry.issue ? `, no. ${entry.issue}` : "";
    const pp = entry.pages ? `, pp. ${entry.pages}` : "";
    return `${authorStr}. "${entry.title}." ${entry.venue}${vol}${no}, ${entry.year}${pp}.`;
  }

  // chicago
  const first = entry.authors[0] || "Anonymous";
  const authorStr =
    entry.authors.length === 1
      ? first
      : entry.authors.length <= 3
        ? `${entry.authors.slice(0, -1).join(", ")}, and ${entry.authors[entry.authors.length - 1]}`
        : `${first} et al.`;
  const vol = entry.volume ? ` ${entry.volume}` : "";
  const no = entry.issue ? `, no. ${entry.issue}` : "";
  const pp = entry.pages ? `: ${entry.pages}` : "";
  return `${authorStr}. "${entry.title}." ${entry.venue}${vol}${no} (${entry.year})${pp}.${doiStr ? ` ${doiStr}.` : ""}`;
}

export function exportBibtex(entries: CitationEntry[]): string {
  return entries
    .map((e) => {
      const lines = [
        `@${e.kind}{${e.key},`,
        `  author = {${e.authors.join(" and ")}},`,
        `  title = {${e.title}},`,
      ];
      if (e.venue) {
        const field =
          e.kind === "article"
            ? "journal"
            : e.kind === "inproceedings"
              ? "booktitle"
              : e.kind === "book"
                ? "publisher"
                : e.kind === "phdthesis"
                  ? "school"
                  : "howpublished";
        lines.push(`  ${field} = {${e.venue}},`);
      }
      if (e.year) lines.push(`  year = {${e.year}},`);
      if (e.volume) lines.push(`  volume = {${e.volume}},`);
      if (e.issue) lines.push(`  number = {${e.issue}},`);
      if (e.pages) lines.push(`  pages = {${e.pages}},`);
      if (e.doi) lines.push(`  doi = {${e.doi}},`);
      if (e.url) lines.push(`  url = {${e.url}},`);
      lines.push("}");
      return lines.join("\n");
    })
    .join("\n\n");
}

export function exportRis(entries: CitationEntry[]): string {
  const tyMap: Record<CitationKind, string> = {
    article: "JOUR",
    inproceedings: "CONF",
    book: "BOOK",
    phdthesis: "THES",
    misc: "ELEC",
  };
  return entries
    .map((e) => {
      const lines = [`TY  - ${tyMap[e.kind] || "GEN"}`];
      e.authors.forEach((a) => lines.push(`AU  - ${a}`));
      lines.push(`TI  - ${e.title}`);
      if (e.venue) lines.push(`JO  - ${e.venue}`);
      if (e.year) lines.push(`PY  - ${e.year}`);
      if (e.volume) lines.push(`VL  - ${e.volume}`);
      if (e.issue) lines.push(`IS  - ${e.issue}`);
      if (e.pages) lines.push(`SP  - ${e.pages}`);
      if (e.doi) lines.push(`DO  - ${e.doi}`);
      if (e.url) lines.push(`UR  - ${e.url}`);
      lines.push("ER  - ");
      return lines.join("\n");
    })
    .join("\n\n");
}

export const SAMPLE_BIBTEX = `@inproceedings{vaswani2017attention,
  author = {Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob},
  title = {Attention Is All You Need},
  booktitle = {Advances in Neural Information Processing Systems (NeurIPS)},
  volume = {30},
  pages = {5998--6008},
  year = {2017},
  doi = {10.48550/arXiv.1706.03762}
}

@article{zhou2025edge,
  author = {周明 and 林清},
  title = {面向浏览器离线计算的轻量级桌面架构研究},
  journal = {软件学报},
  volume = {36},
  number = {4},
  pages = {1420--1435},
  year = {2025}
}`;

/* ============================================================
   可视化表格编译器（GFM Markdown / LaTeX booktabs / Unicode ASCII / CSV）
   ============================================================ */

export type ColAlign = "left" | "center" | "right";

export interface TableModel {
  headers: string[];
  alignments: ColAlign[];
  rows: string[][];
}

/** 计算字符串在等宽终端中的视觉宽度（CJK 宽字符记为 2） */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0) || 0;
    if (
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60)
    ) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

function padCell(text: string, targetW: number, align: ColAlign): string {
  const curW = displayWidth(text);
  const diff = Math.max(0, targetW - curW);
  if (align === "right") return " ".repeat(diff) + text;
  if (align === "center") {
    const left = Math.floor(diff / 2);
    return " ".repeat(left) + text + " ".repeat(diff - left);
  }
  return text + " ".repeat(diff);
}

export function renderMarkdownTable(model: TableModel): string {
  const cols = model.headers.length;
  const widths = Array.from({ length: cols }, (_, c) => {
    let max = Math.max(3, displayWidth(model.headers[c] || ""));
    for (const r of model.rows) {
      max = Math.max(max, displayWidth(r[c] || ""));
    }
    return max;
  });

  const fmtRow = (cells: string[]) =>
    `| ${widths.map((w, i) => padCell((cells[i] || "").replace(/\|/g, "\\|"), w, model.alignments[i] || "left")).join(" | ")} |`;

  const sepRow = `| ${widths
    .map((w, i) => {
      const a = model.alignments[i] || "left";
      if (a === "center") return `:${"-".repeat(Math.max(1, w - 2))}:`;
      if (a === "right") return `${"-".repeat(Math.max(2, w - 1))}:`;
      return `:${"-".repeat(Math.max(2, w - 1))}`;
    })
    .join(" | ")} |`;

  return [fmtRow(model.headers), sepRow, ...model.rows.map(fmtRow)].join("\n");
}

function escLatex(s: string): string {
  return s
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

export function renderLatexTable(model: TableModel): string {
  const colSpec = model.alignments
    .map((a) => (a === "center" ? "c" : a === "right" ? "r" : "l"))
    .join(" ");
  const headerLine = `  ${model.headers.map(escLatex).join(" & ")} \\\\`;
  const rowLines = model.rows.map((r) => `  ${model.headers.map((_, i) => escLatex(r[i] || "")).join(" & ")} \\\\`);
  return [
    "\\begin{table}[htbp]",
    "  \\centering",
    `  \\begin{tabular}{${colSpec}}`,
    "  \\toprule",
    headerLine,
    "  \\midrule",
    ...rowLines,
    "  \\bottomrule",
    "  \\end{tabular}",
    "  \\caption{Data Summary}",
    "\\end{table}",
  ].join("\n");
}

export function renderUnicodeBoxTable(model: TableModel): string {
  const cols = model.headers.length;
  const widths = Array.from({ length: cols }, (_, c) => {
    let max = Math.max(2, displayWidth(model.headers[c] || ""));
    for (const r of model.rows) max = Math.max(max, displayWidth(r[c] || ""));
    return max;
  });
  const border = (l: string, m: string, r: string) =>
    `${l}${widths.map((w) => "─".repeat(w + 2)).join(m)}${r}`;
  const fmt = (cells: string[]) =>
    `│ ${widths.map((w, i) => padCell(cells[i] || "", w, model.alignments[i] || "left")).join(" │ ")} │`;

  return [
    border("┌", "┬", "┐"),
    fmt(model.headers),
    border("├", "┼", "┤"),
    ...model.rows.map(fmt),
    border("└", "┴", "┘"),
  ].join("\n");
}

export function parseTableFromText(raw: string): TableModel {
  const lines = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) {
    return { headers: ["列 1", "列 2"], alignments: ["left", "left"], rows: [["", ""]] };
  }

  // Markdown 管道表
  if (lines[0].includes("|")) {
    const splitPipe = (line: string) =>
      line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim());
    const headers = splitPipe(lines[0]);
    let startRow = 1;
    const alignments: ColAlign[] = headers.map(() => "left");
    if (lines[1] && /^[\s|:-]+$/.test(lines[1])) {
      const segs = splitPipe(lines[1]);
      segs.forEach((s, idx) => {
        if (idx >= alignments.length) return;
        if (s.startsWith(":") && s.endsWith(":")) alignments[idx] = "center";
        else if (s.endsWith(":")) alignments[idx] = "right";
        else alignments[idx] = "left";
      });
      startRow = 2;
    }
    const rows = lines.slice(startRow).map((l) => {
      const cells = splitPipe(l);
      return headers.map((_, i) => cells[i] || "");
    });
    return { headers, alignments, rows: rows.length ? rows : [headers.map(() => "")] };
  }

  // TSV / CSV
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const parsed = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, "")));
  const headers = parsed[0];
  const alignments: ColAlign[] = headers.map(() => "left");
  const rows = parsed.slice(1).map((r) => headers.map((_, i) => r[i] || ""));
  return { headers, alignments, rows: rows.length ? rows : [headers.map(() => "")] };
}

/* ============================================================
   中英文排版清洗引擎（盘古之白 + 标点规范 + 隐形字符检测 + 阅读统计）
   ============================================================ */

export interface PolishOptions {
  panguSpacing: boolean;
  smartPunctuation: boolean;
  cornerQuotes: boolean;
  stripInvisible: boolean;
  collapseBlankLines: boolean;
  dedupeLines: boolean;
}

const CJK = "[\u4e00-\u9fff\u3400-\u4dbf]";
const LATIN_NUM = "[A-Za-z0-9@#\\$%\\^&\\*\\(\\)]";

function applyPanguToPlainSegment(seg: string): string {
  let s = seg;
  // 保护 URL，不对 URL 内部插空格
  const urls: string[] = [];
  s = s.replace(/https?:\/\/[^\s)）\]】>]+/g, (m) => {
    const idx = urls.push(m) - 1;
    return `\uE001URL${idx}\uE002`;
  });
  // CJK 与 英文/数字 之间加空格
  s = s.replace(new RegExp(`(${CJK})([A-Za-z0-9])`, "g"), "$1 $2");
  s = s.replace(new RegExp(`([A-Za-z0-9])(${CJK})`, "g"), "$1 $2");
  // CJK 与 % / $ 等常见符号
  s = s.replace(new RegExp(`(${CJK})([\\$€¥])`, "g"), "$1 $2");
  s = s.replace(new RegExp(`(%)((?=${CJK}))`, "g"), "$1 ");
  s = s.replace(new RegExp(`(${LATIN_NUM})\\s{2,}(${CJK})`, "g"), "$1 $2");
  s = s.replace(/\uE001URL(\d+)\uE002/g, (_m, idx) => urls[Number(idx)] || "");
  return s;
}

export function polishTypography(input: string, opts: PolishOptions): string {
  // 切分围栏代码块与行内代码，确保代码原样保留
  const parts = input.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  let out = parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part; // 代码块/行内代码不改写
      let s = part;
      if (opts.stripInvisible) {
        s = s.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, "");
      }
      if (opts.panguSpacing) {
        s = applyPanguToPlainSegment(s);
      }
      if (opts.smartPunctuation) {
        s = s
          .replace(/\.{3,}/g, "……")
          .replace(/([\u4e00-\u9fff]),\s*/g, "$1，")
          .replace(/([\u4e00-\u9fff]);\s*/g, "$1；")
          .replace(/([\u4e00-\u9fff])\?\s*/g, "$1？")
          .replace(/([\u4e00-\u9fff])!\s*/g, "$1！")
          .replace(/([\u4e00-\u9fff])\s*--\s*([\u4e00-\u9fff])/g, "$1——$2");
      }
      if (opts.cornerQuotes) {
        s = s.replace(/[“"]([^”"\n]+)[”"]/g, "「$1」");
      }
      return s;
    })
    .join("");

  out = out
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n");

  if (opts.collapseBlankLines) {
    out = out.replace(/\n{3,}/g, "\n\n");
  }
  if (opts.dedupeLines) {
    const seen = new Set<string>();
    out = out
      .split("\n")
      .filter((line) => {
        if (!line.trim()) return true;
        if (seen.has(line)) return false;
        seen.add(line);
        return true;
      })
      .join("\n");
  }
  return out;
}

export interface ProseStats {
  totalChars: number;
  cjkChars: number;
  englishWords: number;
  paragraphs: number;
  invisibleChars: number;
  readingSeconds: number;
  topTerms: Array<{ term: string; count: number }>;
}

export function analyzeProseStats(text: string): ProseStats {
  const cjkMatches = text.match(/[\u4e00-\u9fff]/g) || [];
  const enWords = text.match(/[A-Za-z][A-Za-z0-9'-]*/g) || [];
  const invisible = text.match(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g) || [];
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean).length;

  // 中文 400 字/分钟 + 英文 220 词/分钟
  const readingSeconds = Math.max(1, Math.round((cjkMatches.length / 400 + enWords.length / 220) * 60));

  const freq = new Map<string, number>();
  for (const w of enWords) {
    const lw = w.toLowerCase();
    if (lw.length < 2) continue;
    freq.set(lw, (freq.get(lw) || 0) + 1);
  }
  // 中文双字词高频提取
  const cjkRuns = text.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i++) {
      const bi = run.slice(i, i + 2);
      freq.set(bi, (freq.get(bi) || 0) + 1);
    }
  }
  const topTerms = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([term, count]) => ({ term, count }));

  return {
    totalChars: text.length,
    cjkChars: cjkMatches.length,
    englishWords: enWords.length,
    paragraphs,
    invisibleChars: invisible.length,
    readingSeconds,
    topTerms,
  };
}
