/**
 * Guandao OS 1.9 · 高等数学、数值微积分、线性代数与概率统计引擎（零外部依赖、零 eval）
 *
 * 核心能力：
 * - CSP 安全递归下降数学表达式解析器（支持隐式乘法、右结合幂运算 ^、常用初等函数）
 * - 数值微积分：4 阶中心差分导数 f'(x)、复化辛普森定积分 ∫f(x)dx、区间寻根
 * - 线性代数：行列式 det(A)、逆矩阵 A^-1、转置 A^T、秩 Rank & RREF 行最简形、矩阵乘法、线性方程组 Ax=b
 * - 概率分布：正态分布 PDF/CDF（误差函数高精度近似）、二项分布 PMF、泊松分布 PMF
 */

type MathTok =
  | { k: "num"; v: number }
  | { k: "id"; v: string }
  | { k: "op"; v: string }
  | { k: "lp" }
  | { k: "rp" }
  | { k: "comma" }
  | { k: "eof" };

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign,
};

function tokenizeMath(input: string): MathTok[] {
  const s = input.replace(/\s+/g, "");
  const raw: MathTok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\d/.test(ch) || (ch === "." && /\d/.test(s[i + 1] || ""))) {
      let n = "";
      while (i < s.length && /[\d.]/.test(s[i])) n += s[i++];
      if ((s[i] === "e" || s[i] === "E") && /[+-]?\d/.test(s.slice(i + 1))) {
        n += s[i++];
        if (s[i] === "+" || s[i] === "-") n += s[i++];
        while (i < s.length && /\d/.test(s[i])) n += s[i++];
      }
      raw.push({ k: "num", v: Number(n) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = "";
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
      raw.push({ k: "id", v: id.toLowerCase() });
      continue;
    }
    if ("+-*/^".includes(ch)) {
      raw.push({ k: "op", v: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      raw.push({ k: "lp" });
      i++;
      continue;
    }
    if (ch === ")") {
      raw.push({ k: "rp" });
      i++;
      continue;
    }
    if (ch === ",") {
      raw.push({ k: "comma" });
      i++;
      continue;
    }
    throw new Error(`数学表达式包含无效字符: "${ch}"`);
  }

  // Insert implicit multiplication: e.g., 2x, 2sin(x), (x+1)(x-1), x(x+1)
  const out: MathTok[] = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const cur = raw[idx];
    const prev = out[out.length - 1];
    if (prev) {
      const prevIsVal = prev.k === "num" || prev.k === "rp" || (prev.k === "id" && !(prev.v in FUNCS));
      const curStartsVal = cur.k === "id" || cur.k === "lp";
      if (prevIsVal && curStartsVal) out.push({ k: "op", v: "*" });
    }
    out.push(cur);
  }
  out.push({ k: "eof" });
  return out;
}

type MathNode =
  | { t: "num"; v: number }
  | { t: "var" }
  | { t: "neg"; a: MathNode }
  | { t: "bin"; op: string; l: MathNode; r: MathNode }
  | { t: "fn"; name: string; arg: MathNode };

export function compileMathExpr(expr: string): (x: number) => number {
  const toks = tokenizeMath(expr);
  let pos = 0;
  const peek = () => toks[pos] || toks[toks.length - 1];
  const next = () => toks[pos++];

  const parseAdd = (): MathNode => {
    let left = parseMul();
    while (peek().k === "op" && ((peek() as { v: string }).v === "+" || (peek() as { v: string }).v === "-")) {
      const op = (next() as { v: string }).v;
      left = { t: "bin", op, l: left, r: parseMul() };
    }
    return left;
  };
  const parseMul = (): MathNode => {
    let left = parseUnary();
    while (peek().k === "op" && ((peek() as { v: string }).v === "*" || (peek() as { v: string }).v === "/")) {
      const op = (next() as { v: string }).v;
      left = { t: "bin", op, l: left, r: parseUnary() };
    }
    return left;
  };
  const parseUnary = (): MathNode => {
    if (peek().k === "op" && (peek() as { v: string }).v === "-") {
      next();
      return { t: "neg", a: parseUnary() };
    }
    if (peek().k === "op" && (peek() as { v: string }).v === "+") {
      next();
      return parseUnary();
    }
    return parsePow();
  };
  const parsePow = (): MathNode => {
    const base = parsePrimary();
    if (peek().k === "op" && (peek() as { v: string }).v === "^") {
      next();
      return { t: "bin", op: "^", l: base, r: parseUnary() };
    }
    return base;
  };
  const parsePrimary = (): MathNode => {
    const t = peek();
    if (t.k === "num") {
      next();
      return { t: "num", v: t.v };
    }
    if (t.k === "lp") {
      next();
      const inner = parseAdd();
      if (peek().k !== "rp") throw new Error("缺少右括号 )");
      next();
      return inner;
    }
    if (t.k === "id") {
      next();
      if (t.v === "x") return { t: "var" };
      if (t.v === "pi") return { t: "num", v: Math.PI };
      if (t.v === "e") return { t: "num", v: Math.E };
      if (t.v in FUNCS) {
        if (peek().k !== "lp") throw new Error(`函数 ${t.v} 后缺少括号`);
        next();
        const arg = parseAdd();
        if (peek().k !== "rp") throw new Error(`函数 ${t.v} 缺少右括号 )`);
        next();
        return { t: "fn", name: t.v, arg };
      }
      throw new Error(`未知变量或函数: ${t.v}`);
    }
    throw new Error("数学表达式语法不完整");
  };

  const ast = parseAdd();
  if (peek().k !== "eof") throw new Error("数学表达式存在多余字符");

  const evalNode = (n: MathNode, x: number): number => {
    switch (n.t) {
      case "num": return n.v;
      case "var": return x;
      case "neg": return -evalNode(n.a, x);
      case "fn": return FUNCS[n.name](evalNode(n.arg, x));
      case "bin": {
        const l = evalNode(n.l, x);
        const r = evalNode(n.r, x);
        if (n.op === "+") return l + r;
        if (n.op === "-") return l - r;
        if (n.op === "*") return l * r;
        if (n.op === "/") return l / r;
        if (n.op === "^") return Math.pow(l, r);
        return Number.NaN;
      }
    }
  };
  return (x: number) => evalNode(ast, x);
}

/** 4 阶中心差分数值求导 */
export function numericalDerivative(fn: (x: number) => number, x: number, h = 1e-4): number {
  return (-fn(x + 2 * h) + 8 * fn(x + h) - 8 * fn(x - h) + fn(x - 2 * h)) / (12 * h);
}

/** 复化辛普森 1/3 法则数值定积分 */
export function simpsonIntegral(
  fn: (x: number) => number,
  a: number,
  b: number,
  steps = 200,
): number {
  if (a === b) return 0;
  const n = Math.max(2, steps % 2 === 0 ? steps : steps + 1);
  const h = (b - a) / n;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < n; i++) {
    const y = fn(a + i * h);
    if (!Number.isFinite(y)) return Number.NaN;
    sum += (i % 2 === 0 ? 2 : 4) * y;
  }
  return (sum * h) / 3;
}

