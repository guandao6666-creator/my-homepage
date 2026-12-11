/**
 * Guandao OS 1.10 · Polaris Atelier（北极星工坊）核心引擎单元测试
 *
 * 覆盖五大支柱模块：
 * 1. Community Debates 分类/立场校验、通知文案与限流规则
 * 2. ShotLab 多语言词法高亮、高亮行解析、真实像素马赛克与长图/宫格布局
 * 3. NetLab IPv4 CIDR(/31,/32)/VLSM/归属检测、IPv6 RFC 5952、URL/UTM 与 CSP 审计
 * 4. TypeLab WPM/CPM/准确率/弱键统计与训练报告生成
 * 5. ZipLab IEEE CRC-32、纯前端 ZIP 打包+解包+校验闭环、Magic Bytes、Hex 与 BOM/CRLF 清洗
 */

import { describe, expect, it } from "vitest";
import {
  DEBATE_CATEGORIES,
  normalizeDebateCategory,
  normalizeDebateStance,
} from "../../worker/api/community/debates.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import {
  classifyDiffLine,
  computeStitchLayout,
  parseLineSpec,
  pixelateRegion,
  tokenizeCode,
} from "../../src/lib/os39/shot-engine";
import {
  allocateVlsm,
  analyzeIpv4Cidr,
  analyzeIpv6Cidr,
  auditCspHeader,
  buildUrlWithParams,
  isIpv4InCidr,
  parseUrlParts,
  splitIpv4Subnets,
} from "../../src/lib/os39/net-engine";
import {
  buildTypingReportMarkdown,
  evaluateTypingProgress,
  summarizeTypingHistory,
} from "../../src/lib/os39/typing-engine";
import {
  analyzeTextBytes,
  crc32,
  createZipArchive,
  detectFileSignature,
  extractZipEntry,
  formatHexDump,
  normalizeLineEndings,
  parseZipArchive,
} from "../../src/lib/os39/zip-engine";

describe("Guandao OS 1.10 · Community Debates", () => {
  it("normalizes categories, stances, rate limits, and notifications accurately", () => {
    expect(Object.keys(DEBATE_CATEGORIES)).toEqual(["tech", "career", "study", "design", "life"]);
    expect(normalizeDebateCategory("DESIGN")).toBe("design");
    expect(normalizeDebateCategory("unknown")).toBe("tech");
    expect(normalizeDebateStance("pro")).toBe("pro");
    expect(normalizeDebateStance("CON")).toBe("con");
    expect(normalizeDebateStance("neutral")).toBe("neutral");
    expect(normalizeDebateStance("invalid")).toBeNull();

    expect(matchRateRule("/api/community/debates", "POST")?.rule).toBe("community-debate");
    expect(matchRateRule("/api/community/debates/abc-123/args", "POST")?.rule).toBe("community-debate-arg");

    const arguedNotif: Parameters<typeof notificationTitle>[0] = {
      id: "n1",
      type: "debate_argued",
      actor: { id: "u1", displayName: "极光架构师", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "本地 Markdown vs 云端 Notion", stance: "pro", excerpt: "数据完全在自己手里更安心" },
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle(arguedNotif)).toBe("观点辩题收到新论点");
    expect(notificationBody(arguedNotif)).toContain("正方论点");
    expect(notificationBody(arguedNotif)).toContain("本地 Markdown vs 云端 Notion");

    const endorsedNotif: Parameters<typeof notificationTitle>[0] = {
      ...arguedNotif,
      type: "debate_endorsed",
    };
    expect(notificationTitle(endorsedNotif)).toBe("辩论论点获得认同");
    expect(notificationBody(endorsedNotif)).toContain("认同了你在");
  });
});

