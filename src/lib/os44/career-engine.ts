/**
 * Guandao OS 2.0.1 · 极光薪酬税后、期权估值与面试题库引擎（Career Engine）
 *
 * 100% 本地离线计算：
 *   - 中国个人所得税综合所得 7 级累进税率（含五险一金个人/企业缴费 + 专项附加扣除）
 *   - 年终奖「单独计税」vs「并入综合所得」双方案精确对比 + 盲区临界点智能预警
 *   - 多 Offer 总包横评（Base / 年终 / 4 年 RSU 归属 / 签字费 / 通勤时间成本 → 真实时薪）
 *   - 自由职业/技术顾问日薪与时薪反推器
 *   - 精选 16 道高频 STAR 行为面试与系统设计题库
 */

export type TaxInput = {
  monthlyGross: number;
  months: number; // e.g. 12 + bonus months
  bonusAmount: number; // explicit annual bonus (CNY)
  socialBase: number; // 五险一金缴费基数
  housingFundRate: number; // 0.05 ~ 0.12
  specialDeductionMonthly: number; // 专项附加扣除（租房/房贷/子女/赡养老人）
};

const ANNUAL_BRACKETS = [
  { max: 36_000, rate: 0.03, quick: 0 },
  { max: 144_000, rate: 0.1, quick: 2_520 },
  { max: 300_000, rate: 0.2, quick: 16_920 },
  { max: 420_000, rate: 0.25, quick: 31_920 },
  { max: 660_000, rate: 0.3, quick: 52_920 },
  { max: 960_000, rate: 0.35, quick: 85_920 },
  { max: Infinity, rate: 0.45, quick: 181_920 },
];

const BONUS_MONTHLY_BRACKETS = [
  { max: 3_000, rate: 0.03, quick: 0 },
  { max: 12_000, rate: 0.1, quick: 210 },
  { max: 25_000, rate: 0.2, quick: 1_410 },
  { max: 35_000, rate: 0.25, quick: 2_660 },
  { max: 55_000, rate: 0.3, quick: 4_410 },
  { max: 80_000, rate: 0.35, quick: 7_160 },
  { max: Infinity, rate: 0.45, quick: 15_160 },
];

export function calcComprehensiveTax(taxableAnnual: number): number {
  const x = Math.max(0, taxableAnnual);
  for (const b of ANNUAL_BRACKETS) {
    if (x <= b.max) return Math.max(0, Math.round((x * b.rate - b.quick) * 100) / 100);
  }
  return 0;
}

export function calcSeparateBonusTax(bonus: number): number {
  const x = Math.max(0, bonus);
  if (x === 0) return 0;
  const monthlyAvg = x / 12;
  for (const b of BONUS_MONTHLY_BRACKETS) {
    if (monthlyAvg <= b.max) return Math.max(0, Math.round((x * b.rate - b.quick) * 100) / 100);
  }
  return 0;
}

export function calculateChinaAnnualCompensation(input: TaxInput) {
  const monthlyGross = Math.max(0, input.monthlyGross);
  const annualBaseGross = monthlyGross * 12;
  const bonus = Math.max(0, input.bonusAmount);
  const totalGross = annualBaseGross + bonus;

  // 个人五险一金比例：养老8% + 医疗2% + 失业0.5% + 公积金(5%~12%)
  const base = Math.max(0, input.socialBase || monthlyGross);
  const hfRate = Math.max(0.05, Math.min(0.12, input.housingFundRate));
  const personalSocialMonthly = base * (0.08 + 0.02 + 0.005);
  const personalHousingMonthly = base * hfRate;
  const personalDeductionAnnual = (personalSocialMonthly + personalHousingMonthly) * 12;
  const employerHousingAnnual = personalHousingMonthly * 12;

  const standardExemptAnnual = 60_000;
  const specialAnnual = Math.max(0, input.specialDeductionMonthly) * 12;

  // 方案 A：年终奖单独计税
  const taxableSalaryOnly = Math.max(0, annualBaseGross - personalDeductionAnnual - standardExemptAnnual - specialAnnual);
  const salaryTaxA = calcComprehensiveTax(taxableSalaryOnly);
  const bonusTaxA = calcSeparateBonusTax(bonus);
  const totalTaxSeparate = Math.round((salaryTaxA + bonusTaxA) * 100) / 100;

  // 方案 B：年终奖并入综合所得
  const taxableCombined = Math.max(0, totalGross - personalDeductionAnnual - standardExemptAnnual - specialAnnual);
  const totalTaxCombined = calcComprehensiveTax(taxableCombined);

  const recommend: "separate" | "combined" = totalTaxSeparate <= totalTaxCombined ? "separate" : "combined";
  const bestTax = Math.min(totalTaxSeparate, totalTaxCombined);
  const taxSaved = Math.round(Math.abs(totalTaxSeparate - totalTaxCombined) * 100) / 100;

  const netCashAnnual = Math.round((totalGross - personalDeductionAnnual - bestTax) * 100) / 100;
  const netCashMonthlyAvg = Math.round((netCashAnnual / 12) * 100) / 100;
  const totalWithDualHousing = Math.round((netCashAnnual + personalHousingMonthly * 12 + employerHousingAnnual) * 100) / 100;
  const effectiveTaxRate = totalGross > 0 ? Math.round((bestTax / totalGross) * 1000) / 10 : 0;

  // 检测年终奖「多发 1 元反而少拿」盲区区间
  const traps = [
    [36_001, 38_566.67],
    [144_001, 160_500],
    [300_001, 318_333.33],
    [420_001, 447_500],
    [660_001, 706_538.46],
    [960_001, 1_120_000],
  ];
  const inBonusTrap = recommend === "separate" && traps.some(([lo, hi]) => bonus >= lo && bonus <= hi);

  return {
    totalGross,
    personalSocialAnnual: Math.round(personalSocialMonthly * 12),
    personalHousingAnnual: Math.round(personalHousingMonthly * 12),
    employerHousingAnnual: Math.round(employerHousingAnnual),
    totalTaxSeparate,
    totalTaxCombined,
    recommend,
    bestTax,
    taxSaved,
    netCashAnnual,
    netCashMonthlyAvg,
    totalWithDualHousing,
    effectiveTaxRate,
    inBonusTrap,
  };
}

