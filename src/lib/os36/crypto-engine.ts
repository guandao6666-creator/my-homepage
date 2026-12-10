/**
 * Guandao OS 1.7 · 纯离线 WebCrypto 密码学与 2FA 引擎（零外部依赖）
 *
 * 全部基于浏览器与 Node 标准 `crypto.subtle`：
 * 1. RFC 4648 Base32 解码 + RFC 6238 / RFC 4226 TOTP 动态验证码（SHA-1 / SHA-256 / SHA-512）
 * 2. AES-256-GCM + PBKDF2-HMAC-SHA256 (210,000 次迭代) 认证加解密（GDENC1 便携密文格式）
 * 3. 文件与文本多算法摘要（SHA-256 / SHA-384 / SHA-512）与校验和比对
 * 4. JWT Base64URL 离线解析、过期状态诊断与 HS256 / HS384 / HS512 离线签名验证
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PBKDF2_ITERATIONS = 210_000;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(input: string): Uint8Array {
  const clean = String(input || "")
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** RFC 4648 Base32 解码（自动忽略空格、连字符与尾部填充 `=`） */
export function base32Decode(secret: string): Uint8Array {
  const clean = String(secret || "")
    .toUpperCase()
    .replace(/[\s\-=]+/g, "");
  if (!clean) throw new Error("Base32 密钥不能为空");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Base32 密钥包含非法字符：${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

export type TotpAlgorithm = "SHA-1" | "SHA-256" | "SHA-512";

export interface TotpOptions {
  secret: string;
  digits?: 6 | 8;
  period?: number;
  algorithm?: TotpAlgorithm;
  timestampMs?: number;
}

export interface TotpResult {
  code: string;
  remainingSec: number;
  period: number;
  counter: number;
}

/** RFC 6238 TOTP 动态验证码计算 */
export async function generateTotp(opts: TotpOptions): Promise<TotpResult> {
  const keyBytes = base32Decode(opts.secret);
  const digits = opts.digits === 8 ? 8 : 6;
  const period = Math.max(10, Math.min(120, Math.round(opts.period || 30)));
  const algorithm: TotpAlgorithm =
    opts.algorithm === "SHA-256" || opts.algorithm === "SHA-512" ? opts.algorithm : "SHA-1";
  const nowSec = Math.floor((opts.timestampMs ?? Date.now()) / 1000);
  const counter = Math.floor(nowSec / period);
  const remainingSec = period - (nowSec % period);

  // 8 字节大端无符号计数器
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }

  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "HMAC", hash: { name: algorithm } },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  const mod = Math.pow(10, digits);
  const code = String(binary % mod).padStart(digits, "0");

  return { code, remainingSec, period, counter };
}

export interface ParsedOtpAuth {
  label: string;
  issuer: string;
  secret: string;
  digits: 6 | 8;
  period: number;
  algorithm: TotpAlgorithm;
}

