/**
 * Guandao OS 2.0.1 · 极光状态机、逻辑门与算法可视化实验室（Aurora FSM, Logic & Algorithm Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：有限状态机（FSM/DFA）可视化与代码生成（HiDPI Canvas 状态迁移图、步进仿真、死锁体检、TS/Mermaid 导出）
 *   - Tab 2：布尔逻辑真值表与双式等价判定（支持 AND/OR/NOT/XOR/->/<->、SOP/POS 范式与等价检测）
 *   - Tab 3：交互式网格寻路算法对比（点击绘制障碍物，实时对比 A* / Dijkstra / BFS 探索节点数与最短路径）
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  analyzeBooleanExpression,
  auditFsm,
  collectFsmStates,
  FSM_PRESETS,
  generateFsmMermaid,
  generateFsmTypeScript,
  simulateFsm,
  solveGridPath,
  type FsmSpec,
  type GridAlgo,
} from "./state-engine";

export const renderStateLabStudio = (): string =>
  `<div data-statelab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initStateLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-statelab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let tab: "fsm" | "bool" | "path" = "fsm";

  // FSM state
  let presetKey = "order";
  let fsmSpec: FsmSpec = structuredClone(FSM_PRESETS.order);
  let simInput = "pay, ship, confirm";

  // Boolean state
  let boolExpr = "(A & B) | (!A & C)";
  let boolCmp = "(A -> B) & (!A -> C)";

  // Pathfinding grid state
  const ROWS = 10;
  const COLS = 16;
  const start = { r: 1, c: 1 };
  const goal = { r: 8, c: 14 };
  const walls = new Set<string>([
    "0,5", "1,5", "2,5", "3,5", "4,5", "5,5", "6,5",
    "4,10", "5,10", "6,10", "7,10", "8,10", "9,10",
  ]);
  let algo: GridAlgo = "astar";

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.8)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  function drawFsmCanvas(canvas: HTMLCanvasElement, spec: FsmSpec, highlightState: string): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 640;
    const h = 220;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = "100%";
    canvas.style.height = `${h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    const states = collectFsmStates(spec);
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.min(230, w * 0.36);
    const ry = Math.min(72, h * 0.33);
    const pos = new Map<string, { x: number; y: number }>();
    states.forEach((s, idx) => {
      const angle = (Math.PI * 2 * idx) / Math.max(1, states.length) - Math.PI / 2;
      pos.set(s, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
    });

    // Draw edges
    c.font = "10.5px system-ui, sans-serif";
    for (const t of spec.transitions) {
      const p1 = pos.get(t.from);
      const p2 = pos.get(t.to);
      if (!p1 || !p2) continue;
      c.strokeStyle = "rgba(148,163,184,0.55)";
      c.lineWidth = 1.4;
      if (t.from === t.to) {
        c.beginPath();
        c.arc(p1.x, p1.y - 26, 14, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = "#7dd3fc";
        c.textAlign = "center";
        c.fillText(t.event, p1.x, p1.y - 44);
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy) || 1;
        const nx = dx / dist;
        const ny = dy / dist;
        const sx = p1.x + nx * 24;
        const sy = p1.y + ny * 24;
        const ex = p2.x - nx * 24;
        const ey = p2.y - ny * 24;
        const mx = (sx + ex) / 2 - ny * 12;
        const my = (sy + ey) / 2 + nx * 12;

        c.beginPath();
        c.moveTo(sx, sy);
        c.quadraticCurveTo(mx, my, ex, ey);
        c.stroke();

        // Arrowhead
        const ang = Math.atan2(ey - my, ex - mx);
        c.beginPath();
        c.moveTo(ex, ey);
        c.lineTo(ex - 7 * Math.cos(ang - 0.4), ey - 7 * Math.sin(ang - 0.4));
        c.lineTo(ex - 7 * Math.cos(ang + 0.4), ey - 7 * Math.sin(ang + 0.4));
        c.closePath();
        c.fillStyle = "rgba(148,163,184,0.85)";
        c.fill();

        c.fillStyle = "#7dd3fc";
        c.textAlign = "center";
        c.fillText(t.event, mx, my - 3);
      }
    }

    // Draw nodes
    for (const s of states) {
      const p = pos.get(s)!;
      const isAcc = spec.accepting.includes(s);
      const isInit = spec.initial === s;
      const isHi = s === highlightState;

      c.beginPath();
      c.arc(p.x, p.y, 22, 0, Math.PI * 2);
      c.fillStyle = isHi ? "rgba(56,189,248,0.35)" : isInit ? "rgba(192,132,252,0.22)" : "rgba(30,41,59,0.9)";
      c.fill();
      c.lineWidth = isHi ? 2.4 : 1.5;
      c.strokeStyle = isHi ? "#38bdf8" : isAcc ? "#34d399" : "rgba(255,255,255,0.4)";
      c.stroke();

      if (isAcc) {
        c.beginPath();
        c.arc(p.x, p.y, 18, 0, Math.PI * 2);
        c.lineWidth = 1;
        c.strokeStyle = "#34d399";
        c.stroke();
      }

      c.fillStyle = "#f8fafc";
      c.font = "bold 10.5px system-ui, sans-serif";
      c.textAlign = "center";
      c.fillText(s.slice(0, 10), p.x, p.y + 4);
    }
  }

  function render(): void {
    root.replaceChildren();

    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hl = el("div");
    hl.appendChild(el("div", { text: "🧬 极光状态机、逻辑门与算法可视化实验室", css: "font-weight:700;font-size:14.5px;" }));
    hl.appendChild(el("div", { text: "DFA 状态机步进仿真与代码生成 · 布尔真值表与等价验证 · A* / Dijkstra / BFS 网格寻路", css: "font-size:11.5px;opacity:0.72;" }));

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["fsm", "🔁 有限状态机 FSM"],
      ["bool", "⚡ 布尔真值表"],
      ["path", "🧭 A*/BFS 寻路"],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(tab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        tab = k;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(hl, tabs);
    root.appendChild(header);

    const body = el("div", { css: "flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;" });

    if (tab === "fsm") {
      const bar = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      Object.entries(FSM_PRESETS).forEach(([k, preset]) => {
        const b = el("button", { text: preset.name, css: btnCss(presetKey === k) });
        b.type = "button";
        b.addEventListener("click", () => {
          presetKey = k;
          fsmSpec = structuredClone(preset);
          simInput = k === "div3" ? "1, 1, 0" : k === "auth" ? "submit, mfa, verify" : "pay, ship, confirm";
          render();
        });
        bar.appendChild(b);
      });
      body.appendChild(bar);

      const events = simInput
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const sim = simulateFsm(fsmSpec, events);
      const audit = auditFsm(fsmSpec);

      const simRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      simRow.appendChild(el("span", { text: "事件序列：", css: "font-size:12px;" }));
      const evIn = el("input", { css: `${inputCss}flex:1;min-width:180px;` });
      evIn.value = simInput;
      evIn.placeholder = "逗号或空格分隔事件，如：pay, ship, confirm";
      evIn.addEventListener("input", () => {
        simInput = evIn.value;
      });
      const runBtn = el("button", { text: "▶ 仿真执行", css: btnCss(true) });
      runBtn.type = "button";
      runBtn.addEventListener("click", () => render());
      const saveBtn = el("button", { text: "📝 存 TS+Mermaid 至 Notes", css: btnCss(false) });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `状态机设计 · ${fsmSpec.name}`,
          body: `# ${fsmSpec.name}\n\n\`\`\`mermaid\n${generateFsmMermaid(fsmSpec)}\n\`\`\`\n\n\`\`\`ts\n${generateFsmTypeScript(fsmSpec)}\n\`\`\``,
          tags: ["状态机", "架构设计"],
          folder: "开发文档",
        });
        ctx.toast("已将 Mermaid 与 TypeScript 状态机存入 Notes");
      });
      simRow.append(evIn, runBtn, saveBtn);
      body.appendChild(simRow);

      const canvasCard = el("div", { css: "padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,0.1);background:rgba(15,23,42,0.5);" });
      const canvas = el("canvas");
      canvasCard.appendChild(canvas);
      drawFsmCanvas(canvas, fsmSpec, sim.finalState);
      body.appendChild(canvasCard);

      const statusText = sim.halted
        ? `❌ 转移中断（未定义事件）· 停留在 ${sim.finalState}`
        : sim.accepted
          ? `✅ 到达接受态：${sim.finalState}`
          : `⏳ 停留在中间态：${sim.finalState}（接受态：${fsmSpec.accepting.join(", ")}）`;
      body.appendChild(
        el("div", {
          text: `${statusText} · 不可达状态：${audit.unreachable.length ? audit.unreachable.join(", ") : "无"} · 非终态死锁：${audit.deadEnds.length ? audit.deadEnds.join(", ") : "无"}`,
          css: "font-size:12px;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.05);",
        }),
      );

      const codeGrid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;" });
      const mBox = el("pre", {
        text: generateFsmMermaid(fsmSpec),
        css: "margin:0;padding:10px;border-radius:10px;background:rgba(0,0,0,0.32);font-size:11.5px;overflow:auto;",
      });
      const tsBox = el("pre", {
        text: generateFsmTypeScript(fsmSpec),
        css: "margin:0;padding:10px;border-radius:10px;background:rgba(0,0,0,0.32);font-size:11.5px;overflow:auto;",
      });
      codeGrid.append(mBox, tsBox);
      body.appendChild(codeGrid);
    } else if (tab === "bool") {
      const form = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;" });
      const e1 = el("input", { css: inputCss });
      e1.value = boolExpr;
      e1.placeholder = "主表达式：如 (A & B) | (!A & C)";
      const e2 = el("input", { css: inputCss });
      e2.value = boolCmp;
      e2.placeholder = "对比等价式（选填）：如 (A -> B) & (!A -> C)";
      const evalBtn = el("button", { text: "⚡ 计算真值表与等价性", css: btnCss(true) });
      evalBtn.type = "button";
      evalBtn.addEventListener("click", () => {
        boolExpr = e1.value.trim();
        boolCmp = e2.value.trim();
        render();
      });
      form.append(e1, e2, evalBtn);
      body.appendChild(form);

      try {
        const res = analyzeBooleanExpression(boolExpr, boolCmp);
        const info = el("div", { css: "padding:10px;border-radius:10px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.28);font-size:12px;display:flex;flex-direction:column;gap:4px;" });
        info.appendChild(
          el("div", {
            text: `命题分类：${res.classification} · 真值行 ${res.trueCount}/${res.rows.length}` +
              (res.equivalent !== null ? ` · 双式逻辑等价：${res.equivalent ? "✅ 完全等价" : "❌ 不等价"}` : ""),
            css: "font-weight:700;",
          }),
        );
        info.appendChild(el("div", { text: `主析取范式 (SOP)：${res.sop}`, css: "font-family:monospace;font-size:11px;opacity:0.86;" }));
        info.appendChild(el("div", { text: `主合取范式 (POS)：${res.pos}`, css: "font-family:monospace;font-size:11px;opacity:0.86;" }));
        body.appendChild(info);

        const tbl = el("table", { css: "width:100%;border-collapse:collapse;font-size:12px;font-family:monospace;" });
        const thead = el("tr");
        for (const v of res.vars) thead.appendChild(el("th", { text: v, css: "padding:5px;border-bottom:1px solid rgba(255,255,255,0.16);" }));
        thead.appendChild(el("th", { text: "F(主式)", css: "padding:5px;border-bottom:1px solid rgba(255,255,255,0.16);color:#38bdf8;" }));
        if (boolCmp) thead.appendChild(el("th", { text: "G(对比)", css: "padding:5px;border-bottom:1px solid rgba(255,255,255,0.16);color:#c084fc;" }));
        tbl.appendChild(thead);

        for (const row of res.rows) {
          const tr = el("tr", { css: "text-align:center;border-bottom:1px solid rgba(255,255,255,0.06);" });
          for (const v of res.vars) tr.appendChild(el("td", { text: row.inputs[v] ? "1" : "0", css: "padding:4px;" }));
          tr.appendChild(el("td", { text: row.output ? "1" : "0", css: `padding:4px;font-weight:700;color:${row.output ? "#34d399" : "#94a3b8"};` }));
          if (boolCmp) {
            const diff = row.output !== row.compareOutput;
            tr.appendChild(el("td", { text: row.compareOutput ? "1" : "0", css: `padding:4px;font-weight:700;color:${diff ? "#fb7185" : "#c084fc"};` }));
          }
          tbl.appendChild(tr);
        }
        body.appendChild(tbl);
      } catch (err) {
        body.appendChild(el("div", { text: `语法错误：${err instanceof Error ? err.message : String(err)}`, css: "color:#fca5a5;font-size:12.5px;" }));
      }
    } else {
      // Grid Pathfinding
      const ctrl = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
      for (const [a, lbl] of [
        ["astar", "A* 启发式搜索"],
        ["dijkstra", "Dijkstra 最短路"],
        ["bfs", "BFS 广度优先"],
      ] as const) {
        const b = el("button", { text: lbl, css: btnCss(algo === a) });
        b.type = "button";
        b.addEventListener("click", () => {
          algo = a;
          render();
        });
        ctrl.appendChild(b);
      }
      const clrBtn = el("button", { text: "清空障碍墙", css: btnCss(false) });
      clrBtn.type = "button";
      clrBtn.addEventListener("click", () => {
        walls.clear();
        render();
      });
      ctrl.appendChild(clrBtn);
      body.appendChild(ctrl);

      const solved = solveGridPath(ROWS, COLS, walls, start, goal, algo);
      const visitedSet = new Set(solved.visitedOrder.map((p) => `${p.r},${p.c}`));
      const pathSet = new Set(solved.path.map((p) => `${p.r},${p.c}`));

      body.appendChild(
        el("div", {
          text: solved.found
            ? `✅ 找到最短路径：步数 ${solved.cost} · 探索网格数 ${solved.visitedOrder.length}（点击任意格子可开关障碍墙）`
            : `❌ 起点与终点被障碍物完全隔断（已探索 ${solved.visitedOrder.length} 格）`,
          css: "font-size:12px;opacity:0.86;",
        }),
      );

      const grid = el("div", {
        css: `display:grid;grid-template-columns:repeat(${COLS},1fr);gap:3px;max-width:620px;`,
      });
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const k = `${r},${c}`;
          const isStart = r === start.r && c === start.c;
          const isGoal = r === goal.r && c === goal.c;
          const isWall = walls.has(k);
          const isPath = pathSet.has(k);
          const isVis = visitedSet.has(k);
          const bg = isStart
            ? "#34d399"
            : isGoal
              ? "#fb7185"
              : isWall
                ? "#334155"
                : isPath
                  ? "#fbbf24"
                  : isVis
                    ? "rgba(56,189,248,0.28)"
                    : "rgba(255,255,255,0.05)";
          const cell = el("button", {
            text: isStart ? "S" : isGoal ? "G" : "",
            css: `aspect-ratio:1/1;border-radius:5px;border:1px solid rgba(255,255,255,0.08);background:${bg};color:#0f172a;font-weight:800;font-size:11px;cursor:pointer;`,
          });
          cell.type = "button";
          if (!isStart && !isGoal) {
            cell.addEventListener("click", () => {
              if (walls.has(k)) walls.delete(k);
              else walls.add(k);
              render();
            });
          }
          grid.appendChild(cell);
        }
      }
      body.appendChild(grid);
    }

    root.appendChild(body);
  }

  render();
}
