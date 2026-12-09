import { describe, expect, it } from "vitest";
import {
  BOTTLE_TOPICS,
  formatBottleAuthor,
  normalizeBottleContent,
  normalizeBottleTopic,
} from "../../worker/api/community/bottles.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  SYNTH_NOTES,
  SYNTH_PRESETS,
  clampBpm,
  midiToFreq,
  parseSynthPatch,
} from "../../src/lib/os31/synth";
import {
  DECISION_PRESETS,
  pickWheelIndex,
  rollDice,
} from "../../src/lib/os31/decision";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 1.2 · Starlight Studio", () => {
  describe("Drift Bottle 后端工具", () => {
    it("合法主题原样返回，非法主题回退为 wish", () => {
      expect(Object.keys(BOTTLE_TOPICS)).toEqual(["wish", "mood", "idea", "question", "blessing"]);
      expect(normalizeBottleTopic("idea")).toBe("idea");
      expect(normalizeBottleTopic("BLESSING")).toBe("blessing");
      expect(normalizeBottleTopic("unknown")).toBe("wish");
    });

    it("内容清洗拒绝过短与超长文本", () => {
      expect(() => normalizeBottleContent("a")).toThrow();
      expect(normalizeBottleContent("  你好星海  ")).toBe("你好星海");
      expect(() => normalizeBottleContent("星".repeat(320), 280)).toThrow();
    });

    it("匿名漂流瓶隐藏真实身份且对本人标注 isOwn", () => {
      const row = {
        author_id: "u-1",
        anonymous: 1,
        handle: "guandao",
        display_name: "管道",
        avatar_url: "/avatar.png",
      };
      const otherView = formatBottleAuthor(row, "u-2");
      expect(otherView.anonymous).toBe(true);
      expect(otherView.isOwn).toBe(false);
      expect(otherView.author.id).toBeNull();
      expect(otherView.author.displayName).toBe("匿名星海旅人");

      const selfView = formatBottleAuthor(row, "u-1");
      expect(selfView.isOwn).toBe(true);
      expect(selfView.author.displayName).toBe("匿名旅人（我）");
    });

    it("漂流瓶写接口命中专属限流规则", () => {
      expect(matchRateRule("/api/community/bottles", "POST")?.rule).toBe("community-bottle");
      expect(matchRateRule("/api/community/bottles/abc/reply", "POST")?.rule).toBe("community-bottle");
    });
  });

  describe("Starlight Synth 合成器逻辑", () => {
    it("MIDI 音高与频率换算精确", () => {
      expect(midiToFreq(69)).toBe(440);
      expect(midiToFreq(60)).toBeCloseTo(261.63, 1);
      expect(SYNTH_NOTES.length).toBe(13);
    });

    it("BPM 限幅与节拍配置解析健壮", () => {
      expect(clampBpm(20)).toBe(60);
      expect(clampBpm(300)).toBe(180);
      expect(clampBpm(108)).toBe(108);

      const parsed = parseSynthPatch({
        name: "测试节拍",
        bpm: 125,
        voice: "retro",
        steps: { kick: [true, false, true] },
      });
      expect(parsed?.bpm).toBe(125);
      expect(parsed?.voice).toBe("retro");
      expect(parsed?.steps.kick.length).toBe(8);
      expect(parsed?.steps.kick[0]).toBe(true);
      expect(parsed?.steps.kick[2]).toBe(true);
      expect(Object.keys(SYNTH_PRESETS)).toContain("lofi");
    });
  });

  describe("Decision Wheel & Dice 决策逻辑", () => {
    it("转盘扇区索引计算在 0..count-1 范围内", () => {
      expect(DECISION_PRESETS.length).toBeGreaterThanOrEqual(4);
      expect(pickWheelIndex(0, 0)).toBe(-1);
      for (const angle of [0, 0.7, Math.PI, 4.9, 15.2]) {
        const idx = pickWheelIndex(angle, 8);
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(8);
      }
    });

    it("骰子投掷数量与面数限幅正确", () => {
      const res = rollDice(3, 20, () => 0.5);
      expect(res.values).toEqual([11, 11, 11]);
      expect(res.total).toBe(33);

      const clamped = rollDice(99, 6, () => 0);
      expect(clamped.values).toEqual([1, 1, 1, 1, 1, 1]);
      expect(clamped.total).toBe(6);
    });
  });

  describe("应用目录与系统 Manifest 注册完整", () => {
    it("synth 与 decision 已注册到目录与 Manifest", () => {
      expect(META_BY_ID.synth?.name).toBe("星光合成器");
      expect(META_BY_ID.decision?.name).toBe("灵感决策轮盘");
      expect(MANIFEST_BY_ID.synth?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.decision?.minimumOSVersion).toBe("1.0.0");
    });
  });
});
