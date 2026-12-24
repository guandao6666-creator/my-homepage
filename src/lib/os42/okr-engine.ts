/**
 * Guandao OS 1.13 · 极光理性决策、OKR 与复盘工坊（Aurora Decision Matrix & OKR Studio）核心引擎
 *
 * 100% 纯 TypeScript 零依赖：
 *   - 加权多准则理性决策矩阵（MCDA）：权重归一化、成本项反向计分、分项贡献拆解与权重敏感性预警
 *   - 季度 OKR 目标追踪引擎：支持递增型与递减型关键结果（如延迟 300ms → 80ms）进度汇总与信心指数
 *   - SWOT 战略四象限 & KPT 结构化复盘数据导出（Markdown 存 Notes / CSV / JSON）
 */

export type DecisionCriterion = {
  id: string;
  name: string;
  weight: number; // 1..10
  direction: "higher" | "lower";
};

export type DecisionOption = {
  id: string;
  name: string;
  scores: Record<string, number>; // 0..10
};

export type DecisionTemplate = {
  id: string;
  title: string;
  criteria: DecisionCriterion[];
  options: DecisionOption[];
};

export type DecisionOptionResult = {
  optionId: string;
  name: string;
  totalScore100: number;
  contributions: Array<{ criterionId: string; criterionName: string; points: number }>;
};

export type DecisionEvaluation = {
  ranked: DecisionOptionResult[];
  winner: DecisionOptionResult | null;
  margin: number;
  sensitivityWarnings: string[];
  normalizedWeights: Record<string, number>;
};

export const DECISION_TEMPLATES: DecisionTemplate[] = [
  {
    id: "job-offer",
    title: "工作 Offer 理性抉择",
    criteria: [
      { id: "c-comp", name: "总包薪资与成长性", weight: 9, direction: "higher" },
      { id: "c-tech", name: "技术栈与核心业务", weight: 8, direction: "higher" },
      { id: "c-wlb", name: "工作生活平衡 (WLB)", weight: 8, direction: "higher" },
      { id: "c-commute", name: "通勤压力（越低越好）", weight: 6, direction: "lower" },
      { id: "c-team", name: "团队氛围与导师质量", weight: 7, direction: "higher" },
    ],
    options: [
      { id: "o-1", name: "Offer A · 大厂核心组", scores: { "c-comp": 9, "c-tech": 8.5, "c-wlb": 5.5, "c-commute": 6.5, "c-team": 7.5 } },
      { id: "o-2", name: "Offer B · 远程外企", scores: { "c-comp": 7.5, "c-tech": 8, "c-wlb": 9.5, "c-commute": 1, "c-team": 8.5 } },
      { id: "o-3", name: "Offer C · AI 独角兽", scores: { "c-comp": 8, "c-tech": 9.5, "c-wlb": 6, "c-commute": 5, "c-team": 8 } },
    ],
  },
  {
    id: "rent-home",
    title: "租房选址对比评估",
    criteria: [
      { id: "r-rent", name: "月租成本（越低越好）", weight: 9, direction: "lower" },
      { id: "r-commute", name: "通勤耗时（越低越好）", weight: 9, direction: "lower" },
      { id: "r-sun", name: "采光隔音与装修", weight: 8, direction: "higher" },
      { id: "r-life", name: "周边商超与生活便利", weight: 6, direction: "higher" },
    ],
    options: [
      { id: "ro-1", name: "地铁口精装一居", scores: { "r-rent": 7.5, "r-commute": 2.5, "r-sun": 8, "r-life": 9 } },
      { id: "ro-2", name: "次新小区南向两居", scores: { "r-rent": 5.5, "r-commute": 6, "r-sun": 9.5, "r-life": 7 } },
      { id: "ro-3", name: "高性价比合租主卧", scores: { "r-rent": 3, "r-commute": 4, "r-sun": 6.5, "r-life": 8 } },
    ],
  },
  {
    id: "tech-stack",
    title: "前端/边缘架构选型",
    criteria: [
      { id: "t-perf", name: "首屏与边缘响应性能", weight: 9, direction: "higher" },
      { id: "t-dx", name: "开发效率与生态成熟度", weight: 8, direction: "higher" },
      { id: "t-cost", name: "运维成本（越低越好）", weight: 8, direction: "lower" },
      { id: "t-lock", name: "迁移风险（越低越好）", weight: 6, direction: "lower" },
    ],
    options: [
      { id: "to-1", name: "Astro + Cloudflare Workers", scores: { "t-perf": 9.5, "t-dx": 8.5, "t-cost": 1.5, "t-lock": 3.5 } },
      { id: "to-2", name: "Next.js + 托管云服务", scores: { "t-perf": 8, "t-dx": 9, "t-cost": 6, "t-lock": 5 } },
      { id: "to-3", name: "自建 VPS + Docker", scores: { "t-perf": 7.5, "t-dx": 6.5, "t-cost": 3.5, "t-lock": 2 } },
    ],
  },
];

