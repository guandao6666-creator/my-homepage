/**
 * Guandao OS 1.8 · 离线数据与统计分析引擎（零外部依赖，纯 TypeScript）
 *
 * 核心能力：
 * - RFC 4180 CSV / TSV 与 JSON 对象数组自动识别与解析
 * - 字段类型推断（number / boolean / date / string）与描述统计（均值、中位数、标准差、四分位、偏度、IQR 异常值）
 * - Freedman-Diaconis / Sturges 自动分箱直方图
 * - 最小二乘一元线性回归（斜率、截距、Pearson r、R²）与全表相关系数矩阵
 * - 结构化筛选、去重、分组聚合（COUNT / SUM / AVG / MIN / MAX）与 CSV / Markdown 报告导出
 */

export type CellValue = string | number | boolean | null;

export interface DataTable {
  columns: string[];
  rows: Array<Record<string, CellValue>>;
  sourceFormat: "csv" | "tsv" | "json";
}

export type InferredType = "number" | "boolean" | "date" | "string";

export interface ColumnProfile {
  name: string;
  type: InferredType;
  total: number;
  nonNull: number;
  missing: number;
  missingPct: number;
  unique: number;
  topValues: Array<{ value: string; count: number }>;
  numeric?: {
    min: number;
    q1: number;
    median: number;
    q3: number;
    max: number;
    mean: number;
    variance: number;
    stdDev: number;
    skewness: number;
    outlierCount: number;
    sum: number;
  };
}

export interface HistogramBin {
  start: number;
  end: number;
  count: number;
}

export interface RegressionResult {
  n: number;
  slope: number;
  intercept: number;
  r: number;
  r2: number;
  equation: string;
}

export type FilterOp =
  | "="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "contains"
  | "not_contains"
  | "empty"
  | "not_empty";

export interface FilterRule {
  column: string;
  op: FilterOp;
  value: string;
}

export type AggFn = "count" | "sum" | "avg" | "min" | "max";

export interface GroupAggRow {
  group: string;
  count: number;
  value: number;
}

function coerceCell(raw: unknown): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw;
  const s = String(raw).trim();
  if (!s || s.toLowerCase() === "null" || s.toLowerCase() === "na" || s.toLowerCase() === "n/a") {
    return null;
  }
  if (s.toLowerCase() === "true") return true;
  if (s.toLowerCase() === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

/** RFC 4180 CSV / TSV 解析器 */
export function parseDelimited(text: string, delimiter: "," | "\t"): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function parseDataset(
  raw: string,
  format: "auto" | "csv" | "tsv" | "json" = "auto",
): DataTable {
  const trimmed = raw.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    return { columns: [], rows: [], sourceFormat: "csv" };
  }

  let detected: "csv" | "tsv" | "json" = format === "auto" ? "csv" : format;
  if (format === "auto") {
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      detected = "json";
    } else {
      const firstLine = trimmed.split(/\r?\n/, 1)[0] || "";
      const tabs = (firstLine.match(/\t/g) || []).length;
      const commas = (firstLine.match(/,/g) || []).length;
      detected = tabs > commas ? "tsv" : "csv";
    }
  }

  if (detected === "json") {
    const parsed = JSON.parse(trimmed);
    const arr: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object"
        ? [parsed]
        : [];
    const colSet = new Set<string>();
    for (const item of arr) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        for (const k of Object.keys(item as Record<string, unknown>)) colSet.add(k);
      }
    }
    const columns = Array.from(colSet);
    const rows = arr
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
      .map((obj) => {
        const rec: Record<string, CellValue> = {};
        for (const col of columns) {
          const val = obj[col];
          rec[col] =
            val !== null && typeof val === "object" ? JSON.stringify(val) : coerceCell(val);
        }
        return rec;
      });
    return { columns, rows, sourceFormat: "json" };
  }

  const grid = parseDelimited(trimmed, detected === "tsv" ? "\t" : ",");
  if (!grid.length) return { columns: [], rows: [], sourceFormat: detected };

  const rawHeaders = grid[0].map((h, idx) => h.trim() || `col_${idx + 1}`);
  const seen = new Map<string, number>();
  const columns = rawHeaders.map((h) => {
    const n = seen.get(h) || 0;
    seen.set(h, n + 1);
    return n === 0 ? h : `${h}_${n + 1}`;
  });

  const rows: Array<Record<string, CellValue>> = [];
  for (let i = 1; i < grid.length; i++) {
    const line = grid[i];
    const rec: Record<string, CellValue> = {};
    for (let c = 0; c < columns.length; c++) {
      rec[columns[c]] = coerceCell(line[c] ?? "");
    }
    rows.push(rec);
  }
  return { columns, rows, sourceFormat: detected };
}

