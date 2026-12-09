/**
 * Guandao OS 2.9 · Live Wallpaper Engine（高表现力原生动态壁纸引擎）
 *
 * 5 套电脑桌面级动态壁纸预设（桌面 / 与手机 /m/ 双端自适应）：
 * - aurora（极光流云）：3 层真实舞动的极光光幕丝带 + 呼吸微光粒子
 * - mesh（液态光球）：跨屏交融的高饱和流体 Mesh 光球 + 动态光晕
 * - starfield（星尘微粒）：双层景深穿梭星海 + 星云流光 + 高频柔和拖尾流星
 * - waves（霓虹海浪）：4 层渐变流光波浪 + 亮色波峰光边 + 漂浮光斑
 * - mist（禅意晨雾）：动态丁达尔光束 + 流动云海 + 缓慢飘浮微尘
 * - off（静态壁纸）：完全停止渲染，显示系统静态/自定义图片壁纸
 *
 * 性能保障：
 * - 限制渲染分辨率（桌面宽上限 960px，手机宽上限 420px）与 30fps（手机 24fps）节流
 * - 切后台（document.hidden）、窗口拖拽中、prefers-reduced-motion 时自动暂停/让位
 */

export type LiveWallpaperPreset = "aurora" | "mesh" | "starfield" | "waves" | "mist" | "off";

export interface LiveWallpaperOptions {
  shell?: "desktop" | "mobile";
  container?: HTMLElement | null;
  onPresetChange?: (preset: LiveWallpaperPreset) => void;
}

export interface LiveWallpaperHandle {
  getPreset: () => LiveWallpaperPreset;
  setPreset: (preset: LiveWallpaperPreset) => LiveWallpaperPreset;
  cyclePreset: () => LiveWallpaperPreset;
  destroy: () => void;
}

export const LIVE_WALLPAPER_STORAGE_KEY = "guandao.os29.livewall.v1";

export const LIVE_WALLPAPER_ORDER: LiveWallpaperPreset[] = [
  "aurora",
  "mesh",
  "starfield",
  "waves",
  "mist",
  "off",
];

export const LIVE_WALLPAPER_LABELS: Record<LiveWallpaperPreset, string> = {
  aurora: "极光流云",
  mesh: "液态光球",
  starfield: "星尘微粒",
  waves: "霓虹海浪",
  mist: "禅意晨雾",
  off: "静态壁纸",
};

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  hue: number;
  depth: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export function normalizeLiveWallpaper(raw: unknown): LiveWallpaperPreset {
  if (
    raw === "aurora" ||
    raw === "mesh" ||
    raw === "starfield" ||
    raw === "waves" ||
    raw === "mist" ||
    raw === "off"
  ) {
    return raw;
  }
  return "aurora";
}

export function getLiveWallpaper(): LiveWallpaperPreset {
  try {
    return normalizeLiveWallpaper(window.localStorage.getItem(LIVE_WALLPAPER_STORAGE_KEY));
  } catch {
    return "aurora";
  }
}

export function setLiveWallpaper(preset: LiveWallpaperPreset): LiveWallpaperPreset {
  const next = normalizeLiveWallpaper(preset);
  try {
    window.localStorage.setItem(LIVE_WALLPAPER_STORAGE_KEY, next);
  } catch {
    /* 忽略受限存储 */
  }
  if (typeof document !== "undefined") {
    document.documentElement.dataset.osLivewall = next;
  }
  return next;
}

export function cycleLiveWallpaper(current?: LiveWallpaperPreset): LiveWallpaperPreset {
  const cur = current ?? getLiveWallpaper();
  const idx = LIVE_WALLPAPER_ORDER.indexOf(cur);
  const next = LIVE_WALLPAPER_ORDER[(idx + 1) % LIVE_WALLPAPER_ORDER.length];
  return setLiveWallpaper(next);
}

function isLightTheme(): boolean {
  if (typeof document === "undefined") return false;
  return (
    document.body?.dataset?.osTheme === "light" ||
    document.documentElement?.dataset?.mTheme === "light" ||
    document.documentElement?.dataset?.osTheme === "light"
  );
}

function prefersReduced(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;
  } catch {
    return false;
  }
}

