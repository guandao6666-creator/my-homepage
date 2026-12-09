/**
 * 站点全局配置：改这里就能改整站文案与信息。
 */
export const SITE = {
  name: "管道的博客",
  author: "管道",
  handle: "guandao",
  role: "大连理工大学 · 学生",
  tagline: "记录好奇，持续创造。",
  description:
    "管道的个人博客 —— 大连理工大学学生，河南固始人。记录日常、学习与思考，也记录骑过的路。",
  url: "https://guandao.xin",
  locale: "zh-CN",
  email: "guandao6666@gmail.com",
  /** Supabase 里站长账号的 user id —— 留言标「站长」而不是「成员」 */
  ownerUserId: "52b489c6-3be5-4f29-8e49-4cb8020560de",
  startYear: 2024,
  nav: [
    { href: "/blog/", label: "文章" },
    { href: "/notes/", label: "笔记" },
    { href: "/series/", label: "系列" },
    { href: "/tags/", label: "标签" },
    { href: "/?community=1&desktop=1", label: "社区" },
    { href: "/about/", label: "关于" },
  ],
  socials: [
    { href: "https://github.com/guandao6666-creator", label: "GitHub", icon: "github" },
    { href: "mailto:guandao6666@gmail.com", label: "Email", icon: "mail" },
  ],
} as const;

export const POSTS_PER_PAGE = 8;

/** 每页文章数之外，首页展示的最新文章数量 */
export const HOME_LATEST = 4;

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  }).format(date);
}

export function formatShortDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Shanghai",
  }).formatToParts(new Date(date));
  const y = parts.find((p) => p.type === "year")?.value ?? "0000";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}.${m}.${d}`;
}

export function isoDate(date: Date): string {
  return new Date(date).toISOString();
}

/** 中文阅读时长：约 350 字/分钟 */
export function readingTime(text: string): number {
  const chars = text.replace(/\s+/g, "").length;
  const codeBlocks = (text.match(/```/g) || []).length / 2;
  const minutes = chars / 350 + codeBlocks * 0.6;
  return Math.max(1, Math.round(minutes));
}
