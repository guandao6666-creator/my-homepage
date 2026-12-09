/**
 * Guandao OS 2.9 · Aurora Motion（极光点击与并行弹簧动效引擎）
 *
 * 灵感源自 ColorOS 17 极光引擎（Parallel Interruptible Spring Motion）：
 * 1. 全局按压跟手形变 + 3D 指尖微倾 + 抬手物理超调回弹（随时可打断）
 * 2. 指尖极光水光涟漪（Luminous Tap Ring + Soft Bloom，深浅主题自适应）
 * 3. 图标 → 窗口并行弹簧跃迁（按触发源坐标计算位移与缩放向量）
 * 4. 支持三档动效预设（aurora / vivid / minimal）并自动尊重 prefers-reduced-motion
 */

export type MotionPreset = "aurora" | "vivid" | "minimal";

export interface MotionPoint {
  x: number;
  y: number;
}

export interface SpringOriginVector {
  dx: number;
  dy: number;
  originX: number;
  originY: number;
}

export interface AuroraMotionOptions {
  shell?: "desktop" | "mobile";
  onPresetChange?: (preset: MotionPreset) => void;
}

export interface AuroraMotionHandle {
  getPreset: () => MotionPreset;
  setPreset: (preset: MotionPreset) => MotionPreset;
  cyclePreset: () => MotionPreset;
  triggerTapBurst: (x: number, y: number, kind?: "soft" | "strong") => void;
  playDockBounce: (appId?: string) => void;
  animateWindowOpen: (win: HTMLElement, appId?: string) => void;
  animateWindowClose: (win: HTMLElement, appId?: string) => void;
  destroy: () => void;
}

export const MOTION_STORAGE_KEY = "guandao.os29.motion.v1";

const PRESET_ORDER: MotionPreset[] = ["aurora", "vivid", "minimal"];

export const MOTION_PRESET_LABELS: Record<MotionPreset, string> = {
  aurora: "极光标准",
  vivid: "极光增强",
  minimal: "精简动效",
};

const INTERACTIVE_SELECTOR = [
  ".dock-item",
  ".desk-icon",
  ".lp-item",
  ".wg",
  ".spot-item",
  ".mb-btn",
  ".mb-item",
  ".dot",
  ".di28-tile",
  ".di28-act",
  ".di28-play",
  ".m-tab",
  ".m-qbtn",
  ".m-bento-stat",
  ".m-card[data-m-act]",
  ".m-row[data-m-act]",
  ".m-pill",
  ".m-btn",
  ".m-top-desk",
  ".m-back-btn",
  ".m-login-chip",
  "button",
  "a.m-btn",
  "[role='button']",
].join(",");

const SKIP_SELECTOR = [
  "[data-no-aurora]",
  "[disabled]",
  "[aria-disabled='true']",
  ".di28-pill",
  ".titlebar",
  ".resize-handle",
  "input",
  "textarea",
  "select",
].join(",");

const MAX_ACTIVE_BURSTS = 6;
const ORIGIN_TTL_MS = 1200;

export function normalizeMotionPreset(raw: unknown): MotionPreset {
  if (raw === "vivid" || raw === "minimal" || raw === "aurora") return raw;
  return "aurora";
}

export function getMotionPreset(): MotionPreset {
  try {
    return normalizeMotionPreset(window.localStorage.getItem(MOTION_STORAGE_KEY));
  } catch {
    return "aurora";
  }
}

export function setMotionPreset(preset: MotionPreset): MotionPreset {
  const next = normalizeMotionPreset(preset);
  try {
    window.localStorage.setItem(MOTION_STORAGE_KEY, next);
  } catch {
    /* 无痕或存储受限时忽略 */
  }
  if (typeof document !== "undefined") {
    document.documentElement.dataset.osMotion = next;
  }
  return next;
}