export type OfferSpec = {
  id: string;
  company: string;
  monthlyBase: number;
  bonusMonths: number;
  rsu4YearTotal: number;
  rsuMultiplier: number; // e.g. 1.0 or 0.7 or 1.5
  signOn: number;
  weeklyHours: number;
  dailyCommuteMins: number;
};

export function evaluateOffer(offer: OfferSpec) {
  const annualBase = offer.monthlyBase * 12;
  const annualBonus = offer.monthlyBase * Math.max(0, offer.bonusMonths);
  const annualRsu = (offer.rsu4YearTotal * offer.rsuMultiplier) / 4;
  const year1Total = Math.round(annualBase + annualBonus + annualRsu + offer.signOn);
  const avgAnnual4Y = Math.round(annualBase + annualBonus + annualRsu + offer.signOn / 4);
  const taxRes = calculateChinaAnnualCompensation({
    monthlyGross: offer.monthlyBase,
    months: 12 + offer.bonusMonths,
    bonusAmount: annualBonus,
    socialBase: Math.min(offer.monthlyBase, 35_000),
    housingFundRate: 0.12,
    specialDeductionMonthly: 1500,
  });
  const totalWeeklyTimeHours = Math.max(10, offer.weeklyHours + (offer.dailyCommuteMins * 5) / 60);
  const annualWorkHours = totalWeeklyTimeHours * 49; // ~49 work weeks
  const realHourlyGross = Math.round(avgAnnual4Y / annualWorkHours);
  const realHourlyNetCash = Math.round((taxRes.netCashAnnual + annualRsu * 0.8) / annualWorkHours);
  return {
    company: offer.company,
    year1Total,
    avgAnnual4Y,
    netCashAnnual: taxRes.netCashAnnual,
    annualWorkHours: Math.round(annualWorkHours),
    realHourlyGross,
    realHourlyNetCash,
  };
}

export function calculateFreelanceRate(params: {
  targetNetAnnual: number;
  billableRatio: number; // 0.3..0.85
  workDaysPerYear: number; // e.g. 230
  annualOverhead: number;
  effectiveTaxRate: number; // 0.05..0.35
}) {
  const taxDenom = Math.max(0.2, 1 - params.effectiveTaxRate);
  const grossNeeded = (params.targetNetAnnual + params.annualOverhead) / taxDenom;
  const billableDays = Math.max(20, params.workDaysPerYear * Math.max(0.2, Math.min(0.95, params.billableRatio)));
  const dayRate = Math.ceil(grossNeeded / billableDays);
  const hourRate = Math.ceil(dayRate / 8);
  return {
    grossNeeded: Math.round(grossNeeded),
    billableDays: Math.round(billableDays),
    dayRate,
    hourRate,
  };
}

export type InterviewQuestion = {
  id: string;
  track: "behavioral" | "frontend" | "backend" | "system";
  title: string;
  hint: string;
};

export const INTERVIEW_QUESTIONS: InterviewQuestion[] = [
  { id: "b1", track: "behavioral", title: "讲一次你在需求模糊或截止日期极紧的情况下成功交付的经历", hint: "STAR：背景约束、你如何拆解优先级与取舍、最终量化收益" },
  { id: "b2", track: "behavioral", title: "分享一次你与同事/产品经理发生技术或方案分歧，并最终达成共识的经历", hint: "强调数据依据、倾听对方诉求、非情绪化推进" },
  { id: "b3", track: "behavioral", title: "你踩过最痛的一次线上故障是什么？如何定位与建立长期防线？", hint: "故障止损速度、根因分析、自动化回归防护（非单纯背锅）" },
  { id: "f1", track: "frontend", title: "如何系统诊断并优化一个大型单页应用的 LCP、INP 与内存泄漏？", hint: "Performance Timeline、代码分割、长任务拆分、Detached DOM 排查" },
  { id: "f2", track: "frontend", title: "前端安全防线：XSS、CSRF、CSP 与第三方插件沙箱该如何分层落地？", hint: "零 innerHTML、SameSite/Origin 校验、脚本哈希 CSP、iframe sandbox" },
  { id: "k1", track: "backend", title: "高并发读多写少场景下，缓存雪崩、穿透、击穿与双写一致性如何取舍？", hint: "布隆过滤器/空值缓存、互斥锁、延迟双删或 Binlog 异步更新" },
  { id: "k2", track: "backend", title: "如何设计幂等接口与分布式限流器，保证重试不产生重复扣款或脏数据？", hint: "Idempotency-Key + 唯一索引、滑动窗口/令牌桶限流" },
  { id: "s1", track: "system", title: "设计一个支持离线编辑、多端同步与冲突合并的个人云笔记系统", hint: "本地优先存储、Outbox 重试队列、版本向量/CRDT 或 Last-Write-Wins 权衡" },
  { id: "s2", track: "system", title: "设计一个每秒 5 万 QPS 的短链服务与实时访问统计看板", hint: "62 进制发号器、读写分离、边缘缓存、异步消息队列聚合 PV/UV" },
];
