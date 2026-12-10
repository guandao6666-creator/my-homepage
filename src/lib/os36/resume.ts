/**
 * Guandao OS 1.7 · 极光简历与文档排版工坊（Aurora Resume & Doc Studio）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 实时 A4 纸张预览 + 4 套出版级排版模板（经典学术 / 现代双栏 / 极简留白 / 极客开发）
 * - 内置 ATS 与 STAR 简历质量自检引擎（量化数据、强动词、信息完整度、一页篇幅预警）
 * - 3 套开箱模板（软件工程师 / 科研与保研 / 产品与数据分析），支持条目增删与上下排序
 * - 支持一键「🖨️ 打印 / 另存为 PDF」（@media print 独立纸张隔离）、导出独立 HTML、
 *   导出 Markdown、JSON 备份恢复，以及一键存入 Guandao Notes
 */

import { ls, type Ctx } from "../os14/core";
import { escapeHtml } from "../html";
import { downloadBlob, sanitizeFilename } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type ResumeTemplateId = "classic" | "modern" | "minimal" | "tech";

export interface ResumeEducation {
  id: string;
  school: string;
  degree: string;
  period: string;
  detail: string;
}

export interface ResumeExperience {
  id: string;
  org: string;
  role: string;
  period: string;
  bullets: string[];
}

export interface ResumeSkillGroup {
  id: string;
  category: string;
  items: string;
}

export interface ResumeDoc {
  template: ResumeTemplateId;
  accent: string;
  fontSize: number;
  name: string;
  title: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  summary: string;
  education: ResumeEducation[];
  experience: ResumeExperience[];
  skills: ResumeSkillGroup[];
  awards: string[];
}

export interface ResumeQualityReport {
  score: number;
  grade: "A+" | "A" | "B" | "C";
  wordCount: number;
  quantifiedBullets: number;
  totalBullets: number;
  actionVerbBullets: number;
  estimatedPageFill: number;
  suggestions: string[];
}

const STORAGE_KEY = "guandao.os36.resume.v1";

const ACCENT_SWATCHES = [
  { name: "极光蓝", color: "#2563eb" },
  { name: "翠墨绿", color: "#0f766e" },
  { name: "深海靛", color: "#4338ca" },
  { name: "曜石炭", color: "#1f2937" },
  { name: "赤陶红", color: "#b91c1c" },
  { name: "琥珀棕", color: "#b45309" },
];

const ACTION_VERBS_RE =
  /(主导|负责|设计|架构|重构|优化|实现|构建|搭建|推进|落地|提升|降低|缩短|研发|开发|分析|撰写|发表|组织|带领|协调|led|built|designed|architected|optimized|reduced|improved|implemented|launched|delivered|created|analyzed)/i;
const QUANTIFIED_RE =
  /(\d+(?:\.\d+)?\s*(?:%|倍|万|千|亿|ms|s|秒|分钟|小时|天|次|条|篇|人|名|个|GB|MB|KB|QPS|TPS|FPS|k|K|M|x|X)|\bTop\s*\d+|\b前\s*\d+)/i;