function scoreOptionsWithWeights(
  criteria: DecisionCriterion[],
  options: DecisionOption[],
  weightsMap: Record<string, number>,
): DecisionOptionResult[] {
  const sumW = criteria.reduce((acc, c) => acc + Math.max(0, weightsMap[c.id] ?? c.weight), 0) || 1;
  return options
    .map((opt) => {
      let total = 0;
      const contributions = criteria.map((c) => {
        const normW = Math.max(0, weightsMap[c.id] ?? c.weight) / sumW;
        const raw = Math.max(0, Math.min(10, Number(opt.scores[c.id] ?? 0)));
        const eff = c.direction === "lower" ? 10 - raw : raw;
        const pts = Number((eff * 10 * normW).toFixed(2));
        total += pts;
        return { criterionId: c.id, criterionName: c.name, points: pts };
      });
      return {
        optionId: opt.id,
        name: opt.name,
        totalScore100: Number(total.toFixed(1)),
        contributions,
      };
    })
    .sort((a, b) => b.totalScore100 - a.totalScore100);
}

export function evaluateDecisionMatrix(
  criteria: DecisionCriterion[],
  options: DecisionOption[],
): DecisionEvaluation {
  const baseWeights: Record<string, number> = {};
  const sumW = criteria.reduce((a, c) => a + Math.max(0, c.weight), 0) || 1;
  const normalizedWeights: Record<string, number> = {};
  for (const c of criteria) {
    baseWeights[c.id] = Math.max(0, c.weight);
    normalizedWeights[c.id] = Number(((Math.max(0, c.weight) / sumW) * 100).toFixed(1));
  }

  const ranked = scoreOptionsWithWeights(criteria, options, baseWeights);
  const winner = ranked[0] || null;
  const margin = ranked.length >= 2 ? Number((ranked[0].totalScore100 - ranked[1].totalScore100).toFixed(1)) : 0;

  const sensitivityWarnings: string[] = [];
  if (winner && ranked.length >= 2) {
    for (const c of criteria) {
      for (const delta of [-0.35, 0.35]) {
        const perturbed = { ...baseWeights, [c.id]: Math.max(0.5, baseWeights[c.id] * (1 + delta)) };
        const alt = scoreOptionsWithWeights(criteria, options, perturbed);
        if (alt[0] && alt[0].optionId !== winner.optionId) {
          sensitivityWarnings.push(
            `权重敏感提示：若「${c.name}」权重${delta > 0 ? "上调" : "下调"} 35%，最优方案会翻转为「${alt[0].name}」`,
          );
          break;
        }
      }
    }
  }

  return { ranked, winner, margin, sensitivityWarnings, normalizedWeights };
}

export type KrConfidence = "on_track" | "at_risk" | "off_track";

export type OkrKeyResult = {
  id: string;
  title: string;
  start: number;
  current: number;
  target: number;
  unit: string;
  confidence: KrConfidence;
};

