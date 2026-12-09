import { describe, expect, it } from "vitest";
import {
  CHECKIN_MOOD_KEYS,
  computeStreak,
  normalizePollOptions,
  REACTION_EMOJIS,
  summarizePoll,
  utc8DayKey,
} from "../../worker/api/community/spark.js";

describe("Guandao OS 1.1 · Social Spark Core Logic", () => {
  it("computes UTC+8 day keys and daily check-in streaks accurately", () => {
    // 2026-12-08T16:30:00Z = 2026-12-09 00:30 UTC+8
    expect(utc8DayKey(Date.parse("2026-12-08T16:30:00Z"))).toBe("2026-12-09");
    expect(computeStreak(null, 0, "2026-12-09")).toBe(1);
    expect(computeStreak("2026-12-09", 4, "2026-12-09")).toBe(4);
    expect(computeStreak("2026-12-08", 4, "2026-12-09")).toBe(5);
    expect(computeStreak("2026-12-06", 7, "2026-12-09")).toBe(1);
  });

  it("validates and deduplicates poll options and rejects single-option polls", () => {
    expect(normalizePollOptions(null)).toBeNull();
    expect(normalizePollOptions(["", "  "])).toBeNull();
    expect(normalizePollOptions(["极光流云", "星尘微粒", "极光流云"])).toEqual(["极光流云", "星尘微粒"]);
    expect(() => normalizePollOptions(["只有一个选项"])).toThrow(/至少需要 2 个/);
  });

  it("summarizes poll vote counts and percentages cleanly", () => {
    const counts = new Map<number, number>([
      [0, 3],
      [1, 1],
    ]);
    const summary = summarizePoll(["选项 A", "选项 B", "选项 C"], counts, 0);
    expect(summary.totalVotes).toBe(4);
    expect(summary.myVote).toBe(0);
    expect(summary.options).toEqual([
      { index: 0, label: "选项 A", votes: 3, pct: 75 },
      { index: 1, label: "选项 B", votes: 1, pct: 25 },
      { index: 2, label: "选项 C", votes: 0, pct: 0 },
    ]);
  });

  it("exposes 6 curated reaction emojis and 6 check-in moods", () => {
    expect(REACTION_EMOJIS).toHaveLength(6);
    expect(CHECKIN_MOOD_KEYS).toHaveLength(6);
  });
});
