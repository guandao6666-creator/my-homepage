import { describe, expect, it } from "vitest";
import { QA_CATEGORIES, normalizeQaCategory, normalizeQaTags } from "../../worker/api/community/qa.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import { buildQaMarkdown } from "../../src/lib/os36/qa-view";
import {
  RESUME_PRESETS,
  analyzeResumeQuality,
  resumeToMarkdown,
  resumeToStandaloneHtml,
  validateResumeImport,
} from "../../src/lib/os36/resume";
import {
  apcaContrast,
  evaluateWcag,
  exportCssVariables,
  exportDtcgJson,
  exportTailwindV4Theme,
  generateHarmonies,
  generateShadeScale,
  oklchToRgb,
  parseHexColor,
  rgbToHex,
  rgbToOklch,
  simulateColorVision,
  suggestAccessibleColor,
  wcagContrastRatio,
} from "../../src/lib/os36/color-engine";
import { DIAGRAM_TEMPLATES, diagramToSvg, layoutDiagram, parseDiagram } from "../../src/lib/os36/diagram-engine";
import {
  base32Decode,
  bytesToBase64Url,
  compareChecksum,
  computeBytesHash,
  decodeJwt,
  decryptTextArmor,
  encryptTextArmor,
  generateTotp,
  parseOtpAuthUri,
  verifyJwtHmac,
} from "../../src/lib/os36/crypto-engine";

describe("Guandao OS 1.7 · Community Q&A Desk", () => {
  it("normalizes Q&A categories, tags, rate limits and notification copy", () => {
    expect(Object.keys(QA_CATEGORIES)).toEqual(["dev", "study", "design", "os", "life"]);
    expect(normalizeQaCategory("STUDY")).toBe("study");
    expect(normalizeQaCategory("unknown-cat")).toBe("dev");
    expect(normalizeQaTags("#D1, workers, d1, 排错, 多余")).toEqual(["D1", "workers", "排错"]);

    expect(matchRateRule("/api/community/qa", "POST")?.rule).toBe("community-qa");
    expect(matchRateRule("/api/community/qa/1234/answers", "POST")?.rule).toBe("community-qa-answer");

    const answeredItem = {
      id: "n1",
      type: "qa_answered" as const,
      targetType: "qa_question",
      targetId: "q1",
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "D1 迁移问题" },
      read: false,
      createdAt: Date.now(),
      actor: { id: "u2", handle: "helper", displayName: "热心伙伴", avatarUrl: null },
    };
    expect(notificationTitle(answeredItem)).toContain("新回答");
    expect(notificationBody(answeredItem)).toContain("D1 迁移问题");

    const acceptedItem = { ...answeredItem, type: "qa_accepted" as const };
    expect(notificationTitle(acceptedItem)).toContain("最佳答案");
    expect(notificationBody(acceptedItem)).toContain("D1 迁移问题");
  });

  it("serializes Q&A thread to clean Markdown for Guandao Notes", () => {
    const md = buildQaMarkdown(
      {
        id: "q1",
        title: "如何做离线二维码？",
        category: "dev",
        categoryEmoji: "💻",
        categoryLabel: "编程开发",
        body: "想要零依赖实现",
        tags: ["QR", "Canvas"],
        solved: true,
        acceptedAnswerId: "a1",
        answerCount: 1,
        isOwn: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        author: { id: "u1", handle: "a", displayName: "提问者", avatarUrl: null },
      },
      [
        {
          id: "a1",
          questionId: "q1",
          body: "使用 GF(256) 里德-所罗门纠错编码即可。",
          upvoteCount: 5,
          upvotedByMe: false,
          isAccepted: true,
          isOwn: false,
          createdAt: Date.now(),
          author: { id: "u2", handle: "b", displayName: "解答者", avatarUrl: null },
        },
      ],
    );
    expect(md).toContain("# 如何做离线二维码？");
    expect(md).toContain("已采纳最佳答案");
    expect(md).toContain("GF(256)");
  });
});

