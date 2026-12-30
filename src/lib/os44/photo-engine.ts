/**
 * Guandao OS 2.0.1 · 极光摄影曝光、景深光学与 EXIF 隐私清洗引擎（Photo Engine）
 *
 * 100% 纯 TypeScript 零外部依赖：
 *   - 曝光三角 EV100 计算、ND 减光镜（1~20 档）长曝光快门推算与星空 500/NPF 法则
 *   - 6 种画幅传感器光学景深（DoF）、超焦距、35mm 等效焦距与水平/垂直/对角视角计算
 *   - 纯二进制 JPEG APP1/TIFF EXIF 解析器（读取相机型号、镜头、焦距、光圈、快门、ISO、拍摄时间与 GPS 坐标）
 *   - 无损二进制级 JPEG 元数据隐私清洗器（剥离 APP1/APP13/COM 段，零二次压缩画质零损失）
 */

export type SensorId = "ff" | "apsc_sony" | "apsc_canon" | "m43" | "one_inch" | "phone_13";

export const SENSORS: Record<SensorId, { label: string; widthMm: number; heightMm: number; crop: number; cocMm: number }> = {
  ff: { label: "全画幅 (36×24mm)", widthMm: 36, heightMm: 24, crop: 1, cocMm: 0.03 },
  apsc_sony: { label: "APS-C 索尼/富士/尼康 (1.5×)", widthMm: 23.5, heightMm: 15.6, crop: 1.5, cocMm: 0.02 },
  apsc_canon: { label: "APS-C 佳能 (1.6×)", widthMm: 22.3, heightMm: 14.9, crop: 1.6, cocMm: 0.019 },
  m43: { label: "M4/3 画幅 (2.0×)", widthMm: 17.3, heightMm: 13.0, crop: 2.0, cocMm: 0.015 },
  one_inch: { label: "1 英寸卡片/无人机 (2.7×)", widthMm: 13.2, heightMm: 8.8, crop: 2.7, cocMm: 0.011 },
  phone_13: { label: "旗舰手机主摄 1/1.3\"", widthMm: 9.8, heightMm: 7.3, crop: 3.67, cocMm: 0.008 },
};

export function calcEv100(aperture: number, shutterSec: number, iso: number): number {
  const n = Math.max(0.7, aperture);
  const t = Math.max(1 / 32000, shutterSec);
  const s = Math.max(25, iso);
  const ev = Math.log2((n * n) / t) - Math.log2(s / 100);
  return Math.round(ev * 100) / 100;
}

export function calcNdShutter(baseShutterSec: number, ndStops: number): {
  newShutterSec: number;
  ndFactor: number;
  formatted: string;
} {
  const stops = Math.max(0, Math.min(20, ndStops));
  const ndFactor = Math.pow(2, stops);
  const newShutterSec = baseShutterSec * ndFactor;
  return { newShutterSec, ndFactor: Math.round(ndFactor), formatted: formatShutter(newShutterSec) };
}

export function formatShutter(sec: number): string {
  if (sec < 0.5) {
    const denom = Math.max(1, Math.round(1 / Math.max(1e-6, sec)));
    return `1/${denom}s`;
  }
  if (sec < 60) return `${Math.round(sec * 10) / 10}s`;
  const m = Math.floor(sec / 60);
  const r = Math.round(sec % 60);
  return r > 0 ? `${m}分 ${r}秒` : `${m}分`;
}

export function calcAstroMaxShutter(focalMm: number, crop: number, aperture: number, pixelPitchUm = 5.0) {
  const equiv = Math.max(8, focalMm * crop);
  const rule500 = Math.round((500 / equiv) * 10) / 10;
  const npf = Math.round(((35 * aperture + 30 * pixelPitchUm) / Math.max(4, focalMm)) * 10) / 10;
  return { equivFocalMm: Math.round(equiv * 10) / 10, rule500Sec: rule500, npfSec: npf };
}

