/**
 * Guandao OS 2.0.1 · 极光状态机、布尔逻辑与寻路算法引擎（State Engine）
 *
 * 100% 零 eval / CSP 安全：
 *   - 有限状态机（FSM/DFA）解析、步进仿真、不可达/死锁状态体检、Mermaid & TypeScript Reducer 生成
 *   - 递归下降布尔逻辑表达式解析器（AND/OR/NOT/XOR/->/<->），支持真值表、SOP/POS 范式与双式等价判定
 *   - 二维网格 A* / Dijkstra / BFS 最短路径求解器（返回访问轨迹与最短路径坐标）
 */

export type FsmTransition = { from: string; event: string; to: string };
export type FsmSpec = {
  name: string;
  initial: string;
  accepting: string[];
  transitions: FsmTransition[];
};

export const FSM_PRESETS: Record<string, FsmSpec> = {
  order: {
    name: "电商订单状态机",
    initial: "pending",
    accepting: ["completed", "refunded"],
    transitions: [
      { from: "pending", event: "pay", to: "paid" },
      { from: "pending", event: "cancel", to: "cancelled" },
      { from: "paid", event: "ship", to: "shipped" },
      { from: "paid", event: "refund", to: "refunded" },
      { from: "shipped", event: "confirm", to: "completed" },
      { from: "shipped", event: "dispute", to: "refunded" },
    ],
  },
  auth: {
    name: "登录鉴权会话状态机",
    initial: "guest",
    accepting: ["authenticated"],
    transitions: [
      { from: "guest", event: "submit", to: "verifying" },
      { from: "verifying", event: "ok", to: "authenticated" },
      { from: "verifying", event: "mfa", to: "mfa_pending" },
      { from: "verifying", event: "fail", to: "guest" },
      { from: "mfa_pending", event: "verify", to: "authenticated" },
      { from: "mfa_pending", event: "timeout", to: "guest" },
      { from: "authenticated", event: "logout", to: "guest" },
    ],
  },
  div3: {
    name: "二进制整除 3 自动机 (DFA)",
    initial: "r0",
    accepting: ["r0"],
    transitions: [
      { from: "r0", event: "0", to: "r0" },
      { from: "r0", event: "1", to: "r1" },
      { from: "r1", event: "0", to: "r2" },
      { from: "r1", event: "1", to: "r0" },
      { from: "r2", event: "0", to: "r1" },
      { from: "r2", event: "1", to: "r2" },
    ],
  },
};

export function collectFsmStates(spec: FsmSpec): string[] {
  const set = new Set<string>([spec.initial, ...spec.accepting]);
  for (const t of spec.transitions) {
    set.add(t.from);
    set.add(t.to);
  }
  return Array.from(set).filter(Boolean);
}

export function auditFsm(spec: FsmSpec) {
  const all = collectFsmStates(spec);
  const reachable = new Set<string>();
  const queue = [spec.initial];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (reachable.has(cur)) continue;
    reachable.add(cur);
    for (const t of spec.transitions) {
      if (t.from === cur && !reachable.has(t.to)) queue.push(t.to);
    }
  }
  const unreachable = all.filter((s) => !reachable.has(s));
  const acceptingSet = new Set(spec.accepting);
  const deadEnds = all.filter(
    (s) => !acceptingSet.has(s) && !spec.transitions.some((t) => t.from === s),
  );
  return { states: all, reachable: Array.from(reachable), unreachable, deadEnds };
}

export function simulateFsm(spec: FsmSpec, events: string[]) {
  let current = spec.initial;
  const trace: Array<{ step: number; from: string; event: string; to: string | null; ok: boolean }> = [];
  let halted = false;
  events.forEach((ev, idx) => {
    if (halted) return;
    const match = spec.transitions.find((t) => t.from === current && t.event === ev);
    if (!match) {
      trace.push({ step: idx + 1, from: current, event: ev, to: null, ok: false });
      halted = true;
      return;
    }
    trace.push({ step: idx + 1, from: current, event: ev, to: match.to, ok: true });
    current = match.to;
  });
  const accepted = !halted && spec.accepting.includes(current);
  return { finalState: current, accepted, halted, trace };
}

