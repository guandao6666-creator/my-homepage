import { describe, expect, it } from "vitest";
import {
  buildDataReportMarkdown,
  computeHistogram,
  correlationMatrix,
  deduplicateRows,
  filterRows,
  groupAggregate,
  linearRegression,
  parseDataset,
  profileColumns,
  serializeCsv,
} from "../../src/lib/os37/data-engine";
import {
  convertCurlToCode,
  describeCronZh,
  generateSchemaCode,
  nextCronRuns,
  parseCron,
  parseCurlCommand,
} from "../../src/lib/os37/schema-engine";
import {
  buildPdfFromJpegs,
  computeFitRect,
  PAGE_SIZES_PT,
  parseJpegDimensions,
} from "../../src/lib/os37/pdf-engine";
import {
  addDaysIso,
  autoScheduleTasks,
  computeSchedule,
  exportGanttSvg,
  exportScheduleIcs,
  exportScheduleMarkdown,
  type TimelineTask,
} from "../../src/lib/os37/timeline-engine";
import { buildSprintMarkdown } from "../../src/lib/os37/sprints-view";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import {
  clampSprintDelta,
  clampSprintTarget,
  normalizeSprintCategory,
  normalizeSprintUnit,
} from "../../worker/api/community/sprints.js";

describe("Guandao OS 1.8 Solstice Atlas — Data & Stats Engine", () => {
  it("parses RFC 4180 CSV with quoted commas and profiles numeric stats + IQR outliers", () => {
    const csv = [
      'name,group,score',
      '"Alpha, One",A,10',
      'Beta,A,12',
      'Gamma,A,11',
      'Delta,B,13',
      'Epsilon,B,12',
      'Outlier,B,95',
    ].join("\n");
    const table = parseDataset(csv, "auto");
    expect(table.sourceFormat).toBe("csv");
    expect(table.rows.length).toBe(6);
    expect(table.rows[0].name).toBe("Alpha, One");

    const profiles = profileColumns(table);
    const score = profiles.find((p) => p.name === "score")!;
    expect(score.type).toBe("number");
    expect(score.numeric?.min).toBe(10);
    expect(score.numeric?.max).toBe(95);
    expect(score.numeric?.outlierCount).toBe(1);

    const hist = computeHistogram([10, 12, 11, 13, 12, 95]);
    expect(hist.reduce((s, b) => s + b.count, 0)).toBe(6);

    const filtered = filterRows(table, [{ column: "score", op: "<", value: "50" }]);
    expect(filtered.rows.length).toBe(5);

    const agg = groupAggregate(filtered, "group", "score", "avg");
    expect(agg[0].group).toBe("B");
    expect(agg[0].value).toBeCloseTo(12.5, 4);

    const md = buildDataReportMarkdown("测试集", filtered, profileColumns(filtered));
    expect(md).toContain("测试集");
    expect(md).toContain("score");
  });

  it("computes exact OLS linear regression, correlation matrix, dedup & CSV roundtrip", () => {
    const reg = linearRegression([1, 2, 3, 4, 5], [5, 7, 9, 11, 13]);
    expect(reg).not.toBeNull();
    expect(reg!.slope).toBeCloseTo(2, 6);
    expect(reg!.intercept).toBeCloseTo(3, 6);
    expect(reg!.r).toBeCloseTo(1, 6);
    expect(reg!.r2).toBeCloseTo(1, 6);

    const json = JSON.stringify([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
      { x: 3, y: 6 },
    ]);
    const t = parseDataset(json, "auto");
    expect(t.sourceFormat).toBe("json");
    const { table: deduped, removed } = deduplicateRows(t);
    expect(removed).toBe(1);
    expect(deduped.rows.length).toBe(3);

    const corr = correlationMatrix(deduped, ["x", "y"]);
    expect(corr.matrix[0][1]).toBeCloseTo(1, 6);
    expect(corr.matrix[1][0]).toBeCloseTo(1, 6);

    const roundtrip = parseDataset(serializeCsv(deduped), "csv");
    expect(roundtrip.rows.length).toBe(3);
  });
});

