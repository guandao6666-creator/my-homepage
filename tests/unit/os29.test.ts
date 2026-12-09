import { afterEach, describe, expect, it } from "vitest";
import {
  computeSpringOrigin,
  cycleMotionPreset,
  getMotionPreset,
  MOTION_PRESET_LABELS,
  MOTION_STORAGE_KEY,
  normalizeMotionPreset,
  setMotionPreset,
} from "../../src/lib/os29/aurora-motion";
import {
  cycleLiveWallpaper,
  getLiveWallpaper,
  LIVE_WALLPAPER_LABELS,
  LIVE_WALLPAPER_ORDER,
  LIVE_WALLPAPER_STORAGE_KEY,
  normalizeLiveWallpaper,
  setLiveWallpaper,
} from "../../src/lib/os29/live-wallpaper";
import { OS_SHORT_VERSION, OS_VERSION, RELEASE_NAME, RELEASE_NAME_ZH } from "../../src/lib/version";

function installMockStorage() {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
  (globalThis as unknown as { window?: typeof mockWindow }).window = mockWindow;
  return store;
}

describe("Guandao OS 2.9 · Aurora Motion (ColorOS 17 Click & Spring Engine)", () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it("exposes valid semver version metadata", () => {
    expect(OS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(OS_SHORT_VERSION).toMatch(/^\d+\.\d+$/);
    expect(RELEASE_NAME.length).toBeGreaterThan(0);
    expect(RELEASE_NAME_ZH.length).toBeGreaterThan(0);
  });

  it("normalizes, persists, and cycles motion presets cleanly", () => {
    const store = installMockStorage();
    expect(normalizeMotionPreset("unknown")).toBe("aurora");
    expect(normalizeMotionPreset("vivid")).toBe("vivid");
    expect(normalizeMotionPreset("minimal")).toBe("minimal");

    expect(getMotionPreset()).toBe("aurora");
    expect(setMotionPreset("vivid")).toBe("vivid");
    expect(store.get(MOTION_STORAGE_KEY)).toBe("vivid");
    expect(getMotionPreset()).toBe("vivid");

    expect(cycleMotionPreset()).toBe("minimal");
    expect(store.get(MOTION_STORAGE_KEY)).toBe("minimal");
    expect(cycleMotionPreset()).toBe("aurora");
    expect(store.get(MOTION_STORAGE_KEY)).toBe("aurora");

    expect(MOTION_PRESET_LABELS.aurora).toBe("极光标准");
    expect(MOTION_PRESET_LABELS.vivid).toBe("极光增强");
    expect(MOTION_PRESET_LABELS.minimal).toBe("精简动效");
  });

  it("computes clamped spring origin vectors from source points", () => {
    const winRect = { left: 400, top: 200, width: 600, height: 400 };
    const fallback = computeSpringOrigin(winRect, null);
    expect(fallback).toEqual({ dx: 0, dy: 26, originX: 50, originY: 54 });

    // Source near bottom-center dock
    const fromDock = computeSpringOrigin(winRect, { x: 700, y: 800 });
    expect(fromDock.dx).toBe(0);
    expect(fromDock.dy).toBeGreaterThan(0);
    expect(fromDock.dy).toBeLessThanOrEqual(220);
    expect(fromDock.originX).toBe(50);
    expect(fromDock.originY).toBe(85);

    // Extreme far source should be clamped smoothly
    const extreme = computeSpringOrigin(winRect, { x: -2000, y: -2000 });
    expect(extreme.dx).toBe(-240);
    expect(extreme.dy).toBe(-200);
    expect(extreme.originX).toBe(15);
    expect(extreme.originY).toBe(15);
  });

  it("normalizes, persists, and cycles live wallpaper presets cleanly", () => {
    const store = installMockStorage();
    expect(normalizeLiveWallpaper("unknown")).toBe("aurora");
    expect(normalizeLiveWallpaper("starfield")).toBe("starfield");
    expect(normalizeLiveWallpaper("off")).toBe("off");

    expect(getLiveWallpaper()).toBe("aurora");
    expect(setLiveWallpaper("mesh")).toBe("mesh");
    expect(store.get(LIVE_WALLPAPER_STORAGE_KEY)).toBe("mesh");
    expect(getLiveWallpaper()).toBe("mesh");

    expect(cycleLiveWallpaper()).toBe("starfield");
    expect(cycleLiveWallpaper()).toBe("waves");
    expect(cycleLiveWallpaper()).toBe("mist");
    expect(cycleLiveWallpaper()).toBe("off");
    expect(cycleLiveWallpaper()).toBe("aurora");

    for (const preset of LIVE_WALLPAPER_ORDER) {
      expect(LIVE_WALLPAPER_LABELS[preset].length).toBeGreaterThan(0);
    }
  });
});
