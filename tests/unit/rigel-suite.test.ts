/**
 * Guandao OS 1.14 · Rigel Suite（「参宿七套件」）核心单元测试
 *
 * 覆盖 5 大支柱：
 *   1. Community Book & Media Club 后端规范化、安全 URL 校验、限流与通知文案
 *   2. Aurora Trip & Packing Planner 智能清单、限重核算、多币种预算与 .ics/CSV 导出
 *   3. Aurora CLI, Git & Docker Studio chmod 权限、命令构造、配置生成与 Shell 审计
 *   4. Aurora Prompt & Token Studio Token/费用估算、模板渲染、质量评分与 RAG 切片
 *   5. Aurora Kitchen, Baking & Meal Prep Lab 烘焙水合/烤盘缩放、密度换算、同步出锅与买菜合并
 */

import { describe, expect, it } from "vitest";
import {
  normalizeClubMediaType,
  normalizeClubNoteKind,
  normalizeClubProgress,
  normalizeClubRating,
  normalizeClubTags,
  normalizeClubYear,
  sanitizeClubHttpsUrl,
} from "../../worker/api/community/clubs.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import type { NotificationItem } from "../../src/lib/community/api";
import {
  computeItineraryBudget,
  computePackingStats,
  convertAmount,
  createTripTemplates,
  exportTripBudgetCsv,
  exportTripIcs,
  exportTripMarkdown,
  generateSmartPackingList,
} from "../../src/lib/os43/trip-engine";
import {
  auditShellCommand,
  buildFfmpegCommand,
  buildRsyncCommand,
  buildTarCommand,
  chmodToResult,
  generateInfraConfig,
  GIT_RESCUE_RECIPES,
  octalToChmod,
} from "../../src/lib/os43/cmd-engine";
import {
  chunkTextForRag,
  computeModelCosts,
  estimateTokens,
  extractTemplateVars,
  lintPromptQuality,
  PROMPT_TEMPLATES,
  renderTemplateString,
} from "../../src/lib/os43/prompt-engine";
import {
  aggregateGroceryList,
  BUILTIN_RECIPES,
  computeDinnerSyncTimeline,
  computePanScaleFactor,
  convertKitchenUnit,
  convertOvenTemp,
  exportGroceryMarkdown,
  scaleRecipe,
} from "../../src/lib/os43/cook-engine";

describe("1.14.0 Pillar 1 · Community Book & Media Club", () => {
  it("normalizes media types, progress states, note kinds, ratings, years, and tags", () => {
    expect(normalizeClubMediaType("FILM")).toBe("film");
    expect(normalizeClubMediaType("unknown")).toBe("book");
    expect(normalizeClubProgress("finished")).toBe("finished");
    expect(normalizeClubProgress("bad")).toBe("reading");
    expect(normalizeClubNoteKind("quote")).toBe("quote");
    expect(normalizeClubRating(9)).toBe(5);
    expect(normalizeClubRating(0)).toBe(1);
    expect(normalizeClubYear(2024)).toBe(2024);
    expect(normalizeClubYear(1500)).toBe(0);
    expect(normalizeClubTags("#科幻, 硬核, 科幻, 经典")).toEqual(["科幻", "硬核", "经典"]);
  });

  it("enforces strict https:// for club reference URLs", () => {
    expect(sanitizeClubHttpsUrl("")).toBe("");
    expect(sanitizeClubHttpsUrl("https://book.douban.com/subject/1234/")).toBe(
      "https://book.douban.com/subject/1234/",
    );
    expect(() => sanitizeClubHttpsUrl("http://insecure.example.com")).toThrow();
    expect(() => sanitizeClubHttpsUrl("javascript:alert(1)")).toThrow();
  });

  it("matches club rate-limit rules and renders club notification copy", () => {
    expect(matchRateRule("/api/community/clubs", "POST")?.rule).toBe("community-club");
    expect(matchRateRule("/api/community/clubs/abc-123/endorse", "POST")?.rule).toBe("community-club-endorse");
    expect(matchRateRule("/api/community/clubs/abc-123/notes", "POST")?.rule).toBe("community-club-note");

    const base: NotificationItem = {
      id: "n1",
      type: "club_endorse",
      actor: { id: "u2", displayName: "林晓", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "设计数据密集型应用" },
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle(base)).toBe("书影音推荐获得共鸣");
    expect(notificationBody(base)).toContain("设计数据密集型应用");

    const noteNotif: NotificationItem = {
      ...base,
      type: "club_note",
      payload: { title: "三体", kindLabel: "金句摘录", excerpt: "给岁月以文明" },
    };
    expect(notificationTitle(noteNotif)).toBe("共读书影音收到新书评");
    expect(notificationBody(noteNotif)).toContain("给岁月以文明");
  });
});

