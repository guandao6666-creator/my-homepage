import { describe, expect, it } from "vitest";
import {
  PIXEL_HEIGHT,
  PIXEL_PALETTE,
  PIXEL_WIDTH,
  validatePixelInput,
} from "../../worker/api/community/pixels.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  EMPTY,
  SAND,
  STONE,
  WATER,
  countParticles,
  createSandboxGrid,
  seedStarlightWaterfall,
  stepSandboxGrid,
} from "../../src/lib/os32/sandbox";
import {
  AMBIENCE_TRACKS,
  BREATH_PATTERNS,
  patternCycleSeconds,
  resolveBreathState,
} from "../../src/lib/os32/breathe";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 1.3 · Nebula Arcade", () => {
  describe("Community Pixel Wall 后端校验", () => {
    it("接受合法坐标与调色板颜色，拒绝越界与非法颜色", () => {
      expect(PIXEL_WIDTH).toBe(24);
      expect(PIXEL_HEIGHT).toBe(16);
      expect(PIXEL_PALETTE.length).toBe(16);

      const ok = validatePixelInput({ x: 10, y: 8, color: "#38BDF8" });
      expect(ok).toEqual({ x: 10, y: 8, color: "#38bdf8" });

      expect(() => validatePixelInput({ x: -1, y: 0, color: "#38bdf8" })).toThrow();
      expect(() => validatePixelInput({ x: 24, y: 0, color: "#38bdf8" })).toThrow();
      expect(() => validatePixelInput({ x: 0, y: 16, color: "#38bdf8" })).toThrow();
      expect(() => validatePixelInput({ x: 1, y: 1, color: "#123456" })).toThrow();
    });

    it("星云像素落笔命中专属限流规则", () => {
      expect(matchRateRule("/api/community/pixels", "POST")?.rule).toBe("community-pixel");
    });
  });

  describe("Zen Sand 物理沙盒引擎", () => {
    it("星沙在重力作用下自然下落，并可沉入流水下方", () => {
      const grid = createSandboxGrid(5, 5);
      // 底层岩石托住流水，星沙从上方沉入水中并把水挤到上方
      for (let x = 0; x < 5; x += 1) grid[3 * 5 + x] = STONE;
      grid[2 * 5 + 1] = STONE;
      grid[2 * 5 + 3] = STONE;
      grid[1 * 5 + 2] = SAND;
      grid[2 * 5 + 2] = WATER;
      stepSandboxGrid(grid, 5, 5, () => 0.1);
      expect(grid[2 * 5 + 2]).toBe(SAND);
      expect(grid[1 * 5 + 2]).toBe(WATER);
    });

    it("星光瀑布场景生成有效粒子且清空归零", () => {
      const grid = createSandboxGrid(120, 80);
      seedStarlightWaterfall(grid, 120, 80);
      expect(countParticles(grid)).toBeGreaterThan(200);
      grid.fill(EMPTY);
      expect(countParticles(grid)).toBe(0);
    });
  });

  describe("Breathe & Ambience 呼吸节律与声景", () => {
    it("周期总时长与阶段状态解析准确", () => {
      expect(BREATH_PATTERNS.length).toBe(4);
      expect(AMBIENCE_TRACKS.length).toBe(4);
      const box = BREATH_PATTERNS[0]; // 4-4-4-4 = 16s
      expect(patternCycleSeconds(box)).toBe(16);

      const s0 = resolveBreathState(box, 0);
      expect(s0.phase.label).toBe("吸气");
      expect(s0.remainingSec).toBe(4);

      const s5 = resolveBreathState(box, 5);
      expect(s5.phase.label).toBe("屏息");
      expect(s5.remainingSec).toBe(3);

      const s16 = resolveBreathState(box, 16);
      expect(s16.phaseIndex).toBe(0);
    });
  });

  describe("应用目录与 Manifest 完整性", () => {
    it("sandbox 与 breathe 已正确注册", () => {
      expect(META_BY_ID.sandbox?.name).toBe("物理流沙沙盒");
      expect(META_BY_ID.breathe?.name).toBe("呼吸放松工坊");
      expect(MANIFEST_BY_ID.sandbox?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.breathe?.minimumOSVersion).toBe("1.0.0");
    });
  });
});
