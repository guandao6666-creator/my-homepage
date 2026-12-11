/**
 * Guandao OS 1.12 · 极光发票报价与收支账单工坊（Aurora Invoice & Quote Studio）纯逻辑引擎
 *
 * 100% 离线零依赖：
 *   - 6 种主流币种（CNY/USD/EUR/GBP/JPY/HKD），使用最小货币整数单位（分/日元）精确计算，杜绝浮点误差
 *   - 完整人民币财务大写转换（支持 0、角分、万/亿段连续零规范与负数）
 *   - 支持分项折扣、分税率汇总（增值税/GST）、整单折扣（百分比或定额）、附加费、已付定金与应付尾款
 *   - 3 套真实商业模板 + 独立离线 A4 HTML 导出 + CSV 明细 + JSON 备份 + Notes Markdown 汇总
 */

export type CurrencyCode = "CNY" | "USD" | "EUR" | "GBP" | "JPY" | "HKD";
export type InvoiceKind = "quote" | "invoice" | "settlement";
export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue";
export type InvoiceTheme = "slate" | "aurora" | "classic";

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
  decimals: number;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  CNY: { code: "CNY", symbol: "¥", label: "人民币 (CNY ¥)", decimals: 2 },
  USD: { code: "USD", symbol: "$", label: "美元 (USD $)", decimals: 2 },
  EUR: { code: "EUR", symbol: "€", label: "欧元 (EUR €)", decimals: 2 },
  GBP: { code: "GBP", symbol: "£", label: "英镑 (GBP £)", decimals: 2 },
  JPY: { code: "JPY", symbol: "¥", label: "日元 (JPY ¥)", decimals: 0 },
  HKD: { code: "HKD", symbol: "HK$", label: "港币 (HKD HK$)", decimals: 2 },
};

export interface InvoiceLineItem {
  id: string;
  name: string;
  detail: string;
  qty: number;
  unit: string;
  unitPrice: number;
  discountPct: number;
  taxRatePct: number;
}

export interface InvoiceDocument {
  id: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  theme: InvoiceTheme;
  number: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  sellerName: string;
  sellerContact: string;
  sellerTaxId: string;
  buyerName: string;
  buyerContact: string;
  buyerTaxId: string;
  items: InvoiceLineItem[];
  globalDiscountMode: "percent" | "fixed";
  globalDiscountValue: number;
  extraFeeLabel: string;
  extraFee: number;
  depositPaid: number;
  paymentInfo: string;
  notes: string;
  updatedAt: number;
}

export interface ComputedLineItem {
  id: string;
  gross: number;
  discountAmount: number;
  netBeforeTax: number;
  taxAmount: number;
  lineTotal: number;
}

export interface TaxBreakdownEntry {
  ratePct: number;
  taxableBase: number;
  taxAmount: number;
}

export interface InvoiceTotals {
  lines: ComputedLineItem[];
  subtotalBeforeDiscount: number;
  itemDiscountTotal: number;
  netAfterItemDiscount: number;
  globalDiscountAmount: number;
  taxableSubtotal: number;
  taxTotal: number;
  taxBreakdown: TaxBreakdownEntry[];
  extraFee: number;
  grandTotal: number;
  depositPaid: number;
  balanceDue: number;
  rmbUppercase: string;
}

const KIND_LABELS: Record<InvoiceKind, { zh: string; en: string; prefix: string }> = {
  quote: { zh: "商业报价单", en: "QUOTATION", prefix: "QT" },
  invoice: { zh: "商业发票 / 请款单", en: "INVOICE", prefix: "INV" },
  settlement: { zh: "项目对账结算单", en: "SETTLEMENT", prefix: "STL" },
};

export const STATUS_META: Record<InvoiceStatus, { label: string; color: string }> = {
  draft: { label: "草稿", color: "#94a3b8" },
  sent: { label: "已发出", color: "#38bdf8" },
  paid: { label: "已结清", color: "#34d399" },
  overdue: { label: "已逾期", color: "#f87171" },
};

