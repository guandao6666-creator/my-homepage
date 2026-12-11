import { describe, expect, it } from "vitest";
import {
  buildInvoiceCsv,
  buildInvoiceMarkdown,
  buildInvoiceStandaloneHtml,
  calculateInvoiceTotals,
  formatMoney,
  INVOICE_TEMPLATES,
  toChineseRmbUppercase,
} from "../../src/lib/os41/invoice-engine";
import {
  auditConfigSecrets,
  flattenConfig,
  parseConfig,
  queryJsonPath,
  redactConfigSecrets,
  semanticDiffConfigs,
  stringifyConfig,
} from "../../src/lib/os41/config-engine";
import {
  analyzeTrack,
  computeSolarEvents,
  convertCoord,
  decimalToDms,
  decodeGeohash,
  encodeGeohash,
  haversineDistanceKm,
  initialBearingDeg,
  parseDmsOrDecimal,
  parseTrackInput,
  SAMPLE_TRACKS,
  sampleGreatCircle,
} from "../../src/lib/os41/geo-engine";
import {
  analyzeProseStats,
  exportBibtex,
  exportRis,
  formatCitation,
  parseBibtex,
  parseTableFromText,
  polishTypography,
  renderLatexTable,
  renderMarkdownTable,
  renderUnicodeBoxTable,
  SAMPLE_BIBTEX,
} from "../../src/lib/os41/cite-engine";
import { buildShowcaseMarkdown } from "../../src/lib/os41/showcase-view";
import {
  normalizeShowcaseCategory,
  normalizeShowcaseFeedbackKind,
  normalizeShowcaseStage,
  normalizeStackTags,
  sanitizeHttpsUrl,
} from "../../worker/api/community/showcase.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";

describe("Guandao OS 1.12 Altair Studio · InvoiceLab Engine", () => {
  it("converts RMB amounts accurately into Chinese financial uppercase", () => {
    expect(toChineseRmbUppercase(0)).toBe("零元整");
    expect(toChineseRmbUppercase(100.05)).toBe("壹佰元零伍分");
    expect(toChineseRmbUppercase(10050.5)).toBe("壹万零伍拾元伍角整");
    expect(toChineseRmbUppercase(123456.78)).toBe("壹拾贰万叁仟肆佰伍拾陆元柒角捌分");
    expect(toChineseRmbUppercase(-42)).toBe("负肆拾贰元整");
  });

  it("computes cent-exact line items, discounts, grouped taxes, and balance due", () => {
    const doc = INVOICE_TEMPLATES["dev-quote-cny"].create();
    const totals = calculateInvoiceTotals(doc);
    // 5*1800 = 9000; 12*2000*(1-0.05) = 22800; 1*3500 = 3500 -> net = 35300
    expect(totals.netAfterItemDiscount).toBe(35300);
    // 6% tax on 35300 = 2118
    expect(totals.taxTotal).toBe(2118);
    expect(totals.grandTotal).toBe(37418);
    expect(totals.balanceDue).toBe(27418);
    expect(totals.rmbUppercase).toBe("贰万柒仟肆佰壹拾捌元整");
    expect(formatMoney(totals.balanceDue, "CNY")).toBe("¥27,418.00");
    expect(formatMoney(12800, "JPY")).toBe("¥12,800");
  });

  it("exports escaped standalone HTML, CSV, and Notes Markdown", () => {
    const doc = INVOICE_TEMPLATES["freelance-usd"].create();
    doc.buyerName = "<Northstar & Co>";
    const html = buildInvoiceStandaloneHtml(doc);
    expect(html).toContain("&lt;Northstar &amp; Co&gt;");
    expect(html).not.toContain("<Northstar & Co>");
    expect(buildInvoiceCsv(doc)).toContain("Frontend Performance Optimization Sprint");
    expect(buildInvoiceMarkdown(doc)).toContain(doc.number);
  });
});