export function generateFsmMermaid(spec: FsmSpec): string {
  const lines = ["stateDiagram-v2", `  [*] --> ${spec.initial}`];
  for (const t of spec.transitions) {
    lines.push(`  ${t.from} --> ${t.to} : ${t.event}`);
  }
  for (const acc of spec.accepting) {
    lines.push(`  ${acc} --> [*]`);
  }
  return lines.join("\n");
}

export function generateFsmTypeScript(spec: FsmSpec): string {
  const states = collectFsmStates(spec);
  const events = Array.from(new Set(spec.transitions.map((t) => t.event)));
  const lines = [
    `export type State = ${states.map((s) => JSON.stringify(s)).join(" | ")};`,
    `export type Event = ${events.map((e) => JSON.stringify(e)).join(" | ")};`,
    "",
    `export function transition(state: State, event: Event): State {`,
    `  switch (state) {`,
  ];
  for (const s of states) {
    const outgoing = spec.transitions.filter((t) => t.from === s);
    lines.push(`    case ${JSON.stringify(s)}:`);
    for (const o of outgoing) {
      lines.push(`      if (event === ${JSON.stringify(o.event)}) return ${JSON.stringify(o.to)};`);
    }
    lines.push(`      return state;`);
  }
  lines.push(`  }`, `}`);
  return lines.join("\n");
}

/* ============================================================
   CSP-Safe Boolean Expression Parser & Truth Table
   ============================================================ */

type BoolTok =
  | { type: "VAR"; name: string }
  | { type: "CONST"; val: boolean }
  | { type: "OP"; op: "NOT" | "AND" | "OR" | "XOR" | "IMP" | "IFF" }
  | { type: "LP" }
  | { type: "RP" };

function tokenizeBool(expr: string): BoolTok[] {
  const tokens: BoolTok[] = [];
  let i = 0;
  const s = expr.trim();
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LP" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RP" });
      i++;
      continue;
    }
    if (s.startsWith("<->", i)) {
      tokens.push({ type: "OP", op: "IFF" });
      i += 3;
      continue;
    }
    if (s.startsWith("->", i)) {
      tokens.push({ type: "OP", op: "IMP" });
      i += 2;
      continue;
    }
    if (s.startsWith("&&", i)) {
      tokens.push({ type: "OP", op: "AND" });
      i += 2;
      continue;
    }
    if (s.startsWith("||", i)) {
      tokens.push({ type: "OP", op: "OR" });
      i += 2;
      continue;
    }
    if (ch === "&" || ch === "*" || ch === "∧") {
      tokens.push({ type: "OP", op: "AND" });
      i++;
      continue;
    }
    if (ch === "|" || ch === "+" || ch === "∨") {
      tokens.push({ type: "OP", op: "OR" });
      i++;
      continue;
    }
    if (ch === "^" || ch === "⊕") {
      tokens.push({ type: "OP", op: "XOR" });
      i++;
      continue;
    }
    if (ch === "!" || ch === "~" || ch === "¬") {
      tokens.push({ type: "OP", op: "NOT" });
      i++;
      continue;
    }
    if (ch === "0" || ch === "1") {
      tokens.push({ type: "CONST", val: ch === "1" });
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      let end = i + 1;
      while (end < s.length && /[A-Za-z0-9_]/.test(s[end])) end++;
      const word = s.slice(i, end);
      const up = word.toUpperCase();
      if (up === "AND") tokens.push({ type: "OP", op: "AND" });
      else if (up === "OR") tokens.push({ type: "OP", op: "OR" });
      else if (up === "NOT") tokens.push({ type: "OP", op: "NOT" });
      else if (up === "XOR") tokens.push({ type: "OP", op: "XOR" });
      else if (up === "TRUE") tokens.push({ type: "CONST", val: true });
      else if (up === "FALSE") tokens.push({ type: "CONST", val: false });
      else tokens.push({ type: "VAR", name: word.toUpperCase() });
      i = end;
      continue;
    }
    throw new Error(`无法识别的符号 "${ch}" (位置 ${i + 1})`);
  }
  return tokens;
}

type BoolNode =
  | { kind: "var"; name: string }
  | { kind: "const"; val: boolean }
  | { kind: "not"; child: BoolNode }
  | { kind: "bin"; op: "AND" | "OR" | "XOR" | "IMP" | "IFF"; left: BoolNode; right: BoolNode };

