/**
 * Guandao OS 2.0.1 · 极光订阅账单、续费预警与数字资产台账引擎（Subs Engine）
 *
 * 纯函数零 DOM，支持：
 *   - 6 币种汇率归一化（CNY 基准）+ 周/月/季/年/买断周期折算（月均 / 年化 / 日均）
 *   - 精准下次续费日期推算、7/30 天即将扣款预警与未来 12 个月月度现金流预测
 *   - 分类占比统计、低频/高单价浪费体检与取消后年化节省估算
 *   - 标准 RFC 5545 .ics 提前 3 天续费提醒日历生成 + UTF-8 BOM CSV + Markdown 审计报告
 */

export type SubCurrency = "CNY" | "USD" | "EUR" | "JPY" | "HKD" | "GBP";
export type SubCycle = "weekly" | "monthly" | "quarterly" | "yearly" | "lifetime";
export type SubCategory = "ai" | "cloud" | "media" | "productivity" | "gaming" | "life";
export type SubUsage = "daily" | "weekly" | "rare";

export type SubscriptionItem = {
  id: string;
  name: string;
  category: SubCategory;
  price: number;
  currency: SubCurrency;
  cycle: SubCycle;
  nextBillingDate: string; // YYYY-MM-DD
  autoRenew: boolean;
  usage: SubUsage;
  active: boolean;
  note: string;
};

export const CURRENCY_RATES_TO_CNY: Record<SubCurrency, { symbol: string; rate: number; label: string }> = {
  CNY: { symbol: "¥", rate: 1, label: "人民币 CNY" },
  USD: { symbol: "$", rate: 7.25, label: "美元 USD" },
  EUR: { symbol: "€", rate: 7.85, label: "欧元 EUR" },
  JPY: { symbol: "¥", rate: 0.048, label: "日元 JPY" },
  HKD: { symbol: "HK$", rate: 0.93, label: "港币 HKD" },
  GBP: { symbol: "£", rate: 9.2, label: "英镑 GBP" },
};

export const SUB_CATEGORY_META: Record<SubCategory, { emoji: string; label: string; color: string }> = {
  ai: { emoji: "✨", label: "AI 与开发", color: "#c084fc" },
  cloud: { emoji: "☁️", label: "云服务与域名", color: "#38bdf8" },
  media: { emoji: "🎬", label: "影音与音乐", color: "#fb7185" },
  productivity: { emoji: "⚡", label: "效率软件", color: "#34d399" },
  gaming: { emoji: "🎮", label: "游戏会员", color: "#fbbf24" },
  life: { emoji: "🏠", label: "生活与运动", color: "#60a5fa" },
};

export const SUB_CYCLE_LABEL: Record<SubCycle, string> = {
  weekly: "每周",
  monthly: "每月",
  quarterly: "每季",
  yearly: "每年",
  lifetime: "买断/一次性",
};

export const SUB_USAGE_LABEL: Record<SubUsage, string> = {
  daily: "高频使用",
  weekly: "每周使用",
  rare: "很少打开（吃灰）",
};

