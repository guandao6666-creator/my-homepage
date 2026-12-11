/**
 * Guandao OS 1.10 · 极光离线 ZIP 归档与文件体检工坊（Aurora Archive & File Inspector）
 *
 * 100% 浏览器本地离线运行，零上传、零外部依赖、零 HTML/URL 安全汇：
 * - Tab 1 · ZIP 解包浏览器：打开任意 .zip/.docx/.xlsx 或生成示例 ZIP，透视目录结构/压缩率/CRC32，在线文本预览与单文件校验提取
 * - Tab 2 · ZIP 打包构建器：批量添加本地文件或虚拟文本文件，选择 DEFLATE 压缩或 STORE 存储，一键构建标准 .zip 下载
 * - Tab 3 · 二进制体检 / Hex / 换行符清洗：20+ 种 Magic Bytes 真实文件格式识别、分页 16 字节 Hex+ASCII 查看器、UTF-8 BOM 与 CRLF/LF 一键标准化
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeTextBytes,
  crc32,
  createZipArchive,
  detectFileSignature,
  extractZipEntry,
  formatHexDump,
  normalizeLineEndings,
  parseZipArchive,
  type ZipParsedArchive,
  type ZipParsedEntry,
  type ZipWriteEntry,
} from "./zip-engine";

type ZipTab = "inspect" | "build" | "binary";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: false });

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

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function u8ToBlob(u8: Uint8Array, mime: string): Blob {
  const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
  return new Blob([buf], { type: mime });
}

export function renderZipLabStudio(): string {
  return `<div class="os39-ziplab" data-ziplab-root style="height:100%;display:flex;flex-direction:column;overflow:hidden"></div>`;
}

export function initZipLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-ziplab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let activeTab: ZipTab = "inspect";

  // Tab 1: ZIP Inspector state
  let zipFileName = "";
  let zipBytes: Uint8Array | null = null;
  let parsedZip: ZipParsedArchive | null = null;
  let previewName = "";
  let previewText = "";

  // Tab 2: ZIP Builder state
  let buildItems: ZipWriteEntry[] = [
    {
      name: "README.md",
      data: enc.encode("# Guandao Archive Demo\n\n由极光离线 ZIP 归档工坊 100% 本地构建。\n"),
    },
    {
      name: "config/settings.json",
      data: enc.encode(JSON.stringify({ app: "Guandao OS", version: "1.10.0", offline: true }, null, 2)),
    },
  ];
  let buildCompress = true;
  let buildArchiveName = "guandao-bundle.zip";

  // Tab 3: Binary / Hex / Text Inspector state
  let binFileName = "sample-text-crlf.txt";
  let binBytes: Uint8Array = new Uint8Array([
    0xef, 0xbb, 0xbf,
    ...enc.encode("Guandao OS 1.10 Polaris Atelier\r\nWindows CRLF Line 2   \r\nUnix LF Line 3\n"),
  ]);
  let hexOffset = 0;

  const btnStyle = (active: boolean) =>
    active
      ? "padding:6px 12px;border-radius:9px;border:1px solid rgba(56,189,248,0.6);background:rgba(56,189,248,0.22);color:#e0f2fe;font-size:12px;font-weight:600;cursor:pointer"
      : "padding:6px 12px;border-radius:9px;border:1px solid rgba(148,163,184,0.26);background:rgba(255,255,255,0.04);color:inherit;font-size:12px;cursor:pointer";

  const inpStyle =
    "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.58);color:inherit;font:inherit;font-size:12px";

  async function loadDemoZip() {
    const demoEntries: ZipWriteEntry[] = [
      {
        name: "docs/guide.md",
        data: enc.encode(
          "# 极光离线 ZIP 归档工坊演示包\n\n- 100% 纯前端 PKZIP 二进制编解码\n- 支持 STORE 与 DEFLATE 压缩算法\n- 提取时自动核验 IEEE 802.3 CRC-32 校验和\n",
        ),
      },
      {
        name: "data/metrics.json",
        data: enc.encode(
          JSON.stringify(
            {
              release: "1.10.0",
              codename: "Polaris Atelier",
              features: ["Debates", "ShotLab", "NetLab", "TypeLab", "ZipLab"],
              verified: true,
            },
            null,
            2,
          ),
        ),
      },
      {
        name: "scripts/hello.sh",
        data: enc.encode("#!/usr/bin/env bash\necho 'Hello from Guandao OS 1.10!'\n"),
      },
    ];
    const bytes = await createZipArchive(demoEntries, { compress: true });
    zipFileName = "polaris-demo.zip";
    zipBytes = bytes;
    parsedZip = parseZipArchive(bytes);
    previewName = "";
    previewText = "";
    ctx.toast(`已生成演示 ZIP（${parsedZip.entries.length} 个文件，节省 ${parsedZip.overallSavedPct}% 体积）`);
    render();
  }

  async function handleOpenZipFile(file: File) {
    try {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf);
      const parsed = parseZipArchive(u8);
      zipFileName = file.name;
      zipBytes = u8;
      parsedZip = parsed;
      previewName = "";
      previewText = "";
      ctx.toast(`已解析 ${file.name}（共 ${parsed.entries.length} 项）`);
      render();
    } catch (err) {
      ctx.toast(err instanceof Error ? err.message : "无法解析该 ZIP 文件");
    }
  }

  async function previewEntry(entry: ZipParsedEntry) {
    if (!zipBytes) return;
    try {
      const raw = await extractZipEntry(zipBytes, entry);
      const sig = detectFileSignature(raw);
      previewName = `${entry.name}（${fmtBytes(raw.length)} · ${sig.format} · CRC32 ${entry.crc.toString(16).padStart(8, "0")} ✅）`;
      if (sig.category === "text" && raw.length <= 256 * 1024) {
        previewText = dec.decode(raw);
      } else {
        previewText = `[二进制文件 · 显示前 512 字节 Hex]\n\n${formatHexDump(raw, 0, 512).join("\n")}`;
      }
      render();
    } catch (err) {
      ctx.toast(err instanceof Error ? err.message : "预览失败");
    }
  }

  async function downloadEntry(entry: ZipParsedEntry) {
    if (!zipBytes) return;
    try {
      const raw = await extractZipEntry(zipBytes, entry);
      const base = entry.name.split("/").pop() || "extracted.bin";
      downloadBlob(base, u8ToBlob(raw, "application/octet-stream"));
      ctx.toast(`CRC-32 校验通过，已提取 ${base}`);
    } catch (err) {
      ctx.toast(err instanceof Error ? err.message : "提取失败");
    }
  }

  function render() {
    root.replaceChildren();

    const header = h("div", {
      style:
        "display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.2);flex-wrap:wrap",
    });
    const titleBox = h("div");
    titleBox.append(
      h("div", { style: "font-size:14px;font-weight:700" }, "📦 极光离线 ZIP 归档与文件体检工坊"),
      h("div", { style: "font-size:11px;opacity:0.72" }, "纯前端 PKZIP 解包/打包 · Magic Bytes 真实格式识别 · Hex 查看器 · BOM/CRLF 清洗"),
    );

    const tabs = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
    const tabList: Array<{ id: ZipTab; label: string }> = [
      { id: "inspect", label: "📂 ZIP 解包浏览器" },
      { id: "build", label: "🗜 ZIP 打包构建" },
      { id: "binary", label: "🔬 文件体检 & Hex/换行" },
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

    const body = h("div", { style: "flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px" });
    root.appendChild(body);

    if (activeTab === "inspect") {
      const bar = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });
      const fileInp = h("input", { type: "file", accept: ".zip,.docx,.xlsx,.pptx,.jar,.apk,application/zip", style: "display:none" });
      fileInp.addEventListener("change", () => {
        const f = fileInp.files?.[0];
        if (f) void handleOpenZipFile(f);
        fileInp.value = "";
      });
      const openBtn = h("button", { type: "button", style: btnStyle(true) }, "📂 打开本地 ZIP / DOCX / XLSX");
      openBtn.addEventListener("click", () => fileInp.click());
      const demoBtn = h("button", { type: "button", style: btnStyle(false) }, "✨ 生成演示 ZIP");
      demoBtn.addEventListener("click", () => void loadDemoZip());
      bar.append(fileInp, openBtn, demoBtn);

      if (parsedZip) {
        const noteBtn = h("button", { type: "button", style: btnStyle(false) }, "📝 存目录清单到 Notes");
        noteBtn.addEventListener("click", () => {
          if (!parsedZip) return;
          const md = [
            `# 📦 ZIP 归档目录清单 · ${zipFileName}`,
            "",
            `- 文件总数：${parsedZip.entries.length} · 原始体积：${fmtBytes(parsedZip.totalUncompressed)} · 压缩后：${fmtBytes(parsedZip.totalCompressed)}（节省 ${parsedZip.overallSavedPct}%）`,
            "",
            "| 路径 | 算法 | 原始大小 | 压缩大小 | 节省 | CRC-32 |",
            "| --- | --- | ---: | ---: | ---: | --- |",
            ...parsedZip.entries.map(
              (e) =>
                `| \`${e.name}\` | ${e.methodLabel} | ${fmtBytes(e.uncompressedSize)} | ${fmtBytes(e.compressedSize)} | ${e.compressionRatioPct}% | \`${e.crc.toString(16).padStart(8, "0")}\` |`,
            ),
          ].join("\n");
          saveMarkdownToNotes({ title: `ZIP 清单 · ${zipFileName}`, body: md, tags: ["文件归档", "ZIP"] });
          ctx.toast("已将 ZIP 清单存入 Guandao Notes");
        });
        bar.appendChild(noteBtn);
      }
      body.appendChild(bar);

      if (!parsedZip) {
        body.appendChild(
          h(
            "div",
            {
              style:
                "padding:28px 16px;text-align:center;border-radius:12px;border:1px dashed rgba(148,163,184,0.34);background:rgba(15,23,42,0.36);font-size:13px;opacity:0.84",
            },
            "上传任意本地 .zip / .docx / .xlsx / .jar 文件，或点击「生成演示 ZIP」立即离线透视内部文件、验证 CRC-32 并提取任意单文件。",
          ),
        );
        return;
      }

      const summary = h("div", {
        style:
          "display:grid;grid-template-columns:repeat(4,1fr);gap:8px",
      });
      for (const [k, v] of [
        ["归档文件名", zipFileName],
        ["条目数量", `${parsedZip.entries.length} 项`],
        ["原始 / 压缩体积", `${fmtBytes(parsedZip.totalUncompressed)} → ${fmtBytes(parsedZip.totalCompressed)}`],
        ["综合压缩率", `节省 ${parsedZip.overallSavedPct}%`],
      ]) {
        const c = h("div", { style: "padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2)" });
        c.append(
          h("div", { style: "font-size:11px;opacity:0.72" }, k),
          h("div", { style: "font-size:12.5px;font-weight:700;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, v),
        );
        summary.appendChild(c);
      }
      body.appendChild(summary);

      const split = h("div", { style: "display:grid;grid-template-columns:1.15fr 1fr;gap:10px;flex:1;min-height:280px" });
      const listBox = h("div", {
        style:
          "overflow:auto;border-radius:11px;border:1px solid rgba(148,163,184,0.22);background:rgba(15,23,42,0.44);padding:8px;display:flex;flex-direction:column;gap:5px;max-height:360px",
      });
      for (const entry of parsedZip.entries) {
        const row = h("div", {
          style:
            "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.035);font-size:11.5px",
        });
        const left = h("div", { style: "min-width:0;flex:1" });
        left.append(
          h("div", { style: "font-family:ui-monospace,monospace;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, `${entry.isDirectory ? "📁" : "📄"} ${entry.name}`),
          h("div", { style: "font-size:10.5px;opacity:0.72" }, `${entry.methodLabel} · ${fmtBytes(entry.uncompressedSize)} → ${fmtBytes(entry.compressedSize)} · CRC ${entry.crc.toString(16).padStart(8, "0")}`),
        );
        const acts = h("div", { style: "display:flex;gap:5px" });
        if (!entry.isDirectory) {
          const pvBtn = h("button", { type: "button", style: btnStyle(false) }, "预览");
          pvBtn.addEventListener("click", () => void previewEntry(entry));
          const dlBtn = h("button", { type: "button", style: btnStyle(true) }, "提取");
          dlBtn.addEventListener("click", () => void downloadEntry(entry));
          acts.append(pvBtn, dlBtn);
        }
        row.append(left, acts);
        listBox.appendChild(row);
      }

      const previewBox = h("div", {
        style:
          "display:flex;flex-direction:column;gap:6px;border-radius:11px;border:1px solid rgba(148,163,184,0.22);background:rgba(2,6,23,0.52);padding:10px;max-height:360px;overflow:hidden",
      });
      previewBox.appendChild(
        h("div", { style: "font-size:11.5px;font-weight:700;color:#7dd3fc" }, previewName || "点击左侧任意文件的「预览」在线查看内容"),
      );
      const pre = h(
        "pre",
        {
          style:
            "flex:1;margin:0;overflow:auto;font:11.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;opacity:0.92",
        },
        previewText || "支持 UTF-8 文本/代码/JSON 直接预览，以及二进制文件前 512 字节 Hex 预览。",
      );
      previewBox.appendChild(pre);
      split.append(listBox, previewBox);
      body.appendChild(split);
      return;
    }

    if (activeTab === "build") {
      const bar = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });
      const multiInp = h("input", { type: "file", multiple: "true", style: "display:none" });
      multiInp.addEventListener("change", () => {
        const files = Array.from(multiInp.files || []);
        multiInp.value = "";
        void (async () => {
          for (const f of files) {
            const buf = await f.arrayBuffer();
            buildItems.push({ name: f.name, data: new Uint8Array(buf), lastModified: new Date(f.lastModified) });
          }
          render();
        })();
      });
      const addFilesBtn = h("button", { type: "button", style: btnStyle(false) }, "＋ 添加本地文件");
      addFilesBtn.addEventListener("click", () => multiInp.click());

      const nameInp = h("input", { type: "text", value: buildArchiveName, placeholder: "输出文件名 .zip", style: `${inpStyle};width:180px` });
      nameInp.addEventListener("input", () => {
        buildArchiveName = nameInp.value;
      });
      const compToggle = h("button", { type: "button", style: btnStyle(buildCompress) }, buildCompress ? "🗜 DEFLATE 压缩" : "📁 STORE 仅打包");
      compToggle.addEventListener("click", () => {
        buildCompress = !buildCompress;
        render();
      });
      const buildBtn = h("button", { type: "button", style: btnStyle(true) }, "⬇ 构建并下载 .zip");
      buildBtn.addEventListener("click", () => {
        if (!buildItems.length) {
          ctx.toast("请先添加至少 1 个待打包文件");
          return;
        }
        void (async () => {
          const out = await createZipArchive(buildItems, { compress: buildCompress });
          const fname = (buildArchiveName.trim() || "archive.zip").endsWith(".zip")
            ? buildArchiveName.trim()
            : `${buildArchiveName.trim()}.zip`;
          downloadBlob(fname, u8ToBlob(out, "application/zip"));
          ctx.toast(`已构建 ${fname}（${fmtBytes(out.length)}）`);
        })();
      });
      bar.append(multiInp, addFilesBtn, nameInp, compToggle, buildBtn);
      body.appendChild(bar);

      // Quick add virtual text file form
      const vForm = h("form", {
        style:
          "display:flex;gap:6px;flex-wrap:wrap;padding:9px 10px;border-radius:10px;background:rgba(15,23,42,0.44);border:1px solid rgba(148,163,184,0.2)",
      });
      const vPath = h("input", { type: "text", placeholder: "新建文本路径（如 notes/todo.md）", style: `${inpStyle};width:210px` });
      const vBody = h("input", { type: "text", placeholder: "文件内容文本…", style: `${inpStyle};flex:1;min-width:180px` });
      const vAdd = h("button", { type: "submit", style: btnStyle(false) }, "＋ 添加文本文件");
      vForm.append(vPath, vBody, vAdd);
      vForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = vPath.value.trim();
        if (!name) return;
        buildItems.push({ name, data: enc.encode(vBody.value) });
        vPath.value = "";
        vBody.value = "";
        render();
      });
      body.appendChild(vForm);

      const totalRaw = buildItems.reduce((s, x) => s + x.data.length, 0);
      body.appendChild(h("div", { style: "font-size:12px;opacity:0.8" }, `待打包清单：共 ${buildItems.length} 个文件，原始总大小 ${fmtBytes(totalRaw)}`));

      const list = h("div", { style: "display:flex;flex-direction:column;gap:5px" });
      buildItems.forEach((it, idx) => {
        const row = h("div", {
          style:
            "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;border-radius:9px;background:rgba(255,255,255,0.04);font-size:12px",
        });
        row.append(
          h("span", { style: "font-family:ui-monospace,monospace" }, `📄 ${it.name}`),
          h("span", { style: "margin-left:auto;opacity:0.75;font-family:ui-monospace,monospace" }, `${fmtBytes(it.data.length)} · CRC ${crc32(it.data).toString(16).padStart(8, "0")}`),
        );
        const rm = h("button", { type: "button", style: "border:0;background:rgba(244,63,94,0.2);color:#fda4af;border-radius:6px;padding:3px 8px;cursor:pointer;font-size:11px" }, "移除");
        rm.addEventListener("click", () => {
          buildItems.splice(idx, 1);
          render();
        });
        row.appendChild(rm);
        list.appendChild(row);
      });
      body.appendChild(list);
      return;
    }

    // Tab 3: Binary / Magic Bytes / Hex / Line Ending Cleaner
    const top = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" });
    const anyFileInp = h("input", { type: "file", style: "display:none" });
    anyFileInp.addEventListener("change", () => {
      const f = anyFileInp.files?.[0];
      if (!f) return;
      void (async () => {
        const buf = await f.arrayBuffer();
        binFileName = f.name;
        binBytes = new Uint8Array(buf);
        hexOffset = 0;
        ctx.toast(`已载入 ${f.name}（${fmtBytes(binBytes.length)}）`);
        render();
      })();
      anyFileInp.value = "";
    });
    const pickBtn = h("button", { type: "button", style: btnStyle(true) }, "📂 选择任意本地文件体检");
    pickBtn.addEventListener("click", () => anyFileInp.click());
    top.append(anyFileInp, pickBtn);
    body.appendChild(top);

    const sig = detectFileSignature(binBytes);
    const fileCrc = crc32(binBytes).toString(16).padStart(8, "0").toUpperCase();
    const infoGrid = h("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px" });
    for (const [k, v] of [
      ["文件名 / 体积", `${binFileName} · ${fmtBytes(binBytes.length)}`],
      ["真实魔数格式", sig.format],
      ["MIME 类型", sig.mime],
      ["首 8 字节 Magic Hex", sig.magicHex || "(空)"],
      ["IEEE CRC-32", `0x${fileCrc}`],
      ["诊断说明", sig.note],
    ]) {
      const c = h("div", { style: "padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);border:1px solid rgba(148,163,184,0.2)" });
      c.append(
        h("div", { style: "font-size:11px;opacity:0.72" }, k),
        h("div", { style: "font-size:12px;font-weight:700;margin-top:2px;word-break:break-all" }, v),
      );
      infoGrid.appendChild(c);
    }
    body.appendChild(infoGrid);

    // If text file, show BOM & CRLF/LF diagnostics + 1-click converter
    if (sig.category === "text") {
      const diag = analyzeTextBytes(binBytes);
      const tBox = h("div", {
        style:
          "padding:10px 12px;border-radius:10px;background:rgba(56,189,248,0.09);border:1px solid rgba(56,189,248,0.3);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap",
      });
      tBox.appendChild(
        h(
          "div",
          { style: "font-size:12px;line-height:1.5" },
          `📝 文本体检：${diag.lineEndingStyle}（LF=${diag.lfCount} · CRLF=${diag.crlfCount} · CR=${diag.crCount}）· UTF-8 BOM：${diag.hasUtf8Bom ? "⚠️ 存在" : "✅ 无"} · 共 ${diag.lineCount} 行 · 行尾多余空格 ${diag.trailingSpaceLines} 行`,
        ),
      );
      const acts = h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" });
      const toLfBtn = h("button", { type: "button", style: btnStyle(true) }, "🧹 转 Unix LF + 去 BOM & 行尾空格");
      toLfBtn.addEventListener("click", () => {
        const cleaned = normalizeLineEndings(dec.decode(binBytes), "lf", true);
        downloadBlob(`lf-${binFileName}`, new Blob([cleaned], { type: "text/plain;charset=utf-8" }));
        ctx.toast("已清洗并导出 LF 无 BOM 文件");
      });
      const toCrlfBtn = h("button", { type: "button", style: btnStyle(false) }, "转 Windows CRLF 下载");
      toCrlfBtn.addEventListener("click", () => {
        const cleaned = normalizeLineEndings(dec.decode(binBytes), "crlf", true);
        downloadBlob(`crlf-${binFileName}`, new Blob([cleaned], { type: "text/plain;charset=utf-8" }));
        ctx.toast("已转换并导出 CRLF 文件");
      });
      acts.append(toLfBtn, toCrlfBtn);
      tBox.appendChild(acts);
      body.appendChild(tBox);
    }

    // Hex viewer with pagination
    const pageBytes = 512;
    const hexBar = h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" });
    hexBar.appendChild(
      h(
        "strong",
        { style: "font-size:12px" },
        `十六进制 Hex 查看器（偏移 0x${hexOffset.toString(16).padStart(8, "0")} ~ 0x${Math.min(binBytes.length, hexOffset + pageBytes).toString(16).padStart(8, "0")} / ${fmtBytes(binBytes.length)}）`,
      ),
    );
    const nav = h("div", { style: "display:flex;gap:6px" });
    const prevBtn = h("button", { type: "button", style: btnStyle(false) }, "← 上一页");
    prevBtn.addEventListener("click", () => {
      hexOffset = Math.max(0, hexOffset - pageBytes);
      render();
    });
    const nextBtn = h("button", { type: "button", style: btnStyle(false) }, "下一页 →");
    nextBtn.addEventListener("click", () => {
      if (hexOffset + pageBytes < binBytes.length) {
        hexOffset += pageBytes;
        render();
      }
    });
    nav.append(prevBtn, nextBtn);
    hexBar.appendChild(nav);
    body.appendChild(hexBar);

    const hexPre = h(
      "pre",
      {
        style:
          "margin:0;padding:10px 12px;border-radius:10px;background:rgba(2,6,23,0.62);border:1px solid rgba(148,163,184,0.22);font:11.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;max-height:280px;color:#cbd5e1",
      },
      formatHexDump(binBytes, hexOffset, pageBytes).join("\n") || "(空文件)",
    );
    body.appendChild(hexPre);
  }

  render();
  return () => {};
}
