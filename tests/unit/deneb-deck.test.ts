import { describe, expect, it } from "vitest";
import {
  buildRequestUrl,
  DEFAULT_API_COLLECTION,
  DEFAULT_MOCK_SCHEMA,
  formatMockOutput,
  generateCodeSnippet,
  generateMockRecords,
  inspectHttpHeaders,
  parseUrlToQueryParams,
} from "../../src/lib/os42/api-engine";
import {
  buildTypeScale,
  computeFluidClamp,
  evaluateReadingComfort,
  exportTypeScaleCss,
  inspectUnicodeText,
  parseFontBinary,
} from "../../src/lib/os42/font-engine";
import {
  buildHealthPlanMarkdown,
  computeBarbellPlates,
  computeHeartRateZones,
  computeHydrationPlan,
  computeNutritionPlan,
  computeOneRepMax,
  computePaceMetrics,
  computeSleepCycles,
  formatDurationHms,
  formatPace,
} from "../../src/lib/os42/health-engine";
import {
  buildDecisionCsv,
  buildDecisionMarkdown,
  buildOkrMarkdown,
  buildRetroMarkdown,
  computeKrProgress,
  computeObjectiveProgress,
  computeOkrSummary,
  DECISION_TEMPLATES,
  DEFAULT_OKRS,
  DEFAULT_RETRO,
  evaluateDecisionMatrix,
} from "../../src/lib/os42/okr-engine";
import { buildEventIcs, buildEventMarkdown } from "../../src/lib/os42/events-view";
import {
  computeEventLifecycle,
  normalizeEventCategory,
  normalizeEventMode,
  normalizeEventRsvpStatus,
  normalizeEventTags,
  sanitizeEventHttpsUrl,
} from "../../worker/api/community/events.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";

describe("Guandao OS 1.13 Deneb Deck · ApiLab Engine", () => {
  it("builds URLs with enabled query params and parses them back", () => {
    const built = buildRequestUrl("https://api.guandao.xin/v1/items", [
      { key: "page", value: "2", enabled: true },
      { key: "skip", value: "1", enabled: false },
      { key: "q", value: "deneb", enabled: true },
    ]);
    expect(built).toBe("https://api.guandao.xin/v1/items?page=2&q=deneb");
    const parsed = parseUrlToQueryParams(built);
    expect(parsed.baseUrl).toBe("https://api.guandao.xin/v1/items");
    expect(parsed.params).toHaveLength(2);
    expect(parsed.params[1].value).toBe("deneb");
  });

  it("generates cURL, fetch, python, httpie and markdown snippets", () => {
    const draft = DEFAULT_API_COLLECTION[3];
    expect(generateCodeSnippet(draft, "curl")).toContain("curl -X POST");
    expect(generateCodeSnippet(draft, "fetch")).toContain("await fetch(");
    expect(generateCodeSnippet(draft, "python")).toContain("import requests");
    expect(generateCodeSnippet(draft, "httpie")).toContain("http POST");
    expect(generateCodeSnippet(draft, "markdown")).toContain("# API 接口文档");
  });

  it("audits HTTP headers for CORS conflicts, weak cookies, and Bearer JWT", () => {
    const report = inspectHttpHeaders(
      [
        "Cache-Control: public, max-age=60, s-maxage=300",
        "Set-Cookie: sid=abc; Path=/",
        "Access-Control-Allow-Origin: *",
        "Access-Control-Allow-Credentials: true",
        "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1MSIsImV4cCI6MTk5OTk5OTk5OX0.sig",
      ].join("\n"),
    );
    expect(report.headerCount).toBe(5);
    expect(report.findings.some((f) => f.section === "cors" && f.severity === "error")).toBe(true);
    expect(report.findings.some((f) => f.section === "cookie" && f.severity === "warn")).toBe(true);
    expect(report.jwtPreview?.payload.sub).toBe("u1");
  });

  it("generates deterministic seeded mock records in JSON, NDJSON, and SQL", () => {
    const a = generateMockRecords(DEFAULT_MOCK_SCHEMA, 4, 42);
    const b = generateMockRecords(DEFAULT_MOCK_SCHEMA, 4, 42);
    expect(a).toEqual(b);
    expect(a).toHaveLength(4);
    expect(a[0].id).toBe(1);
    const sql = formatMockOutput(a, "sql", "demo_users");
    expect(sql).toContain("INSERT INTO demo_users");
    expect(formatMockOutput(a, "ndjson").split("\n")).toHaveLength(4);
  });
});

