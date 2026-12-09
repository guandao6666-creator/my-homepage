/**
 * Guandao OS 1.2 · Starlight Synth（星光合成器 & 节拍鼓机）
 *
 * 纯 Web Audio API 实时合成器与 4 轨 8 步电子鼓机，零外部音频依赖、离线可用：
 * - 13 键可弹奏合成器键盘（鼠标/触控 + 电脑键盘 A~K 实时弹奏）
 * - 4 种音色：温暖电钢 / 复古方波 / 星空合成垫 / 8-bit 芯片
 * - 4 轨 × 8 步电子鼓机（底鼓 Kick / 军鼓 Snare / 踩镲 Hi-Hat / 星空琶音 Arp）
 * - 3 套开箱即用的节奏预设（Lo-Fi 午后 / 赛博夜行 / 晴空流行）+ BPM 调节
 * - 实时 Canvas 律动波形可视化 + 节奏配置 JSON 导出与恢复
 * - 零 innerHTML，全部采用纯 DOM API 构建
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export type SynthVoiceId = "electric" | "retro" | "starlight" | "chiptune";
export type TrackId = "kick" | "snare" | "hihat" | "arp";

export interface SynthNote {
  name: string;
  midi: number;
  freq: number;
  black: boolean;
  keyHint: string;
}

export interface SynthPatch {
  version: 1;
  name: string;
  bpm: number;
  voice: SynthVoiceId;
  steps: Record<TrackId, boolean[]>;
}

export const SYNTH_STORAGE_KEY = "guandao.os31.synth.v1";

export const SYNTH_VOICES: Array<{ id: SynthVoiceId; label: string; wave: OscillatorType; decay: number }> = [
  { id: "electric", label: "温暖电钢", wave: "triangle", decay: 0.48 },
  { id: "retro", label: "复古方波", wave: "sawtooth", decay: 0.34 },
  { id: "starlight", label: "星空合成垫", wave: "sine", decay: 0.72 },
  { id: "chiptune", label: "8-bit 芯片", wave: "square", decay: 0.22 },
];

export const TRACK_META: Array<{ id: TrackId; label: string; color: string }> = [
  { id: "kick", label: "底鼓 Kick", color: "#38bdf8" },
  { id: "snare", label: "军鼓 Snare", color: "#f472b6" },
  { id: "hihat", label: "踩镲 Hat", color: "#fbbf24" },
  { id: "arp", label: "星空 Arp", color: "#a78bfa" },
];

export const midiToFreq = (midi: number): number =>
  Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;

export const SYNTH_NOTES: SynthNote[] = [
  { name: "C4", midi: 60, freq: midiToFreq(60), black: false, keyHint: "A" },
  { name: "C#4", midi: 61, freq: midiToFreq(61), black: true, keyHint: "W" },
  { name: "D4", midi: 62, freq: midiToFreq(62), black: false, keyHint: "S" },
  { name: "D#4", midi: 63, freq: midiToFreq(63), black: true, keyHint: "E" },
  { name: "E4", midi: 64, freq: midiToFreq(64), black: false, keyHint: "D" },
  { name: "F4", midi: 65, freq: midiToFreq(65), black: false, keyHint: "F" },
  { name: "F#4", midi: 66, freq: midiToFreq(66), black: true, keyHint: "T" },
  { name: "G4", midi: 67, freq: midiToFreq(67), black: false, keyHint: "G" },
  { name: "G#4", midi: 68, freq: midiToFreq(68), black: true, keyHint: "Y" },
  { name: "A4", midi: 69, freq: midiToFreq(69), black: false, keyHint: "H" },
  { name: "A#4", midi: 70, freq: midiToFreq(70), black: true, keyHint: "U" },
  { name: "B4", midi: 71, freq: midiToFreq(71), black: false, keyHint: "J" },
  { name: "C5", midi: 72, freq: midiToFreq(72), black: false, keyHint: "K" },
];

const toBool8 = (bits: string): boolean[] =>
  Array.from({ length: 8 }, (_, i) => bits[i] === "1");

export const SYNTH_PRESETS: Record<string, SynthPatch> = {
  lofi: {
    version: 1,
    name: "Lo-Fi 午后",
    bpm: 88,
    voice: "electric",
    steps: {
      kick: toBool8("10010010"),
      snare: toBool8("00100010"),
      hihat: toBool8("11111111"),
      arp: toBool8("10001010"),
    },
  },
  cyber: {
    version: 1,
    name: "赛博夜行",
    bpm: 118,
    voice: "retro",
    steps: {
      kick: toBool8("10101010"),
      snare: toBool8("00100010"),
      hihat: toBool8("10111011"),
      arp: toBool8("11011010"),
    },
  },
  sunny: {
    version: 1,
    name: "晴空流行",
    bpm: 104,
    voice: "starlight",
    steps: {
      kick: toBool8("10001010"),
      snare: toBool8("00100010"),
      hihat: toBool8("10101011"),
      arp: toBool8("10100101"),
    },
  },
};

const ARP_FREQS = [261.63, 329.63, 392.0, 493.88, 523.25, 440.0, 392.0, 329.63];

export function clampBpm(raw: number): number {
  const n = Math.round(Number(raw) || 96);
  return Math.max(60, Math.min(180, n));
}

export function clonePatch(patch: SynthPatch): SynthPatch {
  return {
    version: 1,
    name: patch.name,
    bpm: clampBpm(patch.bpm),
    voice: patch.voice,
    steps: {
      kick: [...patch.steps.kick],
      snare: [...patch.steps.snare],
      hihat: [...patch.steps.hihat],
      arp: [...patch.steps.arp],
    },
  };
}

export function parseSynthPatch(raw: unknown): SynthPatch | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<SynthPatch>;
  const voice = SYNTH_VOICES.some((v) => v.id === obj.voice) ? (obj.voice as SynthVoiceId) : "electric";
  const bpm = clampBpm(Number(obj.bpm ?? 96));
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 40) : "自定义节拍";
  const rawSteps = obj.steps as Partial<Record<TrackId, unknown>> | undefined;
  const normTrack = (id: TrackId): boolean[] => {
    const arr = rawSteps?.[id];
    if (!Array.isArray(arr)) return Array(8).fill(false);
    return Array.from({ length: 8 }, (_, i) => Boolean(arr[i]));
  };
  return {
    version: 1,
    name,
    bpm,
    voice,
    steps: {
      kick: normTrack("kick"),
      snare: normTrack("snare"),
      hihat: normTrack("hihat"),
      arp: normTrack("arp"),
    },
  };
}

function loadSavedPatch(): SynthPatch {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNTH_STORAGE_KEY) || "null");
    return parseSynthPatch(raw) || clonePatch(SYNTH_PRESETS.lofi);
  } catch {
    return clonePatch(SYNTH_PRESETS.lofi);
  }
}

function savePatch(patch: SynthPatch): void {
  try {
    localStorage.setItem(SYNTH_STORAGE_KEY, JSON.stringify(patch));
  } catch {
    // 忽略配额异常
  }
}

/* ============================================================
   DOM & Web Audio 渲染
   ============================================================ */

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