export function getKindMeta(kind: InvoiceKind) {
  return KIND_LABELS[kind] || KIND_LABELS.invoice;
}

function minorFactor(currency: CurrencyCode): number {
  const dec = CURRENCIES[currency]?.decimals ?? 2;
  return dec === 0 ? 1 : Math.pow(10, dec);
}

function toMinor(amount: number, factor: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * factor);
}

function fromMinor(minor: number, factor: number): number {
  return factor === 1 ? Math.round(minor) : Math.round(minor) / factor;
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const meta = CURRENCIES[currency] || CURRENCIES.CNY;
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(meta.decimals);
  const [intPart, decPart] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart !== undefined ? `${sign}${meta.symbol}${grouped}.${decPart}` : `${sign}${meta.symbol}${grouped}`;
}

/**
 * 严格遵循中国财务规范的人民币大写转换（精度至分）
 */
export function toChineseRmbUppercase(amount: number): string {
  if (!Number.isFinite(amount)) return "零元整";
  const neg = amount < 0;
  const totalFen = Math.round(Math.abs(amount) * 100);
  if (totalFen === 0) return "零元整";

  const DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
  const SMALL_UNITS = ["", "拾", "佰", "仟"];
  const BIG_UNITS = ["", "万", "亿", "兆"];

  const yuanInt = Math.floor(totalFen / 100);
  const jiao = Math.floor((totalFen % 100) / 10);
  const fen = totalFen % 10;

  let intResult = "";
  if (yuanInt > 0) {
    const str = String(yuanInt);
    const groups: string[] = [];
    for (let i = str.length; i > 0; i -= 4) {
      groups.unshift(str.slice(Math.max(0, i - 4), i));
    }

    let needZeroAcrossGroup = false;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const grp = groups[gIdx];
      const bigUnit = BIG_UNITS[groups.length - 1 - gIdx] || "";
      let grpOut = "";
      let zeroPending = false;
      let hasNonZero = false;

      for (let i = 0; i < grp.length; i++) {
        const d = Number(grp[i]);
        const unit = SMALL_UNITS[grp.length - 1 - i];
        if (d === 0) {
          if (hasNonZero || intResult.length > 0) zeroPending = true;
        } else {
          if (zeroPending || (needZeroAcrossGroup && !hasNonZero)) {
            grpOut += "零";
          }
          grpOut += DIGITS[d] + unit;
          hasNonZero = true;
          zeroPending = false;
          needZeroAcrossGroup = false;
        }
      }

      if (hasNonZero) {
        intResult += grpOut + bigUnit;
        // 若本组最后一位是 0，下一组开头需要补零
        if (grp[grp.length - 1] === "0") {
          needZeroAcrossGroup = true;
        }
      } else if (intResult.length > 0) {
        needZeroAcrossGroup = true;
      }
    }
    intResult += "元";
  }

  let decResult = "";
  if (jiao === 0 && fen === 0) {
    decResult = "整";
  } else {
    if (jiao > 0) {
      decResult += `${DIGITS[jiao]}角`;
    } else if (yuanInt > 0 && fen > 0) {
      decResult += "零";
    }
    if (fen > 0) {
      decResult += `${DIGITS[fen]}分`;
    } else {
      decResult += "整";
    }
  }

  return `${neg ? "负" : ""}${intResult}${decResult}`;
}

