/**
 * Guandao OS 1.4 · Gravity Cosmos Simulator（宇宙引力沙盘）
 *
 * 真实 N-Body 万有引力物理模拟（纯 Canvas 2D，60fps 丝滑，离线可用）：
 * - 半隐式欧拉 + 软化因子引力积分，支持碰撞合并（质量守恒 + 动量守恒）
 * - 拖拽弹射造星交互（拉出速度矢量箭头，松手即发射行星/气态巨星/恒星/黑洞）
 * - 4 套经典天文预设：太阳系微缩 / 浪漫双星 / 经典三体 8 字轨 / 星系碰撞
 * - 流光星轨拖尾、时间流速调节、暂停与高清星空 PNG 截图导出
 * - 零 innerHTML，纯 DOM 构建
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export interface CosmosBody {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  radius: number;
  color: string;
  glow: boolean;
  trail: Array<[number, number]>;
}

export type BodyKind = "planet" | "giant" | "star" | "blackhole";

export const BODY_KINDS: Array<{ id: BodyKind; label: string; emoji: string; mass: number; radius: number; color: string; glow: boolean }> = [
  { id: "planet", label: "岩石行星", emoji: "🌍", mass: 8, radius: 4.5, color: "#38bdf8", glow: false },
  { id: "giant", label: "气态巨星", emoji: "🪐", mass: 36, radius: 7.5, color: "#c084fc", glow: false },
  { id: "star", label: "恒星", emoji: "☀️", mass: 420, radius: 13, color: "#fbbf24", glow: true },
  { id: "blackhole", label: "黑洞", emoji: "🕳️", mass: 1200, radius: 11, color: "#f472b6", glow: true },
];

export const GRAVITY_G = 0.55;
const SOFTENING_SQ = 36;

/** 推进一步 N-Body 万有引力物理积分并处理碰撞合并（纯函数逻辑，便于单测）。 */
export function stepCosmosBodies(bodies: CosmosBody[], dt = 1, maxTrail = 48): CosmosBody[] {
  const n = bodies.length;
  const ax = new Float64Array(n);
  const ay = new Float64Array(n);

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const dx = bodies[j].x - bodies[i].x;
      const dy = bodies[j].y - bodies[i].y;
      const distSq = dx * dx + dy * dy + SOFTENING_SQ;
      const dist = Math.sqrt(distSq);
      const force = GRAVITY_G / (distSq * dist);
      ax[i] += dx * force * bodies[j].mass;
      ay[i] += dy * force * bodies[j].mass;
      ax[j] -= dx * force * bodies[i].mass;
      ay[j] -= dy * force * bodies[i].mass;
    }
  }

  for (let i = 0; i < n; i += 1) {
    const b = bodies[i];
    b.vx += ax[i] * dt;
    b.vy += ay[i] * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (maxTrail > 0) {
      b.trail.push([b.x, b.y]);
      if (b.trail.length > maxTrail) b.trail.shift();
    }
  }

  // 碰撞合并（质量守恒 + 动量守恒）
  const removed = new Set<number>();
  for (let i = 0; i < n; i += 1) {
    if (removed.has(i)) continue;
    for (let j = i + 1; j < n; j += 1) {
      if (removed.has(j)) continue;
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = (a.radius + b.radius) * 0.78;
      if (dx * dx + dy * dy <= minDist * minDist) {
        const big = a.mass >= b.mass ? a : b;
        const small = a.mass >= b.mass ? b : a;
        const totalMass = big.mass + small.mass;
        big.vx = (big.vx * big.mass + small.vx * small.mass) / totalMass;
        big.vy = (big.vy * big.mass + small.vy * small.mass) / totalMass;
        big.x = (big.x * big.mass + small.x * small.mass) / totalMass;
        big.y = (big.y * big.mass + small.y * small.mass) / totalMass;
        big.mass = totalMass;
        big.radius = Math.min(24, Math.cbrt(big.radius ** 3 + small.radius ** 3));
        removed.add(a.mass >= b.mass ? j : i);
      }
    }
  }

  return removed.size ? bodies.filter((_, idx) => !removed.has(idx)) : bodies;
}

