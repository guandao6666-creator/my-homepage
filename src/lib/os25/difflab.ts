/**
 * Guandao OS 2.5 · Diff & Regex Lab（比对与正则工坊）
 *
 * 按需懒加载内置应用：
 *   1. 行级文本 / 代码 Diff：基于 LCS 算法，带行号、增删高亮、忽略空白/大小写、一键复制 Unified Diff
 *   2. 正则表达式实验室：实时匹配高亮、捕获组展示、替换预览与 8 个高频预设
 */
import type { Ctx } from "../os14/core";
import { OS_SHORT_VERSION } from "../version";

export interface DiffLine {
  kind: "same" | "add" | "del";
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

export interface RegexMatchItem {
  index: number;
  value: string;
  groups: string[];
}

export interface RegexLabResult {
  ok: boolean;
  error?: string;
  matches: RegexMatchItem[];
  replaced?: string;
}

export const REGEX_PRESETS: Array<{ name: string; pattern: string; flags: string; sample: string }> = [
  { name: "邮箱", pattern: "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", flags: "g", sample: "联系我们：hello@guandao.xin 或 dev.team@example.org" },
  { name: "手机号", pattern: "1[3-9]\\d{9}", flags: "g", sample: "备用号码 13812345678，无效号码 12012345678" },
  { name: "URL", pattern: "https?://[\\w.-]+(?:/[\\w./?%&=-]*)?", flags: "g", sample: "主页 https://guandao.xin/blog/ 和 http://localhost:4321/?desktop=1" },
  { name: "IPv4", pattern: "\\b(?:(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)\\.){3}(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)\\b", flags: "g", sample: "节点 192.168.1.10、10.0.0.1 与非法 999.1.2.3" },
  { name: "日期", pattern: "(\\d{4})-(\\d{2})-(\\d{2})", flags: "g", sample: "发布日期：2026-11-28 与 2026-11-29" },
  { name: "中文", pattern: "[\\u4e00-\\u9fa5]+", flags: "g", sample: "Guandao OS 2.5 棱镜桌面 Prism Desk" },
  { name: "HEX 色值", pattern: "#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\\b", flags: "g", sample: "主题色 #6f8cff、#ff8a5c、背景 #161a26" },
  { name: "MD 链接", pattern: "\\[([^\\]]+)\\]\\((https?://[^)]+)\\)", flags: "g", sample: "访问 [官网](https://guandao.xin) 与 [博客](https://guandao.xin/blog/)" },
];

const normalizeLine = (line: string, opts: { ignoreCase?: boolean; ignoreSpace?: boolean }): string => {
  let out = line;
  if (opts.ignoreSpace) out = out.replace(/\s+/g, " ").trim();
  if (opts.ignoreCase) out = out.toLowerCase();
  return out;
};

/** 纯函数：基于 LCS 的行级 Diff（超过 500 行自动降级为线性扫描避免卡顿）。 */
export function computeLineDiff(
  before: string,
  after: string,
  opts: { ignoreCase?: boolean; ignoreSpace?: boolean } = {},
): DiffLine[] {
  const a = before === "" ? [] : before.replace(/\r\n/g, "\n").split("\n");
  const b = after === "" ? [] : after.replace(/\r\n/g, "\n").split("\n");
  const normA = a.map((line) => normalizeLine(line, opts));
  const normB = b.map((line) => normalizeLine(line, opts));
  const m = a.length;
  const n = b.length;

  if (m === 0 && n === 0) return [];
  if (m * n > 250_000) {
    // 大文本安全降级：逐行对齐，保证 O(m+n)
    const out: DiffLine[] = [];
    const maxLen = Math.max(m, n);
    for (let i = 0; i < maxLen; i++) {
      if (i < m && i < n && normA[i] === normB[i]) {
        out.push({ kind: "same", oldNo: i + 1, newNo: i + 1, text: b[i] });
      } else {
        if (i < m) out.push({ kind: "del", oldNo: i + 1, newNo: null, text: a[i] });
        if (i < n) out.push({ kind: "add", oldNo: null, newNo: i + 1, text: b[i] });
      }
    }
    return out;
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (normA[i] === normB[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (normA[i] === normB[j]) {
      out.push({ kind: "same", oldNo: i + 1, newNo: j + 1, text: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: "del", oldNo: i + 1, newNo: null, text: a[i] });
      i++;
    } else {
      out.push({ kind: "add", oldNo: null, newNo: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ kind: "del", oldNo: i + 1, newNo: null, text: a[i] });
    i++;
  }
  while (j < n) {
    out.push({ kind: "add", oldNo: null, newNo: j + 1, text: b[j] });
    j++;
  }
  return out;
}

export function formatUnifiedDiff(lines: DiffLine[]): string {
  return lines
    .map((line) => `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "} ${line.text}`)
    .join("\n");
}

/** 纯函数：安全执行正则匹配与替换（防空匹配死循环）。 */
export function runRegexLab(pattern: string, flags: string, sample: string, replaceWith?: string): RegexLabResult {
  if (!pattern) return { ok: true, matches: [], replaced: replaceWith !== undefined ? sample : undefined };
  const safeFlags = Array.from(new Set(flags.replace(/[^gimsu]/g, "").split(""))).join("");
  let re: RegExp;
  try {
    re = new RegExp(pattern, safeFlags);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "正则表达式语法有误", matches: [] };
  }

  const matches: RegexMatchItem[] = [];
  const MAX_MATCHES = 200;
  if (re.global) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(sample)) !== null && matches.length < MAX_MATCHES) {
      matches.push({ index: m.index, value: m[0], groups: m.slice(1).map((g) => g ?? "") });
      if (m[0].length === 0) {
        re.lastIndex += 1;
        if (re.lastIndex > sample.length) break;
      }
    }
  } else {
    const m = re.exec(sample);
    if (m) matches.push({ index: m.index, value: m[0], groups: m.slice(1).map((g) => g ?? "") });
  }

