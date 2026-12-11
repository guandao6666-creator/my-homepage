/**
 * Guandao OS 1.12 · 极光地理坐标、航线与日照工坊（Aurora Geo & Route Workbench）纯逻辑引擎
 *
 * 100% 离线零依赖：
 *   - WGS-84 ↔ GCJ-02（高德/腾讯火星坐标）↔ BD-09（百度坐标）高精度互转（迭代反演 < 0.01m）
 *   - 度分秒 (DMS) ↔ 十进制度数 ↔ Geohash（1~12 位编解码与边界框）
 *   - 球面大圆测距（Haversine）、初始方位角、大圆航线 SLERP 采样与多交通方式耗时估算
 *   - 离线 GPX / GeoJSON / CSV 轨迹解析、累计爬升/下降、最大坡度分析与标准导出
 *   - NOAA 天文日照算法：全球任意经纬度与日期的日出、日落、黄金时刻、蓝调时刻与正午太阳高度角
 */

export type CoordSystem = "WGS84" | "GCJ02" | "BD09";

export interface LatLng {
  lat: number;
  lng: number;
}

const PI = Math.PI;
const EARTH_A = 6378245.0;
const EARTH_EE = 0.00669342162296594323;
const X_PI = (PI * 3000.0) / 180.0;
const EARTH_RADIUS_KM = 6371.0088;

