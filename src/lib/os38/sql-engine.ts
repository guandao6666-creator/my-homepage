/**
 * Guandao OS 1.9 · 纯 TypeScript 离线关系型 SQL 查询引擎（零外部依赖、零 eval）
 *
 * 支持真实多表 SQL 语法：
 * - SELECT [DISTINCT] ... FROM ... [INNER|LEFT JOIN ... ON ...] [WHERE ...] [GROUP BY ...] [HAVING ...] [ORDER BY ...] [LIMIT ... OFFSET ...]
 * - 标量函数：UPPER / LOWER / LENGTH / ROUND / ABS / COALESCE / SUBSTR
 * - 聚合函数：COUNT(*) / COUNT(col) / SUM / AVG / MIN / MAX
 * - DDL / DML：CREATE TABLE / INSERT INTO / UPDATE ... SET ... WHERE / DELETE FROM / DROP TABLE
 */

export type SqlScalar = string | number | boolean | null;
export type SqlRow = Record<string, SqlScalar>;

export interface SqlTable {
  name: string;
  columns: string[];
  rows: SqlRow[];
}

export interface SqlResult {
  kind: "rows" | "status";
  columns: string[];
  rows: SqlRow[];
  affectedRows: number;
  message: string;
  elapsedMs: number;
}

type TokKind = "ident" | "number" | "string" | "op" | "punct" | "eof";
interface Token {
  kind: TokKind;
  value: string;
  upper: string;
}

function tokenize(sql: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      let val = "";
      while (i < sql.length) {
        if (sql[i] === q) {
          if (sql[i + 1] === q) {
            val += q;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        val += sql[i++];
      }
      out.push({ kind: q === "'" ? "string" : "ident", value: val, upper: val.toUpperCase() });
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(sql[i + 1] || ""))) {
      let num = "";
      while (i < sql.length && /[\d.]/.test(sql[i])) num += sql[i++];
      out.push({ kind: "number", value: num, upper: num });
      continue;
    }
    if (/[a-zA-Z_\u4e00-\u9fff]/.test(ch)) {
      let id = "";
      while (i < sql.length && /[a-zA-Z0-9_\u4e00-\u9fff]/.test(sql[i])) id += sql[i++];
      out.push({ kind: "ident", value: id, upper: id.toUpperCase() });
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (["!=", "<>", "<=", ">=", "||"].includes(two)) {
      out.push({ kind: "op", value: two, upper: two });
      i += 2;
      continue;
    }
    if ("=<>+-*/%".includes(ch)) {
      out.push({ kind: "op", value: ch, upper: ch });
      i++;
      continue;
    }
    if ("(),.;*".includes(ch)) {
      out.push({ kind: "punct", value: ch, upper: ch });
      i++;
      continue;
    }
    throw new Error(`无法识别的 SQL 字符: "${ch}"`);
  }
  out.push({ kind: "eof", value: "", upper: "" });
  return out;
}

type Expr =
  | { type: "lit"; value: SqlScalar }
  | { type: "col"; table?: string; name: string }
  | { type: "star"; table?: string }
  | { type: "unary"; op: "NOT" | "-"; expr: Expr }
  | { type: "bin"; op: string; left: Expr; right: Expr }
  | { type: "is_null"; expr: Expr; negated: boolean }
  | { type: "in"; expr: Expr; list: Expr[]; negated: boolean }
  | { type: "between"; expr: Expr; lo: Expr; hi: Expr; negated: boolean }
  | { type: "call"; fn: string; args: Expr[]; distinct?: boolean };

const AGG_FNS = new Set(["COUNT", "SUM", "AVG", "MIN", "MAX"]);

class Parser {
  pos = 0;
  constructor(private toks: Token[]) {}
  peek(offset = 0): Token {
    return this.toks[this.pos + offset] || this.toks[this.toks.length - 1];
  }
  next(): Token {
    return this.toks[this.pos++];
  }
  matchKw(kw: string): boolean {
    if (this.peek().kind === "ident" && this.peek().upper === kw) {
      this.pos++;
      return true;
    }
    return false;
  }
  expectKw(kw: string) {
    if (!this.matchKw(kw)) throw new Error(`期望关键字 ${kw}，实际遇到 "${this.peek().value || "EOF"}"`);
  }
  matchPunct(p: string): boolean {
    if ((this.peek().kind === "punct" || this.peek().kind === "op") && this.peek().value === p) {
      this.pos++;
      return true;
    }
    return false;
  }
  expectPunct(p: string) {
    if (!this.matchPunct(p)) throw new Error(`期望 "${p}"，实际遇到 "${this.peek().value || "EOF"}"`);
  }
  expectIdent(): string {
    const t = this.peek();
    if (t.kind !== "ident") throw new Error(`期望标识符，实际遇到 "${t.value || "EOF"}"`);
    this.pos++;
    return t.value;
  }

