/**
 * Guandao OS 1.8 · 极光离线 PDF 与证件安全水印拼版工坊（Aurora PDF & Print Composer）
 *
 * 100% 浏览器本地离线运行，绝不上传任何图片或隐私证件，零 HTML/URL 安全汇：
 * - 模式 1（多图合卷转 PDF）：拖放/选择多张照片（作业/发票/讲义/扫描件），自由排序/旋转/设页边距与页码、压缩质量，实时 Canvas 预览并编译为标准二进制 `.pdf`
 * - 模式 2（证件正反面安全水印 A4 拼版）：上传证件正反面（或生成演示样图），自动按国标证件比例居中排入 A4 纸，支持自定义防盗用斜向水印（如「仅供 XX 业务办理使用，他用无效」）、黑白复印件滤镜，一键导出标准 A4 `.pdf` 或高清 `.png`
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import {
  buildPdfFromJpegs,
  computeFitRect,
  dataUrlToBytes,
  PAGE_SIZES_PT,
  type PdfJpegPage,
  type PdfPagePreset,
} from "./pdf-engine";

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

interface LoadedImageItem {
  id: string;
  name: string;
  bitmap: ImageBitmap;
  rotation: 0 | 90 | 180 | 270;
}

/** 生成用于演示或测试的离线合成图像（无需用户上传即可立即体验） */
async function createDemoBitmap(
  label: string,
  subtitle: string,
  accentA: string,
  accentB: string,
): Promise<ImageBitmap> {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 568;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, c.width, c.height);
  grad.addColorStop(0, accentA);
  grad.addColorStop(1, accentB);
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(255,255,255,0.45)";
  g.lineWidth = 6;
  g.strokeRect(24, 24, c.width - 48, c.height - 48);

  g.fillStyle = "#ffffff";
  g.font = "700 42px system-ui,sans-serif";
  g.fillText(label, 64, 150);
  g.font = "400 26px system-ui,sans-serif";
  g.fillStyle = "rgba(255,255,255,0.88)";
  g.fillText(subtitle, 64, 215);
  g.font = "500 20px ui-monospace,monospace";
  g.fillText("GUANDAO OS · 100% LOCAL OFFLINE SAMPLE", 64, 495);

  const blob = await new Promise<Blob>((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("生成样图失败"))), "image/png");
  });
  return createImageBitmap(blob);
}