describe("Guandao OS 1.13 Deneb Deck · FontLab Engine", () => {
  it("computes accurate fluid clamp() formulas and exports CSS/Tailwind", () => {
    const clamp = computeFluidClamp(16, 32, 375, 1440, 16);
    expect(clamp).toMatch(/^clamp\(1rem, .+vw [+-] .+rem, 2rem\)$/);
    const scale = buildTypeScale({
      baseMinPx: 16,
      baseMaxPx: 18,
      minRatio: 1.125,
      maxRatio: 1.25,
      minVw: 375,
      maxVw: 1440,
    });
    expect(scale).toHaveLength(8);
    expect(exportTypeScaleCss(scale, "css")).toContain("--fs-h1:");
    expect(exportTypeScaleCss(scale, "tailwind")).toContain("@theme {");
  });

  it("evaluates CJK reading comfort and detects Unicode invisible/confusable characters", () => {
    const good = evaluateReadingComfort({
      fontSizePx: 16,
      lineHeight: 1.75,
      measureCh: 60,
      paragraphGapEm: 1.1,
      isCjk: true,
    });
    expect(good.score).toBe(100);
    expect(good.grade).toBe("极佳");

    const chars = inspectUnicodeText("A\u200b\u0430🚀");
    expect(chars).toHaveLength(4);
    expect(chars[1].warning).toContain("零宽空格");
    expect(chars[2].warning).toContain("西里尔");
    expect(chars[3].codePointHex).toBe("U+1F680");
  });

  it("parses minimal SFNT TTF binary header safely", () => {
    // Construct minimal valid TTF buffer with head + maxp tables
    const buf = new ArrayBuffer(12 + 32 + 24 + 8);
    const v = new DataView(buf);
    v.setUint32(0, 0x00010000, false); // TTF sfntVersion
    v.setUint16(4, 2, false); // 2 tables
    // Table 0: head at offset 44, length 24
    "head".split("").forEach((c, i) => v.setUint8(12 + i, c.charCodeAt(0)));
    v.setUint32(12 + 8, 44, false);
    v.setUint32(12 + 12, 24, false);
    // Table 1: maxp at offset 68, length 8
    "maxp".split("").forEach((c, i) => v.setUint8(28 + i, c.charCodeAt(0)));
    v.setUint32(28 + 8, 68, false);
    v.setUint32(28 + 12, 8, false);
    // head.unitsPerEm at head+18
    v.setUint16(44 + 18, 2048, false);
    // maxp.numGlyphs at maxp+4
    v.setUint16(68 + 4, 650, false);

    const parsed = parseFontBinary(buf);
    expect(parsed.format).toBe("TTF");
    expect(parsed.unitsPerEm).toBe(2048);
    expect(parsed.numGlyphs).toBe(650);
  });
});

describe("Guandao OS 1.13 Deneb Deck · HealthLab Engine", () => {
  it("computes running pace, Riegel race predictions, and Karvonen HR zones", () => {
    const res = computePaceMetrics(10, 50 * 60, "negative");
    expect(formatPace(res.paceSecPerKm)).toBe(`5'00"`);
    expect(res.speedKmh).toBe(12);
    expect(res.predictions).toHaveLength(4);
    expect(res.splits[0].paceSecPerKm).toBeGreaterThan(res.splits[res.splits.length - 1].paceSecPerKm);
    expect(formatDurationHms(3665)).toBe("1:01:05");

    const hr = computeHeartRateZones(30, 60);
    expect(hr.maxHr).toBe(187);
    expect(hr.zones).toHaveLength(5);
    expect(hr.zones[0].minBpm).toBeLessThan(hr.zones[4].maxBpm);
  });

  it("computes nutrition macros, 1RM, barbell plates, sleep cycles, and hydration", () => {
    const nut = computeNutritionPlan({
      sex: "male",
      age: 28,
      heightCm: 175,
      weightKg: 70,
      activityMultiplier: 1.55,
      goal: "cut",
    });
    expect(nut.bmr).toBeGreaterThan(1500);
    expect(nut.targetCalories).toBeLessThan(nut.tdee);
    expect(nut.proteinG).toBeGreaterThan(100);

    const rm = computeOneRepMax(100, 5);
    expect(rm.average).toBeGreaterThan(110);

    const bar = computeBarbellPlates(102.5, 20);
    expect(bar.perSidePlates).toEqual([25, 15, 1.25]);
    expect(bar.achievedKg).toBe(102.5);
    expect(bar.remainderKg).toBe(0);

    const sleep = computeSleepCycles("07:00", 15);
    expect(sleep.find((s) => s.cycles === 5)?.bedtime).toBe("23:15");
    const hydr = computeHydrationPlan(70, 60);
    expect(hydr.totalMl).toBeGreaterThanOrEqual(2900);

    const md = buildHealthPlanMarkdown({
      pace: computePaceMetrics(10, 3000),
      nutrition: nut,
      oneRm: rm,
      hydration: hydr,
      wakeTime: "07:00",
      sleep,
    });
    expect(md).toContain("# 🏃 个人健康体能与营养计划");
  });
});