  let replaced: string | undefined;
  if (replaceWith !== undefined) {
    try {
      replaced = sample.replace(new RegExp(pattern, safeFlags), replaceWith);
    } catch {
      replaced = sample;
    }
  }
  return { ok: true, matches, replaced };
}

const BOX = "background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:10px";
const INPUT =
  "padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.22);color:inherit;font:inherit;font-size:12.5px;box-sizing:border-box";
const BTN =
  "padding:6px 11px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";

export const renderDiffLab = () => `
  <div class="os25-difflab" style="display:flex;flex-direction:column;height:100%;padding:14px 16px;gap:12px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <div style="display:flex;gap:6px">
        <button type="button" data-dl-tab="diff" style="${BTN};font-weight:600;background:var(--accent,#6f8cff);color:#fff;border-color:transparent">文本比对 Diff</button>
        <button type="button" data-dl-tab="regex" style="${BTN}">正则实验室 Regex</button>
      </div>
      <span style="font-size:11.5px;opacity:0.65">Guandao OS ${OS_SHORT_VERSION} · 本地计算，不上传任何文本</span>
    </div>

    <div style="flex:1;overflow:auto;display:flex;flex-direction:column;gap:10px">
      <section data-dl-panel="diff" style="display:flex;flex-direction:column;gap:10px;flex:1">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="display:flex;flex-direction:column;gap:5px;font-size:12px">
            <span style="opacity:0.78">原文本（Before）</span>
            <textarea data-dl-before rows="6" placeholder="粘贴修改前文本…" style="${INPUT};width:100%;resize:vertical;font-family:var(--font-mono,monospace);line-height:1.5"></textarea>
          </label>
          <label style="display:flex;flex-direction:column;gap:5px;font-size:12px">
            <span style="opacity:0.78">新文本（After）</span>
            <textarea data-dl-after rows="6" placeholder="粘贴修改后文本…" style="${INPUT};width:100%;resize:vertical;font-family:var(--font-mono,monospace);line-height:1.5"></textarea>
          </label>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div style="display:flex;gap:10px;align-items:center;font-size:12px">
            <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" data-dl-opt="space" /> 忽略空白</label>
            <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" data-dl-opt="case" /> 忽略大小写</label>
            <span data-dl-stats style="font-family:var(--font-mono,monospace);font-size:11.5px;opacity:0.8"></span>
          </div>
          <div style="display:flex;gap:6px">
            <button type="button" data-dl-act="sample" style="${BTN}">填入示例</button>
            <button type="button" data-dl-act="swap" style="${BTN}">左右互换</button>
            <button type="button" data-dl-act="copy-diff" style="${BTN}">复制 Diff</button>
          </div>
        </div>
        <div data-dl-output style="${BOX};flex:1;min-height:140px;overflow:auto;font-family:var(--font-mono,monospace);font-size:12px;line-height:1.55"></div>
      </section>

      <section data-dl-panel="regex" hidden style="display:none;flex-direction:column;gap:10px">
        <div style="display:flex;gap:6px;flex-wrap:wrap" data-dl-presets></div>
        <div style="display:grid;grid-template-columns:1fr 110px;gap:8px">
          <input type="text" data-dl-pattern placeholder="输入正则表达式，如 (\\d{4})-(\\d{2})-(\\d{2})" style="${INPUT};font-family:var(--font-mono,monospace)" />
          <input type="text" data-dl-flags value="g" maxlength="5" placeholder="flags: gim" style="${INPUT};font-family:var(--font-mono,monospace)" />
        </div>
        <textarea data-dl-sample rows="4" placeholder="输入要测试匹配的文本…" style="${INPUT};width:100%;resize:vertical;font-family:var(--font-mono,monospace)"></textarea>
        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center">
          <input type="text" data-dl-replace placeholder="可选：替换为（支持 $1、$2 捕获组）" style="${INPUT};font-family:var(--font-mono,monospace)" />
          <span data-dl-rx-stats style="font-size:12px;opacity:0.82"></span>
        </div>
        <div data-dl-rx-preview style="${BOX};padding:10px 12px;font-family:var(--font-mono,monospace);font-size:12.5px;line-height:1.65;white-space:pre-wrap;word-break:break-word"></div>
        <div data-dl-rx-replaced hidden style="${BOX};padding:10px 12px;font-family:var(--font-mono,monospace);font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div>
        <div data-dl-rx-groups style="display:grid;gap:5px"></div>
      </section>
    </div>
  </div>`;