function parseBoolAst(expr: string): { ast: BoolNode; vars: string[] } {
  const toks = tokenizeBool(expr);
  if (toks.length === 0) throw new Error("请输入布尔表达式");
  let pos = 0;
  const varSet = new Set<string>();

  const peek = () => toks[pos];
  const consume = () => toks[pos++];

  function parseIff(): BoolNode {
    let left = parseImp();
    while (peek()?.type === "OP" && (peek() as { op: string }).op === "IFF") {
      consume();
      left = { kind: "bin", op: "IFF", left, right: parseImp() };
    }
    return left;
  }
  function parseImp(): BoolNode {
    let left = parseOr();
    while (peek()?.type === "OP" && (peek() as { op: string }).op === "IMP") {
      consume();
      left = { kind: "bin", op: "IMP", left, right: parseOr() };
    }
    return left;
  }
  function parseOr(): BoolNode {
    let left = parseXor();
    while (peek()?.type === "OP" && (peek() as { op: string }).op === "OR") {
      consume();
      left = { kind: "bin", op: "OR", left, right: parseXor() };
    }
    return left;
  }
  function parseXor(): BoolNode {
    let left = parseAnd();
    while (peek()?.type === "OP" && (peek() as { op: string }).op === "XOR") {
      consume();
      left = { kind: "bin", op: "XOR", left, right: parseAnd() };
    }
    return left;
  }
  function parseAnd(): BoolNode {
    let left = parseNot();
    while (peek()?.type === "OP" && (peek() as { op: string }).op === "AND") {
      consume();
      left = { kind: "bin", op: "AND", left, right: parseNot() };
    }
    return left;
  }
  function parseNot(): BoolNode {
    if (peek()?.type === "OP" && (peek() as { op: string }).op === "NOT") {
      consume();
      return { kind: "not", child: parseNot() };
    }
    return parseAtom();
  }
  function parseAtom(): BoolNode {
    const t = peek();
    if (!t) throw new Error("表达式意外结束");
    if (t.type === "LP") {
      consume();
      const inner = parseIff();
      if (peek()?.type !== "RP") throw new Error("缺少右括号 ')'");
      consume();
      return inner;
    }
    if (t.type === "VAR") {
      consume();
      varSet.add(t.name);
      return { kind: "var", name: t.name };
    }
    if (t.type === "CONST") {
      consume();
      return { kind: "const", val: t.val };
    }
    throw new Error("意外的语法标记");
  }

  const ast = parseIff();
  if (pos < toks.length) throw new Error("表达式末尾存在多余符号");
  const vars = Array.from(varSet).sort();
  if (vars.length > 5) throw new Error("为保证交互响应，最多支持 5 个布尔变量");
  return { ast, vars };
}

function evalAst(node: BoolNode, env: Record<string, boolean>): boolean {
  if (node.kind === "const") return node.val;
  if (node.kind === "var") return Boolean(env[node.name]);
  if (node.kind === "not") return !evalAst(node.child, env);
  const l = evalAst(node.left, env);
  const r = evalAst(node.right, env);
  if (node.op === "AND") return l && r;
  if (node.op === "OR") return l || r;
  if (node.op === "XOR") return l !== r;
  if (node.op === "IMP") return !l || r;
  return l === r;
}

export function analyzeBooleanExpression(expr: string, compareExpr?: string) {
  const { ast, vars } = parseBoolAst(expr);
  let cmpAst: BoolNode | null = null;
  let allVars = vars;
  if (compareExpr && compareExpr.trim()) {
    const c = parseBoolAst(compareExpr);
    cmpAst = c.ast;
    allVars = Array.from(new Set([...vars, ...c.vars])).sort();
    if (allVars.length > 5) throw new Error("合并后的变量数超过 5 个上限");
  }

  const rows: Array<{ inputs: Record<string, boolean>; output: boolean; compareOutput?: boolean }> = [];
  const sopTerms: string[] = [];
  const posTerms: string[] = [];
  let equivalent: boolean | null = cmpAst ? true : null;

  const total = 1 << allVars.length;
  for (let mask = 0; mask < total; mask++) {
    const inputs: Record<string, boolean> = {};
    allVars.forEach((v, idx) => {
      inputs[v] = Boolean((mask >> (allVars.length - 1 - idx)) & 1);
    });
    const out = evalAst(ast, inputs);
    const cmpOut = cmpAst ? evalAst(cmpAst, inputs) : undefined;
    if (cmpAst && out !== cmpOut) equivalent = false;
    rows.push({ inputs, output: out, compareOutput: cmpOut });

    if (out) {
      sopTerms.push(`(${allVars.map((v) => (inputs[v] ? v : `!${v}`)).join(" & ")})`);
    } else {
      posTerms.push(`(${allVars.map((v) => (inputs[v] ? `!${v}` : v)).join(" | ")})`);
    }
  }

  const trueCount = rows.filter((r) => r.output).length;
  const classification =
    trueCount === total ? "重言式 (永真 Tautology)" : trueCount === 0 ? "矛盾式 (永假 Contradiction)" : "可满足式 (Contingency)";

  return {
    vars: allVars,
    rows,
    trueCount,
    classification,
    sop: sopTerms.length ? sopTerms.join(" | ") : "0",
    pos: posTerms.length ? posTerms.join(" & ") : "1",
    equivalent,
  };
}