let nextBodyId = 1;
const mkBody = (
  x: number,
  y: number,
  vx: number,
  vy: number,
  mass: number,
  radius: number,
  color: string,
  glow = false,
): CosmosBody => ({
  id: nextBodyId++,
  x,
  y,
  vx,
  vy,
  mass,
  radius,
  color,
  glow,
  trail: [],
});

export function buildCosmosPreset(preset: "solar" | "binary" | "threebody" | "galaxy", cx: number, cy: number): CosmosBody[] {
  if (preset === "solar") {
    const sunMass = 560;
    const bodies: CosmosBody[] = [mkBody(cx, cy, 0, 0, sunMass, 15, "#fbbf24", true)];
    const orbits = [
      { r: 58, m: 4, rad: 3.5, c: "#94a3b8" },
      { r: 92, m: 8, rad: 4.5, c: "#38bdf8" },
      { r: 132, m: 12, rad: 5.2, c: "#fb7185" },
      { r: 178, m: 30, rad: 7.2, c: "#c084fc" },
      { r: 224, m: 18, rad: 6, c: "#34d399" },
    ];
    for (const o of orbits) {
      const v = Math.sqrt((GRAVITY_G * sunMass) / o.r);
      bodies.push(mkBody(cx + o.r, cy, 0, v, o.m, o.rad, o.c, false));
    }
    return bodies;
  }
  if (preset === "binary") {
    const m = 340;
    const d = 62;
    const v = Math.sqrt((GRAVITY_G * m) / (4 * d));
    const bodies = [
      mkBody(cx - d, cy, 0, -v, m, 12, "#38bdf8", true),
      mkBody(cx + d, cy, 0, v, m, 12, "#f472b6", true),
    ];
    const outerR = 195;
    const outerV = Math.sqrt((GRAVITY_G * (m * 2)) / outerR);
    bodies.push(mkBody(cx, cy - outerR, outerV, 0, 10, 5, "#fbbf24", false));
    bodies.push(mkBody(cx, cy + outerR, -outerV, 0, 8, 4.5, "#34d399", false));
    return bodies;
  }
  if (preset === "threebody") {
    // 经典三体 8 字周期轨道（缩放适配画布）
    const scalePos = 105;
    const scaleVel = 1.48;
    const m = 400;
    return [
      mkBody(cx - 0.97 * scalePos, cy + 0.243 * scalePos, 0.466 * scaleVel, 0.432 * scaleVel, m, 9, "#38bdf8", true),
      mkBody(cx + 0.97 * scalePos, cy - 0.243 * scalePos, 0.466 * scaleVel, 0.432 * scaleVel, m, 9, "#f472b6", true),
      mkBody(cx, cy, -0.932 * scaleVel, -0.864 * scaleVel, m, 9, "#fbbf24", true),
    ];
  }
  // galaxy merger
  const bodies: CosmosBody[] = [
    mkBody(cx - 110, cy - 25, 0.45, 0.15, 520, 12, "#38bdf8", true),
    mkBody(cx + 110, cy + 25, -0.45, -0.15, 520, 12, "#c084fc", true),
  ];
  for (let i = 0; i < 16; i += 1) {
    const ang = (i / 16) * Math.PI * 2;
    const r = 38 + (i % 4) * 18;
    const v = Math.sqrt((GRAVITY_G * 520) / r);
    bodies.push(
      mkBody(cx - 110 + Math.cos(ang) * r, cy - 25 + Math.sin(ang) * r, 0.45 - Math.sin(ang) * v, 0.15 + Math.cos(ang) * v, 3, 2.8, "#7dd3fc", false),
    );
    bodies.push(
      mkBody(cx + 110 + Math.cos(ang) * r, cy + 25 + Math.sin(ang) * r, -0.45 - Math.sin(ang) * v, -0.15 + Math.cos(ang) * v, 3, 2.8, "#e879f9", false),
    );
  }
  return bodies;
}