export const SUB_PRESETS: Array<Omit<SubscriptionItem, "id" | "nextBillingDate">> = [
  { name: "ChatGPT Plus / Claude Pro", category: "ai", price: 20, currency: "USD", cycle: "monthly", autoRenew: true, usage: "daily", active: true, note: "主力 AI 编程与写作助手" },
  { name: "GitHub Copilot", category: "ai", price: 10, currency: "USD", cycle: "monthly", autoRenew: true, usage: "daily", active: true, note: "IDE 自动补全" },
  { name: "iCloud+ 200GB", category: "cloud", price: 21, currency: "CNY", cycle: "monthly", autoRenew: true, usage: "daily", active: true, note: "照片与多端备份" },
  { name: "个人域名续费 (.xin/.com)", category: "cloud", price: 88, currency: "CNY", cycle: "yearly", autoRenew: true, usage: "daily", active: true, note: "Cloudflare Registrar" },
  { name: "VPS 云服务器", category: "cloud", price: 360, currency: "CNY", cycle: "yearly", autoRenew: true, usage: "weekly", active: true, note: "个人项目与反代" },
  { name: "网易云 / Apple Music", category: "media", price: 15, currency: "CNY", cycle: "monthly", autoRenew: true, usage: "daily", active: true, note: "无损流媒体音乐" },
  { name: "Bilibili 大会员", category: "media", price: 168, currency: "CNY", cycle: "yearly", autoRenew: false, usage: "weekly", active: true, note: "4K 高帧率与番剧" },
  { name: "Netflix / YouTube Premium", category: "media", price: 13.99, currency: "USD", cycle: "monthly", autoRenew: true, usage: "rare", active: true, note: "可评估是否暂停" },
  { name: "Notion Plus / Obsidian Sync", category: "productivity", price: 8, currency: "USD", cycle: "monthly", autoRenew: true, usage: "weekly", active: true, note: "知识库同步" },
  { name: "Nintendo Switch Online", category: "gaming", price: 155, currency: "HKD", cycle: "yearly", autoRenew: false, usage: "rare", active: true, note: "联机与云存档" },
  { name: "健身房 / Keep 会员", category: "life", price: 248, currency: "CNY", cycle: "yearly", autoRenew: false, usage: "weekly", active: true, note: "体能课程" },
];

export function toCny(price: number, currency: SubCurrency): number {
  const rate = CURRENCY_RATES_TO_CNY[currency]?.rate ?? 1;
  return Math.max(0, Number(price || 0)) * rate;
}

export function annualizedCny(item: Pick<SubscriptionItem, "price" | "currency" | "cycle" | "active">): number {
  if (!item.active) return 0;
  const cny = toCny(item.price, item.currency);
  if (item.cycle === "weekly") return cny * 52;
  if (item.cycle === "monthly") return cny * 12;
  if (item.cycle === "quarterly") return cny * 4;
  if (item.cycle === "yearly") return cny;
  return 0; // lifetime amortized separately
}

export function monthlyEquivCny(item: Pick<SubscriptionItem, "price" | "currency" | "cycle" | "active">): number {
  return annualizedCny(item) / 12;
}

function parseYmd(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatYmd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addCycleDate(base: Date, cycle: SubCycle): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (cycle === "weekly") next.setDate(next.getDate() + 7);
  else if (cycle === "monthly") next.setMonth(next.getMonth() + 1);
  else if (cycle === "quarterly") next.setMonth(next.getMonth() + 3);
  else if (cycle === "yearly") next.setFullYear(next.getFullYear() + 1);
  return next;
}

/** 计算相对于参考日期的下一次实际续费日期与剩余天数 */
export function computeNextRenewal(
  item: SubscriptionItem,
  refDate: Date = new Date(),
): { nextDate: string; daysUntil: number } | null {
  if (!item.active || item.cycle === "lifetime") return null;
  const parsed = parseYmd(item.nextBillingDate);
  if (!parsed) return null;
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  let cursor = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  let guard = 0;
  while (cursor.getTime() < today.getTime() && guard < 200) {
    cursor = addCycleDate(cursor, item.cycle);
    guard++;
  }
  const daysUntil = Math.round((cursor.getTime() - today.getTime()) / 86_400_000);
  return { nextDate: formatYmd(cursor), daysUntil };
}

export type SubsSummary = {
  activeCount: number;
  monthlyCny: number;
  annualCny: number;
  dailyCny: number;
  lifetimeTotalCny: number;
  upcoming30Days: Array<{ item: SubscriptionItem; nextDate: string; daysUntil: number; amountCny: number }>;
  monthlyForecast12: Array<{ monthKey: string; label: string; amountCny: number; count: number }>;
  categoryBreakdown: Array<{ category: SubCategory; label: string; emoji: string; color: string; annualCny: number; pct: number }>;
  wasteCandidates: Array<{ item: SubscriptionItem; annualCny: number; reason: string }>;
  potentialAnnualSavingsCny: number;
};

