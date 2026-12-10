import { describe, expect, it } from "vitest";
import {
  analyzeLoudness,
  applyFade,
  computeWaveformPeaks,
  encodeWavPcm16,
  generateDemoAudio,
  normalizePeak,
  reverseChannels,
  sliceChannels,
} from "../../src/lib/os38/audio-engine";
import { explainSqlPlan, InMemorySqlDb, SQL_PRESET_DBS } from "../../src/lib/os38/sql-engine";
import {
  binomialPmf,
  compileMathExpr,
  findRoots,
  matrixDeterminant,
  matrixInverse,
  matrixMultiply,
  matrixRref,
  normalCdf,
  normalPdf,
  numericalDerivative,
  parseMatrixText,
  poissonPmf,
  simpsonIntegral,
  solveLinearSystem,
} from "../../src/lib/os38/math-engine";
import {
  ANSI_KEY_ROWS,
  computePollingRate,
  computeRefreshRate,
  detectDoubleClickFault,
} from "../../src/lib/os38/hwtest-engine";
import { buildCollectionMarkdown } from "../../src/lib/os38/collections-view";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";
import {
  normalizeCollectionCategory,
  sanitizeHttpsUrl,
} from "../../worker/api/community/collections.js";

describe("Guandao OS 1.9 Equinox Forge — Audio DSP & WAV Compiler", () => {
  it("slices, fades, normalizes, reverses, analyzes loudness and encodes valid RIFF PCM-16 WAV", () => {
    const demo = generateDemoAudio(8000);
    expect(demo.channels.length).toBe(2);
    expect(demo.channels[0].length).toBe(Math.floor(8000 * 3.2));

    const cut = sliceChannels(demo.channels, 8000, 0.5, 1.5);
    expect(cut[0].length).toBe(8000);

    const faded = applyFade(cut, 8000, 0.1, 0.1);
    expect(Math.abs(faded[0][0])).toBe(0);
    expect(Math.abs(faded[0][faded[0].length - 1])).toBe(0);

    const norm = normalizePeak(faded, -1.0);
    const loud = analyzeLoudness(norm);
    expect(loud.peakDbfs).toBeCloseTo(-1.0, 0);
    expect(loud.clippingSamples).toBe(0);

    const rev = reverseChannels([new Float32Array([0.1, 0.2, 0.3])]);
    expect(rev[0][0]).toBeCloseTo(0.3, 6);
    expect(rev[0][2]).toBeCloseTo(0.1, 6);

    const peaks = computeWaveformPeaks(norm[0], 64);
    expect(peaks.length).toBe(64);

    const wav = encodeWavPcm16(norm, 8000);
    const header = new TextDecoder("ascii").decode(wav.slice(0, 12));
    expect(header).toBe("RIFF" + header.slice(4, 8) + "WAVE");
    expect(new TextDecoder("ascii").decode(wav.slice(36, 40))).toBe("data");
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(8000); // SampleRate
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(wav.length).toBe(44 + 8000 * 2 * 2);
  });
});

describe("Guandao OS 1.9 Equinox Forge — In-Memory Relational SQL Engine", () => {
  it("executes INNER/LEFT JOIN, GROUP BY, HAVING, ORDER BY, LIMIT and DDL/DML", () => {
    const db = new InMemorySqlDb();
    for (const t of SQL_PRESET_DBS[0].tables) db.loadTable(t.name, t.columns, t.rows);

    const gmv = db.execute(SQL_PRESET_DBS[0].queries[0].sql);
    expect(gmv.kind).toBe("rows");
    expect(gmv.rows[0].city).toBe("深圳");
    expect(gmv.rows[0].gmv).toBe(1467);

    const noOrders = db.execute(SQL_PRESET_DBS[0].queries[1].sql);
    expect(noOrders.rows.length).toBe(1);
    expect(noOrders.rows[0].name).toBe("许诺");

    const catRev = db.execute(SQL_PRESET_DBS[0].queries[2].sql);
    expect(catRev.rows.every((r) => Number(r.total) > 300)).toBe(true);

    // DDL & DML roundtrip
    db.execute("CREATE TABLE notes_tmp (id INTEGER, label TEXT, score REAL);");
    db.execute("INSERT INTO notes_tmp (id, label, score) VALUES (1, 'alpha', 90), (2, 'beta', 80);");
    db.execute("UPDATE notes_tmp SET score = score + 5 WHERE id = 2;");
    const res = db.execute("SELECT UPPER(label) AS lbl, score FROM notes_tmp ORDER BY score DESC;");
    expect(res.rows).toEqual([
      { lbl: "ALPHA", score: 90 },
      { lbl: "BETA", score: 85 },
    ]);
    db.execute("DELETE FROM notes_tmp WHERE id = 1;");
    expect(db.execute("SELECT COUNT(*) AS c FROM notes_tmp;").rows[0].c).toBe(1);

    expect(explainSqlPlan(SQL_PRESET_DBS[0].queries[0].sql).length).toBeGreaterThanOrEqual(4);
  });
});

