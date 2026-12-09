/**
 * Guandao OS 1.3 · Breathe & Ambience（呼吸放松与白噪音工坊）
 *
 * 结合科学呼吸节律引导 + 4 轨可混音纯 Web Audio 实时声景：
 * - 4 套呼吸模式：4-7-8 助眠 / 4-4-4-4 箱式专注 / 5-5 减压平衡 / 活力唤醒
 * - 4 轨实时合成环境音：雨声粉红噪 / 海浪潮汐 / 森林微风 / 深空低频嗡鸣（各自独立音量）
 * - 本地统计累计呼吸轮次，完成循环联动灵动岛
 * - 零 innerHTML，纯 DOM 构建
 */

import type { Ctx } from "../os14/core";

export interface BreathPhase {
  label: string;
  seconds: number;
  scale: number;
}

export interface BreathPattern {
  id: string;
  name: string;
  desc: string;
  phases: BreathPhase[];
}

export const BREATH_STORAGE_KEY = "guandao.os32.breathe.v1";

export const BREATH_PATTERNS: BreathPattern[] = [
  {
    id: "box",
    name: "4-4-4-4 箱式专注",
    desc: "快速平复情绪、进入心流状态",
    phases: [
      { label: "吸气", seconds: 4, scale: 1.32 },
      { label: "屏息", seconds: 4, scale: 1.32 },
      { label: "呼气", seconds: 4, scale: 0.82 },
      { label: "停顿", seconds: 4, scale: 0.82 },
    ],
  },
  {
    id: "sleep478",
    name: "4-7-8 助眠放松",
    desc: "睡前减缓心率与神经紧张",
    phases: [
      { label: "吸气", seconds: 4, scale: 1.35 },
      { label: "屏息", seconds: 7, scale: 1.35 },
      { label: "缓缓呼气", seconds: 8, scale: 0.78 },
    ],
  },
  {
    id: "calm55",
    name: "5-5 平衡减压",
    desc: "午休或工作间隙的温和节律",
    phases: [
      { label: "吸气", seconds: 5, scale: 1.3 },
      { label: "呼气", seconds: 5, scale: 0.82 },
    ],
  },
  {
    id: "energy",
    name: "3-2 活力唤醒",
    desc: "轻快提神、打破午后犯困",
    phases: [
      { label: "深吸气", seconds: 3, scale: 1.28 },
      { label: "轻呼气", seconds: 2, scale: 0.86 },
    ],
  },
];

export type SoundTrackId = "rain" | "ocean" | "wind" | "space";

export const AMBIENCE_TRACKS: Array<{ id: SoundTrackId; label: string; emoji: string; freq: number }> = [
  { id: "rain", label: "细雨白噪", emoji: "🌧️", freq: 1100 },
  { id: "ocean", label: "海浪潮汐", emoji: "🌊", freq: 380 },
  { id: "wind", label: "林间微风", emoji: "🍃", freq: 680 },
  { id: "space", label: "深空嗡鸣", emoji: "🌌", freq: 120 },
];

export function patternCycleSeconds(pattern: BreathPattern): number {
  return pattern.phases.reduce((sum, p) => sum + p.seconds, 0);
}

/** 计算周期内某时刻（秒）所处的阶段与剩余秒数。 */
export function resolveBreathState(pattern: BreathPattern, elapsedSec: number): {
  phaseIndex: number;
  phase: BreathPhase;
  remainingSec: number;
} {
  const total = Math.max(1, patternCycleSeconds(pattern));
  let pos = ((elapsedSec % total) + total) % total;
  for (let i = 0; i < pattern.phases.length; i += 1) {
    const phase = pattern.phases[i];
    if (pos < phase.seconds) {
      return { phaseIndex: i, phase, remainingSec: Math.ceil(phase.seconds - pos) };
    }
    pos -= phase.seconds;
  }
  const last = pattern.phases[pattern.phases.length - 1];
  return { phaseIndex: pattern.phases.length - 1, phase: last, remainingSec: last.seconds };
}

function loadCompletedCycles(): number {
  try {
    const raw = JSON.parse(localStorage.getItem(BREATH_STORAGE_KEY) || "null") as { cycles?: number } | null;
    return Math.max(0, Number(raw?.cycles) || 0);
  } catch {
    return 0;
  }
}

