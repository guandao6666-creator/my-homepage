/**
 * Guandao OS 2.0.1 · Sirius Nova（天狼星新星）核心单元测试
 * 覆盖 2 大社区后端模块（setups / bounties）与 6 大旗舰应用核心引擎。
 */
import { describe, expect, it } from "vitest";
import {
  normalizeGearItems,
  normalizeSetupCategory,
  normalizeSetupCurrency,
  normalizeSetupStyle,
  sanitizeSetupHttpsUrl,
} from "../../worker/api/community/setups.js";
import {
  normalizeBountyDomain,
  normalizeBountyEffort,
  normalizeBountyMode,
  normalizeBountyState,
  normalizeBountyTags,
} from "../../worker/api/community/bounties.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  analyzeSubscriptions,
  annualizedCny,
  buildRenewalIcs,
  buildSubsCsv,
  type SubscriptionItem,
} from "../../src/lib/os44/subs-engine";
import {
  buildProgressionMidi,
  computeTapBpm,
  getChordNotes,
  getDiatonicChords,
  getScalePitchClasses,
  PROGRESSION_PRESETS,
} from "../../src/lib/os44/music-engine";
import {
  analyzeBooleanExpression,
  auditFsm,
  FSM_PRESETS,
  generateFsmMermaid,
  generateFsmTypeScript,
  simulateFsm,
  solveGridPath,
} from "../../src/lib/os44/state-engine";
import {
  calculateChinaAnnualCompensation,
  calculateFreelanceRate,
  evaluateOffer,
} from "../../src/lib/os44/career-engine";
import {
  calcAstroMaxShutter,
  calcDepthOfField,
  calcEv100,
  calcNdShutter,
  parseJpegExif,
  stripJpegMetadataLossless,
} from "../../src/lib/os44/photo-engine";
import {
  analyzeHomePower,
  calcErgonomicsAndLighting,
  calcTieredElectricityBill,
  estimateRoomMaterials,
} from "../../src/lib/os44/home-engine";

describe("Guandao OS 2.0.1 · Community Setups & Bounties Backend", () => {
  it("normalizes setups fields, gear items, and enforces https:// links", () => {
    expect(normalizeSetupCategory("HOMELAB")).toBe("homelab");
    expect(normalizeSetupCategory("invalid")).toBe("desk");
    expect(normalizeSetupStyle("cyber")).toBe("cyber");
    expect(normalizeSetupCurrency("usd")).toBe("USD");
    expect(sanitizeSetupHttpsUrl("https://guandao.xin/gear")).toBe("https://guandao.xin/gear");
    expect(() => sanitizeSetupHttpsUrl("javascript:alert(1)")).toThrow();
    expect(() => sanitizeSetupHttpsUrl("http://insecure.example.com")).toThrow();

    const gear = normalizeGearItems([
      { slot: "显示器", name: "Studio Display", price: 11499, rating: 5, note: "5K 细腻", link: "https://apple.com" },
      { slot: "空项", name: "   ", price: 100 },
    ]);
    expect(gear).toHaveLength(1);
    expect(gear[0].price).toBe(11499);
  });

  it("normalizes bounties fields and matches rate-limit rules", () => {
    expect(normalizeBountyMode("swap")).toBe("swap");
    expect(normalizeBountyDomain("career")).toBe("career");
    expect(normalizeBountyEffort("deep")).toBe("deep");
    expect(normalizeBountyState("matched")).toBe("matched");
    expect(normalizeBountyTags("#Rust, TypeScript, #rust")).toEqual(["Rust", "TypeScript"]);

    expect(matchRateRule("/api/community/setups", "POST")?.rule).toBe("community-setup");
    expect(matchRateRule("/api/community/setups/abc/inspire", "POST")?.rule).toBe("community-setup-inspire");
    expect(matchRateRule("/api/community/setups/abc/notes", "POST")?.rule).toBe("community-setup-note");
    expect(matchRateRule("/api/community/bounties", "POST")?.rule).toBe("community-bounty");
    expect(matchRateRule("/api/community/bounties/abc/cheer", "POST")?.rule).toBe("community-bounty-cheer");
    expect(matchRateRule("/api/community/bounties/abc/claims", "POST")?.rule).toBe("community-bounty-claim");
  });
});

