/**
 * Guandao OS 2.5 · Password Studio（密码与密钥工坊）
 *
 * 全部基于浏览器原生 `crypto.getRandomValues()`（密码学安全随机源，无取模偏差），
 * 生成记录仅保存在当前窗口内存，绝不写入 localStorage 或上传云端。
 */
import type { Ctx } from "../os14/core";

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";
const SYMBOLS = "!@#$%^&*()-_=+[]{}:;,.?";
const AMBIGUOUS = /[0O1lI|]/g;

const WORDS = [
  "aurora", "breeze", "canyon", "cobalt", "comet", "coral", "cosmos", "crystal",
  "delta", "ember", "falcon", "fjord", "forest", "galaxy", "glacier", "harbor",
  "horizon", "indigo", "island", "jasper", "lagoon", "lantern", "meadow", "meteor",
  "nebula", "oasis", "obsidian", "orbit", "orchid", "pebble", "phoenix", "prism",
  "pulse", "quartz", "ripple", "saffron", "sailor", "saturn", "shadow", "signal",
  "silver", "solstice", "spark", "summit", "timber", "velvet", "voyage", "zephyr",
];

/** 无偏随机整数 [0, max) */
function randomInt(max: number): number {
  if (max <= 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export interface PasswordOptions {
  length: number;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export function generatePassword(opts: PasswordOptions): string {
  const len = Math.min(64, Math.max(8, Math.round(opts.length || 16)));
  const clean = (s: string) => (opts.excludeAmbiguous ? s.replace(AMBIGUOUS, "") : s);
  const groups: string[] = [];
  if (opts.upper) groups.push(clean(UPPER));
  if (opts.lower) groups.push(clean(LOWER));
  if (opts.digits) groups.push(clean(DIGITS));
  if (opts.symbols) groups.push(clean(SYMBOLS));
  if (!groups.length) groups.push(clean(LOWER), clean(DIGITS));

  const pool = groups.join("");
  const chars: string[] = [];
  for (const g of groups) {
    if (g.length) chars.push(g[randomInt(g.length)]);
  }
  while (chars.length < len) {
    chars.push(pool[randomInt(pool.length)]);
  }
  // Fisher-Yates 洗牌
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function generatePassphrase(wordCount = 4, sep = "-", addNumber = true): string {
  const count = Math.min(8, Math.max(3, Math.round(wordCount)));
  const picked: string[] = [];
  for (let i = 0; i < count; i++) {
    const w = WORDS[randomInt(WORDS.length)];
    picked.push(w[0].toUpperCase() + w.slice(1));
  }
  if (addNumber) picked.push(String(10 + randomInt(90)));
  return picked.join(sep);
}

export function generateSecretKey(kind: "hex256" | "base64url" | "apikey" | "uuid"): string {
  if (kind === "uuid") return crypto.randomUUID();
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  if (kind === "hex256") {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return kind === "apikey" ? `gd_live_${b64.slice(0, 36)}` : b64;
}

export function estimateEntropyBits(password: string): {
  bits: number;
  level: "weak" | "fair" | "strong" | "excellent";
  label: string;
  color: string;
} {
  if (!password) return { bits: 0, level: "weak", label: "空密码", color: "#ff7675" };
  let charset = 0;
  if (/[a-z]/.test(password)) charset += 26;
  if (/[A-Z]/.test(password)) charset += 26;
  if (/\d/.test(password)) charset += 10;
  if (/[^A-Za-z0-9]/.test(password)) charset += 32;
  const bits = Math.round(password.length * Math.log2(Math.max(charset, 2)));
  if (bits < 45) return { bits, level: "weak", label: "较弱", color: "#ff7675" };
  if (bits < 68) return { bits, level: "fair", label: "一般", color: "#fdcb6e" };
  if (bits < 95) return { bits, level: "strong", label: "强", color: "#55efc4" };
  return { bits, level: "excellent", label: "极强", color: "#6f8cff" };
}

const BOX = "background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:10px";
const BTN =
  "padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";

export const renderPasswordStudio = () => `
  <div class="os25-passgen" style="display:flex;flex-direction:column;height:100%;padding:14px 16px;gap:12px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button type="button" data-pg-mode="random" style="${BTN};font-weight:600;background:var(--accent,#6f8cff);color:#fff;border-color:transparent">随机强密码</button>
      <button type="button" data-pg-mode="phrase" style="${BTN}">易记词组</button>
      <button type="button" data-pg-mode="secret" style="${BTN}">开发者密钥</button>
    </div>

    <div style="${BOX};padding:14px;display:flex;flex-direction:column;gap:10px">
      <div style="display:flex;align-items:center;gap:8px">
        <code data-pg-output style="flex:1;font-family:var(--font-mono,monospace);font-size:15px;font-weight:600;word-break:break-all;letter-spacing:0.03em"></code>
        <button type="button" data-pg-act="copy" style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent">复制</button>
        <button type="button" data-pg-act="regen" style="${BTN}">换一个</button>
      </div>
      <div style="display:flex;align-items:center;gap:10px;font-size:11.5px">
        <div style="flex:1;height:6px;border-radius:999px;background:rgba(255,255,255,0.1);overflow:hidden">
          <div data-pg-bar style="height:100%;width:0%;border-radius:999px;transition:width 0.2s ease,background 0.2s ease"></div>
        </div>
        <span data-pg-strength style="font-family:var(--font-mono,monospace);white-space:nowrap"></span>
      </div>
    </div>

    <div style="flex:1;overflow:auto;display:flex;flex-direction:column;gap:10px">
      <section data-pg-panel="random" style="${BOX};padding:12px 14px;display:grid;gap:10px">
        <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px">
          <span>密码长度：<b data-pg-len-val>18</b> 位</span>
          <input type="range" data-pg-len min="8" max="64" value="18" style="width:180px" />
        </label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-pg-opt="upper" checked /> 大写字母 (A-Z)</label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-pg-opt="lower" checked /> 小写字母 (a-z)</label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-pg-opt="digits" checked /> 数字 (0-9)</label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-pg-opt="symbols" checked /> 特殊符号 (!@#$)</label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;grid-column:1 / -1"><input type="checkbox" data-pg-opt="ambig" checked /> 排除易混淆字符（0 / O / 1 / l / I）</label>
        </div>
      </section>

      <section data-pg-panel="phrase" hidden style="${BOX};padding:12px 14px;display:none;gap:10px">
        <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px">
          <span>词组数量：<b data-pg-words-val>4</b> 个词</span>
          <input type="range" data-pg-words min="3" max="8" value="4" style="width:180px" />
        </label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-pg-num checked /> 末尾附加随机两位数字</label>
          <select data-pg-sep style="padding:5px 8px;border-radius:7px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.24);color:inherit;font:inherit">
            <option value="-">连字符 (-)</option>
            <option value=".">点号 (.)</option>
            <option value="_">下划线 (_)</option>
          </select>
        </div>
      </section>

      <section data-pg-panel="secret" hidden style="${BOX};padding:12px 14px;display:none;gap:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" data-pg-secret="apikey" style="${BTN}">API Key (gd_live_...)</button>
          <button type="button" data-pg-secret="base64url" style="${BTN}">JWT / Base64URL (256-bit)</button>
          <button type="button" data-pg-secret="hex256" style="${BTN}">Hex 密钥 (64 位)</button>
          <button type="button" data-pg-secret="uuid" style="${BTN}">UUID v4</button>
        </div>
      </section>

      <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;opacity:0.7">
        <span>本次会话历史（关闭窗口即销毁，不落盘）</span>
        <button type="button" data-pg-act="clear-hist" style="${BTN};font-size:11px;padding:3px 8px">清空</button>
      </div>
      <div data-pg-history style="display:grid;gap:6px"></div>
    </div>
  </div>`;

export const initPasswordStudio = (win: HTMLElement, ctx: Ctx): (() => void) => {
  const q = <T extends Element>(sel: string) => win.querySelector<T>(sel);
  const modeBtns = Array.from(win.querySelectorAll<HTMLButtonElement>("[data-pg-mode]"));
  const panels = Array.from(win.querySelectorAll<HTMLElement>("[data-pg-panel]"));
  const outputEl = q<HTMLElement>("[data-pg-output]");
  const barEl = q<HTMLElement>("[data-pg-bar]");
  const strengthEl = q<HTMLElement>("[data-pg-strength]");
  const histEl = q<HTMLElement>("[data-pg-history]");

  const lenInput = q<HTMLInputElement>("[data-pg-len]");
  const lenVal = q<HTMLElement>("[data-pg-len-val]");
  const wordsInput = q<HTMLInputElement>("[data-pg-words]");
  const wordsVal = q<HTMLElement>("[data-pg-words-val]");
  const sepSel = q<HTMLSelectElement>("[data-pg-sep]");
  const numCheck = q<HTMLInputElement>("[data-pg-num]");

  let mode: "random" | "phrase" | "secret" = "random";
  let secretKind: "hex256" | "base64url" | "apikey" | "uuid" = "apikey";
  let current = "";
  const history: string[] = [];

  const copy = (text: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => ctx.toast("已复制到剪贴板"));
  };

  const paintHistory = () => {
    if (!histEl) return;
    histEl.textContent = "";
    for (const item of history.slice(0, 6)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.cssText = `${BOX};width:100%;padding:7px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;color:inherit;font:inherit;cursor:pointer;text-align:left`;
      const code = document.createElement("span");
      code.textContent = item;
      code.style.cssText = "font-family:var(--font-mono,monospace);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
      const tag = document.createElement("span");
      tag.textContent = "复制";
      tag.style.cssText = "font-size:11px;opacity:0.6;flex:none";
      btn.append(code, tag);
      btn.addEventListener("click", () => copy(item));
      histEl.appendChild(btn);
    }
  };

  const generate = () => {
    if (mode === "random") {
      current = generatePassword({
        length: Number(lenInput?.value || 18),
        upper: Boolean(q<HTMLInputElement>('[data-pg-opt="upper"]')?.checked),
        lower: Boolean(q<HTMLInputElement>('[data-pg-opt="lower"]')?.checked),
        digits: Boolean(q<HTMLInputElement>('[data-pg-opt="digits"]')?.checked),
        symbols: Boolean(q<HTMLInputElement>('[data-pg-opt="symbols"]')?.checked),
        excludeAmbiguous: Boolean(q<HTMLInputElement>('[data-pg-opt="ambig"]')?.checked),
      });
    } else if (mode === "phrase") {
      current = generatePassphrase(Number(wordsInput?.value || 4), sepSel?.value || "-", Boolean(numCheck?.checked));
    } else {
      current = generateSecretKey(secretKind);
    }

    if (outputEl) outputEl.textContent = current;
    const est = estimateEntropyBits(current);
    if (barEl) {
      barEl.style.width = `${Math.min(100, Math.max(12, Math.round((est.bits / 128) * 100)))}%`;
      barEl.style.background = est.color;
    }
    if (strengthEl) {
      strengthEl.textContent = `${est.label} · ${est.bits} bits`;
      strengthEl.style.color = est.color;
    }

    history.unshift(current);
    if (history.length > 8) history.pop();
    paintHistory();
  };

  const switchMode = (next: "random" | "phrase" | "secret") => {
    mode = next;
    for (const btn of modeBtns) {
      const active = btn.dataset.pgMode === next;
      btn.style.background = active ? "var(--accent,#6f8cff)" : "rgba(255,255,255,0.06)";
      btn.style.color = active ? "#fff" : "inherit";
      btn.style.borderColor = active ? "transparent" : "rgba(255,255,255,0.12)";
      btn.style.fontWeight = active ? "600" : "400";
    }
    for (const panel of panels) {
      const show = panel.dataset.pgPanel === next;
      panel.hidden = !show;
      panel.style.display = show ? "grid" : "none";
    }
    generate();
  };

  for (const btn of modeBtns) {
    btn.addEventListener("click", () => switchMode((btn.dataset.pgMode as "random" | "phrase" | "secret") || "random"));
  }
  lenInput?.addEventListener("input", () => {
    if (lenVal) lenVal.textContent = lenInput.value;
    generate();
  });
  wordsInput?.addEventListener("input", () => {
    if (wordsVal) wordsVal.textContent = wordsInput.value;
    generate();
  });
  sepSel?.addEventListener("change", generate);
  numCheck?.addEventListener("change", generate);
  win.querySelectorAll<HTMLInputElement>("[data-pg-opt]").forEach((el) => el.addEventListener("change", generate));
  win.querySelectorAll<HTMLButtonElement>("[data-pg-secret]").forEach((btn) => {
    btn.addEventListener("click", () => {
      secretKind = (btn.dataset.pgSecret as typeof secretKind) || "apikey";
      generate();
    });
  });

  q('[data-pg-act="copy"]')?.addEventListener("click", () => copy(current));
  q('[data-pg-act="regen"]')?.addEventListener("click", generate);
  q('[data-pg-act="clear-hist"]')?.addEventListener("click", () => {
    history.length = 0;
    paintHistory();
  });

  generate();
  return () => undefined;
};