export function calculateInvoiceTotals(doc: InvoiceDocument): InvoiceTotals {
  const factor = minorFactor(doc.currency);
  const computedLines: ComputedLineItem[] = [];
  let subtotalMinor = 0;
  let itemDiscountMinor = 0;
  let netAfterItemMinor = 0;

  for (const item of doc.items) {
    const qty = Math.max(0, Number.isFinite(item.qty) ? item.qty : 0);
    const price = Math.max(0, Number.isFinite(item.unitPrice) ? item.unitPrice : 0);
    const discPct = Math.max(0, Math.min(100, Number.isFinite(item.discountPct) ? item.discountPct : 0));
    const taxPct = Math.max(0, Math.min(100, Number.isFinite(item.taxRatePct) ? item.taxRatePct : 0));

    const grossMinor = toMinor(qty * price, factor);
    const discMinor = Math.round((grossMinor * discPct) / 100);
    const netMinor = Math.max(0, grossMinor - discMinor);
    const taxMinor = Math.round((netMinor * taxPct) / 100);
    const lineTotalMinor = netMinor + taxMinor;

    subtotalMinor += grossMinor;
    itemDiscountMinor += discMinor;
    netAfterItemMinor += netMinor;

    computedLines.push({
      id: item.id,
      gross: fromMinor(grossMinor, factor),
      discountAmount: fromMinor(discMinor, factor),
      netBeforeTax: fromMinor(netMinor, factor),
      taxAmount: fromMinor(taxMinor, factor),
      lineTotal: fromMinor(lineTotalMinor, factor),
    });
  }

  // 整单折扣按税前小计折算，再按比例分摊到各税率组以确保税额精准
  let globalDiscountMinor = 0;
  const gdVal = Math.max(0, Number.isFinite(doc.globalDiscountValue) ? doc.globalDiscountValue : 0);
  if (doc.globalDiscountMode === "percent") {
    const pct = Math.min(100, gdVal);
    globalDiscountMinor = Math.round((netAfterItemMinor * pct) / 100);
  } else {
    globalDiscountMinor = Math.min(netAfterItemMinor, toMinor(gdVal, factor));
  }

  const taxableSubtotalMinor = Math.max(0, netAfterItemMinor - globalDiscountMinor);
  const scaleRatio = netAfterItemMinor > 0 ? taxableSubtotalMinor / netAfterItemMinor : 0;

  const taxGroupMap = new Map<number, { baseMinor: number; taxMinor: number }>();
  for (let i = 0; i < doc.items.length; i++) {
    const rate = Math.max(0, Math.min(100, Number.isFinite(doc.items[i].taxRatePct) ? doc.items[i].taxRatePct : 0));
    const lineNetMinor = toMinor(computedLines[i].netBeforeTax, factor);
    const scaledBaseMinor = Math.round(lineNetMinor * scaleRatio);
    const scaledTaxMinor = Math.round((scaledBaseMinor * rate) / 100);
    const prev = taxGroupMap.get(rate) || { baseMinor: 0, taxMinor: 0 };
    prev.baseMinor += scaledBaseMinor;
    prev.taxMinor += scaledTaxMinor;
    taxGroupMap.set(rate, prev);
  }

  let taxTotalMinor = 0;
  const taxBreakdown: TaxBreakdownEntry[] = [];
  for (const [ratePct, entry] of Array.from(taxGroupMap.entries()).sort((a, b) => a[0] - b[0])) {
    taxTotalMinor += entry.taxMinor;
    if (ratePct > 0 || entry.taxMinor > 0) {
      taxBreakdown.push({
        ratePct,
        taxableBase: fromMinor(entry.baseMinor, factor),
        taxAmount: fromMinor(entry.taxMinor, factor),
      });
    }
  }

  const extraFeeMinor = toMinor(Number.isFinite(doc.extraFee) ? doc.extraFee : 0, factor);
  const grandTotalMinor = Math.max(0, taxableSubtotalMinor + taxTotalMinor + extraFeeMinor);
  const depositMinor = Math.max(0, toMinor(Number.isFinite(doc.depositPaid) ? doc.depositPaid : 0, factor));
  const balanceMinor = grandTotalMinor - depositMinor;

  const grandTotal = fromMinor(grandTotalMinor, factor);
  const balanceDue = fromMinor(balanceMinor, factor);

  return {
    lines: computedLines,
    subtotalBeforeDiscount: fromMinor(subtotalMinor, factor),
    itemDiscountTotal: fromMinor(itemDiscountMinor, factor),
    netAfterItemDiscount: fromMinor(netAfterItemMinor, factor),
    globalDiscountAmount: fromMinor(globalDiscountMinor, factor),
    taxableSubtotal: fromMinor(taxableSubtotalMinor, factor),
    taxTotal: fromMinor(taxTotalMinor, factor),
    taxBreakdown,
    extraFee: fromMinor(extraFeeMinor, factor),
    grandTotal,
    depositPaid: fromMinor(depositMinor, factor),
    balanceDue,
    rmbUppercase: toChineseRmbUppercase(balanceDue),
  };
}

