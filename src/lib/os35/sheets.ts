/**
 * Guandao OS 1.6 · 极光公式表格工坊（Aurora Sheet Studio）
 *
 * 100% 纯 DOM + 零依赖 + CSP 安全（无 eval / 无 new Function / 零 innerHTML）：
 * - 真正递归下降公式引擎：支持 A1 单元格引用、A1:C5 区域引用、四则与幂运算、比较判断
 * - 内置函数：SUM / AVG / AVERAGE / MIN / MAX / COUNT / ROUND / ABS / IF
 * - 循环引用检测（#CYCLE!）、除零保护（#DIV/0!）、语法错误提示（#ERR!）
 * - 多工作表切换、增删行列、按列升降序排序、实时列汇总状态栏
 * - 3 套高频实用模板（项目工时成本 / 课程成绩 GPA / 团队 AA 分摊）
 * - 完整 RFC-4180 CSV 导入导出（UTF-8 BOM）、JSON 备份与 Markdown 表格导出 / 一键存入 Guandao Notes
 */

import { ls, uid, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "./notes-bridge";

export const SHEETS_STORAGE_KEY = "guandao.os35.sheets.v1";

export interface SheetTab {
  id: string;
  name: string;
  rows: number;
  cols: number;
  cells: Record<string, string>;
}

export interface WorkbookState {
  v: 1;
  activeSheetId: string;
  sheets: SheetTab[];
}

export interface EvalCellResult {
  raw: string;
  value: number | string;
  display: string;
  isFormula: boolean;
  isError: boolean;
}

/* ============================================================
   列号与单元格坐标工具
   ============================================================ */

export function colIndexToLabel(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function labelToColIndex(label: string): number {
  const s = label.toUpperCase();
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

export function cellKey(row: number, col: number): string {
  return `${colIndexToLabel(col)}${row + 1}`;
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^([A-Za-z]{1,2})(\d{1,3})$/.exec(ref.trim());
  if (!m) return null;
  const col = labelToColIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || row < 0) return null;
  return { row, col };
}

/* ============================================================
   CSP 安全递归下降公式解析引擎（无 eval）
   ============================================================ */

type Token =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "punct"; value: string };

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = expr.length;
  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      while (i < len && expr[i] !== quote) {
        if (expr[i] === "\\" && i + 1 < len) {
          str += expr[i + 1];
          i += 2;
        } else {
          str += expr[i];
          i++;
        }
      }
      if (i < len && expr[i] === quote) i++;
      tokens.push({ type: "str", value: str });
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && i + 1 < len && /\d/.test(expr[i + 1]))) {
      let numStr = "";
      while (i < len && /[\d.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const num = Number(numStr);
      if (!Number.isFinite(num)) throw new Error("#ERR!");
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = "";
      while (i < len && /[A-Za-z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ type: "id", value: id.toUpperCase() });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "!=" || two === "<>") {
      tokens.push({ type: "op", value: two === "<>" ? "!=" : two });
      i += 2;
      continue;
    }
    if ("+-*/^=<>".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if ("(),:".includes(ch)) {
      tokens.push({ type: "punct", value: ch });
      i++;
      continue;
    }
    throw new Error("#ERR!");
  }
  return tokens;
}

function toNumberValue(v: number | string): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const trimmed = String(v).trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "#ERR!";
  const rounded = Math.abs(n) < 1e-12 ? 0 : Math.round(n * 1e6) / 1e6;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function evaluateSheet(sheet: Pick<SheetTab, "rows" | "cols" | "cells">): Record<string, EvalCellResult> {
  const results: Record<string, EvalCellResult> = {};
  const visiting = new Set<string>();

  const evalKey = (key: string): number | string => {
    const upperKey = key.toUpperCase();
    if (results[upperKey]) return results[upperKey].value;
    if (visiting.has(upperKey)) throw new Error("#CYCLE!");

    const raw = sheet.cells[upperKey] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) {
      results[upperKey] = { raw, value: "", display: "", isFormula: false, isError: false };
      return "";
    }
    if (!trimmed.startsWith("=")) {
      const asNum = Number(trimmed);
      if (trimmed !== "" && Number.isFinite(asNum) && !/^0\d+/.test(trimmed)) {
        results[upperKey] = { raw, value: asNum, display: formatNumber(asNum), isFormula: false, isError: false };
        return asNum;
      }
      results[upperKey] = { raw, value: raw, display: raw, isFormula: false, isError: false };
      return raw;
    }

    visiting.add(upperKey);
    try {
      const tokens = tokenizeFormula(trimmed.slice(1));
      let pos = 0;

      const peek = () => tokens[pos];
      const next = () => tokens[pos++];

      const expandRange = (startRef: string, endRef: string): Array<number | string> => {
        const a = parseCellRef(startRef);
        const b = parseCellRef(endRef);
        if (!a || !b) throw new Error("#ERR!");
        const r1 = Math.min(a.row, b.row);
        const r2 = Math.max(a.row, b.row);
        const c1 = Math.min(a.col, b.col);
        const c2 = Math.max(a.col, b.col);
        if ((r2 - r1 + 1) * (c2 - c1 + 1) > 1000) throw new Error("#ERR!");
        const vals: Array<number | string> = [];
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            vals.push(evalKey(cellKey(r, c)));
          }
        }
        return vals;
      };

      const parseComparison = (): number | string => {
        let left = parseAddSub();
        while (peek()?.type === "op" && ["=", "!=", "<", ">", "<=", ">="].includes(peek()!.value as string)) {
          const op = (next() as { type: "op"; value: string }).value;
          const right = parseAddSub();
          const ln = toNumberValue(left);
          const rn = toNumberValue(right);
          const useNum = !Number.isNaN(ln) && !Number.isNaN(rn) && typeof left !== "string" || (typeof left === "number" && typeof right === "number");
          let cond = false;
          if (useNum && !Number.isNaN(ln) && !Number.isNaN(rn)) {
            if (op === "=") cond = Math.abs(ln - rn) < 1e-9;
            else if (op === "!=") cond = Math.abs(ln - rn) >= 1e-9;
            else if (op === "<") cond = ln < rn;
            else if (op === ">") cond = ln > rn;
            else if (op === "<=") cond = ln <= rn;
            else if (op === ">=") cond = ln >= rn;
          } else {
            const lsVal = String(left);
            const rsVal = String(right);
            if (op === "=") cond = lsVal === rsVal;
            else if (op === "!=") cond = lsVal !== rsVal;
            else if (op === "<") cond = lsVal < rsVal;
            else if (op === ">") cond = lsVal > rsVal;
            else if (op === "<=") cond = lsVal <= rsVal;
            else if (op === ">=") cond = lsVal >= rsVal;
          }
          left = cond ? 1 : 0;
        }
        return left;
      };

      const parseAddSub = (): number | string => {
        let left = parseMulDiv();
        while (peek()?.type === "op" && (peek()!.value === "+" || peek()!.value === "-")) {
          const op = (next() as { type: "op"; value: string }).value;
          const right = parseMulDiv();
          const ln = toNumberValue(left);
          const rn = toNumberValue(right);
          if (Number.isNaN(ln) || Number.isNaN(rn)) throw new Error("#ERR!");
          left = op === "+" ? ln + rn : ln - rn;
        }
        return left;
      };

      const parseMulDiv = (): number | string => {
        let left = parsePower();
        while (peek()?.type === "op" && (peek()!.value === "*" || peek()!.value === "/")) {
          const op = (next() as { type: "op"; value: string }).value;
          const right = parsePower();
          const ln = toNumberValue(left);
          const rn = toNumberValue(right);
          if (Number.isNaN(ln) || Number.isNaN(rn)) throw new Error("#ERR!");
          if (op === "/") {
            if (Math.abs(rn) < 1e-12) throw new Error("#DIV/0!");
            left = ln / rn;
          } else {
            left = ln * rn;
          }
        }
        return left;
      };

      const parsePower = (): number | string => {
        let base = parseUnary();
        if (peek()?.type === "op" && peek()!.value === "^") {
          next();
          const exp = parsePower();
          const bn = toNumberValue(base);
          const en = toNumberValue(exp);
          if (Number.isNaN(bn) || Number.isNaN(en)) throw new Error("#ERR!");
          base = Math.pow(bn, en);
        }
        return base;
      };

      const parseUnary = (): number | string => {
        if (peek()?.type === "op" && (peek()!.value === "-" || peek()!.value === "+")) {
          const op = (next() as { type: "op"; value: string }).value;
          const val = parseUnary();
          const n = toNumberValue(val);
          if (Number.isNaN(n)) throw new Error("#ERR!");
          return op === "-" ? -n : n;
        }
        return parsePrimary();
      };

      const collectNumericArgs = (): number[] => {
        const nums: number[] = [];
        if (peek()?.type === "punct" && peek()!.value === ")") {
          next();
          return nums;
        }
        while (pos < tokens.length) {
          // 检测 A1:B5 区域参数
          if (
            tokens[pos]?.type === "id" &&
            tokens[pos + 1]?.type === "punct" &&
            tokens[pos + 1]?.value === ":" &&
            tokens[pos + 2]?.type === "id"
          ) {
            const startId = (tokens[pos] as { type: "id"; value: string }).value;
            const endId = (tokens[pos + 2] as { type: "id"; value: string }).value;
            pos += 3;
            for (const v of expandRange(startId, endId)) {
              if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
              else if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) nums.push(Number(v));
            }
          } else {
            const val = parseComparison();
            const n = toNumberValue(val);
            if (!Number.isNaN(n) && val !== "") nums.push(n);
          }
          if (peek()?.type === "punct" && peek()!.value === ",") {
            next();
            continue;
          }
          if (peek()?.type === "punct" && peek()!.value === ")") {
            next();
            break;
          }
          throw new Error("#ERR!");
        }
        return nums;
      };

      const parsePrimary = (): number | string => {
        const tok = peek();
        if (!tok) throw new Error("#ERR!");
        if (tok.type === "num") {
          next();
          return tok.value;
        }
        if (tok.type === "str") {
          next();
          return tok.value;
        }
        if (tok.type === "punct" && tok.value === "(") {
          next();
          const v = parseComparison();
          if (peek()?.type !== "punct" || peek()!.value !== ")") throw new Error("#ERR!");
          next();
          return v;
        }
        if (tok.type === "id") {
          next();
          const name = tok.value;
          if (peek()?.type === "punct" && peek()!.value === "(") {
            next();
            if (name === "IF") {
              const cond = parseComparison();
              if (peek()?.type !== "punct" || peek()!.value !== ",") throw new Error("#ERR!");
              next();
              const trueVal = parseComparison();
              if (peek()?.type !== "punct" || peek()!.value !== ",") throw new Error("#ERR!");
              next();
              const falseVal = parseComparison();
              if (peek()?.type !== "punct" || peek()!.value !== ")") throw new Error("#ERR!");
              next();
              const truthy = typeof cond === "number" ? cond !== 0 : Boolean(cond);
              return truthy ? trueVal : falseVal;
            }
            if (name === "ROUND") {
              const val = toNumberValue(parseComparison());
              let digits = 0;
              if (peek()?.type === "punct" && peek()!.value === ",") {
                next();
                digits = Math.max(0, Math.min(8, Math.round(toNumberValue(parseComparison()))));
              }
              if (peek()?.type !== "punct" || peek()!.value !== ")") throw new Error("#ERR!");
              next();
              if (Number.isNaN(val)) throw new Error("#ERR!");
              const factor = Math.pow(10, digits);
              return Math.round(val * factor) / factor;
            }
            if (name === "ABS") {
              const val = toNumberValue(parseComparison());
              if (peek()?.type !== "punct" || peek()!.value !== ")") throw new Error("#ERR!");
              next();
              if (Number.isNaN(val)) throw new Error("#ERR!");
              return Math.abs(val);
            }
            const nums = collectNumericArgs();
            if (name === "SUM") return nums.reduce((a, b) => a + b, 0);
            if (name === "AVG" || name === "AVERAGE") return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
            if (name === "MIN") return nums.length ? Math.min(...nums) : 0;
            if (name === "MAX") return nums.length ? Math.max(...nums) : 0;
            if (name === "COUNT") return nums.length;
            throw new Error("#ERR!");
          }
          if (parseCellRef(name)) {
            const refVal = evalKey(name);
            if (typeof refVal === "string" && /^#[A-Z0-9/]+!$/.test(refVal)) {
              throw new Error(refVal);
            }
            return refVal;
          }
          throw new Error("#ERR!");
        }
        throw new Error("#ERR!");
      };

      const val = parseComparison();
      if (pos < tokens.length) throw new Error("#ERR!");
      const display = typeof val === "number" ? formatNumber(val) : String(val);
      results[upperKey] = { raw, value: val, display, isFormula: true, isError: false };
      return val;
    } catch (e) {
      const code = e instanceof Error && e.message.startsWith("#") ? e.message : "#ERR!";
      results[upperKey] = { raw, value: code, display: code, isFormula: true, isError: true };
      return code;
    } finally {
      visiting.delete(upperKey);
    }
  };

  for (let r = 0; r < sheet.rows; r++) {
    for (let c = 0; c < sheet.cols; c++) {
      const k = cellKey(r, c);
      if (sheet.cells[k] !== undefined) {
        evalKey(k);
      }
    }
  }
  return results;
}