export function quantileSorted(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const weight = pos - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/;

export function profileColumns(table: DataTable): ColumnProfile[] {
  const total = table.rows.length;
  return table.columns.map((name) => {
    const nonNullVals: CellValue[] = [];
    const freq = new Map<string, number>();
    let numCount = 0;
    let boolCount = 0;
    let dateCount = 0;
    const nums: number[] = [];

    for (const row of table.rows) {
      const v = row[name];
      if (v === null || v === undefined || v === "") continue;
      nonNullVals.push(v);
      const key = String(v);
      freq.set(key, (freq.get(key) || 0) + 1);
      if (typeof v === "number") {
        numCount++;
        nums.push(v);
      } else if (typeof v === "boolean") {
        boolCount++;
      } else if (typeof v === "string" && ISO_DATE_RE.test(v)) {
        dateCount++;
      }
    }

    const nonNull = nonNullVals.length;
    const missing = total - nonNull;
    const missingPct = total ? Math.round((missing / total) * 1000) / 10 : 0;

    let type: InferredType = "string";
    if (nonNull > 0) {
      if (numCount / nonNull >= 0.85) type = "number";
      else if (boolCount / nonNull >= 0.85) type = "boolean";
      else if (dateCount / nonNull >= 0.85) type = "date";
    }

    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({ value, count }));

    let numeric: ColumnProfile["numeric"];
    if (type === "number" && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      const n = sorted.length;
      const sum = sorted.reduce((acc, x) => acc + x, 0);
      const mean = sum / n;
      const variance =
        n > 1 ? sorted.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) : 0;
      const stdDev = Math.sqrt(variance);
      const q1 = quantileSorted(sorted, 0.25);
      const median = quantileSorted(sorted, 0.5);
      const q3 = quantileSorted(sorted, 0.75);
      const iqr = q3 - q1;
      const loFence = q1 - 1.5 * iqr;
      const hiFence = q3 + 1.5 * iqr;
      const outlierCount = sorted.filter((x) => x < loFence || x > hiFence).length;
      let skewness = 0;
      if (n > 2 && stdDev > 0) {
        const m3 = sorted.reduce((acc, x) => acc + ((x - mean) / stdDev) ** 3, 0) / n;
        skewness = Math.round(m3 * 1000) / 1000;
      }
      numeric = {
        min: sorted[0],
        q1,
        median,
        q3,
        max: sorted[n - 1],
        mean,
        variance,
        stdDev,
        skewness,
        outlierCount,
        sum,
      };
    }

    return {
      name,
      type,
      total,
      nonNull,
      missing,
      missingPct,
      unique: freq.size,
      topValues,
      numeric,
    };
  });
}

export function extractNumericValues(table: DataTable, column: string): number[] {
  const out: number[] = [];
  for (const row of table.rows) {
    const v = row[column];
    if (typeof v === "number" && Number.isFinite(v)) out.push(v);
  }
  return out;
}

export function computeHistogram(values: number[], requestedBins?: number): HistogramBin[] {
  if (!values.length) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (min === max) {
    return [{ start: min - 0.5, end: max + 0.5, count: sorted.length }];
  }
  let k = requestedBins || 0;
  if (!k) {
    const q1 = quantileSorted(sorted, 0.25);
    const q3 = quantileSorted(sorted, 0.75);
    const iqr = q3 - q1;
    if (iqr > 0) {
      const h = (2 * iqr) / Math.cbrt(sorted.length);
      k = Math.ceil((max - min) / h);
    } else {
      k = Math.ceil(Math.log2(sorted.length) + 1);
    }
    k = Math.max(4, Math.min(20, k));
  }
  const width = (max - min) / k;
  const bins: HistogramBin[] = Array.from({ length: k }, (_, i) => ({
    start: min + i * width,
    end: i === k - 1 ? max : min + (i + 1) * width,
    count: 0,
  }));
  for (const v of sorted) {
    const idx = Math.min(k - 1, Math.floor((v - min) / width));
    bins[idx].count++;
  }
  return bins;
}