describe("Guandao OS 1.8 Solstice Atlas — Schema, Cron & cURL Engine", () => {
  it("generates TypeScript, Zod, JSON Schema, Go, Python and SQL from JSON", () => {
    const sample = JSON.stringify({
      id: "550e8400-e29b-41d4-a716-446655440000",
      email: "a@guandao.xin",
      createdAt: "2026-12-10T08:00:00Z",
      count: 42,
      tags: ["a", "b"],
      note: null,
    });
    expect(generateSchemaCode(sample, "typescript", "User")).toContain("export interface User");
    const zod = generateSchemaCode(sample, "zod", "User");
    expect(zod).toContain("z.string().uuid()");
    expect(zod).toContain("z.string().email()");
    expect(zod).toContain("z.string().datetime()");
    expect(generateSchemaCode(sample, "jsonschema", "User")).toContain("json-schema.org/draft/2020-12");
    expect(generateSchemaCode(sample, "go", "User")).toContain("type User struct");
    expect(generateSchemaCode(sample, "python", "User")).toContain("@dataclass");
    expect(generateSchemaCode(sample, "sql", "User")).toContain("CREATE TABLE IF NOT EXISTS user");
  });

  it("parses 5-field Cron expressions, explains in Chinese, and computes exact next runs", () => {
    const parsed = parseCron("30 9 * * 1-5");
    expect(parsed.minute.has(30)).toBe(true);
    expect(parsed.hour.has(9)).toBe(true);
    expect(parsed.dow.has(0)).toBe(false);
    expect(parsed.dow.has(1)).toBe(true);

    expect(describeCronZh("30 9 * * 1-5")).toContain("工作日");
    expect(describeCronZh("*/5 * * * *")).toContain("每隔 5 分钟");

    // 2026-12-11 is Friday 08:00 UTC+8 -> next run is 2026-12-11 09:30, then Monday 2026-12-14 09:30
    const base = new Date("2026-12-11T00:00:00Z"); // 08:00 UTC+8
    const runs = nextCronRuns("30 9 * * 1-5", 2, base, 480);
    expect(runs[0]).toContain("2026-12-11 09:30");
    expect(runs[1]).toContain("2026-12-14 09:30");

    expect(() => parseCron("99 * * * *")).toThrow();
  });

  it("parses cURL commands and converts to fetch, Python requests and Go", () => {
    const cmd = `curl -X POST 'https://api.guandao.xin/v1/demo' -H 'Authorization: Bearer tok' -d '{"ok":true}'`;
    const parsed = parseCurlCommand(cmd);
    expect(parsed.method).toBe("POST");
    expect(parsed.url).toBe("https://api.guandao.xin/v1/demo");
    expect(parsed.headers).toEqual([{ key: "Authorization", value: "Bearer tok" }]);
    expect(convertCurlToCode(parsed, "fetch")).toContain("await fetch(");
    expect(convertCurlToCode(parsed, "python")).toContain("requests.post(");
    expect(convertCurlToCode(parsed, "go")).toContain("http.NewRequest(");
  });
});

describe("Guandao OS 1.8 Solstice Atlas — Offline PDF 1.4 Compiler", () => {
  it("parses JPEG SOF0 dimensions and builds valid multi-page PDF binary with accurate xref offsets", () => {
    // Minimal synthetic JPEG header with SOI + SOF0 (width=640, height=480) + EOI
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x0b, 0x08,
      0x01, 0xe0, // height = 480
      0x02, 0x80, // width = 640
      0x03, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    expect(parseJpegDimensions(fakeJpeg)).toEqual({ width: 640, height: 480 });

    const pdf = buildPdfFromJpegs(
      [
        {
          jpegBytes: fakeJpeg,
          pixelWidth: 640,
          pixelHeight: 480,
          pageWidthPt: PAGE_SIZES_PT.a4.width,
          pageHeightPt: PAGE_SIZES_PT.a4.height,
        },
        {
          jpegBytes: fakeJpeg,
          pixelWidth: 640,
          pixelHeight: 480,
          pageWidthPt: PAGE_SIZES_PT.a4.width,
          pageHeightPt: PAGE_SIZES_PT.a4.height,
        },
      ],
      { title: "Test Pack" },
    );

    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/Type /Catalog");
    expect(text).toContain("/Count 2");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain("/Width 640 /Height 480");
    expect(text.endsWith("%%EOF\n")).toBe(true);

    // Verify xref offset for object 1 points directly to "1 0 obj"
    const xrefIdx = text.indexOf("xref\n");
    expect(xrefIdx).toBeGreaterThan(0);
    const xrefLines = text.slice(xrefIdx).split("\n");
    const obj1Offset = Number(xrefLines[3].slice(0, 10));
    expect(text.slice(obj1Offset, obj1Offset + 7)).toBe("1 0 obj");

    const fit = computeFitRect(1000, 500, 600, 800, 50);
    expect(fit.w).toBeCloseTo(500, 4);
    expect(fit.h).toBeCloseTo(250, 4);
  });
});

