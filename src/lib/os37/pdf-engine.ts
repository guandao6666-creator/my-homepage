/**
 * Guandao OS 1.8 · 纯 TypeScript 离线 PDF 1.4 二进制编译器（零外部依赖）
 *
 * 将多个 JPEG 图像流精确封装为符合 ISO 32000 / PDF 1.4 规范的多页 PDF 文件：
 * - 严格按字节偏移构建 xref 交叉引用表与 trailer
 * - 支持 A4 (595.28×841.89 pt)、US Letter (612×792 pt) 与按图片比例自适应页面尺寸
 * - 内置 JPEG SOF0/SOF2 帧头解析，确保图像尺寸与 PDF Image XObject 一致
 * - 100% 本地离线运行，敏感证件/发票/作业绝不上传任何服务器
 */

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

export type PdfPagePreset = "a4" | "letter" | "auto";

export const PAGE_SIZES_PT: Record<"a4" | "letter", { width: number; height: number }> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
};

const encoder = new TextEncoder();

function asciiBytes(str: string): Uint8Array {
  return encoder.encode(str);
}

/** 从 JPEG 二进制中读取 SOF0/SOF1/SOF2 图像像素宽高 */
export function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 <= bytes.length) {
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      if (width > 0 && height > 0) return { width, height };
    }
    offset += segLen;
  }
  return null;
}

/** 将 data:image/jpeg;base64,... 转换为 Uint8Array */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/** 编译多页标准 PDF 1.4 二进制文件 */
export function buildPdfFromJpegs(
  pages: PdfJpegPage[],
  meta: { title?: string; creator?: string } = {},
): Uint8Array {
  if (!pages.length) {
    throw new Error("至少需要 1 页内容才能生成 PDF");
  }

  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  const push = (u8: Uint8Array) => {
    chunks.push(u8);
    byteOffset += u8.length;
  };
  const pushStr = (s: string) => push(asciiBytes(s));

  // Header + binary hint comment
  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  const totalObjects = 2 + pages.length * 3 + 1; // 1:Catalog, 2:Pages, 3..:Page/Content/Img, last:Info
  const offsets: number[] = new Array(totalObjects + 1).fill(0);
  const pageObjIds: number[] = [];
  for (let i = 0; i < pages.length; i++) {
    pageObjIds.push(3 + i * 3);
  }
  const infoObjId = 3 + pages.length * 3;

  // Obj 1: Catalog
  offsets[1] = byteOffset;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Obj 2: Pages
  offsets[2] = byteOffset;
  const kids = pageObjIds.map((id) => `${id} 0 R`).join(" ");
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kids} ] /Count ${pages.length} >>\nendobj\n`);

  // Per-page objects: pageId, contentId, imageId
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageId = 3 + i * 3;
    const contentId = pageId + 1;
    const imgId = pageId + 2;

    const pw = Number(p.pageWidthPt.toFixed(2));
    const ph = Number(p.pageHeightPt.toFixed(2));
    const parsedDim = parseJpegDimensions(p.jpegBytes);
    const imgW = parsedDim?.width || Math.max(1, Math.round(p.pixelWidth));
    const imgH = parsedDim?.height || Math.max(1, Math.round(p.pixelHeight));

    // Content stream drawing the JPEG across the entire page box
    const contentStream = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = asciiBytes(contentStream);

    // Page object
    offsets[pageId] = byteOffset;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${pw} ${ph} ] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    // Content object
    offsets[contentId] = byteOffset;
    pushStr(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    push(contentBytes);
    pushStr("endstream\nendobj\n");

    // Image XObject
    offsets[imgId] = byteOffset;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    );
    push(p.jpegBytes);
    pushStr("\nendstream\nendobj\n");
  }

  // Info object (ASCII-safe metadata)
  const safeAscii = (s: string) => s.replace(/[^\x20-\x7E]/g, "").replace(/[()\\]/g, "");
  const title = safeAscii(meta.title || "Guandao OS Document") || "Guandao OS Document";
  const creator = safeAscii(meta.creator || "Guandao OS PDF Studio") || "Guandao OS PDF Studio";
  offsets[infoObjId] = byteOffset;
  pushStr(`${infoObjId} 0 obj\n<< /Title (${title}) /Producer (${creator}) >>\nendobj\n`);

  // Cross-reference table
  const xrefStart = byteOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }

  // Trailer
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoObjId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  return concatChunks(chunks);
}

/** 计算图片在目标页内的等比适应尺寸与居中偏移 */
export function computeFitRect(
  imgW: number,
  imgH: number,
  boxW: number,
  boxH: number,
  margin: number,
): { x: number; y: number; w: number; h: number } {
  const availW = Math.max(10, boxW - margin * 2);
  const availH = Math.max(10, boxH - margin * 2);
  const scale = Math.min(availW / Math.max(1, imgW), availH / Math.max(1, imgH));
  const w = imgW * scale;
  const h = imgH * scale;
  return {
    x: (boxW - w) / 2,
    y: (boxH - h) / 2,
    w,
    h,
  };
}