export function calcDepthOfField(params: {
  sensor: SensorId;
  focalMm: number;
  aperture: number;
  distanceM: number;
}) {
  const s = SENSORS[params.sensor] || SENSORS.ff;
  const f = Math.max(1, params.focalMm);
  const N = Math.max(0.7, params.aperture);
  const dMm = Math.max(f * 2, params.distanceM * 1000);
  const c = s.cocMm;

  const hyperfocalMm = (f * f) / (N * c) + f;
  const nearMm = (hyperfocalMm * dMm) / (hyperfocalMm + (dMm - f));
  const farMm = dMm >= hyperfocalMm ? Infinity : (hyperfocalMm * dMm) / (hyperfocalMm - (dMm - f));
  const totalDoFM = Number.isFinite(farMm) ? (farMm - nearMm) / 1000 : Infinity;

  const fovH = (2 * Math.atan(s.widthMm / (2 * f)) * 180) / Math.PI;
  const fovV = (2 * Math.atan(s.heightMm / (2 * f)) * 180) / Math.PI;
  const diag = Math.hypot(s.widthMm, s.heightMm);
  const fovD = (2 * Math.atan(diag / (2 * f)) * 180) / Math.PI;

  return {
    equivFocalMm: Math.round(f * s.crop * 10) / 10,
    hyperfocalM: Math.round((hyperfocalMm / 1000) * 100) / 100,
    nearM: Math.round((nearMm / 1000) * 100) / 100,
    farM: Number.isFinite(farMm) ? Math.round((farMm / 1000) * 100) / 100 : Infinity,
    totalDoFM: Number.isFinite(totalDoFM) ? Math.round(totalDoFM * 100) / 100 : Infinity,
    fovHDeg: Math.round(fovH * 10) / 10,
    fovVDeg: Math.round(fovV * 10) / 10,
    fovDDeg: Math.round(fovD * 10) / 10,
  };
}

/* ============================================================
   Pure-TS Binary JPEG EXIF Parser & Lossless Privacy Scrubber
   ============================================================ */

export type ParsedExif = {
  isJpeg: boolean;
  hasExif: boolean;
  hasGps: boolean;
  make?: string;
  model?: string;
  dateTime?: string;
  iso?: number;
  focalLengthMm?: number;
  aperture?: number;
  shutterSec?: number;
  gpsLat?: number;
  gpsLon?: number;
  metadataSegmentsCount: number;
  metadataBytes: number;
};

function readStr(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out.trim();
}