  parseExpr(): Expr {
    return this.parseOr();
  }
  parseOr(): Expr {
    let left = this.parseAnd();
    while (this.matchKw("OR")) {
      left = { type: "bin", op: "OR", left, right: this.parseAnd() };
    }
    return left;
  }
  parseAnd(): Expr {
    let left = this.parseNot();
    while (this.matchKw("AND")) {
      left = { type: "bin", op: "AND", left, right: this.parseNot() };
    }
    return left;
  }
  parseNot(): Expr {
    if (this.matchKw("NOT")) return { type: "unary", op: "NOT", expr: this.parseNot() };
    return this.parseCmp();
  }
  parseCmp(): Expr {
    let left = this.parseAdd();
    if (this.matchKw("IS")) {
      const negated = this.matchKw("NOT");
      this.expectKw("NULL");
      return { type: "is_null", expr: left, negated };
    }
    let negated = false;
    if (this.peek().kind === "ident" && this.peek().upper === "NOT") {
      const nxt = this.peek(1).upper;
      if (nxt === "IN" || nxt === "LIKE" || nxt === "BETWEEN") {
        this.next();
        negated = true;
      }
    }
    if (this.matchKw("IN")) {
      this.expectPunct("(");
      const list: Expr[] = [];
      if (!this.matchPunct(")")) {
        do {
          list.push(this.parseExpr());
        } while (this.matchPunct(","));
        this.expectPunct(")");
      }
      return { type: "in", expr: left, list, negated };
    }
    if (this.matchKw("BETWEEN")) {
      const lo = this.parseAdd();
      this.expectKw("AND");
      const hi = this.parseAdd();
      return { type: "between", expr: left, lo, hi, negated };
    }
    if (this.matchKw("LIKE")) {
      const right = this.parseAdd();
      const expr: Expr = { type: "bin", op: "LIKE", left, right };
      return negated ? { type: "unary", op: "NOT", expr } : expr;
    }
    const t = this.peek();
    if (t.kind === "op" && ["=", "!=", "<>", "<", "<=", ">", ">="].includes(t.value)) {
      this.next();
      return { type: "bin", op: t.value, left, right: this.parseAdd() };
    }
    return left;
  }
  parseAdd(): Expr {
    let left = this.parseMul();
    while (this.peek().kind === "op" && ["+", "-", "||"].includes(this.peek().value)) {
      const op = this.next().value;
      left = { type: "bin", op, left, right: this.parseMul() };
    }
    return left;
  }
  parseMul(): Expr {
    let left = this.parsePrimary();
    while (this.peek().kind === "op" && ["*", "/", "%"].includes(this.peek().value)) {
      const op = this.next().value;
      left = { type: "bin", op, left, right: this.parsePrimary() };
    }
    return left;
  }
  parsePrimary(): Expr {
    const t = this.peek();
    if (t.kind === "op" && t.value === "-") {
      this.next();
      return { type: "unary", op: "-", expr: this.parsePrimary() };
    }
    if (t.kind === "op" && t.value === "*") {
      this.next();
      return { type: "star" };
    }
    if (this.matchPunct("(")) {
      const e = this.parseExpr();
      this.expectPunct(")");
      return e;
    }
    if (t.kind === "number") {
      this.next();
      return { type: "lit", value: Number(t.value) };
    }
    if (t.kind === "string") {
      this.next();
      return { type: "lit", value: t.value };
    }
    if (t.kind === "ident") {
      if (t.upper === "NULL") {
        this.next();
        return { type: "lit", value: null };
      }
      if (t.upper === "TRUE" || t.upper === "FALSE") {
        this.next();
        return { type: "lit", value: t.upper === "TRUE" };
      }
      this.next();
      if (this.matchPunct("(")) {
        const distinct = this.matchKw("DISTINCT");
        const args: Expr[] = [];
        if (!this.matchPunct(")")) {
          do {
            args.push(this.parseExpr());
          } while (this.matchPunct(","));
          this.expectPunct(")");
        }
        return { type: "call", fn: t.upper, args, distinct };
      }
      if (this.matchPunct(".")) {
        if (this.matchPunct("*")) return { type: "star", table: t.value };
        const col = this.expectIdent();
        return { type: "col", table: t.value, name: col };
      }
      return { type: "col", name: t.value };
    }
    throw new Error(`语法错误：意外的标记 "${t.value || "EOF"}"`);
  }
}

