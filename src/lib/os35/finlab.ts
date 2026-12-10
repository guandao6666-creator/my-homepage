/**
 * Guandao OS 1.6 · 财务规划与科学计算工坊（Aurora Finance & SciCalc）
 *
 * 100% 纯 DOM + HiDPI Canvas + CSP 安全（零 eval / 零 innerHTML / 零外部依赖）：
 * - Tab 1：房贷与分期对比（等额本息 vs 等额本金实时对比、利息节省额、逐年还款计划与 CSV 导出）
 * - Tab 2：复利与定投模拟器（实时 Canvas 本金/收益分层增长曲线 + 通胀折现 + CSV 导出）
 * - Tab 3：表达式科学计算器（支持三角/对数/幂/根号、常量 pi/e/ans、自定义变量与历史纸带）
 * - Tab 4：年度综合所得个税参考估算 + 多人聚餐/旅行 AA 最小转账次数结算器
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

/* ============================================================
   1. 房贷对比纯函数（等额本息 vs 等额本金）
   ============================================================ */

export interface MortgageYearRow {
  year: number;
  equalPaymentAnnual: number;
  equalPaymentRemain: number;
  equalPrincipalAnnual: number;
  equalPrincipalRemain: number;
}

export interface MortgageSummary {
  principal: number;
  months: number;
  equalPaymentMonthly: number;
  equalPaymentTotalInterest: number;
  equalPrincipalFirstMonth: number;
  equalPrincipalMonthlyDrop: number;
  equalPrincipalTotalInterest: number;
  interestSaved: number;
  yearly: MortgageYearRow[];
}

export function calculateMortgage(principalWan: number, years: number, annualRatePct: number): MortgageSummary {
  const principal = Math.max(1, principalWan) * 10000;
  const totalYears = Math.max(1, Math.min(40, Math.round(years)));
  const months = totalYears * 12;
  const r = Math.max(0, annualRatePct) / 100 / 12;

  let equalPaymentMonthly = principal / months;
  if (r > 0) {
    const pow = Math.pow(1 + r, months);
    equalPaymentMonthly = (principal * r * pow) / (pow - 1);
  }
  const equalPaymentTotalInterest = Math.max(0, equalPaymentMonthly * months - principal);

  const monthlyPrincipal = principal / months;
  const equalPrincipalFirstMonth = monthlyPrincipal + principal * r;
  const equalPrincipalMonthlyDrop = monthlyPrincipal * r;
  const equalPrincipalTotalInterest = ((months + 1) * principal * r) / 2;

  const yearly: MortgageYearRow[] = [];
  let remEp = principal;
  let remEpr = principal;
  for (let y = 1; y <= totalYears; y++) {
    let epAnnual = 0;
    let eprAnnual = 0;
    for (let m = 0; m < 12; m++) {
      const epInt = remEp * r;
      const epPrin = Math.min(remEp, equalPaymentMonthly - epInt);
      remEp = Math.max(0, remEp - epPrin);
      epAnnual += epInt + epPrin;

      const eprInt = remEpr * r;
      const eprPrin = Math.min(remEpr, monthlyPrincipal);
      remEpr = Math.max(0, remEpr - eprPrin);
      eprAnnual += eprInt + eprPrin;
    }
    yearly.push({
      year: y,
      equalPaymentAnnual: Math.round(epAnnual),
      equalPaymentRemain: Math.round(remEp),
      equalPrincipalAnnual: Math.round(eprAnnual),
      equalPrincipalRemain: Math.round(remEpr),
    });
  }

  return {
    principal,
    months,
    equalPaymentMonthly,
    equalPaymentTotalInterest,
    equalPrincipalFirstMonth,
    equalPrincipalMonthlyDrop,
    equalPrincipalTotalInterest,
    interestSaved: Math.max(0, equalPaymentTotalInterest - equalPrincipalTotalInterest),
    yearly,
  };
}

/* ============================================================
   2. 复利与定投纯函数
   ============================================================ */

export interface CompoundPoint {
  year: number;
  invested: number;
  balance: number;
  realBalance: number;
}

export function calculateCompound(
  initial: number,
  monthlyAdd: number,
  annualReturnPct: number,
  years: number,
  inflationPct = 2.0,
): CompoundPoint[] {
  const totalYears = Math.max(1, Math.min(40, Math.round(years)));
  const r = annualReturnPct / 100 / 12;
  const inf = Math.max(0, inflationPct) / 100;
  let balance = Math.max(0, initial);
  let invested = Math.max(0, initial);
  const points: CompoundPoint[] = [{ year: 0, invested, balance, realBalance: balance }];

  for (let y = 1; y <= totalYears; y++) {
    for (let m = 0; m < 12; m++) {
      balance = balance * (1 + r) + Math.max(0, monthlyAdd);
      invested += Math.max(0, monthlyAdd);
    }
    const realBalance = balance / Math.pow(1 + inf, y);
    points.push({
      year: y,
      invested: Math.round(invested),
      balance: Math.round(balance),
      realBalance: Math.round(realBalance),
    });
  }
  return points;
}