export type OkrObjective = {
  id: string;
  title: string;
  quarter: string;
  keyResults: OkrKeyResult[];
};

export const DEFAULT_OKRS: OkrObjective[] = [
  {
    id: "obj-1",
    title: "打造高可用个人效率与创作系统",
    quarter: "2027 Q1",
    keyResults: [
      { id: "kr-1", title: "输出高质量深度技术文章", start: 0, current: 5, target: 12, unit: "篇", confidence: "on_track" },
      { id: "kr-2", title: "核心站点首页 LCP 加载耗时降至目标", start: 1800, current: 1050, target: 800, unit: "ms", confidence: "on_track" },
      { id: "kr-3", title: "开源项目自动化测试覆盖率", start: 45, current: 72, target: 90, unit: "%", confidence: "at_risk" },
    ],
  },
  {
    id: "obj-2",
    title: "建立可持续的体能与阅读习惯",
    quarter: "2027 Q1",
    keyResults: [
      { id: "kr-4", title: "季度累计有氧跑量", start: 0, current: 140, target: 300, unit: "km", confidence: "on_track" },
      { id: "kr-5", title: "精读并沉淀非虚构书籍笔记", start: 0, current: 3, target: 8, unit: "本", confidence: "at_risk" },
    ],
  },
];

export function computeKrProgress(kr: OkrKeyResult): number {
  const span = kr.target - kr.start;
  if (Math.abs(span) < 1e-9) return kr.current >= kr.target ? 100 : 0;
  const raw = ((kr.current - kr.start) / span) * 100;
  return Number(Math.max(0, Math.min(100, raw)).toFixed(1));
}

export function computeObjectiveProgress(obj: OkrObjective): number {
  if (obj.keyResults.length === 0) return 0;
  const sum = obj.keyResults.reduce((acc, kr) => acc + computeKrProgress(kr), 0);
  return Number((sum / obj.keyResults.length).toFixed(1));
}

export function computeOkrSummary(objs: OkrObjective[]): {
  overallPct: number;
  totalObjectives: number;
  totalKrs: number;
  onTrack: number;
  atRisk: number;
  offTrack: number;
} {
  let krSum = 0;
  let totalKrs = 0;
  let onTrack = 0;
  let atRisk = 0;
  let offTrack = 0;
  for (const obj of objs) {
    for (const kr of obj.keyResults) {
      totalKrs += 1;
      krSum += computeKrProgress(kr);
      if (kr.confidence === "on_track") onTrack += 1;
      else if (kr.confidence === "at_risk") atRisk += 1;
      else offTrack += 1;
    }
  }
  return {
    overallPct: totalKrs ? Number((krSum / totalKrs).toFixed(1)) : 0,
    totalObjectives: objs.length,
    totalKrs,
    onTrack,
    atRisk,
    offTrack,
  };
}

export type RetroState = {
  topic: string;
  swot: { strengths: string; weaknesses: string; opportunities: string; threats: string };
  kpt: { keep: string; problem: string; tryItems: string };
};

export const DEFAULT_RETRO: RetroState = {
  topic: "季度项目与个人成长复盘",
  swot: {
    strengths: "- 全栈工程执行快，能端到端交付\n- 文档与自动化校验体系完备",
    weaknesses: "- 多任务并行时容易分散深度思考时间",
    opportunities: "- AI Agent 与边缘计算工具链快速演进",
    threats: "- 范围蔓延导致核心体验维护成本上升",
  },
  kpt: {
    keep: "- 坚持纯 DOM 零依赖与端到端冒烟验证\n- 每次迭代先明确真实用户高频场景",
    problem: "- 偶尔忽略移动端窄屏下的按钮换行密度",
    tryItems: "- 下个周期增加固定周复盘与核心指标埋点",
  },
};