describe("Guandao OS 1.7 · Aurora Resume & Doc Studio", () => {
  it("scores rich quantified resumes high and flags sparse resumes with actionable tips", () => {
    const rich = analyzeResumeQuality(RESUME_PRESETS.dev);
    expect(rich.score).toBeGreaterThanOrEqual(85);
    expect(rich.quantifiedBullets).toBeGreaterThanOrEqual(3);

    const sparse = analyzeResumeQuality({
      ...RESUME_PRESETS.dev,
      email: "",
      phone: "",
      website: "",
      summary: "",
      education: [],
      experience: [{ id: "e1", org: "某团队", role: "成员", period: "2025", bullets: ["日常写代码"] }],
      skills: [],
      awards: [],
    });
    expect(sparse.score).toBeLessThan(40);
    expect(sparse.suggestions.length).toBeGreaterThanOrEqual(3);
  });

  it("exports Markdown, escapes HTML safely, and validates JSON imports", () => {
    const md = resumeToMarkdown(RESUME_PRESETS.research);
    expect(md).toContain("# 周清远");
    expect(md).toContain("## 教育背景");

    const xssDoc = { ...RESUME_PRESETS.dev, name: `<script>alert(1)</script>` };
    const html = resumeToStandaloneHtml(xssDoc);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    expect(validateResumeImport(null)).toBeNull();
    const restored = validateResumeImport({ name: "测试人", title: "工程师", accent: "bad", fontSize: 99 });
    expect(restored?.name).toBe("测试人");
    expect(restored?.fontSize).toBe(14);
    expect(restored?.accent).toBe("#2563eb");
  });
});

describe("Guandao OS 1.7 · Aurora Color & Design Token Studio", () => {
  it("performs accurate sRGB <-> OKLCH roundtrip and 11-step shade generation", () => {
    const rgb = parseHexColor("#3b82f6")!;
    const ok = rgbToOklch(rgb);
    const back = oklchToRgb(ok);
    expect(Math.abs(back.r - rgb.r)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.g - rgb.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.b - rgb.b)).toBeLessThanOrEqual(2);

    const scale = generateShadeScale("#3b82f6");
    expect(scale).toHaveLength(11);
    expect(scale[0].step).toBe(50);
    expect(scale[10].step).toBe(950);
    expect(scale[0].oklch.l).toBeGreaterThan(scale[5].oklch.l);
    expect(scale[5].oklch.l).toBeGreaterThan(scale[10].oklch.l);

    expect(exportCssVariables("My Brand", scale)).toContain("--my-brand-500:");
    expect(exportTailwindV4Theme("brand", scale)).toContain("@theme {");
    const dtcg = JSON.parse(exportDtcgJson("brand", scale)) as Record<string, Record<string, { $value: string }>>;
    expect(dtcg.brand["500"].$value).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("computes WCAG/APCA contrast, auto-fixes inaccessible colors, and simulates color vision", () => {
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };
    expect(wcagContrastRatio(white, black)).toBe(21);
    expect(evaluateWcag(21).grade).toBe("AAA");
    expect(Math.abs(apcaContrast(black, white))).toBeGreaterThan(100);

    const lowFg = parseHexColor("#64748b")!;
    const darkBg = parseHexColor("#1e293b")!;
    expect(wcagContrastRatio(lowFg, darkBg)).toBeLessThan(4.5);

    const fixedAa = suggestAccessibleColor(lowFg, darkBg, 4.5);
    expect(wcagContrastRatio(fixedAa, darkBg)).toBeGreaterThanOrEqual(4.5);

    const fixedAaa = suggestAccessibleColor(lowFg, darkBg, 7.0);
    expect(wcagContrastRatio(fixedAaa, darkBg)).toBeGreaterThanOrEqual(7.0);

    const mono = simulateColorVision({ r: 240, g: 80, b: 40 }, "achromatopsia");
    expect(mono.r).toBe(mono.g);
    expect(mono.g).toBe(mono.b);

    const harmonies = generateHarmonies("#3b82f6");
    expect(harmonies).toHaveLength(5);
    expect(rgbToHex(white)).toBe("#ffffff");
  });
});