describe("Aurora Subscription & Asset Ledger (SubsLab)", () => {
  it("normalizes multi-currency cycles, forecasts 12 months, detects waste, and exports ICS/CSV", () => {
    const ref = new Date(2026, 11, 1); // 2026-12-01
    const items: SubscriptionItem[] = [
      { id: "s1", name: "AI Pro", category: "ai", price: 20, currency: "USD", cycle: "monthly", nextBillingDate: "2026-12-10", autoRenew: true, usage: "daily", active: true, note: "" },
      { id: "s2", name: "Idle Stream", category: "media", price: 120, currency: "CNY", cycle: "yearly", nextBillingDate: "2026-12-20", autoRenew: true, usage: "rare", active: true, note: "" },
      { id: "s3", name: "Paused App", category: "productivity", price: 50, currency: "CNY", cycle: "monthly", nextBillingDate: "2026-12-05", autoRenew: false, usage: "rare", active: false, note: "" },
    ];
    expect(annualizedCny(items[0])).toBeCloseTo(20 * 7.25 * 12, 1);
    expect(annualizedCny(items[2])).toBe(0);

    const summary = analyzeSubscriptions(items, ref);
    expect(summary.activeCount).toBe(2);
    expect(summary.upcoming30Days).toHaveLength(2);
    expect(summary.monthlyForecast12).toHaveLength(12);
    expect(summary.wasteCandidates).toHaveLength(1);
    expect(summary.potentialAnnualSavingsCny).toBe(120);

    const ics = buildRenewalIcs(items, ref);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("TRIGGER:-P3D");
    expect(ics).toContain("AI Pro");

    const csv = buildSubsCsv(items);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Idle Stream");
  });
});

describe("Aurora Music Theory, Chord & Metronome Lab (MusicLab)", () => {
  it("computes scales, chords with inversions, diatonic chords, tap BPM, and binary MIDI", () => {
    expect(getScalePitchClasses(0, "major")).toEqual([0, 2, 4, 5, 7, 9, 11]);
    const cmaj7 = getChordNotes(0, "maj7", 4, 0);
    expect(cmaj7.symbol).toBe("Cmaj7");
    expect(cmaj7.noteNames).toEqual(["C", "E", "G", "B"]);

    const inv1 = getChordNotes(0, "maj", 4, 1);
    expect(inv1.midiNotes).toEqual([64, 67, 72]);

    const diatonic = getDiatonicChords(0, "major");
    expect(diatonic.map((d) => d.chord.symbol)).toEqual(["C", "Dm", "Em", "F", "G", "Am", "Bdim"]);

    expect(computeTapBpm([1000, 1500, 2000, 2500])).toBe(120);

    const midi = buildProgressionMidi(0, PROGRESSION_PRESETS[0], 100);
    // MThd header magic bytes
    expect(Array.from(midi.slice(0, 4))).toEqual([0x4d, 0x54, 0x68, 0x64]);
    expect(midi.length).toBeGreaterThan(40);
  });
});

describe("Aurora FSM, Logic & Algorithm Lab (StateLab)", () => {
  it("simulates DFA/FSM, audits states, and emits Mermaid & TypeScript", () => {
    const sim = simulateFsm(FSM_PRESETS.div3, ["1", "1", "0"]); // binary 110 = 6 (divisible by 3)
    expect(sim.accepted).toBe(true);
    expect(sim.finalState).toBe("r0");

    const simBad = simulateFsm(FSM_PRESETS.div3, ["1", "0", "1"]); // binary 101 = 5
    expect(simBad.accepted).toBe(false);

    const audit = auditFsm(FSM_PRESETS.order);
    expect(audit.unreachable).toEqual([]);
    expect(generateFsmMermaid(FSM_PRESETS.order)).toContain("stateDiagram-v2");
    expect(generateFsmTypeScript(FSM_PRESETS.order)).toContain("export function transition");
  });

  it("evaluates boolean expressions, proves De Morgan equivalence, and solves A* / BFS grids", () => {
    const eq = analyzeBooleanExpression("!(A & B)", "!A | !B");
    expect(eq.equivalent).toBe(true);
    expect(eq.rows).toHaveLength(4);

    const neq = analyzeBooleanExpression("A -> B", "B -> A");
    expect(neq.equivalent).toBe(false);

    const walls = new Set(["0,2", "1,2", "2,2"]);
    const astar = solveGridPath(5, 5, walls, { r: 0, c: 0 }, { r: 0, c: 4 }, "astar");
    const bfs = solveGridPath(5, 5, walls, { r: 0, c: 0 }, { r: 0, c: 4 }, "bfs");
    expect(astar.found).toBe(true);
    expect(astar.cost).toBe(bfs.cost);
    expect(astar.visitedOrder.length).toBeLessThanOrEqual(bfs.visitedOrder.length);
  });
});