/** 区间扫描 + 二分法寻根 */
export function findRoots(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  samples = 300,
): number[] {
  const roots: number[] = [];
  const step = (xMax - xMin) / samples;
  let prevX = xMin;
  let prevY = fn(prevX);

  for (let i = 1; i <= samples; i++) {
    const curX = xMin + i * step;
    const curY = fn(curX);
    if (Number.isFinite(prevY) && Number.isFinite(curY)) {
      if (Math.abs(curY) < 1e-9) {
        roots.push(curX);
      } else if (prevY * curY < 0) {
        let lo = prevX;
        let hi = curX;
        let fLo = prevY;
        for (let iter = 0; iter < 40; iter++) {
          const mid = (lo + hi) / 2;
          const fMid = fn(mid);
          if (Math.abs(fMid) < 1e-10) {
            lo = hi = mid;
            break;
          }
          if (fLo * fMid < 0) hi = mid;
          else {
            lo = mid;
            fLo = fMid;
          }
        }
        roots.push((lo + hi) / 2);
      }
    }
    prevX = curX;
    prevY = curY;
  }

  // Deduplicate close roots
  const unique: number[] = [];
  for (const r of roots.sort((a, b) => a - b)) {
    if (!unique.length || Math.abs(r - unique[unique.length - 1]) > 1e-4) {
      unique.push(Math.round(r * 1e6) / 1e6);
    }
  }
  return unique.slice(0, 12);
}

/* ============================================================
   线性代数与矩阵运算
   ============================================================ */

export type Matrix = number[][];

export function parseMatrixText(raw: string): Matrix {
  const lines = raw
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new Error("矩阵不能为空");
  const rows = lines.map((line) =>
    line
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map((s) => {
        const n = Number(s);
        if (!Number.isFinite(n)) throw new Error(`无效矩阵数值: "${s}"`);
        return n;
      }),
  );
  const cols = rows[0].length;
  if (!cols || rows.some((r) => r.length !== cols)) {
    throw new Error("矩阵每行列数必须一致");
  }
  return rows;
}

