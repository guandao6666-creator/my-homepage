/**
 * Guandao OS 2.7 · Slide Deck Studio（极简演示工坊）
 *
 * Markdown 驱动的零依赖 16:9 幻灯片创作与放映工具：
 * - 用 `---` 分隔多页幻灯片，复用项目 XSS 安全 `renderMarkdown()`
 * - 4 套内置视觉主题（深空极光 / 暖纸人文 / 赛博终端 / 极简纯白）
 * - 支持全屏放映模式（键盘 ← / → / Space 翻页，Esc 退出）
 * - 内置「技术分享」「项目周报」模板，并支持一键导出独立离线 HTML 演示文稿
 */
import { escapeHtml, renderMarkdown, todayKey, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { OS_SHORT_VERSION } from "../version";

export type SlideThemeId = "aurora" | "paper" | "terminal" | "minimal";

export const SLIDES_KEY = "guandao.os27.slides.v1";

export const SLIDE_THEMES: Record<
  SlideThemeId,
  { label: string; bg: string; fg: string; accent: string; border: string }
> = {
  aurora: {
    label: "深空极光",
    bg: "radial-gradient(circle at 18% 18%, rgba(111,140,255,0.34), transparent 52%), radial-gradient(circle at 82% 85%, rgba(85,239,196,0.22), transparent 50%), #0e1424",
    fg: "#eef2ff",
    accent: "#7b98ff",
    border: "rgba(255,255,255,0.14)",
  },
  paper: {
    label: "暖纸人文",
    bg: "linear-gradient(145deg, #fbf9f3 0%, #f1ece0 100%)",
    fg: "#23201b",
    accent: "#b5532c",
    border: "rgba(35,32,27,0.14)",
  },
  terminal: {
    label: "赛博终端",
    bg: "linear-gradient(160deg, #07130d 0%, #0d2219 100%)",
    fg: "#d8ffe8",
    accent: "#38ef7d",
    border: "rgba(56,239,125,0.26)",
  },
  minimal: {
    label: "极简纯白",
    bg: "linear-gradient(180deg, #ffffff 0%, #f5f7fb 100%)",
    fg: "#181d27",
    accent: "#3b5bfd",
    border: "rgba(24,29,39,0.12)",
  },
};

export const SLIDE_TEMPLATES: Record<"tech" | "weekly", string> = {
  tech: `# Guandao OS ${OS_SHORT_VERSION} 架构演进

个人云端桌面与离线工具矩阵

- 零框架依赖，首屏轻量加载
- 本地优先存储 + 可选云端同步

---

## 核心设计原则

1. **单一数据源（SSOT）**：版本、笔记、任务、预算跨端一致
2. **严格 CSP 与零注入面**：离线处理数据绝不上传
3. **毛玻璃原生质感**：统一视觉令牌与键盘快捷键

---

## 谢谢观看

按 \`←\` / \`→\` 翻页，点击「导出 HTML」即可离线分享。`,
  weekly: `# 本周项目进展周报

日期：${todayKey()}

- [x] 完成 Guandao OS ${OS_SHORT_VERSION} 核心功能开发
- [x] 修复时区跨日偏移与小组件实时刷新
- [ ] 规划下一阶段桌面自动化能力

---

## 下周计划

| 模块 | 目标 | 优先级 |
| --- | --- | --- |
| 看板工坊 | 推进个人项目里程碑 | 高 |
| 记账预算 | 复盘本月消费结构 | 中 |`,
};

export function splitSlides(markdown: string): string[] {
  const parts = markdown
    .replace(/\r\n?/g, "\n")
    .split(/\n---+\n/g)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : ["# 空白幻灯片\n\n在左侧用 `---` 分隔新页面。"];
}

export function extractSlideTitle(slideMd: string, index: number): string {
  const line = slideMd
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return `第 ${index + 1} 页`;
  return line.replace(/^#{1,6}\s+/, "").slice(0, 24) || `第 ${index + 1} 页`;
}

export function buildStandaloneDeckHtml(markdown: string, themeId: SlideThemeId): string {
  const theme = SLIDE_THEMES[themeId] || SLIDE_THEMES.aurora;
  const slides = splitSlides(markdown);
  const title = escapeHtml(extractSlideTitle(slides[0], 0));
  const sections = slides
    .map(
      (md, idx) =>
        `<section class="slide${idx === 0 ? " is-on" : ""}" data-idx="${idx}"><div class="inner">${renderMarkdown(md)}</div><div class="pager">${idx + 1} / ${slides.length}</div></section>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title} · Guandao Slides</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:${theme.bg};color:${theme.fg};overflow:hidden}
  .slide{position:fixed;inset:0;display:none;flex-direction:column;justify-content:center;padding:8vh 10vw}
  .slide.is-on{display:flex}
  .inner{max-width:960px;margin:0 auto;width:100%;font-size:clamp(18px,2.2vw,28px);line-height:1.65}
  h3{font-size:2.1em;margin:0 0 .45em;line-height:1.2;color:${theme.accent}}
  h4{font-size:1.5em;margin:0 0 .45em;color:${theme.accent}}
  ul,ol{padding-left:1.3em} li{margin:.35em 0}
  code{padding:.12em .35em;border-radius:6px;background:rgba(127,127,127,.18);font-size:.88em}
  pre{padding:16px;border-radius:12px;background:rgba(0,0,0,.35);overflow:auto;font-size:.75em}
  table{width:100%;border-collapse:collapse;font-size:.82em;margin:.8em 0}
  th,td{border:1px solid ${theme.border};padding:8px 12px;text-align:left}
  .pager{position:fixed;right:24px;bottom:18px;font-size:14px;opacity:.65}
  .hint{position:fixed;left:24px;bottom:18px;font-size:12px;opacity:.45}
</style>
</head>
<body>
${sections}
<div class="hint">← / → / Space 翻页</div>
<script>
(() => {
  const els = Array.from(document.querySelectorAll('.slide'));
  let i = 0;
  const show = (n) => {
    i = Math.max(0, Math.min(els.length - 1, n));
    els.forEach((el, idx) => el.classList.toggle('is-on', idx === i));
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); show(i + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(i - 1); }
  });
  document.addEventListener('click', () => show((i + 1) % els.length));
})();
</script>
</body>
</html>`;
}

const BTN =
  "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";
const INPUT =
  "padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.24);color:inherit;font:inherit;font-size:12px;outline:none;box-sizing:border-box";

export const renderSlideStudio = () => `
  <div class="os27-slides" style="display:flex;flex-direction:column;height:100%;padding:12px 14px;gap:10px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <select data-sl-theme style="${INPUT};width:auto">
        <option value="aurora">深空极光</option>
        <option value="paper">暖纸人文</option>
        <option value="terminal">赛博终端</option>
        <option value="minimal">极简纯白</option>
      </select>
      <button type="button" data-sl-tpl="tech" style="${BTN}">技术分享模板</button>
      <button type="button" data-sl-tpl="weekly" style="${BTN}">项目周报模板</button>
      <div style="flex:1;min-width:8px"></div>
      <button type="button" data-sl-prev style="${BTN}">← 上一页</button>
      <span data-sl-pager style="font-size:12px;opacity:.82;font-variant-numeric:tabular-nums">1 / 1</span>
      <button type="button" data-sl-next style="${BTN}">下一页 →</button>
      <button type="button" data-sl-present style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">全屏放映</button>
      <button type="button" data-sl-export style="${BTN}">导出 HTML</button>
    </div>

    <div style="flex:1;min-height:0;display:grid;grid-template-columns:minmax(220px,0.9fr) minmax(0,1.4fr);gap:10px;overflow:hidden">
      <div style="display:flex;flex-direction:column;min-height:0;gap:6px">
        <div data-sl-outline style="display:flex;gap:5px;overflow-x:auto;padding-bottom:2px"></div>
        <textarea data-sl-editor placeholder="使用 --- 分隔每一页幻灯片…" style="flex:1;min-height:0;resize:none;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.26);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.6;outline:none"></textarea>
      </div>

      <div data-sl-stage style="display:flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.09);padding:14px;overflow:hidden">
        <div data-sl-canvas style="width:100%;aspect-ratio:16/9;max-height:100%;border-radius:12px;padding:28px 34px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;overflow:auto;position:relative;box-shadow:0 16px 40px rgba(0,0,0,0.38)">
          <div data-sl-content style="font-size:15px;line-height:1.65"></div>
          <span data-sl-num style="position:absolute;right:16px;bottom:12px;font-size:11px;opacity:.6"></span>
        </div>
      </div>
    </div>
  </div>
`;

export function initSlideStudio(win: HTMLElement, ctx: Ctx): () => void {
  const themeEl = win.querySelector<HTMLSelectElement>("[data-sl-theme]");
  const editorEl = win.querySelector<HTMLTextAreaElement>("[data-sl-editor]");
  const outlineEl = win.querySelector<HTMLElement>("[data-sl-outline]");
  const stageEl = win.querySelector<HTMLElement>("[data-sl-stage]");
  const canvasEl = win.querySelector<HTMLElement>("[data-sl-canvas]");
  const contentEl = win.querySelector<HTMLElement>("[data-sl-content]");
  const numEl = win.querySelector<HTMLElement>("[data-sl-num]");
  const pagerEl = win.querySelector<HTMLElement>("[data-sl-pager]");
  const prevBtn = win.querySelector<HTMLButtonElement>("[data-sl-prev]");
  const nextBtn = win.querySelector<HTMLButtonElement>("[data-sl-next]");
  const presentBtn = win.querySelector<HTMLButtonElement>("[data-sl-present]");
  const exportBtn = win.querySelector<HTMLButtonElement>("[data-sl-export]");

  if (!editorEl || !outlineEl || !canvasEl || !contentEl || !pagerEl || !stageEl) return () => {};

  let themeId: SlideThemeId = "aurora";
  let currentIndex = 0;

  try {
    const saved = JSON.parse(localStorage.getItem(SLIDES_KEY) || "null") as {
      md?: string;
      theme?: SlideThemeId;
    } | null;
    editorEl.value = saved?.md || SLIDE_TEMPLATES.tech;
    if (saved?.theme && SLIDE_THEMES[saved.theme]) themeId = saved.theme;
  } catch {
    editorEl.value = SLIDE_TEMPLATES.tech;
  }
  if (themeEl) themeEl.value = themeId;

  const save = () => {
    try {
      localStorage.setItem(SLIDES_KEY, JSON.stringify({ md: editorEl.value, theme: themeId }));
    } catch {}
  };

  const render = () => {
    const slides = splitSlides(editorEl.value);
    currentIndex = Math.max(0, Math.min(slides.length - 1, currentIndex));
    const theme = SLIDE_THEMES[themeId];

    canvasEl.style.background = theme.bg;
    canvasEl.style.color = theme.fg;
    canvasEl.style.border = `1px solid ${theme.border}`;
    contentEl.innerHTML = renderMarkdown(slides[currentIndex]);
    if (numEl) numEl.textContent = `${currentIndex + 1} / ${slides.length}`;
    pagerEl.textContent = `${currentIndex + 1} / ${slides.length}`;

    outlineEl.textContent = "";
    slides.forEach((s, idx) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = `${idx + 1}. ${extractSlideTitle(s, idx)}`;
      chip.style.cssText =
        idx === currentIndex
          ? `${BTN};white-space:nowrap;background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600;padding:3px 8px;font-size:11px`
          : `${BTN};white-space:nowrap;padding:3px 8px;font-size:11px`;
      chip.addEventListener("click", () => {
        currentIndex = idx;
        render();
      });
      outlineEl.appendChild(chip);
    });
  };

  editorEl.addEventListener("input", () => {
    save();
    render();
  });

  themeEl?.addEventListener("change", () => {
    themeId = (themeEl.value as SlideThemeId) || "aurora";
    save();
    render();
  });

  win.querySelectorAll<HTMLButtonElement>("[data-sl-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.slTpl as "tech" | "weekly";
      editorEl.value = SLIDE_TEMPLATES[k];
      currentIndex = 0;
      save();
      render();
      ctx.toast("已载入演示模板");
    });
  });

  prevBtn?.addEventListener("click", () => {
    currentIndex = Math.max(0, currentIndex - 1);
    render();
  });
  nextBtn?.addEventListener("click", () => {
    const slides = splitSlides(editorEl.value);
    currentIndex = Math.min(slides.length - 1, currentIndex + 1);
    render();
  });

  presentBtn?.addEventListener("click", () => {
    if (document.fullscreenElement === stageEl) {
      void document.exitFullscreen?.();
    } else {
      void stageEl.requestFullscreen?.().catch(() => ctx.toast("浏览器未允许全屏放映"));
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (document.fullscreenElement !== stageEl) return;
    if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
      e.preventDefault();
      const slides = splitSlides(editorEl.value);
      currentIndex = Math.min(slides.length - 1, currentIndex + 1);
      render();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      currentIndex = Math.max(0, currentIndex - 1);
      render();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  exportBtn?.addEventListener("click", () => {
    const html = buildStandaloneDeckHtml(editorEl.value, themeId);
    downloadBlob(`guandao-slides-${todayKey()}.html`, new Blob([html], { type: "text/html;charset=utf-8" }));
    ctx.toast("已导出独立离线 HTML 演示文稿");
  });

  render();
  return () => {
    document.removeEventListener("keydown", onKeyDown);
  };
}
