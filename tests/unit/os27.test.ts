import { describe, expect, it } from "vitest";
import {
  addBudgetTx,
  createDefaultBudgetStore,
  deleteBudgetTx,
  exportBudgetCsv,
  formatMoney,
  summarizeMonth,
} from "../../src/lib/os27/budget";
import {
  addBookmark,
  createDefaultBookmarkStore,
  extractDomain,
  filterBookmarks,
  normalizeBookmarkUrl,
} from "../../src/lib/os27/bookmarks";
import {
  buildStandaloneDeckHtml,
  extractSlideTitle,
  splitSlides,
} from "../../src/lib/os27/slides";
import { OS_SHORT_VERSION, OS_VERSION, RELEASE_NAME, RELEASE_NAME_ZH } from "../../src/lib/version";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("Guandao OS 2.7 · Registry", () => {
  it("keeps 2.7 apps registered in catalog and manifests", () => {
    expect(OS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(OS_SHORT_VERSION).toMatch(/^\d+\.\d+$/);
    expect(RELEASE_NAME.length).toBeGreaterThan(0);
    expect(RELEASE_NAME_ZH.length).toBeGreaterThan(0);
    expect(META_BY_ID.budget?.version).toBe("2.7.0");
    expect(META_BY_ID.bookmarks?.version).toBe("2.7.0");
    expect(META_BY_ID.slides?.version).toBe("2.7.0");
    expect(MANIFEST_BY_ID.budget?.entry).toBe("os27/budget");
    expect(MANIFEST_BY_ID.bookmarks?.entry).toBe("os27/bookmarks");
    expect(MANIFEST_BY_ID.slides?.entry).toBe("os27/slides");
  });
});

describe("Guandao OS 2.7 · Budget Studio", () => {
  it("tracks expenses, income, monthly summary, over-budget flag, CSV export and deletion", () => {
    const store = createDefaultBudgetStore(1_700_000_000_000, "2026-12-07");
    store.monthlyBudget = 500;

    expect(addBudgetTx(store, { kind: "expense", amount: 0, category: "餐饮" })).toBeNull();
    const tx = addBudgetTx(store, {
      kind: "expense",
      amount: 450.5,
      category: "数码",
      date: "2026-12-07",
      note: "机械键盘",
    });
    expect(tx).not.toBeNull();

    const sum = summarizeMonth(store, "2026-12");
    expect(sum.expense).toBe(548);
    expect(sum.income).toBe(1200);
    expect(sum.balance).toBe(652);
    expect(sum.overBudget).toBe(true);
    expect(sum.byCategory[0]?.category).toBe("数码");

    const csv = exportBudgetCsv(store.items);
    expect(csv).toContain("机械键盘");
    expect(formatMoney(-12.5)).toBe("-¥12.50");

    expect(deleteBudgetTx(store, tx!.id)).toBe(true);
    expect(deleteBudgetTx(store, tx!.id)).toBe(false);
  });
});

describe("Guandao OS 2.7 · Bookmark Dock", () => {
  it("normalizes safe URLs, rejects javascript: URLs, and filters/sorts pinned items", () => {
    expect(normalizeBookmarkUrl("example.com/docs")).toBe("https://example.com/docs");
    expect(normalizeBookmarkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeBookmarkUrl("data:text/html,hi")).toBeNull();
    expect(extractDomain("https://www.github.com/guandao")).toBe("github.com");

    const store = createDefaultBookmarkStore(1_700_000_000_000);
    expect(addBookmark(store, { title: "Bad", url: "javascript:void(0)" })).toBeNull();
    const added = addBookmark(store, {
      title: "Cloudflare Workers",
      url: "workers.cloudflare.com",
      group: "云端",
      desc: "边缘运行平台",
    });
    expect(added?.url).toBe("https://workers.cloudflare.com/");

    const filtered = filterBookmarks(store.items, "云端", "边缘");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.id).toBe(added?.id);
  });
});

describe("Guandao OS 2.7 · Slide Deck Studio", () => {
  it("splits slides, extracts titles, and builds XSS-safe standalone HTML decks", () => {
    const md = "# 第一页标题\n\n内容\n\n---\n\n## 第二页\n\n<script>alert(1)</script>";
    const slides = splitSlides(md);
    expect(slides).toHaveLength(2);
    expect(extractSlideTitle(slides[0], 0)).toBe("第一页标题");
    expect(extractSlideTitle(slides[1], 1)).toBe("第二页");

    const html = buildStandaloneDeckHtml(md, "aurora");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("第一页标题");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
