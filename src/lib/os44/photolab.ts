/**
 * Guandao OS 2.0.1 · 极光摄影曝光、景深光学与 EXIF 隐私清洗工坊（Aurora Photo Optics, Exposure & EXIF Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：光学景深（DoF）与超焦距实验室（6 画幅传感器 + HiDPI 焦点光路图示 + 等效焦距与视角）
 *   - Tab 2：曝光三角 EV100、ND 减光镜长曝光与星空 500/NPF 法则计算台
 *   - Tab 3：100% 离线二进制 JPEG EXIF/GPS 隐私透视与无损剥离清洗器（零画质损失）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import {
  calcAstroMaxShutter,
  calcDepthOfField,
  calcEv100,
  calcNdShutter,
  formatShutter,
  parseJpegExif,
  SENSORS,
  stripJpegMetadataLossless,
  type ParsedExif,
  type SensorId,
} from "./photo-engine";

export const renderPhotoLabStudio = (): string =>
  `<div data-photolab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initPhotoLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-photolab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let tab: "dof" | "exposure" | "exif" = "dof";

  let sensor: SensorId = "ff";
  let focalMm = 50;
  let aperture = 1.8;
  let distanceM = 3.0;

  let baseShutterSec = 1 / 125;
  let iso = 100;
  let ndStops = 10; // ND1000

  let loadedName = "";
  let loadedBytes: Uint8Array | null = null;
  let parsedExif: ParsedExif | null = null;

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.8)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;width:100%;";

  function drawDofDiagram(canvas: HTMLCanvasElement, dof: ReturnType<typeof calcDepthOfField>, subjM: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 620;
    const h = 135;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    const maxScale = Math.max(subjM * 2.2, Number.isFinite(dof.farM) ? dof.farM * 1.2 : subjM * 3, 2);
    const toX = (m: number) => 40 + (Math.min(maxScale, Math.max(0, m)) / maxScale) * (w - 70);

    // Optical axis
    c.strokeStyle = "rgba(255,255,255,0.25)";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(40, 72);
    c.lineTo(w - 30, 72);
    c.stroke();

    // Sharp zone band
    const nx = toX(dof.nearM);
    const fx = Number.isFinite(dof.farM) ? toX(dof.farM) : w - 30;
    c.fillStyle = "rgba(52,211,153,0.28)";
    c.fillRect(nx, 42, Math.max(4, fx - nx), 60);
    c.strokeStyle = "#34d399";
    c.strokeRect(nx, 42, Math.max(4, fx - nx), 60);

    // Subject line
    const sx = toX(subjM);
    c.strokeStyle = "#fbbf24";
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(sx, 26);
    c.lineTo(sx, 110);
    c.stroke();

    c.fillStyle = "#f8fafc";
    c.font = "11px system-ui, sans-serif";
    c.fillText("📷 机身", 10, 75);
    c.fillStyle = "#fbbf24";
    c.fillText(`对焦点 ${subjM}m`, Math.max(46, sx - 28), 20);
    c.fillStyle = "#34d399";
    c.fillText(`近 ${dof.nearM}m`, Math.max(42, nx - 14), 124);
    c.fillText(Number.isFinite(dof.farM) ? `远 ${dof.farM}m` : "远 ∞", Math.min(w - 64, fx - 12), 124);
  }

  function render(): void {
    root.replaceChildren();
    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hl = el("div");
    hl.appendChild(el("div", { text: "📷 极光摄影曝光、景深光学与 EXIF 隐私清洗工坊", css: "font-weight:700;font-size:14.5px;" }));
    hl.appendChild(el("div", { text: "6 画幅景深超焦距光路图 · ND 长曝光与星空法则 · 100% 离线二进制 EXIF/GPS 无损抹除", css: "font-size:11.5px;opacity:0.72;" }));

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["dof", "🔭 景深与超焦距"],
      ["exposure", "🌗 ND 长曝与星空"],
      ["exif", "🛡️ EXIF/GPS 隐私清洗"],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(tab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        tab = k;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(hl, tabs);
    root.appendChild(header);

    const body = el("div", { css: "flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;" });

    if (tab === "dof") {
      const dof = calcDepthOfField({ sensor, focalMm, aperture, distanceM });
      const controls = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });

      const sBox = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
      sBox.appendChild(el("span", { text: "画幅传感器", css: "opacity:0.76;" }));
      const sSel = el("select", { css: inputCss });
      (Object.keys(SENSORS) as SensorId[]).forEach((k) => {
        const o = el("option", { text: SENSORS[k].label });
        o.value = k;
        o.selected = sensor === k;
        sSel.appendChild(o);
      });
      sSel.addEventListener("change", () => {
        sensor = sSel.value as SensorId;
        render();
      });
      sBox.appendChild(sSel);
      controls.appendChild(sBox);

      const mkField = (lbl: string, val: number, step: string, fn: (n: number) => void) => {
        const b = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;" });
        b.appendChild(el("span", { text: lbl, css: "opacity:0.76;" }));
        const inp = el("input", { css: inputCss });
        inp.type = "number";
        inp.step = step;
        inp.value = String(val);
        inp.addEventListener("change", () => {
          fn(Math.max(0.1, Number(inp.value) || val));
          render();
        });
        b.appendChild(inp);
        controls.appendChild(b);
      };
      mkField("物理焦距 (mm)", focalMm, "1", (v) => (focalMm = v));
      mkField("光圈值 (f/)", aperture, "0.1", (v) => (aperture = v));
      mkField("对焦距离 (米)", distanceM, "0.5", (v) => (distanceM = v));
      body.appendChild(controls);

      const canvasCard = el("div", { css: "padding:11px;border-radius:11px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.48);" });
      const canvas = el("canvas");
      canvasCard.appendChild(canvas);
      drawDofDiagram(canvas, dof, distanceM);
      body.appendChild(canvasCard);

      const kpis = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;" });
      for (const [l, v, col] of [
        ["总清晰景深", Number.isFinite(dof.totalDoFM) ? `${dof.totalDoFM} m` : "∞ (泛焦)", "#34d399"],
        ["清晰范围", `${dof.nearM}m ~ ${Number.isFinite(dof.farM) ? `${dof.farM}m` : "∞"}`, "#38bdf8"],
        ["超焦距", `${dof.hyperfocalM} m`, "#c084fc"],
        ["35mm 等效 / 视角", `${dof.equivFocalMm}mm · ${dof.fovHDeg}°×${dof.fovVDeg}°`, "#fbbf24"],
      ]) {
        const c = el("div", { css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.04);" });
        c.appendChild(el("div", { text: l, css: "font-size:11px;opacity:0.72;" }));
        c.appendChild(el("div", { text: v, css: `font-size:16px;font-weight:800;color:${col};margin-top:2px;` }));
        kpis.appendChild(c);
      }
      body.appendChild(kpis);
    } else if (tab === "exposure") {
      const ev = calcEv100(aperture, baseShutterSec, iso);
      const nd = calcNdShutter(baseShutterSec, ndStops);
      const astro = calcAstroMaxShutter(focalMm, SENSORS[sensor].crop, aperture);

      const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:8px;" });
      const shSel = el("select", { css: inputCss });
      const shutters = [1 / 4000, 1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 4, 1, 2, 4];
      shutters.forEach((s) => {
        const o = el("option", { text: `裸镜快门：${formatShutter(s)}` });
        o.value = String(s);
        o.selected = Math.abs(baseShutterSec - s) < 1e-6;
        shSel.appendChild(o);
      });
      shSel.addEventListener("change", () => {
        baseShutterSec = Number(shSel.value) || 1 / 125;
        render();
      });

      const isoSel = el("select", { css: inputCss });
      [50, 100, 200, 400, 800, 1600, 3200, 6400].forEach((val) => {
        const o = el("option", { text: `ISO ${val}` });
        o.value = String(val);
        o.selected = iso === val;
        isoSel.appendChild(o);
      });
      isoSel.addEventListener("change", () => {
        iso = Number(isoSel.value) || 100;
        render();
      });

      const ndSel = el("select", { css: inputCss });
      for (const [st, name] of [
        [3, "ND8 (减 3 档)"],
        [6, "ND64 (减 6 档)"],
        [10, "ND1000 (减 10 档)"],
        [15, "ND32000 (减 15 档)"],
      ] as const) {
        const o = el("option", { text: name });
        o.value = String(st);
        o.selected = ndStops === st;
        ndSel.appendChild(o);
      }
      ndSel.addEventListener("change", () => {
        ndStops = Number(ndSel.value) || 10;
        render();
      });
      grid.append(shSel, isoSel, ndSel);
      body.appendChild(grid);

      const cards = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;" });
      const ndCard = el("div", { css: "padding:12px;border-radius:11px;border:1px solid rgba(56,189,248,0.3);background:rgba(15,23,42,0.48);" });
      ndCard.appendChild(el("div", { text: `🌗 加装 ND${nd.ndFactor} 后的等效长曝快门`, css: "font-size:12px;opacity:0.78;" }));
      ndCard.appendChild(el("div", { text: nd.formatted, css: "font-size:28px;font-weight:900;color:#38bdf8;margin:4px 0;" }));
      ndCard.appendChild(el("div", { text: `当前环境曝光值 EV100 = ${ev}（f/${aperture} · ISO ${iso}）`, css: "font-size:11.5px;opacity:0.75;" }));

      const astroCard = el("div", { css: "padding:12px;border-radius:11px;border:1px solid rgba(192,132,252,0.3);background:rgba(15,23,42,0.48);" });
      astroCard.appendChild(el("div", { text: `🌌 银河星空防拖尾最长快门（等效 ${astro.equivFocalMm}mm）`, css: "font-size:12px;opacity:0.78;" }));
      astroCard.appendChild(el("div", { text: `NPF 精准法则：${astro.npfSec}s`, css: "font-size:22px;font-weight:800;color:#c084fc;margin:4px 0;" }));
      astroCard.appendChild(el("div", { text: `传统 500 法则参考：${astro.rule500Sec}s`, css: "font-size:11.5px;opacity:0.75;" }));
      cards.append(ndCard, astroCard);
      body.appendChild(cards);
    } else {
      // EXIF Inspector & Lossless Scrubber
      const drop = el("div", {
        css: "padding:16px;border-radius:12px;border:1.5px dashed rgba(56,189,248,0.45);background:rgba(56,189,248,0.07);text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px;",
      });
      drop.appendChild(el("div", { text: "🛡️ 选择任意本地 JPEG 照片，100% 离线透视 EXIF / GPS 坐标并无损抹除隐私", css: "font-weight:700;font-size:13px;" }));
      drop.appendChild(el("div", { text: "照片绝不上传服务器；清洗直接剥离二进制 APP1/APP13/COM 段，零重编码、100% 保留原始画质", css: "font-size:11.5px;opacity:0.75;" }));

      const fileIn = el("input");
      fileIn.type = "file";
      fileIn.accept = "image/jpeg,.jpg,.jpeg";
      fileIn.addEventListener("change", async () => {
        const f = fileIn.files?.[0];
        if (!f) return;
        const buf = await f.arrayBuffer();
        loadedName = f.name;
        loadedBytes = new Uint8Array(buf);
        parsedExif = parseJpegExif(loadedBytes);
        render();
      });
      drop.appendChild(fileIn);
      body.appendChild(drop);

      if (parsedExif && loadedBytes) {
        const resCard = el("div", { css: "padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(15,23,42,0.5);display:flex;flex-direction:column;gap:7px;font-size:12px;" });
        resCard.appendChild(el("div", { text: `📄 文件：${loadedName}（${(loadedBytes.length / 1024).toFixed(1)} KB）`, css: "font-weight:700;" }));
        if (!parsedExif.isJpeg) {
          resCard.appendChild(el("div", { text: "未检测到标准 JPEG SOI 文件头（FF D8）。", css: "color:#fca5a5;" }));
        } else {
          resCard.appendChild(
            el("div", {
              text: parsedExif.hasGps
                ? `🚨 发现精确 GPS 位置泄露风险：纬度 ${parsedExif.gpsLat}, 经度 ${parsedExif.gpsLon}`
                : "✅ 未检测到 GPS 坐标信息",
              css: `font-weight:700;color:${parsedExif.hasGps ? "#fb7185" : "#34d399"};`,
            }),
          );
          const rows = [
            `相机品牌/型号：${[parsedExif.make, parsedExif.model].filter(Boolean).join(" ") || "未记录"}`,
            `拍摄时间：${parsedExif.dateTime || "未记录"}`,
            `拍摄参数：${parsedExif.focalLengthMm ? `${parsedExif.focalLengthMm}mm` : "-"} · ${parsedExif.aperture ? `f/${parsedExif.aperture}` : "-"} · ${parsedExif.shutterSec ? formatShutter(parsedExif.shutterSec) : "-"} · ${parsedExif.iso ? `ISO ${parsedExif.iso}` : "-"}`,
            `检测到可剥离元数据段：${parsedExif.metadataSegmentsCount} 段（共 ${parsedExif.metadataBytes} 字节）`,
          ];
          rows.forEach((r) => resCard.appendChild(el("div", { text: r, css: "opacity:0.86;" })));

          const scrubBtn = el("button", { text: "🧹 无损剥离全部 EXIF/GPS 并下载安全版 JPEG", css: btnCss(true) });
          scrubBtn.type = "button";
          scrubBtn.addEventListener("click", () => {
            if (!loadedBytes) return;
            const out = stripJpegMetadataLossless(loadedBytes);
            const ab = new ArrayBuffer(out.cleaned.byteLength);
            new Uint8Array(ab).set(out.cleaned);
            const safeName = loadedName.replace(/\.jpe?g$/i, "") + "-clean.jpg";
            downloadBlob(safeName, new Blob([ab], { type: "image/jpeg" }));
            ctx.toast(`已无损剥离 ${out.removedSegments} 个元数据段（清除 ${out.removedBytes} 字节）`);
          });
          resCard.appendChild(scrubBtn);
        }
        body.appendChild(resCard);
      }
    }

    root.appendChild(body);
  }

  render();
}
