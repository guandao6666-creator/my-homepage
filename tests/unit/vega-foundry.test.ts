/**
 * Guandao OS 1.11 · Vega Foundry 单元测试套件
 *
 * 覆盖 5 大核心支柱：
 *   1. Community Wishlist 后端规范化与 Markdown 提案生成 + 通知文案 + 限流规则
 *   2. Aurora Regex & Log Lab（匹配/命名捕获组/ReDoS 预警/中文 AST 解析/Nginx & KV 日志解析/断言测试）
 *   3. Aurora CSS Layout & Motion Studio（Grid/Flexbox/Layered Shadow/Cubic-Bezier 牛顿求解）
 *   4. Aurora World Time & Epoch Lab（多时区会议矩阵/ICS 导出/Unix 时间戳/64-bit Snowflake 解码/工作日计算）
 *   5. Aurora SVG & Asset Foundry（Shields 徽章/波浪与 Blob/SVG 瘦身与 JSX 转换/App Icon 矢量生成）
 */

import { describe, expect, it } from "vitest";
import {
  normalizeWishCategory,
  normalizeWishNoteKind,
  normalizeWishStage,
  normalizeWishTags,
} from "../../worker/api/community/wishes.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import { buildWishMarkdown } from "../../src/lib/os40/wishes-view";
import {
  detectRedosRisk,
  explainRegex,
  parseStructuredLogs,
  REGEX_PRESETS,
  rowsToCsv,
  runRegexMatches,
  runRegexReplace,
  runRegexTests,
} from "../../src/lib/os40/regex-engine";
import {
  buildBoxShadowValue,
  evaluateCubicBezier,
  formatBezierCss,
  generateFlexCss,
  generateGlassCardCss,
  generateGridCss,
  GRID_PRESETS,
  SHADOW_PRESETS,
} from "../../src/lib/os40/css-engine";
import {
  addBusinessDays,
  buildMeetingInviteIcs,
  buildMeetingInviteMarkdown,
  calculateBusinessDays,
  computeMeetingMatrix,
  decodeSnowflakeId,
  parseTimestampInput,
  SNOWFLAKE_EPOCHS,
} from "../../src/lib/os40/time-engine";
import {
  buildAppIconSvg,
  buildBlobSvg,
  buildShieldBadgeSvg,
  buildWaveSvg,
  optimizeSvgSource,
} from "../../src/lib/os40/svg-engine";