describe("Aurora Compensation, Equity & Interview Lab (CareerLab)", () => {
  it("compares China separate vs combined bonus tax, flags bonus trap, and evaluates Offers & Freelance rates", () => {
    const trap = calculateChinaAnnualCompensation({
      monthlyGross: 20_000,
      months: 14,
      bonusAmount: 37_000, // inside 36001..38566 trap zone
      socialBase: 20_000,
      housingFundRate: 0.12,
      specialDeductionMonthly: 1500,
    });
    expect(trap.recommend).toBe("separate");
    expect(trap.inBonusTrap).toBe(true);
    expect(trap.netCashAnnual).toBeGreaterThan(200_000);

    const offerEval = evaluateOffer({
      id: "o1",
      company: "TestCo",
      monthlyBase: 30_000,
      bonusMonths: 3,
      rsu4YearTotal: 200_000,
      rsuMultiplier: 1,
      signOn: 0,
      weeklyHours: 45,
      dailyCommuteMins: 60,
    });
    expect(offerEval.avgAnnual4Y).toBe(500_000);
    expect(offerEval.realHourlyNetCash).toBeGreaterThan(100);

    const fl = calculateFreelanceRate({
      targetNetAnnual: 300_000,
      billableRatio: 0.6,
      workDaysPerYear: 230,
      annualOverhead: 20_000,
      effectiveTaxRate: 0.15,
    });
    expect(fl.dayRate).toBeGreaterThan(2000);
    expect(fl.hourRate).toBeGreaterThan(250);
  });
});

describe("Aurora Photo Optics, Exposure & EXIF Studio (PhotoLab)", () => {
  it("calculates EV100, ND long exposure, astro NPF, optical DoF, and lossless JPEG metadata stripping", () => {
    expect(calcEv100(8, 1 / 125, 100)).toBeCloseTo(13, 0);
    const nd = calcNdShutter(1 / 125, 10);
    expect(nd.ndFactor).toBe(1024);
    expect(nd.newShutterSec).toBeCloseTo(1024 / 125, 2);

    const astro = calcAstroMaxShutter(24, 1, 1.8);
    expect(astro.rule500Sec).toBeCloseTo(20.8, 1);
    expect(astro.npfSec).toBeGreaterThan(5);

    const dof = calcDepthOfField({ sensor: "ff", focalMm: 50, aperture: 1.8, distanceM: 3 });
    expect(dof.nearM).toBeLessThan(3);
    expect(dof.farM).toBeGreaterThan(3);
    expect(dof.hyperfocalM).toBeGreaterThan(40);

    // Construct minimal synthetic JPEG: SOI + COM(FE, "secret") + SOS(DA, payload) + EOI(D9)
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xfe, 0x00, 0x08, 0x73, 0x65, 0x63, 0x72, 0x65, 0x74, // COM segment ("secret")
      0xff, 0xda, 0x00, 0x04, 0xaa, 0xbb, 0x11, 0x22,
      0xff, 0xd9,
    ]);
    const parsed = parseJpegExif(fakeJpeg);
    expect(parsed.isJpeg).toBe(true);
    expect(parsed.metadataSegmentsCount).toBe(1);

    const scrubbed = stripJpegMetadataLossless(fakeJpeg);
    expect(scrubbed.removedSegments).toBe(1);
    expect(scrubbed.removedBytes).toBe(10);
    expect(Array.from(scrubbed.cleaned.slice(0, 4))).toEqual([0xff, 0xd8, 0xff, 0xda]);
  });
});

describe("Aurora Home, Renovation & Power Lab (HomeLab)", () => {
  it("estimates renovation materials, tiered electricity bills, breaker safety, and ergonomics", () => {
    const est = estimateRoomMaterials([
      { id: "r1", name: "书房", lengthM: 4, widthM: 3, heightM: 2.8, openingsSqm: 3.5, tileSizeMm: 600, paintCoats: 2, wastagePct: 10 },
    ]);
    expect(est.totals.floorSqm).toBe(12);
    expect(est.totals.paintLiters).toBeGreaterThan(8);
    expect(est.totals.tilePieces).toBeGreaterThan(30);

    const bill = calcTieredElectricityBill(450);
    expect(bill.tier1Kwh).toBe(220);
    expect(bill.tier2Kwh).toBe(180);
    expect(bill.tier3Kwh).toBe(50);
    expect(bill.totalYuan).toBeCloseTo(220 * 0.53 + 180 * 0.58 + 50 * 0.83, 2);

    const power = analyzeHomePower(
      [
        { id: "a1", name: "大功率空调", watts: 2200, hoursPerDay: 5, simultaneous: true },
        { id: "a2", name: "电热水壶", watts: 1800, hoursPerDay: 0.5, simultaneous: true },
      ],
      220,
      16,
    );
    expect(power.overload).toBe(true);

    const ergo = calcErgonomicsAndLighting({
      userHeightCm: 175,
      roomAreaSqm: 14,
      roomType: "study",
      screenInches: 27,
      resWidth: 3840,
      resHeight: 2160,
    });
    expect(ergo.deskSitHeightCm).toBeGreaterThan(68);
    expect(ergo.ppi).toBeCloseTo(163.2, 0);
  });
});