describe("Guandao OS 1.7 · Aurora Diagram & Flowchart Studio", () => {
  it("parses and lays out cyclic flowcharts with subgraphs and exports safe SVG", () => {
    const parsed = parseDiagram(DIAGRAM_TEMPLATES.auth.code);
    expect(parsed.kind).toBe("flowchart");
    const layout = layoutDiagram(parsed);
    expect(layout.kind).toBe("flowchart");
    if (layout.kind === "flowchart") {
      expect(layout.nodes.length).toBeGreaterThanOrEqual(7);
      expect(layout.edges.some((e) => e.isBackEdge)).toBe(true);
    }

    const arch = layoutDiagram(parseDiagram(DIAGRAM_TEMPLATES.arch.code));
    expect(arch.kind).toBe("flowchart");
    if (arch.kind === "flowchart") {
      expect(arch.direction).toBe("LR");
      expect(arch.groups.length).toBe(3);
    }

    const xssChart = layoutDiagram(parseDiagram(`flowchart TD\n  A[<script>x</script>] --> B[Safe]`));
    const svg = diagramToSvg(xssChart, "paper");
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("<script>x</script>");
    expect(svg).toContain("&lt;script&gt;x&lt;/script&gt;");
  });

  it("parses and lays out sequence diagrams with notes and messages", () => {
    const parsed = parseDiagram(DIAGRAM_TEMPLATES.seq.code);
    expect(parsed.kind).toBe("sequence");
    const layout = layoutDiagram(parsed);
    expect(layout.kind).toBe("sequence");
    if (layout.kind === "sequence") {
      expect(layout.participants.length).toBe(3);
      expect(layout.events.length).toBe(7);
      expect(layout.events.some((e) => e.kind === "note")).toBe(true);
    }
    const svg = diagramToSvg(layout, "aurora");
    expect(svg).toContain("Edge Worker");
  });
});

describe("Guandao OS 1.7 · Aurora Crypto & 2FA Vault", () => {
  it("matches official RFC 6238 Appendix B TOTP test vector and parses otpauth URIs", async () => {
    // RFC 6238 SHA-1 seed "12345678901234567890" -> Base32: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
    // At T = 59s (counter = 1), 8-digit = 94287082, 6-digit = 287082
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(new TextDecoder().decode(base32Decode(secret))).toBe("12345678901234567890");
    const res8 = await generateTotp({ secret, digits: 8, period: 30, algorithm: "SHA-1", timestampMs: 59_000 });
    expect(res8.code).toBe("94287082");
    const res6 = await generateTotp({ secret, digits: 6, period: 30, algorithm: "SHA-1", timestampMs: 59_000 });
    expect(res6.code).toBe("287082");
    expect(res6.remainingSec).toBe(1);

    const parsed = parseOtpAuthUri("otpauth://totp/GitHub:guandao@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&digits=6&period=30");
    expect(parsed?.issuer).toBe("GitHub");
    expect(parsed?.label).toBe("guandao@example.com");
    expect(parsed?.secret).toBe("JBSWY3DPEHPK3PXP");
  });

  it("encrypts and decrypts text with AES-256-GCM and rejects wrong passphrases or tampering", async () => {
    const plaintext = "机密恢复码：AURORA-2026-MERIDIAN-9981";
    const armor = await encryptTextArmor(plaintext, "StrongPass#2026");
    expect(armor.startsWith("GDENC1.")).toBe(true);
    expect(await decryptTextArmor(armor, "StrongPass#2026")).toBe(plaintext);

    await expect(decryptTextArmor(armor, "WrongPass")).rejects.toThrow(/口令错误|篡改/);
    const tampered = armor.slice(0, -4) + (armor.endsWith("AAAA") ? "BBBB" : "AAAA");
    await expect(decryptTextArmor(tampered, "StrongPass#2026")).rejects.toThrow();
  });

  it("computes SHA-256 digests and verifies HS256 JWT signatures offline", async () => {
    const digest = await computeBytesHash(new TextEncoder().encode("abc"), "SHA-256");
    expect(digest).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(compareChecksum(digest, digest.toUpperCase()).match).toBe(true);

    // Build a real HS256 JWT and verify it
    const hdr = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
    const pay = bytesToBase64Url(
      new TextEncoder().encode(JSON.stringify({ sub: "guandao", exp: Math.floor(Date.now() / 1000) + 3600 })),
    );
    const signingInput = `${hdr}.${pay}`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("top-secret-key"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingInput))));
    const token = `${signingInput}.${sig}`;

    const decoded = decodeJwt(token);
    expect(decoded.alg).toBe("HS256");
    expect(decoded.status).toBe("valid-window");
    expect(decoded.payload.sub).toBe("guandao");

    expect((await verifyJwtHmac(token, "top-secret-key")).ok).toBe(true);
    expect((await verifyJwtHmac(token, "wrong-secret")).ok).toBe(false);
  });
});