export function linearRegression(xs: number[], ys: number[]): RegressionResult | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
  const r2 = r * r;
  const sign = intercept >= 0 ? "+" : "-";
  const equation = `y = ${slope.toFixed(3)}x ${sign} ${Math.abs(intercept).toFixed(3)}`;
  return { n, slope, intercept, r, r2, equation };
}

export function correlationMatrix(
  table: DataTable,
  numericCols: string[],
): { columns: string[]; matrix: number[][] } {
  const cols = numericCols.slice(0, 10);
  const m = cols.length;
  const matrix: number[][] = Array.from({ length: m }, () => Array(m).fill(0));
  for (let i = 0; i < m; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < m; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of table.rows) {
        const a = row[cols[i]];
        const b = row[cols[j]];
        if (typeof a === "number" && typeof b === "number") {
          xs.push(a);
          ys.push(b);
        }
      }
      const reg = linearRegression(xs, ys);
      const r = reg ? Math.max(-1, Math.min(1, reg.r)) : 0;
      matrix[i][j] = r;
      matrix[j][i] = r;
    }
  }
  return { columns: cols, matrix };
}

export function filterRows(table: DataTable, rules: FilterRule[]): DataTable {
  if (!rules.length) return table;
  const filtered = table.rows.filter((row) =>
    rules.every((rule) => {
      const raw = row[rule.column];
      if (rule.op === "empty") return raw === null || raw === undefined || raw === "";
      if (rule.op === "not_empty") return raw !== null && raw !== undefined && raw !== "";
      const targetStr = rule.value.trim();
      if (raw === null || raw === undefined) return false;
      const numVal = typeof raw === "number" ? raw : Number(raw);
      const targetNum = Number(targetStr);
      const bothNum =
        targetStr !== "" && Number.isFinite(numVal) && Number.isFinite(targetNum);

      switch (rule.op) {
        case "=":
          return bothNum ? numVal === targetNum : String(raw).toLowerCase() === targetStr.toLowerCase();
        case "!=":
          return bothNum ? numVal !== targetNum : String(raw).toLowerCase() !== targetStr.toLowerCase();
        case ">":
          return bothNum ? numVal > targetNum : String(raw) > targetStr;
        case ">=":
          return bothNum ? numVal >= targetNum : String(raw) >= targetStr;
        case "<":
          return bothNum ? numVal < targetNum : String(raw) < targetStr;
        case "<=":
          return bothNum ? numVal <= targetNum : String(raw) <= targetStr;
        case "contains":
          return String(raw).toLowerCase().includes(targetStr.toLowerCase());
        case "not_contains":
          return !String(raw).toLowerCase().includes(targetStr.toLowerCase());
        default:
          return true;
      }
    }),
  );
  return { ...table, rows: filtered };
}

export function deduplicateRows(table: DataTable): { table: DataTable; removed: number } {
  const seen = new Set<string>();
  const rows: Array<Record<string, CellValue>> = [];
  for (const row of table.rows) {
    const key = table.columns.map((c) => JSON.stringify(row[c] ?? null)).join("\u001f");
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
  }
  return { table: { ...table, rows }, removed: table.rows.length - rows.length };
}

export function groupAggregate(
  table: DataTable,
  groupCol: string,
  valueCol: string,
  agg: AggFn,
): GroupAggRow[] {
  const buckets = new Map<string, { count: number; nums: number[] }>();
  for (const row of table.rows) {
    const g = row[groupCol] === null || row[groupCol] === undefined ? "(空)" : String(row[groupCol]);
    let entry = buckets.get(g);
    if (!entry) {
      entry = { count: 0, nums: [] };
      buckets.set(g, entry);
    }
    entry.count++;
    const v = row[valueCol];
    if (typeof v === "number" && Number.isFinite(v)) entry.nums.push(v);
  }

  const out: GroupAggRow[] = [];
  for (const [group, { count, nums }] of buckets.entries()) {
    let value = count;
    if (agg === "sum") value = nums.reduce((a, b) => a + b, 0);
    else if (agg === "avg") value = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    else if (agg === "min") value = nums.length ? Math.min(...nums) : 0;
    else if (agg === "max") value = nums.length ? Math.max(...nums) : 0;
    out.push({ group, count, value });
  }
  return out.sort((a, b) => b.value - a.value);
}

export function serializeCsv(table: DataTable): string {
  const esc = (v: CellValue): string => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [table.columns.map(esc).join(",")];
  for (const row of table.rows) {
    lines.push(table.columns.map((c) => esc(row[c] ?? null)).join(","));
  }
  return lines.join("\r\n");
}