describe("Guandao OS 1.10 · ShotLab Engine", () => {
  it("tokenizes multi-language code and parses highlight ranges & diff lines", () => {
    const tokens = tokenizeCode(`const x = 42; // hello\nreturn "ok";`, "ts");
    expect(tokens).toHaveLength(2);
    expect(tokens[0].some((t) => t.kind === "keyword" && t.text === "const")).toBe(true);
    expect(tokens[0].some((t) => t.kind === "number" && t.text === "42")).toBe(true);
    expect(tokens[0].some((t) => t.kind === "comment")).toBe(true);
    expect(tokens[1].some((t) => t.kind === "string" && t.text === '"ok"')).toBe(true);

    const hl = parseLineSpec("1, 4-6, 9");
    expect(Array.from(hl).sort((a, b) => a - b)).toEqual([1, 4, 5, 6, 9]);
    expect(classifyDiffLine("+added line")).toBe("add");
    expect(classifyDiffLine("-removed line")).toBe("del");
    expect(classifyDiffLine("+++ b/file.ts")).toBeNull();
  });

  it("pixelates RGBA regions irreversibly and computes vertical/grid stitch layouts", () => {
    // 4x4 image with top-left 2x2 having mixed values (0, 200) -> average 100
    const img = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      const val = i % 2 === 0 ? 0 : 200;
      img[i * 4] = val;
      img[i * 4 + 1] = val;
      img[i * 4 + 2] = val;
      img[i * 4 + 3] = 255;
    }
    pixelateRegion(img, 4, 4, 0, 0, 2, 2, 2);
    // All 4 pixels inside the 2x2 block should now be averaged to 100
    expect(img[0]).toBe(100);
    expect(img[4]).toBe(100);
    expect(img[16]).toBe(100);
    expect(img[20]).toBe(100);

    const vert = computeStitchLayout(
      [
        { width: 800, height: 400 },
        { width: 400, height: 400 },
      ],
      "vertical",
      { gap: 10, padding: 20, targetWidth: 800 },
    );
    expect(vert.canvasWidth).toBe(840);
    expect(vert.rects).toHaveLength(2);
    expect(vert.rects[0].dh).toBe(400);
    expect(vert.rects[1].dh).toBe(800);
    expect(vert.canvasHeight).toBe(20 + 400 + 10 + 800 + 20);

    const grid = computeStitchLayout(
      [
        { width: 600, height: 600 },
        { width: 600, height: 600 },
        { width: 600, height: 600 },
      ],
      "grid2",
      { gap: 12, padding: 16, targetWidth: 800 },
    );
    expect(grid.rects).toHaveLength(3);
    expect(grid.rects[2].dy).toBeGreaterThan(grid.rects[0].dy);
  });
});

describe("Guandao OS 1.10 · NetLab Engine", () => {
  it("computes IPv4 CIDR (/24, /31, /32), containment, equal split, and VLSM plans", () => {
    const c24 = analyzeIpv4Cidr("192.168.10.42/24");
    expect(c24?.network).toBe("192.168.10.0");
    expect(c24?.broadcast).toBe("192.168.10.255");
    expect(c24?.firstHost).toBe("192.168.10.1");
    expect(c24?.lastHost).toBe("192.168.10.254");
    expect(c24?.usableHosts).toBe(254);
    expect(c24?.mask).toBe("255.255.255.0");
    expect(c24?.wildcard).toBe("0.0.0.255");

    const c31 = analyzeIpv4Cidr("172.16.0.0/31");
    expect(c31?.usableHosts).toBe(2);
    expect(c31?.firstHost).toBe("172.16.0.0");
    expect(c31?.lastHost).toBe("172.16.0.1");

    const c32 = analyzeIpv4Cidr("10.0.0.5 255.255.255.255");
    expect(c32?.prefix).toBe(32);
    expect(c32?.usableHosts).toBe(1);

    expect(isIpv4InCidr("192.168.10.200", "192.168.10.0/24")).toBe(true);
    expect(isIpv4InCidr("192.168.11.1", "192.168.10.0/24")).toBe(false);

    const slices = splitIpv4Subnets("192.168.10.0/24", 26);
    expect(slices).toHaveLength(4);
    expect(slices[0].cidr).toBe("192.168.10.0/26");
    expect(slices[3].cidr).toBe("192.168.10.192/26");

    const vlsm = allocateVlsm("10.20.0.0/24", [
      { name: "Dev", hosts: 100 },
      { name: "Ops", hosts: 50 },
      { name: "P2P", hosts: 2 },
    ]);
    expect(vlsm?.overflow).toBe(false);
    expect(vlsm?.allocations[0].cidr).toBe("10.20.0.0/25");
    expect(vlsm?.allocations[1].cidr).toBe("10.20.0.128/26");
    expect(vlsm?.allocations[2].cidr).toBe("10.20.0.192/30");
  });

  it("compresses/expands IPv6 (RFC 5952), builds URLs, and audits CSP headers", () => {
    const v6 = analyzeIpv6Cidr("2001:0db8:0000:0000:0000:ff00:0042:8329/64");
    expect(v6?.canonical).toBe("2001:db8::ff00:42:8329");
    expect(v6?.expanded).toBe("2001:0db8:0000:0000:0000:ff00:0042:8329");
    expect(v6?.networkStart).toBe("2001:db8::");

    const parsed = parseUrlParts("https://guandao.xin/blog?a=1&b=2#top");
    expect(parsed?.hostname).toBe("guandao.xin");
    expect(parsed?.params).toHaveLength(2);
    const rebuilt = buildUrlWithParams("https://guandao.xin/blog", [
      { key: "utm_source", value: "polaris" },
    ]);
    expect(rebuilt).toBe("https://guandao.xin/blog?utm_source=polaris");

    const weakCsp = auditCspHeader("default-src *; script-src 'unsafe-inline' 'unsafe-eval'");
    expect(weakCsp.score).toBeLessThan(40);
    expect(weakCsp.findings.some((f) => f.severity === "high")).toBe(true);

    const strongCsp = auditCspHeader(
      "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
    );
    expect(strongCsp.score).toBe(100);
  });
});