export function cycleMotionPreset(current?: MotionPreset): MotionPreset {
  const cur = current ?? getMotionPreset();
  const idx = PRESET_ORDER.indexOf(cur);
  const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
  return setMotionPreset(next);
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;
  } catch {
    return false;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 计算窗口相对于触发源（图标 / 点击点）的弹性入场偏移向量。
 * 将超远位移柔和钳位在 ±240px 内，保证大屏上依然轻盈跟手不晃眼。
 */
export function computeSpringOrigin(
  winRect: { left: number; top: number; width: number; height: number },
  sourcePoint: MotionPoint | null,
): SpringOriginVector {
  const cx = winRect.left + winRect.width / 2;
  const cy = winRect.top + winRect.height / 2;
  if (!sourcePoint) {
    return { dx: 0, dy: 26, originX: 50, originY: 54 };
  }
  const rawDx = sourcePoint.x - cx;
  const rawDy = sourcePoint.y - cy;
  const dx = Math.round(clamp(rawDx * 0.42, -240, 240));
  const dy = Math.round(clamp(rawDy * 0.42, -200, 220));
  const originX = winRect.width > 0 ? Math.round(clamp(((sourcePoint.x - winRect.left) / winRect.width) * 100, 15, 85)) : 50;
  const originY = winRect.height > 0 ? Math.round(clamp(((sourcePoint.y - winRect.top) / winRect.height) * 100, 15, 85)) : 50;
  return { dx, dy, originX, originY };
}

function computePressScale(width: number, height: number, preset: MotionPreset): { down: number; over: number } {
  const area = width * height;
  const vivid = preset === "vivid";
  if (area <= 6500) {
    return { down: vivid ? 0.89 : 0.91, over: vivid ? 1.045 : 1.032 };
  }
  if (area <= 28000) {
    return { down: vivid ? 0.935 : 0.95, over: vivid ? 1.026 : 1.018 };
  }
  return { down: vivid ? 0.97 : 0.978, over: vivid ? 1.012 : 1.008 };
}

function safeAnimate(
  el: HTMLElement,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  if (typeof el.animate !== "function") return null;
  try {
    return el.animate(keyframes, options);
  } catch {
    return null;
  }
}

export function initAuroraMotion(options: AuroraMotionOptions = {}): AuroraMotionHandle {
  const shell = options.shell ?? "desktop";
  let preset: MotionPreset = setMotionPreset(getMotionPreset());

  // 顶层极光水波浮层（纯 DOM，无 innerHTML）
  let layer = document.getElementById("au29-layer") as HTMLDivElement | null;
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "au29-layer";
    layer.className = `au29-layer au29-${shell}`;
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);
  }

  const activeAnims = new WeakMap<Element, Animation>();
  const winAnims = new WeakMap<Element, Animation>();
  let pressedTarget: HTMLElement | null = null;
  let pressedScale = { down: 0.94, over: 1.024 };
  let lastPointer: (MotionPoint & { time: number }) | null = null;

  const isDisabled = (): boolean => preset === "minimal" || prefersReducedMotion();

  const cancelElemAnim = (el: Element) => {
    const prev = activeAnims.get(el);
    if (prev) {
      try {
        prev.cancel();
      } catch {
        /* 忽略 */
      }
      activeAnims.delete(el);
    }
  };

  const cancelWinAnim = (win: Element) => {
    const prev = winAnims.get(win);
    if (prev) {
      try {
        prev.cancel();
      } catch {
        /* 忽略 */
      }
      winAnims.delete(win);
    }
  };

  const triggerTapBurst = (x: number, y: number, kind: "soft" | "strong" = "soft") => {
    if (!layer || isDisabled()) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    while (layer.childElementCount >= MAX_ACTIVE_BURSTS) {
      layer.firstElementChild?.remove();
    }

    const burst = document.createElement("span");
    burst.className = `au29-burst au29-burst-${kind}${preset === "vivid" ? " is-vivid" : ""}`;
    burst.style.left = `${Math.round(x)}px`;
    burst.style.top = `${Math.round(y)}px`;

    const ring = document.createElement("i");
    ring.className = "au29-ring";
    const bloom = document.createElement("i");
    bloom.className = "au29-bloom";
    burst.append(bloom, ring);
    layer.appendChild(burst);

    const ttl = preset === "vivid" ? 560 : 480;
    const cleanup = () => {
      burst.remove();
    };
    ring.addEventListener("animationend", cleanup, { once: true });
    window.setTimeout(cleanup, ttl + 100);
  };

  const resolveInteractiveTarget = (node: EventTarget | null): HTMLElement | null => {
    if (!(node instanceof Element)) return null;
    if (node.closest(SKIP_SELECTOR)) return null;
    const match = node.closest<HTMLElement>(INTERACTIVE_SELECTOR);
    if (!match) return null;
    if (match.matches(SKIP_SELECTOR)) return null;
    return match;
  };

  const clearPressed = (playSpring: boolean) => {
    const el = pressedTarget;
    if (!el) return;
    pressedTarget = null;
    el.removeAttribute("data-au-pressing");
    el.style.removeProperty("--au-scale");

    if (!playSpring || isDisabled() || !el.isConnected) return;
    // 对正在被拖拽或特殊状态的元素跳过回弹
    if (el.classList.contains("is-dragging") || el.classList.contains("is-drag")) return;

    cancelElemAnim(el);
    const { down, over } = pressedScale;
    const duration = preset === "vivid" ? 390 : 340;
    const anim = safeAnimate(
      el,
      [
        { transform: `scale(${down})`, offset: 0 },
        { transform: `scale(${over})`, offset: 0.44 },
        { transform: "scale(0.995)", offset: 0.76 },
        { transform: "scale(1)", offset: 1 },
      ],
      {
        duration,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "none",
      },
    );
    if (anim) {
      activeAnims.set(el, anim);
      anim.onfinish = () => {
        if (activeAnims.get(el) === anim) activeAnims.delete(el);
      };
      anim.oncancel = () => {
        if (activeAnims.get(el) === anim) activeAnims.delete(el);
      };
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    lastPointer = { x: e.clientX, y: e.clientY, time: performance.now() };

    // 若用户按住窗口标题栏准备拖拽，立即打断该窗口的入场动画
    if (e.target instanceof Element) {
      const titlebarWin = e.target.closest(".titlebar")?.closest(".window");
      if (titlebarWin) cancelWinAnim(titlebarWin);
    }

    const target = resolveInteractiveTarget(e.target);
    if (!target) return;

    if (pressedTarget && pressedTarget !== target) {
      clearPressed(false);
    }

    // 中断可能尚未结束的回弹动画，保证快速连点丝滑跟手
    cancelElemAnim(target);

    // 先读尺寸再写样式，避免强制同步回流（Layout Thrashing）
    const w = target.offsetWidth || 64;
    const h = target.offsetHeight || 40;
    pressedScale = computePressScale(w, h, preset);
    pressedTarget = target;

    if (!isDisabled()) {
      target.style.setProperty("--au-scale", String(pressedScale.down));
      target.setAttribute("data-au-pressing", "1");

      const strong =
        target.classList.contains("dock-item") ||
        target.classList.contains("desk-icon") ||
        target.classList.contains("m-tab") ||
        target.classList.contains("m-qbtn");
      triggerTapBurst(e.clientX, e.clientY, strong ? "strong" : "soft");
    }
  };

  const onPointerUp = () => {
    clearPressed(true);
  };

  const onPointerCancel = () => {
    clearPressed(false);
  };

  const onBlur = () => {
    clearPressed(false);
  };

  const findAppSourcePoint = (appId?: string): MotionPoint | null => {
    if (lastPointer && performance.now() - lastPointer.time <= ORIGIN_TTL_MS) {
      return { x: lastPointer.x, y: lastPointer.y };
    }
    if (appId) {
      const dock = document.querySelector<HTMLElement>(`.dock-item[data-app="${appId}"]`);
      if (dock) {
        const r = dock.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
      const deskIcon = document.querySelector<HTMLElement>(`.desk-icon[data-app="${appId}"]`);
      if (deskIcon) {
        const r = deskIcon.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
    }
    return null;
  };

  const playDockBounce = (appId?: string) => {
    if (!appId || isDisabled()) return;
    const dock = document.querySelector<HTMLElement>(`.dock-item[data-app="${appId}"]`);
    const deskIcon = !dock ? document.querySelector<HTMLElement>(`.desk-icon[data-app="${appId}"]`) : null;
    const triggerEl = dock ?? deskIcon;
    if (!triggerEl) return;
    cancelElemAnim(triggerEl);
    const anim = safeAnimate(
      triggerEl,
      [
        { transform: "translate3d(0, 1px, 0) scale(0.89)", offset: 0 },
        { transform: "translate3d(0, -8px, 0) scale(1.07)", offset: 0.42 },
        { transform: "translate3d(0, 1.5px, 0) scale(0.985)", offset: 0.74 },
        { transform: "translate3d(0, 0, 0) scale(1)", offset: 1 },
      ],
      {
        duration: preset === "vivid" ? 430 : 380,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "none",
      },
    );
    if (anim) {
      activeAnims.set(triggerEl, anim);
      const cleanup = () => {
        if (activeAnims.get(triggerEl) === anim) activeAnims.delete(triggerEl);
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    }
  };

  /** 为桌面图标 / Dock 图标 / 移动端快捷卡片注入错落波浪入场延迟，避免一瞬间突兀出现 */
  const applyStaggeredEntrance = () => {
    if (isDisabled()) return;
    const groups =
      shell === "desktop"
        ? [".desk-icons .desk-icon", ".dock .dock-item"]
        : [".m-bento-stats .m-bento-cell", ".m-quick .m-qbtn"];
    for (const sel of groups) {
      const nodes = document.querySelectorAll<HTMLElement>(sel);
      nodes.forEach((el, idx) => {
        if (el.dataset.auStaggered === "1") return;
        el.dataset.auStaggered = "1";
        const delayMs = Math.min(idx * 32, 420);
        el.style.setProperty("--au-delay", `${delayMs}ms`);
        el.classList.add("au29-enter");
      });
    }
  };

  const animateWindowOpen = (win: HTMLElement, appId?: string) => {
    if (isDisabled()) return;
    cancelWinAnim(win);
    playDockBounce(appId ?? win.dataset.app);

    const rect = win.getBoundingClientRect();
    const source = findAppSourcePoint(appId ?? win.dataset.app);
    const { dx, dy, originX, originY } = computeSpringOrigin(rect, source);

    win.style.transformOrigin = `${originX}% ${originY}%`;
    const duration = preset === "vivid" ? 500 : 450;
    const overshoot = preset === "vivid" ? 1.018 : 1.012;

    // ColorOS 17 三层分层展开：
    // 第 1 层：触发图标轻弹托举（playDockBounce）
    // 第 2 层：窗口玻璃外框从触发源坐标非线性弹簧展开（纯 transform + opacity）
    const anim = safeAnimate(
      win,
      [
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.68)`,
          opacity: 0,
          offset: 0,
        },
        {
          transform: `translate3d(${Math.round(dx * 0.08)}px, ${Math.round(dy * 0.06)}px, 0) scale(0.97)`,
          opacity: 1,
          offset: 0.34,
        },
        {
          transform: `translate3d(0px, -1.5px, 0) scale(${overshoot})`,
          opacity: 1,
          offset: 0.66,
        },
        {
          transform: "translate3d(0px, 0px, 0) scale(1)",
          opacity: 1,
          offset: 1,
        },
      ],
      {
        duration,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "none",
      },
    );

    // 第 3 层：标题栏与内容区晚半拍错落浮现，营造真实空间纵深与层次感
    const titlebar = win.querySelector<HTMLElement>(".titlebar");
    const body = win.querySelector<HTMLElement>(".win-body");
    const childAnims: Animation[] = [];
    if (titlebar) {
      const tbAnim = safeAnimate(
        titlebar,
        [
          { transform: "translate3d(0, -6px, 0)", opacity: 0 },
          { transform: "translate3d(0, 0, 0)", opacity: 1 },
        ],
        {
          duration: 320,
          delay: 45,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        },
      );
      if (tbAnim) childAnims.push(tbAnim);
    }
    if (body) {
      const bodyAnim = safeAnimate(
        body,
        [
          { transform: "translate3d(0, 14px, 0) scale(0.982)", opacity: 0 },
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
        ],
        {
          duration: 390,
          delay: 85,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        },
      );
      if (bodyAnim) childAnims.push(bodyAnim);
    }

    if (anim) {
      winAnims.set(win, anim);
      const done = () => {
        if (winAnims.get(win) === anim) winAnims.delete(win);
        win.style.transformOrigin = "";
      };
      anim.onfinish = done;
      anim.oncancel = () => {
        for (const ca of childAnims) {
          try {
            ca.cancel();
          } catch {
            /* 忽略 */
          }
        }
        done();
      };
    }
  };

  const animateWindowClose = (win: HTMLElement, appId?: string) => {
    if (isDisabled()) return;
    cancelWinAnim(win);

    const rect = win.getBoundingClientRect();
    const id = appId ?? win.dataset.app;
    let targetPoint: MotionPoint | null = null;
    if (id) {
      const dock = document.querySelector<HTMLElement>(`.dock-item[data-app="${id}"]`);
      if (dock) {
        const r = dock.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          targetPoint = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
    }
    const { dx, dy } = computeSpringOrigin(rect, targetPoint);

    // 关闭时内容先轻微下沉淡出，外框再优雅收拢回 Dock
    const body = win.querySelector<HTMLElement>(".win-body");
    if (body) {
      safeAnimate(
        body,
        [
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
          { transform: "translate3d(0, 6px, 0) scale(0.985)", opacity: 0 },
        ],
        {
          duration: 150,
          easing: "cubic-bezier(0.32, 0.72, 0, 1)",
          fill: "forwards",
        },
      );
    }

    const anim = safeAnimate(
      win,
      [
        { transform: "translate3d(0px, 0px, 0) scale(1)", opacity: 1 },
        {
          transform: `translate3d(${Math.round(dx * 0.45)}px, ${Math.round(dy * 0.45)}px, 0) scale(0.82)`,
          opacity: 0,
        },
      ],
      {
        duration: 225,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        fill: "forwards",
      },
    );
    if (anim) {
      winAnims.set(win, anim);
    }
  };

  const onCycleEvent = () => {
    preset = cycleMotionPreset(preset);
    options.onPresetChange?.(preset);
  };

  document.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  window.addEventListener("pointercancel", onPointerCancel, { passive: true });
  window.addEventListener("blur", onBlur);
  window.addEventListener("guandao:motion-cycle", onCycleEvent);
  window.requestAnimationFrame(() => applyStaggeredEntrance());

  return {
    getPreset: () => preset,
    setPreset: (next) => {
      preset = setMotionPreset(next);
      options.onPresetChange?.(preset);
      return preset;
    },
    cyclePreset: () => {
      preset = cycleMotionPreset(preset);
      options.onPresetChange?.(preset);
      return preset;
    },
    triggerTapBurst,
    playDockBounce,
    animateWindowOpen,
    animateWindowClose,
    destroy: () => {
      clearPressed(false);
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("guandao:motion-cycle", onCycleEvent);
      layer?.remove();
    },
  };
}
