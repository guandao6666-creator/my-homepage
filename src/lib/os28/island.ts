/**
 * Guandao OS 2.8 · Dynamic Island（液态玻璃灵动岛 2.0）
 *
 * 多态实时活动胶囊与快捷控制中枢（同时支持桌面端与 /m/ 手机伴侣）：
 * - FLIP 连续像素宽高测量插值：彻底告别 display:none 跳变，胶囊与展开卡片双向丝滑弹簧形变
 * - 按压蓄力微缩（pointerdown squish）+ 展开弹性微过冲 + 收起临界阻尼回弹 + 内部模块错落浮现
 * - 优先级状态机：alert（即时通知弹出）> focus（番茄专注倒计时）> music（音乐律动）> zen（禅定态）> idle（静默呼吸态）
 * - 全程使用原生 DOM API 构建（0 innerHTML 注入面）
 */
import { coverGradient, fmtTime, music, type PlayerSnapshot } from "../os14/music-core";

export type IslandMode = "alert" | "focus" | "music" | "zen" | "idle";
export type IslandShell = "desktop" | "mobile";

export interface FocusActivity {
  running: boolean;
  remainSec: number;
  totalSec: number;
  modeLabel: string;
}

export interface IslandAlert {
  icon: string;
  title: string;
  body?: string;
}

export interface IslandStateInput {
  hasAlert: boolean;
  focusRunning: boolean;
  musicPlaying: boolean;
  zenActive: boolean;
}

export interface IslandTileSpec {
  icon: string;
  label: string;
  isActive?: () => boolean;
  onClick: () => void;
}

export function resolveIslandMode(input: IslandStateInput): IslandMode {
  if (input.hasAlert) return "alert";
  if (input.focusRunning) return "focus";
  if (input.musicPlaying) return "music";
  if (input.zenActive) return "zen";
  return "idle";
}

export function formatCountdown(sec: number): string {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  const m = String(Math.floor(safe / 60)).padStart(2, "0");
  const s = String(safe % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function clampProgressPct(elapsed: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((elapsed / total) * 100)));
}

/** 计算灵动岛目标像素尺寸（纯函数，便于单测验证边界约束） */
export function computeIslandBox(params: {
  expanded: boolean;
  shell: IslandShell;
  viewportW: number;
  compactScrollW: number;
  compactH: number;
  panelH: number;
}): { width: number; height: number; openWidth: number } {
  const vw = Math.max(320, params.viewportW || 390);
  const openWidth = Math.min(params.shell === "mobile" ? 344 : 356, vw - 24);
  if (params.expanded) {
    return {
      width: openWidth,
      height: Math.max(188, Math.round(params.panelH || 226)),
      openWidth,
    };
  }
  // 紧凑态：手机顶栏左右有头像(36px)与桌面按钮(60px)，最大宽度留足余量绝不撞车
  const maxCompactW = params.shell === "mobile" ? Math.min(220, vw - 140) : Math.min(310, vw - 48);
  const minCompactW = params.shell === "mobile" ? 112 : 118;
  const width = Math.max(minCompactW, Math.min(maxCompactW, Math.ceil(params.compactScrollW || 124) + 2));
  const height = Math.max(28, Math.round(params.compactH || (params.shell === "mobile" ? 30 : 28)));
  return { width, height, openWidth };
}

export interface DynamicIslandBridge {
  shell?: IslandShell;
  idleText?: () => string;
  statusRow?: () => { text: string; actionLabel: string; onAction: () => void };
  tiles?: IslandTileSpec[];
  openApp?: (id: string) => void;
  toggleTheme?: () => void;
  nextWallpaper?: () => void;
  toggleZen?: () => void;
  openSpotlight?: () => void;
}

