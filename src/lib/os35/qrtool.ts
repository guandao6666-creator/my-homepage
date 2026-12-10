/**
 * Guandao OS 1.6 · 离线二维码与文本工坊（Aurora QR & Text Studio）
 *
 * 100% 纯 DOM + HiDPI Canvas + 零外部依赖：
 * - Tab 1：纯离线标准二维码生成（URL/文本、Wi-Fi 一键连网、vCard 电子名片、邮件快捷码），
 *          支持 4 档纠错等级、自定义配色与圆点风格，一键导出独立 SVG 与 2x 高清 PNG
 * - Tab 2：高频文本清洗与排版台（盘古中英文加空格、行去重、排序、去空行、前后缀批量添加、
 *          5 种代码命名风格互转、一键提取全文 URL / 邮箱 / 数字，支持多步撤销）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import {
  buildVCardPayload,
  buildWifiPayload,
  generateQrCode,
  qrToSvg,
  type QrEccLevel,
} from "./qr-engine";

/* ============================================================
   纯函数文本工具（可独立单测）
   ============================================================ */

/** 盘古之白：自动在中文字符与拉丁字母/数字间补齐空格 */
export function panguSpacing(text: string): string {
  return text
    .replace(/([\u4e00-\u9fa5])([A-Za-z0-9@#￥$%])/g, "$1 $2")
    .replace(/([A-Za-z0-9%])([\u4e00-\u9fa5])/g, "$1 $2");
}

export function dedupeLines(text: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out.join("\n");
}

export function convertNamingCase(
  input: string,
  target: "camel" | "pascal" | "snake" | "kebab" | "constant",
): string {
  const splitWords = (line: string): string[] =>
    line
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_\-\s./]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.toLowerCase());

  return input
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const words = splitWords(line);
      if (!words.length) return "";
      if (target === "snake") return words.join("_");
      if (target === "kebab") return words.join("-");
      if (target === "constant") return words.join("_").toUpperCase();
      if (target === "pascal") return words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
      return words[0] + words.slice(1).map((w) => w[0].toUpperCase() + w.slice(1)).join("");
    })
    .join("\n");
}