function hasAggregate(expr: Expr): boolean {
  switch (expr.type) {
    case "call":
      return AGG_FNS.has(expr.fn) || expr.args.some(hasAggregate);
    case "bin":
      return hasAggregate(expr.left) || hasAggregate(expr.right);
    case "unary":
    case "is_null":
      return hasAggregate(expr.expr);
    case "in":
      return hasAggregate(expr.expr) || expr.list.some(hasAggregate);
    case "between":
      return hasAggregate(expr.expr) || hasAggregate(expr.lo) || hasAggregate(expr.hi);
    default:
      return false;
  }
}

function likeMatch(str: string, pattern: string): boolean {
  const esc = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${esc}$`, "is").test(str);
}

function resolveCol(row: Record<string, SqlScalar>, table: string | undefined, name: string): SqlScalar {
  if (table) {
    const qualified = `${table.toLowerCase()}.${name.toLowerCase()}`;
    if (qualified in row) return row[qualified];
  }
  const low = name.toLowerCase();
  if (low in row) return row[low];
  for (const k of Object.keys(row)) {
    if (k.endsWith(`.${low}`)) return row[k];
  }
  return null;
}

function evalExpr(expr: Expr, row: Record<string, SqlScalar>, groupRows?: Array<Record<string, SqlScalar>>): SqlScalar {
  switch (expr.type) {
    case "lit":
      return expr.value;
    case "col":
      return resolveCol(row, expr.table, expr.name);
    case "star":
      return "*";
    case "unary": {
      const v = evalExpr(expr.expr, row, groupRows);
      if (expr.op === "NOT") return !v;
      return v === null ? null : -Number(v);
    }
    case "is_null": {
      const v = evalExpr(expr.expr, row, groupRows);
      return expr.negated ? v !== null : v === null;
    }
    case "in": {
      const v = evalExpr(expr.expr, row, groupRows);
      const hit = expr.list.some((item) => evalExpr(item, row, groupRows) === v);
      return expr.negated ? !hit : hit;
    }
    case "between": {
      const v = evalExpr(expr.expr, row, groupRows);
      const lo = evalExpr(expr.lo, row, groupRows);
      const hi = evalExpr(expr.hi, row, groupRows);
      if (v === null || lo === null || hi === null) return false;
      const ok = v >= lo && v <= hi;
      return expr.negated ? !ok : ok;
    }
    case "bin": {
      if (expr.op === "AND") return Boolean(evalExpr(expr.left, row, groupRows)) && Boolean(evalExpr(expr.right, row, groupRows));
      if (expr.op === "OR") return Boolean(evalExpr(expr.left, row, groupRows)) || Boolean(evalExpr(expr.right, row, groupRows));
      const l = evalExpr(expr.left, row, groupRows);
      const r = evalExpr(expr.right, row, groupRows);
      if (expr.op === "LIKE") return l !== null && r !== null && likeMatch(String(l), String(r));
      if (expr.op === "||") return `${l ?? ""}${r ?? ""}`;
      if (expr.op === "=") return l === r;
      if (expr.op === "!=" || expr.op === "<>") return l !== r;
      if (l === null || r === null) return null;
      if (expr.op === "<") return l < r;
      if (expr.op === "<=") return l <= r;
      if (expr.op === ">") return l > r;
      if (expr.op === ">=") return l >= r;
      const ln = Number(l);
      const rn = Number(r);
      if (expr.op === "+") return ln + rn;
      if (expr.op === "-") return ln - rn;
      if (expr.op === "*") return ln * rn;
      if (expr.op === "/") return rn === 0 ? null : ln / rn;
      if (expr.op === "%") return rn === 0 ? null : ln % rn;
      return null;
    }
    case "call": {
      if (AGG_FNS.has(expr.fn)) {
        const rows = groupRows || [row];
        if (expr.fn === "COUNT") {
          if (!expr.args.length || expr.args[0].type === "star") return rows.length;
          const vals = rows.map((r) => evalExpr(expr.args[0], r)).filter((v) => v !== null);
          return expr.distinct ? new Set(vals).size : vals.length;
        }
        const rawVals = rows.map((r) => evalExpr(expr.args[0], r)).filter((v) => v !== null);
        const vals = expr.distinct ? Array.from(new Set(rawVals)) : rawVals;
        if (!vals.length) return null;
        if (expr.fn === "SUM") return vals.reduce<number>((a, b) => a + Number(b), 0);
        if (expr.fn === "AVG") return vals.reduce<number>((a, b) => a + Number(b), 0) / vals.length;
        if (expr.fn === "MIN") return vals.reduce((a, b) => (a < b ? a : b));
        if (expr.fn === "MAX") return vals.reduce((a, b) => (a > b ? a : b));
      }
      const args = expr.args.map((a) => evalExpr(a, row, groupRows));
      switch (expr.fn) {
        case "UPPER": return args[0] === null ? null : String(args[0]).toUpperCase();
        case "LOWER": return args[0] === null ? null : String(args[0]).toLowerCase();
        case "LENGTH": return args[0] === null ? null : String(args[0]).length;
        case "ABS": return args[0] === null ? null : Math.abs(Number(args[0]));
        case "ROUND": {
          if (args[0] === null) return null;
          const d = Number(args[1] ?? 0);
          const m = Math.pow(10, d);
          return Math.round(Number(args[0]) * m) / m;
        }
        case "COALESCE":
          return args.find((a) => a !== null && a !== undefined) ?? null;
        case "SUBSTR": {
          if (args[0] === null) return null;
          const s = String(args[0]);
          const start = Math.max(0, Number(args[1] ?? 1) - 1);
          const len = args[2] !== undefined ? Number(args[2]) : s.length;
          return s.slice(start, start + len);
        }
        default:
          throw new Error(`不支持的 SQL 函数: ${expr.fn}`);
      }
    }
  }
}

function defaultAlias(expr: Expr, idx: number): string {
  if (expr.type === "col") return expr.name;
  if (expr.type === "call") return `${expr.fn.toLowerCase()}_${idx + 1}`;
  return `col_${idx + 1}`;
}

export class InMemorySqlDb {
  private tables = new Map<string, SqlTable>();

  loadTable(name: string, columns: string[], rows: SqlRow[]) {
    this.tables.set(name.toLowerCase(), {
      name,
      columns: [...columns],
      rows: rows.map((r) => ({ ...r })),
    });
  }

  listTables(): SqlTable[] {
    return Array.from(this.tables.values());
  }

  getTable(name: string): SqlTable {
    const tbl = this.tables.get(name.toLowerCase());
    if (!tbl) throw new Error(`数据表 "${name}" 不存在`);
    return tbl;
  }

  execute(rawSql: string): SqlResult {
    const t0 = performance.now();
    const cleaned = rawSql.trim().replace(/;+\s*$/, "");
    if (!cleaned) throw new Error("请输入 SQL 语句");
    const toks = tokenize(cleaned);
    const p = new Parser(toks);
    const head = p.peek().upper;

    if (head === "SELECT") return this.execSelect(p, t0);
    if (head === "CREATE") return this.execCreate(p, t0);
    if (head === "INSERT") return this.execInsert(p, t0);
    if (head === "UPDATE") return this.execUpdate(p, t0);
    if (head === "DELETE") return this.execDelete(p, t0);
    if (head === "DROP") return this.execDrop(p, t0);
    throw new Error(`不支持的 SQL 语句类型: "${p.peek().value}"`);
  }

  private execCreate(p: Parser, t0: number): SqlResult {
    p.expectKw("CREATE");
    p.expectKw("TABLE");
    const ifNot = p.matchKw("IF") && (p.expectKw("NOT"), p.expectKw("EXISTS"), true);
    const name = p.expectIdent();
    p.expectPunct("(");
    const cols: string[] = [];
    while (!p.matchPunct(")")) {
      const colName = p.expectIdent();
      cols.push(colName);
      // skip column type & constraints until comma or ')'
      let depth = 0;
      while (p.peek().kind !== "eof") {
        if (p.peek().value === "(") depth++;
        else if (p.peek().value === ")") {
          if (depth === 0) break;
          depth--;
        } else if (p.peek().value === "," && depth === 0) {
          p.next();
          break;
        }
        p.next();
      }
    }
    if (!this.tables.has(name.toLowerCase()) || !ifNot) {
      this.tables.set(name.toLowerCase(), { name, columns: cols, rows: [] });
    }
    return {
      kind: "status",
      columns: [],
      rows: [],
      affectedRows: 0,
      message: `已创建数据表 ${name}（${cols.length} 列）`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  private execInsert(p: Parser, t0: number): SqlResult {
    p.expectKw("INSERT");
    p.expectKw("INTO");
    const tbl = this.getTable(p.expectIdent());
    let cols = tbl.columns;
    if (p.matchPunct("(")) {
      cols = [];
      do {
        cols.push(p.expectIdent());
      } while (p.matchPunct(","));
      p.expectPunct(")");
    }
    p.expectKw("VALUES");
    let inserted = 0;
    do {
      p.expectPunct("(");
      const vals: SqlScalar[] = [];
      if (!p.matchPunct(")")) {
        do {
          vals.push(evalExpr(p.parseExpr(), {}));
        } while (p.matchPunct(","));
        p.expectPunct(")");
      }
      const row: SqlRow = {};
      for (const c of tbl.columns) row[c] = null;
      cols.forEach((c, i) => {
        row[c] = vals[i] ?? null;
      });
      tbl.rows.push(row);
      inserted++;
    } while (p.matchPunct(","));
    return {
      kind: "status",
      columns: [],
      rows: [],
      affectedRows: inserted,
      message: `已向 ${tbl.name} 插入 ${inserted} 条记录`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  private execUpdate(p: Parser, t0: number): SqlResult {
    p.expectKw("UPDATE");
    const tbl = this.getTable(p.expectIdent());
    p.expectKw("SET");
    const assigns: Array<{ col: string; expr: Expr }> = [];
    do {
      const col = p.expectIdent();
      p.expectPunct("=");
      assigns.push({ col, expr: p.parseExpr() });
    } while (p.matchPunct(","));
    const where = p.matchKw("WHERE") ? p.parseExpr() : null;
    let count = 0;
    for (const row of tbl.rows) {
      const ctxRow: Record<string, SqlScalar> = {};
      for (const [k, v] of Object.entries(row)) ctxRow[k.toLowerCase()] = v;
      if (!where || Boolean(evalExpr(where, ctxRow))) {
        for (const a of assigns) row[a.col] = evalExpr(a.expr, ctxRow);
        count++;
      }
    }
    return {
      kind: "status",
      columns: [],
      rows: [],
      affectedRows: count,
      message: `已更新 ${tbl.name} 中的 ${count} 条记录`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  private execDelete(p: Parser, t0: number): SqlResult {
    p.expectKw("DELETE");
    p.expectKw("FROM");
    const tbl = this.getTable(p.expectIdent());
    const where = p.matchKw("WHERE") ? p.parseExpr() : null;
    const before = tbl.rows.length;
    tbl.rows = tbl.rows.filter((row) => {
      if (!where) return false;
      const ctxRow: Record<string, SqlScalar> = {};
      for (const [k, v] of Object.entries(row)) ctxRow[k.toLowerCase()] = v;
      return !Boolean(evalExpr(where, ctxRow));
    });
    const removed = before - tbl.rows.length;
    return {
      kind: "status",
      columns: [],
      rows: [],
      affectedRows: removed,
      message: `已从 ${tbl.name} 删除 ${removed} 条记录`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  private execDrop(p: Parser, t0: number): SqlResult {
    p.expectKw("DROP");
    p.expectKw("TABLE");
    const ifExists = p.matchKw("IF") && (p.expectKw("EXISTS"), true);
    const name = p.expectIdent();
    if (!this.tables.delete(name.toLowerCase()) && !ifExists) {
      throw new Error(`数据表 "${name}" 不存在`);
    }
    return {
      kind: "status",
      columns: [],
      rows: [],
      affectedRows: 0,
      message: `已删除数据表 ${name}`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  private execSelect(p: Parser, t0: number): SqlResult {
    p.expectKw("SELECT");
    const distinct = p.matchKw("DISTINCT");
    const selectItems: Array<{ expr: Expr; alias?: string }> = [];
    do {
      const expr = p.parseExpr();
      let alias: string | undefined;
      if (p.matchKw("AS")) {
        alias = p.expectIdent();
      } else if (
        p.peek().kind === "ident" &&
        !["FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "INNER", "LEFT", "JOIN"].includes(
          p.peek().upper,
        )
      ) {
        alias = p.expectIdent();
      }
      selectItems.push({ expr, alias });
    } while (p.matchPunct(","));

    const CLAUSE_KWS = new Set(["WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "INNER", "LEFT", "JOIN", "ON"]);
    const readAlias = (): string | undefined => {
      if (p.matchKw("AS")) return p.expectIdent();
      if (p.peek().kind === "ident" && !CLAUSE_KWS.has(p.peek().upper)) return p.expectIdent();
      return undefined;
    };

    let combinedRows: Array<Record<string, SqlScalar>> = [{}];
    const tableSources: Array<{ alias: string; table: SqlTable }> = [];

    if (p.matchKw("FROM")) {
      const baseName = p.expectIdent();
      const baseTable = this.getTable(baseName);
      const baseAlias = (readAlias() || baseTable.name).toLowerCase();
      tableSources.push({ alias: baseAlias, table: baseTable });

      combinedRows = baseTable.rows.map((r) => {
        const obj: Record<string, SqlScalar> = {};
        for (const c of baseTable.columns) {
          const val = r[c] ?? null;
          obj[c.toLowerCase()] = val;
          obj[`${baseAlias}.${c.toLowerCase()}`] = val;
        }
        return obj;
      });

      while (
        p.peek().kind === "ident" &&
        (p.peek().upper === "JOIN" || p.peek().upper === "INNER" || p.peek().upper === "LEFT")
      ) {
        let isLeft = false;
        if (p.matchKw("LEFT")) {
          p.matchKw("OUTER");
          isLeft = true;
        } else {
          p.matchKw("INNER");
        }
        p.expectKw("JOIN");
        const jName = p.expectIdent();
        const jTable = this.getTable(jName);
        const jAlias = (readAlias() || jTable.name).toLowerCase();
        tableSources.push({ alias: jAlias, table: jTable });
        p.expectKw("ON");
        const onExpr = p.parseExpr();

        const nextRows: Array<Record<string, SqlScalar>> = [];
        for (const lr of combinedRows) {
          let matched = false;
          for (const rr of jTable.rows) {
            const merged: Record<string, SqlScalar> = { ...lr };
            for (const c of jTable.columns) {
              const val = rr[c] ?? null;
              merged[`${jAlias}.${c.toLowerCase()}`] = val;
              if (!(c.toLowerCase() in merged)) merged[c.toLowerCase()] = val;
            }
            if (Boolean(evalExpr(onExpr, merged))) {
              nextRows.push(merged);
              matched = true;
            }
          }
          if (!matched && isLeft) {
            const padded: Record<string, SqlScalar> = { ...lr };
            for (const c of jTable.columns) {
              padded[`${jAlias}.${c.toLowerCase()}`] = null;
              if (!(c.toLowerCase() in padded)) padded[c.toLowerCase()] = null;
            }
            nextRows.push(padded);
          }
        }
        combinedRows = nextRows;
      }
    }

    if (p.matchKw("WHERE")) {
      const whereExpr = p.parseExpr();
      combinedRows = combinedRows.filter((r) => Boolean(evalExpr(whereExpr, r)));
    }

    const groupExprs: Expr[] = [];
    if (p.matchKw("GROUP")) {
      p.expectKw("BY");
      do {
        groupExprs.push(p.parseExpr());
      } while (p.matchPunct(","));
    }
    const havingExpr = p.matchKw("HAVING") ? p.parseExpr() : null;

    const orderSpecs: Array<{ expr: Expr; desc: boolean }> = [];
    if (p.matchKw("ORDER")) {
      p.expectKw("BY");
      do {
        const expr = p.parseExpr();
        let desc = false;
        if (p.matchKw("DESC")) desc = true;
        else p.matchKw("ASC");
        orderSpecs.push({ expr, desc });
      } while (p.matchPunct(","));
    }

    let limitCount: number | null = null;
    let offsetCount = 0;
    if (p.matchKw("LIMIT")) {
      limitCount = Math.max(0, Number(evalExpr(p.parseExpr(), {})));
      if (p.matchKw("OFFSET")) {
        offsetCount = Math.max(0, Number(evalExpr(p.parseExpr(), {})));
      }
    }

    const isGrouped = groupExprs.length > 0 || selectItems.some((s) => hasAggregate(s.expr));
    let groups: Array<{ sample: Record<string, SqlScalar>; rows: Array<Record<string, SqlScalar>> }>;
    if (isGrouped) {
      if (groupExprs.length === 0) {
        groups = combinedRows.length ? [{ sample: combinedRows[0], rows: combinedRows }] : [{ sample: {}, rows: [] }];
      } else {
        const bucketMap = new Map<string, Array<Record<string, SqlScalar>>>();
        for (const r of combinedRows) {
          const key = JSON.stringify(groupExprs.map((ge) => evalExpr(ge, r)));
          const arr = bucketMap.get(key) || [];
          arr.push(r);
          bucketMap.set(key, arr);
        }
        groups = Array.from(bucketMap.values()).map((rows) => ({ sample: rows[0], rows }));
      }
      if (havingExpr) {
        groups = groups.filter((g) => Boolean(evalExpr(havingExpr, g.sample, g.rows)));
      }
    } else {
      groups = combinedRows.map((r) => ({ sample: r, rows: [r] }));
    }

    // Expand columns & project
    const outCols: string[] = [];
    const colBuilders: Array<{ name: string; evalFn: (sample: Record<string, SqlScalar>, rows: Array<Record<string, SqlScalar>>) => SqlScalar }> = [];
    selectItems.forEach((item, idx) => {
      if (item.expr.type === "star") {
        const wanted = item.expr.table?.toLowerCase();
        for (const src of tableSources) {
          if (wanted && src.alias !== wanted) continue;
          for (const c of src.table.columns) {
            const label = outCols.includes(c) ? `${src.alias}.${c}` : c;
            outCols.push(label);
            colBuilders.push({
              name: label,
              evalFn: (sample) => sample[`${src.alias}.${c.toLowerCase()}`] ?? null,
            });
          }
        }
      } else {
        const label = item.alias || defaultAlias(item.expr, idx);
        outCols.push(label);
        colBuilders.push({
          name: label,
          evalFn: (sample, rows) => evalExpr(item.expr, sample, rows),
        });
      }
    });

    type Projected = { row: SqlRow; sortKeys: SqlScalar[] };
    let projected: Projected[] = groups.map((g) => {
      const row: SqlRow = {};
      const ctxWithAliases: Record<string, SqlScalar> = { ...g.sample };
      for (const b of colBuilders) {
        const val = b.evalFn(g.sample, g.rows);
        row[b.name] = val;
        ctxWithAliases[b.name.toLowerCase()] = val;
      }
      const sortKeys = orderSpecs.map((os) => evalExpr(os.expr, ctxWithAliases, g.rows));
      return { row, sortKeys };
    });

    if (orderSpecs.length) {
      projected.sort((a, b) => {
        for (let i = 0; i < orderSpecs.length; i++) {
          const av = a.sortKeys[i];
          const bv = b.sortKeys[i];
          if (av === bv) continue;
          if (av === null) return 1;
          if (bv === null) return -1;
          const cmp =
            typeof av === "number" && typeof bv === "number"
              ? av - bv
              : String(av).localeCompare(String(bv), "zh-CN");
          if (cmp !== 0) return orderSpecs[i].desc ? -cmp : cmp;
        }
        return 0;
      });
    }

    let finalRows = projected.map((x) => x.row);
    if (distinct) {
      const seen = new Set<string>();
      finalRows = finalRows.filter((r) => {
        const k = JSON.stringify(outCols.map((c) => r[c] ?? null));
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    if (offsetCount > 0 || limitCount !== null) {
      finalRows = finalRows.slice(
        offsetCount,
        limitCount !== null ? offsetCount + limitCount : undefined,
      );
    }

    return {
      kind: "rows",
      columns: outCols,
      rows: finalRows,
      affectedRows: finalRows.length,
      message: `返回 ${finalRows.length} 行记录`,
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }
}

export function explainSqlPlan(sql: string): string[] {
  const up = sql.toUpperCase();
  const steps: string[] = [];
  if (up.includes("FROM")) steps.push("1. Table Scan — 扫描基础表记录");
  if (up.includes("JOIN")) steps.push("2. Nested-Loop Join — 按 ON 谓词关联多表");
  if (up.includes("WHERE")) steps.push("3. Filter — 按 WHERE 布尔表达式过滤行");
  if (up.includes("GROUP BY")) steps.push("4. Hash Aggregate — 按分组键聚合统计");
  if (up.includes("HAVING")) steps.push("5. Group Filter — 按 HAVING 过滤聚合组");
  if (up.includes("ORDER BY")) steps.push("6. Sort — 按排序键与方向执行内存排序");
  if (up.includes("DISTINCT")) steps.push("7. Deduplicate — 对投影结果执行去重");
  if (up.includes("LIMIT")) steps.push("8. Limit / Offset — 截取分页窗口");
  return steps.length ? steps : ["1. Direct Statement Execution"];
}

export interface SqlPresetDb {
  id: string;
  label: string;
  tables: Array<{ name: string; columns: string[]; rows: SqlRow[] }>;
  queries: Array<{ label: string; sql: string }>;
}

export const SQL_PRESET_DBS: SqlPresetDb[] = [
  {
    id: "ecommerce",
    label: "🛒 电商订单关系库",
    tables: [
      {
        name: "users",
        columns: ["id", "name", "city", "tier"],
        rows: [
          { id: 1, name: "林深", city: "上海", tier: "VIP" },
          { id: 2, name: "苏晴", city: "北京", tier: "PRO" },
          { id: 3, name: "周扬", city: "深圳", tier: "VIP" },
          { id: 4, name: "陈星", city: "杭州", tier: "FREE" },
          { id: 5, name: "许诺", city: "大连", tier: "PRO" },
        ],
      },
      {
        name: "orders",
        columns: ["id", "user_id", "category", "amount", "status"],
        rows: [
          { id: 101, user_id: 1, category: "外设", amount: 899, status: "paid" },
          { id: 102, user_id: 1, category: "软件", amount: 288, status: "paid" },
          { id: 103, user_id: 2, category: "外设", amount: 599, status: "paid" },
          { id: 104, user_id: 3, category: "图书", amount: 168, status: "paid" },
          { id: 105, user_id: 3, category: "外设", amount: 1299, status: "paid" },
          { id: 106, user_id: 4, category: "图书", amount: 89, status: "cancelled" },
        ],
      },
    ],
    queries: [
      {
        label: "各城市已支付 GMV 排行",
        sql: `SELECT u.city, COUNT(o.id) AS order_cnt, SUM(o.amount) AS gmv, ROUND(AVG(o.amount), 1) AS avg_order
FROM users u
INNER JOIN orders o ON u.id = o.user_id
WHERE o.status = 'paid'
GROUP BY u.city
ORDER BY gmv DESC;`,
      },
      {
        label: "找出未下单的潜客（LEFT JOIN）",
        sql: `SELECT u.id, u.name, u.city, u.tier
FROM users u
LEFT JOIN orders o ON u.id = o.user_id
WHERE o.id IS NULL;`,
      },
      {
        label: "品类营收汇总（HAVING 筛选）",
        sql: `SELECT category, COUNT(*) AS cnt, SUM(amount) AS total
FROM orders
WHERE status = 'paid'
GROUP BY category
HAVING SUM(amount) > 300
ORDER BY total DESC;`,
      },
    ],
  },
  {
    id: "campus",
    label: "🎓 校园成绩教务库",
    tables: [
      {
        name: "students",
        columns: ["id", "name", "major", "grade"],
        rows: [
          { id: 1, name: "顾远", major: "智能制造", grade: 2024 },
          { id: 2, name: "沈溪", major: "计算机", grade: 2024 },
          { id: 3, name: "陆明", major: "智能制造", grade: 2023 },
          { id: 4, name: "白露", major: "计算机", grade: 2023 },
        ],
      },
      {
        name: "scores",
        columns: ["student_id", "course", "score", "credit"],
        rows: [
          { student_id: 1, course: "线性代数", score: 94, credit: 4 },
          { student_id: 1, course: "控制工程", score: 89, credit: 3 },
          { student_id: 2, course: "线性代数", score: 91, credit: 4 },
          { student_id: 2, course: "算法设计", score: 96, credit: 4 },
          { student_id: 3, course: "控制工程", score: 84, credit: 3 },
          { student_id: 4, course: "算法设计", score: 88, credit: 4 },
        ],
      },
    ],
    queries: [
      {
        label: "每位同学的均分与最高分",
        sql: `SELECT s.name, s.major, COUNT(sc.course) AS courses, ROUND(AVG(sc.score), 1) AS avg_score, MAX(sc.score) AS top_score
FROM students s
INNER JOIN scores sc ON s.id = sc.student_id
GROUP BY s.name, s.major
ORDER BY avg_score DESC;`,
      },
      {
        label: "各专业平均成绩对比",
        sql: `SELECT s.major, ROUND(AVG(sc.score), 2) AS major_avg, COUNT(*) AS records
FROM students s
JOIN scores sc ON s.id = sc.student_id
GROUP BY s.major
ORDER BY major_avg DESC;`,
      },
    ],
  },
];
