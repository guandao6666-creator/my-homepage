/**
 * Guandao OS 1.7 · 极光本地加密与 2FA 保险箱（Aurora Crypto & 2FA Vault）
 *
 * 100% 离线 WebCrypto + 纯 DOM API 构建，零 innerHTML / 零上传云端：
 * - Tab 1：离线 2FA / TOTP 动态口令验证器（支持 Base32 与 otpauth:// 导入，每秒倒计时）
 * - Tab 2：AES-256-GCM + PBKDF2 文本端到端加解密（GDENC1 便携格式，支持存 Notes）
 * - Tab 3：文件 & 文本 SHA-256 / SHA-384 / SHA-512 校验和计算与官方哈希一键比对
 * - Tab 4：JWT 离线解码、有效期诊断与 HS256/HS384/HS512 签名验证
 */

import { ls, type Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  base32Decode,
  compareChecksum,
  computeBytesHash,
  decodeJwt,
  decryptTextArmor,
  encryptTextArmor,
  generateTotp,
  parseOtpAuthUri,
  verifyJwtHmac,
  type DigestAlgorithm,
  type TotpAlgorithm,
} from "./crypto-engine";

interface TotpAccount {
  id: string;
  issuer: string;
  label: string;
  secret: string;
  digits: 6 | 8;
  period: number;
  algorithm: TotpAlgorithm;
}

const TOTP_STORAGE_KEY = "guandao.os36.totp.v1";