export function initDynamicIsland(bridge: DynamicIslandBridge): {
  notify: (alert: IslandAlert) => void;
  toggleExpand: () => void;
  collapse: () => void;
  refresh: () => void;
  destroy: () => void;
} {
  const shell: IslandShell = bridge.shell ?? "desktop";
  document.getElementById("di28-host")?.remove();
  document.getElementById("di28-backdrop")?.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "di28-backdrop";
  backdrop.className = "di28-backdrop";

  const host = document.createElement("div");
  host.id = "di28-host";
  host.className = "di28-host";
  host.dataset.shell = shell;

  const island = document.createElement("div");
  island.className = "di28-island";
  island.dataset.mode = "idle";
  island.dataset.expanded = "false";
  island.setAttribute("role", "region");
  island.setAttribute("aria-label", "灵动岛实时活动中枢");

  // 1. 紧凑胶囊层（常驻挂载）
  const compact = document.createElement("div");
  compact.className = "di28-compact";
  compact.title = shell === "mobile" ? "轻触展开灵动岛中枢" : "点击展开灵动岛（Alt+I）";

  // 2. 展开面板层（常驻挂载）
  const panel = document.createElement("div");
  panel.className = "di28-panel";

  const head = document.createElement("div");
  head.className = "di28-head";
  const headTitle = document.createElement("span");
  headTitle.textContent = shell === "mobile" ? "Guandao 灵动岛 · 快捷中枢" : "Guandao 灵动岛 · Alt+I";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "di28-close";
  closeBtn.textContent = "收起";
  head.append(headTitle, closeBtn);

  // 媒体卡
  const media = document.createElement("div");
  media.className = "di28-media";
  const cover = document.createElement("div");
  cover.className = "di28-cover";
  cover.title = shell === "mobile" ? "轻触播放 / 暂停音乐" : "打开音乐播放器";
  cover.textContent = "♪";
  const meta = document.createElement("div");
  meta.className = "di28-meta";
  const trackEl = document.createElement("div");
  trackEl.className = "di28-track";
  const subEl = document.createElement("div");
  subEl.className = "di28-sub";
  meta.append(trackEl, subEl);

  const ctrls = document.createElement("div");
  ctrls.className = "di28-ctrls";
  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "di28-ibtn";
  prevBtn.title = "上一首";
  prevBtn.textContent = "⏮";
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "di28-ibtn is-main";
  playBtn.title = "播放 / 暂停";
  playBtn.textContent = "▶";
  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "di28-ibtn";
  nextBtn.title = "下一首";
  nextBtn.textContent = "⏭";
  ctrls.append(prevBtn, playBtn, nextBtn);
  media.append(cover, meta, ctrls);

  // 专注 / 状态行
  const focusRow = document.createElement("div");
  focusRow.className = "di28-focus-row";
  const focusText = document.createElement("span");
  const focusBtn = document.createElement("button");
  focusBtn.type = "button";
  focusBtn.className = "di28-focus-act";
  focusBtn.textContent = "番茄专注";
  focusRow.append(focusText, focusBtn);

  // 4 个快捷磁贴
  const tilesEl = document.createElement("div");
  tilesEl.className = "di28-tiles";

  const defaultTiles: IslandTileSpec[] = [
    {
      icon: "◐",
      label: "深浅外观",
      isActive: () => document.body.dataset.osTheme === "light",
      onClick: () => bridge.toggleTheme?.(),
    },
    {
      icon: "✦",
      label: "换壁纸",
      onClick: () => bridge.nextWallpaper?.(),
    },
    {
      icon: "◎",
      label: "禅定模式",
      isActive: () => document.body.classList.contains("os-zen"),
      onClick: () => bridge.toggleZen?.(),
    },
    {
      icon: "⌘",
      label: "全局搜索",
      onClick: () => {
        setExpanded(false);
        bridge.openSpotlight?.();
      },
    },
  ];

  const tileSpecs = bridge.tiles && bridge.tiles.length ? bridge.tiles : defaultTiles;
  const tileEntries: Array<{ btn: HTMLButtonElement; spec: IslandTileSpec }> = [];

  for (const spec of tileSpecs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "di28-tile";
    const i = document.createElement("span");
    i.className = "di28-tile-ico";
    i.textContent = spec.icon;
    const t = document.createElement("span");
    t.textContent = spec.label;
    btn.append(i, t);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      spec.onClick();
      paint();
    });
    tilesEl.appendChild(btn);
    tileEntries.push({ btn, spec });
  }

  panel.append(head, media, focusRow, tilesEl);
  island.append(compact, panel);
  host.appendChild(island);
  document.body.append(backdrop, host);

  let expanded = false;
  let musicSnap: PlayerSnapshot = music.snapshot();
  let focusState: FocusActivity = {
    running: false,
    remainSec: 25 * 60,
    totalSec: 25 * 60,
    modeLabel: "深度专注",
  };
  let activeAlert: IslandAlert | null = null;
  let alertTimer: number | null = null;
  let customFocusAction: (() => void) | null = null;

  const buildEq = () => {
    const eq = document.createElement("span");
    eq.className = "di28-eq";
    for (let i = 0; i < 4; i++) eq.appendChild(document.createElement("span"));
    return eq;
  };

  /** 测量真实 DOM 像素尺寸并驱动连续 CSS 弹簧过渡 */
  const syncGeometry = () => {
    const vw = window.innerWidth || 390;
    const openW = Math.min(shell === "mobile" ? 344 : 356, vw - 24);
    island.style.setProperty("--di-open-w", `${openW}px`);
    const box = computeIslandBox({
      expanded,
      shell,
      viewportW: vw,
      compactScrollW: compact.scrollWidth,
      compactH: compact.offsetHeight,
      panelH: panel.offsetHeight,
    });
    island.style.setProperty("--di-w", `${box.width}px`);
    island.style.setProperty("--di-h", `${box.height}px`);
  };

  let lastCompactKey = "";
  let lastExpanded: boolean | null = null;

  const paint = (forceGeometry = false) => {
    const zenActive = document.body.classList.contains("os-zen");
    const mode = resolveIslandMode({
      hasAlert: Boolean(activeAlert),
      focusRunning: focusState.running,
      musicPlaying: musicSnap.playing,
      zenActive,
    });

    island.dataset.mode = mode;
    island.dataset.expanded = String(expanded);
    backdrop.classList.toggle("is-on", expanded);

    const idleLabel = bridge.idleText ? bridge.idleText() : "灵动就绪";
    const compactKey =
      mode === "alert" && activeAlert
        ? `alert|${activeAlert.icon || "✦"}|${activeAlert.title}|${activeAlert.body || ""}`
        : mode === "focus"
          ? `focus|${focusState.modeLabel}|${formatCountdown(focusState.remainSec)}|${musicSnap.playing ? 1 : 0}`
          : mode === "music" && musicSnap.track
            ? `music|${musicSnap.track.title}`
            : mode === "zen"
              ? "zen"
              : `idle|${idleLabel}`;

    const compactChanged = compactKey !== lastCompactKey;
    if (compactChanged) {
      lastCompactKey = compactKey;
      // 紧凑胶囊内容：仅在内容真正变化时重建，避免播放音频时 4Hz 反复重排与均衡器闪烁
      compact.textContent = "";
      if (mode === "alert" && activeAlert) {
        const ico = document.createElement("span");
        ico.textContent = activeAlert.icon || "✦";
        const lbl = document.createElement("span");
        lbl.className = "di28-label";
        lbl.style.maxWidth = shell === "mobile" ? "168px" : "236px";
        lbl.textContent = activeAlert.body ? `${activeAlert.title} · ${activeAlert.body}` : activeAlert.title;
        compact.append(ico, lbl);
      } else if (mode === "focus") {
        const dot = document.createElement("span");
        dot.className = "di28-dot";
        const lbl = document.createElement("span");
        lbl.className = "di28-label";
        lbl.textContent = focusState.modeLabel;
        const cd = document.createElement("span");
        cd.className = "di28-mono";
        cd.textContent = formatCountdown(focusState.remainSec);
        compact.append(dot, lbl, cd);
        if (musicSnap.playing) compact.appendChild(buildEq());
      } else if (mode === "music" && musicSnap.track) {
        const mini = document.createElement("span");
        mini.className = "di28-cover-mini";
        mini.style.background = coverGradient(musicSnap.track.title);
        const lbl = document.createElement("span");
        lbl.className = "di28-label";
        lbl.textContent = musicSnap.track.title;
        compact.append(mini, lbl, buildEq());
      } else if (mode === "zen") {
        const dot = document.createElement("span");
        dot.className = "di28-dot";
        const lbl = document.createElement("span");
        lbl.className = "di28-label";
        lbl.textContent = "禅定专注中 · Esc 退出";
        compact.append(dot, lbl);
      } else {
        const dot = document.createElement("span");
        dot.className = "di28-dot";
        const lbl = document.createElement("span");
        lbl.className = "di28-label";
        lbl.textContent = idleLabel;
        compact.append(dot, lbl);
      }
    }

    // 展开面板媒体信息
    const tr = musicSnap.track;
    cover.style.background = coverGradient(tr?.title || "Guandao");
    trackEl.textContent = tr ? tr.title : "暂无播放曲目";
    subEl.textContent = tr
      ? `${tr.artist} · ${fmtTime(musicSnap.time)} / ${fmtTime(musicSnap.duration)}`
      : "点击右侧按钮即可播放背景音乐";
    playBtn.textContent = musicSnap.playing ? "⏸" : "▶";

    // 状态行（手机端可注入自定义待办概览，桌面端显示番茄专注）
    if (bridge.statusRow && !focusState.running) {
      const custom = bridge.statusRow();
      focusText.textContent = custom.text;
      focusBtn.textContent = custom.actionLabel;
      customFocusAction = custom.onAction;
    } else {
      customFocusAction = null;
      if (focusState.running) {
        const pct = clampProgressPct(focusState.totalSec - focusState.remainSec, focusState.totalSec);
        focusText.textContent = `🍅 ${focusState.modeLabel} · 剩余 ${formatCountdown(focusState.remainSec)} (${pct}%)`;
        focusBtn.textContent = "查看专注";
      } else {
        focusText.textContent = "🍅 番茄专注未在计时";
        focusBtn.textContent = "开启专注";
      }
    }

    for (const entry of tileEntries) {
      entry.btn.classList.toggle("is-on", Boolean(entry.spec.isActive?.()));
    }

    const expandedChanged = expanded !== lastExpanded;
    lastExpanded = expanded;

    if (forceGeometry || compactChanged || expandedChanged) {
      syncGeometry();
    }
  };

  const setExpanded = (next: boolean) => {
    island.classList.remove("is-pressing");
    expanded = next;
    if (expanded && activeAlert) {
      activeAlert = null;
      if (alertTimer != null) {
        window.clearTimeout(alertTimer);
        alertTimer = null;
      }
    }
    paint(true);
  };

  // 按压蓄力微缩动效（Apple 物理触感）
  compact.addEventListener("pointerdown", () => {
    if (!expanded) island.classList.add("is-pressing");
  });
  const clearPress = () => island.classList.remove("is-pressing");
  compact.addEventListener("pointerup", clearPress);
  compact.addEventListener("pointercancel", clearPress);
  compact.addEventListener("pointerleave", clearPress);

  compact.addEventListener("click", (e) => {
    e.stopPropagation();
    setExpanded(true);
  });

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setExpanded(false);
  });

  backdrop.addEventListener("click", () => setExpanded(false));

  cover.addEventListener("click", (e) => {
    e.stopPropagation();
    if (bridge.openApp) {
      setExpanded(false);
      bridge.openApp("music");
    } else {
      music.toggle();
    }
  });

  prevBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    void music.prev();
  });
  playBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    music.toggle();
  });
  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    void music.next();
  });

  focusBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setExpanded(false);
    if (customFocusAction) {
      customFocusAction();
    } else {
      bridge.openApp?.("focus");
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && expanded) {
      e.preventDefault();
      e.stopPropagation();
      setExpanded(false);
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === "KeyI" || e.key.toLowerCase() === "i")) {
      e.preventDefault();
      setExpanded(!expanded);
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const onResize = () => syncGeometry();
  window.addEventListener("resize", onResize, { passive: true });

  const unsubMusic = music.subscribe((snap) => {
    musicSnap = snap;
    paint();
  });

  const onFocusTick = (ev: Event) => {
    const detail = (ev as CustomEvent<FocusActivity>).detail;
    if (detail) {
      focusState = detail;
      paint();
    }
  };
  window.addEventListener("guandao:focus-tick", onFocusTick);

  const notify = (alert: IslandAlert) => {
    activeAlert = alert;
    if (alertTimer != null) window.clearTimeout(alertTimer);
    paint(true);
    alertTimer = window.setTimeout(() => {
      activeAlert = null;
      alertTimer = null;
      paint(true);
    }, 3200);
  };

  const onIslandAlert = (ev: Event) => {
    const detail = (ev as CustomEvent<IslandAlert>).detail;
    if (detail?.title) notify(detail);
  };
  window.addEventListener("guandao:island-alert", onIslandAlert);

  const onIslandToggle = () => {
    setExpanded(!expanded);
  };
  window.addEventListener("guandao:island-toggle", onIslandToggle);

  const obs = new MutationObserver(() => paint());
  obs.observe(document.body, { attributes: true, attributeFilter: ["class", "data-os-theme"] });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-m-theme"] });

  paint(true);
  requestAnimationFrame(() => syncGeometry());

  return {
    notify,
    toggleExpand: () => setExpanded(!expanded),
    collapse: () => setExpanded(false),
    refresh: () => paint(true),
    destroy: () => {
      if (alertTimer != null) window.clearTimeout(alertTimer);
      unsubMusic();
      obs.disconnect();
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("guandao:focus-tick", onFocusTick);
      window.removeEventListener("guandao:island-alert", onIslandAlert);
      window.removeEventListener("guandao:island-toggle", onIslandToggle);
      host.remove();
      backdrop.remove();
    },
  };
}