/* ============================================================
   3. CSP 安全表达式科学计算引擎（支持变量赋值与常用数学函数）
   ============================================================ */

export function evalMathExpression(rawExpr: string, vars: Record<string, number> = {}): { value: number; assignedVar?: string } {
  const trimmed = rawExpr.trim();
  if (!trimmed) throw new Error("请输入数学表达式");

  let assignedVar: string | undefined;
  let expr = trimmed;
  const assignMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.+)$/.exec(trimmed);
  if (assignMatch) {
    assignedVar = assignMatch[1].toLowerCase();
    expr = assignMatch[2].trim();
  }

  type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string } | { t: "p"; v: string };
  const toks: Tok[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && i + 1 < expr.length && /\d/.test(expr[i + 1]))) {
      let s = "";
      while (i < expr.length && /[\d.eE]/.test(expr[i])) {
        if ((expr[i] === "e" || expr[i] === "E") && (expr[i + 1] === "+" || expr[i + 1] === "-")) {
          s += expr[i++] + expr[i++];
        } else {
          s += expr[i++];
        }
      }
      const num = Number(s);
      if (!Number.isFinite(num)) throw new Error("无效数字");
      toks.push({ t: "num", v: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = "";
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) id += expr[i++];
      toks.push({ t: "id", v: id.toLowerCase() });
      continue;
    }
    if ("+-*/^%".includes(ch)) {
      toks.push({ t: "op", v: ch });
      i++;
      continue;
    }
    if ("(),".includes(ch)) {
      toks.push({ t: "p", v: ch });
      i++;
      continue;
    }
    throw new Error(`无法识别字符: ${ch}`);
  }

  let pos = 0;
  const peek = () => toks[pos];
  const next = () => toks[pos++];

  const parseAdd = (): number => {
    let left = parseMul();
    while (peek()?.t === "op" && (peek()!.v === "+" || peek()!.v === "-")) {
      const op = (next() as { t: "op"; v: string }).v;
      const right = parseMul();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseMul = (): number => {
    let left = parsePow();
    while (peek()?.t === "op" && (peek()!.v === "*" || peek()!.v === "/" || peek()!.v === "%")) {
      const op = (next() as { t: "op"; v: string }).v;
      const right = parsePow();
      if ((op === "/" || op === "%") && Math.abs(right) < 1e-12) throw new Error("除数不能为 0");
      left = op === "*" ? left * right : op === "/" ? left / right : left % right;
    }
    return left;
  };

  const parsePow = (): number => {
    let base = parseUnary();
    if (peek()?.t === "op" && peek()!.v === "^") {
      next();
      base = Math.pow(base, parsePow());
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.t === "op" && (peek()!.v === "-" || peek()!.v === "+")) {
      const op = (next() as { t: "op"; v: string }).v;
      const val = parseUnary();
      return op === "-" ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error("表达式不完整");
    if (tok.t === "num") {
      next();
      return tok.v;
    }
    if (tok.t === "p" && tok.v === "(") {
      next();
      const val = parseAdd();
      if (peek()?.t !== "p" || peek()!.v !== ")") throw new Error("括号未闭合");
      next();
      return val;
    }
    if (tok.t === "id") {
      next();
      const name = tok.v;
      if (peek()?.t === "p" && peek()!.v === "(") {
        next();
        const args: number[] = [];
        if (!(peek()?.t === "p" && peek()!.v === ")")) {
          while (pos < toks.length) {
            args.push(parseAdd());
            if (peek()?.t === "p" && peek()!.v === ",") {
              next();
              continue;
            }
            if (peek()?.t === "p" && peek()!.v === ")") {
              next();
              break;
            }
            throw new Error("函数参数语法错误");
          }
        } else {
          next();
        }
        const a0 = args[0] ?? 0;
        switch (name) {
          case "sqrt": return Math.sqrt(a0);
          case "abs": return Math.abs(a0);
          case "sin": return Math.sin(a0);
          case "cos": return Math.cos(a0);
          case "tan": return Math.tan(a0);
          case "asin": return Math.asin(a0);
          case "acos": return Math.acos(a0);
          case "atan": return Math.atan(a0);
          case "log": return Math.log10(a0);
          case "ln": return Math.log(a0);
          case "exp": return Math.exp(a0);
          case "floor": return Math.floor(a0);
          case "ceil": return Math.ceil(a0);
          case "round": return Math.round(a0);
          case "pow": return Math.pow(a0, args[1] ?? 1);
          case "min": return args.length ? Math.min(...args) : 0;
          case "max": return args.length ? Math.max(...args) : 0;
          default: throw new Error(`未知函数: ${name}`);
        }
      }
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      if (Object.prototype.hasOwnProperty.call(vars, name)) return vars[name];
      throw new Error(`未定义变量: ${name}`);
    }
    throw new Error("表达式语法错误");
  };

  const value = parseAdd();
  if (pos < toks.length || !Number.isFinite(value)) throw new Error("表达式计算结果无效");
  return { value, assignedVar };
}

/* ============================================================
   4. 年度个税参考估算 & 多人 AA 最小转账结算
   ============================================================ */

export function estimateAnnualIncomeTax(monthlyGross: number, monthlySocial: number, monthlyDeduction: number) {
  const annualGross = Math.max(0, monthlyGross) * 12;
  const annualSocial = Math.max(0, monthlySocial) * 12;
  const annualDed = Math.max(0, monthlyDeduction) * 12;
  const taxable = Math.max(0, annualGross - 60000 - annualSocial - annualDed);

  const brackets: Array<[number, number, number]> = [
    [36000, 0.03, 0],
    [144000, 0.1, 2520],
    [300000, 0.2, 16920],
    [420000, 0.25, 31920],
    [660000, 0.3, 52920],
    [960000, 0.35, 85920],
    [Infinity, 0.45, 181920],
  ];
  let rate = 0.03;
  let quick = 0;
  for (const [cap, r, q] of brackets) {
    if (taxable <= cap) {
      rate = r;
      quick = q;
      break;
    }
  }
  const annualTax = Math.max(0, taxable * rate - quick);
  const annualNet = Math.max(0, annualGross - annualSocial - annualTax);
  return {
    taxable: Math.round(taxable),
    annualTax: Math.round(annualTax),
    monthlyAvgNet: Math.round(annualNet / 12),
    effectiveRatePct: annualGross > 0 ? Math.round((annualTax / annualGross) * 1000) / 10 : 0,
  };
}

export interface GroupExpenseItem {
  name: string;
  paid: number;
}

export interface TransferStep {
  from: string;
  to: string;
  amount: number;
}

export function settleGroupExpenses(items: GroupExpenseItem[]): { total: number; average: number; transfers: TransferStep[] } {
  const valid = items.filter((it) => it.name.trim().length > 0 && Number.isFinite(it.paid) && it.paid >= 0);
  if (!valid.length) return { total: 0, average: 0, transfers: [] };

  const total = valid.reduce((a, b) => a + b.paid, 0);
  const average = total / valid.length;

  const debtors: Array<{ name: string; amt: number }> = [];
  const creditors: Array<{ name: string; amt: number }> = [];
  for (const p of valid) {
    const diff = Math.round((p.paid - average) * 100) / 100;
    if (diff < -0.01) debtors.push({ name: p.name.trim(), amt: -diff });
    else if (diff > 0.01) creditors.push({ name: p.name.trim(), amt: diff });
  }
  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);

  const transfers: TransferStep[] = [];
  let di = 0;
  let ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const pay = Math.round(Math.min(debtors[di].amt, creditors[ci].amt) * 100) / 100;
    if (pay >= 0.01) {
      transfers.push({ from: debtors[di].name, to: creditors[ci].name, amount: pay });
    }
    debtors[di].amt = Math.round((debtors[di].amt - pay) * 100) / 100;
    creditors[ci].amt = Math.round((creditors[ci].amt - pay) * 100) / 100;
    if (debtors[di].amt < 0.01) di++;
    if (creditors[ci].amt < 0.01) ci++;
  }
  return { total, average, transfers };
}