function saveCompletedCycles(cycles: number): void {
  try {
    localStorage.setItem(BREATH_STORAGE_KEY, JSON.stringify({ cycles }));
  } catch {
    // 忽略配额异常
  }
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

export function mountBreatheApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let pattern = BREATH_PATTERNS[0];
  let running = false;
  let elapsed = 0;
  let completedCycles = loadCompletedCycles();
  let timerId: number | null = null;
  let audioCtx: AudioContext | null = null;
  const trackGains = new Map<SoundTrackId, GainNode>();
  const volumes: Record<SoundTrackId, number> = { rain: 0, ocean: 0, wind: 0, space: 0 };

  const ensureAmbienceAudio = () => {
    if (audioCtx) {
      if (audioCtx.state === "suspended") void audioCtx.resume();
      return audioCtx;
    }
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    audioCtx = new AudioCtor();

    // 生成 2 秒循环噪声缓冲
    const len = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.96 * b0 + white * 0.04;
      data[i] = b0 * 3.5;
    }

    for (const track of AMBIENCE_TRACKS) {
      const gain = audioCtx.createGain();
      gain.gain.value = 0;
      gain.connect(audioCtx.destination);
      if (track.id === "space") {
        const osc = audioCtx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = track.freq;
        osc.connect(gain);
        osc.start();
      } else {
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = audioCtx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = track.freq;
        src.connect(filter);
        filter.connect(gain);
        src.start();
      }
      trackGains.set(track.id, gain);
    }
    return audioCtx;
  };

  const stopAllAudio = () => {
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
      trackGains.clear();
    }
  };

  const wrap = el("div", { class: "os32-breathe" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:14px;height:100%;padding:14px 18px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  // 顶部模式选择
  const modeRow = el("div");
  modeRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;";
  const modeButtons = new Map<string, HTMLButtonElement>();
  const styleModes = () => {
    for (const p of BREATH_PATTERNS) {
      const b = modeButtons.get(p.id);
      if (!b) continue;
      const active = p.id === pattern.id;
      b.style.cssText = active
        ? "padding:6px 12px;border-radius:999px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-size:12px;font-weight:700;cursor:pointer;"
        : "padding:6px 12px;border-radius:999px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
    }
  };
  for (const p of BREATH_PATTERNS) {
    const b = el("button", { type: "button" }, p.name);
    b.addEventListener("click", () => {
      pattern = p;
      elapsed = 0;
      descLine.textContent = p.desc;
      styleModes();
      paintBreath();
    });
    modeButtons.set(p.id, b);
    modeRow.append(b);
  }
  styleModes();

  const descLine = el("div", undefined, pattern.desc);
  descLine.style.cssText = "text-align:center;font-size:12px;opacity:.78;";

  // 中央呼吸光环
  const stage = el("div");
  stage.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:14px;padding:8px 0;";

  const orb = el("div");
  orb.style.cssText =
    "width:152px;height:152px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:radial-gradient(circle at 30% 30%,rgba(56,189,248,.65),rgba(129,140,248,.38) 65%,rgba(15,23,42,.35));box-shadow:0 0 42px rgba(56,189,248,.28),inset 0 0 24px rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.28);transition:transform 0.9s cubic-bezier(.22,1,.36,1);";
  const phaseLabel = el("div", undefined, "准备开始");
  phaseLabel.style.cssText = "font-size:20px;font-weight:800;";
  const secLabel = el("div", undefined, `${patternCycleSeconds(pattern)} 秒 / 轮`);
  secLabel.style.cssText = "font-size:12.5px;opacity:.85;";
  orb.append(phaseLabel, secLabel);

  const toggleBtn = el("button", { type: "button" }, "▶ 开始呼吸放松");
  toggleBtn.style.cssText =
    "padding:9px 22px;border-radius:12px;border:none;background:linear-gradient(135deg,#38bdf8,#34d399);color:#0f172a;font-size:13.5px;font-weight:800;cursor:pointer;";

  const cycleStat = el("div", undefined, `累计已完成 ${completedCycles} 轮深呼吸`);
  cycleStat.style.cssText = "font-size:12px;opacity:.75;";

  stage.append(orb, toggleBtn, cycleStat);

  const paintBreath = () => {
    if (!running) {
      phaseLabel.textContent = "准备开始";
      secLabel.textContent = `${patternCycleSeconds(pattern)} 秒 / 轮`;
      orb.style.transform = "scale(1)";
      return;
    }
    const st = resolveBreathState(pattern, elapsed);
    phaseLabel.textContent = st.phase.label;
    secLabel.textContent = `${st.remainingSec}s`;
    orb.style.transform = `scale(${st.phase.scale})`;
  };

  const stopTimer = () => {
    running = false;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    toggleBtn.textContent = "▶ 开始呼吸放松";
    paintBreath();
  };

  toggleBtn.addEventListener("click", () => {
    if (running) {
      stopTimer();
      return;
    }
    running = true;
    elapsed = 0;
    toggleBtn.textContent = "⏹ 停止放松";
    paintBreath();
    const cycleLen = patternCycleSeconds(pattern);
    timerId = window.setInterval(() => {
      if (!root.isConnected) {
        stopTimer();
        stopAllAudio();
        return;
      }
      elapsed += 1;
      if (elapsed > 0 && elapsed % cycleLen === 0) {
        completedCycles += 1;
        saveCompletedCycles(completedCycles);
        cycleStat.textContent = `累计已完成 ${completedCycles} 轮深呼吸`;
        window.dispatchEvent(
          new CustomEvent("guandao:island-toast", {
            detail: { title: "呼吸放松工坊", body: `完成第 ${completedCycles} 轮「${pattern.name}」`, accent: "#34d399" },
          }),
        );
      }
      paintBreath();
    }, 1000);
  });

  // 4 轨环境白噪音混音器
  const mixer = el("div");
  mixer.style.cssText =
    "padding:12px 14px;border-radius:14px;background:rgba(15,23,42,.4);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:8px;";
  const mixHead = el("div");
  mixHead.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:700;";
  mixHead.append(el("span", undefined, "🎧 环境声景混音台（纯本地实时合成）"));
  const muteBtn = el("button", { type: "button" }, "一键静音");
  muteBtn.style.cssText =
    "padding:3px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:transparent;color:inherit;font-size:11px;cursor:pointer;";
  mixHead.append(muteBtn);
  mixer.append(mixHead);

  const sliders: Array<{ id: SoundTrackId; input: HTMLInputElement; val: HTMLElement }> = [];
  for (const track of AMBIENCE_TRACKS) {
    const row = el("label");
    row.style.cssText = "display:grid;grid-template-columns:110px 1fr 38px;gap:8px;align-items:center;font-size:12px;";
    const name = el("span", undefined, `${track.emoji} ${track.label}`);
    const input = el("input", { type: "range", min: "0", max: "100", value: "0" });
    input.style.cssText = "accent-color:#38bdf8;";
    const val = el("span", undefined, "0%");
    val.style.cssText = "text-align:right;opacity:.75;";
    input.addEventListener("input", () => {
      const pct = Number(input.value) || 0;
      volumes[track.id] = pct / 100;
      val.textContent = `${pct}%`;
      const ac = ensureAmbienceAudio();
      const gain = trackGains.get(track.id);
      if (ac && gain) {
        gain.gain.setTargetAtTime(volumes[track.id] * 0.25, ac.currentTime, 0.08);
      }
    });
    sliders.push({ id: track.id, input, val });
    row.append(name, input, val);
    mixer.append(row);
  }

  muteBtn.addEventListener("click", () => {
    for (const s of sliders) {
      s.input.value = "0";
      s.val.textContent = "0%";
      volumes[s.id] = 0;
      const gain = trackGains.get(s.id);
      if (audioCtx && gain) gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05);
    }
    ctx.toast("环境声景已静音");
  });

  wrap.append(modeRow, descLine, stage, mixer);
  root.append(wrap);
}

export const renderBreatheStudio = () =>
  `<div class="os32-host" data-os32-breathe style="height:100%;overflow:hidden;"></div>`;

export const initBreatheStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os32-breathe]") || win;
  mountBreatheApp(host, ctx);
};