export const initDiffLab = (win: HTMLElement, ctx: Ctx): (() => void) => {
  const q = <T extends Element>(sel: string) => win.querySelector<T>(sel);
  const tabBtns = Array.from(win.querySelectorAll<HTMLButtonElement>("[data-dl-tab]"));
  const panels = Array.from(win.querySelectorAll<HTMLElement>("[data-dl-panel]"));

  const beforeEl = q<HTMLTextAreaElement>("[data-dl-before]");
  const afterEl = q<HTMLTextAreaElement>("[data-dl-after]");
  const optSpace = q<HTMLInputElement>('[data-dl-opt="space"]');
  const optCase = q<HTMLInputElement>('[data-dl-opt="case"]');
  const statsEl = q<HTMLElement>("[data-dl-stats]");
  const outEl = q<HTMLElement>("[data-dl-output]");

  const presetsEl = q<HTMLElement>("[data-dl-presets]");
  const patternEl = q<HTMLInputElement>("[data-dl-pattern]");
  const flagsEl = q<HTMLInputElement>("[data-dl-flags]");
  const sampleEl = q<HTMLTextAreaElement>("[data-dl-sample]");
  const replaceEl = q<HTMLInputElement>("[data-dl-replace]");
  const rxStatsEl = q<HTMLElement>("[data-dl-rx-stats]");
  const rxPreviewEl = q<HTMLElement>("[data-dl-rx-preview]");
  const rxReplacedEl = q<HTMLElement>("[data-dl-rx-replaced]");
  const rxGroupsEl = q<HTMLElement>("[data-dl-rx-groups]");

  let lastDiff: DiffLine[] = [];

  const switchTab = (tab: string) => {
    for (const btn of tabBtns) {
      const active = btn.dataset.dlTab === tab;
      btn.style.background = active ? "var(--accent,#6f8cff)" : "rgba(255,255,255,0.06)";
      btn.style.color = active ? "#fff" : "inherit";
      btn.style.borderColor = active ? "transparent" : "rgba(255,255,255,0.12)";
      btn.style.fontWeight = active ? "600" : "400";
    }
    for (const panel of panels) {
      const show = panel.dataset.dlPanel === tab;
      panel.hidden = !show;
      panel.style.display = show ? "flex" : "none";
    }
  };

  const paintDiff = () => {
    if (!outEl || !beforeEl || !afterEl) return;
    lastDiff = computeLineDiff(beforeEl.value, afterEl.value, {
      ignoreSpace: Boolean(optSpace?.checked),
      ignoreCase: Boolean(optCase?.checked),
    });
    const added = lastDiff.filter((l) => l.kind === "add").length;
    const removed = lastDiff.filter((l) => l.kind === "del").length;
    const same = lastDiff.length - added - removed;
    if (statsEl) statsEl.textContent = `+${added}  -${removed}  =${same}`;

    outEl.textContent = "";
    if (!lastDiff.length) {
      const empty = document.createElement("div");
      empty.textContent = "在上方输入两段文本即可实时查看行级差异，或点「填入示例」。";
      empty.style.cssText = "padding:18px;opacity:0.55;text-align:center";
      outEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const line of lastDiff) {
      const row = document.createElement("div");
      const bg =
        line.kind === "add"
          ? "rgba(46, 204, 113, 0.14)"
          : line.kind === "del"
            ? "rgba(255, 95, 109, 0.14)"
            : "transparent";
      const color = line.kind === "add" ? "#8cebc0" : line.kind === "del" ? "#ffa3ab" : "inherit";
      row.style.cssText = `display:grid;grid-template-columns:36px 36px 18px 1fr;gap:6px;padding:2px 10px;background:${bg};color:${color};border-bottom:1px solid rgba(255,255,255,0.03)`;

      const c1 = document.createElement("span");
      c1.textContent = line.oldNo ? String(line.oldNo) : "";
      c1.style.cssText = "opacity:0.45;text-align:right;user-select:none";

      const c2 = document.createElement("span");
      c2.textContent = line.newNo ? String(line.newNo) : "";
      c2.style.cssText = "opacity:0.45;text-align:right;user-select:none";

      const sign = document.createElement("span");
      sign.textContent = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
      sign.style.cssText = "font-weight:700;user-select:none";

      const text = document.createElement("span");
      text.textContent = line.text || " ";
      text.style.cssText = "white-space:pre-wrap;word-break:break-all";

      row.append(c1, c2, sign, text);
      frag.appendChild(row);
    }
    outEl.appendChild(frag);
  };

  const paintRegex = () => {
    if (!patternEl || !flagsEl || !sampleEl || !rxPreviewEl || !rxGroupsEl || !rxStatsEl || !rxReplacedEl) return;
    const pat = patternEl.value;
    const fl = flagsEl.value;
    const sample = sampleEl.value;
    const rep = replaceEl?.value ?? "";
    const result = runRegexLab(pat, fl, sample, rep ? rep : undefined);

    rxPreviewEl.textContent = "";
    rxGroupsEl.textContent = "";

    if (!result.ok) {
      rxStatsEl.textContent = `语法错误：${result.error}`;
      rxStatsEl.style.color = "#ff9d9d";
      rxPreviewEl.textContent = sample;
      rxReplacedEl.hidden = true;
      return;
    }

    rxStatsEl.style.color = "inherit";
    rxStatsEl.textContent = pat ? `命中 ${result.matches.length} 处` : "请输入正则";

    let cursor = 0;
    for (const m of result.matches) {
      if (m.index > cursor) rxPreviewEl.appendChild(document.createTextNode(sample.slice(cursor, m.index)));
      const mark = document.createElement("mark");
      mark.textContent = m.value || "∅";
      mark.style.cssText = "background:rgba(111,140,255,0.34);color:#fff;border-radius:4px;padding:0 2px";
      rxPreviewEl.appendChild(mark);
      cursor = m.index + m.value.length;
    }
    if (cursor < sample.length) rxPreviewEl.appendChild(document.createTextNode(sample.slice(cursor)));

    if (rep && result.replaced !== undefined) {
      rxReplacedEl.hidden = false;
      rxReplacedEl.textContent = `替换结果：\n${result.replaced}`;
    } else {
      rxReplacedEl.hidden = true;
    }

    const frag = document.createDocumentFragment();
    result.matches.slice(0, 20).forEach((m, idx) => {
      const row = document.createElement("div");
      row.style.cssText = `${BOX};padding:6px 10px;font-size:11.5px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap`;
      const left = document.createElement("span");
      left.textContent = `#${idx + 1} @${m.index}: ${m.value}`;
      left.style.fontFamily = "var(--font-mono,monospace)";
      row.appendChild(left);
      if (m.groups.length) {
        const right = document.createElement("span");
        right.textContent = m.groups.map((g, gi) => `$${gi + 1}=${g}`).join(" · ");
        right.style.cssText = "opacity:0.72;font-family:var(--font-mono,monospace)";
        row.appendChild(right);
      }
      frag.appendChild(row);
    });
    rxGroupsEl.appendChild(frag);
  };

  if (presetsEl) {
    for (const preset of REGEX_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = preset.name;
      btn.style.cssText = `${BTN};font-size:11px;padding:4px 9px`;
      btn.addEventListener("click", () => {
        if (patternEl) patternEl.value = preset.pattern;
        if (flagsEl) flagsEl.value = preset.flags;
        if (sampleEl) sampleEl.value = preset.sample;
        paintRegex();
      });
      presetsEl.appendChild(btn);
    }
  }

  for (const btn of tabBtns) btn.addEventListener("click", () => switchTab(btn.dataset.dlTab || "diff"));
  beforeEl?.addEventListener("input", paintDiff);
  afterEl?.addEventListener("input", paintDiff);
  optSpace?.addEventListener("change", paintDiff);
  optCase?.addEventListener("change", paintDiff);

  q('[data-dl-act="sample"]')?.addEventListener("click", () => {
    if (beforeEl) beforeEl.value = "const version = '2.4.0';\nconst theme = 'glass';\nconst widgets = 'single';\nconsole.log(version);";
    if (afterEl) afterEl.value = "const version = '2.5.0';\nconst theme = 'glass';\nconst widgets = 'columns-2';\nconst spotlight = 'commands';\nconsole.log(version);";
    paintDiff();
  });
  q('[data-dl-act="swap"]')?.addEventListener("click", () => {
    if (!beforeEl || !afterEl) return;
    [beforeEl.value, afterEl.value] = [afterEl.value, beforeEl.value];
    paintDiff();
  });
  q('[data-dl-act="copy-diff"]')?.addEventListener("click", () => {
    const patch = formatUnifiedDiff(lastDiff);
    if (!patch) {
      ctx.toast("暂无可复制的比对内容");
      return;
    }
    void navigator.clipboard?.writeText(patch).then(() => ctx.toast("已复制 Unified Diff"));
  });

  patternEl?.addEventListener("input", paintRegex);
  flagsEl?.addEventListener("input", paintRegex);
  sampleEl?.addEventListener("input", paintRegex);
  replaceEl?.addEventListener("input", paintRegex);

  // 初始化默认展示
  if (patternEl) patternEl.value = REGEX_PRESETS[4].pattern;
  if (sampleEl) sampleEl.value = REGEX_PRESETS[4].sample;
  paintDiff();
  paintRegex();

  return () => undefined;
};
