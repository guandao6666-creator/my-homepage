/**
 * Guandao OS 1.10 · Aurora Typing & Code Speed Lab 核心引擎
 *
 * 纯 TypeScript 零依赖，可独立单测：
 * - 4 大训练模式：英文盲打（English Prose）/ 代码专训（TS·Python·Rust·SQL）/ 中文输入（IME 安全）/ 自定义文本
 * - 实时 WPM / CPM / 准确率 / 弱键热力统计与每秒速度采样
 * - 个人纪录统计汇总与 Markdown 训练报告生成
 */

export type TypingMode = "english" | "code" | "chinese" | "custom";

export interface TypingPassage {
  id: string;
  mode: Exclude<TypingMode, "custom">;
  title: string;
  difficulty: "入门" | "进阶" | "挑战";
  text: string;
}

export const TYPING_PASSAGES: TypingPassage[] = [
  {
    id: "en-focus",
    mode: "english",
    title: "Deep Work & Craft",
    difficulty: "入门",
    text: "Great software feels calm because someone took the time to remove friction before shipping. Speed comes from clarity, steady rhythm, and trusting your fingers to follow clear thoughts without looking down at the keyboard.",
  },
  {
    id: "en-systems",
    mode: "english",
    title: "Distributed Reliability",
    difficulty: "进阶",
    text: "Every network call can stall, retry, or arrive out of order. Resilient systems isolate failures with bounded queues, idempotent keys, and fast fallbacks so a brief upstream hiccup never turns into a full outage.",
  },
  {
    id: "en-design",
    mode: "english",
    title: "Optical Interfaces",
    difficulty: "挑战",
    text: "Subtle motion guides attention faster than bright borders ever could. When spring curves respect pointer velocity and allow instant interruption, a desktop window stops feeling like static rectangles and begins to feel alive.",
  },
  {
    id: "code-ts",
    mode: "code",
    title: "TypeScript · Async Pool",
    difficulty: "进阶",
    text: `export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {\n  const out: R[] = new Array(items.length);\n  let cursor = 0;\n  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {\n    while (cursor < items.length) { const i = cursor++; out[i] = await fn(items[i]); }\n  }));\n  return out;\n}`,
  },
  {
    id: "code-py",
    mode: "code",
    title: "Python · Sliding Window",
    difficulty: "入门",
    text: `def longest_unique(s: str) -> int:\n    seen: dict[str, int] = {}\n    left = best = 0\n    for right, ch in enumerate(s):\n        if ch in seen and seen[ch] >= left:\n            left = seen[ch] + 1\n        seen[ch] = right\n        best = max(best, right - left + 1)\n    return best`,
  },
  {
    id: "code-rust",
    mode: "code",
    title: "Rust · Result Pipeline",
    difficulty: "挑战",
    text: `fn parse_port(raw: &str) -> Result<u16, String> {\n    let port: u16 = raw.trim().parse().map_err(|_| "invalid number".to_string())?;\n    if port < 1024 { return Err(format!("privileged port: {}", port)); }\n    Ok(port)\n}`,
  },
  {
    id: "zh-craft",
    mode: "chinese",
    title: "数字工坊与专注力",
    difficulty: "入门",
    text: "真正好用的工具往往安静而克制，打开就能立即进入状态。当你把重复繁琐的流程沉淀为顺手的快捷键与清晰的界面，每一天都能省下大量碎片时间，把精力留给更有创造力的思考与表达。",
  },
  {
    id: "zh-eng",
    mode: "chinese",
    title: "工程思维与长期主义",
    difficulty: "进阶",
    text: "优秀的软件工程从不是堆砌复杂概念，而是在边界清晰、数据可靠、性能流畅之间找到恰到好处的平衡。每次提交前跑完自动化测试与安全校验，看似多花几分钟，却能在关键时刻替你挡住无数线上隐患。",
  },
  {
    id: "zh-aurora",
    mode: "chinese",
    title: "极光夜空下的灵感笔记",
    difficulty: "挑战",
    text: "深夜点亮屏幕时，柔和的液态玻璃光影与恰到好处的留白会让思绪迅速沉静下来。随手记录一条闪念、画一张结构图或整理一份清单，灵感便不再转瞬即逝，而是在日积月累中长成属于自己的知识星图。",
  },
];

export interface WeakKeyStat {
  key: string;
  errors: number;
  total: number;
  accuracyPct: number;
}

export interface TypingMetrics {
  totalTyped: number;
  targetLength: number;
  correctChars: number;
  incorrectChars: number;
  accuracyPct: number;
  wpm: number;
  cpm: number;
  progressPct: number;
  completed: boolean;
  elapsedSec: number;
  weakKeys: WeakKeyStat[];
}

export interface TypingSessionRecord {
  id: string;
  mode: TypingMode;
  title: string;
  wpm: number;
  cpm: number;
  accuracyPct: number;
  elapsedSec: number;
  chars: number;
  at: number;
}