function el<K extends keyof HTMLElementTagNameMap>(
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

export function mountCosmosApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  const W = 720;
  const H = 440;
  let bodies = buildCosmosPreset("solar", W / 2, H / 2);
  let selectedKind: BodyKind = "planet";
  let showTrails = true;
  let paused = false;
  let speed = 1;
  let rafId: number | null = null;

  let slingStart: { x: number; y: number } | null = null;
  let slingCurr: { x: number; y: number } | null = null;

  const wrap = el("div", { class: "os33-cosmos" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;color:var(--os-ink,#f8fafc);";

  // 控制栏
  const bar = el("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;";

  const kindRow = el("div");
  kindRow.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;";
  const kindBtns = new Map<BodyKind, HTMLButtonElement>();
  const styleKinds = () => {
    for (const k of BODY_KINDS) {
      const b = kindBtns.get(k.id);
      if (!b) continue;
      const active = selectedKind === k.id;
      b.style.cssText = `padding:5px 9px;border-radius:9px;border:1px solid ${active ? k.color : "rgba(148,163,184,.25)"};background:${active ? "rgba(255,255,255,.16)" : "rgba(15,23,42,.5)"};color:inherit;font-size:12px;font-weight:${active ? "700" : "500"};cursor:pointer;`;
    }
  };
  for (const k of BODY_KINDS) {
    const b = el("button", { type: "button" }, `${k.emoji} ${k.label}`);
    b.addEventListener("click", () => {
      selectedKind = k.id;
      styleKinds();
    });
    kindBtns.set(k.id, b);
    kindRow.append(b);
  }
  styleKinds();

  const rightBar = el("div");
  rightBar.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;align-items:center;";
  const presets: Array<{ id: "solar" | "binary" | "threebody" | "galaxy"; label: string }> = [
    { id: "solar", label: "☀️ 太阳系" },
    { id: "binary", label: "🌀 双星" },
    { id: "threebody", label: "🔮 三体" },
    { id: "galaxy", label: "💥 星系碰撞" },
  ];
  for (const p of presets) {
    const b = el("button", { type: "button" }, p.label);
    b.style.cssText =
      "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
    b.addEventListener("click", () => {
      bodies = buildCosmosPreset(p.id, W / 2, H / 2);
      ctx.toast(`已切换宇宙预设：${p.label}`);
    });
    rightBar.append(b);
  }

  const pauseBtn = el("button", { type: "button" }, "⏸");
  const trailBtn = el("button", { type: "button" }, "轨道：开");
  const clearBtn = el("button", { type: "button" }, "清空");
  const snapBtn = el("button", { type: "button" }, "截图");
  for (const b of [pauseBtn, trailBtn, clearBtn, snapBtn]) {
    b.style.cssText =
      "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  }
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "▶" : "⏸";
  });
  trailBtn.addEventListener("click", () => {
    showTrails = !showTrails;
    trailBtn.textContent = showTrails ? "轨道：开" : "轨道：关";
  });
  clearBtn.addEventListener("click", () => {
    bodies = [];
  });
  rightBar.append(pauseBtn, trailBtn, clearBtn, snapBtn);
  bar.append(kindRow, rightBar);

  // 深空画布
  const stage = el("div");
  stage.style.cssText =
    "flex:1;min-height:280px;border-radius:14px;overflow:hidden;border:1px solid rgba(148,163,184,.22);background:#050816;display:grid;place-items:center;";
  const canvas = el("canvas", { width: String(W), height: String(H) });
  canvas.style.cssText = "width:100%;height:100%;display:block;cursor:crosshair;touch-action:none;";
  stage.append(canvas);

  const foot = el("div");
  foot.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;opacity:.8;";
  const hint = el("span", undefined, "🌌 在深空按住并拖拽即可弹射新天体（拖拽越长初速度越快）");
  const speedWrap = el("label");
  speedWrap.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
  const speedText = el("span", undefined, "速度 1.0x");
  const speedInput = el("input", { type: "range", min: "25", max: "250", value: "100" });
  speedInput.style.cssText = "width:80px;accent-color:#38bdf8;";
  speedInput.addEventListener("input", () => {
    speed = (Number(speedInput.value) || 100) / 100;
    speedText.textContent = `速度 ${speed.toFixed(1)}x`;
  });
  const countText = el("span", undefined, `天体：${bodies.length}`);
  speedWrap.append(speedText, speedInput, countText);
  foot.append(hint, speedWrap);

  const c2d = canvas.getContext("2d");

  // 静态背景星尘
  const bgStars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.3 + 0.3,
    a: Math.random() * 0.6 + 0.2,
  }));

  const toCanvasCoord = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  };

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    slingStart = toCanvasCoord(e.clientX, e.clientY);
    slingCurr = { ...slingStart };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!slingStart) return;
    slingCurr = toCanvasCoord(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointerup", () => {
    if (!slingStart || !slingCurr) return;
    const meta = BODY_KINDS.find((k) => k.id === selectedKind) || BODY_KINDS[0];
    const vx = (slingStart.x - slingCurr.x) * 0.045;
    const vy = (slingStart.y - slingCurr.y) * 0.045;
    if (bodies.length < 80) {
      bodies.push(mkBody(slingStart.x, slingStart.y, vx, vy, meta.mass, meta.radius, meta.color, meta.glow));
    }
    slingStart = null;
    slingCurr = null;
  });

  snapBtn.addEventListener("click", () => {
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob("guandao-gravity-cosmos.png", blob);
        ctx.toast("已保存星空引力沙盘截图 PNG");
      }
    });
  });

  const loop = () => {
    if (!root.isConnected) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      return;
    }
    if (!paused && !document.hidden) {
      bodies = stepCosmosBodies(bodies, 0.75 * speed, showTrails ? 52 : 0);
    }
    if (c2d) {
      c2d.fillStyle = "#050816";
      c2d.fillRect(0, 0, W, H);

      for (const s of bgStars) {
        c2d.fillStyle = `rgba(226,232,240,${s.a})`;
        c2d.beginPath();
        c2d.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        c2d.fill();
      }

      if (showTrails) {
        for (const b of bodies) {
          if (b.trail.length < 2) continue;
          c2d.strokeStyle = b.color;
          c2d.globalAlpha = 0.42;
          c2d.lineWidth = 1.4;
          c2d.beginPath();
          c2d.moveTo(b.trail[0][0], b.trail[0][1]);
          for (let i = 1; i < b.trail.length; i += 1) {
            c2d.lineTo(b.trail[i][0], b.trail[i][1]);
          }
          c2d.stroke();
          c2d.globalAlpha = 1;
        }
      }

      for (const b of bodies) {
        if (b.glow) {
          const grad = c2d.createRadialGradient(b.x, b.y, b.radius * 0.2, b.x, b.y, b.radius * 3.2);
          grad.addColorStop(0, b.color);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          c2d.fillStyle = grad;
          c2d.beginPath();
          c2d.arc(b.x, b.y, b.radius * 3.2, 0, Math.PI * 2);
          c2d.fill();
        }
        c2d.fillStyle = b.color;
        c2d.beginPath();
        c2d.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        c2d.fill();
      }

      if (slingStart && slingCurr) {
        c2d.strokeStyle = "#38bdf8";
        c2d.lineWidth = 2;
        c2d.setLineDash([5, 4]);
        c2d.beginPath();
        c2d.moveTo(slingStart.x, slingStart.y);
        c2d.lineTo(slingStart.x + (slingStart.x - slingCurr.x), slingStart.y + (slingStart.y - slingCurr.y));
        c2d.stroke();
        c2d.setLineDash([]);
      }
    }
    countText.textContent = `天体：${bodies.length}`;
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);

  wrap.append(bar, stage, foot);
  root.append(wrap);
}

export const renderCosmosStudio = () =>
  `<div class="os33-host" data-os33-cosmos style="height:100%;overflow:hidden;"></div>`;

export const initCosmosStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os33-cosmos]") || win;
  mountCosmosApp(host, ctx);
};