describe("Guandao OS 1.12 Altair Studio · ConfigLab Engine", () => {
  it("converts cleanly across JSONC, YAML, TOML, XML, .env, and QueryString", () => {
    const jsonc = `{
      // comment
      "app": "guandao",
      "port": 8080,
      "tls": { "enabled": true, "version": "1.3" },
      "tags": ["os", "edge",],
    }`;
    const parsed = parseConfig(jsonc, "json") as Record<string, unknown>;
    expect(parsed.app).toBe("guandao");
    expect(parsed.port).toBe(8080);

    const yamlText = stringifyConfig(parsed, "yaml");
    expect(parseConfig(yamlText, "yaml")).toEqual(parsed);

    const tomlText = stringifyConfig(parsed, "toml");
    expect(parseConfig(tomlText, "toml")).toEqual(parsed);

    const xmlText = stringifyConfig({ root: { app: "guandao", port: 8080 } }, "xml");
    const xmlBack = parseConfig(xmlText, "xml") as { root: { app: string; port: number } };
    expect(xmlBack.root.app).toBe("guandao");
    expect(xmlBack.root.port).toBe(8080);

    const envBack = parseConfig("export APP_PORT=4321\nDEBUG=true\nNAME=\"Guandao OS\"", "env") as Record<string, unknown>;
    expect(envBack.APP_PORT).toBe(4321);
    expect(envBack.DEBUG).toBe(true);
    expect(envBack.NAME).toBe("Guandao OS");
  });

  it("supports JSONPath queries, flattening, cross-format semantic diff, and secret redaction", () => {
    const a = parseConfig(`services:\n  web:\n    port: 80\n  api:\n    port: 3000\n`, "yaml");
    const b = parseConfig(`{"services":{"api":{"port":3001},"web":{"port":80},"worker":{"port":4000}}}`, "json");
    expect(queryJsonPath(a, "$..port")).toEqual([80, 3000]);
    expect(flattenConfig(a).length).toBe(2);

    const diffs = semanticDiffConfigs(a, b);
    expect(diffs.some((d) => d.path === "$.services.api.port" && d.kind === "changed")).toBe(true);
    expect(diffs.some((d) => d.path === "$.services.worker" && d.kind === "added")).toBe(true);

    const leak = `DATABASE_URL=postgres://admin:TopSecret123@db:5432/app\nAPI_KEY=sk-live-1234567890abcdefghij`;
    const findings = auditConfigSecrets(leak);
    expect(findings.length).toBeGreaterThanOrEqual(2);
    const safe = redactConfigSecrets(leak);
    expect(safe).not.toContain("TopSecret123");
    expect(safe).not.toContain("sk-live-1234567890abcdefghij");
    expect(safe).toContain("***REDACTED");
  });
});

describe("Guandao OS 1.12 Altair Studio · GeoLab Engine", () => {
  it("accurately round-trips WGS-84 ↔ GCJ-02 ↔ BD-09 and Geohash/DMS", () => {
    const bj = { lat: 39.9042, lng: 116.4074 };
    const gcj = convertCoord(bj.lat, bj.lng, "WGS84", "GCJ02");
    // Inside China there is a noticeable offset (~400-700m in Beijing)
    const shiftMeters = haversineDistanceKm(bj, gcj) * 1000;
    expect(shiftMeters).toBeGreaterThan(200);
    expect(shiftMeters).toBeLessThan(900);

    // Iterative inverse brings it back to millimeter accuracy
    const back = convertCoord(gcj.lat, gcj.lng, "GCJ02", "WGS84");
    expect(Math.abs(back.lat - bj.lat)).toBeLessThan(1e-6);
    expect(Math.abs(back.lng - bj.lng)).toBeLessThan(1e-6);

    const bd = convertCoord(bj.lat, bj.lng, "WGS84", "BD09");
    const backFromBd = convertCoord(bd.lat, bd.lng, "BD09", "WGS84");
    expect(Math.abs(backFromBd.lat - bj.lat)).toBeLessThan(1e-4);

    const dms = decimalToDms(39.9042, "lat");
    expect(dms).toContain("39°54'");
    const parsedDms = parseDmsOrDecimal(dms);
    expect(parsedDms).not.toBeNull();
    expect(Math.abs((parsedDms as number) - 39.9042)).toBeLessThan(1e-4);

    const gh = encodeGeohash(bj.lat, bj.lng, 7);
    expect(gh.length).toBe(7);
    const dec = decodeGeohash(gh);
    expect(dec).not.toBeNull();
    expect(Math.abs((dec?.lat ?? 0) - bj.lat)).toBeLessThan(0.01);
  });

  it("computes great-circle distances, GPX elevation analysis, and NOAA solar times", () => {
    const bj = { lat: 39.9042, lng: 116.4074 };
    const sh = { lat: 31.2304, lng: 121.4737 };
    const km = haversineDistanceKm(bj, sh);
    expect(km).toBeGreaterThan(1040);
    expect(km).toBeLessThan(1100);
    expect(initialBearingDeg(bj, sh)).toBeGreaterThan(140);
    expect(sampleGreatCircle(bj, sh, 16).length).toBe(17);

    const pts = parseTrackInput(SAMPLE_TRACKS[0].gpx);
    const summary = analyzeTrack(pts);
    expect(summary.pointCount).toBe(8);
    expect(summary.elevationGainM).toBeGreaterThan(1700);
    expect(summary.maxEleM).toBe(4298);

    const solar = computeSolarEvents(39.9042, 116.4074, "2026-06-21", 8);
    expect(solar.polarStatus).toBe("normal");
    expect(solar.sunrise).toMatch(/^04:/);
    expect(solar.sunset).toMatch(/^19:/);
    expect(solar.noonElevationDeg).toBeGreaterThan(70);
  });
});