export function evaluateTypingProgress(
  target: string,
  typed: string,
  elapsedMs: number,
  keyErrorCounts: Record<string, number>,
  mode: TypingMode,
): TypingMetrics {
  const normTarget = target.replace(/\r\n/g, "\n");
  const normTyped = typed.replace(/\r\n/g, "\n");
  const len = Math.min(normTarget.length, normTyped.length);

  let correctChars = 0;
  let incorrectChars = 0;
  const charTotals = new Map<string, number>();

  for (let i = 0; i < len; i++) {
    const expected = normTarget[i];
    const displayKey = expected === "\n" ? "Enter" : expected === " " ? "Space" : expected;
    charTotals.set(displayKey, (charTotals.get(displayKey) || 0) + 1);
    if (normTyped[i] === expected) correctChars++;
    else incorrectChars++;
  }
  if (normTyped.length > normTarget.length) {
    incorrectChars += normTyped.length - normTarget.length;
  }

  const totalTyped = normTyped.length;
  const accuracyPct = totalTyped > 0 ? Math.round((correctChars / totalTyped) * 1000) / 10 : 100;
  const elapsedSec = Math.max(0.5, elapsedMs / 1000);
  const minutes = elapsedSec / 60;
  const cpm = Math.round(correctChars / minutes);
  // For Chinese mode, standard speed metric is CPM (字/分); also provide WPM consistently
  const wpm = mode === "chinese" ? cpm : Math.round(correctChars / 5 / minutes);
  const progressPct = normTarget.length > 0 ? Math.min(100, Math.round((len / normTarget.length) * 100)) : 0;
  const completed = normTarget.length > 0 && normTyped === normTarget;

  const weakKeys: WeakKeyStat[] = Object.entries(keyErrorCounts)
    .filter(([, err]) => err > 0)
    .map(([key, errors]) => {
      const total = Math.max(errors, charTotals.get(key) || errors);
      return {
        key,
        errors,
        total,
        accuracyPct: Math.max(0, Math.round(((total - errors) / total) * 100)),
      };
    })
    .sort((a, b) => b.errors - a.errors || a.accuracyPct - b.accuracyPct)
    .slice(0, 12);

  return {
    totalTyped,
    targetLength: normTarget.length,
    correctChars,
    incorrectChars,
    accuracyPct,
    wpm,
    cpm,
    progressPct,
    completed,
    elapsedSec: Math.round(elapsedSec * 10) / 10,
    weakKeys,
  };
}

export function summarizeTypingHistory(records: TypingSessionRecord[]): {
  totalSessions: number;
  bestWpmByMode: Record<TypingMode, number>;
  avgAccuracyPct: number;
} {
  const bestWpmByMode: Record<TypingMode, number> = {
    english: 0,
    code: 0,
    chinese: 0,
    custom: 0,
  };
  let accSum = 0;
  for (const r of records) {
    const score = r.mode === "chinese" ? r.cpm : r.wpm;
    if (score > bestWpmByMode[r.mode]) bestWpmByMode[r.mode] = score;
    accSum += r.accuracyPct;
  }
  return {
    totalSessions: records.length,
    bestWpmByMode,
    avgAccuracyPct: records.length ? Math.round((accSum / records.length) * 10) / 10 : 100,
  };
}

export function buildTypingReportMarkdown(
  records: TypingSessionRecord[],
  latestMetrics: TypingMetrics | null,
): string {
  const summary = summarizeTypingHistory(records);
  const lines = [
    "# ⌨️ 极光双语打字与代码盲打训练报告",
    "",
    `- 累计完成轮次：**${summary.totalSessions}** 轮`,
    `- 平均准确率：**${summary.avgAccuracyPct}%**`,
    `- 各模式个人最佳：英文 **${summary.bestWpmByMode.english} WPM** · 代码 **${summary.bestWpmByMode.code} WPM** · 中文 **${summary.bestWpmByMode.chinese} 字/分**`,
    "",
  ];
  if (latestMetrics && latestMetrics.weakKeys.length) {
    lines.push("## 本轮高频易错按键（建议针对性练习）", "");
    for (const wk of latestMetrics.weakKeys) {
      lines.push(`- \`${wk.key}\`：错误 ${wk.errors} 次（该键准确率 ${wk.accuracyPct}%）`);
    }
    lines.push("");
  }
  if (records.length) {
    lines.push("## 最近训练记录", "", "| 时间 | 模式 | 篇目 | 速度 | 准确率 | 用时 |", "| --- | --- | --- | ---: | ---: | ---: |");
    for (const r of records.slice(0, 15)) {
      const unit = r.mode === "chinese" ? `${r.cpm} 字/分` : `${r.wpm} WPM`;
      lines.push(
        `| ${new Date(r.at).toLocaleString("zh-CN")} | ${r.mode} | ${r.title} | ${unit} | ${r.accuracyPct}% | ${r.elapsedSec}s |`,
      );
    }
  }
  return lines.join("\n");
}