function todayIso(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const INVOICE_TEMPLATES: Record<string, { label: string; create: () => InvoiceDocument }> = {
  "dev-quote-cny": {
    label: "💻 软件研发报价单 (CNY)",
    create: () => ({
      id: `doc-${Date.now()}`,
      kind: "quote",
      status: "draft",
      theme: "aurora",
      number: `QT-${new Date().getFullYear()}-001`,
      issueDate: todayIso(0),
      dueDate: todayIso(15),
      currency: "CNY",
      sellerName: "极光独立开发工作室",
      sellerContact: "hello@aurora-studio.example · 北京市海淀区",
      sellerTaxId: "91110108MA0000000X",
      buyerName: "星辰科技有限公司",
      buyerContact: "产品部 · finance@xingchen.example",
      buyerTaxId: "91310115MA1111111Y",
      items: [
        {
          id: "i1",
          name: "核心业务架构与 UI 原型设计",
          detail: "含响应式桌面与移动端组件库、设计令牌规范",
          qty: 5,
          unit: "人天",
          unitPrice: 1800,
          discountPct: 0,
          taxRatePct: 6,
        },
        {
          id: "i2",
          name: "全栈功能开发与 Cloudflare Workers 部署",
          detail: "含 D1 数据库建模、鉴权接口与自动化单元测试",
          qty: 12,
          unit: "人天",
          unitPrice: 2000,
          discountPct: 5,
          taxRatePct: 6,
        },
        {
          id: "i3",
          name: "上线压测、安全基线检查与交付文档",
          detail: "含 30 天免费运维保障",
          qty: 1,
          unit: "项",
          unitPrice: 3500,
          discountPct: 0,
          taxRatePct: 6,
        },
      ],
      globalDiscountMode: "percent",
      globalDiscountValue: 0,
      extraFeeLabel: "第三方云资源代采",
      extraFee: 0,
      depositPaid: 10000,
      paymentInfo: "开户行：招商银行北京中关村支行\n账户名：极光独立开发工作室\n账号：6214 8301 0000 1234",
      notes: "1. 本报价有效期 15 个自然日。\n2. 签约后支付 30% 首付款，验收上线后 5 个工作日内结清尾款。",
      updatedAt: Date.now(),
    }),
  },
  "freelance-usd": {
    label: "🌍 国际自由职业 Invoice (USD)",
    create: () => ({
      id: `doc-${Date.now()}`,
      kind: "invoice",
      status: "sent",
      theme: "slate",
      number: `INV-${new Date().getFullYear()}-042`,
      issueDate: todayIso(0),
      dueDate: todayIso(14),
      currency: "USD",
      sellerName: "Alex Chen · Independent Engineer",
      sellerContact: "alex@example.dev · UTC+8",
      sellerTaxId: "TIN-EXEMPT",
      buyerName: "Northstar Labs Inc.",
      buyerContact: "AP Team · billing@northstar.example",
      buyerTaxId: "EIN 84-1234567",
      items: [
        {
          id: "u1",
          name: "Frontend Performance Optimization Sprint",
          detail: "Core Web Vitals audit, bundle splitting & Canvas rendering refactor",
          qty: 28,
          unit: "hrs",
          unitPrice: 85,
          discountPct: 0,
          taxRatePct: 0,
        },
        {
          id: "u2",
          name: "TypeScript SDK & API Documentation",
          detail: "Strict typed client + 100% unit test coverage",
          qty: 12,
          unit: "hrs",
          unitPrice: 85,
          discountPct: 10,
          taxRatePct: 0,
        },
      ],
      globalDiscountMode: "fixed",
      globalDiscountValue: 0,
      extraFeeLabel: "Wire Transfer Fee",
      extraFee: 25,
      depositPaid: 0,
      paymentInfo: "WISE / SWIFT Transfer\nBeneficiary: Alex Chen\nIBAN / Routing: 026073150 · Account: 8310002491",
      notes: "Payment terms: Net 14 days. Please include invoice number in transfer memo.",
      updatedAt: Date.now(),
    }),
  },
  "design-settlement-cny": {
    label: "🎨 品牌设计对账结算单 (CNY)",
    create: () => ({
      id: `doc-${Date.now()}`,
      kind: "settlement",
      status: "paid",
      theme: "classic",
      number: `STL-${new Date().getFullYear()}-009`,
      issueDate: todayIso(0),
      dueDate: todayIso(7),
      currency: "CNY",
      sellerName: "清风视觉设计事务所",
      sellerContact: "design@qingfeng.example",
      sellerTaxId: "92330106MA2222222Z",
      buyerName: "青禾咖啡品牌管理有限公司",
      buyerContact: "市场部 · brand@qinghe.example",
      buyerTaxId: "91330106MA3333333A",
      items: [
        {
          id: "d1",
          name: "品牌主视觉 VI 与 Logo 矢量规范手册",
          detail: "含 SVG/AI/PDF 源文件及色彩排版标准",
          qty: 1,
          unit: "套",
          unitPrice: 8800,
          discountPct: 0,
          taxRatePct: 3,
        },
        {
          id: "d2",
          name: "秋季新品包装与线下海报延展",
          detail: "6 款杯套 + 3 款灯箱海报印刷打样文件",
          qty: 9,
          unit: "款",
          unitPrice: 650,
          discountPct: 10,
          taxRatePct: 3,
        },
      ],
      globalDiscountMode: "fixed",
      globalDiscountValue: 300,
      extraFeeLabel: "加急打样顺丰运费",
      extraFee: 120,
      depositPaid: 6000,
      paymentInfo: "支付宝企业账户：pay@qingfeng.example\n对公账户：工商银行杭州西湖支行 1202 0204 0900 8888",
      notes: "设计定稿源文件已通过 Guandao Cloud Drive 交付，双方核对无误后完成尾款结算。",
      updatedAt: Date.now(),
    }),
  },
};

function escHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 生成可离线双击打开与纯净 A4 打印的独立 HTML（不写入当前页面 DOM） */
export function buildInvoiceStandaloneHtml(doc: InvoiceDocument): string {
  const totals = calculateInvoiceTotals(doc);
  const km = getKindMeta(doc.kind);
  const accent =
    doc.theme === "aurora" ? "#0284c7" : doc.theme === "classic" ? "#1e293b" : "#334155";
  const headerBg =
    doc.theme === "aurora"
      ? "linear-gradient(135deg,#0f172a,#0369a1)"
      : doc.theme === "classic"
        ? "#111827"
        : "#1e293b";

  const rowsHtml = doc.items
    .map((it, idx) => {
      const c = totals.lines[idx];
      return `<tr>
        <td><strong>${escHtml(it.name)}</strong>${it.detail ? `<div class="sub">${escHtml(it.detail)}</div>` : ""}</td>
        <td class="num">${it.qty} ${escHtml(it.unit)}</td>
        <td class="num">${escHtml(formatMoney(it.unitPrice, doc.currency))}</td>
        <td class="num">${it.discountPct > 0 ? `-${it.discountPct}%` : "—"}</td>
        <td class="num">${it.taxRatePct > 0 ? `${it.taxRatePct}%` : "免税"}</td>
        <td class="num"><strong>${escHtml(formatMoney(c?.lineTotal ?? 0, doc.currency))}</strong></td>
      </tr>`;
    })
    .join("\n");

  const taxRows = totals.taxBreakdown
    .map(
      (t) =>
        `<div class="sum-row"><span>税费 (${t.ratePct}% · 税基 ${escHtml(formatMoney(t.taxableBase, doc.currency))})</span><span>${escHtml(formatMoney(t.taxAmount, doc.currency))}</span></div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escHtml(km.zh)} - ${escHtml(doc.number)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; background:#f1f5f9; color:#0f172a; font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif; font-size:13px; line-height:1.55; }
  .sheet { max-width:820px; margin:0 auto; background:#fff; border-radius:12px; overflow:hidden; box-shadow:0 12px 36px rgba(15,23,42,.12); }
  .hero { background:${headerBg}; color:#fff; padding:26px 30px; display:flex; justify-content:space-between; align-items:flex-start; gap:16px; }
  .hero h1 { margin:0; font-size:22px; letter-spacing:.5px; }
  .hero .en { font-size:11px; opacity:.75; letter-spacing:2px; margin-bottom:4px; }
  .meta { text-align:right; font-size:12px; opacity:.92; }
  .meta b { font-size:14px; display:block; margin-bottom:4px; }
  .body { padding:24px 30px; }
  .parties { display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:22px; padding-bottom:16px; border-bottom:1px solid #e2e8f0; }
  .party h3 { margin:0 0 6px; font-size:11px; text-transform:uppercase; letter-spacing:1px; color:${accent}; }
  .party .name { font-size:15px; font-weight:700; margin-bottom:3px; }
  .party .info { font-size:12px; color:#475569; white-space:pre-line; }
  table { width:100%; border-collapse:collapse; margin-bottom:18px; }
  th { text-align:left; font-size:11.5px; color:#475569; padding:9px 8px; border-bottom:2px solid #cbd5e1; background:#f8fafc; }
  td { padding:10px 8px; border-bottom:1px solid #e2e8f0; vertical-align:top; }
  td .sub { font-size:11.5px; color:#64748b; margin-top:2px; }
  .num { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
  .summary { margin-left:auto; width:340px; max-width:100%; display:flex; flex-direction:column; gap:6px; }
  .sum-row { display:flex; justify-content:space-between; font-size:12.5px; color:#334155; }
  .sum-total { border-top:2px solid ${accent}; padding-top:8px; margin-top:4px; font-size:16px; font-weight:700; color:#0f172a; }
  .rmb { font-size:12px; color:${accent}; text-align:right; margin-top:2px; font-weight:600; }
  .foot { margin-top:24px; padding-top:16px; border-top:1px dashed #cbd5e1; display:grid; grid-template-columns:1fr 1fr; gap:18px; font-size:12px; color:#475569; }
  .foot h4 { margin:0 0 6px; font-size:12px; color:#0f172a; }
  .foot p { margin:0; white-space:pre-line; }
  @media print { body { background:#fff; padding:0; } .sheet { box-shadow:none; border-radius:0; max-width:none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hero">
      <div>
        <div class="en">${escHtml(km.en)}</div>
        <h1>${escHtml(km.zh)}</h1>
      </div>
      <div class="meta">
        <b>${escHtml(doc.number)}</b>
        <div>开具日期：${escHtml(doc.issueDate)}</div>
        <div>到期 / 有效至：${escHtml(doc.dueDate)}</div>
      </div>
    </div>
    <div class="body">
      <div class="parties">
        <div class="party">
          <h3>开具方 / FROM</h3>
          <div class="name">${escHtml(doc.sellerName)}</div>
          <div class="info">${escHtml(doc.sellerContact)}${doc.sellerTaxId ? `\n税号 / ID：${escHtml(doc.sellerTaxId)}` : ""}</div>
        </div>
        <div class="party">
          <h3>客户方 / BILL TO</h3>
          <div class="name">${escHtml(doc.buyerName)}</div>
          <div class="info">${escHtml(doc.buyerContact)}${doc.buyerTaxId ? `\n税号 / ID：${escHtml(doc.buyerTaxId)}` : ""}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>项目名称与说明</th>
            <th class="num">数量</th>
            <th class="num">单价</th>
            <th class="num">折扣</th>
            <th class="num">税率</th>
            <th class="num">含税小计</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="summary">
        <div class="sum-row"><span>项目原价合计</span><span>${escHtml(formatMoney(totals.subtotalBeforeDiscount, doc.currency))}</span></div>
        ${totals.itemDiscountTotal > 0 ? `<div class="sum-row"><span>分项折扣减免</span><span>-${escHtml(formatMoney(totals.itemDiscountTotal, doc.currency))}</span></div>` : ""}
        ${totals.globalDiscountAmount > 0 ? `<div class="sum-row"><span>整单优惠</span><span>-${escHtml(formatMoney(totals.globalDiscountAmount, doc.currency))}</span></div>` : ""}
        ${taxRows}
        ${totals.extraFee !== 0 ? `<div class="sum-row"><span>${escHtml(doc.extraFeeLabel || "附加费用")}</span><span>${escHtml(formatMoney(totals.extraFee, doc.currency))}</span></div>` : ""}
        <div class="sum-row"><strong>含税总金额</strong><strong>${escHtml(formatMoney(totals.grandTotal, doc.currency))}</strong></div>
        ${totals.depositPaid > 0 ? `<div class="sum-row"><span>已付定金 / 预付款</span><span>-${escHtml(formatMoney(totals.depositPaid, doc.currency))}</span></div>` : ""}
        <div class="sum-row sum-total"><span>本期应付余额</span><span>${escHtml(formatMoney(totals.balanceDue, doc.currency))}</span></div>
        ${doc.currency === "CNY" ? `<div class="rmb">人民币大写：${escHtml(totals.rmbUppercase)}</div>` : ""}
      </div>
      <div class="foot">
        <div><h4>收款账户信息</h4><p>${escHtml(doc.paymentInfo || "—")}</p></div>
        <div><h4>备注与付款条款</h4><p>${escHtml(doc.notes || "—")}</p></div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildInvoiceCsv(doc: InvoiceDocument): string {
  const totals = calculateInvoiceTotals(doc);
  const escCsv = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["单号", "项目名称", "说明", "数量", "单位", "单价", "折扣%", "税率%", "税前小计", "税额", "含税合计"];
  const rows = doc.items.map((it, i) => {
    const c = totals.lines[i];
    return [
      doc.number,
      it.name,
      it.detail,
      it.qty,
      it.unit,
      it.unitPrice,
      it.discountPct,
      it.taxRatePct,
      c?.netBeforeTax ?? 0,
      c?.taxAmount ?? 0,
      c?.lineTotal ?? 0,
    ].map(escCsv).join(",");
  });
  return "\uFEFF" + [header.map(escCsv).join(","), ...rows].join("\r\n");
}

export function buildInvoiceMarkdown(doc: InvoiceDocument): string {
  const totals = calculateInvoiceTotals(doc);
  const km = getKindMeta(doc.kind);
  const lines: string[] = [
    `# ${km.zh} · ${doc.number}`,
    "",
    `- **开具方**：${doc.sellerName}`,
    `- **客户方**：${doc.buyerName}`,
    `- **日期**：${doc.issueDate} ～ ${doc.dueDate}`,
    `- **状态**：${STATUS_META[doc.status].label} · 币种 ${doc.currency}`,
    "",
    "| 项目 | 数量 | 单价 | 折扣 | 税率 | 含税小计 |",
    "| :--- | ---: | ---: | ---: | ---: | ---: |",
  ];
  doc.items.forEach((it, idx) => {
    const c = totals.lines[idx];
    lines.push(
      `| ${it.name} | ${it.qty} ${it.unit} | ${formatMoney(it.unitPrice, doc.currency)} | ${it.discountPct}% | ${it.taxRatePct}% | ${formatMoney(c?.lineTotal ?? 0, doc.currency)} |`,
    );
  });
  lines.push(
    "",
    `- **含税总额**：${formatMoney(totals.grandTotal, doc.currency)}`,
    `- **已付定金**：${formatMoney(totals.depositPaid, doc.currency)}`,
    `- **应付余额**：**${formatMoney(totals.balanceDue, doc.currency)}**`,
  );
  if (doc.currency === "CNY") {
    lines.push(`- **人民币大写**：${totals.rmbUppercase}`);
  }
  if (doc.paymentInfo) {
    lines.push("", "## 收款信息", "", doc.paymentInfo);
  }
  if (doc.notes) {
    lines.push("", "## 备注条款", "", doc.notes);
  }
  return lines.join("\n");
}
