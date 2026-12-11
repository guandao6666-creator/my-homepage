/**
 * Guandao OS 1.10 · Aurora Archive & File Inspector 核心引擎
 *
 * 100% 纯 TypeScript 零依赖 PKZIP 二进制编解码器 + 文件体检引擎，可独立单测：
 * - 标准 IEEE 802.3 CRC-32 校验表（精确验证 "123456789" === 0xcbf43926）
 * - 纯前端 ZIP 打包（支持 STORE 与 Web CompressionStream deflate-raw 自动择优）
 * - 纯前端 ZIP 解包（解析 EOCD + Central Directory + Local Header，支持 STORE/DEFLATE 解压与 CRC-32 完整性核验）
 * - 20+ 种真实二进制文件头（Magic Bytes）识别（防伪造后缀）
 * - 经典 16 字节分页 Hex + ASCII 查看器
 * - 文本编码 / UTF-8 BOM / CRLF vs LF 换行符体检与一键标准化转换
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: false });

async function deflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    const buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
    await writer.write(new Uint8Array(buf));
    await writer.close();
    const out = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

async function inflateRaw(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("当前运行环境不支持 DecompressionStream(deflate-raw)");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  await writer.write(new Uint8Array(buf));
  await writer.close();
  const out = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(out);
}

function toDosTimeDate(date: Date): { time: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { time, dosDate };
}

export interface ZipWriteEntry {
  name: string;
  data: Uint8Array;
  lastModified?: Date;
}

export interface ZipParsedEntry {
  name: string;
  method: number;
  methodLabel: string;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
  compressionRatioPct: number;
}

export interface ZipParsedArchive {
  entries: ZipParsedEntry[];
  totalCompressed: number;
  totalUncompressed: number;
  overallSavedPct: number;
  comment: string;
}

function sanitizeZipPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
}

export async function createZipArchive(
  entries: ZipWriteEntry[],
  opts: { compress?: boolean } = {},
): Promise<Uint8Array> {
  const useDeflate = opts.compress !== false;
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const rawEntry of entries) {
    const cleanName = sanitizeZipPath(rawEntry.name) || "untitled.bin";
    const nameBytes = enc.encode(cleanName);
    const rawData = rawEntry.data;
    const crcVal = crc32(rawData);

    let payload = rawData;
    let method = 0; // STORE
    if (useDeflate && rawData.length >= 32) {
      const deflated = await deflateRaw(rawData);
      if (deflated && deflated.length < rawData.length) {
        payload = deflated;
        method = 8; // DEFLATE
      }
    }

    const { time, dosDate } = toDosTimeDate(rawEntry.lastModified || new Date());

    // Local file header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crcVal, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, rawData.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crcVal, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, rawData.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra len
    cv.setUint16(32, 0, true); // comment len
    cv.setUint16(34, 0, true); // disk start
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // relative local header offset
    cdh.set(nameBytes, 46);

    localParts.push(lfh, payload);
    centralParts.push(cdh);
    offset += lfh.length + payload.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    result.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    result.set(part, pos);
    pos += part.length;
  }
  result.set(eocd, pos);
  return result;
}

export function parseZipArchive(bytes: Uint8Array): ZipParsedArchive {
  if (bytes.length < 22) {
    throw new Error("文件体积过小，不是有效的 ZIP 压缩包");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate EOCD signature 0x06054b50 scanning backward (max comment 65535)
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("未找到 ZIP 结束目录标记（EOCD），文件可能已损坏或非 ZIP 格式");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  const commentLen = view.getUint16(eocdOffset + 20, true);
  const comment =
    commentLen > 0 && eocdOffset + 22 + commentLen <= bytes.length
      ? dec.decode(bytes.subarray(eocdOffset + 22, eocdOffset + 22 + commentLen))
      : "";

  if (centralOffset + centralSize > bytes.length) {
    throw new Error("ZIP 中央目录偏移越界，压缩包可能不完整");
  }

  const entries: ZipParsedEntry[] = [];
  let cursor = centralOffset;
  let totalCompressed = 0;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries && cursor + 46 <= bytes.length; i++) {
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const crcVal = view.getUint32(cursor + 16, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const entryCommentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);

    const name = dec.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const isDirectory = name.endsWith("/");
    const ratio =
      uncompSize > 0 ? Math.max(0, Math.round(((uncompSize - compSize) / uncompSize) * 1000) / 10) : 0;

    entries.push({
      name,
      method,
      methodLabel: method === 0 ? "STORE" : method === 8 ? "DEFLATE" : `M${method}`,
      crc: crcVal,
      compressedSize: compSize,
      uncompressedSize: uncompSize,
      localHeaderOffset: localOffset,
      isDirectory,
      compressionRatioPct: ratio,
    });
    totalCompressed += compSize;
    totalUncompressed += uncompSize;
    cursor += 46 + nameLen + extraLen + entryCommentLen;
  }

  const overallSavedPct =
    totalUncompressed > 0
      ? Math.max(0, Math.round(((totalUncompressed - totalCompressed) / totalUncompressed) * 1000) / 10)
      : 0;

  return {
    entries,
    totalCompressed,
    totalUncompressed,
    overallSavedPct,
    comment,
  };
}

export async function extractZipEntry(
  archiveBytes: Uint8Array,
  entry: ZipParsedEntry,
): Promise<Uint8Array> {
  if (entry.isDirectory) return new Uint8Array(0);
  const view = new DataView(archiveBytes.buffer, archiveBytes.byteOffset, archiveBytes.byteLength);
  const off = entry.localHeaderOffset;
  if (off + 30 > archiveBytes.length || view.getUint32(off, true) !== 0x04034b50) {
    throw new Error(`条目 ${entry.name} 本地头损坏`);
  }
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > archiveBytes.length) {
    throw new Error(`条目 ${entry.name} 数据段越界`);
  }
  const slice = archiveBytes.subarray(dataStart, dataEnd);

  let raw: Uint8Array;
  if (entry.method === 0) {
    raw = slice.slice();
  } else if (entry.method === 8) {
    raw = await inflateRaw(slice);
  } else {
    throw new Error(`暂不支持的压缩算法（Method ${entry.method}）`);
  }

  const actualCrc = crc32(raw);
  if (entry.crc !== 0 && actualCrc !== entry.crc) {
    throw new Error(`CRC-32 校验失败：期望 ${entry.crc.toString(16)}，实际 ${actualCrc.toString(16)}`);
  }
  return raw;
}

/* ============================================================
   文件魔数识别 + Hex Dump + 文本换行符/BOM 体检
   ============================================================ */

