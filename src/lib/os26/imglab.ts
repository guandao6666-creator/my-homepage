/**
 * Guandao OS 2.6 · Image Studio（像素与图片工坊）
 *
 * 100% 浏览器本地 Canvas 离线处理（图片绝不上传服务器）：
 * - 拖拽 / 选择本地图片（PNG / JPEG / WebP / GIF / SVG）
 * - 格式转换（WebP / PNG / JPEG）与质量滑杆、实时体积估算与压缩率
 * - 等比缩放 / 自定义尺寸、90° 旋转、水平 / 垂直翻转
 * - 实时色彩滤镜（原图 / 胶片复古 / 黑白高对比 / 鲜艳通透 / 冷调暮光 / 暖阳微光）
 * - 圆角裁切与渐变/纯色画布留白边框（适合快速制作分享配图）
 * - 一键下载成品或复制 Base64 Data URL
 */
import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { OS_SHORT_VERSION } from "../version";

export type ImageFormat = "image/webp" | "image/png" | "image/jpeg";
export type ImageFilterId = "none" | "vintage" | "bw" | "vivid" | "cool" | "warm";
export type ImageFrameId = "none" | "aurora" | "sunset" | "slate" | "paper";

export interface ImageTransform {
  width: number;
  height: number;
  format: ImageFormat;
  quality: number; // 0.1 ~ 1.0
  rotate: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  filter: ImageFilterId;
  radius: number; // 0 ~ 80 px
  frame: ImageFrameId;
  padding: number; // 0 ~ 120 px
}

export const FILTER_CSS: Record<ImageFilterId, { label: string; css: string }> = {
  none: { label: "原图", css: "none" },
  vintage: { label: "胶片复古", css: "sepia(0.32) contrast(1.08) saturate(0.92)" },
  bw: { label: "黑白高对比", css: "grayscale(1) contrast(1.22)" },
  vivid: { label: "鲜艳通透", css: "saturate(1.38) contrast(1.06) brightness(1.03)" },
  cool: { label: "冷调暮光", css: "hue-rotate(-14deg) saturate(1.12) contrast(1.05)" },
  warm: { label: "暖阳微光", css: "sepia(0.18) saturate(1.22) brightness(1.04)" },
};

export const FRAME_STYLES: Record<ImageFrameId, { label: string; stops: [string, string] | null }> = {
  none: { label: "无边框", stops: null },
  aurora: { label: "极光蓝紫", stops: ["#3a4bff", "#8a4fff"] },
  sunset: { label: "日落珊瑚", stops: ["#ff7675", "#fdcb6e"] },
  slate: { label: "暗夜磨砂", stops: ["#1b2234", "#2f3b56"] },
  paper: { label: "宣纸留白", stops: ["#f5f4ef", "#e7e5dc"] },
};