const DEMO_TOTP_ACCOUNTS: TotpAccount[] = [
  {
    id: "demo-rfc",
    issuer: "演示账号（可随时删除）",
    label: "RFC 6238 Demo",
    secret: "JBSWY3DPEHPK3PXP",
    digits: 6,
    period: 30,
    algorithm: "SHA-1",
  },
];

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

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function formatCode(code: string): string {
  const half = Math.floor(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}

export const renderVaultBoxStudio = () =>
  `<div class="os36-vaultbox-root" data-os36-vaultbox style="height:100%;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"></div>`;

export function initVaultBoxStudio(win: HTMLElement, ctx: Ctx): () => void {
  const root = win.querySelector<HTMLElement>("[data-os36-vaultbox]");
  if (!root) return () => undefined;
  root.replaceChildren();

  type TabId = "totp" | "aes" | "hash" | "jwt";
  let activeTab: TabId = "totp";

  const stored = ls.get<TotpAccount[] | null>(TOTP_STORAGE_KEY, null);
  let accounts: TotpAccount[] = Array.isArray(stored) ? stored : [...DEMO_TOTP_ACCOUNTS];
  const persistAccounts = () => ls.set(TOTP_STORAGE_KEY, accounts);

  const btnStyle =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:11.5px;cursor:pointer;";
  const primaryBtn =
    "padding:6px 12px;border-radius:8px;border:0;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#fff;font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;";
  const inputStyle =
    "width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.38);color:inherit;font-family:var(--font-mono,monospace);font-size:12px;outline:none;";

  const header = h("div");
  header.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;background:rgba(15,23,42,.24);";

  const tabBar = h("div");
  tabBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  const tabDefs: Array<{ id: TabId; label: string }> = [
    { id: "totp", label: "🔑 2FA 动态口令" },
    { id: "aes", label: "🔐 AES-256 加密" },
    { id: "hash", label: "🧾 文件哈希校验" },
    { id: "jwt", label: "🪪 JWT 解析与验签" },
  ];
  const tabBtns = new Map<TabId, HTMLButtonElement>();
  for (const t of tabDefs) {
    const b = h("button", { type: "button" }, t.label);
    b.style.cssText = btnStyle;
    b.addEventListener("click", () => {
      activeTab = t.id;
      syncTabs();
      renderBody();
    });
    tabBtns.set(t.id, b);
    tabBar.append(b);
  }
  const privacyPill = h("span", undefined, "🛡️ 100% 本地 WebCrypto · 绝不上传网络");
  privacyPill.style.cssText =
    "font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,.18);opacity:.9;";
  header.append(tabBar, privacyPill);

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;";
  root.append(header, body);

  let tickTimer: number | null = null;
  let totpDomRefs: Array<{
    acc: TotpAccount;
    codeEl: HTMLElement;
    secEl: HTMLElement;
    barEl: HTMLElement;
    currentCode: string;
  }> = [];

  function stopTotpTimer() {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
    totpDomRefs = [];
  }

  async function refreshTotpCodes() {
    const now = Date.now();
    for (const ref of totpDomRefs) {
      try {
        const r = await generateTotp({
          secret: ref.acc.secret,
          digits: ref.acc.digits,
          period: ref.acc.period,
          algorithm: ref.acc.algorithm,
          timestampMs: now,
        });
        ref.currentCode = r.code;
        ref.codeEl.textContent = formatCode(r.code);
        ref.secEl.textContent = `${r.remainingSec}s`;
        ref.barEl.style.width = `${Math.round((r.remainingSec / r.period) * 100)}%`;
        ref.barEl.style.background = r.remainingSec <= 5 ? "#f87171" : "#38bdf8";
      } catch {
        ref.codeEl.textContent = "INVALID";
      }
    }
  }

  function syncTabs() {
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(56,189,248,.28)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.15)";
      b.style.fontWeight = on ? "600" : "400";
    }
  }

  function renderTotpTab() {
    stopTotpTimer();
    const listWrap = h("div");
    listWrap.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px;";

    if (!accounts.length) {
      const empty = h("div", undefined, "尚未添加任何 2FA 密钥，可在下方填入 Base32 密钥或粘贴 otpauth:// 链接。");
      empty.style.cssText = "font-size:12px;opacity:.75;padding:10px 0;";
      listWrap.append(empty);
    }

    for (const acc of accounts) {
      const card = h("div");
      card.style.cssText =
        "padding:12px 14px;border-radius:14px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:8px;";

      const top = h("div");
      top.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;";
      const nameBox = h("div");
      const issuer = h("strong", undefined, acc.issuer);
      issuer.style.cssText = "font-size:13px;display:block;";
      const lbl = h("span", undefined, acc.label);
      lbl.style.cssText = "font-size:11px;opacity:.72;";
      nameBox.append(issuer, lbl);
      const rmBtn = h("button", { type: "button", title: "移除此条目" }, "✕");
      rmBtn.style.cssText =
        "border:0;background:transparent;color:inherit;opacity:.6;cursor:pointer;font-size:13px;padding:2px 6px;";
      rmBtn.addEventListener("click", () => {
        accounts = accounts.filter((a) => a.id !== acc.id);
        persistAccounts();
        renderBody();
      });
      top.append(nameBox, rmBtn);

      const codeRow = h("div");
      codeRow.style.cssText = "display:flex;align-items:baseline;justify-content:space-between;gap:8px;";
      const codeEl = h("button", { type: "button", title: "点击复制验证码" }, "------");
      codeEl.style.cssText =
        "border:0;background:transparent;color:#7dd3fc;font-family:var(--font-mono,monospace);font-size:26px;font-weight:700;letter-spacing:2px;cursor:pointer;padding:0;";
      const secEl = h("span", undefined, "30s");
      secEl.style.cssText = "font-size:12px;font-family:var(--font-mono,monospace);opacity:.78;";
      codeRow.append(codeEl, secEl);

      const barTrack = h("div");
      barTrack.style.cssText = "height:4px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;";
      const barEl = h("div");
      barEl.style.cssText = "height:100%;width:100%;background:#38bdf8;transition:width .35s linear;";
      barTrack.append(barEl);

      const ref = { acc, codeEl, secEl, barEl, currentCode: "" };
      codeEl.addEventListener("click", async () => {
        if (ref.currentCode && (await copyText(ref.currentCode))) {
          ctx.toast(`已复制 ${acc.issuer} 验证码 ${ref.currentCode}`);
        }
      });
      totpDomRefs.push(ref);

      card.append(top, codeRow, barTrack);
      listWrap.append(card);
    }

    /* 添加新 2FA 表单 */
    const addBox = h("div");
    addBox.style.cssText =
      "padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:8px;";
    addBox.append(h("strong", undefined, "＋ 添加本地 2FA 令牌（仅保存在当前浏览器）"));

    const uriInput = h("input", {
      type: "text",
      placeholder: "快捷导入：直接粘贴 otpauth://totp/... 链接，或填写下方 Base32 密钥",
    });
    uriInput.style.cssText = inputStyle;

    const grid = h("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;";
    const issuerIn = h("input", { type: "text", placeholder: "服务商（如 GitHub / Cloudflare）" });
    const labelIn = h("input", { type: "text", placeholder: "账号标识（如 me@example.com）" });
    const secretIn = h("input", { type: "text", placeholder: "Base32 密钥（如 JBSWY3DPEHPK3PXP）" });
    issuerIn.style.cssText = inputStyle;
    labelIn.style.cssText = inputStyle;
    secretIn.style.cssText = inputStyle;
    grid.append(issuerIn, labelIn, secretIn);

    const addBtn = h("button", { type: "button" }, "保存并开始生成口令");
    addBtn.style.cssText = `${primaryBtn}align-self:flex-start;`;
    addBtn.addEventListener("click", () => {
      const uriVal = uriInput.value.trim();
      if (uriVal) {
        const parsed = parseOtpAuthUri(uriVal);
        if (!parsed) {
          ctx.toast("otpauth:// 链接格式无效或缺少合法 Base32 secret");
          return;
        }
        accounts.push({ id: `totp-${Date.now()}`, ...parsed });
        persistAccounts();
        ctx.toast(`已导入 ${parsed.issuer} 2FA 令牌`);
        renderBody();
        return;
      }
      const sec = secretIn.value.trim().toUpperCase().replace(/\s+/g, "");
      if (!sec) {
        ctx.toast("请输入 Base32 密钥或 otpauth:// 链接");
        return;
      }
      try {
        base32Decode(sec);
      } catch (err) {
        ctx.toast(err instanceof Error ? err.message : "Base32 密钥格式有误");
        return;
      }
      accounts.push({
        id: `totp-${Date.now()}`,
        issuer: issuerIn.value.trim() || "自定义账号",
        label: labelIn.value.trim() || "TOTP",
        secret: sec,
        digits: 6,
        period: 30,
        algorithm: "SHA-1",
      });
      persistAccounts();
      ctx.toast("已添加本地 2FA 令牌");
      renderBody();
    });

    addBox.append(uriInput, grid, addBtn);
    body.append(listWrap, addBox);

    void refreshTotpCodes();
    tickTimer = window.setInterval(() => void refreshTotpCodes(), 1000);
  }

  function renderAesTab() {
    stopTotpTimer();
    const info = h(
      "div",
      undefined,
      "算法：AES-256-GCM + PBKDF2-HMAC-SHA256（210,000 次迭代 + 16B 随机盐 + 12B 随机 IV）。适合加密个人 API Key、恢复码或敏感备忘后再备份。",
    );
    info.style.cssText = "font-size:11.5px;opacity:.8;padding:8px 10px;border-radius:10px;background:rgba(56,189,248,.12);";

    const passInput = h("input", { type: "password", placeholder: "输入加密 / 解密口令（不会被保存）" });
    passInput.style.cssText = inputStyle;

    const srcArea = h("textarea", {
      rows: "5",
      placeholder: "输入明文（加密）或粘贴 GDENC1.xxxx 密文（解密）…",
    });
    srcArea.style.cssText = `${inputStyle}resize:vertical;`;

    const actRow = h("div");
    actRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const encBtn = h("button", { type: "button" }, "🔒 加密为 GDENC1");
    encBtn.style.cssText = primaryBtn;
    const decBtn = h("button", { type: "button" }, "🔓 解密还原明文");
    decBtn.style.cssText = btnStyle;
    const copyOutBtn = h("button", { type: "button" }, "📋 复制结果");
    copyOutBtn.style.cssText = btnStyle;
    const saveEncBtn = h("button", { type: "button" }, "📝 密文存 Notes");
    saveEncBtn.style.cssText = btnStyle;
    const status = h("span");
    status.style.cssText = "font-size:11.5px;opacity:.82;";
    actRow.append(encBtn, decBtn, copyOutBtn, saveEncBtn, status);

    const outArea = h("textarea", { rows: "5", readonly: "true", placeholder: "加解密结果将显示在此处…" });
    outArea.style.cssText = `${inputStyle}resize:vertical;`;

    encBtn.addEventListener("click", async () => {
      if (!srcArea.value) { ctx.toast("请输入需要加密的内容"); return; }
      if (!passInput.value) { ctx.toast("请设置加密口令"); return; }
      status.textContent = "正在派生密钥并加密…";
      try {
        outArea.value = await encryptTextArmor(srcArea.value, passInput.value);
        status.textContent = "✓ AES-256-GCM 加密完成";
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : "加密失败";
      }
    });

    decBtn.addEventListener("click", async () => {
      if (!srcArea.value.trim()) { ctx.toast("请粘贴 GDENC1 密文"); return; }
      if (!passInput.value) { ctx.toast("请输入解密口令"); return; }
      status.textContent = "正在校验认证标签并解密…";
      try {
        outArea.value = await decryptTextArmor(srcArea.value.trim(), passInput.value);
        status.textContent = "✓ 解密并验签成功";
      } catch (err) {
        outArea.value = "";
        status.textContent = err instanceof Error ? err.message : "解密失败";
      }
    });

    copyOutBtn.addEventListener("click", async () => {
      if (!outArea.value) return;
      if (await copyText(outArea.value)) ctx.toast("已复制结果");
    });

    saveEncBtn.addEventListener("click", () => {
      if (!outArea.value.startsWith("GDENC1.")) {
        ctx.toast("请先生成 GDENC1 密文，避免误把明文存入笔记");
        return;
      }
      saveMarkdownToNotes({
        title: `加密备忘 (${new Date().toLocaleDateString("zh-CN")})`,
        body: `使用「极光本地加密与 2FA 保险箱」AES-256-GCM 加密：\n\n\`\`\`text\n${outArea.value}\n\`\`\``,
        tags: ["加密备忘", "安全"],
      });
      ctx.toast("已将密文存入 Guandao Notes 收集箱");
    });

    body.append(info, passInput, srcArea, actRow, outArea);
  }

  function renderHashTab() {
    stopTotpTimer();
    let algo: DigestAlgorithm = "SHA-256";
    let lastHash = "";

    const topRow = h("div");
    topRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const algBtns = new Map<DigestAlgorithm, HTMLButtonElement>();
    const syncAlg = () => {
      for (const [id, b] of algBtns) {
        const on = id === algo;
        b.style.background = on ? "rgba(56,189,248,.28)" : "rgba(255,255,255,.06)";
        b.style.borderColor = on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.15)";
      }
    };
    for (const a of ["SHA-256", "SHA-384", "SHA-512"] as const) {
      const b = h("button", { type: "button" }, a);
      b.style.cssText = btnStyle;
      b.addEventListener("click", () => {
        algo = a;
        syncAlg();
        if (textIn.value) void runTextHash();
      });
      algBtns.set(a, b);
      topRow.append(b);
    }
    syncAlg();

    const fileInput = h("input", { type: "file" });
    fileInput.style.display = "none";
    const pickFileBtn = h("button", { type: "button" }, "📂 选择本地文件计算校验和");
    pickFileBtn.style.cssText = primaryBtn;
    pickFileBtn.addEventListener("click", () => fileInput.click());
    topRow.append(pickFileBtn, fileInput);

    const dropZone = h("div", undefined, "拖放任意本地安装包、备份包或镜像文件到此处（纯本机内存计算，不上传）");
    dropZone.style.cssText =
      "padding:18px;border-radius:12px;border:1.5px dashed rgba(148,163,184,.4);background:rgba(15,23,42,.25);text-align:center;font-size:12px;opacity:.85;";

    const textIn = h("textarea", { rows: "3", placeholder: "或者直接在此输入文本即时计算哈希…" });
    textIn.style.cssText = `${inputStyle}resize:vertical;`;

    const resultOut = h("input", { type: "text", readonly: "true", placeholder: "计算出的十六进制摘要将显示在此处…" });
    resultOut.style.cssText = inputStyle;

    const expectIn = h("input", { type: "text", placeholder: "粘贴官方公布的校验和进行自动比对（大小写与空格自动忽略）" });
    expectIn.style.cssText = inputStyle;

    const matchBadge = h("div");
    matchBadge.style.cssText = "font-size:12px;font-weight:600;min-height:20px;";

    const updateMatch = () => {
      if (!lastHash || !expectIn.value.trim()) {
        matchBadge.textContent = "";
        return;
      }
      const cmp = compareChecksum(lastHash, expectIn.value);
      matchBadge.textContent = cmp.match
        ? "✅ 校验和完全一致（文件完整无篡改）"
        : "❌ 校验和不匹配！请检查算法或重新下载文件";
      matchBadge.style.color = cmp.match ? "#34d399" : "#f87171";
    };

    const runFileHash = async (file: File) => {
      dropZone.textContent = `正在计算 ${file.name}（${(file.size / 1024).toFixed(1)} KB）的 ${algo}…`;
      const buf = new Uint8Array(await file.arrayBuffer());
      lastHash = await computeBytesHash(buf, algo);
      resultOut.value = lastHash;
      dropZone.textContent = `✓ 已完成：${file.name}（${algo}）`;
      updateMatch();
    };

    const runTextHash = async () => {
      lastHash = await computeBytesHash(new TextEncoder().encode(textIn.value), algo);
      resultOut.value = lastHash;
      updateMatch();
    };

    fileInput.addEventListener("change", () => {
      const f = fileInput.files?.[0];
      fileInput.value = "";
      if (f) void runFileHash(f);
    });
    dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.style.borderColor = "#38bdf8"; });
    dropZone.addEventListener("dragleave", () => { dropZone.style.borderColor = "rgba(148,163,184,.4)"; });
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.style.borderColor = "rgba(148,163,184,.4)";
      const f = e.dataTransfer?.files?.[0];
      if (f) void runFileHash(f);
    });
    textIn.addEventListener("input", () => void runTextHash());
    expectIn.addEventListener("input", updateMatch);

    const cpBtn = h("button", { type: "button" }, "📋 复制哈希值");
    cpBtn.style.cssText = `${btnStyle}align-self:flex-start;`;
    cpBtn.addEventListener("click", async () => {
      if (lastHash && (await copyText(lastHash))) ctx.toast("已复制哈希摘要");
    });

    body.append(topRow, dropZone, textIn, resultOut, cpBtn, expectIn, matchBadge);
  }

  function renderJwtTab() {
    stopTotpTimer();
    const jwtArea = h("textarea", {
      rows: "4",
      placeholder: "粘贴 JWT Token（eyJhbGciOi...），纯本机离线解析与验签…",
    });
    jwtArea.style.cssText = `${inputStyle}resize:vertical;`;

    const secretRow = h("div");
    secretRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
    const secretIn = h("input", { type: "password", placeholder: "可选：输入 HS256 / HS384 / HS512 密钥进行离线验签" });
    secretIn.style.cssText = `${inputStyle}flex:1 1 220px;`;
    const verifyBtn = h("button", { type: "button" }, "验证 HMAC 签名");
    verifyBtn.style.cssText = primaryBtn;
    secretRow.append(secretIn, verifyBtn);

    const statusLine = h("div");
    statusLine.style.cssText = "font-size:12px;font-weight:600;min-height:18px;";

    const grid = h("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;";
    const hdrPre = h("pre", undefined, "// Header");
    const payPre = h("pre", undefined, "// Payload");
    const preCss =
      "margin:0;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,.5);border:1px solid rgba(255,255,255,.12);font-family:var(--font-mono,monospace);font-size:11.5px;line-height:1.5;overflow:auto;max-height:240px;";
    hdrPre.style.cssText = preCss;
    payPre.style.cssText = preCss;
    grid.append(hdrPre, payPre);

    const inspect = () => {
      const raw = jwtArea.value.trim();
      if (!raw) {
        hdrPre.textContent = "// Header";
        payPre.textContent = "// Payload";
        statusLine.textContent = "";
        return;
      }
      try {
        const d = decodeJwt(raw);
        hdrPre.textContent = JSON.stringify(d.header, null, 2);
        payPre.textContent = JSON.stringify(d.payload, null, 2);
        const stateText =
          d.status === "expired"
            ? `⚠️ 已过期（exp: ${d.expText}）`
            : d.status === "valid-window"
              ? `✅ 有效期内（exp: ${d.expText}）`
              : d.status === "not-yet-valid"
                ? `⏳ 尚未生效`
                : "ℹ️ 无 exp 过期声明";
        statusLine.textContent = `算法：${d.alg} · ${stateText}${d.iatText ? ` · 签发：${d.iatText}` : ""}`;
        statusLine.style.color = d.status === "expired" ? "#f87171" : "#34d399";
      } catch (err) {
        statusLine.textContent = err instanceof Error ? err.message : "JWT 解析失败";
        statusLine.style.color = "#f87171";
      }
    };

    jwtArea.addEventListener("input", inspect);
    verifyBtn.addEventListener("click", async () => {
      try {
        const res = await verifyJwtHmac(jwtArea.value.trim(), secretIn.value);
        statusLine.textContent = res.reason;
        statusLine.style.color = res.ok ? "#34d399" : "#f87171";
      } catch (err) {
        statusLine.textContent = err instanceof Error ? err.message : "验签失败";
        statusLine.style.color = "#f87171";
      }
    });

    body.append(jwtArea, secretRow, statusLine, grid);
  }

  function renderBody() {
    body.replaceChildren();
    if (activeTab === "totp") renderTotpTab();
    else if (activeTab === "aes") renderAesTab();
    else if (activeTab === "hash") renderHashTab();
    else renderJwtTab();
  }

  syncTabs();
  renderBody();

  return () => {
    stopTotpTimer();
  };
}