describe("Guandao OS 1.10 · TypeLab Engine", () => {
  it("evaluates WPM, CPM, accuracy, weak keys, and builds summary markdown", () => {
    const target = "const fn = (a: number) => a + 1;";
    const m = evaluateTypingProgress(target, target, 12_000, { "=": 2, ">": 1 }, "code");
    expect(m.completed).toBe(true);
    expect(m.accuracyPct).toBe(100);
    expect(m.wpm).toBe(Math.round((target.length / 5) / 0.2));
    expect(m.weakKeys[0].key).toBe("=");
    expect(m.weakKeys[0].errors).toBe(2);

    const hist = [
      { id: "1", mode: "code" as const, title: "TS", wpm: 72, cpm: 360, accuracyPct: 97.5, elapsedSec: 15, chars: 90, at: Date.now() },
      { id: "2", mode: "chinese" as const, title: "中文", wpm: 88, cpm: 88, accuracyPct: 99, elapsedSec: 20, chars: 30, at: Date.now() },
    ];
    const sum = summarizeTypingHistory(hist);
    expect(sum.bestWpmByMode.code).toBe(72);
    expect(sum.bestWpmByMode.chinese).toBe(88);
    const md = buildTypingReportMarkdown(hist, m);
    expect(md).toContain("极光双语打字与代码盲打训练报告");
    expect(md).toContain("72 WPM");
  });
});

describe("Guandao OS 1.10 · ZipLab Engine", () => {
  it("computes standard IEEE CRC-32 and round-trips ZIP creation & extraction with verification", async () => {
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    expect(crc32(enc.encode("123456789"))).toBe(0xcbf43926);

    const textPayload = "Guandao OS 1.10 Polaris Atelier! ".repeat(40);
    const archive = await createZipArchive(
      [
        { name: "docs/readme.md", data: enc.encode(textPayload) },
        { name: "meta.json", data: enc.encode('{"ok":true}') },
      ],
      { compress: true },
    );

    const sig = detectFileSignature(archive);
    expect(sig.category).toBe("archive");
    expect(sig.format).toContain("ZIP");

    const parsed = parseZipArchive(archive);
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].name).toBe("docs/readme.md");
    expect(parsed.entries[1].name).toBe("meta.json");

    const extracted0 = await extractZipEntry(archive, parsed.entries[0]);
    const extracted1 = await extractZipEntry(archive, parsed.entries[1]);
    expect(dec.decode(extracted0)).toBe(textPayload);
    expect(dec.decode(extracted1)).toBe('{"ok":true}');
  });

  it("identifies binary magic bytes, formats hex dumps, and normalizes BOM/CRLF", () => {
    const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    expect(detectFileSignature(pngHead).mime).toBe("image/png");

    const hexLines = formatHexDump(pngHead, 0, 64);
    expect(hexLines[0]).toContain("89 50 4e 47");
    expect(hexLines[0]).toContain(".PNG");

    const rawText = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("a  \r\nb\nc\r\n")]);
    const diag = analyzeTextBytes(rawText);
    expect(diag.hasUtf8Bom).toBe(true);
    expect(diag.crlfCount).toBe(2);
    expect(diag.lfCount).toBe(1);
    expect(diag.lineEndingStyle).toContain("混合");
    expect(diag.trailingSpaceLines).toBe(1);

    const cleaned = normalizeLineEndings("\uFEFFa  \r\nb\nc\r\n", "lf", true);
    expect(cleaned).toBe("a\nb\nc\n");
  });
});