describe("1.14.0 Pillar 2 · Aurora Trip & Packing Planner", () => {
  it("generates tailored packing lists and detects baggage overweight accurately", () => {
    const intlCold = generateSmartPackingList({
      days: 7,
      climate: "cold",
      tripType: "intl",
      hasLaundry: false,
    });
    expect(intlCold.some((i) => i.name.includes("护照"))).toBe(true);
    expect(intlCold.some((i) => i.name.includes("羽绒服"))).toBe(true);
    expect(intlCold.some((i) => i.name.includes("转换插头"))).toBe(true);

    const stats = computePackingStats(intlCold, 2);
    expect(stats.overweight).toBe(true);
    expect(stats.essentialMissing).toBeGreaterThan(0);
  });

  it("computes multi-currency budget and exports valid ICS, CSV, and Markdown", () => {
    const templates = createTripTemplates();
    const kansai = templates.find((t) => t.id === "tpl_kansai")!;
    const budget = computeItineraryBudget(kansai.itinerary, "CNY", kansai.travelers);
    expect(budget.totalBase).toBeGreaterThan(1000);
    expect(budget.perPerson).toBeCloseTo(budget.totalBase / kansai.travelers, 1);
    expect(convertAmount(100, "USD", "CNY")).toBeCloseTo(725, 1);

    const ics = exportTripIcs(kansai);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VCALENDAR");

    const csv = exportTripBudgetCsv(kansai);
    expect(csv.startsWith("\uFEFFDay,Time,Category")).toBe(true);

    const md = exportTripMarkdown(kansai);
    expect(md).toContain(kansai.title);
    expect(md).toContain("## 🎒 行李打包清单");
  });
});

describe("1.14.0 Pillar 3 · Aurora CLI, Git & Docker Studio", () => {
  it("converts chmod octal and symbolic bits accurately", () => {
    const bits = octalToChmod("0755")!;
    const res = chmodToResult(bits);
    expect(res.octal3).toBe("755");
    expect(res.symbolic).toBe("-rwxr-xr-x");
    expect(res.umask).toBe("0022");

    const sticky = chmodToResult(octalToChmod("1777")!);
    expect(sticky.symbolic).toBe("-rwxrwxrwt");
  });

  it("builds tar, rsync, ffmpeg commands and infra configs cleanly", () => {
    const tar = buildTarCommand({
      op: "create",
      compression: "gzip",
      archive: "app.tar.gz",
      target: "./dist",
      exclude: "node_modules",
      verbose: true,
    });
    expect(tar.command).toContain("tar --exclude=node_modules -czvf app.tar.gz ./dist");

    const rs = buildRsyncCommand({
      source: "./dist/",
      dest: "host:/srv/",
      dryRun: true,
      deleteExtra: true,
      compress: true,
      bwLimitKbps: 500,
    });
    expect(rs.command).toContain("--dry-run");
    expect(rs.command).toContain("--delete");
    expect(rs.command).toContain("--bwlimit=500");

    const ff = buildFfmpegCommand({
      preset: "trim",
      input: "in.mp4",
      output: "out.mp4",
      start: "00:00:10",
      duration: "00:00:15",
    });
    expect(ff.command).toContain("-c copy");

    const ng = generateInfraConfig({ kind: "nginx", appName: "web", port: 8080, domain: "demo.xin" });
    expect(ng).toContain("proxy_pass http://127.0.0.1:8080");
    expect(GIT_RESCUE_RECIPES.length).toBeGreaterThanOrEqual(8);
  });

  it("audits dangerous shell commands and splits pipeline stages", () => {
    const danger = auditShellCommand("curl -fsSL https://x.test/a.sh | sudo bash");
    expect(danger.stages.length).toBe(2);
    expect(danger.riskScore).toBeGreaterThanOrEqual(50);
    expect(danger.findings.some((f) => f.level === "critical")).toBe(true);

    const safe = auditShellCommand("git status --short");
    expect(safe.riskScore).toBe(0);
    expect(safe.findings.length).toBe(0);
  });
});

