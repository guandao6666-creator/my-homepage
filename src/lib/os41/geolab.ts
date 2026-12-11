/**
 * Guandao OS 1.12 · 极光地理坐标、航线与日照工坊（Aurora Geo & Route Workbench）
 *
 * 100% 纯 DOM + HiDPI Canvas（零 innerHTML / 零 URL Sink）：
 *   - Tab 1：WGS-84 ↔ GCJ-02（高德/腾讯）↔ BD-09（百度）实时互转 + DMS / Geohash 编解码 + 批量转换 CSV
 *   - Tab 2：大圆航线与多交通耗时估算 + HiDPI Canvas 全球经纬网与大圆弧线可视化
 *   - Tab 3：离线 GPX / GeoJSON 轨迹解析 + 双 HiDPI Canvas（平面轨迹图 + 海拔剖面图）+ 路书存 Notes
 *   - Tab 4：NOAA 全球日出/日落、摄影黄金时刻（Golden Hour）与蓝调时刻（Blue Hour）推算
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeTrack,
  bearingToCompass,
  computeSolarEvents,
  convertCoord,
  decimalToDms,
  decodeGeohash,
  encodeGeohash,
  exportTrackToGeoJson,
  formatDurationHours,
  GEO_CITIES,
  haversineDistanceKm,
  initialBearingDeg,
  parseDmsOrDecimal,
  parseTrackInput,
  SAMPLE_TRACKS,
  sampleGreatCircle,
  type CoordSystem,
  type TrackPoint,
} from "./geo-engine";

export const renderGeoLabStudio = (): string =>
  `<div data-geolab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initGeoLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-geolab-root]");
  if (!root) return;

  let activeTab: "coord" | "route" | "gpx" | "solar" = "coord";

  // Tab 1 state
  let coordSys: CoordSystem = "WGS84";
  let latStr = "39.904200";
  let lngStr = "116.407400";
  let geohashPrec = 7;
  let batchInput = "39.9042,116.4074\n31.2304,121.4737\n22.5431,114.0579";

  // Tab 2 state
  let fromCityId = "beijing";
  let toCityId = "sf";

  // Tab 3 state
  let trackText = SAMPLE_TRACKS[0].gpx;
  let trackName = "康定至折多山垭口";

  // Tab 4 state
  let solarCityId = "lhasa";
  let solarDate = new Date().toISOString().slice(0, 10);

  const shell = el("div", {
    css: "height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;box-sizing:border-box;overflow:hidden;font-size:12px;",
  });

  const nav = el("div", {
    css: "display:flex;gap:6px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.10);",
  });
  const tCoord = el("button", { text: "🧭 坐标互转 & Geohash" });
  const tRoute = el("button", { text: "✈️ 大圆航线与测距" });
  const tGpx = el("button", { text: "⛰️ GPX 轨迹与海拔" });
  const tSolar = el("button", { text: "🌅 日出日落与黄金时刻" });
  [tCoord, tRoute, tGpx, tSolar].forEach((b) => (b.type = "button"));
  nav.append(tCoord, tRoute, tGpx, tSolar);

  const body = el("div", { css: "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;" });
  shell.append(nav, body);
  root.replaceChildren(shell);

  const inputCss =
    "padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.25);color:inherit;font-size:12px;box-sizing:border-box;";
  const selCss =
    "padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.88);color:inherit;font-size:12px;";
  const btnCss =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";

  function renderCoordTab(): void {
    const topCard = el("div", {
      css: "padding:12px;border-radius:12px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:10px;",
    });
    const row = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
    const sysSel = el("select", { css: selCss });
    for (const [k, l] of [
      ["WGS84", "WGS-84 (GPS / 国际)"],
      ["GCJ02", "GCJ-02 (高德 / 腾讯)"],
      ["BD09", "BD-09 (百度地图)"],
    ] as const) {
      const o = el("option", { text: l });
      o.value = k;
      o.selected = coordSys === k;
      sysSel.append(o);
    }

    const latIn = el("input", { css: `${inputCss}width:155px;font-family:monospace;` });
    latIn.value = latStr;
    latIn.placeholder = "纬度（十进制或 DMS）";

    const lngIn = el("input", { css: `${inputCss}width:155px;font-family:monospace;` });
    lngIn.value = lngStr;
    lngIn.placeholder = "经度（十进制或 DMS）";

    const cityPick = el("select", { css: selCss });
    const c0 = el("option", { text: "快捷填入城市…" });
    c0.value = "";
    cityPick.append(c0);
    for (const c of GEO_CITIES) {
      const o = el("option", { text: `${c.name} (${c.country})` });
      o.value = c.id;
      cityPick.append(o);
    }

    const precSel = el("select", { css: selCss });
    for (let p = 5; p <= 10; p++) {
      const o = el("option", { text: `Geohash ${p}位` });
      o.value = String(p);
      o.selected = geohashPrec === p;
      precSel.append(o);
    }

    row.append(el("span", { text: "源坐标系:" }), sysSel, el("span", { text: "纬度:" }), latIn, el("span", { text: "经度:" }), lngIn, precSel, cityPick);

    const outGrid = el("div", { css: "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;" });
    const extraLine = el("div", {
      css: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.04);font-family:monospace;font-size:11.5px;",
    });

    function recalc() {
      latStr = latIn.value;
      lngStr = lngIn.value;
      const lat = parseDmsOrDecimal(latStr);
      const lng = parseDmsOrDecimal(lngStr);
      outGrid.replaceChildren();
      if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        extraLine.textContent = "请输入合法纬度 (-90~90) 与经度 (-180~180)，支持十进制或 39°54'15\"N 格式。";
        return;
      }

      const wgs = convertCoord(lat, lng, coordSys, "WGS84");
      const gcj = convertCoord(lat, lng, coordSys, "GCJ02");
      const bd = convertCoord(lat, lng, coordSys, "BD09");
      const offsetM = haversineDistanceKm(wgs, gcj) * 1000;

      const cards: Array<[string, string, { lat: number; lng: number }, string]> = [
        ["🛰️ WGS-84", "国际 GPS / Apple 海外 / GPX", wgs, "#38bdf8"],
        ["🗺️ GCJ-02", "高德 / 腾讯 / 苹果中国大陆", gcj, "#34d399"],
        ["📍 BD-09", "百度地图专用二次加密", bd, "#a78bfa"],
      ];

      for (const [title, desc, pt, color] of cards) {
        const c = el("div", {
          css: `padding:10px;border-radius:10px;background:rgba(2,6,23,.48);border:1px solid ${color}55;display:flex;flex-direction:column;gap:4px;`,
        });
        const coordStr = `${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}`;
        const head = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
        head.append(el("strong", { text: title, css: `color:${color};` }));
        const cp = el("button", { text: "复制", css: btnCss });
        cp.type = "button";
        cp.addEventListener("click", async () => {
          await navigator.clipboard?.writeText(coordStr).catch(() => {});
          ctx.toast(`已复制 ${title} 坐标`);
        });
        head.append(cp);
        c.append(
          head,
          el("div", { text: desc, css: "font-size:10.5px;opacity:.68;" }),
          el("div", { text: coordStr, css: "font-family:monospace;font-size:13px;font-weight:700;" }),
          el("div", {
            text: `${decimalToDms(pt.lat, "lat")}  ${decimalToDms(pt.lng, "lng")}`,
            css: "font-family:monospace;font-size:11px;opacity:.8;",
          }),
        );
        outGrid.append(c);
      }

      const gh = encodeGeohash(wgs.lat, wgs.lng, geohashPrec);
      extraLine.replaceChildren(
        el("span", { text: `Geohash(${geohashPrec}): ` }),
        el("strong", { text: gh, css: "color:#38bdf8;" }),
        el("span", { text: `· WGS84↔GCJ02 火星偏移: ${offsetM.toFixed(1)} 米` }),
      );
    }

    sysSel.addEventListener("change", () => {
      coordSys = sysSel.value as CoordSystem;
      recalc();
    });
    latIn.addEventListener("input", recalc);
    lngIn.addEventListener("input", recalc);
    precSel.addEventListener("change", () => {
      geohashPrec = Number(precSel.value) || 7;
      recalc();
    });
    cityPick.addEventListener("change", () => {
      const c = GEO_CITIES.find((x) => x.id === cityPick.value);
      if (!c) return;
      coordSys = "WGS84";
      sysSel.value = "WGS84";
      latIn.value = c.lat.toFixed(6);
      lngIn.value = c.lng.toFixed(6);
      cityPick.value = "";
      recalc();
    });

    topCard.append(row, outGrid, extraLine);

    // Geohash 反向解码 + 批量坐标转换
    const bottomGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1.35fr;gap:10px;flex:1;min-height:180px;" });

    const ghCard = el("div", {
      css: "padding:10px;border-radius:12px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:8px;",
    });
    ghCard.append(el("strong", { text: "🔎 Geohash 反向解码" }));
    const ghIn = el("input", { css: `${inputCss}font-family:monospace;` });
    ghIn.value = "wx4g0ec";
    ghIn.placeholder = "输入 Geohash，如 wx4g0ec";
    const ghRes = el("div", { css: "font-family:monospace;font-size:11.5px;line-height:1.65;opacity:.9;" });
    const updateGh = () => {
      const dec = decodeGeohash(ghIn.value);
      if (!dec) {
        ghRes.textContent = "无效 Geohash 字符（仅支持 Base32: 0-9 b-z，不含 a/i/l/o）";
        return;
      }
      ghRes.textContent = `中心纬度: ${dec.lat.toFixed(6)} (±${dec.latError.toFixed(5)}°)\n中心经度: ${dec.lng.toFixed(6)} (±${dec.lngError.toFixed(5)}°)`;
    };
    ghIn.addEventListener("input", updateGh);
    updateGh();
    ghCard.append(ghIn, ghRes);

    const batchCard = el("div", {
      css: "padding:10px;border-radius:12px;background:rgba(15,23,42,.36);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:6px;",
    });
    const bHead = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
    bHead.append(el("strong", { text: "📦 批量坐标转 WGS84 / GCJ02 / BD09 (每行 lat,lng)" }));
    const dlCsvBtn = el("button", { text: "⬇ 导出转换 CSV", css: btnCss });
    dlCsvBtn.type = "button";
    bHead.append(dlCsvBtn);

    const bArea = el("textarea", {
      css: `${inputCss}flex:1;min-height:95px;font-family:monospace;resize:vertical;`,
    });
    bArea.value = batchInput;
    bArea.addEventListener("input", () => (batchInput = bArea.value));

    dlCsvBtn.addEventListener("click", () => {
      const lines = batchInput.split(/\r?\n/).filter((l) => l.trim());
      const out = ["src_lat,src_lng,wgs84_lat,wgs84_lng,gcj02_lat,gcj02_lng,bd09_lat,bd09_lng,geohash"];
      for (const line of lines) {
        const [a, b] = line.split(/[,\s]+/).map(Number);
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        const w = convertCoord(a, b, coordSys, "WGS84");
        const g = convertCoord(a, b, coordSys, "GCJ02");
        const bd = convertCoord(a, b, coordSys, "BD09");
        out.push(
          [
            a,
            b,
            w.lat.toFixed(6),
            w.lng.toFixed(6),
            g.lat.toFixed(6),
            g.lng.toFixed(6),
            bd.lat.toFixed(6),
            bd.lng.toFixed(6),
            encodeGeohash(w.lat, w.lng, 7),
          ].join(","),
        );
      }
      downloadBlob("coords-converted.csv", new Blob(["\uFEFF" + out.join("\r\n")], { type: "text/csv;charset=utf-8" }));
      ctx.toast(`已批量转换并导出 ${out.length - 1} 条坐标`);
    });

    batchCard.append(bHead, bArea);
    bottomGrid.append(ghCard, batchCard);
    body.replaceChildren(topCard, bottomGrid);
    recalc();
  }

  function renderRouteTab(): void {
    const bar = el("div", {
      css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });
    const mkSel = (cur: string, onCh: (v: string) => void) => {
      const s = el("select", { css: selCss });
      for (const c of GEO_CITIES) {
        const o = el("option", { text: `${c.name} (${c.country})` });
        o.value = c.id;
        o.selected = c.id === cur;
        s.append(o);
      }
      s.addEventListener("change", () => onCh(s.value));
      return s;
    };
    const fromSel = mkSel(fromCityId, (v) => {
      fromCityId = v;
      drawRoute();
    });
    const swapBtn = el("button", { text: "⇄ 反转航线", css: btnCss });
    swapBtn.type = "button";
    const toSel = mkSel(toCityId, (v) => {
      toCityId = v;
      drawRoute();
    });
    swapBtn.addEventListener("click", () => {
      const tmp = fromCityId;
      fromCityId = toCityId;
      toCityId = tmp;
      fromSel.value = fromCityId;
      toSel.value = toCityId;
      drawRoute();
    });
    bar.append(el("span", { text: "起点:" }), fromSel, swapBtn, el("span", { text: "终点:" }), toSel);

    const canvasWrap = el("div", {
      css: "border-radius:12px;overflow:hidden;border:1px solid rgba(56,189,248,.28);background:#07111f;height:280px;position:relative;",
    });
    const canvas = el("canvas", { css: "width:100%;height:100%;display:block;" });
    canvasWrap.append(canvas);

    const statsGrid = el("div", { css: "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;" });
    const etaRow = el("div", {
      css: "display:grid;grid-template-columns:repeat(5,1fr);gap:8px;",
    });

    function drawRoute() {
      const a = GEO_CITIES.find((c) => c.id === fromCityId) || GEO_CITIES[0];
      const b = GEO_CITIES.find((c) => c.id === toCityId) || GEO_CITIES[1];
      const km = haversineDistanceKm(a, b);
      const miles = km * 0.621371;
      const nm = km * 0.539957;
      const bearing = initialBearingDeg(a, b);
      const arc = sampleGreatCircle(a, b, 64);

      // 渲染 HiDPI Canvas 全球经纬投影大圆航线
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(520, canvasWrap.clientWidth || 780);
      const H = 280;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const g = canvas.getContext("2d");
      if (g) {
        g.scale(dpr, dpr);
        const grad = g.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, "#081226");
        grad.addColorStop(1, "#0d1b2e");
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);

        const projX = (lng: number) => ((lng + 180) / 360) * (W - 36) + 18;
        const projY = (lat: number) => ((90 - lat) / 180) * (H - 36) + 18;

        // 经纬网格
        g.strokeStyle = "rgba(148,163,184,0.14)";
        g.lineWidth = 1;
        for (let lng = -150; lng <= 180; lng += 30) {
          const x = projX(lng);
          g.beginPath();
          g.moveTo(x, 12);
          g.lineTo(x, H - 12);
          g.stroke();
        }
        for (let lat = -60; lat <= 60; lat += 30) {
          const y = projY(lat);
          g.beginPath();
          g.moveTo(12, y);
          g.lineTo(W - 12, y);
          g.stroke();
        }
        // 赤道高亮
        g.strokeStyle = "rgba(56,189,248,0.28)";
        g.beginPath();
        g.moveTo(12, projY(0));
        g.lineTo(W - 12, projY(0));
        g.stroke();

        // 绘制 20 座城市背景参考点
        for (const c of GEO_CITIES) {
          const cx = projX(c.lng);
          const cy = projY(c.lat);
          g.fillStyle = "rgba(148,163,184,0.45)";
          g.beginPath();
          g.arc(cx, cy, 2.2, 0, Math.PI * 2);
          g.fill();
        }

        // 大圆航线（处理跨 ±180° 国际日期变更线断笔）
        g.strokeStyle = "#38bdf8";
        g.lineWidth = 2.6;
        g.beginPath();
        for (let i = 0; i < arc.length; i++) {
          const x = projX(arc[i].lng);
          const y = projY(arc[i].lat);
          if (i === 0 || Math.abs(arc[i].lng - arc[i - 1].lng) > 120) {
            g.moveTo(x, y);
          } else {
            g.lineTo(x, y);
          }
        }
        g.stroke();

        // 起终点标注
        const drawPin = (city: typeof a, color: string, label: string) => {
          const x = projX(city.lng);
          const y = projY(city.lat);
          g.fillStyle = color;
          g.beginPath();
          g.arc(x, y, 5.5, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "#fff";
          g.lineWidth = 1.5;
          g.stroke();
          g.fillStyle = "#f8fafc";
          g.font = "600 12px sans-serif";
          g.fillText(label, Math.min(W - 90, x + 9), Math.max(22, y - 6));
        };
        drawPin(a, "#34d399", `起点 ${a.name}`);
        drawPin(b, "#f472b6", `终点 ${b.name}`);
      }

      statsGrid.replaceChildren();
      for (const [k, v] of [
        ["大圆测地距离", `${km.toFixed(1)} km`],
        ["英里 / 海里", `${miles.toFixed(1)} mi · ${nm.toFixed(1)} NM`],
        ["初始航向方位角", `${bearing.toFixed(1)}° (${bearingToCompass(bearing)})`],
        ["起终点时差", `${b.tzOffset - a.tzOffset >= 0 ? "+" : ""}${b.tzOffset - a.tzOffset} 小时`],
      ]) {
        const card = el("div", {
          css: "padding:9px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
        });
        card.append(
          el("div", { text: k, css: "font-size:10.5px;opacity:.7;" }),
          el("strong", { text: v, css: "font-size:13px;" }),
        );
        statsGrid.append(card);
      }

      etaRow.replaceChildren();
      for (const [icon, mode, speed] of [
        ["✈️", "民航客机 (840km/h)", 840],
        ["🚄", "复兴号高铁 (300km/h)", 300],
        ["🚗", "高速自驾 (90km/h)", 90],
        ["🚴", "公路骑行 (20km/h)", 20],
        ["🚶", "徒步 (5km/h)", 5],
      ] as const) {
        const c = el("div", {
          css: "padding:8px;border-radius:9px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);text-align:center;",
        });
        c.append(
          el("div", { text: `${icon} ${mode}`, css: "font-size:10.5px;opacity:.72;" }),
          el("strong", { text: formatDurationHours(km / speed), css: "font-size:12px;" }),
        );
        etaRow.append(c);
      }
    }

    body.replaceChildren(bar, canvasWrap, statsGrid, etaRow);
    requestAnimationFrame(drawRoute);
  }

  function renderGpxTab(): void {
    const bar = el("div", {
      css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });
    const sampleSel = el("select", { css: selCss });
    for (const s of SAMPLE_TRACKS) {
      const o = el("option", { text: s.label });
      o.value = s.id;
      sampleSel.append(o);
    }

    const fileIn = el("input");
    fileIn.type = "file";
    fileIn.accept = ".gpx,.geojson,.json,.csv,.txt";
    fileIn.style.display = "none";
    const uploadBtn = el("button", { text: "📂 打开本地 GPX / GeoJSON", css: btnCss });
    uploadBtn.type = "button";
    uploadBtn.addEventListener("click", () => fileIn.click());

    const dlGeoBtn = el("button", { text: "⬇ 导出 GeoJSON", css: btnCss });
    const noteBtn = el("button", { text: "📝 路书存 Notes", css: btnCss });
    [dlGeoBtn, noteBtn].forEach((b) => (b.type = "button"));
    bar.append(sampleSel, fileIn, uploadBtn, el("span", { css: "margin-left:auto;" }), dlGeoBtn, noteBtn);

    const kpiRow = el("div", { css: "display:grid;grid-template-columns:repeat(5,1fr);gap:8px;" });
    const visGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1.2fr;gap:10px;height:210px;" });
    const routeCanvas = el("canvas", {
      css: "width:100%;height:100%;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:#07111f;",
    });
    const eleCanvas = el("canvas", {
      css: "width:100%;height:100%;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:#07111f;",
    });
    visGrid.append(routeCanvas, eleCanvas);

    const textArea = el("textarea", {
      css: `${inputCss}width:100%;min-height:95px;font-family:monospace;font-size:11px;resize:vertical;`,
    });
    textArea.value = trackText;

    function analyzeAndPaint() {
      trackText = textArea.value;
      let pts: TrackPoint[] = [];
      try {
        pts = parseTrackInput(trackText);
      } catch {
        pts = [];
      }
      const sum = analyzeTrack(pts);

      kpiRow.replaceChildren();
      for (const [k, v] of [
        ["轨迹总里程", `${sum.totalDistanceKm.toFixed(2)} km`],
        ["累计爬升 / 下降", `+${Math.round(sum.elevationGainM)}m / -${Math.round(sum.elevationLossM)}m`],
        ["海拔区间", sum.minEleM !== null ? `${Math.round(sum.minEleM)}m ~ ${Math.round(sum.maxEleM || 0)}m` : "无海拔数据"],
        ["最大瞬时坡度", `${sum.maxGradePct.toFixed(1)} %`],
        ["平均均速", sum.avgSpeedKmh !== null ? `${sum.avgSpeedKmh.toFixed(1)} km/h` : `${sum.pointCount} 航点`],
      ]) {
        const c = el("div", {
          css: "padding:8px 9px;border-radius:9px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
        });
        c.append(el("div", { text: k, css: "font-size:10.5px;opacity:.7;" }), el("strong", { text: v, css: "font-size:12.5px;" }));
        kpiRow.append(c);
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      // 1. 平面轨迹图
      const rw = Math.max(260, routeCanvas.clientWidth || 340);
      const rh = 210;
      routeCanvas.width = Math.round(rw * dpr);
      routeCanvas.height = Math.round(rh * dpr);
      const rg = routeCanvas.getContext("2d");
      if (rg) {
        rg.scale(dpr, dpr);
        rg.fillStyle = "#07111f";
        rg.fillRect(0, 0, rw, rh);
        rg.fillStyle = "rgba(148,163,184,0.8)";
        rg.font = "600 11px sans-serif";
        rg.fillText("轨迹平面图 (GPS 航迹)", 10, 18);
        if (pts.length >= 2) {
          const pad = 26;
          const dLng = Math.max(1e-5, sum.bbox.maxLng - sum.bbox.minLng);
          const dLat = Math.max(1e-5, sum.bbox.maxLat - sum.bbox.minLat);
          const sx = (rw - pad * 2) / dLng;
          const sy = (rh - pad * 2 - 12) / dLat;
          const scale = Math.min(sx, sy);
          const ox = (rw - dLng * scale) / 2;
          const oy = (rh + 12 - dLat * scale) / 2;
          rg.strokeStyle = "#34d399";
          rg.lineWidth = 2.6;
          rg.beginPath();
          pts.forEach((p, idx) => {
            const x = ox + (p.lng - sum.bbox.minLng) * scale;
            const y = oy + (sum.bbox.maxLat - p.lat) * scale;
            if (idx === 0) rg.moveTo(x, y);
            else rg.lineTo(x, y);
          });
          rg.stroke();
        }
      }

      // 2. 海拔剖面图
      const ew = Math.max(300, eleCanvas.clientWidth || 420);
      const eh = 210;
      eleCanvas.width = Math.round(ew * dpr);
      eleCanvas.height = Math.round(eh * dpr);
      const eg = eleCanvas.getContext("2d");
      if (eg) {
        eg.scale(dpr, dpr);
        eg.fillStyle = "#07111f";
        eg.fillRect(0, 0, ew, eh);
        eg.fillStyle = "rgba(148,163,184,0.8)";
        eg.font = "600 11px sans-serif";
        eg.fillText("海拔剖面曲线 (Elevation Profile)", 10, 18);
        const elePts = pts
          .map((p, idx) => ({ km: sum.cumulativeKm[idx] || 0, ele: p.ele }))
          .filter((p): p is { km: number; ele: number } => p.ele !== undefined);
        if (elePts.length >= 2 && sum.minEleM !== null && sum.maxEleM !== null) {
          const padL = 44;
          const padR = 16;
          const padT = 30;
          const padB = 22;
          const maxKm = Math.max(0.01, sum.totalDistanceKm);
          const spanEle = Math.max(10, sum.maxEleM - sum.minEleM);
          const toX = (km: number) => padL + (km / maxKm) * (ew - padL - padR);
          const toY = (ele: number) => eh - padB - ((ele - sum.minEleM!) / spanEle) * (eh - padT - padB);

          const grad = eg.createLinearGradient(0, padT, 0, eh - padB);
          grad.addColorStop(0, "rgba(56,189,248,0.45)");
          grad.addColorStop(1, "rgba(56,189,248,0.02)");

          eg.beginPath();
          elePts.forEach((p, idx) => {
            const x = toX(p.km);
            const y = toY(p.ele);
            if (idx === 0) eg.moveTo(x, y);
            else eg.lineTo(x, y);
          });
          eg.lineTo(toX(elePts[elePts.length - 1].km), eh - padB);
          eg.lineTo(toX(elePts[0].km), eh - padB);
          eg.closePath();
          eg.fillStyle = grad;
          eg.fill();

          eg.beginPath();
          elePts.forEach((p, idx) => {
            const x = toX(p.km);
            const y = toY(p.ele);
            if (idx === 0) eg.moveTo(x, y);
            else eg.lineTo(x, y);
          });
          eg.strokeStyle = "#38bdf8";
          eg.lineWidth = 2.2;
          eg.stroke();

          eg.fillStyle = "rgba(226,232,240,0.75)";
          eg.font = "10.5px monospace";
          eg.fillText(`${Math.round(sum.maxEleM)}m`, 6, padT + 6);
          eg.fillText(`${Math.round(sum.minEleM)}m`, 6, eh - padB);
          eg.fillText(`${sum.totalDistanceKm.toFixed(1)} km`, ew - 58, eh - 6);
        }
      }
    }

    sampleSel.addEventListener("change", () => {
      const f = SAMPLE_TRACKS.find((x) => x.id === sampleSel.value);
      if (!f) return;
      trackName = f.label;
      textArea.value = f.gpx;
      analyzeAndPaint();
    });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      trackName = f.name;
      textArea.value = await f.text();
      analyzeAndPaint();
      ctx.toast(`已载入本地轨迹 ${f.name}`);
      fileIn.value = "";
    });
    textArea.addEventListener("input", analyzeAndPaint);
    dlGeoBtn.addEventListener("click", () => {
      const pts = parseTrackInput(trackText);
      if (!pts.length) return;
      downloadBlob("track.geojson", new Blob([exportTrackToGeoJson(pts, trackName)], { type: "application/geo+json;charset=utf-8" }));
      ctx.toast("已导出标准 GeoJSON 轨迹");
    });
    noteBtn.addEventListener("click", () => {
      const pts = parseTrackInput(trackText);
      const s = analyzeTrack(pts);
      const md = [
        `# ⛰️ 户外轨迹路书：${trackName}`,
        "",
        `- **总里程**：${s.totalDistanceKm.toFixed(2)} km`,
        `- **累计爬升 / 下降**：+${Math.round(s.elevationGainM)} m / -${Math.round(s.elevationLossM)} m`,
        `- **海拔区间**：${s.minEleM ?? "—"} m ~ ${s.maxEleM ?? "—"} m`,
        `- **最大坡度**：${s.maxGradePct.toFixed(1)}%`,
        `- **航点总数**：${s.pointCount}`,
      ].join("\n");
      saveMarkdownToNotes({ title: `轨迹路书：${trackName}`, body: md, tags: ["轨迹路书", "GeoLab"] });
      ctx.toast("已保存轨迹路书至 Guandao Notes");
    });

    body.replaceChildren(bar, kpiRow, visGrid, textArea);
    requestAnimationFrame(analyzeAndPaint);
  }

  function renderSolarTab(): void {
    const city = GEO_CITIES.find((c) => c.id === solarCityId) || GEO_CITIES[0];
    const bar = el("div", {
      css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });
    const citySel = el("select", { css: selCss });
    for (const c of GEO_CITIES) {
      const o = el("option", { text: `${c.name} (${c.country}, UTC${c.tzOffset >= 0 ? "+" : ""}${c.tzOffset})` });
      o.value = c.id;
      o.selected = c.id === solarCityId;
      citySel.append(o);
    }
    const dateIn = el("input", { css: inputCss });
    dateIn.type = "date";
    dateIn.value = solarDate;
    bar.append(el("span", { text: "观测地:" }), citySel, el("span", { text: "日期:" }), dateIn);

    const reportBox = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });

    function updateSolar() {
      const c = GEO_CITIES.find((x) => x.id === solarCityId) || city;
      const rep = computeSolarEvents(c.lat, c.lng, solarDate, c.tzOffset);
      reportBox.replaceChildren();

      const kpis = el("div", { css: "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;" });
      for (const [label, val, accent] of [
        ["🌅 日出 Sunrise", rep.sunrise, "#fbbf24"],
        ["☀️ 太阳正午 Noon", rep.solarNoon, "#38bdf8"],
        ["🌇 日落 Sunset", rep.sunset, "#fb7185"],
        ["⏱️ 日照总时长", `${rep.daylightHours} · 正午仰角 ${rep.noonElevationDeg.toFixed(1)}°`, "#34d399"],
      ]) {
        const card = el("div", {
          css: `padding:12px;border-radius:12px;background:rgba(15,23,42,.42);border:1px solid ${accent}44;`,
        });
        card.append(
          el("div", { text: label, css: "font-size:11px;opacity:.75;margin-bottom:4px;" }),
          el("strong", { text: val, css: `font-size:15px;color:${accent};` }),
        );
        kpis.append(card);
      }

      const photoGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1fr;gap:10px;" });
      const mkSlot = (title: string, desc: string, timeRange: string, color: string) => {
        const card = el("div", {
          css: `padding:12px;border-radius:12px;background:linear-gradient(135deg,${color}22,rgba(15,23,42,.45));border:1px solid ${color}44;`,
        });
        card.append(
          el("strong", { text: title, css: `font-size:13px;color:${color};` }),
          el("div", { text: desc, css: "font-size:11px;opacity:.72;margin:3px 0 6px;" }),
          el("div", { text: timeRange, css: "font-family:monospace;font-size:15px;font-weight:700;" }),
        );
        return card;
      };
      photoGrid.append(
        mkSlot("🌌 清晨蓝调时刻 (Morning Blue Hour)", "太阳高度 -6° ~ 0°，冷色调城市风光最佳", rep.blueHourMorning, "#60a5fa"),
        mkSlot("✨ 清晨黄金时刻 (Morning Golden Hour)", "太阳高度 0° ~ +6°，柔和金光人像与风光", rep.goldenHourMorning, "#fbbf24"),
        mkSlot("✨ 傍晚黄金时刻 (Evening Golden Hour)", "太阳高度 +6° ~ 0°，暖色逆光与建筑剪影", rep.goldenHourEvening, "#f59e0b"),
        mkSlot("🌆 傍晚蓝调时刻 (Evening Blue Hour)", "太阳高度 0° ~ -6°，城市华灯初上与深蓝天幕", rep.blueHourEvening, "#818cf8"),
      );

      reportBox.append(kpis, photoGrid);
    }

    citySel.addEventListener("change", () => {
      solarCityId = citySel.value;
      updateSolar();
    });
    dateIn.addEventListener("input", () => {
      solarDate = dateIn.value;
      updateSolar();
    });

    body.replaceChildren(bar, reportBox);
    updateSolar();
  }

  function render() {
    const mk = (on: boolean) =>
      `padding:5px 11px;border-radius:8px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.05)"};color:inherit;font-size:12px;font-weight:${on ? "700" : "500"};cursor:pointer;`;
    tCoord.style.cssText = mk(activeTab === "coord");
    tRoute.style.cssText = mk(activeTab === "route");
    tGpx.style.cssText = mk(activeTab === "gpx");
    tSolar.style.cssText = mk(activeTab === "solar");
    if (activeTab === "coord") renderCoordTab();
    else if (activeTab === "route") renderRouteTab();
    else if (activeTab === "gpx") renderGpxTab();
    else renderSolarTab();
  }

  tCoord.addEventListener("click", () => {
    activeTab = "coord";
    render();
  });
  tRoute.addEventListener("click", () => {
    activeTab = "route";
    render();
  });
  tGpx.addEventListener("click", () => {
    activeTab = "gpx";
    render();
  });
  tSolar.addEventListener("click", () => {
    activeTab = "solar";
    render();
  });

  render();
}