export const RESUME_PRESETS: Record<"dev" | "research" | "pm", ResumeDoc> = {
  dev: {
    template: "modern",
    accent: "#2563eb",
    fontSize: 12,
    name: "林星河",
    title: "全栈开发工程师 · TypeScript / 边缘计算",
    email: "xinghe@example.com",
    phone: "138-0000-1234",
    location: "上海 · 可立即到岗",
    website: "https://github.com/xinghe-dev",
    summary:
      "3 年全栈与前端架构经验，专注高性能 Web 应用与边缘无服务器架构。擅长将复杂业务抽象为可维护的模块化系统，主导过核心工作台重构与全链路性能治理。",
    education: [
      {
        id: "edu-1",
        school: "华东理工大学",
        degree: "计算机科学与技术 · 本科",
        period: "2019.09 - 2023.06",
        detail: "GPA 3.78/4.0（专业前 10%），国家励志奖学金，校 ACM 程序设计协会核心成员",
      },
    ],
    experience: [
      {
        id: "exp-1",
        org: "星云协同科技 · 基础架构组",
        role: "全栈研发工程师",
        period: "2023.07 - 至今",
        bullets: [
          "主导在线桌面工作台按需懒加载与缓存架构重构，首屏 JS 体积降低 58%，LCP 从 2.9s 优化至 1.1s。",
          "设计并落地基于 Cloudflare Workers + D1 的多租户同步与限流网关，日均稳定承载 120 万次请求，P99 延迟 < 45ms。",
          "构建 AST 级 HTML/XSS 静态安全检查工具并接入 CI，累计拦截 30+ 潜在注入隐患，实现零高危线上漏洞。",
        ],
      },
      {
        id: "exp-2",
        org: "个人开源项目 · Aurora Workbench",
        role: "作者与核心维护者",
        period: "2024.02 - 至今",
        bullets: [
          "独立实现零外部依赖的纯前端公式表格、离线二维码与间隔记忆卡片套件，单元测试覆盖 650+ 断言。",
          "建立自动化端到端回归与版本单一事实来源检查脚本，发布迭代效率提升 3 倍。",
        ],
      },
    ],
    skills: [
      { id: "sk-1", category: "语言与前端", items: "TypeScript, JavaScript, Astro, React, HTML5 Canvas, CSS3, WebCrypto" },
      { id: "sk-2", category: "后端与边缘", items: "Node.js, Cloudflare Workers, SQLite/D1, R2 对象存储, REST API, SQL 优化" },
      { id: "sk-3", category: "工程与质量", items: "Vite, Playwright, Vitest, GitHub Actions, CSP/XSS 安全加固" },
    ],
    awards: [
      "2025 年度公司技术突破奖（前端性能优化专项）",
      "第 46 届 ICPC 亚洲区域赛银牌",
      "CET-6（612 分），具备流利英文技术文档撰写与阅读能力",
    ],
  },
  research: {
    template: "classic",
    accent: "#0f766e",
    fontSize: 12,
    name: "周清远",
    title: "计算机视觉与大模型推理方向 · 硕士申请",
    email: "qingyuan@example.edu.cn",
    phone: "139-0000-5678",
    location: "北京",
    website: "https://scholar.example.org/zhouqy",
    summary:
      "聚焦多模态高效推理与稀疏注意力机制，具备扎实的数学基础、PyTorch 底层算子调优经验与独立顶会投稿经历。",
    education: [
      {
        id: "edu-r1",
        school: "南京大学",
        degree: "人工智能 · 工学学士",
        period: "2022.09 - 2026.06",
        detail: "GPA 3.91/4.0（专业第 3/118），连续三年获得校一等学业奖学金",
      },
    ],
    experience: [
      {
        id: "exp-r1",
        org: "多媒体与智能系统实验室",
        role: "本科科研助理（导师：张教授）",
        period: "2024.03 - 至今",
        bullets: [
          "提出基于动态 token 剪枝的轻量多模态检索框架，在 COCO 与 Flickr30K 上保持 99.1% Recall@1 同时降低 42% FLOPs。",
          "主导消融实验与分布式训练脚本搭建（8×A100），相关论文以第一作者投稿 CVPR 2026（已进入审稿阶段）。",
        ],
      },
    ],
    skills: [
      { id: "sk-r1", category: "科研栈", items: "Python, PyTorch, Triton, CUDA 基础, HuggingFace, LaTeX" },
      { id: "sk-r2", category: "核心课程", items: "机器学习（97）、深度学习（96）、最优化方法（95）、矩阵分析（94）" },
    ],
    awards: [
      "全国大学生数学建模竞赛国家一等奖（队长）",
      "全国大学生计算机系统能力大赛二等奖",
      "IELTS 7.5（阅读 8.5 / 听力 8.0）",
    ],
  },
  pm: {
    template: "minimal",
    accent: "#4338ca",
    fontSize: 12,
    name: "陈思宁",
    title: "AI 产品经理 · 增长与工具效率方向",
    email: "sining@example.com",
    phone: "136-0000-9012",
    location: "杭州 · 随时到岗",
    website: "https://portfolio.example.com/sining",
    summary:
      "兼具用户洞察与 SQL/Python 数据分析能力，擅长从 0 到 1 梳理效率工具核心链路，推动需求高质量落地并持续迭代留存指标。",
    education: [
      {
        id: "edu-p1",
        school: "浙江大学",
        degree: "信息管理与信息系统 · 本科",
        period: "2021.09 - 2025.06",
        detail: "GPA 3.72/4.0，主修人机交互、数据挖掘、产品设计与商业分析",
      },
    ],
    experience: [
      {
        id: "exp-p1",
        org: "青禾效率实验室 · 协同产品部",
        role: "产品经理实习生",
        period: "2024.06 - 2024.12",
        bullets: [
          "负责知识库模板广场与新用户引导流程改版，结合 32 份深度用户访谈输出 PRD 与交互原型，次日留存率提升 14.5%。",
          "搭建核心功能漏斗看板并推进 6 轮 A/B 实验，导出功能使用率提升 28%，工单反馈量下降 35%。",
        ],
      },
    ],
    skills: [
      { id: "sk-p1", category: "产品工具", items: "Figma, Axure, Notion, Mermaid 流程图, 需求评审与优先级建模" },
      { id: "sk-p2", category: "数据能力", items: "SQL, Python (Pandas), A/B Testing, 埋点体系设计与漏斗分析" },
    ],
    awards: [
      "互联网+大学生创新创业大赛省级金奖（产品负责人）",
      "校十佳优秀学生干部",
    ],
  },
};

function cloneDoc(doc: ResumeDoc): ResumeDoc {
  return JSON.parse(JSON.stringify(doc)) as ResumeDoc;
}

export function validateResumeImport(raw: unknown): ResumeDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<ResumeDoc>;
  if (typeof obj.name !== "string" && typeof obj.title !== "string") return null;
  const base = cloneDoc(RESUME_PRESETS.dev);
  const template: ResumeTemplateId =
    obj.template === "classic" || obj.template === "modern" || obj.template === "minimal" || obj.template === "tech"
      ? obj.template
      : base.template;
  const accent = typeof obj.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(obj.accent) ? obj.accent : base.accent;
  const fontSize =
    typeof obj.fontSize === "number" && Number.isFinite(obj.fontSize)
      ? Math.min(14, Math.max(10, Math.round(obj.fontSize)))
      : 12;

  return {
    template,
    accent,
    fontSize,
    name: String(obj.name ?? "").slice(0, 60),
    title: String(obj.title ?? "").slice(0, 100),
    email: String(obj.email ?? "").slice(0, 80),
    phone: String(obj.phone ?? "").slice(0, 40),
    location: String(obj.location ?? "").slice(0, 60),
    website: String(obj.website ?? "").slice(0, 160),
    summary: String(obj.summary ?? "").slice(0, 600),
    education: Array.isArray(obj.education)
      ? obj.education.slice(0, 8).map((e, idx) => ({
          id: String(e?.id || `edu-${idx + 1}`),
          school: String(e?.school ?? "").slice(0, 80),
          degree: String(e?.degree ?? "").slice(0, 80),
          period: String(e?.period ?? "").slice(0, 40),
          detail: String(e?.detail ?? "").slice(0, 260),
        }))
      : [],
    experience: Array.isArray(obj.experience)
      ? obj.experience.slice(0, 12).map((e, idx) => ({
          id: String(e?.id || `exp-${idx + 1}`),
          org: String(e?.org ?? "").slice(0, 80),
          role: String(e?.role ?? "").slice(0, 80),
          period: String(e?.period ?? "").slice(0, 40),
          bullets: Array.isArray(e?.bullets)
            ? e.bullets.slice(0, 10).map((b) => String(b ?? "").slice(0, 320))
            : [],
        }))
      : [],
    skills: Array.isArray(obj.skills)
      ? obj.skills.slice(0, 10).map((s, idx) => ({
          id: String(s?.id || `sk-${idx + 1}`),
          category: String(s?.category ?? "").slice(0, 40),
          items: String(s?.items ?? "").slice(0, 240),
        }))
      : [],
    awards: Array.isArray(obj.awards) ? obj.awards.slice(0, 12).map((a) => String(a ?? "").slice(0, 180)) : [],
  };
}