export function extractEntities(text: string, kind: "url" | "email" | "number"): string[] {
  const regex =
    kind === "url"
      ? /https?:\/\/[^\s"'<>()[\]]+/gi
      : kind === "email"
        ? /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
        : /-?\d+(?:\.\d+)?/g;
  const matches = text.match(regex) || [];
  return Array.from(new Set(matches));
}

export function computeTextStats(text: string) {
  const chars = text.length;
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = (text.match(/[A-Za-z0-9_'-]+/g) || []).length;
  const lines = text ? text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0).length : 0;
  const bytes = new TextEncoder().encode(text).length;
  const readMins = Math.max(1, Math.ceil((cjk + words) / 280));
  return { chars, cjk, words, lines, bytes, readMins };
}

function el<K extends keyof HTMLElementTagNameMap>(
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

/* ============================================================
   桌面应用挂载（100% 纯 DOM）
   ============================================================ */

export function mountQrTextApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  let activeTab: "qr" | "text" = "qr";

  const wrap = el("div", { class: "os35-qrtool" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;height:100%;background:linear-gradient(155deg,rgba(15,23,42,.94),rgba(17,24,39,.9));color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;";

  const header = el("div");
  header.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,.2);background:rgba(2,6,23,.48);";
  const hTitle = el("strong", undefined, "⚡ 离线二维码与文本工坊");
  hTitle.style.cssText = "font-size:14px;";

  const tabBar = el("div");
  tabBar.style.cssText = "display:inline-flex;gap:6px;";
  const body = el("div");
  body.style.cssText = "flex:1;overflow:auto;padding:14px;";

  header.append(hTitle, tabBar);
  wrap.append(header, body);
  root.append(wrap);

  const btnStyle =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
  const inputStyle =
    "padding:7px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.65);color:#f8fafc;font-size:12.5px;width:100%;box-sizing:border-box;";

  // ---- QR 状态 ----
  type QrKind = "text" | "wifi" | "vcard" | "mail";
  let qrKind: QrKind = "text";
  let qrText = "https://guandao.xin/";
  let wifiSsid = "Guandao-5G";
  let wifiPass = "";
  let wifiEnc: "WPA" | "WEP" | "nopass" = "WPA";
  let vcName = "管道";
  let vcPhone = "";
  let vcEmail = "hello@guandao.xin";
  let vcUrl = "https://guandao.xin";
  let mailTo = "hello@guandao.xin";
  let mailSub = "你好，来自 Guandao OS";
  let qrEcc: QrEccLevel = "M";
  let qrFg = "#0f172a";
  let qrBg = "#ffffff";
  let qrRounded = false;

  // ---- Text 状态 ----
  let textContent = "欢迎使用GuandaoOS 1.6离线文本工坊!\nuser_profile_id\nhttps://guandao.xin/\nhello@guandao.xin\n欢迎使用GuandaoOS 1.6离线文本工坊!";
  const undoStack: string[] = [];

  const getQrPayload = (): string => {
    if (qrKind === "wifi") return buildWifiPayload(wifiSsid || "WiFi", wifiPass, wifiEnc);
    if (qrKind === "vcard") return buildVCardPayload({ name: vcName || "未命名", phone: vcPhone, email: vcEmail, url: vcUrl });
    if (qrKind === "mail") return `mailto:${mailTo.trim()}${mailSub.trim() ? `?subject=${encodeURIComponent(mailSub.trim())}` : ""}`;
    return qrText || "https://guandao.xin/";
  };

  const renderTabs = () => {
    tabBar.replaceChildren();
    const specs: Array<{ id: "qr" | "text"; label: string }> = [
      { id: "qr", label: "📱 离线二维码" },
      { id: "text", label: "🧹 文本清洗与提取" },
    ];
    for (const s of specs) {
      const b = el("button", { type: "button" }, s.label);
      const active = activeTab === s.id;
      b.style.cssText = active
        ? "padding:5px 12px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#34d399);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
        : btnStyle;
      b.addEventListener("click", () => {
        activeTab = s.id;
        renderTabs();
        renderBody();
      });
      tabBar.append(b);
    }
  };

  const renderQrTab = () => {
    body.replaceChildren();
    const grid = el("div");
    grid.style.cssText = "display:grid;grid-template-columns:1.15fr .85fr;gap:16px;align-items:start;";

    const left = el("div");
    left.style.cssText = "display:flex;flex-direction:column;gap:10px;";

    const kindRow = el("div");
    kindRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const kinds: Array<{ id: QrKind; label: string }> = [
      { id: "text", label: "🔗 网址/文本" },
      { id: "wifi", label: "📶 Wi-Fi 连网" },
      { id: "vcard", label: "👤 电子名片" },
      { id: "mail", label: "📧 快捷邮件" },
    ];
    for (const k of kinds) {
      const b = el("button", { type: "button" }, k.label);
      const active = qrKind === k.id;
      b.style.cssText = active
        ? "padding:4px 10px;border-radius:999px;border:1px solid #38bdf8;background:rgba(56,189,248,.22);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;"
        : "padding:4px 10px;border-radius:999px;border:1px solid rgba(148,163,184,.25);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;";
      b.addEventListener("click", () => {
        qrKind = k.id;
        renderQrTab();
      });
      kindRow.append(b);
    }
    left.append(kindRow);

    const fieldsBox = el("div");
    fieldsBox.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    // Preview column
    const right = el("div");
    right.style.cssText =
      "display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;border-radius:16px;background:rgba(2,6,23,.5);border:1px solid rgba(148,163,184,.22);";
    const canvas = el("canvas") as HTMLCanvasElement;
    canvas.style.cssText = "width:236px;height:236px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);";
    const metaLabel = el("div", undefined, "");
    metaLabel.style.cssText = "font-size:11.5px;opacity:.82;text-align:center;";
    const errLabel = el("div", undefined, "");
    errLabel.style.cssText = "font-size:12px;color:#f87171;text-align:center;";

    const redrawQr = () => {
      errLabel.textContent = "";
      try {
        const payload = getQrPayload();
        const qr = generateQrCode(payload, qrEcc);
        const quiet = 4;
        const dpr = 2;
        const px = 236 * dpr;
        canvas.width = px;
        canvas.height = px;
        const g = canvas.getContext("2d");
        if (!g) return;
        g.fillStyle = qrBg;
        g.fillRect(0, 0, px, px);
        const cell = px / (qr.size + quiet * 2);
        g.fillStyle = qrFg;
        for (let r = 0; r < qr.size; r++) {
          for (let c = 0; c < qr.size; c++) {
            if (!qr.modules[r][c]) continue;
            const x = (c + quiet) * cell;
            const y = (r + quiet) * cell;
            if (qrRounded) {
              g.beginPath();
              g.arc(x + cell / 2, y + cell / 2, cell * 0.45, 0, Math.PI * 2);
              g.fill();
            } else {
              g.fillRect(Math.floor(x), Math.floor(y), Math.ceil(cell), Math.ceil(cell));
            }
          }
        }
        const byteLen = new TextEncoder().encode(payload).length;
        metaLabel.textContent = `ISO QR v${qr.version} (${qr.size}×${qr.size}) · 纠错 ${qr.ecc} · ${byteLen} 字节 · 纯本地生成`;
      } catch (e) {
        errLabel.textContent = (e as Error).message || "生成失败";
        metaLabel.textContent = "";
      }
    };

    if (qrKind === "text") {
      const ta = el("textarea", { rows: "4", placeholder: "输入任意网址或中文文本（最多约 270 字节）…" }) as HTMLTextAreaElement;
      ta.value = qrText;
      ta.style.cssText = `${inputStyle}resize:vertical;font-family:inherit;line-height:1.5;`;
      ta.addEventListener("input", () => {
        qrText = ta.value;
        redrawQr();
      });
      fieldsBox.append(ta);
    } else if (qrKind === "wifi") {
      const ssidIn = el("input", { type: "text", placeholder: "Wi-Fi 名称（SSID）" }) as HTMLInputElement;
      ssidIn.value = wifiSsid;
      ssidIn.style.cssText = inputStyle;
      ssidIn.addEventListener("input", () => { wifiSsid = ssidIn.value; redrawQr(); });

      const passIn = el("input", { type: "text", placeholder: "Wi-Fi 密码（仅在本机生成二维码，绝不上传）" }) as HTMLInputElement;
      passIn.value = wifiPass;
      passIn.style.cssText = inputStyle;
      passIn.addEventListener("input", () => { wifiPass = passIn.value; redrawQr(); });

      const encSel = el("select") as HTMLSelectElement;
      encSel.style.cssText = inputStyle;
      encSel.append(
        el("option", { value: "WPA" }, "WPA / WPA2 / WPA3 加密"),
        el("option", { value: "WEP" }, "WEP 加密"),
        el("option", { value: "nopass" }, "无密码开放网络"),
      );
      encSel.value = wifiEnc;
      encSel.addEventListener("change", () => { wifiEnc = encSel.value as "WPA" | "WEP" | "nopass"; redrawQr(); });
      fieldsBox.append(ssidIn, passIn, encSel);
    } else if (qrKind === "vcard") {
      const mkIn = (ph: string, val: string, onChange: (v: string) => void) => {
        const inp = el("input", { type: "text", placeholder: ph }) as HTMLInputElement;
        inp.value = val;
        inp.style.cssText = inputStyle;
        inp.addEventListener("input", () => { onChange(inp.value); redrawQr(); });
        return inp;
      };
      fieldsBox.append(
        mkIn("姓名", vcName, (v) => (vcName = v)),
        mkIn("手机号 / 电话", vcPhone, (v) => (vcPhone = v)),
        mkIn("电子邮箱", vcEmail, (v) => (vcEmail = v)),
        mkIn("个人主页 https://", vcUrl, (v) => (vcUrl = v)),
      );
    } else {
      const toIn = el("input", { type: "email", placeholder: "收件人邮箱" }) as HTMLInputElement;
      toIn.value = mailTo;
      toIn.style.cssText = inputStyle;
      toIn.addEventListener("input", () => { mailTo = toIn.value; redrawQr(); });
      const subIn = el("input", { type: "text", placeholder: "邮件主题" }) as HTMLInputElement;
      subIn.value = mailSub;
      subIn.style.cssText = inputStyle;
      subIn.addEventListener("input", () => { mailSub = subIn.value; redrawQr(); });
      fieldsBox.append(toIn, subIn);
    }

    // 样式与纠错选项
    const optRow = el("div");
    optRow.style.cssText =
      "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:10px;border-radius:12px;background:rgba(15,23,42,.55);border:1px solid rgba(148,163,184,.2);font-size:11.5px;";

    const eccWrap = el("label");
    eccWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    eccWrap.append(el("span", undefined, "纠错等级"));
    const eccSel = el("select") as HTMLSelectElement;
    eccSel.style.cssText = inputStyle;
    for (const lv of ["L", "M", "Q", "H"] as QrEccLevel[]) {
      eccSel.append(el("option", { value: lv }, lv === "L" ? "L (7%)" : lv === "M" ? "M (15%)" : lv === "Q" ? "Q (25%)" : "H (30%)"));
    }
    eccSel.value = qrEcc;
    eccSel.addEventListener("change", () => { qrEcc = eccSel.value as QrEccLevel; redrawQr(); });
    eccWrap.append(eccSel);

    const fgWrap = el("label");
    fgWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    fgWrap.append(el("span", undefined, "码点前景色"));
    const fgIn = el("input", { type: "color" }) as HTMLInputElement;
    fgIn.value = qrFg;
    fgIn.style.cssText = "width:100%;height:32px;border:none;border-radius:8px;background:transparent;cursor:pointer;";
    fgIn.addEventListener("input", () => { qrFg = fgIn.value; redrawQr(); });
    fgWrap.append(fgIn);

    const bgWrap = el("label");
    bgWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    bgWrap.append(el("span", undefined, "背景底色"));
    const bgIn = el("input", { type: "color" }) as HTMLInputElement;
    bgIn.value = qrBg;
    bgIn.style.cssText = "width:100%;height:32px;border:none;border-radius:8px;background:transparent;cursor:pointer;";
    bgIn.addEventListener("input", () => { qrBg = bgIn.value; redrawQr(); });
    bgWrap.append(bgIn);

    optRow.append(eccWrap, fgWrap, bgWrap);

    const styleToggle = el("label");
    styleToggle.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;";
    const roundCb = el("input", { type: "checkbox" }) as HTMLInputElement;
    roundCb.checked = qrRounded;
    roundCb.addEventListener("change", () => { qrRounded = roundCb.checked; redrawQr(); });
    styleToggle.append(roundCb, el("span", undefined, "使用圆润码点风格（保持清晰可扫）"));

    left.append(fieldsBox, optRow, styleToggle);

    const expRow = el("div");
    expRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;";
    const pngBtn = el("button", { type: "button" }, "🖼️ 导出 2x PNG");
    pngBtn.style.cssText =
      "padding:6px 12px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#34d399);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;";
    pngBtn.addEventListener("click", () => {
      canvas.toBlob((blob) => {
        if (!blob) return;
        downloadBlob("guandao-qrcode.png", blob);
        ctx.toast("已导出高清二维码 PNG");
      }, "image/png");
    });
    const svgBtn = el("button", { type: "button" }, "📐 导出矢量 SVG");
    svgBtn.style.cssText = btnStyle;
    svgBtn.addEventListener("click", () => {
      try {
        const qr = generateQrCode(getQrPayload(), qrEcc);
        const svg = qrToSvg(qr, { fg: qrFg, bg: qrBg, rounded: qrRounded });
        downloadBlob("guandao-qrcode.svg", new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
        ctx.toast("已导出矢量二维码 SVG");
      } catch (e) {
        ctx.toast((e as Error).message || "导出失败");
      }
    });
    expRow.append(pngBtn, svgBtn);

    right.append(canvas, metaLabel, errLabel, expRow);
    grid.append(left, right);
    body.append(grid);
    redrawQr();
  };

  const renderTextTab = () => {
    body.replaceChildren();
    const wrapCol = el("div");
    wrapCol.style.cssText = "display:flex;flex-direction:column;gap:10px;height:100%;";

    const statsBar = el("div");
    statsBar.style.cssText =
      "display:flex;gap:12px;flex-wrap:wrap;padding:8px 12px;border-radius:11px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.24);font-size:12px;font-family:ui-monospace,monospace;";

    const ta = el("textarea", { rows: "10", placeholder: "在此粘贴需要清洗、格式化、转换命名或提取信息的任意文本…" }) as HTMLTextAreaElement;
    ta.value = textContent;
    ta.style.cssText = `${inputStyle}flex:1;min-height:190px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:1.6;resize:vertical;`;

    const syncStats = () => {
      const st = computeTextStats(ta.value);
      statsBar.textContent = `总字符 ${st.chars} · 中文 ${st.cjk} · 英文词 ${st.words} · 非空行 ${st.lines} · ${st.bytes} 字节 · 预计阅读 ${st.readMins} 分钟`;
    };
    ta.addEventListener("input", () => {
      textContent = ta.value;
      syncStats();
    });

    const applyTransform = (label: string, fn: (s: string) => string) => {
      undoStack.push(ta.value);
      if (undoStack.length > 25) undoStack.shift();
      ta.value = fn(ta.value);
      textContent = ta.value;
      syncStats();
      ctx.toast(`已完成：${label}`);
    };

    const actionGroups = el("div");
    actionGroups.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const mkGroup = (title: string, items: Array<{ label: string; run: () => void }>) => {
      const row = el("div");
      row.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
      const lbl = el("span", undefined, title);
      lbl.style.cssText = "font-size:11.5px;opacity:.75;min-width:62px;";
      row.append(lbl);
      for (const it of items) {
        const b = el("button", { type: "button" }, it.label);
        b.style.cssText = btnStyle;
        b.addEventListener("click", it.run);
        row.append(b);
      }
      return row;
    };

    actionGroups.append(
      mkGroup("排版清洗", [
        { label: "✨ 中英文加空格", run: () => applyTransform("中英文自动加空格", panguSpacing) },
        { label: "🧹 行去重", run: () => applyTransform("行去重", dedupeLines) },
        { label: "↑ 升序排序", run: () => applyTransform("升序排序", (s) => s.replace(/\r\n/g, "\n").split("\n").sort((a, b) => a.localeCompare(b, "zh-CN")).join("\n")) },
        { label: "↓ 降序排序", run: () => applyTransform("降序排序", (s) => s.replace(/\r\n/g, "\n").split("\n").sort((a, b) => b.localeCompare(a, "zh-CN")).join("\n")) },
        { label: "✂️ 去空行/修剪", run: () => applyTransform("去除空行与首尾空格", (s) => s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n")) },
        { label: "• 批量加列表符", run: () => applyTransform("添加 Markdown 列表符", (s) => s.replace(/\r\n/g, "\n").split("\n").map((l) => (l.trim() ? `- ${l.trim()}` : "")).filter(Boolean).join("\n")) },
      ]),
      mkGroup("命名转换", [
        { label: "camelCase", run: () => applyTransform("camelCase", (s) => convertNamingCase(s, "camel")) },
        { label: "PascalCase", run: () => applyTransform("PascalCase", (s) => convertNamingCase(s, "pascal")) },
        { label: "snake_case", run: () => applyTransform("snake_case", (s) => convertNamingCase(s, "snake")) },
        { label: "kebab-case", run: () => applyTransform("kebab-case", (s) => convertNamingCase(s, "kebab")) },
        { label: "CONSTANT_CASE", run: () => applyTransform("CONSTANT_CASE", (s) => convertNamingCase(s, "constant")) },
      ]),
      mkGroup("智能提取", [
        { label: "🔗 提取全部 URL", run: () => applyTransform("提取 URL", (s) => extractEntities(s, "url").join("\n") || "（未检测到 URL）") },
        { label: "📧 提取全部邮箱", run: () => applyTransform("提取邮箱", (s) => extractEntities(s, "email").join("\n") || "（未检测到邮箱）") },
        { label: "🔢 提取全部数字", run: () => applyTransform("提取数字", (s) => extractEntities(s, "number").join("\n") || "（未检测到数字）") },
        {
          label: "↩️ 撤销上一步",
          run: () => {
            const prev = undoStack.pop();
            if (prev === undefined) {
              ctx.toast("没有可撤销的历史");
              return;
            }
            ta.value = prev;
            textContent = prev;
            syncStats();
            ctx.toast("已撤销上一步文本操作");
          },
        },
        {
          label: "📋 复制结果",
          run: async () => {
            try {
              await navigator.clipboard.writeText(ta.value);
              ctx.toast("已复制文本到剪贴板");
            } catch {
              ctx.toast("复制失败，请手动复制");
            }
          },
        },
      ]),
    );

    wrapCol.append(statsBar, ta, actionGroups);
    body.append(wrapCol);
    syncStats();
  };

  const renderBody = () => {
    if (activeTab === "qr") renderQrTab();
    else renderTextTab();
  };

  renderTabs();
  renderBody();
}

export const renderQrTextStudio = () =>
  `<div class="os35-host" data-os35-qrtool style="height:100%;overflow:hidden;"></div>`;

export const initQrTextStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os35-qrtool]") || win;
  mountQrTextApp(host, ctx);
};
