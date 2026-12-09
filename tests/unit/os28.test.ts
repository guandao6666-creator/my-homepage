import { describe, expect, it } from "vitest";
import {
  clampProgressPct,
  computeIslandBox,
  formatCountdown,
  resolveIslandMode,
} from "../../src/lib/os28/island";
import { OS_SHORT_VERSION, OS_VERSION, RELEASE_NAME, RELEASE_NAME_ZH } from "../../src/lib/version";

describe("Guandao OS 2.8 · Liquid Glass & Dynamic Island", () => {
  it("exposes valid semver version metadata", () => {
    expect(OS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(OS_SHORT_VERSION).toMatch(/^\d+\.\d+$/);
    expect(RELEASE_NAME.length).toBeGreaterThan(0);
    expect(RELEASE_NAME_ZH.length).toBeGreaterThan(0);
  });

  it("resolves Dynamic Island priority states in strict order (alert > focus > music > zen > idle)", () => {
    expect(
      resolveIslandMode({ hasAlert: true, focusRunning: true, musicPlaying: true, zenActive: true }),
    ).toBe("alert");
    expect(
      resolveIslandMode({ hasAlert: false, focusRunning: true, musicPlaying: true, zenActive: true }),
    ).toBe("focus");
    expect(
      resolveIslandMode({ hasAlert: false, focusRunning: false, musicPlaying: true, zenActive: true }),
    ).toBe("music");
    expect(
      resolveIslandMode({ hasAlert: false, focusRunning: false, musicPlaying: false, zenActive: true }),
    ).toBe("zen");
    expect(
      resolveIslandMode({ hasAlert: false, focusRunning: false, musicPlaying: false, zenActive: false }),
    ).toBe("idle");
  });

  it("computes smooth FLIP bounding boxes safely on both desktop and mobile viewports", () => {
    const mobileCompact = computeIslandBox({
      expanded: false,
      shell: "mobile",
      viewportW: 360,
      compactScrollW: 300, // 即使文字很长，也绝不超过左右顶栏按钮安全边界 (360 - 140 = 220)
      compactH: 30,
      panelH: 230,
    });
    expect(mobileCompact.width).toBe(220);
    expect(mobileCompact.height).toBe(30);

    const mobileExpanded = computeIslandBox({
      expanded: true,
      shell: "mobile",
      viewportW: 360,
      compactScrollW: 130,
      compactH: 30,
      panelH: 236,
    });
    expect(mobileExpanded.width).toBe(336);
    expect(mobileExpanded.height).toBe(236);

    const desktopExpanded = computeIslandBox({
      expanded: true,
      shell: "desktop",
      viewportW: 1440,
      compactScrollW: 130,
      compactH: 28,
      panelH: 242,
    });
    expect(desktopExpanded.width).toBe(356);
    expect(desktopExpanded.height).toBe(242);
  });

  it("formats countdown timers and clamps progress percentages safely", () => {
    expect(formatCountdown(1500)).toBe("25:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-10)).toBe("00:00");

    expect(clampProgressPct(750, 1500)).toBe(50);
    expect(clampProgressPct(2000, 1500)).toBe(100);
    expect(clampProgressPct(-50, 1500)).toBe(0);
    expect(clampProgressPct(10, 0)).toBe(0);
  });
});