export function mountSynthApp(root: HTMLElement, ctx: Ctx): void {
  root.replaceChildren();
  root.style.height = "100%";

  let patch = loadSavedPatch();
  let playing = false;
  let currentStep = -1;
  let timerId: number | null = null;
  let rafId: number | null = null;
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;

  const ensureAudio = (): AudioContext | null => {
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return null;
        audioCtx = new AudioCtor();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.connect(audioCtx.destination);
      }
      if (audioCtx.state === "suspended") {
        void audioCtx.resume();
      }
      return audioCtx;
    } catch {
      return null;
    }
  };

  const getNoiseBuffer = (ac: AudioContext): AudioBuffer => {
    if (noiseBuffer) return noiseBuffer;
    const len = Math.floor(ac.sampleRate * 0.25);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    return buf;
  };

  const playNote = (freq: number, gainPeak = 0.22, voiceOverride?: SynthVoiceId): void => {
    const ac = ensureAudio();
    if (!ac || !analyser) return;
    const now = ac.currentTime;
    const voice = SYNTH_VOICES.find((v) => v.id === (voiceOverride || patch.voice)) || SYNTH_VOICES[0];
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = voice.wave;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + voice.decay);
    osc.connect(gain);
    gain.connect(analyser);
    osc.start(now);
    osc.stop(now + voice.decay + 0.04);
  };

  const playDrum = (track: TrackId, stepIndex: number): void => {
    const ac = ensureAudio();
    if (!ac || !analyser) return;
    const now = ac.currentTime;
    if (track === "kick") {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(analyser);
      osc.start(now);
      osc.stop(now + 0.22);
      return;
    }
    if (track === "snare") {
      const src = ac.createBufferSource();
      src.buffer = getNoiseBuffer(ac);
      const filter = ac.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(analyser);
      src.start(now);
      src.stop(now + 0.15);
      return;
    }
    if (track === "hihat") {
      const src = ac.createBufferSource();
      src.buffer = getNoiseBuffer(ac);
      const filter = ac.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 6500;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(analyser);
      src.start(now);
      src.stop(now + 0.06);
      return;
    }
    if (track === "arp") {
      playNote(ARP_FREQS[stepIndex % ARP_FREQS.length], 0.16, patch.voice);
    }
  };

  /* ---------------- 布局骨架 ---------------- */
  const wrap = el("div", { class: "os31-synth" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:12px;height:100%;padding:14px 16px;box-sizing:border-box;overflow:auto;color:var(--os-ink,#f8fafc);";

  // 顶部控制栏
  const header = el("div");
  header.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between;";

  const leftBar = el("div");
  leftBar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;";

  const playBtn = el("button", { type: "button", class: "os31-btn-primary" }, "▶ 播放节拍");
  playBtn.style.cssText =
    "padding:7px 14px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#818cf8);color:#0f172a;font-weight:700;cursor:pointer;";

  const bpmWrap = el("label");
  bpmWrap.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:12px;opacity:.9;";
  const bpmLabel = el("span", undefined, `BPM ${patch.bpm}`);
  const bpmInput = el("input", { type: "range", min: "60", max: "180", value: String(patch.bpm) });
  bpmInput.style.cssText = "width:96px;accent-color:#38bdf8;";
  bpmWrap.append(bpmLabel, bpmInput);

  const voiceSelect = el("select");
  voiceSelect.style.cssText =
    "padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
  for (const v of SYNTH_VOICES) {
    const opt = el("option", { value: v.id }, `音色：${v.label}`);
    if (v.id === patch.voice) opt.selected = true;
    voiceSelect.append(opt);
  }

  leftBar.append(playBtn, bpmWrap, voiceSelect);

  const rightBar = el("div");
  rightBar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;";

  for (const [presetKey, preset] of Object.entries(SYNTH_PRESETS)) {
    const pBtn = el("button", { type: "button", "data-preset": presetKey }, preset.name);
    pBtn.style.cssText =
      "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
    pBtn.addEventListener("click", () => {
      patch = clonePatch(preset);
      bpmInput.value = String(patch.bpm);
      bpmLabel.textContent = `BPM ${patch.bpm}`;
      voiceSelect.value = patch.voice;
      savePatch(patch);
      renderGrid();
      if (playing) restartTimer();
      ctx.toast(`已载入节奏预设：${preset.name} (${preset.bpm} BPM)`);
    });
    rightBar.append(pBtn);
  }

  const clearBtn = el("button", { type: "button" }, "清空");
  clearBtn.style.cssText =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.22);background:transparent;color:inherit;font-size:12px;cursor:pointer;";
  clearBtn.addEventListener("click", () => {
    for (const t of TRACK_META) patch.steps[t.id] = Array(8).fill(false);
    savePatch(patch);
    renderGrid();
    ctx.toast("已清空所有节拍轨");
  });

  const exportBtn = el("button", { type: "button" }, "导出 JSON");
  exportBtn.style.cssText =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.12);color:inherit;font-size:12px;cursor:pointer;";
  exportBtn.addEventListener("click", () => {
    downloadBlob("starlight-synth-patch.json", new Blob([JSON.stringify(patch, null, 2)], { type: "application/json" }));
    ctx.toast("已导出星光合成器节拍配置");
  });

  rightBar.append(clearBtn, exportBtn);
  header.append(leftBar, rightBar);

  // 实时波形画布
  const canvas = el("canvas", { width: "680", height: "72" });
  canvas.style.cssText =
    "width:100%;height:72px;border-radius:12px;background:rgba(15,23,42,.5);border:1px solid rgba(148,163,184,.18);display:block;";
  const c2d = canvas.getContext("2d");

  const drawWave = () => {
    if (!c2d) return;
    const w = canvas.width;
    const h = canvas.height;
    c2d.clearRect(0, 0, w, h);
    if (!analyser) {
      c2d.strokeStyle = "rgba(129,140,248,.4)";
      c2d.lineWidth = 2;
      c2d.beginPath();
      c2d.moveTo(0, h / 2);
      c2d.lineTo(w, h / 2);
      c2d.stroke();
      return;
    }
    const buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(buf);
    const grad = c2d.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#38bdf8");
    grad.addColorStop(0.5, "#a78bfa");
    grad.addColorStop(1, "#f472b6");
    c2d.strokeStyle = grad;
    c2d.lineWidth = 2.2;
    c2d.beginPath();
    const slice = w / buf.length;
    for (let i = 0; i < buf.length; i += 1) {
      const y = (buf[i] / 128) * (h / 2);
      if (i === 0) c2d.moveTo(0, y);
      else c2d.lineTo(i * slice, y);
    }
    c2d.stroke();
    if (playing) {
      rafId = requestAnimationFrame(drawWave);
    }
  };
  drawWave();

  // 4×8 鼓机矩阵
  const gridBox = el("div");
  gridBox.style.cssText =
    "display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:14px;background:rgba(15,23,42,.38);border:1px solid rgba(148,163,184,.18);";

  const stepButtons: Record<TrackId, HTMLButtonElement[]> = {
    kick: [],
    snare: [],
    hihat: [],
    arp: [],
  };

  const renderGrid = () => {
    gridBox.replaceChildren();
    for (const t of TRACK_META) {
      stepButtons[t.id] = [];
      const row = el("div");
      row.style.cssText = "display:grid;grid-template-columns:92px repeat(8,1fr);gap:6px;align-items:center;";
      const lbl = el("span", undefined, t.label);
      lbl.style.cssText = `font-size:12px;font-weight:600;color:${t.color};`;
      row.append(lbl);
      for (let i = 0; i < 8; i += 1) {
        const active = Boolean(patch.steps[t.id][i]);
        const btn = el("button", {
          type: "button",
          "aria-label": `${t.label} 第 ${i + 1} 步`,
          "aria-pressed": active ? "true" : "false",
        }, String(i + 1));
        btn.style.cssText = `height:34px;border-radius:8px;border:1px solid ${active ? t.color : "rgba(148,163,184,.22)"};background:${active ? t.color : "rgba(255,255,255,.05)"};color:${active ? "#0f172a" : "rgba(248,250,252,.65)"};font-weight:700;font-size:11px;cursor:pointer;transition:transform .12s ease,opacity .12s ease;`;
        btn.addEventListener("click", () => {
          patch.steps[t.id][i] = !patch.steps[t.id][i];
          savePatch(patch);
          if (patch.steps[t.id][i]) playDrum(t.id, i);
          renderGrid();
        });
        stepButtons[t.id].push(btn);
        row.append(btn);
      }
      gridBox.append(row);
    }
  };
  renderGrid();

  const highlightStep = (step: number) => {
    for (const t of TRACK_META) {
      stepButtons[t.id].forEach((btn, idx) => {
        btn.style.transform = idx === step ? "scale(1.08)" : "scale(1)";
        btn.style.boxShadow = idx === step ? `0 0 0 2px ${t.color}` : "none";
      });
    }
  };

  const stopSequencer = () => {
    playing = false;
    currentStep = -1;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    playBtn.textContent = "▶ 播放节拍";
    highlightStep(-1);
  };

  const restartTimer = () => {
    if (timerId !== null) window.clearInterval(timerId);
    const intervalMs = Math.round((60_000 / patch.bpm) / 2); // 8 分音符步进
    timerId = window.setInterval(() => {
      if (!root.isConnected) {
        stopSequencer();
        return;
      }
      currentStep = (currentStep + 1) % 8;
      highlightStep(currentStep);
      for (const t of TRACK_META) {
        if (patch.steps[t.id][currentStep]) playDrum(t.id, currentStep);
      }
    }, intervalMs);
  };

  playBtn.addEventListener("click", () => {
    if (playing) {
      stopSequencer();
      return;
    }
    ensureAudio();
    playing = true;
    playBtn.textContent = "⏹ 停止节拍";
    restartTimer();
    drawWave();
    window.dispatchEvent(
      new CustomEvent("guandao:island-toast", {
        detail: { title: "星光合成器", body: `${patch.name} · ${patch.bpm} BPM`, accent: "#818cf8" },
      }),
    );
  });

  bpmInput.addEventListener("input", () => {
    patch.bpm = clampBpm(Number(bpmInput.value));
    bpmLabel.textContent = `BPM ${patch.bpm}`;
    savePatch(patch);
    if (playing) restartTimer();
  });

  voiceSelect.addEventListener("change", () => {
    patch.voice = voiceSelect.value as SynthVoiceId;
    savePatch(patch);
    playNote(523.25, 0.2);
  });

  // 合成器钢琴键盘
  const pianoHint = el(
    "div",
    undefined,
    "🎹 演奏键盘（支持点击或按电脑键盘 A S D F G H J K 弹奏）",
  );
  pianoHint.style.cssText = "font-size:12px;opacity:.8;";

  const pianoRow = el("div");
  pianoRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";

  const keyButtons = new Map<string, HTMLButtonElement>();
  for (const note of SYNTH_NOTES) {
    const kBtn = el("button", { type: "button", "data-note": note.name });
    kBtn.style.cssText = note.black
      ? "flex:0 0 42px;height:68px;border-radius:10px;border:1px solid rgba(148,163,184,.3);background:linear-gradient(180deg,#1e293b,#0f172a);color:#e2e8f0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:6px;font-size:11px;cursor:pointer;"
      : "flex:1 1 46px;min-width:44px;height:86px;border-radius:10px;border:1px solid rgba(148,163,184,.35);background:linear-gradient(180deg,rgba(248,250,252,.92),rgba(226,232,240,.84));color:#0f172a;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:8px;font-size:11px;font-weight:700;cursor:pointer;";
    const topLabel = el("span", undefined, note.name);
    const keyBadge = el("span", undefined, note.keyHint);
    keyBadge.style.cssText = "font-size:10px;opacity:.65;margin-top:2px;";
    kBtn.append(topLabel, keyBadge);

    const trigger = () => {
      playNote(note.freq, 0.24);
      if (!playing) drawWave();
      kBtn.style.transform = "translateY(2px) scale(0.97)";
      window.setTimeout(() => {
        kBtn.style.transform = "";
      }, 110);
    };
    kBtn.addEventListener("pointerdown", trigger);
    keyButtons.set(note.keyHint.toLowerCase(), kBtn);
    pianoRow.append(kBtn);
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
    const winEl = root.closest(".win");
    if (winEl && !winEl.classList.contains("focused")) return;
    const btn = keyButtons.get(e.key.toLowerCase());
    if (btn) {
      btn.dispatchEvent(new Event("pointerdown"));
    }
  };
  window.addEventListener("keydown", onKeyDown);

  wrap.append(header, canvas, gridBox, pianoHint, pianoRow);
  root.append(wrap);
}

export const renderSynthStudio = () =>
  `<div class="os31-host" data-os31-synth style="height:100%;overflow:hidden;"></div>`;

export const initSynthStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os31-synth]") || win;
  mountSynthApp(host, ctx);
};
