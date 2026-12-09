import { describe, expect, it } from "vitest";
import { EXPORT_FORMAT, OS_SHORT_VERSION, OS_VERSION, RELEASE_NAME, RELEASE_NAME_ZH } from "../../src/lib/version";
import { WORKER_VERSION, RELEASE_NAME as WORKER_RELEASE_NAME } from "../../worker/api/version.js";
import { matchRateRule, publicRateLimitRules } from "../../worker/api/ratelimit.js";
import { loadBudgetStore } from "../../src/lib/os27/budget";

describe("Guandao OS 1.0.0 · Release 1.0 Audit & Regression", () => {
  it("keeps frontend and worker version metadata strictly synchronized at 1.0.0", () => {
    expect(OS_VERSION).toBe("1.0.0");
    expect(WORKER_VERSION).toBe(OS_VERSION);
    expect(OS_SHORT_VERSION).toBe("1.0");
    expect(EXPORT_FORMAT).toBe("guandao-os/1.0");
    expect(RELEASE_NAME).toBe("Lumina 1.0");
    expect(WORKER_RELEASE_NAME).toBe(RELEASE_NAME);
    expect(RELEASE_NAME_ZH).toBe("正式版 1.0");
  });

  it("matches /api/backups/:id/restore/preview to restore-run and has unique rule ids", () => {
    const matched = matchRateRule("/api/backups/bk-123/restore/preview", "POST");
    expect(matched?.rule).toBe("restore-run");

    const restore = matchRateRule("/api/backups/bk-123/restore", "POST");
    expect(restore?.rule).toBe("backup-restore");

    const { rules } = publicRateLimitRules();
    const ids = rules.map((r: { id: string }) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("preserves explicit monthlyBudget = 0 in Budget Studio instead of resetting to 2500", () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      store.set(
        "guandao.os27.budget.v1",
        JSON.stringify({ monthlyBudget: 0, items: [] }),
      );
      const loaded = loadBudgetStore();
      expect(loaded.monthlyBudget).toBe(0);
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        Object.defineProperty(globalThis, "localStorage", {
          configurable: true,
          value: prevStorage,
        });
      }
    }
  });
});