describe("Guandao OS 1.9 Equinox Forge — Higher Math, Matrix & Probability Engine", () => {
  it("evaluates math expressions with implicit multiplication, derivatives, Simpson integral and roots", () => {
    const fn = compileMathExpr("2x^2 - 8");
    expect(fn(3)).toBe(10);
    expect(numericalDerivative(fn, 3)).toBeCloseTo(12, 6);
    // ∫[0, 3] (2x^2 - 8) dx = [2/3 x^3 - 8x]_0^3 = 18 - 24 = -6
    expect(simpsonIntegral(fn, 0, 3)).toBeCloseTo(-6, 5);
    const roots = findRoots(fn, -5, 5);
    expect(roots.length).toBe(2);
    expect(roots[0]).toBeCloseTo(-2, 4);
    expect(roots[1]).toBeCloseTo(2, 4);

    // ∫[0, pi] sin(x) dx = 2
    expect(simpsonIntegral(compileMathExpr("sin(x)"), 0, Math.PI)).toBeCloseTo(2, 5);
  });

  it("computes matrix determinant, inverse, RREF/rank, product, linear system & probabilities", () => {
    const A = parseMatrixText("2 1 -1\n-3 -1 2\n-2 1 2");
    expect(matrixDeterminant(A)).toBeCloseTo(-1, 6);
    const inv = matrixInverse(A)!;
    const prod = matrixMultiply(A, inv);
    expect(prod[0][0]).toBeCloseTo(1, 6);
    expect(prod[0][1]).toBeCloseTo(0, 6);
    expect(matrixRref(A).rank).toBe(3);

    const sol = solveLinearSystem(A, [8, -11, -3])!;
    expect(sol[0]).toBeCloseTo(2, 5);
    expect(sol[1]).toBeCloseTo(3, 5);
    expect(sol[2]).toBeCloseTo(-1, 5);

    expect(normalCdf(0, 0, 1)).toBeCloseTo(0.5, 5);
    expect(normalCdf(1.96, 0, 1)).toBeCloseTo(0.975, 3);
    expect(normalPdf(0, 0, 1)).toBeCloseTo(0.39894, 4);
    expect(binomialPmf(2, 4, 0.5)).toBeCloseTo(0.375, 6);
    expect(poissonPmf(0, 2)).toBeCloseTo(Math.exp(-2), 6);
  });
});

describe("Guandao OS 1.9 Equinox Forge — Hardware Diagnostics & Community Collections", () => {
  it("computes mouse polling rate, double-click faults and display refresh rate", () => {
    // 1000Hz mouse = 1ms intervals
    const ts = Array.from({ length: 50 }, (_, i) => i * 1.0);
    const poll = computePollingRate(ts);
    expect(poll.avgHz).toBe(1000);
    expect(poll.medianMs).toBe(1);

    const dc = detectDoubleClickFault([100, 145, 500, 820, 860], 80);
    expect(dc.faultCount).toBe(2);
    expect(dc.healthy).toBe(false);
    expect(dc.minIntervalMs).toBe(40);

    // 120Hz display = 8.333ms intervals + 1 dropped frame (25ms)
    const frames = [0, 8.33, 16.66, 25, 33.33, 58.33, 66.66];
    const disp = computeRefreshRate(frames);
    expect(disp.hz).toBeGreaterThanOrEqual(118);
    expect(disp.hz).toBeLessThanOrEqual(122);
    expect(disp.droppedFrames).toBe(1);
    expect(ANSI_KEY_ROWS.flat().length).toBeGreaterThan(60);
  });

  it("sanitizes collection URLs, builds Markdown checklists and formats notification copy", () => {
    expect(normalizeCollectionCategory("TOOLS")).toBe("tools");
    expect(normalizeCollectionCategory("nope")).toBe("dev");
    expect(sanitizeHttpsUrl("https://guandao.xin/blog")).toBe("https://guandao.xin/blog");
    expect(sanitizeHttpsUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpsUrl("http://insecure.example.com")).toBe("");

    const md = buildCollectionMarkdown(
      {
        id: "c1",
        title: "独立开发者免费工具箱",
        category: "tools",
        categoryEmoji: "🛠️",
        categoryLabel: "效率工具",
        description: "精选零成本上线工具",
        allowContribute: true,
        itemCount: 1,
        starCount: 12,
        starredByMe: false,
        isOwn: true,
        createdAt: 1,
        updatedAt: 2,
        author: { id: "u1", handle: "gd", displayName: "管道", avatarUrl: null },
      },
      [
        {
          id: "i1",
          collectionId: "c1",
          title: "Cloudflare Workers",
          url: "https://workers.cloudflare.com/",
          note: "边缘无服务器部署",
          sortOrder: 0,
          isOwn: true,
          createdAt: 1,
          author: { id: "u1", handle: "gd", displayName: "管道", avatarUrl: null },
        },
      ],
      new Set(["i1"]),
    );
    expect(md).toContain("- [x] [Cloudflare Workers](https://workers.cloudflare.com/)");

    const baseNotif = {
      id: "n1",
      actor: { id: "u2", displayName: "星河", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: { title: "独立开发者免费工具箱", excerpt: "Astro" },
      read: false,
      createdAt: 1,
    };
    expect(notificationTitle({ ...baseNotif, type: "collection_starred" })).toContain("收藏");
    expect(notificationBody({ ...baseNotif, type: "collection_contributed" })).toContain("Astro");
  });
});