export function analyzeSubscriptions(items: SubscriptionItem[], refDate: Date = new Date()): SubsSummary {
  const active = items.filter((i) => i.active);
  const annualCny = active.reduce((s, i) => s + annualizedCny(i), 0);
  const monthlyCny = annualCny / 12;
  const dailyCny = annualCny / 365;
  const lifetimeTotalCny = active
    .filter((i) => i.cycle === "lifetime")
    .reduce((s, i) => s + toCny(i.price, i.currency), 0);

  const upcoming30Days: SubsSummary["upcoming30Days"] = [];
  for (const item of active) {
    const ren = computeNextRenewal(item, refDate);
    if (ren && ren.daysUntil >= 0 && ren.daysUntil <= 30) {
      upcoming30Days.push({
        item,
        nextDate: ren.nextDate,
        daysUntil: ren.daysUntil,
        amountCny: toCny(item.price, item.currency),
      });
    }
  }
  upcoming30Days.sort((a, b) => a.daysUntil - b.daysUntil);

  // 12-month cashflow projection
  const startMonth = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
  const endHorizon = new Date(refDate.getFullYear(), refDate.getMonth() + 12, 1);
  const buckets = new Map<string, { label: string; amountCny: number; count: number }>();
  for (let i = 0; i < 12; i++) {
    const d = new Date(startMonth.getFullYear(), startMonth.getMonth() + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    buckets.set(key, { label: `${d.getMonth() + 1}月`, amountCny: 0, count: 0 });
  }

  for (const item of active) {
    if (item.cycle === "lifetime") continue;
    const ren = computeNextRenewal(item, refDate);
    if (!ren) continue;
    let cursor = parseYmd(ren.nextDate);
    const cny = toCny(item.price, item.currency);
    let guard = 0;
    while (cursor && cursor.getTime() < endHorizon.getTime() && guard < 80) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
      const b = buckets.get(key);
      if (b) {
        b.amountCny += cny;
        b.count += 1;
      }
      cursor = addCycleDate(cursor, item.cycle);
      guard++;
    }
  }
  const monthlyForecast12 = Array.from(buckets.entries()).map(([monthKey, val]) => ({
    monthKey,
    label: val.label,
    amountCny: Math.round(val.amountCny * 100) / 100,
    count: val.count,
  }));

  // Category breakdown
  const catTotals = new Map<SubCategory, number>();
  for (const item of active) {
    const a = annualizedCny(item);
    if (a > 0) catTotals.set(item.category, (catTotals.get(item.category) || 0) + a);
  }
  const categoryBreakdown = Array.from(catTotals.entries())
    .map(([category, val]) => ({
      category,
      ...SUB_CATEGORY_META[category],
      annualCny: Math.round(val * 100) / 100,
      pct: annualCny > 0 ? Math.round((val / annualCny) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.annualCny - a.annualCny);

  // Waste audit
  const wasteCandidates: SubsSummary["wasteCandidates"] = [];
  for (const item of active) {
    const ann = annualizedCny(item);
    if (item.usage === "rare" && ann > 0) {
      wasteCandidates.push({ item, annualCny: ann, reason: "标记为低频吃灰，建议暂停或降级" });
    } else if (item.autoRenew && item.cycle === "yearly" && ann >= 300 && item.usage !== "daily") {
      wasteCandidates.push({ item, annualCny: ann, reason: "大额自动年付且非高频使用，建议关闭自动续费" });
    }
  }
  wasteCandidates.sort((a, b) => b.annualCny - a.annualCny);
  const potentialAnnualSavingsCny = wasteCandidates.reduce((s, w) => s + w.annualCny, 0);

  return {
    activeCount: active.length,
    monthlyCny: Math.round(monthlyCny * 100) / 100,
    annualCny: Math.round(annualCny * 100) / 100,
    dailyCny: Math.round(dailyCny * 100) / 100,
    lifetimeTotalCny: Math.round(lifetimeTotalCny * 100) / 100,
    upcoming30Days,
    monthlyForecast12,
    categoryBreakdown,
    wasteCandidates,
    potentialAnnualSavingsCny: Math.round(potentialAnnualSavingsCny * 100) / 100,
  };
}

export function buildRenewalIcs(items: SubscriptionItem[], refDate: Date = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guandao OS 2.0.1//Aurora Subscription Ledger//CN",
    "CALSCALE:GREGORIAN",
  ];
  const stamp = refDate.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  for (const item of items) {
    const ren = computeNextRenewal(item, refDate);
    if (!ren) continue;
    const dt = ren.nextDate.replace(/-/g, "");
    const sym = CURRENCY_RATES_TO_CNY[item.currency]?.symbol ?? "¥";
    const summary = `续费提醒：${item.name} (${sym}${item.price} / ${SUB_CYCLE_LABEL[item.cycle]})`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:sub-${item.id}@guandao.xin`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:${summary.replace(/[,;\\]/g, " ")}`,
      `DESCRIPTION:${(item.note || "由 Guandao OS 订阅账单工坊生成").replace(/\r?\n/g, " ")}`,
      "BEGIN:VALARM",
      "TRIGGER:-P3D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${summary.replace(/[,;\\]/g, " ")}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function buildSubsCsv(items: SubscriptionItem[]): string {
  const esc = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    ["名称", "分类", "周期", "原价", "币种", "年化折合(CNY)", "下次续费日", "自动续费", "使用频率", "状态", "备注"].map(esc).join(","),
  ];
  for (const it of items) {
    rows.push(
      [
        it.name,
        SUB_CATEGORY_META[it.category]?.label || it.category,
        SUB_CYCLE_LABEL[it.cycle],
        it.price,
        it.currency,
        annualizedCny(it).toFixed(2),
        it.nextBillingDate,
        it.autoRenew ? "是" : "否",
        SUB_USAGE_LABEL[it.usage],
        it.active ? "生效中" : "已暂停",
        it.note,
      ]
        .map(esc)
        .join(","),
    );
  }
  return "\uFEFF" + rows.join("\n");
}

export function buildSubsMarkdownReport(items: SubscriptionItem[], refDate: Date = new Date()): string {
  const summary = analyzeSubscriptions(items, refDate);
  const lines = [
    `# 💳 个人数字订阅与续费审计报告（${formatYmd(refDate)}）`,
    "",
    `- **在用订阅数**：${summary.activeCount} 项`,
    `- **折合月均开销**：¥${summary.monthlyCny.toFixed(2)} / 月（日均 ¥${summary.dailyCny.toFixed(2)}）`,
    `- **预计全年总开销**：¥${summary.annualCny.toFixed(2)} / 年`,
  ];
  if (summary.potentialAnnualSavingsCny > 0) {
    lines.push(`- **吃灰/低频可优化潜力**：约可省 **¥${summary.potentialAnnualSavingsCny.toFixed(2)} / 年**`);
  }
  lines.push("", "## 未来 30 天续费预警", "");
  if (summary.upcoming30Days.length === 0) {
    lines.push("未来 30 天内暂无即将扣款的订阅。");
  } else {
    for (const u of summary.upcoming30Days) {
      lines.push(`- **${u.nextDate}**（${u.daysUntil} 天后）：${u.item.name} — ¥${u.amountCny.toFixed(2)}${u.item.autoRenew ? "（自动续费）" : ""}`);
    }
  }
  lines.push("", "## 全部订阅明细", "", "| 服务 | 分类 | 周期 | 费用 | 年化(CNY) | 下次续费 | 频率 |", "| --- | --- | --- | ---: | ---: | --- | --- |");
  for (const it of items) {
    const sym = CURRENCY_RATES_TO_CNY[it.currency]?.symbol || "¥";
    lines.push(
      `| ${it.name}${it.active ? "" : " (已暂停)"} | ${SUB_CATEGORY_META[it.category].label} | ${SUB_CYCLE_LABEL[it.cycle]} | ${sym}${it.price} | ¥${annualizedCny(it).toFixed(0)} | ${it.nextBillingDate} | ${SUB_USAGE_LABEL[it.usage]} |`,
    );
  }
  return lines.join("\n");
}
