/**
 * Guandao OS 1.9 · 极光高等数学、矩阵与函数绘图工坊（Aurora Math & Plotter Lab）
 *
 * 100% 纯 DOM API + HiDPI Canvas 2D 构建，零 eval、零外部依赖、零 HTML/URL 安全汇：
 * - Tab 1：多函数 2D 交互式坐标系（拖拽平移 / 滚轮缩放 / 悬停读数 / 导数叠加 / 辛普森定积分阴影 / 自动寻根 / 导出 PNG）
 * - Tab 2：矩阵与线性代数实验室（行列式 det、秩 rank、迹 tr、转置、逆矩阵 A⁻¹、RREF 行最简形、A×B 乘法、Ax=b 求解）
 * - Tab 3：概率分布计算器（正态分布 PDF/CDF 与 Z 分数、二项分布、泊松分布 + 曲线绘制 + 一键存 Notes）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  binomialPmf,
  compileMathExpr,
  findRoots,
  formatMatrix,
  matrixDeterminant,
  matrixInverse,
  matrixMultiply,
  matrixRref,
  matrixTrace,
  matrixTranspose,
  normalCdf,
  normalPdf,
  numericalDerivative,
  parseMatrixText,
  poissonPmf,
  simpsonIntegral,
  solveLinearSystem,
} from "./math-engine";

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

const COLORS = ["#38bdf8", "#f43f5e", "#10b981", "#f59e0b", "#a855f7"];

export function renderMathLabStudio(): string {
  return `<div data-mathlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initMathLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-mathlab-root]");
  if (!root) return;
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  type MathTab = "plot" | "matrix" | "prob";
  let activeTab: MathTab = "plot";

  // Plot state
  const exprs = [
    { expr: "sin(x) * exp(-0.12*x)", enabled: true, color: COLORS[0] },
    { expr: "0.18*x^3 - 1.2*x", enabled: true, color: COLORS[1] },
    { expr: "cos(2x)", enabled: false, color: COLORS[2] },
  ];
  let xMin = -8;
  let xMax = 8;
  let yMin = -5;
  let yMax = 5;
  let showDeriv = false;
  let intA = 0;
  let intB = 3.1416;
  let hoverPt: { x: number; y: number } | null = null;

  // Matrix state
  let matAText = "2 1 -1\n-3 -1 2\n-2 1 2";
  let matBText = "8\n-11\n-3";

  // Prob state
  let mu = 0;
  let sigma = 1;
  let xVal = 1.96;
  let binN = 20;
  let binP = 0.3;
  let binK = 6;
  let poisLam = 4.5;
  let poisK = 4;

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const tabBar = h("div");
  tabBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  const tabBtns = new Map<MathTab, HTMLButtonElement>();
  for (const t of [
    { id: "plot" as MathTab, label: "📈 函数绘图与微积分" },
    { id: "matrix" as MathTab, label: "🔢 矩阵与线性代数" },
    { id: "prob" as MathTab, label: "🎲 概率分布计算" },
  ]) {
    const b = h("button", { type: "button" }, t.label);
    b.style.cssText =
      "padding:5px 12px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;cursor:pointer;";
    b.addEventListener("click", () => {
      activeTab = t.id;
      render();
    });
    tabBtns.set(t.id, b);
    tabBar.append(b);
  }

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;";
  shell.append(tabBar, body);
  root.append(shell);

  const btnCss =
    "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const inputCss =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.34);color:inherit;font:12.5px ui-monospace,monospace;";

  function renderPlotTab() {
    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:270px 1fr;gap:10px;flex:1;min-height:380px;";

    const side = h("div");
    side.style.cssText =
      "display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);overflow:auto;";
    side.append(h("strong", undefined, "f(x) 函数表达式"));

    exprs.forEach((item, idx) => {
      const row = h("div");
      row.style.cssText = "display:flex;gap:5px;align-items:center;";
      const cb = h("input", { type: "checkbox" });
      cb.checked = item.enabled;
      cb.addEventListener("change", () => {
        item.enabled = cb.checked;
        drawPlot();
      });
      const dot = h("span");
      dot.style.cssText = `width:10px;height:10px;border-radius:999px;background:${item.color};flex-shrink:0;`;
      const inp = h("input", { type: "text", value: item.expr, placeholder: `f${idx + 1}(x)` });
      inp.style.cssText = `${inputCss}flex:1;min-width:0;`;
      inp.addEventListener("input", () => {
        item.expr = inp.value;
        drawPlot();
      });
      row.append(cb, dot, inp);
      side.append(row);
    });

    const derivRow = h("label");
    derivRow.style.cssText = "display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;";
    const dCb = h("input", { type: "checkbox" });
    dCb.checked = showDeriv;
    dCb.addEventListener("change", () => {
      showDeriv = dCb.checked;
      drawPlot();
    });
    derivRow.append(dCb, h("span", undefined, "叠加 f₁'(x) 数值导数虚线"));

    const intRow = h("div");
    intRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;";
    const aIn = h("input", { type: "number", step: "0.5", value: String(intA) });
    aIn.style.cssText = inputCss;
    const bIn = h("input", { type: "number", step: "0.5", value: String(intB) });
    bIn.style.cssText = inputCss;
    aIn.addEventListener("change", () => {
      intA = Number(aIn.value) || 0;
      drawPlot();
    });
    bIn.addEventListener("change", () => {
      intB = Number(bIn.value) || 0;
      drawPlot();
    });
    intRow.append(aIn, bIn);

    const calcCard = h("div");
    calcCard.style.cssText =
      "padding:8px 10px;border-radius:10px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.3);font-size:11.5px;line-height:1.6;white-space:pre-wrap;font-family:ui-monospace,monospace;";

    const actRow = h("div");
    actRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const resetBtn = h("button", { type: "button" }, "↺ 重置视野");
    resetBtn.style.cssText = btnCss;
    resetBtn.addEventListener("click", () => {
      xMin = -8;
      xMax = 8;
      yMin = -5;
      yMax = 5;
      drawPlot();
    });
    const pngBtn = h("button", { type: "button" }, "📷 导出 PNG");
    pngBtn.style.cssText = btnCss;
    actRow.append(resetBtn, pngBtn);

    side.append(derivRow, h("span", undefined, "f₁ 定积分区间 [a, b]："), intRow, calcCard, actRow);

    const canvasWrap = h("div");
    canvasWrap.style.cssText =
      "border-radius:12px;overflow:hidden;border:1px solid rgba(148,163,184,.24);background:#0b1220;display:flex;flex-direction:column;";
    const canvas = h("canvas");
    canvas.style.cssText = "width:100%;height:100%;min-height:380px;display:block;cursor:grab;";
    canvasWrap.append(canvas);

    let dragStart: { cx: number; cy: number; xMin: number; xMax: number; yMin: number; yMax: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      dragStart = { cx: e.clientX, cy: e.clientY, xMin, xMax, yMin, yMax };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      if (dragStart) {
        const dx = ((e.clientX - dragStart.cx) / Math.max(1, rect.width)) * (dragStart.xMax - dragStart.xMin);
        const dy = ((e.clientY - dragStart.cy) / Math.max(1, rect.height)) * (dragStart.yMax - dragStart.yMin);
        xMin = dragStart.xMin - dx;
        xMax = dragStart.xMax - dx;
        yMin = dragStart.yMin + dy;
        yMax = dragStart.yMax + dy;
      } else {
        const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
        const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
        hoverPt = { x: xMin + rx * (xMax - xMin), y: yMax - ry * (yMax - yMin) };
      }
      drawPlot();
    });
    canvas.addEventListener("pointerup", () => {
      dragStart = null;
    });
    canvas.addEventListener("pointerleave", () => {
      hoverPt = null;
      drawPlot();
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.15 : 0.87;
        const cx = (xMin + xMax) / 2;
        const cy = (yMin + yMax) / 2;
        const hw = ((xMax - xMin) / 2) * factor;
        const hh = ((yMax - yMin) / 2) * factor;
        xMin = cx - hw;
        xMax = cx + hw;
        yMin = cy - hh;
        yMax = cy + hh;
        drawPlot();
      },
      { passive: false },
    );

    pngBtn.addEventListener("click", () => {
      canvas.toBlob((blob) => {
        if (!blob) return;
        downloadBlob(`mathlab-plot-${Date.now()}.png`, blob);
        toast("已导出高清函数图 PNG");
      }, "image/png");
    });

    function drawPlot() {
      const W = 640;
      const H = 400;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      const g = canvas.getContext("2d");
      if (!g) return;
      g.scale(dpr, dpr);
      g.fillStyle = "#0b1220";
      g.fillRect(0, 0, W, H);

      const toPx = (x: number) => ((x - xMin) / (xMax - xMin)) * W;
      const toPy = (y: number) => ((yMax - y) / (yMax - yMin)) * H;

      // Grid
      const rawStep = (xMax - xMin) / 10;
      const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
      const step = rawStep / mag > 5 ? 5 * mag : rawStep / mag > 2 ? 2 * mag : mag;
      g.strokeStyle = "rgba(148,163,184,0.14)";
      g.fillStyle = "#64748b";
      g.font = "10px ui-monospace,monospace";
      for (let x = Math.ceil(xMin / step) * step; x <= xMax; x += step) {
        const px = toPx(x);
        g.beginPath();
        g.moveTo(px, 0);
        g.lineTo(px, H);
        g.stroke();
        g.fillText(Number(x.toFixed(2)).toString(), px + 2, Math.min(H - 6, Math.max(12, toPy(0) + 12)));
      }
      for (let y = Math.ceil(yMin / step) * step; y <= yMax; y += step) {
        const py = toPy(y);
        g.beginPath();
        g.moveTo(0, py);
        g.lineTo(W, py);
        g.stroke();
        if (Math.abs(y) > step * 0.2) {
          g.fillText(Number(y.toFixed(2)).toString(), Math.min(W - 30, Math.max(4, toPx(0) + 4)), py - 2);
        }
      }

      // Axes
      g.strokeStyle = "rgba(226,232,240,0.45)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(0, toPy(0));
      g.lineTo(W, toPy(0));
      g.moveTo(toPx(0), 0);
      g.lineTo(toPx(0), H);
      g.stroke();
      g.lineWidth = 1;

      // Compile & plot each enabled function
      let primaryFn: ((x: number) => number) | null = null;
      let errMsg = "";
      exprs.forEach((item, idx) => {
        if (!item.enabled || !item.expr.trim()) return;
        try {
          const fn = compileMathExpr(item.expr);
          if (idx === 0) primaryFn = fn;

          // Integral shading for f1
          if (idx === 0 && intA !== intB) {
            const lo = Math.min(intA, intB);
            const hi = Math.max(intA, intB);
            g.fillStyle = "rgba(56,189,248,0.18)";
            g.beginPath();
            g.moveTo(toPx(lo), toPy(0));
            const steps = 120;
            for (let s = 0; s <= steps; s++) {
              const xv = lo + ((hi - lo) * s) / steps;
              const yv = fn(xv);
              if (Number.isFinite(yv)) g.lineTo(toPx(xv), toPy(yv));
            }
            g.lineTo(toPx(hi), toPy(0));
            g.closePath();
            g.fill();
          }

          g.strokeStyle = item.color;
          g.lineWidth = 2.2;
          g.beginPath();
          let started = false;
          for (let px = 0; px <= W; px += 1.5) {
            const xv = xMin + (px / W) * (xMax - xMin);
            const yv = fn(xv);
            if (!Number.isFinite(yv) || Math.abs(yv) > 1e5) {
              started = false;
              continue;
            }
            const py = toPy(yv);
            if (!started) {
              g.moveTo(px, py);
              started = true;
            } else {
              g.lineTo(px, py);
            }
          }
          g.stroke();

          if (idx === 0 && showDeriv) {
            g.strokeStyle = "#fde047";
            g.lineWidth = 1.4;
            g.setLineDash([5, 4]);
            g.beginPath();
            let ds = false;
            for (let px = 0; px <= W; px += 3) {
              const xv = xMin + (px / W) * (xMax - xMin);
              const dy = numericalDerivative(fn, xv);
              if (!Number.isFinite(dy) || Math.abs(dy) > 1e5) {
                ds = false;
                continue;
              }
              if (!ds) {
                g.moveTo(px, toPy(dy));
                ds = true;
              } else {
                g.lineTo(px, toPy(dy));
              }
            }
            g.stroke();
            g.setLineDash([]);
          }
        } catch (err) {
          if (idx === 0) errMsg = err instanceof Error ? err.message : "表达式错误";
        }
      });

      if (primaryFn) {
        const fn: (x: number) => number = primaryFn;
        const area = simpsonIntegral(fn, intA, intB);
        const roots = findRoots(fn, xMin, xMax);
        const lines = [
          `∫[${intA}, ${intB}] f₁(x)dx ≈ ${Number.isFinite(area) ? area.toFixed(6) : "发散"}`,
          `视野内零点：${roots.length ? roots.slice(0, 5).map((r) => r.toFixed(3)).join(", ") : "无"}`,
        ];
        if (hoverPt) {
          const yv = fn(hoverPt.x);
          const dv = numericalDerivative(fn, hoverPt.x);
          lines.push(`x=${hoverPt.x.toFixed(3)} → f₁=${Number.isFinite(yv) ? yv.toFixed(4) : "NaN"}, f₁'=${Number.isFinite(dv) ? dv.toFixed(4) : "NaN"}`);
          if (Number.isFinite(yv)) {
            g.fillStyle = "#ffffff";
            g.beginPath();
            g.arc(toPx(hoverPt.x), toPy(yv), 4.5, 0, Math.PI * 2);
            g.fill();
          }
        }
        calcCard.textContent = lines.join("\n");
      } else {
        calcCard.textContent = errMsg || "请启用至少一个有效函数 f₁(x)";
      }
    }

    drawPlot();
    split.append(side, canvasWrap);
    body.append(split);
  }

  function renderMatrixTab() {
    const split = h("div");
    split.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";

    const leftCol = h("div");
    leftCol.style.cssText = "display:flex;flex-direction:column;gap:8px;";
    const aArea = h("textarea", { rows: "5", spellcheck: "false" });
    aArea.value = matAText;
    aArea.style.cssText = `${inputCss}width:100%;box-sizing:border-box;`;
    const bArea = h("textarea", { rows: "4", spellcheck: "false" });
    bArea.value = matBText;
    bArea.style.cssText = `${inputCss}width:100%;box-sizing:border-box;`;

    const presetRow = h("div");
    presetRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    const mkP = (label: string, a: string, b: string) => {
      const btn = h("button", { type: "button" }, label);
      btn.style.cssText = btnCss;
      btn.addEventListener("click", () => {
        matAText = a;
        matBText = b;
        aArea.value = a;
        bArea.value = b;
        compute();
      });
      return btn;
    };
    presetRow.append(
      mkP("3×3 方程组 Ax=b", "2 1 -1\n-3 -1 2\n-2 1 2", "8\n-11\n-3"),
      mkP("2×2 旋转矩阵", "0.866 -0.5\n0.5 0.866", "1 0\n0 1"),
      mkP("奇异矩阵示例", "1 2 3\n2 4 6\n1 1 1", "1\n2\n3"),
    );

    const saveBtn = h("button", { type: "button" }, "📝 推导结果存 Notes");
    saveBtn.style.cssText =
      "align-self:flex-start;padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";

    leftCol.append(
      presetRow,
      h("strong", undefined, "矩阵 A（每行空格/逗号分隔）："),
      aArea,
      h("strong", undefined, "矩阵 B 或右端向量 b（用于 A×B 与 Ax=b）："),
      bArea,
      saveBtn,
    );

    const outPre = h("pre");
    outPre.style.cssText =
      "margin:0;padding:12px;border-radius:12px;background:rgba(15,23,42,.34);border:1px solid rgba(148,163,184,.24);font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap;overflow:auto;";

    function compute() {
      try {
        const A = parseMatrixText(aArea.value);
        const det = matrixDeterminant(A);
        const tr = matrixTrace(A);
        const { rref, rank } = matrixRref(A);
        const inv = matrixInverse(A);
        const lines = [
          `维度: ${A.length} × ${A[0].length}   |   秩 rank(A) = ${rank}`,
          det !== null ? `行列式 det(A) = ${Number(det.toFixed(6))}` : "行列式: 非方阵",
          tr !== null ? `迹 tr(A) = ${Number(tr.toFixed(6))}` : "",
          "",
          "转置矩阵 Aᵀ:",
          formatMatrix(matrixTranspose(A)),
          "",
          "行最简形 RREF(A):",
          formatMatrix(rref),
          "",
          inv ? `逆矩阵 A⁻¹:\n${formatMatrix(inv)}` : "逆矩阵 A⁻¹: 奇异或非方阵（不可逆）",
        ].filter((x) => x !== undefined);

        if (bArea.value.trim()) {
          const B = parseMatrixText(bArea.value);
          if (A[0].length === B.length) {
            lines.push("", "矩阵乘积 A × B:", formatMatrix(matrixMultiply(A, B)));
          }
          if (B[0].length === 1 && B.length === A.length) {
            const sol = solveLinearSystem(A, B.map((r) => r[0]));
            lines.push(
              "",
              sol
                ? `线性方程组 Ax = b 解向量:\n[ ${sol.map((v) => Number(v.toFixed(6))).join(",  ")} ]ᵀ`
                : "线性方程组 Ax = b: 无唯一解（det = 0）",
            );
          }
        }
        outPre.textContent = lines.join("\n");
      } catch (err) {
        outPre.textContent = `错误：${err instanceof Error ? err.message : "矩阵格式有误"}`;
      }
    }

    aArea.addEventListener("input", () => {
      matAText = aArea.value;
      compute();
    });
    bArea.addEventListener("input", () => {
      matBText = bArea.value;
      compute();
    });
    saveBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: "线性代数矩阵计算结果",
        body: `# 🔢 矩阵与线性代数计算\n\n\`\`\`text\n${outPre.textContent || ""}\n\`\`\``,
        tags: ["数学", "线性代数"],
      });
      toast("已保存到 Guandao Notes");
    });

    compute();
    split.append(leftCol, outPre);
    body.append(split);
  }

  function renderProbTab() {
    const grid = h("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px;";

    const mkCard = (title: string) => {
      const c = h("div");
      c.style.cssText =
        "padding:12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:8px;";
      c.append(h("strong", undefined, title));
      return c;
    };

    // Normal
    const normCard = mkCard("🔔 正态分布 N(μ, σ²)");
    const normOut = h("div");
    normOut.style.cssText = "font-family:ui-monospace,monospace;font-size:12px;line-height:1.7;white-space:pre-wrap;";
    const mkNum = (lb: string, val: number, step: string, cb: (v: number) => void) => {
      const r = h("label");
      r.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;";
      r.append(h("span", undefined, lb));
      const inp = h("input", { type: "number", step, value: String(val) });
      inp.style.cssText = `${inputCss}width:110px;`;
      inp.addEventListener("input", () => {
        cb(Number(inp.value));
        updateAll();
      });
      r.append(inp);
      return r;
    };
    normCard.append(
      mkNum("均值 μ", mu, "0.5", (v) => (mu = v)),
      mkNum("标准差 σ", sigma, "0.1", (v) => (sigma = Math.max(0.01, v))),
      mkNum("观测值 x", xVal, "0.1", (v) => (xVal = v)),
      normOut,
    );

    // Binomial
    const binCard = mkCard("🪙 二项分布 B(n, p)");
    const binOut = h("div");
    binOut.style.cssText = normOut.style.cssText;
    binCard.append(
      mkNum("试验次数 n", binN, "1", (v) => (binN = Math.max(1, Math.min(170, Math.round(v))))),
      mkNum("成功概率 p", binP, "0.05", (v) => (binP = Math.max(0, Math.min(1, v)))),
      mkNum("成功次数 k", binK, "1", (v) => (binK = Math.max(0, Math.round(v)))),
      binOut,
    );

    // Poisson
    const poisCard = mkCard("⏱️ 泊松分布 Poisson(λ)");
    const poisOut = h("div");
    poisOut.style.cssText = normOut.style.cssText;
    poisCard.append(
      mkNum("平均发生率 λ", poisLam, "0.5", (v) => (poisLam = Math.max(0.1, v))),
      mkNum("发生次数 k", poisK, "1", (v) => (poisK = Math.max(0, Math.round(v)))),
      poisOut,
    );

    function updateAll() {
      const z = (xVal - mu) / sigma;
      const pdf = normalPdf(xVal, mu, sigma);
      const cdf = normalCdf(xVal, mu, sigma);
      normOut.textContent = [
        `Z-score = ${z.toFixed(4)}`,
        `PDF f(x) = ${pdf.toFixed(6)}`,
        `CDF P(X ≤ x) = ${(cdf * 100).toFixed(3)}%`,
        `右尾 P(X > x) = ${((1 - cdf) * 100).toFixed(3)}%`,
      ].join("\n");

      const pmf = binomialPmf(binK, binN, binP);
      let bCdf = 0;
      for (let i = 0; i <= Math.min(binK, binN); i++) bCdf += binomialPmf(i, binN, binP);
      binOut.textContent = [
        `期望 E[X] = ${(binN * binP).toFixed(3)}`,
        `方差 Var = ${(binN * binP * (1 - binP)).toFixed(3)}`,
        `P(X = ${binK}) = ${(pmf * 100).toFixed(4)}%`,
        `P(X ≤ ${binK}) = ${(bCdf * 100).toFixed(4)}%`,
      ].join("\n");

      const pp = poissonPmf(poisK, poisLam);
      let pCdf = 0;
      for (let i = 0; i <= Math.min(poisK, 150); i++) pCdf += poissonPmf(i, poisLam);
      poisOut.textContent = [
        `期望 = 方差 = ${poisLam.toFixed(2)}`,
        `P(X = ${poisK}) = ${(pp * 100).toFixed(4)}%`,
        `P(X ≤ ${poisK}) = ${(pCdf * 100).toFixed(4)}%`,
      ].join("\n");
    }

    updateAll();
    grid.append(normCard, binCard, poisCard);
    body.append(grid);
  }

  function render() {
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(56,189,248,.28)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(56,189,248,.58)" : "rgba(148,163,184,.28)";
      b.style.fontWeight = on ? "600" : "400";
    }
    body.replaceChildren();
    if (activeTab === "plot") renderPlotTab();
    else if (activeTab === "matrix") renderMatrixTab();
    else renderProbTab();
  }

  render();
}