describe("1.14.0 Pillar 4 · Aurora Prompt & Token Studio", () => {
  it("estimates CJK/ASCII tokens and computes multi-model API costs", () => {
    const est = estimateTokens("你好世界 Hello World const x = 42;");
    expect(est.cjkChars).toBe(4);
    expect(est.asciiWords).toBeGreaterThanOrEqual(4);
    expect(est.estimatedTokens).toBeGreaterThan(8);

    const costs = computeModelCosts(2000, 1000, 100);
    expect(costs.length).toBeGreaterThanOrEqual(5);
    expect(costs.every((c) => c.perCallUsd > 0 && c.monthlyCny > 0)).toBe(true);
  });

  it("renders parameterized templates, lints prompt quality, and chunks RAG text", () => {
    const tpl = PROMPT_TEMPLATES[0];
    const vars = extractTemplateVars(tpl.user);
    expect(vars).toContain("language");
    const rendered = renderTemplateString(tpl.user, tpl.defaults);
    expect(rendered).not.toContain("{{language}}");

    const lint = lintPromptQuality(tpl.system, rendered);
    expect(lint.score).toBeGreaterThanOrEqual(80);
    expect(["S", "A"]).toContain(lint.grade);

    const doc =
      "# A 架构设计\n\n第一段测试内容用于验证上下文工程中的 Markdown 分节切片策略，这里补充足够的长度以超过单块八十字符的最小切片阈值。\n\n" +
      "## B 安全边界\n\n第二段测试内容同样超过单块限制，用于确保相邻标题块按配置正确切分并保留重叠上下文与 Token 统计。";
    const chunks = chunkTextForRag(doc, { mode: "markdown", chunkChars: 80, overlapChars: 12 });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].tokens).toBeGreaterThan(0);
  });
});

describe("1.14.0 Pillar 5 · Aurora Kitchen, Baking & Meal Prep Lab", () => {
  it("calculates Baker's percentages and geometric pan scaling accurately", () => {
    const sourdough = BUILTIN_RECIPES.find((r) => r.id === "sourdough")!;
    const scaled = scaleRecipe(sourdough, 2);
    expect(scaled.bakers).not.toBeNull();
    expect(scaled.bakers!.flourTotal).toBe(1000);
    expect(scaled.bakers!.hydrationPct).toBeCloseTo(73, 0);
    expect(scaled.bakers!.saltPct).toBeCloseTo(2, 1);

    // 6寸(15cm) 圆模 → 8寸(20cm) 圆模面积比 = (20/15)^2 = 1.778
    const panRatio = computePanScaleFactor({ shape: "round", a: 15 }, { shape: "round", a: 20 });
    expect(panRatio).toBeCloseTo(1.778, 2);
  });

  it("converts ingredient-specific volumes to grams, oven temps, dinner sync, and merges groceries", () => {
    // 1 US cup (236.588ml) 面粉 (0.53 g/ml) ≈ 125.4g; 蜂蜜 (1.42 g/ml) ≈ 336g
    const flourG = convertKitchenUnit(1, "cup_us", "g", "ap_flour");
    const honeyG = convertKitchenUnit(1, "cup_us", "g", "honey");
    expect(flourG).toBeGreaterThan(120);
    expect(flourG).toBeLessThan(132);
    expect(honeyG).toBeGreaterThan(330);

    const temp = convertOvenTemp(200);
    expect(temp.fahrenheit).toBe(392);
    expect(temp.fanCelsius).toBe(180);

    const tl = computeDinnerSyncTimeline(
      [
        { id: "a", name: "红烧肉", prepMin: 15, cookMin: 50, restMin: 5 },
        { id: "b", name: "炒青菜", prepMin: 5, cookMin: 5, restMin: 0 },
      ],
      "19:00",
    );
    expect(tl.earliestStart).toBe("17:50");
    expect(tl.items[1].prepStart).toBe("18:50");
    expect(tl.steps[tl.steps.length - 1].clock).toBe("19:00");

    const groceries = aggregateGroceryList([
      { recipe: BUILTIN_RECIPES[3], multiplier: 1 }, // 红烧肉 (含小葱 30g)
      { recipe: BUILTIN_RECIPES[4], multiplier: 1 }, // 番茄滑蛋 (含小葱 15g)
    ]);
    const scallion = groceries.find((g) => g.name === "小葱");
    expect(scallion?.amount).toBe(45);
    expect(exportGroceryMarkdown(groceries, ["红烧肉", "番茄滑蛋"])).toContain("小葱");
  });
});