export function buildDataReportMarkdown(
  title: string,
  table: DataTable,
  profiles: ColumnProfile[],
): string {
  const lines = [
    `# 🔬 数据统计分析报告：${title}`,
    "",
    `- 样本行数：${table.rows.length}`,
    `- 字段列数：${table.columns.length}`,
    `- 原始格式：${table.sourceFormat.toUpperCase()}`,
    "",
    "## 字段概览与描述统计",
    "",
    "| 字段 | 类型 | 缺失率 | 唯一值 | 均值 / 频次最高 | 中位数 | 标准差 | 异常值(IQR) |",
    "| --- | --- | ---: | ---: | --- | ---: | ---: | ---: |",
  ];

  for (const p of profiles) {
    if (p.numeric) {
      lines.push(
        `| ${p.name} | ${p.type} | ${p.missingPct}% | ${p.unique} | ${p.numeric.mean.toFixed(2)} | ${p.numeric.median.toFixed(2)} | ${p.numeric.stdDev.toFixed(2)} | ${p.numeric.outlierCount} |`,
      );
    } else {
      const top = p.topValues[0] ? `${p.topValues[0].value} (${p.topValues[0].count})` : "-";
      lines.push(`| ${p.name} | ${p.type} | ${p.missingPct}% | ${p.unique} | ${top} | - | - | - |`);
    }
  }
  return lines.join("\n");
}

export const SAMPLE_DATASETS: Array<{ id: string; label: string; csv: string }> = [
  {
    id: "study",
    label: "📚 学习时长与成绩回归",
    csv: [
      "student,group,study_hours,sleep_hours,mock_score,final_score",
      "林深,理科班,5.2,7.5,76,81",
      "苏晴,理科班,7.8,7.0,88,92",
      "周扬,文科班,4.1,8.0,68,72",
      "陈星,理科班,6.5,6.8,82,86",
      "许诺,文科班,8.4,7.2,91,95",
      "顾远,实验班,9.0,6.5,93,97",
      "沈溪,文科班,3.6,8.2,62,66",
      "陆明,实验班,7.2,7.4,85,89",
      "唐糖,理科班,5.9,7.1,79,83",
      "江北,实验班,8.1,6.9,89,94",
      "方舟,文科班,4.8,7.8,73,77",
      "白露,实验班,6.9,7.3,84,88",
    ].join("\n"),
  },
  {
    id: "sales",
    label: "🛒 电商渠道订单分析",
    csv: [
      "order_id,city,category,unit_price,quantity,discount,revenue",
      "ORD-101,上海,数码配件,199,2,0.95,378.1",
      "ORD-102,北京,桌面外设,599,1,1.0,599",
      "ORD-103,深圳,数码配件,129,4,0.9,464.4",
      "ORD-104,杭州,软件服务,288,1,1.0,288",
      "ORD-105,上海,桌面外设,899,1,0.92,827.08",
      "ORD-106,成都,效率书籍,68,5,0.85,289",
      "ORD-107,北京,软件服务,288,3,0.9,777.6",
      "ORD-108,深圳,桌面外设,1299,1,0.95,1234.05",
      "ORD-109,杭州,数码配件,159,3,1.0,477",
      "ORD-110,广州,效率书籍,89,2,1.0,178",
      "ORD-111,上海,软件服务,499,2,0.9,898.2",
      "ORD-112,深圳,桌面外设,699,2,0.92,1286.16",
    ].join("\n"),
  },
  {
    id: "climate",
    label: "🌤️ 城市空气与气温监测",
    csv: [
      "date,city,temp_c,humidity,wind_kmh,pm25,aqi",
      "2026-12-01,青岛,6.2,58,18,22,34",
      "2026-12-02,青岛,5.1,62,21,19,30",
      "2026-12-03,北京,1.4,35,12,58,79",
      "2026-12-04,北京,-0.8,31,26,24,38",
      "2026-12-05,上海,11.5,72,14,35,51",
      "2026-12-06,上海,12.8,68,16,29,43",
      "2026-12-07,深圳,21.3,76,11,26,40",
      "2026-12-08,深圳,22.0,74,13,24,37",
      "2026-12-09,成都,9.6,81,7,68,92",
      "2026-12-10,成都,10.2,79,8,61,84",
    ].join("\n"),
  },
];