export interface FileSignatureInfo {
  format: string;
  mime: string;
  category: "image" | "archive" | "document" | "media" | "binary" | "text";
  magicHex: string;
  note: string;
}

function startsWithBytes(buf: Uint8Array, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

export function detectFileSignature(bytes: Uint8Array): FileSignatureInfo {
  const magicHex = Array.from(bytes.subarray(0, 8))
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");

  if (!bytes.length) {
    return { format: "空文件（0 字节）", mime: "application/octet-stream", category: "text", magicHex: "", note: "文件内容为空" };
  }
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: "PNG 无损位图", mime: "image/png", category: "image", magicHex, note: "标准 PNG 文件头（IHDR/IDAT 块结构）" };
  }
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return { format: "JPEG 图像", mime: "image/jpeg", category: "image", magicHex, note: "JFIF / Exif JPEG 图像流" };
  }
  if (startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return { format: "GIF 动图/位图", mime: "image/gif", category: "image", magicHex, note: "GIF87a / GIF89a 格式" };
  }
  if (startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { format: "WebP 现代图像", mime: "image/webp", category: "image", magicHex, note: "RIFF WEBP 容器" };
  }
  if (startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(bytes, [0x57, 0x41, 0x56, 0x45], 8)) {
    return { format: "WAV 无损音频", mime: "audio/wav", category: "media", magicHex, note: "RIFF WAVE PCM 音频流" };
  }
  if (startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { format: "PDF 文档", mime: "application/pdf", category: "document", magicHex, note: "%PDF- 标准便携文档" };
  }
  if (startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    return { format: "ZIP 归档（或 DOCX/XLSX/PPTX/JAR）", mime: "application/zip", category: "archive", magicHex, note: "PKZIP 容器，可切至「ZIP 解包浏览器」直接透视内容" };
  }
  if (startsWithBytes(bytes, [0x1f, 0x8b])) {
    return { format: "GZIP 压缩流", mime: "application/gzip", category: "archive", magicHex, note: "RFC 1952 GZIP 压缩文件" };
  }
  if (startsWithBytes(bytes, [0x00, 0x61, 0x73, 0x6d])) {
    return { format: "WebAssembly 模块 (.wasm)", mime: "application/wasm", category: "binary", magicHex, note: "WASM 二进制可执行字节码" };
  }
  if (startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46])) {
    return { format: "Linux ELF 可执行/共享库", mime: "application/x-elf", category: "binary", magicHex, note: "ELF 魔数（\\x7FELF）" };
  }
  if (startsWithBytes(bytes, [0x4d, 0x5a])) {
    return { format: "Windows PE 可执行/DLL", mime: "application/vnd.microsoft.portable-executable", category: "binary", magicHex, note: "DOS/PE MZ 头" };
  }
  if (startsWithBytes(bytes, [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66])) {
    return { format: "SQLite 3 数据库", mime: "application/vnd.sqlite3", category: "binary", magicHex, note: "SQLite format 3 二进制库文件" };
  }
  if (startsWithBytes(bytes, [0x49, 0x44, 0x33]) || startsWithBytes(bytes, [0xff, 0xfb])) {
    return { format: "MP3 音频", mime: "audio/mpeg", category: "media", magicHex, note: "ID3 标签或 MPEG Audio 帧" };
  }
  if (startsWithBytes(bytes, [0x4f, 0x67, 0x67, 0x53])) {
    return { format: "OGG 媒体容器", mime: "audio/ogg", category: "media", magicHex, note: "OggS 容器（Vorbis / Opus）" };
  }
  if (startsWithBytes(bytes, [0x66, 0x4c, 0x61, 0x43])) {
    return { format: "FLAC 无损音频", mime: "audio/flac", category: "media", magicHex, note: "fLaC 无损音频流" };
  }
  if (startsWithBytes(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    return { format: "MP4 / MOV 视频容器", mime: "video/mp4", category: "media", magicHex, note: "ISO Base Media (ftyp)" };
  }
  if (startsWithBytes(bytes, [0xef, 0xbb, 0xbf])) {
    return { format: "UTF-8 文本（含 BOM）", mime: "text/plain;charset=utf-8", category: "text", magicHex, note: "含 EF BB BF 字节顺序标记，可在下方一键去除 BOM" };
  }
  if (startsWithBytes(bytes, [0xff, 0xfe]) || startsWithBytes(bytes, [0xfe, 0xff])) {
    return { format: "UTF-16 文本（含 BOM）", mime: "text/plain;charset=utf-16", category: "text", magicHex, note: "UTF-16 字节序文本文件" };
  }

  // Heuristic: check for NUL bytes in first 2048 bytes
  const sampleLen = Math.min(2048, bytes.length);
  let nulCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) nulCount++;
  }
  if (nulCount === 0) {
    return { format: "UTF-8 纯文本 / 代码", mime: "text/plain;charset=utf-8", category: "text", magicHex, note: "无 NUL 字节，可作为文本安全预览与换行符清洗" };
  }

  return { format: "未知二进制数据", mime: "application/octet-stream", category: "binary", magicHex, note: `前 ${sampleLen} 字节包含 ${nulCount} 个 NUL 字节` };
}