/** 解析标准 otpauth://totp/Issuer:Account?secret=... URI */
export function parseOtpAuthUri(uri: string): ParsedOtpAuth | null {
  const raw = String(uri || "").trim();
  if (!/^otpauth:\/\/totp\//i.test(raw)) return null;
  try {
    const u = new URL(raw);
    const secret = (u.searchParams.get("secret") || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!secret) return null;
    base32Decode(secret);
    const pathLabel = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
    const colonIdx = pathLabel.indexOf(":");
    const issuerFromPath = colonIdx > 0 ? pathLabel.slice(0, colonIdx).trim() : "";
    const accountName = colonIdx > 0 ? pathLabel.slice(colonIdx + 1).trim() : pathLabel.trim();
    const issuer = (u.searchParams.get("issuer") || issuerFromPath || "2FA 账号").trim();
    const digits = u.searchParams.get("digits") === "8" ? 8 : 6;
    const periodRaw = Number(u.searchParams.get("period") || 30);
    const period = Number.isFinite(periodRaw) && periodRaw >= 10 && periodRaw <= 120 ? Math.round(periodRaw) : 30;
    const algParam = (u.searchParams.get("algorithm") || "SHA1").toUpperCase();
    const algorithm: TotpAlgorithm =
      algParam === "SHA256" || algParam === "SHA-256"
        ? "SHA-256"
        : algParam === "SHA512" || algParam === "SHA-512"
          ? "SHA-512"
          : "SHA-1";
    return {
      label: accountName || issuer,
      issuer,
      secret,
      digits,
      period,
      algorithm,
    };
  } catch {
    return null;
  }
}

/* ============================================================
   AES-256-GCM + PBKDF2-HMAC-SHA256 文本加解密
   ============================================================ */

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** 加密文本为便携式 GDENC1 密文字符串（含随机 16B Salt 与 12B IV） */
export async function encryptTextArmor(plaintext: string, passphrase: string): Promise<string> {
  if (!passphrase) throw new Error("加密口令不能为空");
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveAesKey(passphrase, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `GDENC1.${bytesToBase64Url(salt)}.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipherBuf))}`;
}

/** 解密 GDENC1 密文字符串（口令错误或密文遭篡改会安全拒绝） */
export async function decryptTextArmor(armor: string, passphrase: string): Promise<string> {
  if (!passphrase) throw new Error("解密口令不能为空");
  const parts = String(armor || "").trim().split(".");
  if (parts.length !== 4 || parts[0] !== "GDENC1") {
    throw new Error("密文格式无效（需要以 GDENC1. 开头的 4 段格式）");
  }
  let salt: Uint8Array;
  let iv: Uint8Array;
  let cipher: Uint8Array;
  try {
    salt = base64UrlToBytes(parts[1]);
    iv = base64UrlToBytes(parts[2]);
    cipher = base64UrlToBytes(parts[3]);
  } catch {
    throw new Error("密文 Base64URL 编码损坏");
  }
  if (salt.length !== 16 || iv.length !== 12 || cipher.length < 16) {
    throw new Error("密文参数长度不符合 AES-256-GCM 规范");
  }
  const key = await deriveAesKey(passphrase, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plainBuf);
  } catch {
    throw new Error("解密失败：口令错误或密文已被篡改");
  }
}

/* ============================================================
   文件 / 文本多算法摘要与校验
   ============================================================ */

export type DigestAlgorithm = "SHA-256" | "SHA-384" | "SHA-512";

export async function computeBytesHash(data: Uint8Array, algorithm: DigestAlgorithm = "SHA-256"): Promise<string> {
  const buf = await crypto.subtle.digest(algorithm, data as BufferSource);
  return bytesToHex(new Uint8Array(buf));
}

export function compareChecksum(actualHex: string, expectedHex: string): { match: boolean; normalizedExpected: string } {
  const normA = String(actualHex || "").trim().toLowerCase().replace(/\s+/g, "");
  const normB = String(expectedHex || "").trim().toLowerCase().replace(/\s+/g, "");
  return { match: Boolean(normA && normB && normA === normB), normalizedExpected: normB };
}

/* ============================================================
   JWT 离线解析与 HMAC 签名校验
   ============================================================ */

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signatureB64: string;
  signingInput: string;
  alg: string;
  status: "valid-window" | "expired" | "not-yet-valid" | "no-exp";
  expText?: string;
  iatText?: string;
}

export function decodeJwt(token: string): DecodedJwt {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) throw new Error("JWT 必须包含 3 段（header.payload.signature）");
  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0]))) as Record<string, unknown>;
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1]))) as Record<string, unknown>;
  const alg = typeof header.alg === "string" ? header.alg : "unknown";
  const nowSec = Math.floor(Date.now() / 1000);

  let status: DecodedJwt["status"] = "no-exp";
  let expText: string | undefined;
  let iatText: string | undefined;

  if (typeof payload.iat === "number" && Number.isFinite(payload.iat)) {
    iatText = new Date(payload.iat * 1000).toLocaleString("zh-CN", { hour12: false });
  }
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
    expText = new Date(payload.exp * 1000).toLocaleString("zh-CN", { hour12: false });
    if (nowSec >= payload.exp) status = "expired";
    else if (typeof payload.nbf === "number" && nowSec < payload.nbf) status = "not-yet-valid";
    else status = "valid-window";
  }

  return {
    header,
    payload,
    signatureB64: parts[2],
    signingInput: `${parts[0]}.${parts[1]}`,
    alg,
    status,
    expText,
    iatText,
  };
}

export async function verifyJwtHmac(token: string, secret: string): Promise<{ ok: boolean; reason: string }> {
  const decoded = decodeJwt(token);
  const hashMap: Record<string, DigestAlgorithm> = {
    HS256: "SHA-256",
    HS384: "SHA-384",
    HS512: "SHA-512",
  };
  const hash = hashMap[decoded.alg.toUpperCase()];
  if (!hash) {
    return { ok: false, reason: `当前仅支持本地 HMAC 验签（HS256/HS384/HS512），该令牌算法为 ${decoded.alg}` };
  }
  if (!secret) return { ok: false, reason: "请输入用于验证的 HMAC 密钥" };
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: { name: hash } },
    false,
    ["sign"],
  );
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(decoded.signingInput)),
  );
  const actualSig = base64UrlToBytes(decoded.signatureB64);
  if (expectedSig.length !== actualSig.length) {
    return { ok: false, reason: "签名长度不匹配，验证未通过" };
  }
  let diff = 0;
  for (let i = 0; i < expectedSig.length; i++) diff |= expectedSig[i] ^ actualSig[i];
  return diff === 0
    ? { ok: true, reason: `${decoded.alg} 签名验证通过 ✓` }
    : { ok: false, reason: "签名不匹配：密钥错误或载荷已被修改" };
}
