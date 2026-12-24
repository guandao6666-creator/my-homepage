/**
 * Guandao OS 1.13 · 极光健康体能、配速与营养计算工坊（Aurora Fitness, Pace & Nutrition Lab）核心引擎
 *
 * 100% 纯 TypeScript 零依赖：
 *   - 跑步配速/速度双向换算、Riegel 公式全马/半马/10K/5K 成绩预测与负分段策略
 *   - Karvonen 储备心率法 5 级训练心率区间（Z1–Z5）
 *   - Mifflin-St Jeor 基础代谢 BMR / TDEE / 减脂增肌宏量营养素与 BMI 评估
 *   - Epley/Brzycki/Lombardi 1RM 力量估算与奥林匹克杠铃片贪心精准配重
 *   - 90 分钟睡眠周期入睡时刻推算与体重运动量饮水计划
 */

export function formatDurationHms(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function formatPace(secPerUnit: number): string {
  const s = Math.max(0, Math.round(secPerUnit));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}'${String(sec).padStart(2, "0")}"`;
}

export type RacePrediction = {
  label: string;
  distanceKm: number;
  predictedSec: number;
  paceSecPerKm: number;
};

export type SplitRow = {
  segmentLabel: string;
  segmentKm: number;
  paceSecPerKm: number;
  cumulativeSec: number;
};

export type PaceResult = {
  distanceKm: number;
  totalSeconds: number;
  paceSecPerKm: number;
  paceSecPerMile: number;
  speedKmh: number;
  speedMph: number;
  predictions: RacePrediction[];
  splits: SplitRow[];
};

export function computePaceMetrics(
  distanceKm: number,
  totalSeconds: number,
  strategy: "even" | "negative" | "positive" = "negative",
): PaceResult {
  const dist = Math.max(0.1, distanceKm);
  const secs = Math.max(10, totalSeconds);
  const paceSecPerKm = secs / dist;
  const paceSecPerMile = paceSecPerKm * 1.609344;
  const speedKmh = (dist / secs) * 3600;
  const speedMph = speedKmh / 1.609344;

  // Riegel formula: T2 = T1 * (D2 / D1)^1.06
  const targets: Array<[string, number]> = [
    ["5K 路跑", 5],
    ["10K 路跑", 10],
    ["半程马拉松", 21.0975],
    ["全程马拉松", 42.195],
  ];
  const predictions: RacePrediction[] = targets.map(([label, d2]) => {
    const t2 = secs * Math.pow(d2 / dist, 1.06);
    return {
      label,
      distanceKm: d2,
      predictedSec: Math.round(t2),
      paceSecPerKm: t2 / d2,
    };
  });

  // Build up to 8 equal splits for readable pacing chart
  const splitCount = Math.min(8, Math.max(2, Math.round(dist <= 8 ? dist : dist <= 22 ? 6 : 8)));
  const segKm = dist / splitCount;
  const rawFactors: number[] = [];
  for (let i = 0; i < splitCount; i++) {
    const t = splitCount === 1 ? 0 : i / (splitCount - 1) - 0.5; // -0.5 .. +0.5
    if (strategy === "negative") rawFactors.push(1 - t * 0.06); // starts 3% slower, finishes 3% faster
    else if (strategy === "positive") rawFactors.push(1 + t * 0.06);
    else rawFactors.push(1);
  }
  const factorAvg = rawFactors.reduce((a, b) => a + b, 0) / rawFactors.length;
  let cum = 0;
  const splits: SplitRow[] = rawFactors.map((f, idx) => {
    const normPace = paceSecPerKm * (f / factorAvg);
    cum += normPace * segKm;
    const endKm = Math.min(dist, segKm * (idx + 1));
    return {
      segmentLabel: `${(segKm * idx).toFixed(1)}-${endKm.toFixed(1)}km`,
      segmentKm: Number(segKm.toFixed(2)),
      paceSecPerKm: Math.round(normPace),
      cumulativeSec: Math.round(cum),
    };
  });

  return {
    distanceKm: dist,
    totalSeconds: secs,
    paceSecPerKm,
    paceSecPerMile,
    speedKmh: Number(speedKmh.toFixed(2)),
    speedMph: Number(speedMph.toFixed(2)),
    predictions,
    splits,
  };
}

export type HeartRateZone = {
  zone: string;
  name: string;
  purpose: string;
  minBpm: number;
  maxBpm: number;
  color: string;
};