export function formatMatrix(m: Matrix, digits = 4): string {
  return m
    .map((row) =>
      row
        .map((v) => {
          const clean = Math.abs(v) < 1e-10 ? 0 : Number(v.toFixed(digits));
          return String(clean).padStart(8);
        })
        .join("  "),
    )
    .join("\n");
}

export function matrixTranspose(a: Matrix): Matrix {
  const r = a.length;
  const c = a[0].length;
  return Array.from({ length: c }, (_, j) => Array.from({ length: r }, (_, i) => a[i][j]));
}

export function matrixTrace(a: Matrix): number | null {
  if (a.length !== a[0].length) return null;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i][i];
  return s;
}

export function matrixMultiply(a: Matrix, b: Matrix): Matrix {
  if (a[0].length !== b.length) {
    throw new Error(`矩阵维度不匹配：${a.length}×${a[0].length} 无法乘以 ${b.length}×${b[0].length}`);
  }
  const m = a.length;
  const k = a[0].length;
  const n = b[0].length;
  return Array.from({ length: m }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      let sum = 0;
      for (let t = 0; t < k; t++) sum += a[i][t] * b[t][j];
      return sum;
    }),
  );
}

export function matrixDeterminant(a: Matrix): number | null {
  const n = a.length;
  if (n !== a[0].length) return null;
  const m = a.map((r) => [...r]);
  let det = 1;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return 0;
    if (pivot !== col) {
      [m[col], m[pivot]] = [m[pivot], m[col]];
      det = -det;
    }
    det *= m[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / m[col][col];
      for (let c = col; c < n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return det;
}

export function matrixInverse(a: Matrix): Matrix | null {
  const n = a.length;
  if (n !== a[0].length) return null;
  const aug = a.map((r, i) => [
    ...r,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) return null;
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const diag = aug[col][col];
    for (let c = 0; c < 2 * n; c++) aug[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = aug[r][col];
      for (let c = 0; c < 2 * n; c++) aug[r][c] -= f * aug[col][c];
    }
  }
  return aug.map((r) => r.slice(n));
}

export function matrixRref(a: Matrix): { rref: Matrix; rank: number } {
  const m = a.map((r) => [...r]);
  const rows = m.length;
  const cols = m[0].length;
  let lead = 0;
  for (let r = 0; r < rows && lead < cols; r++) {
    let i = r;
    while (i < rows && Math.abs(m[i][lead]) < 1e-10) i++;
    if (i === rows) {
      lead++;
      r--;
      continue;
    }
    [m[i], m[r]] = [m[r], m[i]];
    const lv = m[r][lead];
    for (let j = 0; j < cols; j++) m[r][j] /= lv;
    for (let k = 0; k < rows; k++) {
      if (k === r) continue;
      const f = m[k][lead];
      for (let j = 0; j < cols; j++) m[k][j] -= f * m[r][j];
    }
    lead++;
  }
  const rank = m.filter((row) => row.some((v) => Math.abs(v) > 1e-9)).length;
  return { rref: m, rank };
}

export function solveLinearSystem(a: Matrix, b: number[]): number[] | null {
  const n = a.length;
  if (n !== a[0].length || b.length !== n) return null;
  const inv = matrixInverse(a);
  if (!inv) return null;
  return inv.map((row) => row.reduce((sum, v, idx) => sum + v * b[idx], 0));
}

/* ============================================================
   概率分布计算
   ============================================================ */

function erfApprox(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t);
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export function normalPdf(x: number, mu = 0, sigma = 1): number {
  if (sigma <= 0) return Number.NaN;
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
}

export function normalCdf(x: number, mu = 0, sigma = 1): number {
  if (sigma <= 0) return Number.NaN;
  return 0.5 * (1 + erfApprox((x - mu) / (sigma * Math.SQRT2)));
}

function logFact(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

export function binomialPmf(k: number, n: number, p: number): number {
  if (k < 0 || k > n || p < 0 || p > 1) return 0;
  if (p === 0) return k === 0 ? 1 : 0;
  if (p === 1) return k === n ? 1 : 0;
  const logComb = logFact(n) - logFact(k) - logFact(n - k);
  return Math.exp(logComb + k * Math.log(p) + (n - k) * Math.log(1 - p));
}

export function poissonPmf(k: number, lambda: number): number {
  if (k < 0 || lambda <= 0) return 0;
  return Math.exp(k * Math.log(lambda) - lambda - logFact(k));
}