function fmtMoney(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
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

export function mountFinLabApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  type TabId = "mortgage" | "compound" | "scicalc" | "daily";
  let activeTab: TabId = "mortgage";

  const wrap = el("div", { class: "os35-finlab" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;height:100%;background:linear-gradient(155deg,rgba(15,23,42,.95),rgba(23,37,84,.88));color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;";

  const head = el("div");
  head.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,.2);background:rgba(2,6,23,.48);";
  const hTitle = el("strong", undefined, "💰 财务规划与科学计算工坊");
  hTitle.style.cssText = "font-size:14px;";
  const tabs = el("div");
  tabs.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
  const body = el("div");
  body.style.cssText = "flex:1;overflow:auto;padding:14px;";

  head.append(hTitle, tabs);
  wrap.append(head, body);
  root.append(wrap);

  const btnStyle =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
  const inputStyle =
    "padding:7px 9px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.65);color:#f8fafc;font-size:12.5px;width:100%;box-sizing:border-box;";

  // 持久内存态
  let loanWan = 100;
  let loanYears = 30;
  let loanRate = 3.1;

  let cmpInitial = 50000;
  let cmpMonthly = 3000;
  let cmpRate = 6.5;
  let cmpYears = 15;
  let cmpInf = 2.0;

  const calcVars: Record<string, number> = { ans: 0 };
  const calcHistory: Array<{ expr: string; result: string }> = [
    { expr: "sqrt(144) + 2^8", result: "268" },
  ];

  let taxGross = 18000;
  let taxSocial = 3200;
  let taxDed = 2000;
  let aaMembers: GroupExpenseItem[] = [
    { name: "管道", paid: 460 },
    { name: "小陈", paid: 180 },
    { name: "小林", paid: 0 },
    { name: "小周", paid: 120 },
  ];

  const renderTabs = () => {
    tabs.replaceChildren();
    const specs: Array<{ id: TabId; label: string }> = [
      { id: "mortgage", label: "🏠 房贷对比" },
      { id: "compound", label: "📈 复利定投" },
      { id: "scicalc", label: "🧮 科学计算" },
      { id: "daily", label: "💼 个税与 AA 结算" },
    ];
    for (const s of specs) {
      const b = el("button", { type: "button" }, s.label);
      const active = activeTab === s.id;
      b.style.cssText = active
        ? "padding:5px 11px;border-radius:9px;border:none;background:linear-gradient(135deg,#fbbf24,#38bdf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
        : btnStyle;
      b.addEventListener("click", () => {
        activeTab = s.id;
        renderTabs();
        renderBody();
      });
      tabs.append(b);
    }
  };

  const renderMortgage = () => {
    body.replaceChildren();
    const box = el("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:12px;";

    const form = el("div");
    form.style.cssText = "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;";
    const mkField = (label: string, value: number, step: string, onChange: (n: number) => void) => {
      const wrapL = el("label");
      wrapL.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:12px;";
      wrapL.append(el("span", undefined, label));
      const inp = el("input", { type: "number", step }) as HTMLInputElement;
      inp.value = String(value);
      inp.style.cssText = inputStyle;
      inp.addEventListener("input", () => {
        const n = Number(inp.value);
        if (Number.isFinite(n)) {
          onChange(n);
          repaint();
        }
      });
      wrapL.append(inp);
      return wrapL;
    };
    form.append(
      mkField("贷款总额（万元）", loanWan, "5", (n) => (loanWan = Math.max(1, n))),
      mkField("贷款年限（年）", loanYears, "1", (n) => (loanYears = Math.max(1, Math.min(40, n)))),
      mkField("年利率（%）", loanRate, "0.05", (n) => (loanRate = Math.max(0, Math.min(25, n)))),
    );

    const out = el("div");
    out.style.cssText = "display:flex;flex-direction:column;gap:10px;";

    const repaint = () => {
      out.replaceChildren();
      const res = calculateMortgage(loanWan, loanYears, loanRate);

      const cards = el("div");
      cards.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";

      const mkPlanCard = (title: string, highlight: string, rows: string[], accent: string) => {
        const c = el("div");
        c.style.cssText = `padding:12px 14px;border-radius:14px;background:rgba(15,23,42,.56);border:1px solid ${accent};display:flex;flex-direction:column;gap:5px;`;
        c.append(el("strong", undefined, title));
        const big = el("div", undefined, highlight);
        big.style.cssText = `font-size:20px;font-weight:800;color:${accent};`;
        c.append(big);
        for (const r of rows) {
          const d = el("div", undefined, r);
          d.style.cssText = "font-size:12px;opacity:.86;";
          c.append(d);
        }
        return c;
      };

      cards.append(
        mkPlanCard(
          "等额本息（每月固定）",
          `${fmtMoney(res.equalPaymentMonthly)} / 月`,
          [
            `累计支付利息：${fmtMoney(res.equalPaymentTotalInterest)}`,
            `还款总额：${fmtMoney(res.principal + res.equalPaymentTotalInterest)}`,
            `特点：前期月供压力更平稳`,
          ],
          "#38bdf8",
        ),
        mkPlanCard(
          "等额本金（逐月递减）",
          `首月 ${fmtMoney(res.equalPrincipalFirstMonth)}`,
          [
            `每月递减：约 ${fmtMoney(res.equalPrincipalMonthlyDrop)}`,
            `累计支付利息：${fmtMoney(res.equalPrincipalTotalInterest)}`,
            `较等额本息节省利息：${fmtMoney(res.interestSaved)} ✨`,
          ],
          "#34d399",
        ),
      );

      const exportRow = el("div");
      exportRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
      exportRow.append(el("strong", undefined, "📊 逐年还款与剩余本金明细"));
      const csvBtn = el("button", { type: "button" }, "📤 导出还款计划 CSV");
      csvBtn.style.cssText = btnStyle;
      csvBtn.addEventListener("click", () => {
        const lines = [
          "年份,等额本息年还款,等额本息剩余本金,等额本金年还款,等额本金剩余本金",
          ...res.yearly.map(
            (y) =>
              `第${y.year}年,${y.equalPaymentAnnual},${y.equalPaymentRemain},${y.equalPrincipalAnnual},${y.equalPrincipalRemain}`,
          ),
        ];
        downloadBlob("mortgage-schedule.csv", new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
        ctx.toast("已导出房贷对比 CSV 明细表");
      });
      exportRow.append(csvBtn);

      const tblWrap = el("div");
      tblWrap.style.cssText = "max-height:210px;overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,.2);";
      const tbl = el("table");
      tbl.style.cssText = "width:100%;border-collapse:collapse;font-size:12px;text-align:right;";
      const thead = el("thead");
      const hr = el("tr");
      for (const h of ["年份", "等额本息/年", "本息剩本金", "等额本金/年", "本金剩本金"]) {
        const th = el("th", undefined, h);
        th.style.cssText = "padding:6px 8px;background:rgba(15,23,42,.85);border-bottom:1px solid rgba(148,163,184,.2);";
        hr.append(th);
      }
      thead.append(hr);
      const tbody = el("tbody");
      for (const y of res.yearly) {
        const tr = el("tr");
        const cols = [
          `第 ${y.year} 年`,
          fmtMoney(y.equalPaymentAnnual),
          fmtMoney(y.equalPaymentRemain),
          fmtMoney(y.equalPrincipalAnnual),
          fmtMoney(y.equalPrincipalRemain),
        ];
        for (const c of cols) {
          const td = el("td", undefined, c);
          td.style.cssText = "padding:5px 8px;border-bottom:1px solid rgba(148,163,184,.12);";
          tr.append(td);
        }
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      tblWrap.append(tbl);

      out.append(cards, exportRow, tblWrap);
    };

    box.append(form, out);
    body.append(box);
    repaint();
  };

  const renderCompound = () => {
    body.replaceChildren();
    const box = el("div");
    box.style.cssText = "display:flex;flex-direction:column;gap:12px;";

    const form = el("div");
    form.style.cssText = "display:grid;grid-template-columns:repeat(5,1fr);gap:8px;";
    const mkIn = (label: string, val: number, step: string, set: (n: number) => void) => {
      const l = el("label");
      l.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:11.5px;";
      l.append(el("span", undefined, label));
      const inp = el("input", { type: "number", step }) as HTMLInputElement;
      inp.value = String(val);
      inp.style.cssText = inputStyle;
      inp.addEventListener("input", () => {
        const n = Number(inp.value);
        if (Number.isFinite(n)) {
          set(n);
          repaint();
        }
      });
      l.append(inp);
      return l;
    };
    form.append(
      mkIn("初始本金(元)", cmpInitial, "1000", (n) => (cmpInitial = Math.max(0, n))),
      mkIn("每月定投(元)", cmpMonthly, "500", (n) => (cmpMonthly = Math.max(0, n))),
      mkIn("预期年化(%)", cmpRate, "0.5", (n) => (cmpRate = Math.max(-20, Math.min(50, n)))),
      mkIn("投资年限(年)", cmpYears, "1", (n) => (cmpYears = Math.max(1, Math.min(40, n)))),
      mkIn("通胀折现(%)", cmpInf, "0.5", (n) => (cmpInf = Math.max(0, Math.min(15, n)))),
    );

    const kpiRow = el("div");
    kpiRow.style.cssText = "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;";
    const canvas = el("canvas") as HTMLCanvasElement;
    canvas.style.cssText = "width:100%;height:230px;border-radius:14px;background:rgba(2,6,23,.55);border:1px solid rgba(148,163,184,.2);";

    const exportBtn = el("button", { type: "button" }, "📤 导出复利成长 CSV");
    exportBtn.style.cssText = "align-self:flex-end;" + btnStyle;
    let latestPoints: CompoundPoint[] = [];
    exportBtn.addEventListener("click", () => {
      const lines = [
        "年份,累计投入本金,名义期末资产,通胀折现购买力",
        ...latestPoints.map((p) => `${p.year},${p.invested},${p.balance},${p.realBalance}`),
      ];
      downloadBlob("compound-growth.csv", new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
      ctx.toast("已导出复利成长计划 CSV");
    });

    const repaint = () => {
      const pts = calculateCompound(cmpInitial, cmpMonthly, cmpRate, cmpYears, cmpInf);
      latestPoints = pts;
      const last = pts[pts.length - 1];
      const gain = Math.max(0, last.balance - last.invested);

      kpiRow.replaceChildren();
      const items = [
        { lbl: "期末总资产", val: fmtMoney(last.balance), color: "#34d399" },
        { lbl: "累计投入本金", val: fmtMoney(last.invested), color: "#38bdf8" },
        { lbl: "复利纯收益", val: fmtMoney(gain), color: "#fbbf24" },
        { lbl: "通胀折现购买力", val: fmtMoney(last.realBalance), color: "#c084fc" },
      ];
      for (const it of items) {
        const card = el("div");
        card.style.cssText = "padding:10px;border-radius:12px;background:rgba(15,23,42,.56);border:1px solid rgba(148,163,184,.2);";
        const v = el("div", undefined, it.val);
        v.style.cssText = `font-size:17px;font-weight:800;color:${it.color};`;
        const l = el("div", undefined, it.lbl);
        l.style.cssText = "font-size:11px;opacity:.78;margin-top:2px;";
        card.append(v, l);
        kpiRow.append(card);
      }

      // Draw HiDPI Canvas area chart
      const W = 720;
      const H = 260;
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, W, H);
      const pad = { top: 24, right: 24, bottom: 32, left: 72 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;
      const maxVal = Math.max(1000, ...pts.map((p) => Math.max(p.balance, p.invested)));

      const toX = (idx: number) => pad.left + (idx / Math.max(1, pts.length - 1)) * plotW;
      const toY = (val: number) => pad.top + plotH - (val / maxVal) * plotH;

      // Grid lines
      g.strokeStyle = "rgba(148,163,184,.18)";
      g.fillStyle = "#94a3b8";
      g.font = "11px ui-monospace,monospace";
      g.textAlign = "right";
      for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH * i) / 4;
        const val = maxVal * (1 - i / 4);
        g.beginPath();
        g.moveTo(pad.left, y);
        g.lineTo(W - pad.right, y);
        g.stroke();
        g.fillText(`${Math.round(val / 10000)}万`, pad.left - 8, y + 4);
      }

      // Balance area
      g.beginPath();
      g.moveTo(toX(0), pad.top + plotH);
      pts.forEach((p, idx) => g.lineTo(toX(idx), toY(p.balance)));
      g.lineTo(toX(pts.length - 1), pad.top + plotH);
      g.closePath();
      const grad = g.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, "rgba(52,211,153,.42)");
      grad.addColorStop(1, "rgba(52,211,153,.04)");
      g.fillStyle = grad;
      g.fill();

      // Invested area
      g.beginPath();
      g.moveTo(toX(0), pad.top + plotH);
      pts.forEach((p, idx) => g.lineTo(toX(idx), toY(p.invested)));
      g.lineTo(toX(pts.length - 1), pad.top + plotH);
      g.closePath();
      g.fillStyle = "rgba(56,189,248,.28)";
      g.fill();

      // Lines
      g.lineWidth = 2.5;
      g.strokeStyle = "#34d399";
      g.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? g.moveTo(toX(idx), toY(p.balance)) : g.lineTo(toX(idx), toY(p.balance))));
      g.stroke();

      g.strokeStyle = "#38bdf8";
      g.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? g.moveTo(toX(idx), toY(p.invested)) : g.lineTo(toX(idx), toY(p.invested))));
      g.stroke();

      // Legend
      g.textAlign = "left";
      g.fillStyle = "#34d399";
      g.fillText("● 复利总资产", pad.left + 8, 16);
      g.fillStyle = "#38bdf8";
      g.fillText("● 累计投入本金", pad.left + 110, 16);
    };

    box.append(form, kpiRow, canvas, exportBtn);
    body.append(box);
    repaint();
  };

  const renderSciCalc = () => {
    body.replaceChildren();
    const grid = el("div");
    grid.style.cssText = "display:grid;grid-template-columns:1.15fr .85fr;gap:14px;height:100%;";

    const left = el("div");
    left.style.cssText = "display:flex;flex-direction:column;gap:10px;";

    const exprIn = el("input", {
      type: "text",
      placeholder: "输入公式或变量，如 rate = 0.035 或 sqrt(144) + sin(pi/6)*100",
    }) as HTMLInputElement;
    exprIn.style.cssText = `${inputStyle}font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px;padding:10px 12px;`;

    const resultDisplay = el("div", undefined, "准备就绪（支持变量赋值与 ans 复用上次结果）");
    resultDisplay.style.cssText =
      "padding:10px 12px;border-radius:12px;background:rgba(2,6,23,.56);border:1px solid rgba(56,189,248,.26);font-family:ui-monospace,monospace;font-size:16px;color:#34d399;";

    const tape = el("div");
    tape.style.cssText =
      "display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:14px;background:rgba(2,6,23,.48);border:1px solid rgba(148,163,184,.2);overflow:auto;max-height:360px;";

    const renderTape = () => {
      tape.replaceChildren();
      tape.append(el("strong", undefined, "🧾 计算纸带（点击可复用）"));
      for (const item of calcHistory) {
        const row = el("button", { type: "button" });
        row.style.cssText =
          "text-align:left;padding:7px 9px;border-radius:9px;border:1px solid rgba(148,163,184,.18);background:rgba(15,23,42,.55);color:inherit;cursor:pointer;display:flex;flex-direction:column;gap:2px;font-family:ui-monospace,monospace;";
        const eEl = el("span", undefined, item.expr);
        eEl.style.cssText = "font-size:11.5px;opacity:.75;";
        const rEl = el("strong", undefined, `= ${item.result}`);
        rEl.style.cssText = "font-size:13.5px;color:#7dd3fc;";
        row.append(eEl, rEl);
        row.addEventListener("click", () => {
          exprIn.value = item.expr;
          exprIn.focus();
        });
        tape.append(row);
      }
    };

    const runEval = () => {
      const raw = exprIn.value.trim();
      if (!raw) return;
      try {
        const { value, assignedVar } = evalMathExpression(raw, calcVars);
        const rounded = Math.round(value * 1e10) / 1e10;
        calcVars.ans = rounded;
        if (assignedVar) calcVars[assignedVar] = rounded;
        const formatted = String(rounded);
        resultDisplay.style.color = "#34d399";
        resultDisplay.textContent = assignedVar ? `${assignedVar} = ${formatted}` : `= ${formatted}`;
        calcHistory.unshift({ expr: raw, result: formatted });
        if (calcHistory.length > 30) calcHistory.pop();
        renderTape();
      } catch (e) {
        resultDisplay.style.color = "#f87171";
        resultDisplay.textContent = (e as Error).message || "计算错误";
      }
    };

    exprIn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        runEval();
      }
    });

    const keypad = el("div");
    keypad.style.cssText = "display:grid;grid-template-columns:repeat(5,1fr);gap:6px;";
    const keys = [
      "sin(", "cos(", "tan(", "sqrt(", "^",
      "ln(", "log(", "pi", "e", "ans",
      "7", "8", "9", "/", "(",
      "4", "5", "6", "*", ")",
      "1", "2", "3", "-", "C",
      "0", ".", "%", "+", "=",
    ];
    for (const k of keys) {
      const b = el("button", { type: "button" }, k);
      b.style.cssText =
        k === "="
          ? "padding:10px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#34d399);color:#0f172a;font-weight:800;font-size:14px;cursor:pointer;"
          : "padding:9px;border-radius:10px;border:1px solid rgba(148,163,184,.24);background:rgba(15,23,42,.55);color:#f1f5f9;font-family:ui-monospace,monospace;font-size:13px;cursor:pointer;";
      b.addEventListener("click", () => {
        if (k === "=") runEval();
        else if (k === "C") {
          exprIn.value = "";
          exprIn.focus();
        } else {
          exprIn.value += k;
          exprIn.focus();
        }
      });
      keypad.append(b);
    }

    left.append(exprIn, resultDisplay, keypad);
    grid.append(left, tape);
    body.append(grid);
    renderTape();
  };

  const renderDaily = () => {
    body.replaceChildren();
    const grid = el("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start;";

    // 左侧：个税估算
    const taxBox = el("div");
    taxBox.style.cssText =
      "padding:14px;border-radius:16px;background:rgba(15,23,42,.56);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:9px;";
    taxBox.append(el("strong", undefined, "💼 个人所得税参考估算（年度综合 7 级）"));

    const taxOut = el("div");
    taxOut.style.cssText =
      "padding:10px 12px;border-radius:12px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.24);font-size:12.5px;line-height:1.75;";

    const repaintTax = () => {
      const r = estimateAnnualIncomeTax(taxGross, taxSocial, taxDed);
      taxOut.replaceChildren(
        el("div", undefined, `估算月均税后实发：${fmtMoney(r.monthlyAvgNet)}`),
        el("div", undefined, `年度应纳税所得额：${fmtMoney(r.taxable)}`),
        el("div", undefined, `年度预估个税：${fmtMoney(r.annualTax)}（综合税负率 ${r.effectiveRatePct}%）`),
        el("div", undefined, "注：纯本地公式参考估算（按 60,000/年减除费用），不作为申报依据。"),
      );
    };

    const mkTaxIn = (lbl: string, val: number, set: (n: number) => void) => {
      const l = el("label");
      l.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:12px;";
      l.append(el("span", undefined, lbl));
      const inp = el("input", { type: "number", step: "100" }) as HTMLInputElement;
      inp.value = String(val);
      inp.style.cssText = inputStyle;
      inp.addEventListener("input", () => {
        const n = Number(inp.value);
        if (Number.isFinite(n)) {
          set(Math.max(0, n));
          repaintTax();
        }
      });
      l.append(inp);
      return l;
    };
    taxBox.append(
      mkTaxIn("税前月薪（元）", taxGross, (n) => (taxGross = n)),
      mkTaxIn("个人五险一金/月（元）", taxSocial, (n) => (taxSocial = n)),
      mkTaxIn("专项附加扣除/月（房租/子女/赡养等）", taxDed, (n) => (taxDed = n)),
      taxOut,
    );
    repaintTax();

    // 右侧：多人 AA 分账结算器
    const aaBox = el("div");
    aaBox.style.cssText =
      "padding:14px;border-radius:16px;background:rgba(15,23,42,.56);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:9px;";
    const aaHead = el("div");
    aaHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;";
    aaHead.append(el("strong", undefined, "🧾 多人 AA 最小转账结算器"));
    const addMemberBtn = el("button", { type: "button" }, "+ 添加成员");
    addMemberBtn.style.cssText = btnStyle;
    aaHead.append(addMemberBtn);

    const aaList = el("div");
    aaList.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    const aaResult = el("div");
    aaResult.style.cssText =
      "padding:10px 12px;border-radius:12px;background:rgba(52,211,153,.12);border:1px solid rgba(52,211,153,.24);font-size:12.5px;display:flex;flex-direction:column;gap:5px;";

    const repaintAa = () => {
      aaList.replaceChildren();
      aaMembers.forEach((m, idx) => {
        const row = el("div");
        row.style.cssText = "display:grid;grid-template-columns:1fr 110px auto;gap:6px;align-items:center;";
        const nameIn = el("input", { type: "text", placeholder: "姓名" }) as HTMLInputElement;
        nameIn.value = m.name;
        nameIn.style.cssText = inputStyle;
        nameIn.addEventListener("input", () => { m.name = nameIn.value; renderAaSummary(); });
        const paidIn = el("input", { type: "number", step: "10", placeholder: "垫付(元)" }) as HTMLInputElement;
        paidIn.value = String(m.paid);
        paidIn.style.cssText = inputStyle;
        paidIn.addEventListener("input", () => { m.paid = Math.max(0, Number(paidIn.value) || 0); renderAaSummary(); });
        const rmBtn = el("button", { type: "button" }, "×");
        rmBtn.style.cssText = btnStyle;
        rmBtn.addEventListener("click", () => {
          if (aaMembers.length <= 2) return;
          aaMembers = aaMembers.filter((_, i) => i !== idx);
          repaintAa();
        });
        row.append(nameIn, paidIn, rmBtn);
        aaList.append(row);
      });
      renderAaSummary();
    };

    const renderAaSummary = () => {
      const settled = settleGroupExpenses(aaMembers);
      aaResult.replaceChildren();
      aaResult.append(
        el("strong", undefined, `总支出 ¥${settled.total.toFixed(2)} · 人均 ¥${settled.average.toFixed(2)}`),
      );
      if (!settled.transfers.length) {
        aaResult.append(el("div", undefined, "✅ 大家费用已完全结平，无需转账"));
      } else {
        for (const t of settled.transfers) {
          aaResult.append(el("div", undefined, `👉 ${t.from} 转给 ${t.to}：¥${t.amount.toFixed(2)}`));
        }
        const copyBtn = el("button", { type: "button" }, "📋 复制结算清单");
        copyBtn.style.cssText = "align-self:flex-start;margin-top:4px;" + btnStyle;
        copyBtn.addEventListener("click", async () => {
          const text = [
            `AA 结算清单（总计 ¥${settled.total.toFixed(2)}，人均 ¥${settled.average.toFixed(2)}）`,
            ...settled.transfers.map((t) => `- ${t.from} → ${t.to}：¥${t.amount.toFixed(2)}`),
          ].join("\n");
          try {
            await navigator.clipboard.writeText(text);
            ctx.toast("已复制 AA 结算清单到剪贴板");
          } catch {
            ctx.toast("复制失败");
          }
        });
        aaResult.append(copyBtn);
      }
    };

    addMemberBtn.addEventListener("click", () => {
      aaMembers.push({ name: `成员 ${aaMembers.length + 1}`, paid: 0 });
      repaintAa();
    });

    aaBox.append(aaHead, aaList, aaResult);
    repaintAa();

    grid.append(taxBox, aaBox);
    body.append(grid);
  };

  const renderBody = () => {
    if (activeTab === "mortgage") renderMortgage();
    else if (activeTab === "compound") renderCompound();
    else if (activeTab === "scicalc") renderSciCalc();
    else renderDaily();
  };

  renderTabs();
  renderBody();
}

export const renderFinLabStudio = () =>
  `<div class="os35-host" data-os35-finlab style="height:100%;overflow:hidden;"></div>`;

export const initFinLabStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os35-finlab]") || win;
  mountFinLabApp(host, ctx);
};