export function computeHeartRateZones(age: number, restingHr: number): {
  maxHr: number;
  reserveHr: number;
  zones: HeartRateZone[];
} {
  const safeAge = Math.max(12, Math.min(95, age));
  const maxHr = Math.round(208 - 0.7 * safeAge); // Tanaka formula
  const rhr = Math.max(35, Math.min(maxHr - 30, restingHr));
  const hrr = maxHr - rhr;
  const defs: Array<[string, string, string, number, number, string]> = [
    ["Z1", "轻松恢复区", "热身放松、促进排酸恢复", 0.5, 0.6, "#94a3b8"],
    ["Z2", "有氧燃脂区", "提升基础耐力与线粒体密度", 0.6, 0.7, "#34d399"],
    ["Z3", "节奏强化区", "提升有氧效率与马拉松配速", 0.7, 0.8, "#38bdf8"],
    ["Z4", "乳酸阈值区", "提高抗乳酸能力与速度耐力", 0.8, 0.9, "#fbbf24"],
    ["Z5", "最大摄氧区", "无氧冲刺与 VO2max 极限刺激", 0.9, 1.0, "#f87171"],
  ];
  return {
    maxHr,
    reserveHr: hrr,
    zones: defs.map(([zone, name, purpose, lo, hi, color]) => ({
      zone,
      name,
      purpose,
      minBpm: Math.round(rhr + hrr * lo),
      maxBpm: Math.round(rhr + hrr * hi),
      color,
    })),
  };
}

export type NutritionPlan = {
  bmr: number;
  tdee: number;
  targetCalories: number;
  bmi: number;
  bmiCategory: string;
  healthyWeightRangeKg: [number, number];
  proteinG: number;
  carbsG: number;
  fatG: number;
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
};

export function computeNutritionPlan(opts: {
  sex: "male" | "female";
  age: number;
  heightCm: number;
  weightKg: number;
  activityMultiplier: number;
  goal: "cut" | "maintain" | "bulk";
}): NutritionPlan {
  const h = Math.max(120, Math.min(230, opts.heightCm));
  const w = Math.max(30, Math.min(220, opts.weightKg));
  const a = Math.max(12, Math.min(95, opts.age));
  const bmrRaw = 10 * w + 6.25 * h - 5 * a + (opts.sex === "male" ? 5 : -161);
  const bmr = Math.round(bmrRaw);
  const tdee = Math.round(bmrRaw * Math.max(1.1, Math.min(2.2, opts.activityMultiplier)));
  const goalFactor = opts.goal === "cut" ? 0.85 : opts.goal === "bulk" ? 1.1 : 1.0;
  const targetCalories = Math.max(1200, Math.round(tdee * goalFactor));

  const hm = h / 100;
  const bmi = Number((w / (hm * hm)).toFixed(1));
  const bmiCategory =
    bmi < 18.5 ? "偏轻" : bmi < 24 ? "正常标准" : bmi < 28 ? "超重警戒" : "肥胖范围";
  const healthyWeightRangeKg: [number, number] = [
    Number((18.5 * hm * hm).toFixed(1)),
    Number((23.9 * hm * hm).toFixed(1)),
  ];

  const [pPct, cPct, fPct] =
    opts.goal === "cut" ? [32, 40, 28] : opts.goal === "bulk" ? [26, 50, 24] : [28, 46, 26];
  const proteinG = Math.round((targetCalories * (pPct / 100)) / 4);
  const carbsG = Math.round((targetCalories * (cPct / 100)) / 4);
  const fatG = Math.round((targetCalories * (fPct / 100)) / 9);

  return {
    bmr,
    tdee,
    targetCalories,
    bmi,
    bmiCategory,
    healthyWeightRangeKg,
    proteinG,
    carbsG,
    fatG,
    proteinPct: pPct,
    carbsPct: cPct,
    fatPct: fPct,
  };
}

export type OneRmResult = {
  epley: number;
  brzycki: number;
  lombardi: number;
  average: number;
  loads: Array<{ pct: number; weightKg: number; estReps: string }>;
};

export function computeOneRepMax(weightKg: number, reps: number): OneRmResult {
  const w = Math.max(1, weightKg);
  const r = Math.max(1, Math.min(20, Math.round(reps)));
  const epley = r === 1 ? w : w * (1 + r / 30);
  const brzycki = r === 1 ? w : w * (36 / Math.max(1, 37 - r));
  const lombardi = r === 1 ? w : w * Math.pow(r, 0.1);
  const avg = (epley + brzycki + lombardi) / 3;
  const pcts: Array<[number, string]> = [
    [100, "1 RM"],
    [95, "2 RM"],
    [90, "3-4 RM"],
    [85, "5-6 RM"],
    [80, "7-8 RM"],
    [75, "9-10 RM"],
    [70, "11-12 RM"],
    [60, "15+ RM"],
  ];
  return {
    epley: Number(epley.toFixed(1)),
    brzycki: Number(brzycki.toFixed(1)),
    lombardi: Number(lombardi.toFixed(1)),
    average: Number(avg.toFixed(1)),
    loads: pcts.map(([pct, estReps]) => ({
      pct,
      weightKg: Number(((avg * pct) / 100).toFixed(1)),
      estReps,
    })),
  };
}

export const STANDARD_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25] as const;

export type BarbellLoadPlan = {
  targetKg: number;
  barKg: number;
  perSidePlates: number[];
  achievedKg: number;
  remainderKg: number;
};