export function computeScaledSize(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  lockAspect: boolean,
  changed: "w" | "h",
): { width: number; height: number } {
  const safeSrcW = Math.max(1, Math.round(srcW));
  const safeSrcH = Math.max(1, Math.round(srcH));
  const clamp = (v: number) => Math.min(4096, Math.max(16, Math.round(v || 16)));
  if (!lockAspect) {
    return { width: clamp(targetW), height: clamp(targetH) };
  }
  const ratio = safeSrcW / safeSrcH;
  if (changed === "w") {
    const w = clamp(targetW);
    return { width: w, height: clamp(w / ratio) };
  }
  const h = clamp(targetH);
  return { width: clamp(h * ratio), height: h };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatSavings(originalBytes: number, outputBytes: number): string {
  if (!originalBytes || !outputBytes) return "—";
  const diff = originalBytes - outputBytes;
  const pct = Math.round((Math.abs(diff) / originalBytes) * 100);
  if (diff >= 0) return `减少 ${pct}%`;
  return `增加 ${pct}%`;
}

export function outputExtension(format: ImageFormat): string {
  if (format === "image/png") return "png";
  if (format === "image/jpeg") return "jpg";
  return "webp";
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const BTN =
  "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";
const INPUT =
  "padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.22);color:inherit;font:inherit;font-size:12px;outline:none;box-sizing:border-box";

export const renderImageStudio = () => `
  <div class="os26-imglab" style="display:flex;height:100%;padding:12px 14px;gap:12px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <button type="button" data-il-pick style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">选择图片</button>
        <button type="button" data-il-sample style="${BTN}">生成示例图</button>
        <button type="button" data-il-rotl style="${BTN}" title="逆时针旋转 90°">↺ 旋转</button>
        <button type="button" data-il-flipx style="${BTN}" title="水平翻转">⇄ 水平</button>
        <button type="button" data-il-flipy style="${BTN}" title="垂直翻转">⇅ 垂直</button>
        <button type="button" data-il-reset style="${BTN}">重置</button>
        <input type="file" data-il-file accept="image/*" hidden />
      </div>

      <div data-il-drop style="flex:1;min-height:0;border-radius:12px;border:1px dashed rgba(255,255,255,0.16);background:repeating-conic-gradient(rgba(255,255,255,0.04) 0% 25%, transparent 0% 50%) 50% / 16px 16px;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;padding:12px">
        <canvas data-il-canvas style="max-width:100%;max-height:100%;border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,0.35);display:none"></canvas>
        <div data-il-empty style="text-align:center;opacity:.75;font-size:13px;line-height:1.7">
          <div>拖拽任意本地图片到这里，或点击左上角「选择图片」</div>
          <div style="font-size:11.5px;opacity:.7">100% 本地离线 Canvas 处理，绝不上传服务器</div>
        </div>
      </div>

      <div data-il-meta style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;opacity:.82;flex-wrap:wrap">
        <span>等待载入图片…</span>
      </div>
    </div>

    <aside style="width:236px;flex-shrink:0;display:flex;flex-direction:column;gap:10px;padding:10px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);overflow:auto">
      <div style="font-size:12px;font-weight:600;opacity:.9">导出格式与压缩</div>
      <div style="display:flex;flex-direction:column;gap:6px;font-size:12px">
        <select data-il-format style="${INPUT}">
          <option value="image/webp">WebP（推荐 · 体积最小）</option>
          <option value="image/png">PNG（无损透明）</option>
          <option value="image/jpeg">JPEG（通用照片）</option>
        </select>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span style="display:flex;justify-content:space-between"><span>画质</span><b data-il-qval>88%</b></span>
          <input type="range" data-il-quality min="10" max="100" value="88" />
        </label>
      </div>

      <div style="font-size:12px;font-weight:600;opacity:.9;margin-top:2px">尺寸缩放</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
        <label style="display:flex;flex-direction:column;gap:3px;font-size:11px"><span>宽 (px)</span><input type="number" data-il-w min="16" max="4096" style="${INPUT}" /></label>
        <label style="display:flex;flex-direction:column;gap:3px;font-size:11px"><span>高 (px)</span><input type="number" data-il-h min="16" max="4096" style="${INPUT}" /></label>
      </div>
      <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;cursor:pointer">
        <input type="checkbox" data-il-lock checked /> 锁定原始宽高比
      </label>

      <div style="font-size:12px;font-weight:600;opacity:.9;margin-top:2px">滤镜与风格</div>
      <select data-il-filter style="${INPUT}">
        <option value="none">原图</option>
        <option value="vintage">胶片复古</option>
        <option value="bw">黑白高对比</option>
        <option value="vivid">鲜艳通透</option>
        <option value="cool">冷调暮光</option>
        <option value="warm">暖阳微光</option>
      </select>

      <div style="font-size:12px;font-weight:600;opacity:.9;margin-top:2px">圆角与展示边框</div>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
        <span style="display:flex;justify-content:space-between"><span>图片圆角</span><b data-il-rval>0 px</b></span>
        <input type="range" data-il-radius min="0" max="80" value="0" />
      </label>
      <select data-il-frame style="${INPUT}">
        <option value="none">无边框</option>
        <option value="aurora">极光蓝紫渐变</option>
        <option value="sunset">日落珊瑚渐变</option>
        <option value="slate">暗夜磨砂渐变</option>
        <option value="paper">宣纸留白</option>
      </select>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
        <span style="display:flex;justify-content:space-between"><span>边框留白</span><b data-il-pval>24 px</b></span>
        <input type="range" data-il-padding min="0" max="120" value="24" />
      </label>

      <div style="margin-top:auto;display:flex;flex-direction:column;gap:6px;padding-top:6px">
        <button type="button" data-il-download style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">下载处理后图片</button>
        <button type="button" data-il-copy style="${BTN}">复制 Data URL</button>
      </div>
    </aside>
  </div>
`;

export function initImageStudio(win: HTMLElement, ctx: Ctx): void {
  const pickBtn = win.querySelector<HTMLButtonElement>("[data-il-pick]");
  const sampleBtn = win.querySelector<HTMLButtonElement>("[data-il-sample]");
  const rotBtn = win.querySelector<HTMLButtonElement>("[data-il-rotl]");
  const flipXBtn = win.querySelector<HTMLButtonElement>("[data-il-flipx]");
  const flipYBtn = win.querySelector<HTMLButtonElement>("[data-il-flipy]");
  const resetBtn = win.querySelector<HTMLButtonElement>("[data-il-reset]");
  const fileEl = win.querySelector<HTMLInputElement>("[data-il-file]");
  const dropEl = win.querySelector<HTMLElement>("[data-il-drop]");
  const canvas = win.querySelector<HTMLCanvasElement>("[data-il-canvas]");
  const emptyEl = win.querySelector<HTMLElement>("[data-il-empty]");
  const metaEl = win.querySelector<HTMLElement>("[data-il-meta]");

  const formatEl = win.querySelector<HTMLSelectElement>("[data-il-format]");
  const qualityEl = win.querySelector<HTMLInputElement>("[data-il-quality]");
  const qValEl = win.querySelector<HTMLElement>("[data-il-qval]");
  const wEl = win.querySelector<HTMLInputElement>("[data-il-w]");
  const hEl = win.querySelector<HTMLInputElement>("[data-il-h]");
  const lockEl = win.querySelector<HTMLInputElement>("[data-il-lock]");
  const filterEl = win.querySelector<HTMLSelectElement>("[data-il-filter]");
  const radiusEl = win.querySelector<HTMLInputElement>("[data-il-radius]");
  const rValEl = win.querySelector<HTMLElement>("[data-il-rval]");
  const frameEl = win.querySelector<HTMLSelectElement>("[data-il-frame]");
  const padEl = win.querySelector<HTMLInputElement>("[data-il-padding]");
  const pValEl = win.querySelector<HTMLElement>("[data-il-pval]");
  const downloadBtn = win.querySelector<HTMLButtonElement>("[data-il-download]");
  const copyBtn = win.querySelector<HTMLButtonElement>("[data-il-copy]");

  if (!canvas || !emptyEl || !metaEl) return;

  let sourceImg: HTMLImageElement | null = null;
  let sourceName = "guandao-image";
  let sourceBytes = 0;
  let lastBlob: Blob | null = null;
  let renderToken = 0;

  const state: ImageTransform = {
    width: 800,
    height: 500,
    format: "image/webp",
    quality: 0.88,
    rotate: 0,
    flipX: false,
    flipY: false,
    filter: "none",
    radius: 0,
    frame: "none",
    padding: 24,
  };

  const syncControls = () => {
    if (wEl) wEl.value = String(state.width);
    if (hEl) hEl.value = String(state.height);
    if (formatEl) formatEl.value = state.format;
    if (qualityEl) qualityEl.value = String(Math.round(state.quality * 100));
    if (qValEl) qValEl.textContent = `${Math.round(state.quality * 100)}%`;
    if (filterEl) filterEl.value = state.filter;
    if (radiusEl) radiusEl.value = String(state.radius);
    if (rValEl) rValEl.textContent = `${state.radius} px`;
    if (frameEl) frameEl.value = state.frame;
    if (padEl) padEl.value = String(state.padding);
    if (pValEl) pValEl.textContent = `${state.padding} px`;
  };

  const renderCanvas = () => {
    if (!sourceImg) return;
    const token = ++renderToken;
    const rotated = state.rotate === 90 || state.rotate === 270;
    const drawW = rotated ? state.height : state.width;
    const drawH = rotated ? state.width : state.height;
    const pad = state.frame === "none" ? 0 : state.padding;
    const outW = drawW + pad * 2;
    const outH = drawH + pad * 2;

    canvas.width = outW;
    canvas.height = outH;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;

    c2d.clearRect(0, 0, outW, outH);

    // 边框背景或 JPEG 填充底色
    const frameDef = FRAME_STYLES[state.frame];
    if (frameDef.stops) {
      const grad = c2d.createLinearGradient(0, 0, outW, outH);
      grad.addColorStop(0, frameDef.stops[0]);
      grad.addColorStop(1, frameDef.stops[1]);
      c2d.fillStyle = grad;
      c2d.fillRect(0, 0, outW, outH);
    } else if (state.format === "image/jpeg") {
      c2d.fillStyle = "#111622";
      c2d.fillRect(0, 0, outW, outH);
    }

    c2d.save();
    if (state.radius > 0) {
      roundedRectPath(c2d, pad, pad, drawW, drawH, state.radius);
      c2d.clip();
    }
    c2d.translate(pad + drawW / 2, pad + drawH / 2);
    c2d.rotate((state.rotate * Math.PI) / 180);
    c2d.scale(state.flipX ? -1 : 1, state.flipY ? -1 : 1);
    c2d.filter = FILTER_CSS[state.filter].css;
    c2d.drawImage(sourceImg, -state.width / 2, -state.height / 2, state.width, state.height);
    c2d.restore();

    canvas.style.display = "block";
    emptyEl.style.display = "none";

    canvas.toBlob(
      (blob) => {
        if (token !== renderToken) return;
        lastBlob = blob;
        const outBytes = blob?.size || 0;
        const ext = outputExtension(state.format).toUpperCase();
        metaEl.textContent = "";
        const left = document.createElement("span");
        left.textContent = `原图 ${sourceImg!.naturalWidth}×${sourceImg!.naturalHeight} (${formatBytes(sourceBytes)}) → 输出 ${outW}×${outH} ${ext}`;
        const right = document.createElement("b");
        right.textContent = `${formatBytes(outBytes)}（${formatSavings(sourceBytes, outBytes)}）`;
        metaEl.append(left, right);
      },
      state.format,
      state.format === "image/png" ? undefined : state.quality,
    );
  };

  const loadFromUrl = (url: string, name: string, bytes: number, revoke?: boolean) => {
    const img = new Image();
    img.onload = () => {
      if (revoke) URL.revokeObjectURL(url);
      sourceImg = img;
      sourceName = name.replace(/\.[^.]+$/, "") || "guandao-image";
      sourceBytes = bytes;
      state.width = img.naturalWidth;
      state.height = img.naturalHeight;
      state.rotate = 0;
      state.flipX = false;
      state.flipY = false;
      syncControls();
      renderCanvas();
    };
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(url);
      ctx.toast("图片解码失败，请更换文件");
    };
    img.src = url;
  };

  const loadFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      ctx.toast("请选择图片文件");
      return;
    }
    const url = URL.createObjectURL(file);
    loadFromUrl(url, file.name, file.size, true);
  };

  const generateSample = () => {
    const tmp = document.createElement("canvas");
    tmp.width = 960;
    tmp.height = 600;
    const g = tmp.getContext("2d");
    if (!g) return;
    const bg = g.createLinearGradient(0, 0, 960, 600);
    bg.addColorStop(0, "#141d38");
    bg.addColorStop(0.55, "#2b3f8f");
    bg.addColorStop(1, "#6f42c1");
    g.fillStyle = bg;
    g.fillRect(0, 0, 960, 600);
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath();
    g.arc(720, 180, 160, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(85,239,196,0.22)";
    g.beginPath();
    g.arc(240, 440, 140, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = "bold 52px system-ui, sans-serif";
    g.fillText(`Guandao OS ${OS_SHORT_VERSION}`, 96, 275);
    g.fillStyle = "rgba(255,255,255,0.82)";
    g.font = "26px system-ui, sans-serif";
    g.fillText("Image Studio · 本地离线图片工坊", 96, 332);
    tmp.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      loadFromUrl(url, "guandao-sample.png", blob.size, true);
    }, "image/png");
  };

  pickBtn?.addEventListener("click", () => fileEl?.click());
  sampleBtn?.addEventListener("click", generateSample);
  fileEl?.addEventListener("change", () => {
    const f = fileEl.files?.[0];
    fileEl.value = "";
    if (f) loadFile(f);
  });

  dropEl?.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropEl.style.borderColor = "rgba(111,140,255,0.7)";
  });
  dropEl?.addEventListener("dragleave", () => {
    dropEl.style.borderColor = "rgba(255,255,255,0.16)";
  });
  dropEl?.addEventListener("drop", (e) => {
    e.preventDefault();
    dropEl.style.borderColor = "rgba(255,255,255,0.16)";
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });

  rotBtn?.addEventListener("click", () => {
    state.rotate = ((state.rotate + 270) % 360) as 0 | 90 | 180 | 270;
    renderCanvas();
  });
  flipXBtn?.addEventListener("click", () => {
    state.flipX = !state.flipX;
    renderCanvas();
  });
  flipYBtn?.addEventListener("click", () => {
    state.flipY = !state.flipY;
    renderCanvas();
  });
  resetBtn?.addEventListener("click", () => {
    if (!sourceImg) return;
    state.width = sourceImg.naturalWidth;
    state.height = sourceImg.naturalHeight;
    state.rotate = 0;
    state.flipX = false;
    state.flipY = false;
    state.filter = "none";
    state.radius = 0;
    state.frame = "none";
    state.padding = 24;
    state.quality = 0.88;
    syncControls();
    renderCanvas();
  });

  formatEl?.addEventListener("change", () => {
    state.format = formatEl.value as ImageFormat;
    renderCanvas();
  });
  qualityEl?.addEventListener("input", () => {
    state.quality = Number(qualityEl.value) / 100;
    if (qValEl) qValEl.textContent = `${qualityEl.value}%`;
    renderCanvas();
  });
  wEl?.addEventListener("change", () => {
    if (!sourceImg) return;
    const next = computeScaledSize(
      sourceImg.naturalWidth,
      sourceImg.naturalHeight,
      Number(wEl.value),
      Number(hEl?.value || state.height),
      Boolean(lockEl?.checked),
      "w",
    );
    state.width = next.width;
    state.height = next.height;
    syncControls();
    renderCanvas();
  });
  hEl?.addEventListener("change", () => {
    if (!sourceImg) return;
    const next = computeScaledSize(
      sourceImg.naturalWidth,
      sourceImg.naturalHeight,
      Number(wEl?.value || state.width),
      Number(hEl.value),
      Boolean(lockEl?.checked),
      "h",
    );
    state.width = next.width;
    state.height = next.height;
    syncControls();
    renderCanvas();
  });
  filterEl?.addEventListener("change", () => {
    state.filter = filterEl.value as ImageFilterId;
    renderCanvas();
  });
  radiusEl?.addEventListener("input", () => {
    state.radius = Number(radiusEl.value);
    if (rValEl) rValEl.textContent = `${state.radius} px`;
    renderCanvas();
  });
  frameEl?.addEventListener("change", () => {
    state.frame = frameEl.value as ImageFrameId;
    renderCanvas();
  });
  padEl?.addEventListener("input", () => {
    state.padding = Number(padEl.value);
    if (pValEl) pValEl.textContent = `${state.padding} px`;
    renderCanvas();
  });

  downloadBtn?.addEventListener("click", () => {
    if (!lastBlob) {
      ctx.toast("请先载入或生成一张图片");
      return;
    }
    const ext = outputExtension(state.format);
    downloadBlob(`${sourceName}-edited.${ext}`, lastBlob);
    ctx.toast(`已导出 ${sourceName}-edited.${ext}`);
  });

  copyBtn?.addEventListener("click", async () => {
    if (!sourceImg) {
      ctx.toast("请先载入图片");
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(
        state.format,
        state.format === "image/png" ? undefined : state.quality,
      );
      await navigator.clipboard.writeText(dataUrl);
      ctx.toast("已复制 Base64 Data URL");
    } catch {
      ctx.toast("复制失败，请检查剪贴板权限");
    }
  });
}
