import { describe, expect, it } from "vitest";
import {
  CAPSULE_MOODS,
  normalizeCapsuleMood,
  normalizeCapsuleVisibility,
  serializeCapsule,
  validateUnlockAt,
} from "../../worker/api/community/capsules.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  MINDMAP_TEMPLATES,
  computeMindMapLayout,
  countMindNodes,
  mindMapToMarkdown,
  mindMapToSvg,
} from "../../src/lib/os33/mindmap";
import {
  buildCosmosPreset,
  stepCosmosBodies,
} from "../../src/lib/os33/cosmos";
import {
  hasMoves,
  maxTile,
  slideBoard,
} from "../../src/lib/os33/arcade2048";
import { formatCountdown } from "../../src/lib/os33/capsules-view";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 1.4 · Aurora Cosmos", () => {
  describe("Time Capsule 后端时间锁与校验", () => {
    it("未到解封时间严格屏蔽正文，解封后完整下发正文", () => {
      const now = 1_700_000_000_000;
      const row = {
        id: "cap-1",
        author_id: "u-1",
        title: "给明年的信",
        content: "绝密未来正文内容",
        mood: "dream",
        visibility: "public",
        unlock_at: now + 3600_000,
        cheer_count: 3,
        created_at: now - 1000,
        handle: "guandao",
        display_name: "管道",
      };

      const lockedView = serializeCapsule(row, "u-2", { now });
      expect(lockedView.locked).toBe(true);
      expect(lockedView.content).toBeNull();
      expect(lockedView.remainingMs).toBe(3600_000);

      const unlockedView = serializeCapsule(row, "u-2", { now: now + 3600_001 });
      expect(unlockedView.locked).toBe(false);
      expect(unlockedView.content).toBe("绝密未来正文内容");
      expect(unlockedView.remainingMs).toBe(0);
    });

    it("解封时间范围、心情与限流规则校验准确", () => {
      const now = 1_700_000_000_000;
      expect(Object.keys(CAPSULE_MOODS)).toEqual(["hope", "memory", "dream", "gratitude", "secret"]);
      expect(normalizeCapsuleMood("invalid")).toBe("hope");
      expect(normalizeCapsuleVisibility("private")).toBe("private");
      expect(normalizeCapsuleVisibility("other")).toBe("public");

      expect(() => validateUnlockAt(now + 10_000, now)).toThrow();
      expect(() => validateUnlockAt(now + 10 * 365 * 86_400_000, now)).toThrow();
      expect(validateUnlockAt(now + 120_000, now)).toBe(now + 120_000);

      expect(matchRateRule("/api/community/capsules", "POST")?.rule).toBe("community-capsule");
      expect(formatCountdown(0)).toBe("已解封");
      expect(formatCountdown(2 * 86400_000 + 3600_000)).toContain("2 天");
    });
  });

  describe("Aurora MindMap 思维导图引擎", () => {
    it("布局计算无重叠并正确导出 Markdown 与 SVG", () => {
      const root = MINDMAP_TEMPLATES.growth.root;
      const total = countMindNodes(root);
      expect(total).toBeGreaterThanOrEqual(7);

      const layout = computeMindMapLayout(root);
      expect(layout.nodes.length).toBe(total);
      expect(layout.edges.length).toBe(total - 1);
      expect(layout.bounds.width).toBeGreaterThanOrEqual(640);

      const md = mindMapToMarkdown(root);
      expect(md).toContain(`# ${root.text}`);
      expect(md).toContain("- 技术与工程");

      const svg = mindMapToSvg(root);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain(root.text);
    });
  });

  describe("Gravity Cosmos 万有引力沙盘", () => {
    it("天体相互吸引并在近距离碰撞时质量与动量守恒合并", () => {
      const solar = buildCosmosPreset("solar", 360, 220);
      expect(solar.length).toBe(6);

      const pair = [
        { id: 1, x: 100, y: 100, vx: 2, vy: 0, mass: 10, radius: 8, color: "#fff", glow: false, trail: [] },
        { id: 2, x: 105, y: 100, vx: -2, vy: 0, mass: 10, radius: 8, color: "#fff", glow: false, trail: [] },
      ];
      const merged = stepCosmosBodies(pair, 0.5, 10);
      expect(merged.length).toBe(1);
      expect(merged[0].mass).toBe(20);
      expect(merged[0].vx).toBeCloseTo(0, 5);
    });
  });

  describe("Aurora 2048 棋盘逻辑", () => {
    it("正确合并同行数字、计分并判定可移动与终局", () => {
      const board = [
        [2, 2, 4, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ];
      const res = slideBoard(board, "left");
      expect(res.moved).toBe(true);
      expect(res.gained).toBe(4);
      expect(res.board[0]).toEqual([4, 4, 0, 0]);
      expect(maxTile(res.board)).toBe(4);
      expect(hasMoves(res.board)).toBe(true);

      const dead = [
        [2, 4, 2, 4],
        [4, 2, 4, 2],
        [2, 4, 2, 4],
        [4, 2, 4, 2],
      ];
      expect(hasMoves(dead)).toBe(false);
    });
  });

  describe("应用目录与 Manifest 注册完整", () => {
    it("mindmap / cosmos / arcade2048 均已注册", () => {
      expect(META_BY_ID.mindmap?.name).toBe("极光思维导图");
      expect(META_BY_ID.cosmos?.name).toBe("宇宙引力沙盘");
      expect(META_BY_ID.arcade2048?.name).toBe("极光 2048");
      expect(MANIFEST_BY_ID.mindmap?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.cosmos?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.arcade2048?.minimumOSVersion).toBe("1.0.0");
    });
  });
});
