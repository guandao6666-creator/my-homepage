/**
 * Guandao OS 1.10 · 极光网络子网、IPv6 与安全头工坊（Aurora Net & CIDR Workbench）
 *
 * 100% 浏览器本地离线计算，零上传、零 HTML/URL 安全汇：
 * - Tab 1 · IPv4 CIDR / 32 位二进制可视化 / 等分子网切分 / VLSM 规划器 / IP 归属检测
 * - Tab 2 · IPv6 RFC 5952 最短压缩、128 位完整展开、作用域识别与前缀起止范围
 * - Tab 3 · URL 深度拆解与 UTM 推广追踪链接构建器
 * - Tab 4 · 常用 TCP/UDP 端口速查表与 Content-Security-Policy (CSP) 安全审计器
 * - 支持将子网规划导出为 CSV 或 Markdown 笔记存入 Guandao Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  WELL_KNOWN_PORTS,
  allocateVlsm,
  analyzeIpv4Cidr,
  analyzeIpv6Cidr,
  auditCspHeader,
  buildUrlWithParams,
  isIpv4InCidr,
  parseUrlParts,
  splitIpv4Subnets,
  type VlsmRequest,
} from "./net-engine";

type NetTab = "ipv4" | "ipv6" | "url" | "ports";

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

export function renderNetLabStudio(): string {
  return `<div class="os39-netlab" data-netlab-root style="height:100%;display:flex;flex-direction:column;overflow:hidden"></div>`;
}

export function initNetLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-netlab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: NetTab = "ipv4";

  // IPv4 state
  let cidrInput = "192.168.10.42/24";
  let splitPrefix = 26;
  let checkIpInput = "192.168.10.128";
  let vlsmBase = "10.20.0.0/22";
  let vlsmText = "办公区 VLAN10: 200\n研发区 VLAN20: 120\n访客无线 VLAN30: 60\n服务器管理 VLAN40: 28\n核心互联 P2P: 2";

  // IPv6 state
  let ipv6Input = "2001:0db8:0000:0000:0000:ff00:0042:8329/64";

  // URL state
  let urlInput = "https://guandao.xin/?ref=desktop&theme=aurora#workspace";
  let urlParams: Array<{ key: string; value: string }> = [
    { key: "ref", value: "desktop" },
    { key: "theme", value: "aurora" },
  ];

  // Ports & CSP state
  let portSearch = "";
  let portCat = "all";
  let cspInput =
    "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'";

  const btnStyle = (active: boolean) =>
    active
      ? "padding:6px 12px;border-radius:9px;border:1px solid rgba(56,189,248,0.6);background:rgba(56,189,248,0.22);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer"
      : "padding:6px 12px;border-radius:9px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.04);color:inherit;font-size:12px;cursor:pointer";

  const inpStyle =
    "padding:7px 10px;border-radius:9px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.58);color:inherit;font:inherit;font-size:12.5px";

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => ctx.toast(`已复制 ${label}`),
      () => ctx.toast("复制失败"),
    );
  };

  function parseVlsmLines(raw: string): VlsmRequest[] {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const m = /^(.+?)[：:,\s]+(\d+)$/.exec(line);
        if (!m) return null;
        return { name: m[1].trim(), hosts: Number(m[2]) };
      })
      .filter((x): x is VlsmRequest => Boolean(x && x.hosts > 0));
  }

  function renderBinaryStrip(ipBin: string, prefix: number): HTMLElement {
    const wrap = h("div", {
      style:
        "display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.45);border:1px solid rgba(148,163,184,0.2)",
    });
    wrap.appendChild(
      h(
        "div",
        { style: "font-size:11px;opacity:0.78;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px" },
        `32 位二进制掩码划分：前 ${prefix} 位网络号（蓝） / 后 ${32 - prefix} 位主机号（橙）`,
      ),
    );
    const bitsRow = h("div", {
      style: "display:flex;flex-wrap:wrap;gap:3px;font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace",
    });
    const cleanBits = ipBin.replace(/\./g, "");
    for (let i = 0; i < 32; i++) {
      if (i > 0 && i % 8 === 0) {
        bitsRow.appendChild(h("span", { style: "padding:2px 3px;opacity:0.5" }, "."));
      }
      const isNet = i < prefix;
      bitsRow.appendChild(
        h(
          "span",
          {
            style: isNet
              ? "padding:2px 4px;border-radius:4px;background:rgba(56,189,248,0.22);color:#7dd3fc"
              : "padding:2px 4px;border-radius:4px;background:rgba(251,146,60,0.2);color:#fdba74",
          },
          cleanBits[i] || "0",
        ),
      );
    }
    wrap.appendChild(bitsRow);
    return wrap;
  }

  function render() {
    root.replaceChildren();

    const header = h("div", {
      style:
        "display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.2);flex-wrap:wrap",
    });
    const titleBox = h("div");
    titleBox.append(
      h("div", { style: "font-size:14px;font-weight:700" }, "🌐 极光网络子网、IPv6 与安全头工坊"),
      h("div", { style: "font-size:11px;opacity:0.72" }, "CIDR / VLSM 子网规划 · IPv6 RFC 5952 · URL/UTM · 端口与 CSP 安全体检"),
    );

    const tabs = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const tabList: Array<{ id: NetTab; label: string }> = [
      { id: "ipv4", label: "🔢 IPv4 子网 & VLSM" },
      { id: "ipv6", label: "🛰 IPv6 压缩与前缀" },
      { id: "url", label: "🔗 URL & UTM 构造" },
      { id: "ports", label: "🛡 端口速查 & CSP 体检" },
    ];
    for (const t of tabList) {
      const b = h("button", { type: "button", style: btnStyle(activeTab === t.id) }, t.label);
      b.addEventListener("click", () => {
        activeTab = t.id;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(titleBox, tabs);
    root.appendChild(header);

    const body = h("div", { style: "flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px" });
    root.appendChild(body);

    if (activeTab === "ipv4") {
      const topRow = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });
      const cidrInp = h("input", {
        type: "text",
        value: cidrInput,
        placeholder: "如 192.168.10.42/24 或 10.0.0.1 255.255.240.0",
        style: `${inpStyle};min-width:250px;flex:1`,
      });
      const calcBtn = h("button", { type: "button", style: btnStyle(true) }, "解析子网");
      const presets: Array<[string, string]> = [
        ["家庭 /24", "192.168.1.1/24"],
        ["办公 /22", "10.20.0.1/22"],
        ["点对点 /31", "172.16.0.0/31"],
        ["云服务器 /20", "172.18.16.5/20"],
      ];
      topRow.append(cidrInp, calcBtn);
      for (const [lbl, val] of presets) {
        const pb = h("button", { type: "button", style: btnStyle(false) }, lbl);
        pb.addEventListener("click", () => {
          cidrInput = val;
          const res = analyzeIpv4Cidr(val);
          if (res) splitPrefix = Math.min(30, res.prefix + 2);
          render();
        });
        topRow.appendChild(pb);
      }
      const applyCidr = () => {
        cidrInput = cidrInp.value.trim();
        const res = analyzeIpv4Cidr(cidrInput);
        if (res && splitPrefix < res.prefix) splitPrefix = Math.min(30, res.prefix + 2);
        render();
      };
      calcBtn.addEventListener("click", applyCidr);
      cidrInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") applyCidr();
      });
      body.appendChild(topRow);

      const info = analyzeIpv4Cidr(cidrInput);
      if (!info) {
        body.appendChild(
          h(
            "div",
            { style: "padding:14px;border-radius:10px;background:rgba(244,63,94,0.14);border:1px solid rgba(244,63,94,0.35);font-size:12.5px" },
            "输入格式无法识别，请输入标准 IPv4/CIDR（如 192.168.1.10/24）或 IP + 子网掩码（如 192.168.1.10 255.255.255.0）。",
          ),
        );
        return;
      }

      const grid = h("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:8px" });
      const kvs: Array<[string, string]> = [
        ["网络地址（Network）", `${info.network}/${info.prefix}`],
        ["子网掩码（Netmask）", info.mask],
        ["反掩码 / 通配符（Wildcard）", info.wildcard],
        ["广播地址（Broadcast）", info.broadcast],
        ["可用主机区间", `${info.firstHost} ~ ${info.lastHost}`],
        ["可用主机 / 总地址数", `${info.usableHosts.toLocaleString()} / ${info.totalAddresses.toLocaleString()}`],
        ["地址分类", info.ipClass],
        ["地址作用域", info.scope],
      ];
      for (const [k, v] of kvs) {
        const card = h("button", {
          type: "button",
          title: "点击复制该字段",
          style:
            "text-align:left;padding:9px 11px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2);color:inherit;cursor:pointer",
        });
        card.append(
          h("div", { style: "font-size:11px;opacity:0.72" }, k),
          h("div", { style: "font-size:13px;font-weight:700;margin-top:3px;font-family:ui-monospace,monospace" }, v),
        );
        card.addEventListener("click", () => copyText(v, k));
        grid.appendChild(card);
      }
      body.appendChild(grid);
      body.appendChild(renderBinaryStrip(info.ipBinary, info.prefix));

      // IP containment checker
      const chkRow = h("div", {
        style:
          "display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:9px 12px;border-radius:10px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2)",
      });
      chkRow.appendChild(h("span", { style: "font-size:12px;font-weight:600" }, "🔍 检测某 IP 是否属于当前网段："));
      const chkInp = h("input", { type: "text", value: checkIpInput, style: `${inpStyle};width:155px` });
      const inRange = isIpv4InCidr(checkIpInput, `${info.network}/${info.prefix}`);
      const chkRes = h(
        "span",
        {
          style: inRange
            ? "padding:4px 10px;border-radius:999px;background:rgba(16,185,129,0.2);color:#6ee7b7;font-size:12px;font-weight:600"
            : "padding:4px 10px;border-radius:999px;background:rgba(244,63,94,0.2);color:#fda4af;font-size:12px;font-weight:600",
        },
        inRange ? `✅ 属于 ${info.network}/${info.prefix}` : `❌ 不属于 ${info.network}/${info.prefix}`,
      );
      chkInp.addEventListener("input", () => {
        checkIpInput = chkInp.value;
        const okNow = isIpv4InCidr(checkIpInput, `${info.network}/${info.prefix}`);
        chkRes.textContent = okNow
          ? `✅ 属于 ${info.network}/${info.prefix}`
          : `❌ 不属于 ${info.network}/${info.prefix}`;
        chkRes.setAttribute(
          "style",
          okNow
            ? "padding:4px 10px;border-radius:999px;background:rgba(16,185,129,0.2);color:#6ee7b7;font-size:12px;font-weight:600"
            : "padding:4px 10px;border-radius:999px;background:rgba(244,63,94,0.2);color:#fda4af;font-size:12px;font-weight:600",
        );
      });
      chkRow.append(chkInp, chkRes);
      body.appendChild(chkRow);

      // Equal Subnet Split + VLSM side by side
      const splitPanel = h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:12px" });

      // Left: Equal subnet splitter
      const eqBox = h("div", {
        style:
          "padding:11px 12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px",
      });
      const eqHead = h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap" });
      eqHead.appendChild(h("strong", { style: "font-size:12.5px" }, "📐 等分子网切分"));
      const prefSel = h("select", { style: inpStyle });
      for (let p = info.prefix; p <= Math.min(32, info.prefix + 6); p++) {
        const cnt = Math.pow(2, p - info.prefix);
        prefSel.appendChild(h("option", { value: String(p) }, `/${p}（切分为 ${cnt} 个子网）`));
      }
      splitPrefix = Math.max(info.prefix, Math.min(Math.min(32, info.prefix + 6), splitPrefix));
      prefSel.value = String(splitPrefix);
      prefSel.addEventListener("change", () => {
        splitPrefix = Number(prefSel.value);
        render();
      });
      eqHead.appendChild(prefSel);
      eqBox.appendChild(eqHead);

      const slices = splitIpv4Subnets(`${info.network}/${info.prefix}`, splitPrefix, 32);
      const eqList = h("div", { style: "max-height:200px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-family:ui-monospace,monospace" });
      for (const s of slices) {
        const row = h("div", {
          style: "display:flex;justify-content:space-between;gap:8px;padding:4px 7px;border-radius:6px;background:rgba(255,255,255,0.035)",
        });
        row.append(
          h("span", { style: "color:#7dd3fc;font-weight:600" }, `#${s.index} ${s.cidr}`),
          h("span", { style: "opacity:0.82" }, `${s.firstHost} ~ ${s.lastHost} (${s.usableHosts})`),
        );
        eqList.appendChild(row);
      }
      eqBox.appendChild(eqList);

      // Right: VLSM Planner
      const vlsmBox = h("div", {
        style:
          "padding:11px 12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px",
      });
      const vHead = h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap" });
      vHead.appendChild(h("strong", { style: "font-size:12.5px" }, "🧩 VLSM 变长子网规划"));
      const vBaseInp = h("input", { type: "text", value: vlsmBase, style: `${inpStyle};width:130px` });
      vBaseInp.addEventListener("change", () => {
        vlsmBase = vBaseInp.value.trim();
        render();
      });
      const vRunBtn = h("button", { type: "button", style: btnStyle(true) }, "自动规划");
      const vCsvBtn = h("button", { type: "button", style: btnStyle(false) }, "CSV");
      const vNoteBtn = h("button", { type: "button", style: btnStyle(false) }, "存 Notes");
      vHead.append(vBaseInp, vRunBtn, vCsvBtn, vNoteBtn);

      const vArea = h("textarea", {
        rows: "4",
        placeholder: "每行格式：部门名: 所需主机数",
        style: `${inpStyle};resize:vertical;font-family:ui-monospace,monospace;font-size:11.5px`,
      });
      vArea.value = vlsmText;
      vRunBtn.addEventListener("click", () => {
        vlsmBase = vBaseInp.value.trim();
        vlsmText = vArea.value;
        render();
      });

      const plan = allocateVlsm(vlsmBase, parseVlsmLines(vlsmText));
      const vOut = h("div", { style: "max-height:150px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:11.5px" });
      if (plan) {
        vOut.appendChild(
          h(
            "div",
            { style: "font-size:11px;opacity:0.8" },
            `已分配 ${plan.usedAddresses} / ${plan.totalAddresses} 地址 · 剩余 ${plan.remainingAddresses}${plan.overflow ? ` · ⚠️ 溢出：${plan.overflowNames.join(", ")}` : ""}`,
          ),
        );
        for (const a of plan.allocations) {
          const r = h("div", {
            style: "display:flex;justify-content:space-between;gap:6px;padding:4px 7px;border-radius:6px;background:rgba(255,255,255,0.04)",
          });
          r.append(
            h("span", undefined, `${a.name}（需 ${a.requestedHosts}）`),
            h("span", { style: "font-family:ui-monospace,monospace;color:#34d399;font-weight:600" }, `${a.cidr} · 利用率 ${a.utilizationPct}%`),
          );
          vOut.appendChild(r);
        }
      }
      vCsvBtn.addEventListener("click", () => {
        if (!plan) return;
        const rows = [
          "名称,需求主机,分配CIDR,掩码,起止可用IP,广播地址,可用容量,利用率%",
          ...plan.allocations.map(
            (a) => `"${a.name}",${a.requestedHosts},${a.cidr},${a.mask},${a.firstHost}~${a.lastHost},${a.broadcast},${a.usableHosts},${a.utilizationPct}`,
          ),
        ];
        downloadBlob("vlsm-plan.csv", new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" }));
        ctx.toast("已导出 VLSM 子网表 CSV");
      });
      vNoteBtn.addEventListener("click", () => {
        if (!plan) return;
        const md = [
          `# 🌐 VLSM 子网规划表（${plan.baseCidr}）`,
          "",
          "| 区域/VLAN | 需求主机 | 分配 CIDR | 子网掩码 | 可用主机区间 | 利用率 |",
          "| --- | ---: | --- | --- | --- | ---: |",
          ...plan.allocations.map(
            (a) => `| ${a.name} | ${a.requestedHosts} | \`${a.cidr}\` | \`${a.mask}\` | \`${a.firstHost} ~ ${a.lastHost}\` | ${a.utilizationPct}% |`,
          ),
          "",
          `> 总地址 ${plan.totalAddresses}，已分配 ${plan.usedAddresses}，剩余 ${plan.remainingAddresses}。`,
        ].join("\n");
        saveMarkdownToNotes({ title: `VLSM 子网规划 · ${plan.baseCidr}`, body: md, tags: ["网络规划", "CIDR"] });
        ctx.toast("已将 VLSM 规划表存入 Guandao Notes");
      });

      vlsmBox.append(vHead, vArea, vOut);
      splitPanel.append(eqBox, vlsmBox);
      body.appendChild(splitPanel);
      return;
    }

    if (activeTab === "ipv6") {
      const row = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" });
      const v6Inp = h("input", { type: "text", value: ipv6Input, style: `${inpStyle};flex:1;min-width:260px` });
      const goBtn = h("button", { type: "button", style: btnStyle(true) }, "解析 IPv6");
      const v6Presets: Array<[string, string]> = [
        ["文档地址 /64", "2001:0db8:0000:0000:0000:ff00:0042:8329/64"],
        ["链路本地", "fe80::1a2b:3c4d:5e6f/64"],
        ["内网 ULA /48", "fd12:3456:789a:0001::1/48"],
        ["IPv4 映射", "::ffff:192.0.2.128/96"],
      ];
      row.append(v6Inp, goBtn);
      for (const [lbl, val] of v6Presets) {
        const b = h("button", { type: "button", style: btnStyle(false) }, lbl);
        b.addEventListener("click", () => {
          ipv6Input = val;
          render();
        });
        row.appendChild(b);
      }
      goBtn.addEventListener("click", () => {
        ipv6Input = v6Inp.value.trim();
        render();
      });
      body.appendChild(row);

      const res = analyzeIpv6Cidr(ipv6Input);
      if (!res) {
        body.appendChild(h("div", { style: "padding:14px;border-radius:10px;background:rgba(244,63,94,0.14);font-size:12.5px" }, "无效的 IPv6 地址或前缀格式。"));
        return;
      }

      const cards: Array<[string, string]> = [
        ["RFC 5952 标准最短压缩", `${res.canonical}/${res.prefix}`],
        ["128 位完整展开格式", res.expanded],
        ["地址作用域分类", res.scope],
        ["前缀起始地址（Network Start）", res.networkStart],
        ["前缀结束地址（Network End）", res.networkEnd],
      ];
      for (const [k, v] of cards) {
        const box = h("button", {
          type: "button",
          style:
            "text-align:left;padding:11px 13px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2);color:inherit;cursor:pointer",
        });
        box.append(
          h("div", { style: "font-size:11px;opacity:0.72" }, k),
          h("div", { style: "font-size:13.5px;font-weight:700;margin-top:4px;font-family:ui-monospace,monospace;word-break:break-all" }, v),
        );
        box.addEventListener("click", () => copyText(v, k));
        body.appendChild(box);
      }
      return;
    }

    if (activeTab === "url") {
      const top = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" });
      const uInp = h("input", { type: "text", value: urlInput, placeholder: "粘贴完整 URL 进行拆解与 UTM 组装", style: `${inpStyle};flex:1;min-width:260px` });
      const parseBtn = h("button", { type: "button", style: btnStyle(true) }, "解析 URL");
      const utmBtn = h("button", { type: "button", style: btnStyle(false) }, "＋ 一键补齐 UTM 参数");
      parseBtn.addEventListener("click", () => {
        urlInput = uInp.value.trim();
        const parsed = parseUrlParts(urlInput);
        if (parsed) urlParams = parsed.params.length ? parsed.params : [{ key: "", value: "" }];
        render();
      });
      utmBtn.addEventListener("click", () => {
        const keys = new Set(urlParams.map((p) => p.key));
        for (const [k, v] of [
          ["utm_source", "guandao"],
          ["utm_medium", "share"],
          ["utm_campaign", "release"],
        ]) {
          if (!keys.has(k)) urlParams.push({ key: k, value: v });
        }
        render();
      });
      top.append(uInp, parseBtn, utmBtn);
      body.appendChild(top);

      const parsed = parseUrlParts(urlInput);
      if (!parsed) {
        body.appendChild(h("div", { style: "padding:14px;border-radius:10px;background:rgba(244,63,94,0.14);font-size:12.5px" }, "请输入包含协议（如 https://）的合法 URL。"));
        return;
      }

      const metaGrid = h("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px" });
      for (const [k, v] of [
        ["协议 Protocol", parsed.protocol],
        ["主机 Hostname", parsed.hostname],
        ["端口 Port", parsed.port || "(默认)"],
        ["路径 Pathname", parsed.pathname],
        ["锚点 Hash", parsed.hash || "(无)"],
      ]) {
        const c = h("div", { style: "padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2)" });
        c.append(
          h("div", { style: "font-size:11px;opacity:0.72" }, k),
          h("div", { style: "font-size:12.5px;font-weight:700;margin-top:2px;font-family:ui-monospace,monospace;word-break:break-all" }, v),
        );
        metaGrid.appendChild(c);
      }
      body.appendChild(metaGrid);

      // Editable query params
      const paramWrap = h("div", { style: "display:flex;flex-direction:column;gap:6px" });
      const pHead = h("div", { style: "display:flex;justify-content:space-between;align-items:center" });
      pHead.appendChild(h("strong", { style: "font-size:12.5px" }, "查询参数（Query Parameters）"));
      const addPBtn = h("button", { type: "button", style: btnStyle(false) }, "＋ 添加参数");
      addPBtn.addEventListener("click", () => {
        urlParams.push({ key: "", value: "" });
        render();
      });
      pHead.appendChild(addPBtn);
      paramWrap.appendChild(pHead);

      const outBox = h("div", {
        style:
          "padding:10px 12px;border-radius:10px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.35);display:flex;justify-content:space-between;align-items:center;gap:10px",
      });
      const outUrlText = h("code", { style: "font-size:12px;word-break:break-all;flex:1" }, "");
      const copyUrlBtn = h("button", { type: "button", style: btnStyle(true) }, "复制组装 URL");
      outBox.append(outUrlText, copyUrlBtn);

      const syncBuilt = () => {
        const built = buildUrlWithParams(urlInput, urlParams) || urlInput;
        outUrlText.textContent = built;
      };
      copyUrlBtn.addEventListener("click", () => copyText(outUrlText.textContent || "", "URL"));

      urlParams.forEach((p, idx) => {
        const r = h("div", { style: "display:grid;grid-template-columns:1fr 1.6fr auto;gap:6px" });
        const kInp = h("input", { type: "text", value: p.key, placeholder: "参数名 key", style: inpStyle });
        const vInp = h("input", { type: "text", value: p.value, placeholder: "参数值 value", style: inpStyle });
        kInp.addEventListener("input", () => {
          p.key = kInp.value;
          syncBuilt();
        });
        vInp.addEventListener("input", () => {
          p.value = vInp.value;
          syncBuilt();
        });
        const delBtn = h("button", { type: "button", style: btnStyle(false) }, "×");
        delBtn.addEventListener("click", () => {
          urlParams.splice(idx, 1);
          render();
        });
        r.append(kInp, vInp, delBtn);
        paramWrap.appendChild(r);
      });
      syncBuilt();
      body.append(paramWrap, outBox);
      return;
    }

    // Tab 4: Ports & CSP Auditor
    const split = h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:12px;flex:1;min-height:360px" });

    // Left: Port directory
    const portCol = h("div", {
      style:
        "display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2)",
    });
    portCol.appendChild(h("strong", { style: "font-size:13px" }, "🔌 常用 TCP/UDP 端口速查（35+ 核心服务）"));
    const pFilter = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const pInp = h("input", { type: "search", value: portSearch, placeholder: "搜端口号或服务名（如 5432 / redis）", style: `${inpStyle};flex:1;min-width:140px` });
    pInp.addEventListener("input", () => {
      portSearch = pInp.value.trim().toLowerCase();
      renderPortsList();
    });
    const pSel = h("select", { style: inpStyle });
    for (const [k, lbl] of [
      ["all", "全部分类"],
      ["web", "Web / 代理"],
      ["db", "数据库"],
      ["ops", "运维 / 容器"],
      ["net", "网络 / VPN"],
      ["mail", "邮件协议"],
    ]) {
      pSel.appendChild(h("option", { value: k }, lbl));
    }
    pSel.value = portCat;
    pSel.addEventListener("change", () => {
      portCat = pSel.value;
      renderPortsList();
    });
    pFilter.append(pInp, pSel);
    portCol.appendChild(pFilter);

    const pList = h("div", { style: "flex:1;overflow:auto;display:flex;flex-direction:column;gap:5px;max-height:360px" });
    const renderPortsList = () => {
      pList.replaceChildren();
      const filtered = WELL_KNOWN_PORTS.filter((p) => {
        if (portCat !== "all" && p.category !== portCat) return false;
        if (!portSearch) return true;
        return (
          String(p.port).includes(portSearch) ||
          p.service.toLowerCase().includes(portSearch) ||
          p.desc.toLowerCase().includes(portSearch)
        );
      });
      for (const p of filtered) {
        const row = h("div", {
          style:
            "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.035);font-size:11.5px",
        });
        row.append(
          h("span", { style: "font-family:ui-monospace,monospace;font-weight:700;color:#38bdf8;min-width:86px" }, `${p.port}/${p.proto}`),
          h("strong", { style: "min-width:96px" }, p.service),
          h("span", { style: "opacity:0.78;flex:1" }, p.desc),
        );
        pList.appendChild(row);
      }
    };
    renderPortsList();
    portCol.appendChild(pList);

    // Right: CSP Auditor
    const cspCol = h("div", {
      style:
        "display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2)",
    });
    cspCol.appendChild(h("strong", { style: "font-size:13px" }, "🛡 Content-Security-Policy (CSP) 安全体检"));
    const cspArea = h("textarea", {
      rows: "4",
      placeholder: "粘贴任意网站的 Content-Security-Policy 响应头字符串…",
      style: `${inpStyle};resize:vertical;font-family:ui-monospace,monospace;font-size:11.5px`,
    });
    cspArea.value = cspInput;
    const cspOut = h("div", { style: "flex:1;overflow:auto;display:flex;flex-direction:column;gap:6px;max-height:300px" });

    const renderCsp = () => {
      cspOut.replaceChildren();
      const audit = auditCspHeader(cspInput);
      const scoreColor = audit.score >= 85 ? "#34d399" : audit.score >= 60 ? "#fbbf24" : "#f87171";
      cspOut.appendChild(
        h(
          "div",
          { style: `font-size:13px;font-weight:700;color:${scoreColor}` },
          `安全评分：${audit.score} / 100（共解析 ${audit.directives.length} 条指令）`,
        ),
      );
      for (const f of audit.findings) {
        const bg =
          f.severity === "high"
            ? "rgba(244,63,94,0.16)"
            : f.severity === "medium"
              ? "rgba(251,191,36,0.15)"
              : "rgba(16,185,129,0.16)";
        const icon = f.severity === "high" ? "🔴" : f.severity === "medium" ? "🟡" : "🟢";
        cspOut.appendChild(
          h(
            "div",
            { style: `padding:7px 9px;border-radius:8px;background:${bg};font-size:11.5px;line-height:1.48` },
            `${icon} [${f.directive}] ${f.message}`,
          ),
        );
      }
    };
    cspArea.addEventListener("input", () => {
      cspInput = cspArea.value;
      renderCsp();
    });
    renderCsp();
    cspCol.append(cspArea, cspOut);

    split.append(portCol, cspCol);
    body.appendChild(split);
  }

  render();
  return () => {};
}