export function formatHexDump(bytes: Uint8Array, offset = 0, maxBytes = 512): string[] {
  const start = Math.max(0, Math.min(bytes.length, offset));
  const end = Math.min(bytes.length, start + Math.max(16, maxBytes));
  const lines: string[] = [];

  for (let i = start; i < end; i += 16) {
    const addr = i.toString(16).padStart(8, "0");
    const hexLeft: string[] = [];
    const hexRight: string[] = [];
    let ascii = "";
    for (let j = 0; j < 16; j++) {
      if (i + j < end) {
        const b = bytes[i + j];
        const hx = b.toString(16).padStart(2, "0");
        if (j < 8) hexLeft.push(hx);
        else hexRight.push(hx);
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
      } else {
        if (j < 8) hexLeft.push("  ");
        else hexRight.push("  ");
        ascii += " ";
      }
    }
    lines.push(`${addr}  ${hexLeft.join(" ")}  ${hexRight.join(" ")}  |${ascii}|`);
  }
  return lines;
}

export interface TextDiagnostics {
  hasUtf8Bom: boolean;
  crlfCount: number;
  lfCount: number;
  crCount: number;
  lineEndingStyle: "LF (Unix)" | "CRLF (Windows)" | "CR (Classic)" | "混合换行符 ⚠️" | "单行文本";
  lineCount: number;
  charCount: number;
  trailingSpaceLines: number;
}

export function analyzeTextBytes(bytes: Uint8Array): TextDiagnostics {
  const hasUtf8Bom = startsWithBytes(bytes, [0xef, 0xbb, 0xbf]);
  const text = dec.decode(hasUtf8Bom ? bytes.subarray(3) : bytes);
  let crlfCount = 0;
  let lfCount = 0;
  let crCount = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\r") {
      if (text[i + 1] === "\n") {
        crlfCount++;
        i++;
      } else {
        crCount++;
      }
    } else if (ch === "\n") {
      lfCount++;
    }
  }

  const kinds = (crlfCount > 0 ? 1 : 0) + (lfCount > 0 ? 1 : 0) + (crCount > 0 ? 1 : 0);
  let lineEndingStyle: TextDiagnostics["lineEndingStyle"] = "单行文本";
  if (kinds > 1) lineEndingStyle = "混合换行符 ⚠️";
  else if (crlfCount > 0) lineEndingStyle = "CRLF (Windows)";
  else if (lfCount > 0) lineEndingStyle = "LF (Unix)";
  else if (crCount > 0) lineEndingStyle = "CR (Classic)";

  const lines = text.split(/\r\n|\n|\r/);
  const trailingSpaceLines = lines.filter((l) => /[ \t]+$/.test(l)).length;

  return {
    hasUtf8Bom,
    crlfCount,
    lfCount,
    crCount,
    lineEndingStyle,
    lineCount: lines.length,
    charCount: text.length,
    trailingSpaceLines,
  };
}

export function normalizeLineEndings(
  text: string,
  target: "lf" | "crlf",
  stripTrailingSpaces = false,
): string {
  const noBom = text.startsWith("\uFEFF") ? text.slice(1) : text;
  let lines = noBom.split(/\r\n|\n|\r/);
  if (stripTrailingSpaces) {
    lines = lines.map((l) => l.replace(/[ \t]+$/, ""));
  }
  return lines.join(target === "crlf" ? "\r\n" : "\n");
}