export function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { lat, lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EARTH_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((EARTH_A * (1 - EARTH_EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((EARTH_A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

/** 二分迭代反演，将 GCJ-02 -> WGS-84 误差收敛至 < 1e-8 度（约 1 毫米） */
export function gcj02ToWgs84(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { lat, lng };
  let curLat = lat;
  let curLng = lng;
  for (let i = 0; i < 8; i++) {
    const est = wgs84ToGcj02(curLat, curLng);
    const dLat = est.lat - lat;
    const dLng = est.lng - lng;
    curLat -= dLat;
    curLng -= dLng;
    if (Math.abs(dLat) < 1e-9 && Math.abs(dLng) < 1e-9) break;
  }
  return { lat: curLat, lng: curLng };
}

export function gcj02ToBd09(lat: number, lng: number): LatLng {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return {
    lat: z * Math.sin(theta) + 0.006,
    lng: z * Math.cos(theta) + 0.0065,
  };
}

export function bd09ToGcj02(lat: number, lng: number): LatLng {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return {
    lat: z * Math.sin(theta),
    lng: z * Math.cos(theta),
  };
}

export function convertCoord(lat: number, lng: number, from: CoordSystem, to: CoordSystem): LatLng {
  if (from === to) return { lat, lng };
  let gcj: LatLng;
  if (from === "WGS84") gcj = wgs84ToGcj02(lat, lng);
  else if (from === "BD09") gcj = bd09ToGcj02(lat, lng);
  else gcj = { lat, lng };

  if (to === "GCJ02") return gcj;
  if (to === "WGS84") return gcj02ToWgs84(gcj.lat, gcj.lng);
  return gcj02ToBd09(gcj.lat, gcj.lng);
}

/* ============================================================
   度分秒 (DMS) 与 Geohash 编解码
   ============================================================ */

export function decimalToDms(deg: number, axis: "lat" | "lng"): string {
  const hemi = axis === "lat" ? (deg >= 0 ? "N" : "S") : deg >= 0 ? "E" : "W";
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFull = (abs - d) * 60;
  const m = Math.floor(minFull);
  const s = (minFull - m) * 60;
  return `${d}°${String(m).padStart(2, "0")}'${s.toFixed(2).padStart(5, "0")}"${hemi}`;
}

export function parseDmsOrDecimal(raw: string): number | null {
  const s = raw.trim().toUpperCase();
  if (!s) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    const v = Number(s);
    return Number.isFinite(v) ? v : null;
  }
  const m = /^([+-]?\d+(?:\.\d+)?)\s*[°D\s]\s*(\d+(?:\.\d+)?)?\s*['′M\s]?\s*(\d+(?:\.\d+)?)?\s*["″S]?\s*([NSEW])?$/.exec(s);
  if (!m) return null;
  const d = Math.abs(Number(m[1]));
  const min = m[2] ? Number(m[2]) : 0;
  const sec = m[3] ? Number(m[3]) : 0;
  const hemi = m[4] || "";
  const neg = m[1].startsWith("-") || hemi === "S" || hemi === "W";
  const val = d + min / 60 + sec / 3600;
  return neg ? -val : val;
}

const GEOHASH_BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

export function encodeGeohash(lat: number, lng: number, precision = 7): string {
  const prec = Math.max(1, Math.min(12, Math.round(precision)));
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let isEven = true;
  let bit = 0;
  let ch = 0;
  let out = "";

  while (out.length < prec) {
    if (isEven) {
      const mid = (lngMin + lngMax) / 2;
      if (lng >= mid) {
        ch |= 1 << (4 - bit);
        lngMin = mid;
      } else {
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) {
        ch |= 1 << (4 - bit);
        latMin = mid;
      } else {
        latMax = mid;
      }
    }
    isEven = !isEven;
    if (bit < 4) {
      bit++;
    } else {
      out += GEOHASH_BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return out;
}

export function decodeGeohash(hash: string): {
  lat: number;
  lng: number;
  latError: number;
  lngError: number;
} | null {
  const s = hash.trim().toLowerCase();
  if (!s) return null;
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let isEven = true;

  for (const ch of s) {
    const idx = GEOHASH_BASE32.indexOf(ch);
    if (idx < 0) return null;
    for (let mask = 16; mask >= 1; mask >>= 1) {
      if (isEven) {
        const mid = (lngMin + lngMax) / 2;
        if (idx & mask) lngMin = mid;
        else lngMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (idx & mask) latMin = mid;
        else latMax = mid;
      }
      isEven = !isEven;
    }
  }
  return {
    lat: (latMin + latMax) / 2,
    lng: (lngMin + lngMax) / 2,
    latError: (latMax - latMin) / 2,
    lngError: (lngMax - lngMin) / 2,
  };
}

/* ============================================================
   测地距离、大圆航线与方位角
   ============================================================ */

const toRad = (d: number) => (d * PI) / 180;
const toDeg = (r: number) => (r * 180) / PI;

export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function initialBearingDeg(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function bearingToCompass(deg: number): string {
  const dirs = ["正北 N", "东北 NE", "正东 E", "东南 SE", "正南 S", "西南 SW", "正西 W", "西北 NW"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export function sampleGreatCircle(a: LatLng, b: LatLng, steps = 48): LatLng[] {
  const lat1 = toRad(a.lat);
  const lng1 = toRad(a.lng);
  const lat2 = toRad(b.lat);
  const lng2 = toRad(b.lng);
  const v1 = [Math.cos(lat1) * Math.cos(lng1), Math.cos(lat1) * Math.sin(lng1), Math.sin(lat1)];
  const v2 = [Math.cos(lat2) * Math.cos(lng2), Math.cos(lat2) * Math.sin(lng2), Math.sin(lat2)];
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);
  const pts: LatLng[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let x: number;
    let y: number;
    let z: number;
    if (omega < 1e-6) {
      x = v1[0] * (1 - t) + v2[0] * t;
      y = v1[1] * (1 - t) + v2[1] * t;
      z = v1[2] * (1 - t) + v2[2] * t;
    } else {
      const sinO = Math.sin(omega);
      const w1 = Math.sin((1 - t) * omega) / sinO;
      const w2 = Math.sin(t * omega) / sinO;
      x = w1 * v1[0] + w2 * v2[0];
      y = w1 * v1[1] + w2 * v2[1];
      z = w1 * v1[2] + w2 * v2[2];
    }
    pts.push({
      lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))),
      lng: toDeg(Math.atan2(y, x)),
    });
  }
  return pts;
}

export function formatDurationHours(hours: number): string {
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} 分钟`;
  if (h >= 48) return `${(h / 24).toFixed(1)} 天`;
  return `${h} 小时 ${m} 分`;
}

export interface GeoCity {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  tzOffset: number;
}

export const GEO_CITIES: GeoCity[] = [
  { id: "beijing", name: "北京", country: "中国", lat: 39.9042, lng: 116.4074, tzOffset: 8 },
  { id: "shanghai", name: "上海", country: "中国", lat: 31.2304, lng: 121.4737, tzOffset: 8 },
  { id: "shenzhen", name: "深圳", country: "中国", lat: 22.5431, lng: 114.0579, tzOffset: 8 },
  { id: "chengdu", name: "成都", country: "中国", lat: 30.5728, lng: 104.0668, tzOffset: 8 },
  { id: "lhasa", name: "拉萨", country: "中国", lat: 29.6525, lng: 91.1721, tzOffset: 8 },
  { id: "urumqi", name: "乌鲁木齐", country: "中国", lat: 43.8256, lng: 87.6168, tzOffset: 8 },
  { id: "harbin", name: "哈尔滨", country: "中国", lat: 45.8038, lng: 126.5349, tzOffset: 8 },
  { id: "hk", name: "香港", country: "中国", lat: 22.3193, lng: 114.1694, tzOffset: 8 },
  { id: "taipei", name: "台北", country: "中国", lat: 25.033, lng: 121.5654, tzOffset: 8 },
  { id: "tokyo", name: "东京", country: "日本", lat: 35.6762, lng: 139.6503, tzOffset: 9 },
  { id: "singapore", name: "新加坡", country: "新加坡", lat: 1.3521, lng: 103.8198, tzOffset: 8 },
  { id: "sydney", name: "悉尼", country: "澳大利亚", lat: -33.8688, lng: 151.2093, tzOffset: 10 },
  { id: "london", name: "伦敦", country: "英国", lat: 51.5074, lng: -0.1278, tzOffset: 0 },
  { id: "paris", name: "巴黎", country: "法国", lat: 48.8566, lng: 2.3522, tzOffset: 1 },
  { id: "zurich", name: "苏黎世", country: "瑞士", lat: 47.3769, lng: 8.5417, tzOffset: 1 },
  { id: "reykjavik", name: "雷克雅未克", country: "冰岛", lat: 64.1466, lng: -21.9426, tzOffset: 0 },
  { id: "nyc", name: "纽约", country: "美国", lat: 40.7128, lng: -74.006, tzOffset: -5 },
  { id: "sf", name: "旧金山", country: "美国", lat: 37.7749, lng: -122.4194, tzOffset: -8 },
  { id: "cairo", name: "开罗", country: "埃及", lat: 30.0444, lng: 31.2357, tzOffset: 2 },
  { id: "nairobi", name: "内罗毕", country: "肯尼亚", lat: -1.2921, lng: 36.8219, tzOffset: 3 },
];

/* ============================================================
   GPX / GeoJSON 轨迹解析与海拔分析
   ============================================================ */

export interface TrackPoint {
  lat: number;
  lng: number;
  ele?: number;
  timeMs?: number;
}

export interface TrackSummary {
  pointCount: number;
  totalDistanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  minEleM: number | null;
  maxEleM: number | null;
  maxGradePct: number;
  durationSec: number | null;
  avgSpeedKmh: number | null;
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  cumulativeKm: number[];
}

export function parseTrackInput(raw: string): TrackPoint[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // 1. GeoJSON
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const pts: TrackPoint[] = [];
    const pushCoord = (c: unknown) => {
      if (Array.isArray(c) && c.length >= 2 && typeof c[0] === "number" && typeof c[1] === "number") {
        pts.push({
          lng: c[0],
          lat: c[1],
          ele: typeof c[2] === "number" ? c[2] : undefined,
        });
      }
    };
    const walkGeo = (obj: unknown) => {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        obj.forEach(walkGeo);
        return;
      }
      const g = obj as Record<string, unknown>;
      if (g.type === "FeatureCollection" && Array.isArray(g.features)) {
        g.features.forEach(walkGeo);
      } else if (g.type === "Feature") {
        walkGeo(g.geometry);
      } else if (g.type === "LineString" && Array.isArray(g.coordinates)) {
        g.coordinates.forEach(pushCoord);
      } else if (g.type === "MultiLineString" && Array.isArray(g.coordinates)) {
        (g.coordinates as unknown[]).forEach((line) => Array.isArray(line) && line.forEach(pushCoord));
      } else if (g.type === "Point") {
        pushCoord(g.coordinates);
      }
    };
    walkGeo(parsed);
    return pts;
  }

  // 2. GPX XML
  if (trimmed.includes("<trkpt") || trimmed.includes("<rtept") || trimmed.includes("<wpt")) {
    const pts: TrackPoint[] = [];
    const ptRe = /<(?:trkpt|rtept|wpt)\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept|wpt)>)/gi;
    let m: RegExpExecArray | null;
    while ((m = ptRe.exec(trimmed)) !== null) {
      const attrs = m[1];
      const inner = m[2] || "";
      const latM = /lat=["']([+-]?\d+(?:\.\d+)?)["']/i.exec(attrs);
      const lonM = /lon=["']([+-]?\d+(?:\.\d+)?)["']/i.exec(attrs);
      if (!latM || !lonM) continue;
      const eleM = /<ele>\s*([+-]?\d+(?:\.\d+)?)\s*<\/ele>/i.exec(inner);
      const timeM = /<time>\s*([^<]+?)\s*<\/time>/i.exec(inner);
      const tMs = timeM ? Date.parse(timeM[1]) : NaN;
      pts.push({
        lat: Number(latM[1]),
        lng: Number(lonM[1]),
        ele: eleM ? Number(eleM[1]) : undefined,
        timeMs: Number.isFinite(tMs) ? tMs : undefined,
      });
    }
    return pts;
  }

  // 3. 简单 CSV/多行 lat,lng[,ele]
  const pts: TrackPoint[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const parts = line.trim().split(/[,\s;\t]+/).filter(Boolean);
    if (parts.length < 2) continue;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const ele = parts[2] !== undefined && Number.isFinite(Number(parts[2])) ? Number(parts[2]) : undefined;
    pts.push({ lat, lng, ele });
  }
  return pts;
}

export function analyzeTrack(points: TrackPoint[]): TrackSummary {
  if (!points.length) {
    return {
      pointCount: 0,
      totalDistanceKm: 0,
      elevationGainM: 0,
      elevationLossM: 0,
      minEleM: null,
      maxEleM: null,
      maxGradePct: 0,
      durationSec: null,
      avgSpeedKmh: null,
      bbox: { minLat: 0, maxLat: 0, minLng: 0, maxLng: 0 },
      cumulativeKm: [],
    };
  }

  let totalKm = 0;
  let gain = 0;
  let loss = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let maxGrade = 0;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  const cumulativeKm: number[] = [0];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.ele !== undefined) {
      if (p.ele < minEle) minEle = p.ele;
      if (p.ele > maxEle) maxEle = p.ele;
    }
    if (i > 0) {
      const prev = points[i - 1];
      const segKm = haversineDistanceKm(prev, p);
      totalKm += segKm;
      cumulativeKm.push(totalKm);
      if (prev.ele !== undefined && p.ele !== undefined) {
        const dEle = p.ele - prev.ele;
        if (dEle > 0) gain += dEle;
        else loss += Math.abs(dEle);
        if (segKm > 0.01) {
          const grade = (Math.abs(dEle) / (segKm * 1000)) * 100;
          if (grade > maxGrade && grade < 100) maxGrade = grade;
        }
      }
    }
  }

  const firstT = points.find((p) => p.timeMs !== undefined)?.timeMs;
  const lastT = [...points].reverse().find((p) => p.timeMs !== undefined)?.timeMs;
  const durationSec = firstT !== undefined && lastT !== undefined && lastT > firstT ? (lastT - firstT) / 1000 : null;
  const avgSpeedKmh = durationSec && durationSec > 0 ? totalKm / (durationSec / 3600) : null;

  return {
    pointCount: points.length,
    totalDistanceKm: totalKm,
    elevationGainM: gain,
    elevationLossM: loss,
    minEleM: Number.isFinite(minEle) ? minEle : null,
    maxEleM: Number.isFinite(maxEle) ? maxEle : null,
    maxGradePct: maxGrade,
    durationSec,
    avgSpeedKmh,
    bbox: { minLat, maxLat, minLng, maxLng },
    cumulativeKm,
  };
}

export function exportTrackToGeoJson(points: TrackPoint[], name = "Guandao Track"): string {
  return JSON.stringify(
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name },
          geometry: {
            type: "LineString",
            coordinates: points.map((p) => (p.ele !== undefined ? [p.lng, p.lat, p.ele] : [p.lng, p.lat])),
          },
        },
      ],
    },
    null,
    2,
  );
}

export const SAMPLE_TRACKS: Array<{ id: string; label: string; gpx: string }> = [
  {
    id: "zheduo-pass",
    label: "🚴 川西折多山垭口骑行爬坡 (GPX)",
    gpx: `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Guandao GeoLab">
  <trk><name>康定至折多山垭口</name><trkseg>
    <trkpt lat="30.0506" lon="101.9632"><ele>2560</ele><time>2026-08-15T07:00:00Z</time></trkpt>
    <trkpt lat="30.0580" lon="101.9410"><ele>2790</ele><time>2026-08-15T07:25:00Z</time></trkpt>
    <trkpt lat="30.0642" lon="101.9150"><ele>3080</ele><time>2026-08-15T07:55:00Z</time></trkpt>
    <trkpt lat="30.0715" lon="101.8820"><ele>3410</ele><time>2026-08-15T08:30:00Z</time></trkpt>
    <trkpt lat="30.0760" lon="101.8490"><ele>3740</ele><time>2026-08-15T09:05:00Z</time></trkpt>
    <trkpt lat="30.0785" lon="101.8150"><ele>4020</ele><time>2026-08-15T09:40:00Z</time></trkpt>
    <trkpt lat="30.0752" lon="101.7920"><ele>4298</ele><time>2026-08-15T10:15:00Z</time></trkpt>
    <trkpt lat="30.0680" lon="101.7550"><ele>3920</ele><time>2026-08-15T10:35:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`,
  },
  {
    id: "aosen-run",
    label: "🏃 北京奥林匹克森林公园环跑 (GPX)",
    gpx: `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Guandao GeoLab">
  <trk><name>奥森南园 5K 环道</name><trkseg>
    <trkpt lat="40.0112" lon="116.3910"><ele>46</ele><time>2026-10-01T00:00:00Z</time></trkpt>
    <trkpt lat="40.0185" lon="116.3982"><ele>52</ele><time>2026-10-01T00:06:00Z</time></trkpt>
    <trkpt lat="40.0242" lon="116.3935"><ele>68</ele><time>2026-10-01T00:12:00Z</time></trkpt>
    <trkpt lat="40.0238" lon="116.3820"><ele>58</ele><time>2026-10-01T00:18:00Z</time></trkpt>
    <trkpt lat="40.0165" lon="116.3795"><ele>49</ele><time>2026-10-01T00:24:00Z</time></trkpt>
    <trkpt lat="40.0112" lon="116.3910"><ele>46</ele><time>2026-10-01T00:30:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`,
  },
];

/* ============================================================
   NOAA 天文日出日落 / 黄金时刻 / 蓝调时刻推算
   ============================================================ */

export interface SolarReport {
  date: string;
  tzOffset: number;
  sunrise: string;
  sunset: string;
  solarNoon: string;
  daylightHours: string;
  noonElevationDeg: number;
  blueHourMorning: string;
  goldenHourMorning: string;
  goldenHourEvening: string;
  blueHourEvening: string;
  polarStatus: "normal" | "midnight_sun" | "polar_night";
}

function fmtMinsOfDay(totalMinutes: number | null): string {
  if (totalMinutes === null || !Number.isFinite(totalMinutes)) return "—";
  const m = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function computeSolarEvents(
  lat: number,
  lng: number,
  dateStr: string,
  tzOffsetHours = 8,
): SolarReport {
  const parts = dateStr.split("-").map(Number);
  const year = parts[0] || 2026;
  const month = parts[1] || 6;
  const day = parts[2] || 21;

  // 计算年积日 N
  const startOfYear = Date.UTC(year, 0, 1);
  const curDay = Date.UTC(year, month - 1, day);
  const doy = Math.floor((curDay - startOfYear) / 86_400_000) + 1;

  // NOAA 近似高精度太阳赤纬与均时差（精度约 1~2 分钟）
  const gamma = ((2 * PI) / 365) * (doy - 1);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = toRad(Math.max(-89.9, Math.min(89.9, lat)));
  const solarNoonMin = 720 - 4 * lng - eqTime + tzOffsetHours * 60;
  const noonElev = 90 - Math.abs(lat - toDeg(decl));

  const hourAngleForAltitude = (altDeg: number): number | null => {
    const zenithRad = toRad(90 - altDeg);
    const cosH =
      (Math.cos(zenithRad) - Math.sin(latRad) * Math.sin(decl)) /
      (Math.cos(latRad) * Math.cos(decl));
    if (cosH > 1) return null; // 极夜 / 未达到该高度角
    if (cosH < -1) return 180; // 极昼 / 始终高于该高度角
    return toDeg(Math.acos(cosH));
  };

  const haSunrise = hourAngleForAltitude(-0.833);
  const haCivil = hourAngleForAltitude(-6);
  const haGolden = hourAngleForAltitude(6);

  if (haSunrise === null) {
    return {
      date: dateStr,
      tzOffset: tzOffsetHours,
      sunrise: "极夜无日出",
      sunset: "极夜无日落",
      solarNoon: fmtMinsOfDay(solarNoonMin),
      daylightHours: "0 小时 0 分",
      noonElevationDeg: Math.max(-90, noonElev),
      blueHourMorning: "—",
      goldenHourMorning: "—",
      goldenHourEvening: "—",
      blueHourEvening: "—",
      polarStatus: "polar_night",
    };
  }
  if (haSunrise === 180) {
    return {
      date: dateStr,
      tzOffset: tzOffsetHours,
      sunrise: "极昼全天日照",
      sunset: "极昼全天日照",
      solarNoon: fmtMinsOfDay(solarNoonMin),
      daylightHours: "24 小时 0 分",
      noonElevationDeg: Math.min(90, noonElev),
      blueHourMorning: "—",
      goldenHourMorning: "—",
      goldenHourEvening: "—",
      blueHourEvening: "—",
      polarStatus: "midnight_sun",
    };
  }

  const sunriseMin = solarNoonMin - 4 * haSunrise;
  const sunsetMin = solarNoonMin + 4 * haSunrise;
  const daylightMin = Math.max(0, sunsetMin - sunriseMin);

  const civilStart = haCivil !== null && haCivil < 180 ? solarNoonMin - 4 * haCivil : null;
  const civilEnd = haCivil !== null && haCivil < 180 ? solarNoonMin + 4 * haCivil : null;
  const goldEndAM = haGolden !== null && haGolden < 180 ? solarNoonMin - 4 * haGolden : null;
  const goldStartPM = haGolden !== null && haGolden < 180 ? solarNoonMin + 4 * haGolden : null;

  return {
    date: dateStr,
    tzOffset: tzOffsetHours,
    sunrise: fmtMinsOfDay(sunriseMin),
    sunset: fmtMinsOfDay(sunsetMin),
    solarNoon: fmtMinsOfDay(solarNoonMin),
    daylightHours: `${Math.floor(daylightMin / 60)} 小时 ${Math.round(daylightMin % 60)} 分`,
    noonElevationDeg: Math.max(0, Math.min(90, noonElev)),
    blueHourMorning: civilStart !== null ? `${fmtMinsOfDay(civilStart)} ~ ${fmtMinsOfDay(sunriseMin)}` : "—",
    goldenHourMorning: goldEndAM !== null ? `${fmtMinsOfDay(sunriseMin)} ~ ${fmtMinsOfDay(goldEndAM)}` : "—",
    goldenHourEvening: goldStartPM !== null ? `${fmtMinsOfDay(goldStartPM)} ~ ${fmtMinsOfDay(sunsetMin)}` : "—",
    blueHourEvening: civilEnd !== null ? `${fmtMinsOfDay(sunsetMin)} ~ ${fmtMinsOfDay(civilEnd)}` : "—",
    polarStatus: "normal",
  };
}