describe("Guandao OS 1.13 Deneb Deck · OkrLab Engine", () => {
  it("evaluates weighted decision matrix with cost-direction inversion and CSV/MD export", () => {
    const tpl = DECISION_TEMPLATES[0];
    const evalRes = evaluateDecisionMatrix(tpl.criteria, tpl.options);
    expect(evalRes.winner).not.toBeNull();
    expect(evalRes.ranked[0].totalScore100).toBeGreaterThanOrEqual(evalRes.ranked[1].totalScore100);
    expect(buildDecisionMarkdown(tpl.title, tpl.criteria, tpl.options, evalRes)).toContain("综合推荐方案");
    expect(buildDecisionCsv(tpl.criteria, tpl.options, evalRes)).toContain("加权总分(100)");
  });

  it("handles both increasing and decreasing OKR key results cleanly", () => {
    // Latency decreasing from 1800ms -> 800ms, currently at 1050ms => 75%
    const decKr = DEFAULT_OKRS[0].keyResults[1];
    expect(computeKrProgress(decKr)).toBe(75);
    expect(computeObjectiveProgress(DEFAULT_OKRS[0])).toBeGreaterThan(50);
    const sum = computeOkrSummary(DEFAULT_OKRS);
    expect(sum.totalObjectives).toBe(2);
    expect(sum.totalKrs).toBe(5);
    expect(buildOkrMarkdown(DEFAULT_OKRS)).toContain("季度 OKR 进度报告");
    expect(buildRetroMarkdown(DEFAULT_RETRO)).toContain("SWOT 战略四象限");
  });
});

describe("Guandao OS 1.13 Deneb Deck · Community Events Backend & Helpers", () => {
  it("normalizes categories, modes, RSVP statuses, tags, https URLs, and lifecycles", () => {
    expect(normalizeEventCategory("HACKATHON")).toBe("hackathon");
    expect(normalizeEventCategory("unknown")).toBe("meetup");
    expect(normalizeEventMode("HYBRID")).toBe("hybrid");
    expect(normalizeEventMode("mars")).toBe("online");
    expect(normalizeEventRsvpStatus("interested")).toBe("interested");
    expect(normalizeEventRsvpStatus("cancel")).toBe("none");
    expect(normalizeEventTags("Rust, 前端, #共学, rust")).toEqual(["Rust", "前端", "共学"]);

    expect(sanitizeEventHttpsUrl("https://meet.guandao.xin/room/1")).toBe("https://meet.guandao.xin/room/1");
    expect(() => sanitizeEventHttpsUrl("http://insecure.example.com")).toThrow();
    expect(() => sanitizeEventHttpsUrl("javascript:alert(1)")).toThrow();

    const now = 1_700_000_000_000;
    expect(computeEventLifecycle({ event_state: "cancelled", starts_at: now + 1000, ends_at: now + 5000 }, now).lifecycle).toBe("cancelled");
    expect(computeEventLifecycle({ event_state: "scheduled", starts_at: now + 1000, ends_at: now + 5000 }, now).lifecycle).toBe("upcoming");
    expect(computeEventLifecycle({ event_state: "scheduled", starts_at: now - 1000, ends_at: now + 5000 }, now).lifecycle).toBe("live");
    expect(computeEventLifecycle({ event_state: "scheduled", starts_at: now - 5000, ends_at: now - 1000 }, now).lifecycle).toBe("ended");
  });

  it("matches rate rules, formats notifications, and exports RFC 5545 .ics + Markdown", () => {
    expect(matchRateRule("/api/community/events", "POST")?.rule).toBe("community-event");
    expect(matchRateRule("/api/community/events/123/rsvp", "POST")?.rule).toBe("community-event-rsvp");
    expect(matchRateRule("/api/community/events/123/comments", "POST")?.rule).toBe("community-event-comment");

    const n1 = {
      id: "n1",
      type: "event_rsvp" as const,
      actor: { id: "u1", displayName: "林川", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "周末共学", rsvpLabel: "已报名参加" },
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle(n1)).toBe("社区活动收到新报名");
    expect(notificationBody(n1)).toContain("周末共学");

    const sampleEvent = {
      id: "11111111-1111-1111-1111-111111111111",
      title: "Deneb Deck 架构实战",
      summary: "边缘计算与纯 DOM 工作台设计分享",
      description: "一起聊一聊无框架高安全前端架构。",
      category: "workshop" as const,
      categoryEmoji: "🛠️",
      categoryLabel: "技术工作坊",
      mode: "online" as const,
      modeEmoji: "🌐",
      modeLabel: "线上活动",
      location: "线上会议室",
      joinUrl: "https://guandao.xin/",
      startsAt: Date.UTC(2026, 11, 28, 12, 0, 0),
      endsAt: Date.UTC(2026, 11, 28, 13, 30, 0),
      capacity: 50,
      isFull: false,
      goingCount: 12,
      interestedCount: 5,
      commentCount: 1,
      tags: ["TypeScript", "Workers"],
      eventState: "scheduled" as const,
      lifecycle: "upcoming" as const,
      lifecycleEmoji: "📅",
      lifecycleLabel: "即将开始",
      myRsvp: "going" as const,
      isOwn: true,
      createdAt: Date.UTC(2026, 11, 24, 3, 0, 0),
      updatedAt: Date.UTC(2026, 11, 24, 3, 0, 0),
      author: { id: "u1", handle: "guandao", displayName: "管道", avatarUrl: null },
    };
    const ics = buildEventIcs(sampleEvent);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART:20261228T120000Z");
    expect(ics).toContain("DTEND:20261228T133000Z");

    const md = buildEventMarkdown(sampleEvent, [], []);
    expect(md).toContain("Deneb Deck 架构实战");
    expect(md).toContain("12/50 人");
  });
});