export function computeBarbellPlates(targetKg: number, barKg = 20): BarbellLoadPlan {
  const bar = Math.max(5, barKg);
  const tgt = Math.max(bar, targetKg);
  let remainingPerSide = (tgt - bar) / 2;
  const perSidePlates: number[] = [];
  for (const plate of STANDARD_PLATES_KG) {
    while (remainingPerSide + 1e-6 >= plate && perSidePlates.length < 14) {
      perSidePlates.push(plate);
      remainingPerSide -= plate;
    }
  }
  const perSideSum = perSidePlates.reduce((a, b) => a + b, 0);
  const achievedKg = Number((bar + perSideSum * 2).toFixed(2));
  const remainderKg = Number(Math.max(0, tgt - achievedKg).toFixed(2));
  return { targetKg: tgt, barKg: bar, perSidePlates, achievedKg, remainderKg };
}

export type SleepOption = {
  cycles: number;
  sleepHours: number;
  bedtime: string;
  tag: string;
};

export function computeSleepCycles(wakeTimeHHMM: string, onsetMin = 14): SleepOption[] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(wakeTimeHHMM.trim());
  const wakeMin = m ? (Number(m[1]) % 24) * 60 + (Number(m[2]) % 60) : 7 * 60;
  const fmt = (totalMin: number) => {
    const norm = ((totalMin % 1440) + 1440) % 1440;
    return `${String(Math.floor(norm / 60)).padStart(2, "0")}:${String(norm % 60).padStart(2, "0")}`;
  };
  return [
    { cycles: 6, sleepHours: 9.0, bedtime: fmt(wakeMin - 6 * 90 - onsetMin), tag: "深度恢复推荐" },
    { cycles: 5, sleepHours: 7.5, bedtime: fmt(wakeMin - 5 * 90 - onsetMin), tag: "黄金 5 周期" },
    { cycles: 4, sleepHours: 6.0, bedtime: fmt(wakeMin - 4 * 90 - onsetMin), tag: "最低高效底线" },
  ];
}

export function computeHydrationPlan(weightKg: number, exerciseMin: number): {
  totalMl: number;
  cups250ml: number;
  breakdown: string;
} {
  const base = Math.max(30, weightKg) * 33;
  const extra = Math.max(0, exerciseMin) * 11;
  const totalMl = Math.round((base + extra) / 50) * 50;
  return {
    totalMl,
    cups250ml: Math.round((totalMl / 250) * 10) / 10,
    breakdown: `基础需水 ${Math.round(base)} ml + 运动补水 ${Math.round(extra)} ml`,
  };
}

export function buildHealthPlanMarkdown(opts: {
  pace: PaceResult;
  nutrition: NutritionPlan;
  oneRm: OneRmResult;
  hydration: { totalMl: number; cups250ml: number; breakdown: string };
  wakeTime: string;
  sleep: SleepOption[];
}): string {
  const lines = [
    "# 🏃 个人健康体能与营养计划",
    "",
    "## 1. 跑步配速与赛事预测",
    `- 当前基准：${opts.pace.distanceKm} km · ${formatDurationHms(opts.pace.totalSeconds)} · 配速 **${formatPace(opts.pace.paceSecPerKm)}/km** (${opts.pace.speedKmh} km/h)`,
    ...opts.pace.predictions.map(
      (p) => `- ${p.label}：预计 **${formatDurationHms(p.predictedSec)}**（${formatPace(p.paceSecPerKm)}/km）`,
    ),
    "",
    "## 2. 每日热量与三大营养素",
    `- BMR 基础代谢：**${opts.nutrition.bmr} kcal** · TDEE 每日总耗：**${opts.nutrition.tdee} kcal**`,
    `- 目标摄入：**${opts.nutrition.targetCalories} kcal/天** · BMI ${opts.nutrition.bmi}（${opts.nutrition.bmiCategory}）`,
    `- 宏量配比：蛋白质 **${opts.nutrition.proteinG}g** (${opts.nutrition.proteinPct}%) · 碳水 **${opts.nutrition.carbsG}g** (${opts.nutrition.carbsPct}%) · 脂肪 **${opts.nutrition.fatG}g** (${opts.nutrition.fatPct}%)`,
    "",
    "## 3. 力量基准、睡眠与饮水",
    `- 估算 1RM 综合极限：**${opts.oneRm.average} kg**（80% 训练重量 ≈ ${opts.oneRm.loads.find((l) => l.pct === 80)?.weightKg ?? "-"} kg）`,
    `- 每日建议饮水：**${opts.hydration.totalMl} ml**（约 ${opts.hydration.cups250ml} 杯 250ml，${opts.hydration.breakdown}）`,
    `- 若 ${opts.wakeTime} 起床，建议入睡时刻：${opts.sleep.map((s) => `${s.bedtime} (${s.cycles}周期/${s.sleepHours}h)`).join(" · ")}`,
    "",
  ];
  return lines.join("\n");
}