/* ============================================================
   RFC-4180 CSV 解析 / 序列化与 Markdown 表格导出
   ============================================================ */

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export function serializeCsv(sheet: SheetTab, evaluated: Record<string, EvalCellResult>, useRaw = false): string {
  const lines: string[] = [];
  let maxRow = 0;
  let maxCol = 0;
  for (let r = 0; r < sheet.rows; r++) {
    for (let c = 0; c < sheet.cols; c++) {
      const k = cellKey(r, c);
      if ((sheet.cells[k] ?? "").trim() !== "") {
        maxRow = Math.max(maxRow, r);
        maxCol = Math.max(maxCol, c);
      }
    }
  }
  for (let r = 0; r <= maxRow; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const k = cellKey(r, c);
      const val = useRaw ? sheet.cells[k] ?? "" : evaluated[k]?.display ?? "";
      if (/[",\n]/.test(val)) {
        cols.push(`"${val.replace(/"/g, '""')}"`);
      } else {
        cols.push(val);
      }
    }
    lines.push(cols.join(","));
  }
  return lines.join("\n");
}

export function sheetToMarkdown(sheet: SheetTab, evaluated: Record<string, EvalCellResult>): string {
  let maxRow = 0;
  let maxCol = 0;
  for (let r = 0; r < sheet.rows; r++) {
    for (let c = 0; c < sheet.cols; c++) {
      const k = cellKey(r, c);
      if ((sheet.cells[k] ?? "").trim() !== "") {
        maxRow = Math.max(maxRow, r);
        maxCol = Math.max(maxCol, c);
      }
    }
  }
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const header: string[] = [];
  const sep: string[] = [];
  for (let c = 0; c <= maxCol; c++) {
    const k = cellKey(0, c);
    header.push(esc(evaluated[k]?.display || colIndexToLabel(c)));
    sep.push("---");
  }
  const lines = [`| ${header.join(" | ")} |`, `| ${sep.join(" | ")} |`];
  for (let r = 1; r <= maxRow; r++) {
    const cells: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      cells.push(esc(evaluated[cellKey(r, c)]?.display || ""));
    }
    lines.push(`| ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

/* ============================================================
   内置高频实用模板
   ============================================================ */

export const SHEET_TEMPLATES: Record<string, { label: string; sheet: Omit<SheetTab, "id"> }> = {
  project: {
    label: "💼 项目工时与成本",
    sheet: {
      name: "项目成本核算",
      rows: 10,
      cols: 6,
      cells: {
        A1: "任务模块",
        B1: "预计工时(h)",
        C1: "单价(元/h)",
        D1: "小计(元)",
        E1: "状态评级",
        F1: "备注",
        A2: "需求与交互原型",
        B2: "12",
        C2: "180",
        D2: "=B2*C2",
        E2: '=IF(D2>3000,"重点","常规")',
        F2: "含移动端适配",
        A3: "核心前端开发",
        B3: "28",
        C3: "220",
        D3: "=B3*C3",
        E3: '=IF(D3>3000,"重点","常规")',
        F3: "含公式引擎",
        A4: "后端接口与 D1",
        B4: "16",
        C4: "220",
        D4: "=B4*C4",
        E4: '=IF(D4>3000,"重点","常规")',
        F4: "Cloudflare Workers",
        A5: "自动化测试验收",
        B5: "10",
        C5: "160",
        D5: "=B5*C5",
        E5: '=IF(D5>3000,"重点","常规")',
        F5: "单测 + E2E",
        A6: "合计 / 均值",
        B6: "=SUM(B2:B5)",
        C6: "=ROUND(AVG(C2:C5),1)",
        D6: "=SUM(D2:D5)",
        E6: "=COUNT(D2:D5)",
        F6: "自动公式统计",
      },
    },
  },
  gpa: {
    label: "🎓 成绩与加权均分",
    sheet: {
      name: "成绩加权计算",
      rows: 10,
      cols: 6,
      cells: {
        A1: "课程名称",
        B1: "学分",
        C1: "成绩",
        D1: "加权积",
        E1: "等级",
        A2: "高等数学",
        B2: "4",
        C2: "92",
        D2: "=B2*C2",
        E2: '=IF(C2>=90,"A",IF(C2>=80,"B","C"))',
        A3: "数据结构",
        B3: "3.5",
        C3: "95",
        D3: "=B3*C3",
        E3: '=IF(C3>=90,"A",IF(C3>=80,"B","C"))',
        A4: "计算机网络",
        B4: "3",
        C4: "87",
        D4: "=B4*C4",
        E4: '=IF(C4>=90,"A",IF(C4>=80,"B","C"))',
        A5: "大学英语",
        B5: "2",
        C5: "89",
        D5: "=B5*C5",
        E5: '=IF(C5>=90,"A",IF(C5>=80,"B","C"))',
        A6: "总学分 / 加权均分",
        B6: "=SUM(B2:B5)",
        C6: "=ROUND(D6/B6,2)",
        D6: "=SUM(D2:D5)",
        E6: '=IF(C6>=90,"优秀","良好")',
      },
    },
  },
  split: {
    label: "🏠 合租与活动 AA 分摊",
    sheet: {
      name: "月度 AA 分摊",
      rows: 10,
      cols: 5,
      cells: {
        A1: "费用项目",
        B1: "总金额(元)",
        C1: "参与人数",
        D1: "人均应付",
        E1: "垫付人",
        A2: "水电燃气费",
        B2: "368",
        C2: "3",
        D2: "=ROUND(B2/C2,2)",
        E2: "小陈",
        A3: "千兆宽带费",
        B3: "129",
        C3: "3",
        D3: "=ROUND(B3/C3,2)",
        E3: "小林",
        A4: "日用品采购",
        B4: "215",
        C4: "3",
        D4: "=ROUND(B4/C4,2)",
        E4: "小周",
        A5: "周末聚餐",
        B5: "480",
        C5: "4",
        D5: "=ROUND(B5/C5,2)",
        E5: "小陈",
        A6: "总计",
        B6: "=SUM(B2:B5)",
        C6: "-",
        D6: "=ROUND(SUM(D2:D5),2)",
        E6: "自动汇总",
      },
    },
  },
};

function defaultWorkbook(): WorkbookState {
  const first: SheetTab = { id: uid(), ...SHEET_TEMPLATES.project.sheet, cells: { ...SHEET_TEMPLATES.project.sheet.cells } };
  return { v: 1, activeSheetId: first.id, sheets: [first] };
}

function loadWorkbook(): WorkbookState {
  const saved = ls.get<WorkbookState | null>(SHEETS_STORAGE_KEY, null);
  if (saved && saved.v === 1 && Array.isArray(saved.sheets) && saved.sheets.length > 0) {
    return saved;
  }
  return defaultWorkbook();
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ============================================================
   桌面应用挂载（100% 纯 DOM）
   ============================================================ */

export function mountSheetsApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  const state = loadWorkbook();
  let activeRow = 0;
  let activeCol = 0;

  const save = () => ls.set(SHEETS_STORAGE_KEY, state);
  const currentSheet = (): SheetTab => state.sheets.find((s) => s.id === state.activeSheetId) || state.sheets[0];

  const wrap = el("div", { class: "os35-sheets" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;height:100%;background:linear-gradient(155deg,rgba(15,23,42,.92),rgba(30,41,59,.88));color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;";

  // 顶部工具栏
  const toolbar = el("div");
  toolbar.style.cssText =
    "display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid rgba(148,163,184,.2);background:rgba(15,23,42,.55);";

  const btnStyle =
    "padding:4px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  const primaryStyle =
    "padding:4px 10px;border-radius:8px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:11.5px;font-weight:700;cursor:pointer;";

  const tplSelect = el("select") as HTMLSelectElement;
  tplSelect.style.cssText =
    "padding:4px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.3);background:#0f172a;color:#e2e8f0;font-size:11.5px;";
  tplSelect.append(el("option", { value: "" }, "套用实用模板…"));
  for (const [k, v] of Object.entries(SHEET_TEMPLATES)) {
    tplSelect.append(el("option", { value: k }, v.label));
  }

  const addRowBtn = el("button", { type: "button" }, "+ 行");
  addRowBtn.style.cssText = btnStyle;
  const addColBtn = el("button", { type: "button" }, "+ 列");
  addColBtn.style.cssText = btnStyle;
  const sortAscBtn = el("button", { type: "button" }, "↑ 升序");
  sortAscBtn.style.cssText = btnStyle;
  const sortDescBtn = el("button", { type: "button" }, "↓ 降序");
  sortDescBtn.style.cssText = btnStyle;

  const importInput = el("input", { type: "file", accept: ".csv,.tsv,.txt,.json" }) as HTMLInputElement;
  importInput.style.display = "none";
  const importBtn = el("button", { type: "button" }, "📥 导入 CSV");
  importBtn.style.cssText = btnStyle;
  const exportCsvBtn = el("button", { type: "button" }, "📤 导出 CSV");
  exportCsvBtn.style.cssText = btnStyle;
  const copyMdBtn = el("button", { type: "button" }, "📋 复制 MD 表格");
  copyMdBtn.style.cssText = btnStyle;
  const toNoteBtn = el("button", { type: "button" }, "📝 存入 Notes");
  toNoteBtn.style.cssText = primaryStyle;

  toolbar.append(
    tplSelect,
    addRowBtn,
    addColBtn,
    sortAscBtn,
    sortDescBtn,
    importInput,
    importBtn,
    exportCsvBtn,
    copyMdBtn,
    toNoteBtn,
  );

  // 公式栏 fx
  const fxBar = el("div");
  fxBar.style.cssText =
    "display:flex;align-items:center;gap:8px;padding:7px 12px;border-bottom:1px solid rgba(148,163,184,.18);background:rgba(2,6,23,.4);";
  const addrChip = el("span", undefined, "A1");
  addrChip.style.cssText =
    "min-width:44px;text-align:center;padding:3px 7px;border-radius:7px;background:rgba(56,189,248,.18);color:#7dd3fc;font-family:ui-monospace,monospace;font-size:12px;font-weight:700;";
  const fxLabel = el("span", undefined, "fx");
  fxLabel.style.cssText = "font-style:italic;font-weight:700;opacity:.7;font-size:13px;";
  const fxInput = el("input", {
    type: "text",
    placeholder: "输入数值、文本或公式，如 =SUM(B2:B5) / =AVG(C2:C5) / =IF(D2>100,\"高\",\"低\")",
  }) as HTMLInputElement;
  fxInput.style.cssText =
    "flex:1;padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.7);color:#f8fafc;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;";
  const fxPreview = el("span", undefined, "");
  fxPreview.style.cssText = "font-size:11.5px;color:#34d399;white-space:nowrap;";
  fxBar.append(addrChip, fxLabel, fxInput, fxPreview);

  // 表格滚动画布
  const gridHost = el("div");
  gridHost.style.cssText = "flex:1;overflow:auto;padding:8px 12px;";

  // 底部工作表标签与统计状态栏
  const footer = el("div");
  footer.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:6px 12px;border-top:1px solid rgba(148,163,184,.2);background:rgba(15,23,42,.68);font-size:11.5px;";
  const tabsBar = el("div");
  tabsBar.style.cssText = "display:flex;align-items:center;gap:5px;flex-wrap:wrap;";
  const statsBar = el("div");
  statsBar.style.cssText = "display:flex;align-items:center;gap:10px;opacity:.9;font-family:ui-monospace,monospace;";
  footer.append(tabsBar, statsBar);

  wrap.append(toolbar, fxBar, gridHost, footer);
  root.append(wrap);

  let evaluated: Record<string, EvalCellResult> = {};

  const updateStatsBar = () => {
    const sh = currentSheet();
    const nums: number[] = [];
    for (let r = 0; r < sh.rows; r++) {
      const res = evaluated[cellKey(r, activeCol)];
      if (res && !res.isError && typeof res.value === "number" && Number.isFinite(res.value)) {
        nums.push(res.value);
      }
    }
    const colLabel = colIndexToLabel(activeCol);
    if (!nums.length) {
      statsBar.textContent = `列 ${colLabel} · 暂无数值（公式支持 SUM / AVG / MIN / MAX / COUNT / ROUND / IF）`;
      return;
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    const avg = sum / nums.length;
    statsBar.textContent = `列 ${colLabel}：计数 ${nums.length} · 求和 ${formatNumber(sum)} · 均值 ${formatNumber(avg)} · 最小 ${formatNumber(Math.min(...nums))} · 最大 ${formatNumber(Math.max(...nums))}`;
  };

  const syncFxBar = () => {
    const sh = currentSheet();
    const k = cellKey(activeRow, activeCol);
    addrChip.textContent = k;
    fxInput.value = sh.cells[k] ?? "";
    const ev = evaluated[k];
    if (ev?.isFormula) {
      fxPreview.textContent = `= ${ev.display}`;
      fxPreview.style.color = ev.isError ? "#f87171" : "#34d399";
    } else {
      fxPreview.textContent = "";
    }
    updateStatsBar();
  };

  const renderTabs = () => {
    tabsBar.replaceChildren();
    for (const sh of state.sheets) {
      const active = sh.id === state.activeSheetId;
      const tab = el("button", { type: "button" }, sh.name);
      tab.style.cssText = active
        ? "padding:3px 10px;border-radius:8px;border:1px solid #38bdf8;background:rgba(56,189,248,.22);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;"
        : "padding:3px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;";
      tab.addEventListener("click", () => {
        state.activeSheetId = sh.id;
        activeRow = 0;
        activeCol = 0;
        save();
        renderAll();
      });
      tabsBar.append(tab);
    }
    const addTab = el("button", { type: "button" }, "+ 新建表");
    addTab.style.cssText = btnStyle;
    addTab.addEventListener("click", () => {
      const next: SheetTab = {
        id: uid(),
        name: `工作表 ${state.sheets.length + 1}`,
        rows: 12,
        cols: 6,
        cells: { A1: "项目", B1: "数量", C1: "单价", D1: "合计" },
      };
      state.sheets.push(next);
      state.activeSheetId = next.id;
      activeRow = 0;
      activeCol = 0;
      save();
      renderAll();
    });
    tabsBar.append(addTab);
    if (state.sheets.length > 1) {
      const delTab = el("button", { type: "button" }, "删除当前表");
      delTab.style.cssText =
        "padding:3px 8px;border-radius:8px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:#fca5a5;font-size:11px;cursor:pointer;";
      delTab.addEventListener("click", () => {
        state.sheets = state.sheets.filter((s) => s.id !== state.activeSheetId);
        state.activeSheetId = state.sheets[0].id;
        activeRow = 0;
        activeCol = 0;
        save();
        renderAll();
      });
      tabsBar.append(delTab);
    }
  };

  const renderGrid = () => {
    const sh = currentSheet();
    evaluated = evaluateSheet(sh);
    gridHost.replaceChildren();

    const table = el("table");
    table.style.cssText =
      "border-collapse:collapse;width:100%;min-width:560px;font-size:12.5px;table-layout:fixed;";

    const thead = el("thead");
    const headRow = el("tr");
    const corner = el("th", undefined, "#");
    corner.style.cssText =
      "width:38px;padding:5px;border:1px solid rgba(148,163,184,.22);background:rgba(15,23,42,.85);color:#94a3b8;font-size:11px;";
    headRow.append(corner);

    for (let c = 0; c < sh.cols; c++) {
      const th = el("th", undefined, colIndexToLabel(c));
      th.style.cssText = `padding:5px;border:1px solid rgba(148,163,184,.22);background:${c === activeCol ? "rgba(56,189,248,.22)" : "rgba(15,23,42,.85)"};color:${c === activeCol ? "#7dd3fc" : "#94a3b8"};font-size:11px;cursor:pointer;`;
      th.addEventListener("click", () => {
        activeCol = c;
        renderGrid();
        syncFxBar();
      });
      headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead);

    const tbody = el("tbody");
    for (let r = 0; r < sh.rows; r++) {
      const tr = el("tr");
      const rowTh = el("th", undefined, String(r + 1));
      rowTh.style.cssText = `padding:4px;border:1px solid rgba(148,163,184,.2);background:${r === activeRow ? "rgba(56,189,248,.18)" : "rgba(15,23,42,.72)"};color:#94a3b8;font-size:11px;font-weight:600;`;
      tr.append(rowTh);

      for (let c = 0; c < sh.cols; c++) {
        const k = cellKey(r, c);
        const ev = evaluated[k];
        const isActive = r === activeRow && c === activeCol;
        const td = el("td");
        const isHeader = r === 0;
        const isNum = ev && typeof ev.value === "number";
        td.style.cssText = `padding:5px 8px;border:1px solid ${isActive ? "#38bdf8" : "rgba(148,163,184,.18)"};background:${
          isActive
            ? "rgba(56,189,248,.16)"
            : isHeader
              ? "rgba(30,41,59,.78)"
              : "rgba(15,23,42,.36)"
        };color:${ev?.isError ? "#f87171" : ev?.isFormula ? "#7dd3fc" : "#f1f5f9"};font-weight:${
          isHeader ? "700" : "400"
        };text-align:${isNum ? "right" : "left"};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:cell;height:28px;`;
        td.textContent = ev?.display ?? "";
        td.title = ev?.isFormula ? `${ev.raw} → ${ev.display}` : ev?.display ?? "";

        td.addEventListener("click", () => {
          activeRow = r;
          activeCol = c;
          renderGrid();
          syncFxBar();
        });
        td.addEventListener("dblclick", () => {
          activeRow = r;
          activeCol = c;
          renderGrid();
          syncFxBar();
          fxInput.focus();
          fxInput.select();
        });
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(tbody);
    gridHost.append(table);
  };

  const renderAll = () => {
    renderTabs();
    renderGrid();
    syncFxBar();
  };

  const commitCellValue = (val: string) => {
    const sh = currentSheet();
    const k = cellKey(activeRow, activeCol);
    if (val === "") delete sh.cells[k];
    else sh.cells[k] = val;
    save();
    renderGrid();
    syncFxBar();
  };

  fxInput.addEventListener("keydown", (ev) => {
    const sh = currentSheet();
    if (ev.key === "Enter") {
      ev.preventDefault();
      commitCellValue(fxInput.value);
      activeRow = Math.min(sh.rows - 1, activeRow + 1);
      renderGrid();
      syncFxBar();
    } else if (ev.key === "Tab") {
      ev.preventDefault();
      commitCellValue(fxInput.value);
      activeCol = Math.min(sh.cols - 1, activeCol + 1);
      renderGrid();
      syncFxBar();
    } else if (ev.key === "Escape") {
      syncFxBar();
      fxInput.blur();
    }
  });
  fxInput.addEventListener("change", () => commitCellValue(fxInput.value));

  tplSelect.addEventListener("change", () => {
    const key = tplSelect.value;
    if (!key || !SHEET_TEMPLATES[key]) return;
    const tpl = SHEET_TEMPLATES[key].sheet;
    const next: SheetTab = { id: uid(), name: tpl.name, rows: tpl.rows, cols: tpl.cols, cells: { ...tpl.cells } };
    state.sheets.push(next);
    state.activeSheetId = next.id;
    activeRow = 0;
    activeCol = 0;
    tplSelect.value = "";
    save();
    renderAll();
    ctx.toast(`已新建模板表「${tpl.name}」`);
  });

  addRowBtn.addEventListener("click", () => {
    const sh = currentSheet();
    if (sh.rows >= 60) {
      ctx.toast("单表最多支持 60 行");
      return;
    }
    sh.rows += 1;
    save();
    renderGrid();
  });

  addColBtn.addEventListener("click", () => {
    const sh = currentSheet();
    if (sh.cols >= 16) {
      ctx.toast("单表最多支持 16 列");
      return;
    }
    sh.cols += 1;
    save();
    renderGrid();
  });

  const sortActiveColumn = (asc: boolean) => {
    const sh = currentSheet();
    const rowData: Array<{ rawRow: string[]; sortVal: number | string }> = [];
    for (let r = 1; r < sh.rows; r++) {
      const rawRow: string[] = [];
      let nonEmpty = false;
      for (let c = 0; c < sh.cols; c++) {
        const val = sh.cells[cellKey(r, c)] ?? "";
        if (val.trim()) nonEmpty = true;
        rawRow.push(val);
      }
      if (!nonEmpty) continue;
      const ev = evaluated[cellKey(r, activeCol)];
      rowData.push({ rawRow, sortVal: ev ? ev.value : "" });
    }
    rowData.sort((a, b) => {
      const av = a.sortVal;
      const bv = b.sortVal;
      let cmp = 0;
      if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
      else cmp = String(av).localeCompare(String(bv), "zh-CN");
      return asc ? cmp : -cmp;
    });
    for (let r = 1; r < sh.rows; r++) {
      for (let c = 0; c < sh.cols; c++) {
        delete sh.cells[cellKey(r, c)];
      }
    }
    rowData.forEach((item, idx) => {
      item.rawRow.forEach((val, c) => {
        if (val !== "") sh.cells[cellKey(idx + 1, c)] = val;
      });
    });
    save();
    renderAll();
    ctx.toast(`已按列 ${colIndexToLabel(activeCol)} ${asc ? "升序" : "降序"}排列`);
  };

  sortAscBtn.addEventListener("click", () => sortActiveColumn(true));
  sortDescBtn.addEventListener("click", () => sortActiveColumn(false));

  importBtn.addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text) as Partial<WorkbookState>;
        if (parsed.sheets && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
          state.sheets = parsed.sheets;
          state.activeSheetId = parsed.sheets[0].id || uid();
          save();
          renderAll();
          ctx.toast(`已恢复 ${state.sheets.length} 张工作表`);
        }
      } else {
        const rows = parseCsv(text);
        if (!rows.length) {
          ctx.toast("CSV 文件为空");
          return;
        }
        const colsCount = Math.min(16, Math.max(4, ...rows.map((r) => r.length)));
        const rowsCount = Math.min(60, Math.max(8, rows.length + 2));
        const cells: Record<string, string> = {};
        rows.slice(0, 60).forEach((r, ri) => {
          r.slice(0, 16).forEach((val, ci) => {
            if (val.trim() !== "") cells[cellKey(ri, ci)] = val;
          });
        });
        const next: SheetTab = {
          id: uid(),
          name: file.name.replace(/\.(csv|tsv|txt)$/i, "").slice(0, 20) || "导入表格",
          rows: rowsCount,
          cols: colsCount,
          cells,
        };
        state.sheets.push(next);
        state.activeSheetId = next.id;
        save();
        renderAll();
        ctx.toast(`已导入 ${rows.length} 行数据到「${next.name}」`);
      }
    } catch {
      ctx.toast("文件解析失败，请确认格式正确");
    } finally {
      importInput.value = "";
    }
  });

  exportCsvBtn.addEventListener("click", () => {
    const sh = currentSheet();
    const csv = "\uFEFF" + serializeCsv(sh, evaluated, false);
    downloadBlob(`${sh.name || "guandao-sheet"}.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
    ctx.toast(`已导出 ${sh.name}.csv（Excel 兼容 UTF-8 BOM）`);
  });

  copyMdBtn.addEventListener("click", async () => {
    const sh = currentSheet();
    const md = sheetToMarkdown(sh, evaluated);
    try {
      await navigator.clipboard.writeText(md);
      ctx.toast("已复制 Markdown 表格到剪贴板");
    } catch {
      downloadBlob(`${sh.name || "table"}.md`, new Blob([md], { type: "text/markdown;charset=utf-8" }));
      ctx.toast("已下载 Markdown 表格文件");
    }
  });

  toNoteBtn.addEventListener("click", () => {
    const sh = currentSheet();
    const md = sheetToMarkdown(sh, evaluated);
    saveMarkdownToNotes({
      title: `[表格] ${sh.name}`,
      body: `# ${sh.name}\n\n${md}\n`,
      tags: ["表格工坊"],
      folder: "inbox",
    });
    ctx.toast(`已将「${sh.name}」保存为 Markdown 笔记到 Guandao Notes`);
  });

  renderAll();
}

export const renderSheetsStudio = () =>
  `<div class="os35-host" data-os35-sheets style="height:100%;overflow:hidden;"></div>`;

export const initSheetsStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os35-sheets]") || win;
  mountSheetsApp(host, ctx);
};