export function parseJpegExif(bytes: Uint8Array): ParsedExif {
  const result: ParsedExif = {
    isJpeg: bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8,
    hasExif: false,
    hasGps: false,
    metadataSegmentsCount: 0,
    metadataBytes: 0,
  };
  if (!result.isJpeg) return result;

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;

  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS (image stream begins)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > bytes.length) break;
    const segLen = dv.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > bytes.length) break;

    // Count removable metadata segments: APP1(E1), APP13(ED), COM(FE)
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
      result.metadataSegmentsCount += 1;
      result.metadataBytes += segLen + 2;
    }

    if (
      marker === 0xe1 &&
      segLen > 16 &&
      readStr(bytes, pos + 2, 6) === "Exif" &&
      bytes[pos + 6] === 0 &&
      bytes[pos + 7] === 0
    ) {
      result.hasExif = true;
      const tiffStart = pos + 8;
      const little = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
      const u16 = (off: number) => (off + 2 <= bytes.length ? dv.getUint16(off, little) : 0);
      const u32 = (off: number) => (off + 4 <= bytes.length ? dv.getUint32(off, little) : 0);
      const rat = (off: number) => {
        const num = u32(off);
        const den = u32(off + 4);
        return den ? num / den : 0;
      };

      const readIfd = (ifdOff: number) => {
        const map = new Map<number, { type: number; count: number; valOff: number }>();
        const abs = tiffStart + ifdOff;
        if (abs + 2 > bytes.length) return map;
        const count = u16(abs);
        for (let i = 0; i < count; i++) {
          const entry = abs + 2 + i * 12;
          if (entry + 12 > bytes.length) break;
          const tag = u16(entry);
          const type = u16(entry + 2);
          const cnt = u32(entry + 4);
          const typeSizes: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
          const totalBytes = (typeSizes[type] || 1) * cnt;
          const valOff = totalBytes <= 4 ? entry + 8 : tiffStart + u32(entry + 8);
          map.set(tag, { type, count: cnt, valOff });
        }
        return map;
      };

      const ifd0 = readIfd(u32(tiffStart + 4));
      const makeTag = ifd0.get(0x010f);
      if (makeTag) result.make = readStr(bytes, makeTag.valOff, makeTag.count);
      const modelTag = ifd0.get(0x0110);
      if (modelTag) result.model = readStr(bytes, modelTag.valOff, modelTag.count);
      const dtTag = ifd0.get(0x0132);
      if (dtTag) result.dateTime = readStr(bytes, dtTag.valOff, dtTag.count);

      const exifPtr = ifd0.get(0x8769);
      if (exifPtr) {
        const exifIfd = readIfd(u32(exifPtr.valOff));
        const exp = exifIfd.get(0x829a);
        if (exp) result.shutterSec = rat(exp.valOff);
        const fnum = exifIfd.get(0x829d);
        if (fnum) result.aperture = Math.round(rat(fnum.valOff) * 10) / 10;
        const isoTag = exifIfd.get(0x8827);
        if (isoTag) result.iso = u16(isoTag.valOff);
        const fl = exifIfd.get(0x920a);
        if (fl) result.focalLengthMm = Math.round(rat(fl.valOff) * 10) / 10;
        const dto = exifIfd.get(0x9003);
        if (dto) result.dateTime = readStr(bytes, dto.valOff, dto.count);
      }

      const gpsPtr = ifd0.get(0x8825);
      if (gpsPtr) {
        const gpsIfd = readIfd(u32(gpsPtr.valOff));
        const latRef = gpsIfd.get(0x0001);
        const latTag = gpsIfd.get(0x0002);
        const lonRef = gpsIfd.get(0x0003);
        const lonTag = gpsIfd.get(0x0004);
        if (latTag && lonTag) {
          const dms = (off: number) => rat(off) + rat(off + 8) / 60 + rat(off + 16) / 3600;
          let lat = dms(latTag.valOff);
          let lon = dms(lonTag.valOff);
          if (latRef && readStr(bytes, latRef.valOff, 2) === "S") lat = -lat;
          if (lonRef && readStr(bytes, lonRef.valOff, 2) === "W") lon = -lon;
          result.hasGps = true;
          result.gpsLat = Math.round(lat * 1_000_000) / 1_000_000;
          result.gpsLon = Math.round(lon * 1_000_000) / 1_000_000;
        }
      }
    }

    pos += segLen;
  }

  return result;
}

/** 二进制无损剥离 JPEG 的 APP1 (EXIF/XMP)、APP13 (IPTC) 与 COM 注释段，完整保留像素数据 */
export function stripJpegMetadataLossless(bytes: Uint8Array): {
  cleaned: Uint8Array;
  removedBytes: number;
  removedSegments: number;
} {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { cleaned: bytes, removedBytes: 0, removedSegments: 0 };
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [bytes.slice(0, 2)];
  let pos = 2;
  let removedBytes = 0;
  let removedSegments = 0;

  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      chunks.push(bytes.slice(pos));
      break;
    }
    const segStart = pos;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) {
      chunks.push(bytes.slice(segStart));
      break;
    }
    const marker = bytes[pos++];
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(bytes.slice(segStart));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(bytes.slice(segStart, pos));
      continue;
    }
    if (pos + 2 > bytes.length) {
      chunks.push(bytes.slice(segStart));
      break;
    }
    const segLen = dv.getUint16(pos, false);
    const segEnd = Math.min(bytes.length, pos + segLen);
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
      removedBytes += segEnd - segStart;
      removedSegments += 1;
    } else {
      chunks.push(bytes.slice(segStart, segEnd));
    }
    pos = segEnd;
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const cleaned = new Uint8Array(totalLen);
  let offset = 0;
  for (const ch of chunks) {
    cleaned.set(ch, offset);
    offset += ch.length;
  }
  return { cleaned, removedBytes, removedSegments };
}
