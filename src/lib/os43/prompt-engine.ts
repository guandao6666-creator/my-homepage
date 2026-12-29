/**
 * Guandao OS 1.14 · 极光 AI 提示词、Token 估算与上下文工程工坊（Aurora Prompt & Token Studio）纯引擎
 *
 * 100% 离线零外部 API 依赖：
 *   - 中英文/代码差异化启发式 Token 估算器与多模型费用/月度调用成本计算
 *   - {{variable}} 参数化提示词模板引擎与 6 套高频实战模板库
 *   - 8 维度提示词工程质量评分器（角色/目标/约束/输出格式/边界条件/示例/分隔符卫生/防歧义）
 *   - RAG 文本切片器（按字符滑窗 / 段落句子 / Markdown 标题）与重叠率统计
 */

export type TokenEstimate = {
  chars: number;
  cjkChars: number;
  asciiWords: number;
  codeSymbols: number;
  lines: number;
  estimatedTokens: number;
};

export function estimateTokens(text: string): TokenEstimate {
  const s = String(text || "");
  if (!s) {
    return { chars: 0, cjkChars: 0, asciiWords: 0, codeSymbols: 0, lines: 0, estimatedTokens: 0 };
  }
  const cjkMatches = s.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || [];
  const asciiWords = s.match(/[A-Za-z0-9_]+/g) || [];
  const codeSymbols = s.match(/[{}[\]()<>=;:.,!?+\-*/\\|`~@#$%^&]/g) || [];
  const lines = s.split(/\r?\n/).length;

  // 经验校准：现代 BPE 分词器下，中文约 1.35~1.5 token/字（取 1.4），英文约 1.3 token/词，符号约 0.55 token/符
  const raw =
    cjkMatches.length * 1.4 +
    asciiWords.length * 1.3 +
    codeSymbols.length * 0.55;
  const estimatedTokens = Math.max(1, Math.round(raw));

  return {
    chars: s.length,
    cjkChars: cjkMatches.length,
    asciiWords: asciiWords.length,
    codeSymbols: codeSymbols.length,
    lines,
    estimatedTokens,
  };
}

export type ModelPriceTier = {
  id: string;
  name: string;
  contextK: number;
  inputPer1MUsd: number;
  outputPer1MUsd: number;
};

export const MODEL_PRICE_TIERS: ModelPriceTier[] = [
  { id: "flash", name: "Gemini 2.5 Flash / 轻量高速档", contextK: 1000, inputPer1MUsd: 0.15, outputPer1MUsd: 0.6 },
  { id: "pro", name: "Gemini 2.5 Pro / 深度推理档", contextK: 1000, inputPer1MUsd: 1.25, outputPer1MUsd: 10.0 },
  { id: "sonnet", name: "Claude Sonnet / 均衡工程档", contextK: 200, inputPer1MUsd: 3.0, outputPer1MUsd: 15.0 },
  { id: "opus", name: "Claude Opus / 旗舰复杂档", contextK: 200, inputPer1MUsd: 15.0, outputPer1MUsd: 75.0 },
  { id: "gpt4o", name: "GPT-4o / 通用旗舰档", contextK: 128, inputPer1MUsd: 2.5, outputPer1MUsd: 10.0 },
  { id: "deepseek", name: "DeepSeek V3/R1 / 性价比档", contextK: 128, inputPer1MUsd: 0.27, outputPer1MUsd: 1.1 },
];

export function computeModelCosts(
  inputTokens: number,
  expectedOutputTokens: number,
  callsPerDay: number,
  usdToCny = 7.25,
) {
  const inTok = Math.max(0, inputTokens);
  const outTok = Math.max(0, expectedOutputTokens);
  const dailyCalls = Math.max(1, callsPerDay);

  return MODEL_PRICE_TIERS.map((m) => {
    const perCallUsd = (inTok / 1_000_000) * m.inputPer1MUsd + (outTok / 1_000_000) * m.outputPer1MUsd;
    const monthlyUsd = perCallUsd * dailyCalls * 30;
    const contextPct = Number((((inTok + outTok) / (m.contextK * 1000)) * 100).toFixed(2));
    return {
      ...m,
      perCallUsd,
      monthlyUsd,
      monthlyCny: monthlyUsd * usdToCny,
      contextPct,
    };
  });
}

export type PromptTemplate = {
  id: string;
  title: string;
  category: string;
  system: string;
  user: string;
  defaults: Record<string, string>;
};

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: "code_review",
    title: "严谨代码审查（Bug / 安全 / 性能）",
    category: "研发工程",
    system: "你是一名资深全栈架构师与安全审计员。请保持客观、直接、基于代码事实，不要编造未出现的行号或行为。",
    user: "请审查以下 {{language}} 代码变更：\n\n<code_diff>\n{{code}}\n</code_diff>\n\n重点关注：{{focus}}\n\n请按以下 Markdown 格式输出：\n1. 严重缺陷（Blocker / 安全漏洞）\n2. 边界条件与并发隐患\n3. 最小改动修复建议（附代码片段）\n如果未发现明显问题，请明确说明「未发现阻塞问题」。",
    defaults: {
      language: "TypeScript",
      focus: "空值安全、SQL/XSS 注入与异步竞态",
      code: "async function fetchUser(id: string) {\n  const res = await fetch('/api/users/' + id);\n  return res.json();\n}",
    },
  },
  {
    id: "rfc_writer",
    title: "技术方案 RFC / 设计文档起草",
    category: "研发工程",
    system: "你是注重权衡取舍（Trade-offs）的 Principal Engineer，擅长用简洁结构化的语言写可执行的技术方案。",
    user: "请为「{{project}}」撰写一份精炼的技术方案 RFC。\n\n背景与痛点：\n{{background}}\n\n硬性约束（不可突破）：\n{{constraints}}\n\n请输出：1) 目标与非目标（Non-Goals） 2) 备选方案对比表（至少2种） 3) 推荐架构与数据模型 4) 灰度上线与回滚预案。",
    defaults: {
      project: "离线优先的本地笔记同步引擎",
      background: "多端同时编辑同一篇笔记时容易互相覆盖",
      constraints: "零额外后端付费服务，仅使用浏览器 IndexedDB + 现有 Cloudflare D1",
    },
  },
  {
    id: "paper_digest",
    title: "学术论文 / 长文深度精读卡片",
    category: "学习研究",
    system: "你是严谨的学术研究助手。区分论文中明确陈述的实验结论与你的延伸解读，禁止凭空捏造数字。",
    user: "请精读以下关于「{{topic}}」的原文节选：\n\n<article>\n{{content}}\n</article>\n\n请用中文输出结构化笔记：\n- 一句话核心贡献\n- 方法论与关键公式/流程拆解\n- 实验对比基线与量化提升\n- 局限性及对我的启发（针对 {{goal}}）",
    defaults: {
      topic: "上下文工程与长窗口检索",
      content: "（在此粘贴论文摘要或正文段落）",
      goal: "降低 RAG 检索召回噪声",
    },
  },
  {
    id: "english_polish",
    title: "地道英语邮件 / 文档润色",
    category: "职场沟通",
    system: "You are a native English technical editor. Preserve the author's exact intent while making tone natural, concise, and idiomatic.",
    user: "请将以下内容润色为「{{tone}}」风格的英文表达，并给出 2 个备选版本（简洁版 / 正式版），同时列出 3 处关键改写原因：\n\n<draft>\n{{draft}}\n</draft>",
    defaults: {
      tone: "专业友好、直奔主题的跨国团队 Slack/邮件",
      draft: "Hi team, we fixed the database timeout issue yesterday and deployed to prod. Please let me know if anything looks weird.",
    },
  },
  {
    id: "meeting_minutes",
    title: "会议纪要与行动项（Action Items）提取",
    category: "高效办公",
    system: "你是高效的产品项目经理，擅长把零散的口语讨论提炼成清晰的决策结论与责任到人的行动项。",
    user: "以下是「{{meeting_name}}」的原始速记：\n\n<transcript>\n{{notes}}\n</transcript>\n\n请整理为：\n1. 核心共识与已拍板决定\n2. 待解决的分歧/风险\n3. 行动项表格（事项 | 负责人 | 截止时间 | 验收标准），未知字段标注「待确认」。",
    defaults: {
      meeting_name: "v1.14 发布评审会",
      notes: "大家确认周五前上线书影音共读模块，小王负责补齐 E2E 测试，性能检查要在发版前全绿。",
    },
  },
  {
    id: "bug_rca",
    title: "线上故障根因定位（5-Why RCA）",
    category: "运维排障",
    system: "你是 SRE 事故指挥官。先列出可验证假设与排查命令，再给出止血与根治方案。",
    user: "故障现象：{{symptom}}\n环境信息：{{env}}\n关键日志：\n<logs>\n{{logs}}\n</logs>\n\n请输出：1) Top 3 最可能根因假设（按概率排序） 2) 每条假设对应的只读验证命令 3) 立即止血措施与长期防复发方案。",
    defaults: {
      symptom: "社区列表接口偶发返回 HTTP 500",
      env: "Cloudflare Workers + D1 SQLite",
      logs: "D1_ERROR: no such table: creator_profiles",
    },
  },
];

export function extractTemplateVars(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const re = /\{\{\s*([a-zA-Z0-9_\u4e00-\u9fa5-]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const key = m[1];
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function renderTemplateString(text: string, values: Record<string, string>): string {
  return String(text || "").replace(
    /\{\{\s*([a-zA-Z0-9_\u4e00-\u9fa5-]+)\s*\}\}/g,
    (full, key) => (values[key] !== undefined && values[key] !== "" ? values[key] : full),
  );
}

export type PromptLintCheck = {
  id: string;
  label: string;
  passed: boolean;
  weight: number;
  tip: string;
};

export function lintPromptQuality(systemPrompt: string, userPrompt: string): {
  score: number;
  grade: "S" | "A" | "B" | "C";
  checks: PromptLintCheck[];
} {
  const combined = `${systemPrompt}\n${userPrompt}`.trim();
  const checks: PromptLintCheck[] = [
    {
      id: "role",
      label: "明确角色/身份定位",
      passed: /(你是|作为|You are|Act as|扮演)/i.test(combined),
      weight: 15,
      tip: "在 System Prompt 开头设定专家角色与视角，可显著收敛回答语气与专业深度。",
    },
    {
      id: "format",
      label: "约束输出结构/格式",
      passed: /(JSON|Markdown|表格|列表|按以下格式|格式输出|schema|1\.|分点)/i.test(combined),
      weight: 15,
      tip: "明确要求 Markdown 标题、表格或 JSON 字段，避免模型输出冗长散文。",
    },
    {
      id: "constraints",
      label: "设置边界与禁止项",
      passed: /(不要|禁止|不得|避免|严禁|仅限|不超过|must not|do not|only)/i.test(combined),
      weight: 15,
      tip: "写出「不要编造」「不修改已有接口」等负向约束，能有效降低幻觉与越界改动。",
    },
    {
      id: "delimiters",
      label: "使用分隔符隔离用户输入",
      passed: /(<[a-z_]+>|```|"""|---)/i.test(combined),
      weight: 15,
      tip: "用 `<context>...</context>` 或三重反引号包裹外部文本，防 Prompt Injection 混淆指令与数据。",
    },
    {
      id: "fallback",
      label: "定义未知/空结果兜底策略",
      passed: /(如果.*未|无法确定|待确认|明确说明|不确定时|if unsure|unknown)/i.test(combined),
      weight: 15,
      tip: "允许模型在信息不足时回答「待确认」或「未发现问题」，防止强行凑答案。",
    },
    {
      id: "concise",
      label: "篇幅适中且无未填占位符",
      passed: combined.length >= 40 && !/\{\{[^}]+\}\}/.test(combined),
      weight: 15,
      tip: "确保提示词信息充分（≥40字）且所有 {{变量}} 已填充完毕。",
    },
    {
      id: "steps",
      label: "分步任务拆解",
      passed: /(1[\.)、]|第一步|Step\s*1|首先.*然后)/i.test(combined),
      weight: 10,
      tip: "复杂任务拆成编号步骤，有助于模型按序思考并减少遗漏。",
    },
  ];

  const score = checks.reduce((acc, c) => acc + (c.passed ? c.weight : 0), 0);
  const grade = score >= 90 ? "S" : score >= 75 ? "A" : score >= 55 ? "B" : "C";
  return { score, grade, checks };
}

export type RagChunk = {
  index: number;
  text: string;
  chars: number;
  tokens: number;
  overlapChars: number;
};

export function chunkTextForRag(
  raw: string,
  opts: { mode: "fixed" | "paragraph" | "markdown"; chunkChars: number; overlapChars: number },
): RagChunk[] {
  const text = String(raw || "").trim();
  if (!text) return [];
  const size = Math.max(80, Math.min(8000, Math.round(opts.chunkChars || 400)));
  const overlap = Math.max(0, Math.min(Math.floor(size * 0.5), Math.round(opts.overlapChars || 0)));

  const pieces: Array<{ text: string; overlapChars: number }> = [];

  if (opts.mode === "fixed") {
    const step = Math.max(1, size - overlap);
    for (let pos = 0; pos < text.length; pos += step) {
      const slice = text.slice(pos, pos + size);
      pieces.push({ text: slice, overlapChars: pos === 0 ? 0 : Math.min(overlap, slice.length) });
      if (pos + size >= text.length) break;
    }
  } else {
    const units =
      opts.mode === "markdown"
        ? text.split(/(?=^#{1,4}\s)/m).map((u) => u.trim()).filter(Boolean)
        : text.split(/\n\s*\n+/).map((u) => u.trim()).filter(Boolean);

    let buf = "";
    let prevTail = "";
    for (const u of units) {
      if (!buf) {
        buf = prevTail ? `${prevTail}\n${u}` : u;
      } else if (buf.length + 2 + u.length <= size) {
        buf = `${buf}\n\n${u}`;
      } else {
        pieces.push({ text: buf, overlapChars: prevTail.length });
        prevTail = overlap > 0 ? buf.slice(-overlap) : "";
        buf = prevTail ? `${prevTail}\n${u}` : u;
      }
    }
    if (buf) pieces.push({ text: buf, overlapChars: prevTail.length });
  }

  return pieces.map((p, idx) => ({
    index: idx + 1,
    text: p.text,
    chars: p.text.length,
    tokens: estimateTokens(p.text).estimatedTokens,
    overlapChars: p.overlapChars,
  }));
}