function createParticles(count: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = (i + 1) * 2654435761;
    const fx = ((seed >>> 0) % 1000) / 1000;
    const fy = (((seed * 31) >>> 0) % 1000) / 1000;
    const depth = 0.4 + ((i % 5) / 5) * 0.9;
    list.push({
      x: fx,
      y: fy,
      r: 0.75 + depth * 1.15,
      vx: ((i % 7) - 3) * 0.0045 * depth,
      vy: -(0.012 + depth * 0.022),
      phase: (i * 1.43) % (Math.PI * 2),
      hue: i % 3 === 0 ? 202 : i % 3 === 1 ? 266 : 168,
      depth,
    });
  }
  return list;
}

export function initLiveWallpaper(options: LiveWallpaperOptions = {}): LiveWallpaperHandle {
  const shell = options.shell ?? "desktop";
  let preset: LiveWallpaperPreset = setLiveWallpaper(getLiveWallpaper());

  if (typeof document === "undefined") {
    return {
      getPreset: () => preset,
      setPreset: (next) => {
        preset = setLiveWallpaper(next);
        options.onPresetChange?.(preset);
        return preset;
      },
      cyclePreset: () => {
        preset = cycleLiveWallpaper(preset);
        options.onPresetChange?.(preset);
        return preset;
      },
      destroy: () => {},
    };
  }

  const host =
    options.container ??
    (shell === "desktop" ? document.querySelector<HTMLElement>(".wallpaper") : document.body);

  let canvas = document.getElementById("lw29-canvas") as HTMLCanvasElement | null;
  if (!canvas && host) {
    canvas = document.createElement("canvas");
    canvas.id = "lw29-canvas";
    canvas.className = `lw29-canvas lw29-${shell}`;
    canvas.setAttribute("aria-hidden", "true");
    if (shell === "desktop") {
      const veil = host.querySelector(".wp-veil");
      if (veil) host.insertBefore(canvas, veil);
      else host.appendChild(canvas);
    } else {
      host.prepend(canvas);
    }
  }

  const ctx = canvas?.getContext("2d", { alpha: false, desynchronized: true }) ?? null;
  const particles = createParticles(shell === "mobile" ? 46 : 84);
  let meteors: Meteor[] = [];
  let meteorCooldown = 1.2;
  let rafId = 0;
  let lastFrameAt = 0;
  let elapsed = 0;
  let light = isLightTheme();
  let pointerX = 0;
  let pointerY = 0;
  let smoothX = 0;
  let smoothY = 0;
  const frameInterval = shell === "mobile" ? 1000 / 24 : 1000 / 30;

  const resizeCanvas = () => {
    if (!canvas) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const aspect = vh / Math.max(1, vw);
    if (preset === "mesh") {
      // 液态光球用中等离屏分辨率即可做到无色带丝滑柔焦
      const w = shell === "mobile" ? 240 : 420;
      canvas.width = w;
      canvas.height = Math.max(160, Math.round(w * aspect));
      return;
    }
    const maxW = shell === "mobile" ? 420 : 960;
    const w = Math.max(320, Math.min(maxW, Math.round(vw * 0.72)));
    const h = Math.max(240, Math.round(w * aspect));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  /** 1. 极光流云：3 层真实舞动的北极光光幕丝带 + 飘浮星尘 */
  const drawAurora = (c: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => {
    const bg = c.createLinearGradient(0, 0, w * 0.35, h);
    if (light) {
      bg.addColorStop(0, "#cfe2ff");
      bg.addColorStop(0.5, "#e6dcff");
      bg.addColorStop(1, "#d2f4ff");
    } else {
      bg.addColorStop(0, "#050918");
      bg.addColorStop(0.52, "#0b1430");
      bg.addColorStop(1, "#061020");
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    // 底层大氛围流动光晕
    const glowX = (0.5 + Math.sin(t * 0.42) * 0.24 + smoothX * 0.06) * w;
    const glowY = (0.34 + Math.cos(t * 0.36) * 0.12 + smoothY * 0.05) * h;
    const bgGlow = c.createRadialGradient(glowX, glowY, 0, glowX, glowY, Math.max(w, h) * 0.62);
    bgGlow.addColorStop(0, light ? "rgba(56, 189, 248, 0.36)" : "rgba(45, 212, 191, 0.28)");
    bgGlow.addColorStop(0.5, light ? "rgba(168, 85, 247, 0.2)" : "rgba(99, 102, 241, 0.2)");
    bgGlow.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = bgGlow;
    c.fillRect(0, 0, w, h);

    // 3 层真实舞动的极光光幕丝带
    const ribbons = light
      ? [
          { y: 0.34, amp: h * 0.09, thick: h * 0.24, freq: 2.3, spd: 0.72, c1: "rgba(14, 165, 233, 0.42)", c2: "rgba(168, 85, 247, 0.36)" },
          { y: 0.5, amp: h * 0.1, thick: h * 0.26, freq: 1.9, spd: -0.58, c1: "rgba(16, 185, 129, 0.34)", c2: "rgba(59, 130, 246, 0.36)" },
          { y: 0.64, amp: h * 0.08, thick: h * 0.22, freq: 2.7, spd: 0.85, c1: "rgba(236, 72, 153, 0.28)", c2: "rgba(99, 102, 241, 0.34)" },
        ]
      : [
          { y: 0.32, amp: h * 0.1, thick: h * 0.28, freq: 2.2, spd: 0.75, c1: "rgba(45, 212, 191, 0.52)", c2: "rgba(56, 189, 248, 0.42)" },
          { y: 0.48, amp: h * 0.11, thick: h * 0.3, freq: 1.85, spd: -0.62, c1: "rgba(139, 92, 246, 0.54)", c2: "rgba(59, 130, 246, 0.42)" },
          { y: 0.64, amp: h * 0.09, thick: h * 0.24, freq: 2.6, spd: 0.9, c1: "rgba(236, 72, 153, 0.36)", c2: "rgba(45, 212, 191, 0.4)" },
        ];

    c.globalCompositeOperation = light ? "source-over" : "screen";
    const segs = 28;
    for (let rIdx = 0; rIdx < ribbons.length; rIdx += 1) {
      const rb = ribbons[rIdx];
      const grad = c.createLinearGradient(0, rb.y * h - rb.thick, w, rb.y * h + rb.thick);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.25, rb.c1);
      grad.addColorStop(0.65, rb.c2);
      grad.addColorStop(1, "rgba(0,0,0,0)");

      c.beginPath();
      for (let i = 0; i <= segs; i += 1) {
        const u = i / segs;
        const x = u * w;
        const wave =
          Math.sin(u * Math.PI * rb.freq + t * rb.spd + rIdx * 1.4) * rb.amp +
          Math.cos(u * Math.PI * (rb.freq * 0.65) - t * rb.spd * 0.75) * (rb.amp * 0.52);
        const y = rb.y * h + wave + smoothY * 18 * (rIdx + 1) * 0.4;
        if (i === 0) c.moveTo(x, y - rb.thick * 0.55);
        else c.lineTo(x, y - rb.thick * 0.55);
      }
      for (let i = segs; i >= 0; i -= 1) {
        const u = i / segs;
        const x = u * w;
        const wave =
          Math.sin(u * Math.PI * rb.freq + t * rb.spd + rIdx * 1.4) * rb.amp +
          Math.cos(u * Math.PI * (rb.freq * 0.65) - t * rb.spd * 0.75) * (rb.amp * 0.52);
        const y = rb.y * h + wave + smoothY * 18 * (rIdx + 1) * 0.4;
        c.lineTo(x, y + rb.thick * 0.55);
      }
      c.closePath();
      c.fillStyle = grad;
      c.fill();
    }
    c.globalCompositeOperation = "source-over";

    // 漂浮的极光微光粒子，让动态质感清晰可辨
    const count = Math.min(36, particles.length);
    for (let i = 0; i < count; i += 1) {
      const p = particles[i];
      p.y += p.vy * dt * 0.75;
      p.x += p.vx * dt * 0.9;
      if (p.y < -0.04) p.y = 1.04;
      if (p.x < -0.04) p.x = 1.04;
      if (p.x > 1.04) p.x = -0.04;
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.phase));
      c.fillStyle = light
        ? `hsla(${p.hue}, 78%, 48%, ${(alpha * 0.45).toFixed(2)})`
        : `hsla(${p.hue}, 92%, 82%, ${(alpha * 0.75).toFixed(2)})`;
      c.beginPath();
      c.arc(p.x * w, p.y * h, p.r * 1.05, 0, Math.PI * 2);
      c.fill();
    }
  };

  /** 2. 液态光球：macOS / ColorOS 高饱和流体交融 Mesh */
  const drawMesh = (c: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    c.fillStyle = light ? "#e8eefc" : "#080b18";
    c.fillRect(0, 0, w, h);

    const orbs = light
      ? [
          { x: 0.24 + Math.sin(t * 0.72) * 0.28, y: 0.26 + Math.cos(t * 0.58) * 0.24, r: 0.62, c1: "rgba(99, 102, 241, 0.72)", c2: "rgba(56, 189, 248, 0.28)" },
          { x: 0.76 + Math.cos(t * 0.64) * 0.26, y: 0.32 + Math.sin(t * 0.76) * 0.24, r: 0.58, c1: "rgba(244, 114, 182, 0.64)", c2: "rgba(251, 146, 60, 0.24)" },
          { x: 0.5 + Math.sin(t * 0.54 + 2.1) * 0.3, y: 0.76 + Math.cos(t * 0.66) * 0.2, r: 0.62, c1: "rgba(14, 165, 233, 0.64)", c2: "rgba(45, 212, 191, 0.24)" },
          { x: 0.3 + Math.cos(t * 0.8 + 4.0) * 0.24, y: 0.72 + Math.sin(t * 0.62) * 0.22, r: 0.52, c1: "rgba(192, 132, 252, 0.62)", c2: "rgba(99, 102, 241, 0.2)" },
        ]
      : [
          { x: 0.24 + Math.sin(t * 0.72) * 0.28, y: 0.26 + Math.cos(t * 0.58) * 0.24, r: 0.64, c1: "rgba(99, 102, 241, 0.76)", c2: "rgba(56, 189, 248, 0.3)" },
          { x: 0.76 + Math.cos(t * 0.64) * 0.26, y: 0.32 + Math.sin(t * 0.76) * 0.24, r: 0.6, c1: "rgba(236, 72, 153, 0.66)", c2: "rgba(168, 85, 247, 0.26)" },
          { x: 0.5 + Math.sin(t * 0.54 + 2.1) * 0.3, y: 0.76 + Math.cos(t * 0.66) * 0.2, r: 0.64, c1: "rgba(14, 165, 233, 0.68)", c2: "rgba(45, 212, 191, 0.26)" },
          { x: 0.28 + Math.cos(t * 0.8 + 4.0) * 0.24, y: 0.72 + Math.sin(t * 0.62) * 0.22, r: 0.52, c1: "rgba(245, 158, 11, 0.44)", c2: "rgba(236, 72, 153, 0.16)" },
        ];

    const baseR = Math.max(w, h);
    c.globalCompositeOperation = light ? "source-over" : "screen";
    for (const o of orbs) {
      const gx = (o.x + smoothX * 0.06) * w;
      const gy = (o.y + smoothY * 0.06) * h;
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, o.r * baseR);
      g.addColorStop(0, o.c1);
      g.addColorStop(0.5, o.c2);
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    c.globalCompositeOperation = "source-over";
  };

  /** 3. 星尘微粒：双层景深星海穿梭 + 动态星云 + 亮丽拖尾流星 */
  const drawStarfield = (c: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => {
    const bg = c.createLinearGradient(0, 0, w * 0.4, h);
    if (light) {
      bg.addColorStop(0, "#c5d8fb");
      bg.addColorStop(0.55, "#dbe6fc");
      bg.addColorStop(1, "#e9e5ff");
    } else {
      bg.addColorStop(0, "#040612");
      bg.addColorStop(0.55, "#091026");
      bg.addColorStop(1, "#050917");
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    // 缓缓漂移的双星云
    const nx = (0.72 + Math.sin(t * 0.35) * 0.12) * w;
    const ny = (0.28 + Math.cos(t * 0.3) * 0.1) * h;
    const neb = c.createRadialGradient(nx, ny, 0, nx, ny, Math.max(w, h) * 0.55);
    neb.addColorStop(0, light ? "rgba(99, 102, 241, 0.28)" : "rgba(129, 140, 248, 0.32)");
    neb.addColorStop(0.5, light ? "rgba(192, 132, 252, 0.14)" : "rgba(192, 132, 252, 0.16)");
    neb.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = neb;
    c.fillRect(0, 0, w, h);

    for (const s of particles) {
      s.y += s.vy * dt * 1.45;
      s.x += s.vx * dt * 1.2;
      if (s.y < -0.02) s.y = 1.02;
      if (s.x < -0.02) s.x = 1.02;
      if (s.x > 1.02) s.x = -0.02;

      const twinkle = 0.4 + 0.6 * Math.sin(t * 3.1 + s.phase);
      const sx = ((s.x + smoothX * 0.025 * s.depth + 1) % 1) * w;
      const sy = ((s.y + smoothY * 0.025 * s.depth + 1) % 1) * h;
      c.fillStyle = light
        ? `hsla(${s.hue}, 70%, 42%, ${(twinkle * 0.72).toFixed(2)})`
        : `hsla(${s.hue}, 90%, 90%, ${(twinkle * 0.95).toFixed(2)})`;
      c.beginPath();
      c.arc(sx, sy, s.r, 0, Math.PI * 2);
      c.fill();
    }

    // 每 1.8~2.6 秒生成一道拖尾流星，最多同时 2 道
    meteorCooldown -= dt;
    if (meteorCooldown <= 0 && meteors.length < 2) {
      meteorCooldown = 1.8 + ((Math.sin(t * 3.7) + 1) * 0.5) * 1.1;
      meteors.push({
        x: w * (0.28 + ((t * 53) % 1) * 0.68),
        y: h * (0.04 + ((t * 29) % 1) * 0.25),
        vx: -w * 0.48,
        vy: h * 0.34,
        life: 0,
        maxLife: 0.85,
      });
    }
    const nextMeteors: Meteor[] = [];
    for (const m of meteors) {
      m.life += dt;
      const p = m.life / m.maxLife;
      if (p < 1) {
        const mx = m.x + m.vx * m.life;
        const my = m.y + m.vy * m.life;
        const tx = mx - m.vx * 0.18;
        const ty = my - m.vy * 0.18;
        const alpha = Math.sin(p * Math.PI) * (light ? 0.72 : 0.95);
        const grad = c.createLinearGradient(mx, my, tx, ty);
        grad.addColorStop(0, light ? `rgba(79, 70, 229, ${alpha.toFixed(2)})` : `rgba(240, 249, 255, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.4, light ? `rgba(56, 189, 248, ${(alpha * 0.5).toFixed(2)})` : `rgba(125, 211, 252, ${(alpha * 0.6).toFixed(2)})`);
        grad.addColorStop(1, "rgba(255,255,255,0)");
        c.strokeStyle = grad;
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(mx, my);
        c.lineTo(tx, ty);
        c.stroke();
        nextMeteors.push(m);
      }
    }
    meteors = nextMeteors;
  };

  /** 4. 霓虹海浪：4 层高对比流光渐变波浪 + 亮色波峰光边 */
  const drawWaves = (c: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const bg = c.createLinearGradient(0, 0, 0, h);
    if (light) {
      bg.addColorStop(0, "#d8e9ff");
      bg.addColorStop(1, "#efe3ff");
    } else {
      bg.addColorStop(0, "#050918");
      bg.addColorStop(1, "#101633");
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    const layers = light
      ? [
          { y: 0.36, amp: h * 0.055, freq: 0.006, spd: 1.25, fill: "rgba(99, 102, 241, 0.22)", stroke: "rgba(99, 102, 241, 0.58)" },
          { y: 0.5, amp: h * 0.065, freq: 0.005, spd: -1.05, fill: "rgba(14, 165, 233, 0.24)", stroke: "rgba(14, 165, 233, 0.62)" },
          { y: 0.64, amp: h * 0.055, freq: 0.007, spd: 1.45, fill: "rgba(168, 85, 247, 0.24)", stroke: "rgba(168, 85, 247, 0.62)" },
          { y: 0.78, amp: h * 0.045, freq: 0.0065, spd: -1.2, fill: "rgba(236, 72, 153, 0.2)", stroke: "rgba(236, 72, 153, 0.52)" },
        ]
      : [
          { y: 0.36, amp: h * 0.055, freq: 0.006, spd: 1.25, fill: "rgba(79, 70, 229, 0.28)", stroke: "rgba(129, 140, 248, 0.72)" },
          { y: 0.5, amp: h * 0.065, freq: 0.005, spd: -1.05, fill: "rgba(14, 165, 233, 0.28)", stroke: "rgba(56, 189, 248, 0.78)" },
          { y: 0.64, amp: h * 0.055, freq: 0.007, spd: 1.45, fill: "rgba(147, 51, 234, 0.28)", stroke: "rgba(192, 132, 252, 0.75)" },
          { y: 0.78, amp: h * 0.045, freq: 0.0065, spd: -1.2, fill: "rgba(219, 39, 119, 0.24)", stroke: "rgba(244, 114, 182, 0.65)" },
        ];

    const step = Math.max(12, Math.round(w / 56));
    for (let idx = 0; idx < layers.length; idx += 1) {
      const layer = layers[idx];
      const baseY = layer.y * h + smoothY * 14;
      c.beginPath();
      for (let x = 0; x <= w + step; x += step) {
        const y =
          baseY +
          Math.sin(x * layer.freq + t * layer.spd + idx) * layer.amp +
          Math.cos(x * layer.freq * 0.58 - t * layer.spd * 0.72) * (layer.amp * 0.45);
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      // 先画发光波峰丝线，再闭合填充下方波体
      c.strokeStyle = layer.stroke;
      c.lineWidth = 2;
      c.stroke();

      c.lineTo(w, h);
      c.lineTo(0, h);
      c.closePath();
      c.fillStyle = layer.fill;
      c.fill();
    }
  };

  /** 5. 禅意晨雾：动态丁达尔光束 + 柔和流动云海 + 浮尘光粒 */
  const drawMist = (c: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => {
    const bg = c.createLinearGradient(0, 0, 0, h);
    if (light) {
      bg.addColorStop(0, "#d8e5f7");
      bg.addColorStop(0.55, "#edf3fb");
      bg.addColorStop(1, "#dbeafe");
    } else {
      bg.addColorStop(0, "#08101c");
      bg.addColorStop(0.55, "#111c2e");
      bg.addColorStop(1, "#09101a");
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    // 4 道缓慢摇曳的斜向丁达尔光束
    c.globalCompositeOperation = light ? "source-over" : "screen";
    for (let i = 0; i < 4; i += 1) {
      const sway = Math.sin(t * (0.48 + i * 0.12) + i * 1.7) * w * 0.08;
      const topX = w * (0.18 + i * 0.22) + sway + smoothX * 22;
      const botX = topX + w * 0.26;
      const beamW = w * (0.12 + (i % 2) * 0.05);
      const grad = c.createLinearGradient(topX, 0, botX, h);
      grad.addColorStop(0, light ? "rgba(255, 255, 255, 0.55)" : "rgba(125, 211, 252, 0.24)");
      grad.addColorStop(0.55, light ? "rgba(186, 230, 253, 0.26)" : "rgba(94, 234, 212, 0.14)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      c.beginPath();
      c.moveTo(topX - beamW * 0.4, 0);
      c.lineTo(topX + beamW * 0.4, 0);
      c.lineTo(botX + beamW, h);
      c.lineTo(botX - beamW, h);
      c.closePath();
      c.fillStyle = grad;
      c.fill();
    }
    c.globalCompositeOperation = "source-over";

    // 漂浮浮尘光粒
    const count = Math.min(28, particles.length);
    for (let i = 0; i < count; i += 1) {
      const p = particles[i];
      p.y += p.vy * dt * 0.55;
      p.x += (p.vx + 0.008) * dt;
      if (p.y < -0.04) p.y = 1.04;
      if (p.x > 1.04) p.x = -0.04;
      if (p.x < -0.04) p.x = 1.04;
      const alpha = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2 + p.phase));
      c.fillStyle = light
        ? `rgba(56, 189, 248, ${(alpha * 0.45).toFixed(2)})`
        : `rgba(153, 246, 228, ${(alpha * 0.65).toFixed(2)})`;
      c.beginPath();
      c.arc(p.x * w, p.y * h, p.r * 1.15, 0, Math.PI * 2);
      c.fill();
    }
  };

  const renderFrame = (dt: number) => {
    if (!canvas || !ctx || preset === "off") return;
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;

    smoothX += (pointerX - smoothX) * 0.08;
    smoothY += (pointerY - smoothY) * 0.08;

    if (preset === "aurora") drawAurora(ctx, w, h, elapsed, dt);
    else if (preset === "mesh") drawMesh(ctx, w, h, elapsed);
    else if (preset === "mist") drawMist(ctx, w, h, elapsed, dt);
    else if (preset === "starfield") drawStarfield(ctx, w, h, elapsed, dt);
    else if (preset === "waves") drawWaves(ctx, w, h, elapsed);
  };

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const tick = (now: number) => {
    rafId = 0;
    if (preset === "off" || document.hidden) return;
    const dragging = shell === "desktop" && document.querySelector(".window.is-dragging") !== null;
    if (!dragging && now - lastFrameAt >= frameInterval) {
      const dt = lastFrameAt ? Math.min(0.08, (now - lastFrameAt) / 1000) : 0.033;
      lastFrameAt = now;
      elapsed += dt;
      renderFrame(dt);
    }
    if (!prefersReduced()) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const syncState = () => {
    light = isLightTheme();
    if (!canvas) return;
    if (preset === "off") {
      canvas.hidden = true;
      stopLoop();
      return;
    }
    canvas.hidden = false;
    resizeCanvas();
    renderFrame(0.033);
    stopLoop();
    if (!document.hidden && !prefersReduced()) {
      lastFrameAt = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else if (preset !== "off") syncState();
  };

  const onResize = () => {
    if (preset !== "off") {
      resizeCanvas();
      renderFrame(0.016);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (shell !== "desktop" || preset === "off") return;
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    pointerX = (e.clientX / vw - 0.5) * 2;
    pointerY = (e.clientY / vh - 0.5) * 2;
  };

  const onCycleEvent = () => {
    preset = cycleLiveWallpaper(preset);
    syncState();
    options.onPresetChange?.(preset);
  };

  const onSetEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ preset?: LiveWallpaperPreset; silent?: boolean } | LiveWallpaperPreset>).detail;
    const rawPreset = typeof detail === "string" ? detail : detail?.preset;
    const silent = typeof detail === "object" && detail !== null && Boolean(detail.silent);
    if (!rawPreset) return;
    const next = setLiveWallpaper(rawPreset);
    if (next !== preset || canvas?.hidden !== (next === "off")) {
      preset = next;
      syncState();
      if (!silent) options.onPresetChange?.(preset);
    }
  };

  const themeObserver = new MutationObserver(() => {
    const nextLight = isLightTheme();
    if (nextLight !== light) {
      light = nextLight;
      if (preset !== "off") renderFrame(0.016);
    }
  });
  if (document.body) {
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ["data-os-theme"] });
  }
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-m-theme", "data-os-theme"],
  });

  const reducedMedia = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
  const onReducedMotionChange = () => {
    syncState();
  };
  reducedMedia?.addEventListener?.("change", onReducedMotionChange);

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("resize", onResize, { passive: true });
  if (shell === "desktop") {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
  }
  window.addEventListener("guandao:livewall-cycle", onCycleEvent);
  window.addEventListener("guandao:livewall-set", onSetEvent);

  syncState();

  return {
    getPreset: () => preset,
    setPreset: (next) => {
      preset = setLiveWallpaper(next);
      syncState();
      options.onPresetChange?.(preset);
      return preset;
    },
    cyclePreset: () => {
      preset = cycleLiveWallpaper(preset);
      syncState();
      options.onPresetChange?.(preset);
      return preset;
    },
    destroy: () => {
      stopLoop();
      themeObserver.disconnect();
      reducedMedia?.removeEventListener?.("change", onReducedMotionChange);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("guandao:livewall-cycle", onCycleEvent);
      window.removeEventListener("guandao:livewall-set", onSetEvent);
      canvas?.remove();
    },
  };
}