/** ATS 与 STAR 简历质量自检（纯函数，可独立单测） */
export function analyzeResumeQuality(doc: ResumeDoc): ResumeQualityReport {
  const suggestions: string[] = [];
  let score = 0;

  // 1. 基础联系方式完整度（20 分）
  let contactScore = 0;
  if (doc.name.trim().length >= 2) contactScore += 6;
  else suggestions.push("补充清晰姓名与求职/申请方向标题");
  if (doc.title.trim().length >= 4) contactScore += 4;
  if (doc.email.includes("@")) contactScore += 5;
  else suggestions.push("填写常用电子邮箱，便于面试官或 HR 联系");
  if (doc.phone.trim().length >= 7 || doc.website.trim().length >= 8) contactScore += 5;
  else suggestions.push("建议补充联系电话或 GitHub / 作品集链接");
  score += contactScore;

  // 2. 个人简介（12 分）
  const sumLen = doc.summary.trim().length;
  if (sumLen >= 30 && sumLen <= 220) {
    score += 12;
  } else if (sumLen > 0) {
    score += 7;
    suggestions.push(sumLen < 30 ? "个人简介偏短，建议用 2~3 句话突出核心优势与方向" : "个人简介偏长，建议精简至 150 字以内");
  } else {
    suggestions.push("增加一段 2~3 行的核心定位简介，帮助筛选者在 10 秒内抓住重点");
  }

  // 3. 经历要点与量化成果（38 分）
  const allBullets = doc.experience
    .flatMap((e) => e.bullets)
    .map((b) => b.trim())
    .filter(Boolean);
  const totalBullets = allBullets.length;
  const quantifiedBullets = allBullets.filter((b) => QUANTIFIED_RE.test(b)).length;
  const actionVerbBullets = allBullets.filter((b) => ACTION_VERBS_RE.test(b)).length;

  if (totalBullets >= 3) score += 12;
  else if (totalBullets >= 1) {
    score += 6;
    suggestions.push("项目或实习经历要点偏少，建议每段经历写 2~4 条 STAR 成果");
  } else {
    suggestions.push("添加至少 1 段项目或工作经历，并用要点说明你的具体贡献");
  }

  const quantRatio = totalBullets > 0 ? quantifiedBullets / totalBullets : 0;
  score += Math.round(Math.min(1, quantRatio / 0.6) * 16);
  if (totalBullets > 0 && quantRatio < 0.5) {
    suggestions.push(`当前仅 ${quantifiedBullets}/${totalBullets} 条经历含数据指标，建议补充 %、耗时、规模等量化结果`);
  }

  const verbRatio = totalBullets > 0 ? actionVerbBullets / totalBullets : 0;
  score += Math.round(Math.min(1, verbRatio / 0.7) * 10);
  if (totalBullets > 0 && verbRatio < 0.6) {
    suggestions.push("多使用「主导 / 设计 / 重构 / 优化 / 提升 / 降低」等强动作动词开头");
  }

  // 4. 教育与技能结构（20 分）
  if (doc.education.some((e) => e.school.trim())) score += 10;
  else suggestions.push("补充教育背景（学校、专业、时间与成绩亮点）");
  if (doc.skills.some((s) => s.items.trim())) score += 10;
  else suggestions.push("按分类整理核心技能关键词，有助于通过 ATS 关键词检索");

  // 5. A4 一页篇幅平衡度（10 分）
  const allText = [
    doc.name,
    doc.title,
    doc.summary,
    ...doc.education.map((e) => `${e.school} ${e.degree} ${e.detail}`),
    ...doc.experience.map((e) => `${e.org} ${e.role} ${e.bullets.join(" ")}`),
    ...doc.skills.map((s) => `${s.category} ${s.items}`),
    ...doc.awards,
  ].join(" ");
  const wordCount = allText.replace(/\s+/g, "").length;
  const estimatedPageFill = Math.round((wordCount / 780) * 100);
  if (wordCount >= 220 && wordCount <= 980) {
    score += 10;
  } else if (wordCount > 980) {
    score += 5;
    suggestions.push(`正文字数约 ${wordCount} 字，A4 单页可能略显拥挤，可适当精简或调小字号`);
  } else {
    score += 4;
    suggestions.push("内容略单薄，建议补充项目细节、技术栈或获奖荣誉");
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const grade: ResumeQualityReport["grade"] =
    finalScore >= 90 ? "A+" : finalScore >= 78 ? "A" : finalScore >= 62 ? "B" : "C";

  return {
    score: finalScore,
    grade,
    wordCount,
    quantifiedBullets,
    totalBullets,
    actionVerbBullets,
    estimatedPageFill,
    suggestions: suggestions.slice(0, 5),
  };
}

export function resumeToMarkdown(doc: ResumeDoc): string {
  const lines: string[] = [`# ${doc.name || "未命名简历"}`, ""];
  if (doc.title) lines.push(`**${doc.title}**`, "");
  const contacts = [doc.email, doc.phone, doc.location, doc.website].filter(Boolean);
  if (contacts.length) lines.push(contacts.join(" · "), "");
  if (doc.summary.trim()) {
    lines.push("## 个人简介", "", doc.summary.trim(), "");
  }
  if (doc.education.length) {
    lines.push("## 教育背景", "");
    for (const e of doc.education) {
      lines.push(`### ${e.school} — ${e.degree}（${e.period}）`);
      if (e.detail.trim()) lines.push(e.detail.trim());
      lines.push("");
    }
  }
  if (doc.experience.length) {
    lines.push("## 工作与项目经历", "");
    for (const e of doc.experience) {
      lines.push(`### ${e.org} · ${e.role}（${e.period}）`);
      for (const b of e.bullets) {
        if (b.trim()) lines.push(`- ${b.trim()}`);
      }
      lines.push("");
    }
  }
  if (doc.skills.length) {
    lines.push("## 专业技能", "");
    for (const s of doc.skills) {
      if (s.category || s.items) lines.push(`- **${s.category}**：${s.items}`);
    }
    lines.push("");
  }
  if (doc.awards.some((a) => a.trim())) {
    lines.push("## 荣誉与证书", "");
    for (const a of doc.awards) {
      if (a.trim()) lines.push(`- ${a.trim()}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}

export function resumeToStandaloneHtml(doc: ResumeDoc): string {
  const accent = /^#[0-9a-fA-F]{6}$/.test(doc.accent) ? doc.accent : "#2563eb";
  const fs = Math.min(14, Math.max(10, Math.round(doc.fontSize || 12)));
  const contacts = [doc.email, doc.phone, doc.location, doc.website]
    .filter((v) => v.trim())
    .map((v) => `<span>${escapeHtml(v.trim())}</span>`)
    .join(" · ");

  const eduHtml = doc.education
    .map(
      (e) => `<div class="item">
        <div class="row"><strong>${escapeHtml(e.school)}</strong><span>${escapeHtml(e.period)}</span></div>
        <div class="sub">${escapeHtml(e.degree)}</div>
        ${e.detail ? `<p>${escapeHtml(e.detail)}</p>` : ""}
      </div>`,
    )
    .join("");

  const expHtml = doc.experience
    .map(
      (e) => `<div class="item">
        <div class="row"><strong>${escapeHtml(e.org)} · ${escapeHtml(e.role)}</strong><span>${escapeHtml(e.period)}</span></div>
        <ul>${e.bullets
          .filter((b) => b.trim())
          .map((b) => `<li>${escapeHtml(b.trim())}</li>`)
          .join("")}</ul>
      </div>`,
    )
    .join("");

  const skillHtml = doc.skills
    .filter((s) => s.category || s.items)
    .map((s) => `<div class="skill"><strong>${escapeHtml(s.category)}：</strong>${escapeHtml(s.items)}</div>`)
    .join("");

  const awardHtml = doc.awards
    .filter((a) => a.trim())
    .map((a) => `<li>${escapeHtml(a.trim())}</li>`)
    .join("");

  const isModern = doc.template === "modern";
  const isTech = doc.template === "tech";

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(doc.name || "简历")} - 个人简历</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e5e7eb; color: #111827; font-family: ${
    isTech
      ? '"JetBrains Mono","SF Mono",ui-monospace,"PingFang SC","Microsoft YaHei",sans-serif'
      : '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'
  }; font-size: ${fs}px; line-height: 1.55; }
  .sheet { max-width: 210mm; min-height: 297mm; margin: 16px auto; background: #fff; padding: 18mm 18mm; box-shadow: 0 12px 40px rgba(0,0,0,.12); }
  @media print { body { background: #fff; } .sheet { margin: 0; box-shadow: none; padding: 0; min-height: auto; } }
  .hdr { border-bottom: 2px solid ${accent}; padding-bottom: 10px; margin-bottom: 14px; ${
    doc.template === "classic" ? "text-align:center;" : ""
  } }
  .hdr h1 { margin: 0 0 4px; font-size: ${fs + 12}px; color: ${accent}; letter-spacing: .5px; }
  .hdr .role { font-size: ${fs + 1}px; font-weight: 600; color: #374151; margin-bottom: 6px; }
  .hdr .meta { font-size: ${fs - 1}px; color: #4b5563; }
  .cols { display: ${isModern ? "grid" : "block"}; grid-template-columns: 1.55fr 0.9fr; gap: 18px; }
  h2 { margin: 14px 0 8px; font-size: ${fs + 2}px; color: ${accent}; border-left: 3px solid ${accent}; padding-left: 8px; }
  .item { margin-bottom: 10px; }
  .row { display: flex; justify-content: space-between; gap: 12px; font-size: ${fs + 0.5}px; }
  .row span { color: #6b7280; white-space: nowrap; }
  .sub { color: #374151; font-weight: 500; margin: 2px 0; }
  p { margin: 4px 0; color: #374151; }
  ul { margin: 4px 0 0; padding-left: 18px; }
  li { margin-bottom: 3px; color: #1f2937; }
  .skill { margin-bottom: 5px; }
</style>
</head>
<body>
  <main class="sheet">
    <header class="hdr">
      <h1>${escapeHtml(doc.name)}</h1>
      <div class="role">${escapeHtml(doc.title)}</div>
      <div class="meta">${contacts}</div>
    </header>
    ${doc.summary ? `<section><h2>个人简介</h2><p>${escapeHtml(doc.summary)}</p></section>` : ""}
    <div class="cols">
      <div>
        ${expHtml ? `<section><h2>工作与项目经历</h2>${expHtml}</section>` : ""}
        ${!isModern && eduHtml ? `<section><h2>教育背景</h2>${eduHtml}</section>` : ""}
      </div>
      <div>
        ${isModern && eduHtml ? `<section><h2>教育背景</h2>${eduHtml}</section>` : ""}
        ${skillHtml ? `<section><h2>专业技能</h2>${skillHtml}</section>` : ""}
        ${awardHtml ? `<section><h2>荣誉与证书</h2><ul>${awardHtml}</ul></section>` : ""}
      </div>
    </div>
  </main>
</body>
</html>`;
}

/* ============================================================
   纯 DOM 渲染器与打印样式隔离
   ============================================================ */

function h<K extends keyof HTMLElementTagNameMap>(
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

function ensurePrintStyles(): void {
  if (document.getElementById("gd-resume-print-style")) return;
  const style = document.createElement("style");
  style.id = "gd-resume-print-style";
  style.textContent = `
    #gd-resume-print-root { display: none; }
    @media print {
      @page { size: A4; margin: 12mm; }
      body > *:not(#gd-resume-print-root) { display: none !important; }
      #gd-resume-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        background: #ffffff !important;
        color: #111827 !important;
        margin: 0 !important;
        padding: 0 !important;
      }
    }
  `;
  document.head.append(style);
}

function buildSheetDom(doc: ResumeDoc, forPrint = false): HTMLElement {
  const accent = /^#[0-9a-fA-F]{6}$/.test(doc.accent) ? doc.accent : "#2563eb";
  const fs = Math.min(14, Math.max(10, Math.round(doc.fontSize || 12)));
  const isModern = doc.template === "modern";
  const isClassic = doc.template === "classic";
  const isTech = doc.template === "tech";

  const sheet = h("article");
  sheet.style.cssText = `background:#ffffff;color:#111827;box-sizing:border-box;width:${
    forPrint ? "100%" : "100%"
  };min-height:${forPrint ? "auto" : "680px"};padding:${forPrint ? "4mm 2mm" : "28px 30px"};border-radius:${
    forPrint ? "0" : "10px"
  };box-shadow:${forPrint ? "none" : "0 12px 34px rgba(0,0,0,.32)"};font-size:${fs}px;line-height:1.58;font-family:${
    isTech
      ? 'ui-monospace,"SF Mono","Cascadia Code","PingFang SC","Microsoft YaHei",sans-serif'
      : '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'
  };`;

  const hdr = h("header");
  hdr.style.cssText = `border-bottom:2px solid ${accent};padding-bottom:10px;margin-bottom:12px;text-align:${
    isClassic ? "center" : "left"
  };`;
  const h1 = h("h1", undefined, doc.name || "你的姓名");
  h1.style.cssText = `margin:0 0 4px;font-size:${fs + 11}px;color:${accent};letter-spacing:.4px;line-height:1.2;`;
  const role = h("div", undefined, doc.title || "求职意向 / 研究方向");
  role.style.cssText = `font-size:${fs + 1}px;font-weight:600;color:#374151;margin-bottom:5px;`;
  const metaParts = [doc.email, doc.phone, doc.location, doc.website].map((v) => v.trim()).filter(Boolean);
  const meta = h("div", undefined, metaParts.join("  ·  "));
  meta.style.cssText = `font-size:${Math.max(10, fs - 1)}px;color:#4b5563;word-break:break-all;`;
  hdr.append(h1, role, meta);
  sheet.append(hdr);

  const makeSection = (titleText: string): HTMLElement => {
    const sec = h("section");
    sec.style.cssText = "margin-bottom:12px;";
    const h2 = h("h2", undefined, titleText);
    h2.style.cssText = `margin:0 0 7px;font-size:${fs + 1.5}px;color:${accent};font-weight:700;${
      doc.template === "minimal"
        ? `border-bottom:1px solid ${accent}40;padding-bottom:3px;text-transform:uppercase;letter-spacing:.8px;`
        : `border-left:3px solid ${accent};padding-left:8px;`
    }`;
    sec.append(h2);
    return sec;
  };

  if (doc.summary.trim()) {
    const sec = makeSection("个人简介");
    const p = h("p", undefined, doc.summary.trim());
    p.style.cssText = "margin:0;color:#374151;white-space:pre-wrap;";
    sec.append(p);
    sheet.append(sec);
  }

  const cols = h("div");
  cols.style.cssText = isModern
    ? "display:grid;grid-template-columns:1.55fr 0.95fr;gap:18px;align-items:start;"
    : "display:flex;flex-direction:column;gap:4px;";
  const mainCol = h("div");
  const sideCol = h("div");

  const renderEducationSection = () => {
    if (!doc.education.length) return null;
    const sec = makeSection("教育背景");
    for (const e of doc.education) {
      const box = h("div");
      box.style.cssText = "margin-bottom:8px;";
      const row = h("div");
      row.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:baseline;";
      const school = h("strong", undefined, e.school || "学校名称");
      school.style.color = "#111827";
      const period = h("span", undefined, e.period);
      period.style.cssText = `font-size:${Math.max(10, fs - 1)}px;color:#6b7280;white-space:nowrap;`;
      row.append(school, period);
      const deg = h("div", undefined, e.degree);
      deg.style.cssText = "color:#374151;font-weight:500;";
      box.append(row, deg);
      if (e.detail.trim()) {
        const det = h("div", undefined, e.detail.trim());
        det.style.cssText = `color:#4b5563;font-size:${Math.max(10, fs - 0.5)}px;margin-top:2px;`;
        box.append(det);
      }
      sec.append(box);
    }
    return sec;
  };

  if (doc.experience.length) {
    const sec = makeSection("工作与项目经历");
    for (const e of doc.experience) {
      const box = h("div");
      box.style.cssText = "margin-bottom:10px;";
      const row = h("div");
      row.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:baseline;";
      const org = h("strong", undefined, [e.org, e.role].filter(Boolean).join(" · ") || "机构 / 项目");
      org.style.color = "#111827";
      const period = h("span", undefined, e.period);
      period.style.cssText = `font-size:${Math.max(10, fs - 1)}px;color:#6b7280;white-space:nowrap;`;
      row.append(org, period);
      box.append(row);

      const bullets = e.bullets.map((b) => b.trim()).filter(Boolean);
      if (bullets.length) {
        const ul = h("ul");
        ul.style.cssText = "margin:4px 0 0;padding-left:17px;";
        for (const b of bullets) {
          const li = h("li", undefined, b);
          li.style.cssText = "margin-bottom:3px;color:#1f2937;";
          ul.append(li);
        }
        box.append(ul);
      }
      sec.append(box);
    }
    mainCol.append(sec);
  }

  const eduSec = renderEducationSection();
  if (eduSec) {
    (isModern ? sideCol : mainCol).append(eduSec);
  }

  if (doc.skills.some((s) => s.category.trim() || s.items.trim())) {
    const sec = makeSection("专业技能");
    for (const s of doc.skills) {
      if (!s.category.trim() && !s.items.trim()) continue;
      const line = h("div");
      line.style.cssText = "margin-bottom:5px;color:#1f2937;";
      if (s.category.trim()) {
        const cat = h("strong", undefined, `${s.category.trim()}：`);
        cat.style.color = "#111827";
        line.append(cat);
      }
      line.append(document.createTextNode(s.items.trim()));
      sec.append(line);
    }
    sideCol.append(sec);
  }

  const cleanAwards = doc.awards.map((a) => a.trim()).filter(Boolean);
  if (cleanAwards.length) {
    const sec = makeSection("荣誉与证书");
    const ul = h("ul");
    ul.style.cssText = "margin:0;padding-left:17px;";
    for (const a of cleanAwards) {
      const li = h("li", undefined, a);
      li.style.cssText = "margin-bottom:3px;color:#1f2937;";
      ul.append(li);
    }
    sec.append(ul);
    sideCol.append(sec);
  }

  cols.append(mainCol, sideCol);
  sheet.append(cols);
  return sheet;
}

export const renderResumeStudio = () =>
  `<div class="os36-resume-root" data-os36-resume style="height:100%;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"></div>`;

export function initResumeStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-os36-resume]");
  if (!root) return;
  root.replaceChildren();

  const saved = validateResumeImport(ls.get<unknown>(STORAGE_KEY, null));
  let doc: ResumeDoc = saved ?? cloneDoc(RESUME_PRESETS.dev);
  type EditorTab = "basic" | "edu" | "exp" | "skills" | "audit";
  let activeTab: EditorTab = "basic";

  const persist = () => {
    ls.set(STORAGE_KEY, doc);
  };

  const btnStyle =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
  const primaryBtnStyle =
    "padding:5px 11px;border-radius:8px;border:0;background:linear-gradient(135deg,#2563eb,#0ea5e9);color:#fff;font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;";
  const inputStyle =
    "width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;outline:none;";

  /* 顶部工具栏 */
  const toolbar = h("div");
  toolbar.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;background:rgba(15,23,42,.22);";

  const leftTools = h("div");
  leftTools.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
  const presetLabel = h("span", undefined, "模板：");
  presetLabel.style.cssText = "font-size:11.5px;opacity:.75;";
  const presetSelect = h("select");
  presetSelect.style.cssText =
    "padding:4px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.55);color:inherit;font:inherit;font-size:11.5px;";
  const presetOpts: Array<[string, string]> = [
    ["", "切换预设简历…"],
    ["dev", "💻 软件全栈工程师"],
    ["research", "🎓 科研与保研申请"],
    ["pm", "📊 产品与数据分析"],
  ];
  for (const [val, label] of presetOpts) {
    presetSelect.append(h("option", { value: val }, label));
  }
  presetSelect.addEventListener("change", () => {
    const v = presetSelect.value as "dev" | "research" | "pm" | "";
    if (!v) return;
    doc = cloneDoc(RESUME_PRESETS[v]);
    persist();
    renderAll();
    ctx.toast("已载入预设模板");
    presetSelect.value = "";
  });

  const scoreBadge = h("span");
  scoreBadge.style.cssText =
    "font-size:11.5px;padding:3px 9px;border-radius:999px;font-weight:600;background:rgba(16,185,129,.22);";
  leftTools.append(presetLabel, presetSelect, scoreBadge);

  const rightTools = h("div");
  rightTools.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";

  const printBtn = h("button", { type: "button" }, "🖨️ 打印 / 存 PDF");
  printBtn.style.cssText = primaryBtnStyle;
  printBtn.addEventListener("click", () => {
    ensurePrintStyles();
    let printRoot = document.getElementById("gd-resume-print-root");
    if (!printRoot) {
      printRoot = document.createElement("div");
      printRoot.id = "gd-resume-print-root";
      document.body.append(printRoot);
    }
    printRoot.replaceChildren(buildSheetDom(doc, true));
    const cleanup = () => {
      printRoot?.replaceChildren();
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    ctx.toast("在打印对话框中选择「另存为 PDF」即可输出高清 A4 简历");
    window.print();
  });

  const htmlBtn = h("button", { type: "button" }, "📄 导出 HTML");
  htmlBtn.style.cssText = btnStyle;
  htmlBtn.addEventListener("click", () => {
    const file = `${sanitizeFilename(doc.name || "resume")}-简历.html`;
    downloadBlob(file, new Blob([resumeToStandaloneHtml(doc)], { type: "text/html;charset=utf-8" }));
    ctx.toast(`已导出 ${file}`);
  });

  const notesBtn = h("button", { type: "button" }, "📝 存 Notes");
  notesBtn.style.cssText = btnStyle;
  notesBtn.addEventListener("click", () => {
    saveMarkdownToNotes({
      title: `${doc.name || "个人"} 简历大纲`,
      body: resumeToMarkdown(doc),
      tags: ["简历", "求职"],
    });
    ctx.toast("已将简历 Markdown 存入 Guandao Notes 收集箱");
  });

  const jsonExportBtn = h("button", { type: "button" }, "💾 备份");
  jsonExportBtn.style.cssText = btnStyle;
  jsonExportBtn.addEventListener("click", () => {
    const file = `${sanitizeFilename(doc.name || "resume")}-backup.json`;
    downloadBlob(file, new Blob([JSON.stringify(doc, null, 2)], { type: "application/json;charset=utf-8" }));
    ctx.toast(`已备份 ${file}`);
  });

  const fileInput = h("input", { type: "file", accept: ".json,application/json" });
  fileInput.style.display = "none";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files?.[0];
    fileInput.value = "";
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      const valid = validateResumeImport(parsed);
      if (!valid) {
        ctx.toast("JSON 格式不符合简历备份规范");
        return;
      }
      doc = valid;
      persist();
      renderAll();
      ctx.toast("已成功恢复简历备份");
    } catch {
      ctx.toast("读取 JSON 备份失败");
    }
  });

  const jsonImportBtn = h("button", { type: "button" }, "📂 导入");
  jsonImportBtn.style.cssText = btnStyle;
  jsonImportBtn.addEventListener("click", () => fileInput.click());

  rightTools.append(printBtn, htmlBtn, notesBtn, jsonExportBtn, jsonImportBtn, fileInput);
  toolbar.append(leftTools, rightTools);

  /* 主体双栏 */
  const split = h("div");
  split.style.cssText = "flex:1;min-height:0;display:grid;grid-template-columns:minmax(310px,42%) 1fr;overflow:hidden;";

  const leftPane = h("div");
  leftPane.style.cssText =
    "display:flex;flex-direction:column;min-height:0;border-right:1px solid rgba(255,255,255,.1);background:rgba(15,23,42,.16);";

  const tabBar = h("div");
  tabBar.style.cssText = "display:flex;gap:4px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap;";
  const tabDefs: Array<{ id: EditorTab; label: string }> = [
    { id: "basic", label: "基本信息" },
    { id: "exp", label: "项目经历" },
    { id: "edu", label: "教育背景" },
    { id: "skills", label: "技能荣誉" },
    { id: "audit", label: "排版与自检" },
  ];
  const tabBtns = new Map<EditorTab, HTMLButtonElement>();
  for (const t of tabDefs) {
    const b = h("button", { type: "button" }, t.label);
    b.style.cssText = btnStyle;
    b.addEventListener("click", () => {
      activeTab = t.id;
      syncEditorTabs();
      renderEditor();
    });
    tabBtns.set(t.id, b);
    tabBar.append(b);
  }

  const editorBody = h("div");
  editorBody.style.cssText = "flex:1;min-height:0;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px;";
  leftPane.append(tabBar, editorBody);

  const rightPane = h("div");
  rightPane.style.cssText =
    "min-height:0;overflow:auto;padding:18px;background:radial-gradient(circle at top,rgba(59,130,246,.12),rgba(15,23,42,.35));display:flex;justify-content:center;align-items:flex-start;";
  const previewWrap = h("div");
  previewWrap.style.cssText = "width:100%;max-width:680px;";
  rightPane.append(previewWrap);

  split.append(leftPane, rightPane);
  root.append(toolbar, split);

  function syncEditorTabs() {
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(37,99,235,.32)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(96,165,250,.55)" : "rgba(255,255,255,.14)";
      b.style.fontWeight = on ? "600" : "400";
    }
  }

  function labeledField(labelText: string, value: string, onChange: (v: string) => void, multiline = false): HTMLElement {
    const box = h("label");
    box.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:11.5px;";
    const cap = h("span", undefined, labelText);
    cap.style.opacity = ".8";
    if (multiline) {
      const ta = h("textarea", { rows: "3" });
      ta.value = value;
      ta.style.cssText = `${inputStyle}resize:vertical;`;
      ta.addEventListener("input", () => {
        onChange(ta.value);
        persist();
        renderPreviewAndScore();
      });
      box.append(cap, ta);
    } else {
      const inp = h("input", { type: "text", value });
      inp.style.cssText = inputStyle;
      inp.addEventListener("input", () => {
        onChange(inp.value);
        persist();
        renderPreviewAndScore();
      });
      box.append(cap, inp);
    }
    return box;
  }

  function renderPreviewAndScore() {
    previewWrap.replaceChildren(buildSheetDom(doc, false));
    const report = analyzeResumeQuality(doc);
    scoreBadge.textContent = `ATS 评分 ${report.score}/100 (${report.grade}) · 约 ${report.wordCount} 字`;
    scoreBadge.style.background =
      report.score >= 85
        ? "rgba(16,185,129,.25)"
        : report.score >= 65
          ? "rgba(245,158,11,.24)"
          : "rgba(239,68,68,.24)";
  }

  function renderEditor() {
    editorBody.replaceChildren();

    if (activeTab === "basic") {
      editorBody.append(
        labeledField("姓名", doc.name, (v) => { doc.name = v; }),
        labeledField("求职岗位 / 申请方向", doc.title, (v) => { doc.title = v; }),
        labeledField("电子邮箱", doc.email, (v) => { doc.email = v; }),
        labeledField("联系电话", doc.phone, (v) => { doc.phone = v; }),
        labeledField("所在城市 / 到岗时间", doc.location, (v) => { doc.location = v; }),
        labeledField("GitHub / 个人主页 / 作品集", doc.website, (v) => { doc.website = v; }),
        labeledField("个人简介（2~3 句突出核心优势）", doc.summary, (v) => { doc.summary = v; }, true),
      );
      return;
    }

    if (activeTab === "exp") {
      const tip = h("div", undefined, "💡 STAR 法则提示：用「强动作动词 + 具体方案 + 量化成果（%、ms、倍）」写每一条要点。");
      tip.style.cssText = "font-size:11.5px;opacity:.78;padding:7px 9px;border-radius:9px;background:rgba(59,130,246,.14);";
      editorBody.append(tip);

      doc.experience.forEach((exp, idx) => {
        const card = h("div");
        card.style.cssText =
          "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:7px;";
        const top = h("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;";
        top.append(h("strong", undefined, `经历 #${idx + 1}`));
        const ops = h("div");
        ops.style.cssText = "display:flex;gap:4px;";
        if (idx > 0) {
          const up = h("button", { type: "button" }, "↑");
          up.style.cssText = btnStyle;
          up.addEventListener("click", () => {
            [doc.experience[idx - 1], doc.experience[idx]] = [doc.experience[idx], doc.experience[idx - 1]];
            persist();
            renderAll();
          });
          ops.append(up);
        }
        const del = h("button", { type: "button" }, "删除");
        del.style.cssText = btnStyle;
        del.addEventListener("click", () => {
          doc.experience.splice(idx, 1);
          persist();
          renderAll();
        });
        ops.append(del);
        top.append(ops);

        const bulletsArea = labeledField(
          "成果要点（每行一条）",
          exp.bullets.join("\n"),
          (v) => {
            exp.bullets = v.split("\n");
          },
          true,
        );

        card.append(
          top,
          labeledField("公司 / 实验室 / 项目名称", exp.org, (v) => { exp.org = v; }),
          labeledField("担任角色", exp.role, (v) => { exp.role = v; }),
          labeledField("起止时间", exp.period, (v) => { exp.period = v; }),
          bulletsArea,
        );
        editorBody.append(card);
      });

      const addBtn = h("button", { type: "button" }, "＋ 添加一段工作 / 项目经历");
      addBtn.style.cssText = primaryBtnStyle;
      addBtn.addEventListener("click", () => {
        doc.experience.push({
          id: `exp-${Date.now()}`,
          org: "新项目 / 实习团队",
          role: "核心开发者",
          period: "2026.01 - 至今",
          bullets: ["主导核心模块设计与落地，性能提升 30%。"],
        });
        persist();
        renderAll();
      });
      editorBody.append(addBtn);
      return;
    }

    if (activeTab === "edu") {
      doc.education.forEach((edu, idx) => {
        const card = h("div");
        card.style.cssText =
          "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:7px;";
        const top = h("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
        top.append(h("strong", undefined, `教育经历 #${idx + 1}`));
        const del = h("button", { type: "button" }, "删除");
        del.style.cssText = btnStyle;
        del.addEventListener("click", () => {
          doc.education.splice(idx, 1);
          persist();
          renderAll();
        });
        top.append(del);
        card.append(
          top,
          labeledField("学校", edu.school, (v) => { edu.school = v; }),
          labeledField("专业与学历", edu.degree, (v) => { edu.degree = v; }),
          labeledField("时间段", edu.period, (v) => { edu.period = v; }),
          labeledField("成绩 / 荣誉 / 主修课程", edu.detail, (v) => { edu.detail = v; }, true),
        );
        editorBody.append(card);
      });

      const addBtn = h("button", { type: "button" }, "＋ 添加教育经历");
      addBtn.style.cssText = primaryBtnStyle;
      addBtn.addEventListener("click", () => {
        doc.education.push({
          id: `edu-${Date.now()}`,
          school: "",
          degree: "",
          period: "",
          detail: "",
        });
        persist();
        renderAll();
      });
      editorBody.append(addBtn);
      return;
    }

    if (activeTab === "skills") {
      doc.skills.forEach((sk, idx) => {
        const card = h("div");
        card.style.cssText =
          "padding:9px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);display:flex;flex-direction:column;gap:6px;";
        const top = h("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
        top.append(h("strong", undefined, `技能分组 #${idx + 1}`));
        const del = h("button", { type: "button" }, "删除");
        del.style.cssText = btnStyle;
        del.addEventListener("click", () => {
          doc.skills.splice(idx, 1);
          persist();
          renderAll();
        });
        top.append(del);
        card.append(
          top,
          labeledField("分组名称", sk.category, (v) => { sk.category = v; }),
          labeledField("技能列表（逗号分隔）", sk.items, (v) => { sk.items = v; }),
        );
        editorBody.append(card);
      });

      const addSk = h("button", { type: "button" }, "＋ 添加技能分组");
      addSk.style.cssText = btnStyle;
      addSk.addEventListener("click", () => {
        doc.skills.push({ id: `sk-${Date.now()}`, category: "工具与框架", items: "" });
        persist();
        renderAll();
      });
      editorBody.append(
        addSk,
        labeledField(
          "荣誉、奖项与证书（每行一条）",
          doc.awards.join("\n"),
          (v) => {
            doc.awards = v.split("\n");
          },
          true,
        ),
      );
      return;
    }

    // 排版与自检
    const tplSec = h("div");
    tplSec.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    tplSec.append(h("strong", undefined, "版式模板"));
    const tplRow = h("div");
    tplRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const tpls: Array<[ResumeTemplateId, string]> = [
      ["modern", "现代双栏"],
      ["classic", "经典学术"],
      ["minimal", "极简留白"],
      ["tech", "极客开发"],
    ];
    for (const [id, label] of tpls) {
      const b = h("button", { type: "button" }, label);
      b.style.cssText = `${btnStyle}${
        doc.template === id ? "background:rgba(37,99,235,.32);border-color:rgba(96,165,250,.55);font-weight:600;" : ""
      }`;
      b.addEventListener("click", () => {
        doc.template = id;
        persist();
        renderAll();
      });
      tplRow.append(b);
    }
    tplSec.append(tplRow);

    const colorSec = h("div");
    colorSec.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    colorSec.append(h("strong", undefined, "主题强调色"));
    const swatchRow = h("div");
    swatchRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    for (const sw of ACCENT_SWATCHES) {
      const b = h("button", { type: "button" }, sw.name);
      b.style.cssText = `padding:4px 9px;border-radius:999px;border:2px solid ${
        doc.accent === sw.color ? "#fff" : "transparent"
      };background:${sw.color};color:#fff;font:inherit;font-size:11px;cursor:pointer;`;
      b.addEventListener("click", () => {
        doc.accent = sw.color;
        persist();
        renderAll();
      });
      swatchRow.append(b);
    }
    colorSec.append(swatchRow);

    const fsSec = h("div");
    fsSec.style.cssText = "display:flex;align-items:center;gap:8px;font-size:12px;";
    fsSec.append(h("strong", undefined, `正文字号：${doc.fontSize}px`));
    const slider = h("input", { type: "range", min: "10", max: "14", value: String(doc.fontSize) });
    slider.addEventListener("input", () => {
      doc.fontSize = Number(slider.value) || 12;
      persist();
      renderAll();
    });
    fsSec.append(slider);

    const report = analyzeResumeQuality(doc);
    const auditCard = h("div");
    auditCard.style.cssText =
      "padding:11px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(15,23,42,.34);display:flex;flex-direction:column;gap:7px;";
    auditCard.append(
      h("strong", undefined, `ATS 与 STAR 简历诊断 · ${report.score}/100 (${report.grade})`),
      h(
        "div",
        undefined,
        `量化成果要点：${report.quantifiedBullets}/${report.totalBullets} · 强动词开头：${report.actionVerbBullets}/${report.totalBullets} · A4 填充度估计：${report.estimatedPageFill}%`,
      ),
    );
    if (!report.suggestions.length) {
      const okMsg = h("div", undefined, "✅ 结构完整、量化成果扎实，已达到直接投递与打印水准！");
      okMsg.style.cssText = "font-size:12px;color:#34d399;";
      auditCard.append(okMsg);
    } else {
      const ul = h("ul");
      ul.style.cssText = "margin:0;padding-left:18px;font-size:12px;line-height:1.55;";
      for (const s of report.suggestions) ul.append(h("li", undefined, s));
      auditCard.append(ul);
    }

    editorBody.append(tplSec, colorSec, fsSec, auditCard);
  }

  function renderAll() {
    syncEditorTabs();
    renderEditor();
    renderPreviewAndScore();
  }

  renderAll();
}