/* ============================================================
   Grid Pathfinding Engine: A* / Dijkstra / BFS
   ============================================================ */

export type GridAlgo = "astar" | "dijkstra" | "bfs";
export type GridPoint = { r: number; c: number };

export function solveGridPath(
  rows: number,
  cols: number,
  walls: Set<string>,
  start: GridPoint,
  goal: GridPoint,
  algo: GridAlgo = "astar",
): { found: boolean; visitedOrder: GridPoint[]; path: GridPoint[]; cost: number } {
  const key = (r: number, c: number) => `${r},${c}`;
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const h = (r: number, c: number) => Math.abs(r - goal.r) + Math.abs(c - goal.c);

  const visitedOrder: GridPoint[] = [];
  const cameFrom = new Map<string, GridPoint>();
  const gScore = new Map<string, number>([[key(start.r, start.c), 0]]);
  const closed = new Set<string>();

  if (algo === "bfs") {
    const q: GridPoint[] = [start];
    closed.add(key(start.r, start.c));
    while (q.length > 0) {
      const cur = q.shift()!;
      visitedOrder.push(cur);
      if (cur.r === goal.r && cur.c === goal.c) break;
      for (const [dr, dc] of dirs) {
        const nr = cur.r + dr;
        const nc = cur.c + dc;
        const nk = key(nr, nc);
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || walls.has(nk) || closed.has(nk)) continue;
        closed.add(nk);
        cameFrom.set(nk, cur);
        gScore.set(nk, (gScore.get(key(cur.r, cur.c)) || 0) + 1);
        q.push({ r: nr, c: nc });
      }
    }
  } else {
    const open: Array<{ pt: GridPoint; f: number; g: number }> = [
      { pt: start, f: algo === "astar" ? h(start.r, start.c) : 0, g: 0 },
    ];
    while (open.length > 0) {
      open.sort((a, b) => a.f - b.f || a.g - b.g);
      const curItem = open.shift()!;
      const cur = curItem.pt;
      const ck = key(cur.r, cur.c);
      if (closed.has(ck)) continue;
      closed.add(ck);
      visitedOrder.push(cur);
      if (cur.r === goal.r && cur.c === goal.c) break;

      for (const [dr, dc] of dirs) {
        const nr = cur.r + dr;
        const nc = cur.c + dc;
        const nk = key(nr, nc);
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || walls.has(nk) || closed.has(nk)) continue;
        const tentativeG = curItem.g + 1;
        if (tentativeG < (gScore.get(nk) ?? Infinity)) {
          cameFrom.set(nk, cur);
          gScore.set(nk, tentativeG);
          const f = tentativeG + (algo === "astar" ? h(nr, nc) : 0);
          open.push({ pt: { r: nr, c: nc }, f, g: tentativeG });
        }
      }
    }
  }

  const gk = key(goal.r, goal.c);
  if (!cameFrom.has(gk) && !(start.r === goal.r && start.c === goal.c)) {
    return { found: false, visitedOrder, path: [], cost: -1 };
  }

  const path: GridPoint[] = [];
  let cur: GridPoint | undefined = goal;
  while (cur) {
    path.unshift(cur);
    if (cur.r === start.r && cur.c === start.c) break;
    cur = cameFrom.get(key(cur.r, cur.c));
  }
  return { found: true, visitedOrder, path, cost: Math.max(0, path.length - 1) };
}