export function buildDecisionMarkdown(
  title: string,
  criteria: DecisionCriterion[],
  options: DecisionOption[],
  evalRes: DecisionEvaluation,
): string {
  const lines = [
    `# 🧭 理性决策备忘录：${title}`,
    "",
    evalRes.winner
      ? `> **综合推荐方案**：**${evalRes.winner.name}**（加权总分 **${evalRes.winner.totalScore100} / 100**，领先第二名 ${evalRes.margin} 分）`
      : "> 暂无候选项",
    "",
    "## 评估维度与权重",
    "",
    "| 评估维度 | 权重 | 归一化占比 | 方向 |",
    "| --- | ---: | ---: | --- |",
    ...criteria.map(
      (c) =>
        `| ${c.name} | ${c.weight} | ${evalRes.normalizedWeights[c.id] ?? 0}% | ${c.direction === "lower" ? "越低越好" : "越高越好"} |`,
    ),
    "",
    "## 方案得分排名",
    "",
    "| 排名 | 候选方案 | 加权总分 |",
    "| ---: | --- | ---: |",
    ...evalRes.ranked.map((r, i) => `| #${i + 1} | ${r.name} | **${r.totalScore100}** |`),
    "",
  ];
  if (evalRes.sensitivityWarnings.length > 0) {
    lines.push("## 敏感性风险提示", "", ...evalRes.sensitivityWarnings.map((w) => `- ⚠️ ${w}`), "");
  }
  return lines.join("\n");
}

export function buildDecisionCsv(
  criteria: DecisionCriterion[],
  options: DecisionOption[],
  evalRes: DecisionEvaluation,
): string {
  const esc = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const header = ["方案", ...criteria.map((c) => `${c.name}(w=${c.weight})`), "加权总分(100)"];
  const scoreMap = new Map(evalRes.ranked.map((r) => [r.optionId, r.totalScore100]));
  const rows = options.map((o) => [
    o.name,
    ...criteria.map((c) => o.scores[c.id] ?? 0),
    scoreMap.get(o.id) ?? 0,
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

export function buildOkrMarkdown(objs: OkrObjective[]): string {
  const sum = computeOkrSummary(objs);
  const lines = [
    `# 🎯 季度 OKR 进度报告（综合完成度 ${sum.overallPct}%）`,
    "",
    `- **目标数**：${sum.totalObjectives} · **关键结果数**：${sum.totalKrs}（🟢 正常 ${sum.onTrack} / 🟡 风险 ${sum.atRisk} / 🔴 偏离 ${sum.offTrack}）`,
    "",
  ];
  for (const obj of objs) {
    lines.push(`## [${obj.quarter}] ${obj.title}（${computeObjectiveProgress(obj)}%）`, "");
    for (const kr of obj.keyResults) {
      const pct = computeKrProgress(kr);
      const badge = kr.confidence === "on_track" ? "🟢" : kr.confidence === "at_risk" ? "🟡" : "🔴";
      lines.push(`- ${badge} **${kr.title}**：${kr.current} / ${kr.target} ${kr.unit}（起点 ${kr.start} · 进度 **${pct}%**）`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function buildRetroMarkdown(retro: RetroState): string {
  return [
    `# 🧩 复盘与战略分析：${retro.topic}`,
    "",
    "## SWOT 战略四象限",
    "",
    "### 💪 优势 (Strengths)",
    retro.swot.strengths || "（无）",
    "",
    "### ⚠️ 劣势 (Weaknesses)",
    retro.swot.weaknesses || "（无）",
    "",
    "### 🚀 机会 (Opportunities)",
    retro.swot.opportunities || "（无）",
    "",
    "### 🛡️ 威胁 (Threats)",
    retro.swot.threats || "（无）",
    "",
    "## KPT 结构化复盘",
    "",
    "### ✅ Keep（保持）",
    retro.kpt.keep || "（无）",
    "",
    "### 🔍 Problem（问题）",
    retro.kpt.problem || "（无）",
    "",
    "### 🧪 Try（下一步尝试）",
    retro.kpt.tryItems || "（无）",
    "",
  ].join("\n");
}
