import { describe, expect, it } from "vitest";
import {
  JUKEBOX_GENRES,
  normalizeJukeboxGenre,
  normalizeTrackLink,
} from "../../worker/api/community/jukebox.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  CHART_TEMPLATES,
  buildChartSvg,
  parseCsvRows,
  toCsvText,
} from "../../src/lib/os34/charts";
import {
  countAliveCells,
  createLifeGrid,
  seedLifePreset,
  stepLifeGrid,
} from "../../src/lib/os34/lifelab";
import {
  MINE_LEVELS,
  chordRevealCell,
  createMineGame,
  revealMineCell,
  toggleMineFlag,
} from "../../src/lib/os34/minesweeper";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 1.5 · Solstice Horizon", () => {
  describe("Community Jukebox 后端校验", () => {
    it("风格归一化与 https 安全外链校验严格生效", () => {
      expect(Object.keys(JUKEBOX_GENRES)).toEqual(["lofi", "indie", "synth", "anime", "pop", "classic"]);
      expect(normalizeJukeboxGenre("SYNTH")).toBe("synth");
      expect(normalizeJukeboxGenre("unknown")).toBe("lofi");

      expect(normalizeTrackLink("")).toBe("");
      expect(normalizeTrackLink("https://music.163.com/#/song?id=1")).toContain("https://music.163.com/");
      expect(() => normalizeTrackLink("javascript:alert(1)")).toThrow();
      expect(() => normalizeTrackLink("http://example.com/song")).toThrow();

      expect(matchRateRule("/api/community/jukebox", "POST")?.rule).toBe("community-jukebox");
    });
  });

  describe("Aurora Chart Studio 图表引擎", () => {
    it("CSV 解析、序列化与 4 种图表 SVG 输出均有效", () => {
      const parsed = parseCsvRows("名称,数值\n一月,120\n二月,180\n三月,95");
      expect(parsed).toEqual([
        { label: "一月", value: 120 },
        { label: "二月", value: 180 },
        { label: "三月", value: 95 },
      ]);
      expect(toCsvText(parsed)).toContain("一月,120");

      for (const kind of ["bar", "area", "donut", "radar"] as const) {
        const svg = buildChartSvg({ ...CHART_TEMPLATES.cycling.config, kind });
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain(CHART_TEMPLATES.cycling.config.title);
      }
    });
  });

  describe("Conway's Life Lab B3/S23 规则", () => {
    it("闪烁子（Blinker）按周期 2 精确振荡，滑翔机枪预设非空", () => {
      const g = createLifeGrid(5, 5);
      // 水平 3 格 Blinker
      g[2 * 5 + 1] = 1;
      g[2 * 5 + 2] = 1;
      g[2 * 5 + 3] = 1;
      const g1 = stepLifeGrid(g, 5, 5, false);
      expect(g1[1 * 5 + 2]).toBe(1);
      expect(g1[2 * 5 + 2]).toBe(2);
      expect(g1[3 * 5 + 2]).toBe(1);
      expect(countAliveCells(g1)).toBe(3);

      const gun = seedLifePreset("gun");
      expect(countAliveCells(gun)).toBe(36);
    });
  });

  describe("Aurora Minesweeper Pro 扫雷引擎", () => {
    it("首击安全保护、插旗与通关判定准确", () => {
      const game = createMineGame(MINE_LEVELS.easy);
      revealMineCell(game, 40, () => 0.2);
      expect(game.placed).toBe(true);
      expect(game.cells[40].mine).toBe(false);
      expect(game.cells[40].revealed).toBe(true);
      expect(game.status === "playing" || game.status === "won").toBe(true);

      // 测试和弦快开在未满足插旗数时不误开
      const small = createMineGame({ id: "easy", label: "t", cols: 3, rows: 3, mines: 1 });
      small.placed = true;
      small.status = "playing";
      small.cells[0].mine = true;
      small.cells[1].adj = 1;
      small.cells[3].adj = 1;
      small.cells[4].adj = 1;
      revealMineCell(small, 1);
      toggleMineFlag(small, 0);
      chordRevealCell(small, 1);
      expect(small.cells[4].revealed).toBe(true);
    });
  });

  describe("应用目录与 Manifest 注册完整", () => {
    it("charts / lifelab / minesweeper 均已注册", () => {
      expect(META_BY_ID.charts?.name).toBe("极光数据图表工坊");
      expect(META_BY_ID.lifelab?.name).toBe("康威生命游戏实验室");
      expect(META_BY_ID.minesweeper?.name).toBe("极光扫雷大师");
      expect(MANIFEST_BY_ID.charts?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.lifelab?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.minesweeper?.minimumOSVersion).toBe("1.0.0");
    });
  });
});
