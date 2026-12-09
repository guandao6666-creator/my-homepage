import { describe, expect, it } from "vitest";
import {
  addKanbanCard,
  createDefaultKanbanStore,
  deleteKanbanCard,
  filterKanbanCards,
  moveKanbanCard,
  summarizeKanban,
} from "../../src/lib/os26/kanban";
import {
  computeScaledSize,
  FILTER_CSS,
  formatBytes,
  formatSavings,
  FRAME_STYLES,
  outputExtension,
} from "../../src/lib/os26/imglab";
import { OS_SHORT_VERSION, OS_VERSION, RELEASE_NAME, RELEASE_NAME_ZH } from "../../src/lib/version";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 2.6 · Registry", () => {
  it("keeps 2.6 apps registered in catalog and manifests", () => {
    expect(OS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(OS_SHORT_VERSION).toMatch(/^\d+\.\d+$/);
    expect(RELEASE_NAME.length).toBeGreaterThan(0);
    expect(RELEASE_NAME_ZH.length).toBeGreaterThan(0);
    expect(META_BY_ID.kanban?.version).toBe("2.6.0");
    expect(META_BY_ID.imglab?.version).toBe("2.6.0");
    expect(MANIFEST_BY_ID.kanban?.entry).toBe("os26/kanban");
    expect(MANIFEST_BY_ID.imglab?.entry).toBe("os26/imglab");
  });
});

describe("Guandao OS 2.6 · Kanban Studio", () => {
  it("supports creating, moving, filtering, summarizing, and deleting cards", () => {
    const store = createDefaultKanbanStore(1_700_000_000_000);
    expect(store.boards.length).toBeGreaterThanOrEqual(2);

    const card = addKanbanCard(store, {
      title: "发布 2.6.0 版本",
      note: "全量单测与部署",
      col: "todo",
      priority: "high",
      tag: "发布",
    });
    expect(card).not.toBeNull();
    expect(card?.col).toBe("todo");

    expect(moveKanbanCard(store, card!.id, "doing")).toBe(true);
    expect(moveKanbanCard(store, card!.id, "doing")).toBe(false);
    expect(moveKanbanCard(store, card!.id, "done")).toBe(true);

    const activeBoard = store.boards.find((b) => b.id === store.activeBoardId)!;
    const filtered = filterKanbanCards(activeBoard.cards, "发布", "high");
    expect(filtered.map((c) => c.id)).toContain(card!.id);
    expect(filterKanbanCards(activeBoard.cards, "发布", "low")).toHaveLength(0);

    const summary = summarizeKanban(store);
    expect(summary.total).toBe(activeBoard.cards.length);
    expect(summary.pct).toBeGreaterThan(0);

    expect(deleteKanbanCard(store, card!.id)).toBe(true);
    expect(deleteKanbanCard(store, card!.id)).toBe(false);
  });

  it("ignores empty card titles", () => {
    const store = createDefaultKanbanStore();
    expect(addKanbanCard(store, { title: "   " })).toBeNull();
  });
});

describe("Guandao OS 2.6 · Image Studio", () => {
  it("computes scaled sizes with and without aspect ratio lock", () => {
    expect(computeScaledSize(1920, 1080, 960, 1080, true, "w")).toEqual({ width: 960, height: 540 });
    expect(computeScaledSize(1920, 1080, 1920, 540, true, "h")).toEqual({ width: 960, height: 540 });
    expect(computeScaledSize(1920, 1080, 800, 800, false, "w")).toEqual({ width: 800, height: 800 });
    expect(computeScaledSize(100, 100, 99999, 5, false, "w")).toEqual({ width: 4096, height: 16 });
  });

  it("formats byte sizes, savings, extensions, filters and frames", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(1024 * 1024 * 2.5)).toBe("2.50 MB");

    expect(formatSavings(1000, 400)).toBe("减少 60%");
    expect(formatSavings(1000, 1250)).toBe("增加 25%");
    expect(formatSavings(0, 100)).toBe("—");

    expect(outputExtension("image/webp")).toBe("webp");
    expect(outputExtension("image/png")).toBe("png");
    expect(outputExtension("image/jpeg")).toBe("jpg");

    expect(Object.keys(FILTER_CSS)).toContain("vintage");
    expect(Object.keys(FRAME_STYLES)).toContain("aurora");
  });
});