function drawWatermarkGrid(
  g: CanvasRenderingContext2D,
  w: number,
  hPx: number,
  text: string,
  opacity: number,
) {
  const cleaned = text.trim();
  if (!cleaned) return;
  g.save();
  g.fillStyle = `rgba(15, 23, 42, ${Math.max(0.05, Math.min(0.6, opacity))})`;
  g.font = `600 ${Math.round(w * 0.026)}px system-ui,sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.translate(w / 2, hPx / 2);
  g.rotate((-28 * Math.PI) / 180);
  const stepX = Math.max(260, cleaned.length * Math.round(w * 0.028) + 90);
  const stepY = Math.round(hPx * 0.13);
  for (let y = -hPx; y <= hPx; y += stepY) {
    for (let x = -w; x <= w; x += stepX) {
      g.fillText(cleaned, x, y);
    }
  }
  g.restore();
}

function renderSinglePageCanvas(
  item: LoadedImageItem,
  opts: {
    preset: PdfPagePreset;
    marginPx: number;
    pageNumber?: string;
    watermark?: string;
    grayscale?: boolean;
  },
): { canvas: HTMLCanvasElement; pageWidthPt: number; pageHeightPt: number } {
  const rotVertical = item.rotation === 90 || item.rotation === 270;
  const effW = rotVertical ? item.bitmap.height : item.bitmap.width;
  const effH = rotVertical ? item.bitmap.width : item.bitmap.height;

  let canvasW = 1240; // ~150 DPI A4
  let canvasH = 1754;
  let pageWidthPt = PAGE_SIZES_PT.a4.width;
  let pageHeightPt = PAGE_SIZES_PT.a4.height;

  if (opts.preset === "letter") {
    canvasW = 1275;
    canvasH = 1650;
    pageWidthPt = PAGE_SIZES_PT.letter.width;
    pageHeightPt = PAGE_SIZES_PT.letter.height;
  } else if (opts.preset === "auto") {
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(effW, effH));
    canvasW = Math.max(400, Math.round(effW * scale) + opts.marginPx * 2);
    canvasH = Math.max(400, Math.round(effH * scale) + opts.marginPx * 2);
    pageWidthPt = (canvasW * 72) / 150;
    pageHeightPt = (canvasH * 72) / 150;
  }

  const c = document.createElement("canvas");
  c.width = canvasW;
  c.height = canvasH;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, canvasW, canvasH);

  const fit = computeFitRect(effW, effH, canvasW, canvasH, opts.marginPx);
  g.save();
  if (opts.grayscale) g.filter = "grayscale(100%) contrast(108%)";
  g.translate(fit.x + fit.w / 2, fit.y + fit.h / 2);
  g.rotate((item.rotation * Math.PI) / 180);
  if (rotVertical) {
    g.drawImage(item.bitmap, -fit.h / 2, -fit.w / 2, fit.h, fit.w);
  } else {
    g.drawImage(item.bitmap, -fit.w / 2, -fit.h / 2, fit.w, fit.h);
  }
  g.restore();

  if (opts.watermark) drawWatermarkGrid(g, canvasW, canvasH, opts.watermark, 0.16);
  if (opts.pageNumber) {
    g.fillStyle = "#64748b";
    g.font = "500 24px system-ui,sans-serif";
    g.textAlign = "center";
    g.fillText(opts.pageNumber, canvasW / 2, canvasH - 28);
  }
  return { canvas: c, pageWidthPt, pageHeightPt };
}

function renderIdCardA4Canvas(opts: {
  front: ImageBitmap | null;
  back: ImageBitmap | null;
  watermark: string;
  opacity: number;
  grayscale: boolean;
  caption: string;
}): HTMLCanvasElement {
  // 150 DPI A4: 1240 x 1754
  const W = 1240;
  const H = 1754;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);

  // Real ID card size at 150 DPI: 85.6mm x 54.0mm ≈ 506px x 319px (slightly enlarged 1.18x for crisp print readability)
  const cardW = 600;
  const cardH = 378;
  const cardX = Math.round((W - cardW) / 2);
  const topY = 340;
  const botY = 920;

  const drawSlot = (bmp: ImageBitmap | null, y: number, label: string) => {
    g.save();
    g.strokeStyle = "#cbd5e1";
    g.lineWidth = 2;
    g.setLineDash([8, 6]);
    g.strokeRect(cardX, y, cardW, cardH);
    g.setLineDash([]);
    if (bmp) {
      if (opts.grayscale) g.filter = "grayscale(100%) contrast(112%)";
      const fit = computeFitRect(bmp.width, bmp.height, cardW, cardH, 6);
      g.drawImage(bmp, cardX + fit.x, y + fit.y, fit.w, fit.h);
    } else {
      g.fillStyle = "#f8fafc";
      g.fillRect(cardX + 2, y + 2, cardW - 4, cardH - 4);
      g.fillStyle = "#94a3b8";
      g.font = "500 28px system-ui,sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(label, cardX + cardW / 2, y + cardH / 2);
    }
    g.restore();
  };

  drawSlot(opts.front, topY, "请上传证件正面照片");
  drawSlot(opts.back, botY, "请上传证件反面照片");

  if (opts.caption.trim()) {
    g.fillStyle = "#475569";
    g.font = "500 24px system-ui,sans-serif";
    g.textAlign = "center";
    g.fillText(opts.caption.trim(), W / 2, 1460);
  }

  drawWatermarkGrid(g, W, H, opts.watermark, opts.opacity);
  return c;
}

export function renderPdfStudio(): string {
  return `<div data-pdfstudio-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initPdfStudio(win: HTMLElement, ctx: Ctx): () => void {
  const root = win.querySelector<HTMLElement>("[data-pdfstudio-root]");
  if (!root) return () => {};
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  let mode: "merge" | "idcard" = "merge";
  const items: LoadedImageItem[] = [];
  let selectedIdx = 0;
  let preset: PdfPagePreset = "a4";
  let quality = 0.86;
  let marginPx = 48;
  let addPageNum = true;
  let mergeWatermark = "";
  let mergeGray = false;

  // ID Card mode state
  let idFront: ImageBitmap | null = null;
  let idBack: ImageBitmap | null = null;
  let idWatermark = "仅供 XX 业务办理使用，他用无效";
  let idOpacity = 0.18;
  let idGray = false;
  let idCaption = "本地离线拼版生成 · 隐私照片未离开您的设备";

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const topBar = h("div");
  topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const tabRow = h("div");
  tabRow.style.cssText = "display:flex;gap:6px;";
  const mergeTabBtn = h("button", { type: "button" }, "📚 多图合卷转 PDF");
  const idTabBtn = h("button", { type: "button" }, "🪪 证件安全水印 A4 拼版");
  const tabCss =
    "padding:5px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;cursor:pointer;";
  mergeTabBtn.style.cssText = tabCss;
  idTabBtn.style.cssText = tabCss;
  mergeTabBtn.addEventListener("click", () => {
    mode = "merge";
    render();
  });
  idTabBtn.addEventListener("click", () => {
    mode = "idcard";
    render();
  });
  tabRow.append(mergeTabBtn, idTabBtn);

  const privacyBadge = h("span", undefined, "🔒 100% 本地离线编译 · 图片绝不上传服务器");
  privacyBadge.style.cssText =
    "font-size:11.5px;padding:3px 10px;border-radius:999px;background:rgba(16,185,129,.18);border:1px solid rgba(16,185,129,.35);";
  topBar.append(tabRow, privacyBadge);

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;";
  shell.append(topBar, body);
  root.append(shell);

  const btnCss =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const primaryCss =
    "padding:6px 14px;border-radius:9px;border:0;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";

  async function addFiles(files: FileList | File[]) {
    let added = 0;
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      try {
        const bitmap = await createImageBitmap(f);
        items.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          bitmap,
          rotation: 0,
        });
        added++;
      } catch {
        // skip unreadable image
      }
    }
    if (added > 0) {
      selectedIdx = Math.min(selectedIdx, items.length - 1);
      toast(`已添加 ${added} 张图片`);
      render();
    }
  }

  function renderMergeMode() {
    const fileInput = h("input", { type: "file", accept: "image/*", multiple: "true" });
    fileInput.style.display = "none";
    fileInput.addEventListener("change", () => {
      if (fileInput.files?.length) addFiles(fileInput.files);
      fileInput.value = "";
    });

    const toolbar = h("div");
    toolbar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const addBtn = h("button", { type: "button" }, "＋ 添加图片");
    addBtn.style.cssText = btnCss;
    addBtn.addEventListener("click", () => fileInput.click());

    const demoBtn = h("button", { type: "button" }, "✨ 添加演示页");
    demoBtn.style.cssText = btnCss;
    demoBtn.addEventListener("click", async () => {
      const idx = items.length + 1;
      const bmp = await createDemoBitmap(
        `第 ${idx} 页 · 演示文档`,
        `创建于 ${new Date().toLocaleTimeString()} · 支持旋转、排序与水印`,
        idx % 2 === 1 ? "#0284c7" : "#7c3aed",
        idx % 2 === 1 ? "#1e293b" : "#0f172a",
      );
      items.push({ id: `demo-${Date.now()}`, name: `demo-page-${idx}.png`, bitmap: bmp, rotation: 0 });
      selectedIdx = items.length - 1;
      render();
    });

    const presetSel = h("select");
    presetSel.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
    for (const o of [
      { v: "a4", l: "A4 纵向" },
      { v: "letter", l: "US Letter" },
      { v: "auto", l: "按图片自适应" },
    ]) {
      const opt = h("option", { value: o.v }, o.l);
      if (o.v === preset) opt.selected = true;
      presetSel.append(opt);
    }
    presetSel.addEventListener("change", () => {
      preset = presetSel.value as PdfPagePreset;
      render();
    });

    const wmInput = h("input", {
      type: "text",
      value: mergeWatermark,
      placeholder: "可选页面水印（如：内部资料）",
    });
    wmInput.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.3);color:inherit;font:inherit;font-size:12px;width:165px;";
    wmInput.addEventListener("input", () => {
      mergeWatermark = wmInput.value;
      updatePreview();
    });

    const pgToggle = h("label");
    pgToggle.style.cssText = "display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;";
    const pgCb = h("input", { type: "checkbox" });
    pgCb.checked = addPageNum;
    pgCb.addEventListener("change", () => {
      addPageNum = pgCb.checked;
      updatePreview();
    });
    pgToggle.append(pgCb, h("span", undefined, "页码"));

    const grayToggle = h("label");
    grayToggle.style.cssText = "display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;";
    const grayCb = h("input", { type: "checkbox" });
    grayCb.checked = mergeGray;
    grayCb.addEventListener("change", () => {
      mergeGray = grayCb.checked;
      updatePreview();
    });
    grayToggle.append(grayCb, h("span", undefined, "黑白扫描"));

    const exportBtn = h("button", { type: "button" }, `⬇ 生成 PDF（${items.length} 页）`);
    exportBtn.style.cssText = primaryCss;
    exportBtn.addEventListener("click", () => {
      if (!items.length) {
        toast("请先添加至少 1 张图片");
        return;
      }
      try {
        const pdfPages: PdfJpegPage[] = items.map((item, idx) => {
          const { canvas, pageWidthPt, pageHeightPt } = renderSinglePageCanvas(item, {
            preset,
            marginPx,
            pageNumber: addPageNum ? `- ${idx + 1} / ${items.length} -` : undefined,
            watermark: mergeWatermark,
            grayscale: mergeGray,
          });
          const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", quality));
          return {
            jpegBytes,
            pixelWidth: canvas.width,
            pixelHeight: canvas.height,
            pageWidthPt,
            pageHeightPt,
          };
        });
        const pdfBytes = buildPdfFromJpegs(pdfPages, { title: "Guandao Merged PDF" });
        const pdfBuffer = pdfBytes.buffer.slice(
          pdfBytes.byteOffset,
          pdfBytes.byteOffset + pdfBytes.byteLength,
        ) as ArrayBuffer;
        downloadBlob(
          `guandao-bundle-${Date.now()}.pdf`,
          new Blob([pdfBuffer], { type: "application/pdf" }),
        );
        toast(`已离线编译 ${items.length} 页 PDF（${Math.round(pdfBytes.length / 1024)} KB）`);
      } catch (err) {
        toast(`编译 PDF 失败：${err instanceof Error ? err.message : "未知错误"}`);
      }
    });

    toolbar.append(addBtn, demoBtn, presetSel, wmInput, pgToggle, grayToggle, exportBtn, fileInput);

    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:260px 1fr;gap:12px;flex:1;min-height:320px;";

    // Left page list (supports drag/drop)
    const listCol = h("div");
    listCol.style.cssText =
      "display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:rgba(15,23,42,.24);border:1px dashed rgba(148,163,184,.32);overflow:auto;";
    listCol.addEventListener("dragover", (e) => e.preventDefault());
    listCol.addEventListener("drop", (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
    });

    if (!items.length) {
      const empty = h("div", undefined, "将 PNG / JPG / WebP 图片拖放到此处，或点击「＋ 添加图片」「✨ 添加演示页」。");
      empty.style.cssText = "font-size:12px;opacity:.75;padding:18px 8px;text-align:center;line-height:1.6;";
      listCol.append(empty);
    } else {
      items.forEach((it, idx) => {
        const row = h("div");
        const on = idx === selectedIdx;
        row.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:9px;background:${on ? "rgba(14,165,233,.24)" : "rgba(255,255,255,.04)"};border:1px solid ${on ? "rgba(14,165,233,.55)" : "rgba(148,163,184,.18)"};cursor:pointer;`;
        row.addEventListener("click", () => {
          selectedIdx = idx;
          render();
        });
        const label = h("div", undefined, `${idx + 1}. ${it.name}`);
        label.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;flex:1;";

        const ops = h("div");
        ops.style.cssText = "display:flex;gap:3px;flex-shrink:0;";
        const mkMini = (txt: string, title: string, fn: () => void) => {
          const b = h("button", { type: "button", title }, txt);
          b.style.cssText =
            "padding:2px 5px;border-radius:6px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.35);color:inherit;font-size:11px;cursor:pointer;";
          b.addEventListener("click", (ev) => {
            ev.stopPropagation();
            fn();
          });
          return b;
        };
        ops.append(
          mkMini("↑", "上移", () => {
            if (idx > 0) {
              [items[idx - 1], items[idx]] = [items[idx], items[idx - 1]];
              selectedIdx = idx - 1;
              render();
            }
          }),
          mkMini("↻", "旋转 90°", () => {
            it.rotation = ((it.rotation + 90) % 360) as LoadedImageItem["rotation"];
            render();
          }),
          mkMini("×", "移除", () => {
            it.bitmap.close();
            items.splice(idx, 1);
            selectedIdx = Math.max(0, Math.min(selectedIdx, items.length - 1));
            render();
          }),
        );
        row.append(label, ops);
        listCol.append(row);
      });
    }

    // Right live preview canvas
    const prevWrap = h("div");
    prevWrap.style.cssText =
      "display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.2);overflow:auto;";
    const prevCanvas = h("canvas");
    prevCanvas.style.cssText =
      "max-width:100%;max-height:420px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.35);background:#fff;";
    prevWrap.append(prevCanvas);

    function updatePreview() {
      const cur = items[selectedIdx];
      if (!cur) {
        prevCanvas.width = 420;
        prevCanvas.height = 300;
        const g = prevCanvas.getContext("2d")!;
        g.fillStyle = "#1e293b";
        g.fillRect(0, 0, 420, 300);
        g.fillStyle = "#94a3b8";
        g.font = "500 14px system-ui";
        g.textAlign = "center";
        g.fillText("添加图片后此处实时预览 PDF 排版效果", 210, 154);
        return;
      }
      const { canvas } = renderSinglePageCanvas(cur, {
        preset,
        marginPx,
        pageNumber: addPageNum ? `- ${selectedIdx + 1} / ${items.length} -` : undefined,
        watermark: mergeWatermark,
        grayscale: mergeGray,
      });
      prevCanvas.width = canvas.width;
      prevCanvas.height = canvas.height;
      prevCanvas.getContext("2d")!.drawImage(canvas, 0, 0);
    }

    updatePreview();
    split.append(listCol, prevWrap);
    body.append(toolbar, split);
  }

  function renderIdCardMode() {
    const frontInput = h("input", { type: "file", accept: "image/*" });
    const backInput = h("input", { type: "file", accept: "image/*" });
    frontInput.style.display = "none";
    backInput.style.display = "none";
    frontInput.addEventListener("change", async () => {
      const f = frontInput.files?.[0];
      if (!f) return;
      idFront?.close();
      idFront = await createImageBitmap(f);
      toast("已载入正面图片（仅存本机内存）");
      updateIdPreview();
      frontInput.value = "";
    });
    backInput.addEventListener("change", async () => {
      const f = backInput.files?.[0];
      if (!f) return;
      idBack?.close();
      idBack = await createImageBitmap(f);
      toast("已载入反面图片（仅存本机内存）");
      updateIdPreview();
      backInput.value = "";
    });

    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:280px 1fr;gap:12px;flex:1;min-height:360px;";

    const ctrlCol = h("div");
    ctrlCol.style.cssText =
      "display:flex;flex-direction:column;gap:9px;padding:12px;border-radius:12px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.22);";

    const uploadRow = h("div");
    uploadRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;";
    const upFront = h("button", { type: "button" }, "📷 上传正面");
    upFront.style.cssText = btnCss;
    upFront.addEventListener("click", () => frontInput.click());
    const upBack = h("button", { type: "button" }, "📷 上传反面");
    upBack.style.cssText = btnCss;
    upBack.addEventListener("click", () => backInput.click());
    uploadRow.append(upFront, upBack);

    const sampleBtn = h("button", { type: "button" }, "✨ 生成演示证件样图");
    sampleBtn.style.cssText = btnCss;
    sampleBtn.addEventListener("click", async () => {
      idFront?.close();
      idBack?.close();
      idFront = await createDemoBitmap("示例证件 · 正面", "姓名：林星河  ·  用途演示样本", "#0369a1", "#1e3a8a");
      idBack = await createDemoBitmap("示例证件 · 反面", "签发机关：极光社区演示中心", "#0f766e", "#1e293b");
      toast("已生成演示证件样图");
      updateIdPreview();
    });

    const wmLabel = h("label", undefined, "防盗用斜向水印文案：");
    wmLabel.style.cssText = "font-size:11.5px;opacity:.85;";
    const wmInput = h("input", { type: "text", value: idWatermark });
    wmInput.style.cssText =
      "padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.3);color:inherit;font:inherit;font-size:12px;";
    wmInput.addEventListener("input", () => {
      idWatermark = wmInput.value;
      updateIdPreview();
    });

    const opLabel = h("label", undefined, `水印浓度：${Math.round(idOpacity * 100)}%`);
    opLabel.style.cssText = "font-size:11.5px;opacity:.85;";
    const opRange = h("input", { type: "range", min: "8", max: "45", value: String(Math.round(idOpacity * 100)) });
    opRange.addEventListener("input", () => {
      idOpacity = Number(opRange.value) / 100;
      opLabel.textContent = `水印浓度：${opRange.value}%`;
      updateIdPreview();
    });

    const grayRow = h("label");
    grayRow.style.cssText = "display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;";
    const grayCb = h("input", { type: "checkbox" });
    grayCb.checked = idGray;
    grayCb.addEventListener("change", () => {
      idGray = grayCb.checked;
      updateIdPreview();
    });
    grayRow.append(grayCb, h("span", undefined, "黑白复印件效果（适合线下打印）"));

    const exportPdfBtn = h("button", { type: "button" }, "⬇ 导出 A4 标准 PDF");
    exportPdfBtn.style.cssText = primaryCss;
    exportPdfBtn.addEventListener("click", () => {
      const c = renderIdCardA4Canvas({
        front: idFront,
        back: idBack,
        watermark: idWatermark,
        opacity: idOpacity,
        grayscale: idGray,
        caption: idCaption,
      });
      const jpegBytes = dataUrlToBytes(c.toDataURL("image/jpeg", 0.92));
      const pdfBytes = buildPdfFromJpegs(
        [
          {
            jpegBytes,
            pixelWidth: c.width,
            pixelHeight: c.height,
            pageWidthPt: PAGE_SIZES_PT.a4.width,
            pageHeightPt: PAGE_SIZES_PT.a4.height,
          },
        ],
        { title: "ID Card A4 Sheet" },
      );
      const pdfBuffer = pdfBytes.buffer.slice(
        pdfBytes.byteOffset,
        pdfBytes.byteOffset + pdfBytes.byteLength,
      ) as ArrayBuffer;
      downloadBlob(`id-a4-watermarked-${Date.now()}.pdf`, new Blob([pdfBuffer], { type: "application/pdf" }));
      toast("已导出 A4 安全水印 PDF");
    });

    const exportPngBtn = h("button", { type: "button" }, "📷 导出高清 A4 PNG");
    exportPngBtn.style.cssText = btnCss;
    exportPngBtn.addEventListener("click", () => {
      const c = renderIdCardA4Canvas({
        front: idFront,
        back: idBack,
        watermark: idWatermark,
        opacity: idOpacity,
        grayscale: idGray,
        caption: idCaption,
      });
      c.toBlob((blob) => {
        if (!blob) return;
        downloadBlob(`id-a4-watermarked-${Date.now()}.png`, blob);
        toast("已导出 A4 安全水印 PNG");
      }, "image/png");
    });

    ctrlCol.append(
      uploadRow,
      sampleBtn,
      wmLabel,
      wmInput,
      opLabel,
      opRange,
      grayRow,
      exportPdfBtn,
      exportPngBtn,
      frontInput,
      backInput,
    );

    const prevWrap = h("div");
    prevWrap.style.cssText =
      "display:flex;align-items:center;justify-content:center;padding:12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.2);overflow:auto;";
    const prevCanvas = h("canvas");
    prevCanvas.style.cssText =
      "max-width:100%;max-height:440px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.38);background:#fff;";
    prevWrap.append(prevCanvas);

    function updateIdPreview() {
      const c = renderIdCardA4Canvas({
        front: idFront,
        back: idBack,
        watermark: idWatermark,
        opacity: idOpacity,
        grayscale: idGray,
        caption: idCaption,
      });
      prevCanvas.width = c.width;
      prevCanvas.height = c.height;
      prevCanvas.getContext("2d")!.drawImage(c, 0, 0);
    }

    updateIdPreview();
    split.append(ctrlCol, prevWrap);
    body.append(split);
  }

  function render() {
    mergeTabBtn.style.background = mode === "merge" ? "rgba(14,165,233,.28)" : "rgba(255,255,255,.06)";
    mergeTabBtn.style.borderColor = mode === "merge" ? "rgba(14,165,233,.6)" : "rgba(148,163,184,.28)";
    idTabBtn.style.background = mode === "idcard" ? "rgba(14,165,233,.28)" : "rgba(255,255,255,.06)";
    idTabBtn.style.borderColor = mode === "idcard" ? "rgba(14,165,233,.6)" : "rgba(148,163,184,.28)";
    body.replaceChildren();
    if (mode === "merge") renderMergeMode();
    else renderIdCardMode();
  }

  render();

  return () => {
    for (const it of items) it.bitmap.close();
    idFront?.close();
    idBack?.close();
  };
}