describe("Guandao OS 1.12 Altair Studio · CiteLab Engine", () => {
  it("parses BibTeX and formats GB/T 7714, APA 7th, IEEE, MLA 9th, Chicago, and RIS", () => {
    const entries = parseBibtex(SAMPLE_BIBTEX);
    expect(entries.length).toBe(2);
    const gbt = formatCitation(entries[0], "gbt7714", 1);
    expect(gbt).toContain("[1]");
    expect(gbt).toContain("[C]");
    expect(gbt).toContain("Attention Is All You Need");

    const apa = formatCitation(entries[0], "apa7", 1);
    expect(apa).toContain("(2017)");
    expect(apa).toContain("Vaswani, A.");

    const ieee = formatCitation(entries[0], "ieee", 1);
    expect(ieee).toContain('"Attention Is All You Need,"');

    expect(exportBibtex(entries)).toContain("@inproceedings{vaswani2017attention");
    expect(exportRis(entries)).toContain("TY  - CONF");
  });

  it("compiles Markdown/LaTeX/Unicode tables and polishes Chinese-English prose safely", () => {
    const model = parseTableFromText("项目,分数\n极光,99\n星云,95");
    expect(renderMarkdownTable(model)).toContain("| 项目");
    expect(renderLatexTable(model)).toContain("\\toprule");
    expect(renderUnicodeBoxTable(model)).toContain("┌");

    const raw = "在2026年使用TypeScript开发,查看 https://guandao.xin/a1 与 `const a=\"中文123\"` 。\u200B";
    const polished = polishTypography(raw, {
      panguSpacing: true,
      smartPunctuation: true,
      cornerQuotes: false,
      stripInvisible: true,
      collapseBlankLines: true,
      dedupeLines: false,
    });
    expect(polished).toContain("在 2026 年使用 TypeScript 开发，");
    expect(polished).toContain("https://guandao.xin/a1");
    expect(polished).toContain('`const a="中文123"`');
    expect(polished).not.toContain("\u200B");

    const stats = analyzeProseStats(raw);
    expect(stats.invisibleChars).toBe(1);
    expect(stats.cjkChars).toBeGreaterThan(5);
  });
});

describe("Guandao OS 1.12 Altair Studio · Community Showcase Backend & Notifications", () => {
  it("validates showcase metadata, strict https URLs, rate limits, and notifications", () => {
    expect(normalizeShowcaseCategory("HARDWARE")).toBe("hardware");
    expect(normalizeShowcaseCategory("unknown")).toBe("webapp");
    expect(normalizeShowcaseStage("beta")).toBe("beta");
    expect(normalizeShowcaseFeedbackKind("bug")).toBe("bug");
    expect(normalizeStackTags("TS, Cloudflare, ts, Canvas")).toEqual(["TS", "Cloudflare", "Canvas"]);
    expect(sanitizeHttpsUrl("https://guandao.xin/demo")).toBe("https://guandao.xin/demo");
    expect(() => sanitizeHttpsUrl("javascript:alert(1)")).toThrow();
    expect(() => sanitizeHttpsUrl("http://insecure.example")).toThrow();

    expect(matchRateRule("/api/community/showcases", "POST")?.rule).toBe("community-showcase");
    expect(matchRateRule("/api/community/showcases/abc/updates", "POST")?.rule).toBe("community-showcase-update");
    expect(matchRateRule("/api/community/showcases/abc/feedback", "POST")?.rule).toBe("community-showcase-feedback");

    const md = buildShowcaseMarkdown(
      {
        id: "sc-1",
        title: "Aurora CLI",
        tagline: "离线极速工具集",
        description: "纯本地运行",
        category: "tool",
        categoryEmoji: "🧰",
        categoryLabel: "实用工具",
        stage: "launched",
        stageEmoji: "🚀",
        stageLabel: "已发布",
        versionLabel: "v1.2",
        demoUrl: "https://guandao.xin/",
        repoUrl: "",
        stackTags: ["TypeScript"],
        applaudCount: 5,
        feedbackCount: 1,
        updateCount: 1,
        applaudedByMe: true,
        isOwn: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        author: { id: "u1", handle: "guandao", displayName: "管道", avatarUrl: null },
      },
      [{ id: "u1", showcaseId: "sc-1", versionLabel: "v1.2", notes: "支持离线导出", createdAt: Date.now() }],
      [],
    );
    expect(md).toContain("Aurora CLI (v1.2)");
    expect(md).toContain("支持离线导出");

    const notifItem = {
      id: "n1",
      type: "showcase_feedback" as const,
      actor: { id: "u2", displayName: "小明", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "Aurora CLI", kindLabel: "体验评测", excerpt: "非常好用" },
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle(notifItem)).toBe("展厅作品收到新评测反馈");
    expect(notificationBody(notifItem)).toContain("体验评测");
  });
});