describe("Guandao OS 1.11 · Vega Foundry", () => {
  it("normalizes Community Wishlist inputs, rate limits, notifications, and PRD Markdown export", () => {
    expect(normalizeWishCategory("tool")).toBe("tool");
    expect(normalizeWishCategory("unknown")).toBe("feature");
    expect(normalizeWishStage("building")).toBe("building");
    expect(normalizeWishStage("bogus")).toBeNull();
    expect(normalizeWishNoteKind("usecase")).toBe("usecase");
    expect(normalizeWishNoteKind("invalid")).toBe("suggestion");
    expect(normalizeWishTags("#离线, 效率， 离线, 快捷键")).toEqual(["离线", "效率", "快捷键"]);

    expect(matchRateRule("/api/community/wishes", "POST")?.rule).toBe("community-wish");
    expect(matchRateRule("/api/community/wishes/abc-123/notes", "POST")?.rule).toBe("community-wish-note");

    const notif = {
      id: "n-1",
      type: "wish_status" as const,
      actor: { id: "u-1", displayName: "Guandao", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "全局截图贴图", stageLabel: "开发中" },
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle(notif)).toBe("灵感心愿推进状态更新");
    expect(notificationBody(notif)).toContain("开发中");

    const md = buildWishMarkdown(
      {
        id: "w-1",
        title: "支持全局快捷键贴图",
        category: "feature",
        categoryEmoji: "🚀",
        categoryLabel: "OS 新功能",
        stage: "building",
        stageEmoji: "🔨",
        stageLabel: "开发中",
        summary: "希望在任意窗口都能一键贴图置顶参考。",
        tags: ["效率", "截图"],
        upvoteCount: 18,
        noteCount: 2,
        upvotedByMe: true,
        isOwn: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        author: { id: "u-1", handle: "guandao", displayName: "管道", avatarUrl: null },
      },
      [
        {
          id: "wn-1",
          wishId: "w-1",
          kind: "usecase",
          kindEmoji: "🎯",
          kindLabel: "使用场景",
          body: "写代码时把接口字段图钉在右上角",
          isOwn: false,
          createdAt: Date.now(),
          author: { id: "u-2", handle: "dev", displayName: "小李", avatarUrl: null },
        },
      ],
    );
    expect(md).toContain("支持全局快捷键贴图");
    expect(md).toContain("写代码时把接口字段图钉在右上角");
  });

  it("runs regex matching, ReDoS guard, Chinese AST explanation, log parsing, and test assertions", () => {
    const preset = REGEX_PRESETS[0];
    const res = runRegexMatches(preset.pattern, preset.flags, preset.sample);
    expect(res.ok).toBe(true);
    expect(res.matches).toHaveLength(3);
    expect(res.matches[0].namedGroups.method).toBe("GET");
    expect(res.matches[1].namedGroups.status).toBe("201");

    expect(detectRedosRisk("(a+)+$")).toBeTruthy();
    expect(detectRedosRisk("^[a-z0-9-]+$")).toBeUndefined();

    const tokens = explainRegex(String.raw`^(?<year>\d{4})-(\d{2})$`);
    expect(tokens.some((t) => t.kind === "anchor" && t.token === "^")).toBe(true);
    expect(tokens.some((t) => t.kind === "group" && t.desc.includes("year"))).toBe(true);
    expect(tokens.some((t) => t.kind === "quantifier" && t.token === "{4}")).toBe(true);

    const rep = runRegexReplace(REGEX_PRESETS[4].pattern, "g", "电话 13812345678", "$<prefix>****$<tail>");
    expect(rep.ok).toBe(true);
    expect(rep.output).toBe("电话 138****5678");

    const parsed = parseStructuredLogs(preset.sample, "nginx");
    expect(parsed.matchedLines).toBe(3);
    expect(parsed.rows[2].status).toBe("404");
    expect(rowsToCsv(parsed.columns, parsed.rows)).toContain("203.0.113.42");

    const suite = runRegexTests(String.raw`^\d{4}-\d{2}-\d{2}$`, "", [
      { id: "1", input: "2026-12-11", expectMatch: true },
      { id: "2", input: "2026/12/11", expectMatch: false },
    ]);
    expect(suite.ok).toBe(true);
    expect(suite.passedCount).toBe(2);
  });

  it("generates CSS Grid, Flexbox, Layered Glass Shadow, and accurate Cubic-Bezier values", () => {
    const gridOut = generateGridCss(GRID_PRESETS[0].config);
    expect(gridOut.css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(gridOut.tailwind).toContain("grid-cols-4");
    expect(gridOut.tailwind).toContain("col-span-2");

    const flexOut = generateFlexCss({
      direction: "row",
      justify: "space-between",
      align: "center",
      wrap: "wrap",
      gap: 12,
      items: [{ label: "A", grow: 1, order: 0 }],
    });
    expect(flexOut.css).toContain("justify-content: space-between");
    expect(flexOut.tailwind).toContain("justify-between");

    const glassCss = generateGlassCardCss(SHADOW_PRESETS[0]);
    expect(glassCss).toContain("backdrop-filter: blur(24px)");
    expect(buildBoxShadowValue(SHADOW_PRESETS[0].layers)).toContain("inset 0px 1px");

    // 边界值与单调性/过冲验证
    expect(evaluateCubicBezier(0, 0.34, 1.46, 0.64, 1.0)).toBe(0);
    expect(evaluateCubicBezier(1, 0.34, 1.46, 0.64, 1.0)).toBe(1);
    expect(evaluateCubicBezier(0.5, 0.25, 0.25, 0.75, 0.75)).toBeCloseTo(0.5, 3);
    expect(evaluateCubicBezier(0.6, 0.34, 1.46, 0.64, 1.0)).toBeGreaterThan(1.0);
    expect(formatBezierCss(0.22, 1, 0.36, 1, 520)).toContain("cubic-bezier(0.22, 1.00, 0.36, 1.00)");
  });

  it("computes cross-timezone meeting matrix, ICS invite, timestamps, Snowflake IDs, and business days", () => {
    const matrix = computeMeetingMatrix("2026-12-11", ["shanghai", "tokyo", "london"]);
    expect(matrix).toHaveLength(24);
    // UTC 09:00 = Shanghai 17:00 (work), Tokyo 18:00 (stretch), London 09:00 (work) -> score 5/6
    expect(matrix[9].score).toBeGreaterThanOrEqual(5);

    const md = buildMeetingInviteMarkdown("同步会", matrix[9].utcMs, 45, ["shanghai", "london"]);
    expect(md).toContain("北京 / 上海");
    expect(md).toContain("伦敦");

    const ics = buildMeetingInviteIcs("同步会", matrix[9].utcMs, 45, "备注");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:同步会");

    const ts = parseTimestampInput("1733875200", 1733875200000);
    expect(ts.ok).toBe(true);
    expect(ts.isoUtc).toBe("2024-12-11T00:00:00.000Z");

    // 构造一个精确 Snowflake ID 验证逆向位拆解
    const offsetMs = 100000n;
    const dc = 5n;
    const worker = 12n;
    const seq = 77n;
    const sfId = (offsetMs << 22n) | (dc << 17n) | (worker << 12n) | seq;
    const decoded = decodeSnowflakeId(sfId.toString(), SNOWFLAKE_EPOCHS.twitter.epochMs);
    expect(decoded.ok).toBe(true);
    expect(decoded.timestampMs).toBe(Number(SNOWFLAKE_EPOCHS.twitter.epochMs + offsetMs));
    expect(decoded.datacenterId).toBe(5);
    expect(decoded.workerId).toBe(12);
    expect(decoded.sequence).toBe(77);

    // 2026-12-07 (Mon) ~ 2026-12-13 (Sun): 5 weekdays, 2 weekend days; exclude 1 holiday -> 4 business days
    const bd = calculateBusinessDays("2026-12-07", "2026-12-13", ["2026-12-09"]);
    expect(bd.ok).toBe(true);
    expect(bd.calendarDays).toBe(7);
    expect(bd.weekendDays).toBe(2);
    expect(bd.holidayExcluded).toBe(1);
    expect(bd.businessDays).toBe(4);
    expect(addBusinessDays("2026-12-11", 1)).toBe("2026-12-14"); // Fri + 1 business day = Mon
  });

  it("generates Shield SVG badges, waves, blobs, App Icons, and optimizes dirty SVG into compact SVG + JSX", () => {
    const badgeSvg = buildShieldBadgeSvg({
      label: "Guandao OS",
      value: "1.11.0",
      labelBg: "#334155",
      valueBg: "#0284c7",
      style: "pill",
    });
    expect(badgeSvg).toContain("<svg");
    expect(badgeSvg).toContain("Guandao OS");
    expect(badgeSvg).toContain("1.11.0");

    const waveSvg = buildWaveSvg({
      width: 1200,
      height: 240,
      layers: 3,
      peaks: 4,
      seed: 42,
      colorStart: "#38bdf8",
      colorEnd: "#818cf8",
      flip: false,
    });
    expect((waveSvg.match(/<path /g) || []).length).toBe(3);

    const blobSvg = buildBlobSvg(108, 8, 0.28, "#38bdf8", "#818cf8");
    expect(blobSvg).toContain("viewBox=\"0 0 320 320\"");
    expect(blobSvg).toContain(" Z\"");

    const dirty = `<?xml version="1.0"?><!-- comment --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><metadata>x</metadata><g></g><path stroke-width="2.00000" d="M 1.23456 2.98765" class="ico"/></svg>`;
    const opt = optimizeSvgSource(dirty, {
      precision: 1,
      removeComments: true,
      removeMetadata: true,
      collapseWhitespace: true,
      removeEmptyGroups: true,
    });
    expect(opt.ok).toBe(true);
    expect(opt.afterBytes).toBeLessThan(opt.beforeBytes);
    expect(opt.optimized).not.toContain("comment");
    expect(opt.optimized).not.toContain("metadata");
    expect(opt.optimized).toContain("1.2 3");
    expect(opt.jsx).toContain("strokeWidth=");
    expect(opt.jsx).toContain("className=");

    const iconSvg = buildAppIconSvg(
      { glyph: "V", shape: "squircle", bgStart: "#0ea5e9", bgEnd: "#6366f1", fgColor: "#fff", borderGlow: true },
      512,
    );
    expect(iconSvg).toContain('width="512"');
    expect(iconSvg).toContain(">V</text>");
  });
});