describe("Guandao OS 1.8 Solstice Atlas — CPM Gantt & Timeline Engine", () => {
  it("computes critical path, slack, auto-schedule, SVG, ICS & Markdown", () => {
    const tasks: TimelineTask[] = [
      { id: "a", name: "需求", group: "规划", startDay: 0, duration: 2, progress: 100, color: "#38bdf8", dependsOn: [] },
      { id: "b", name: "主干开发", group: "研发", startDay: 0, duration: 5, progress: 50, color: "#10b981", dependsOn: ["a"] },
      { id: "c", name: "文档撰写", group: "文档", startDay: 0, duration: 2, progress: 20, color: "#a855f7", dependsOn: ["a"] },
      { id: "d", name: "上线发布", group: "发布", startDay: 0, duration: 1, progress: 0, color: "#f43f5e", dependsOn: ["b", "c"] },
    ];
    const sched = computeSchedule(tasks);
    expect(sched.hasCycle).toBe(false);
    expect(sched.totalDuration).toBe(8);
    expect(sched.criticalIds).toEqual(["a", "b", "d"]);
    const docTask = sched.tasks.find((t) => t.id === "c")!;
    expect(docTask.slack).toBe(3);

    const auto = autoScheduleTasks(tasks);
    expect(auto.find((t) => t.id === "d")!.startDay).toBe(7);

    expect(addDaysIso("2026-12-10", 5)).toBe("2026-12-15");
    expect(exportGanttSvg("发布计划", "2026-12-10", sched)).toContain("<svg");
    const ics = exportScheduleIcs("发布计划", "2026-12-10", sched);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261210");
    expect(exportScheduleMarkdown("发布计划", "2026-12-10", sched)).toContain("主干开发");
  });

  it("detects dependency cycles safely", () => {
    const cyclic: TimelineTask[] = [
      { id: "x", name: "X", group: "G", startDay: 0, duration: 2, progress: 0, color: "#38bdf8", dependsOn: ["y"] },
      { id: "y", name: "Y", group: "G", startDay: 0, duration: 2, progress: 0, color: "#38bdf8", dependsOn: ["x"] },
    ];
    const sched = computeSchedule(cyclic);
    expect(sched.hasCycle).toBe(true);
    expect(sched.cycleIds).toEqual(["x", "y"]);
  });
});

describe("Guandao OS 1.8 Solstice Atlas — Community Goal Sprints", () => {
  it("normalizes categories, targets, deltas, markdown export and notification copy", () => {
    expect(normalizeSprintCategory("CODE")).toBe("code");
    expect(normalizeSprintCategory("invalid")).toBe("study");
    expect(clampSprintTarget(500)).toBe(365);
    expect(clampSprintTarget(0)).toBe(1);
    expect(clampSprintDelta(99)).toBe(50);
    expect(normalizeSprintUnit("  题  ")).toBe("题");
    expect(normalizeSprintUnit("")).toBe("天");

    const md = buildSprintMarkdown(
      {
        id: "s1",
        title: "21 天算法冲刺",
        category: "code",
        categoryEmoji: "💻",
        categoryLabel: "编程造物",
        summary: "每天 2 道中等题",
        targetCount: 21,
        unit: "天",
        currentCount: 5,
        progressPct: 24,
        memberCount: 3,
        cheerCount: 8,
        completed: false,
        joinedByMe: true,
        myProgress: 5,
        cheeredByMe: false,
        isOwn: true,
        createdAt: 1,
        updatedAt: 2,
        author: { id: "u1", handle: "gd", displayName: "管道", avatarUrl: null },
      },
      [
        {
          id: "l1",
          sprintId: "s1",
          note: "AC 二叉树层序遍历与滑窗",
          delta: 1,
          dayKey: "2026-12-10",
          isOwn: true,
          createdAt: 2,
          author: { id: "u1", handle: "gd", displayName: "管道", avatarUrl: null },
        },
      ],
    );
    expect(md).toContain("21 天算法冲刺");
    expect(md).toContain("AC 二叉树层序遍历与滑窗");

    const baseNotif = {
      id: "n1",
      actor: { id: "u2", displayName: "星河", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "21 天算法冲刺" },
      read: false,
      createdAt: 1,
    };
    expect(notificationTitle({ ...baseNotif, type: "sprint_joined" })).toContain("共学");
    expect(notificationBody({ ...baseNotif, type: "sprint_checkin" })).toContain("21 天算法冲刺");
    expect(notificationBody({ ...baseNotif, type: "sprint_cheered" })).toContain("加油助威");
  });
});
