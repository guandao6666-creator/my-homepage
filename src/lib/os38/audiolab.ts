/**
 * Guandao OS 1.9 · 极光离线音频剪辑与波形工坊（Aurora Audio & Waveform Studio）
 *
 * 100% 浏览器本地离线运行，零外部依赖、零上传、零 HTML/URL 安全汇：
 * - 支持拖放/打开任意本地 MP3 / WAV / M4A / OGG / WebM 音频，或麦克风实时录音，或生成极光演示音频
 * - HiDPI Canvas 交互式波形可视化 + 起止选区（A/B 剪辑点）+ 实时播放选区
 * - DSP 剪辑工具箱：保留选区裁剪、淡入/淡出、峰值响度归一化（-1 dBFS）、音量增减、倒放、撤销一步
 * - 响度诊断仪表（峰值 dBFS、RMS 响度、削波告警、静音占比）
 * - 纯前端 16-bit PCM WAV 二进制编码直出下载
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import {
  analyzeLoudness,
  applyFade,
  applyGainDb,
  cloneChannels,
  computeWaveformPeaks,
  encodeWavPcm16,
  generateDemoAudio,
  normalizePeak,
  reverseChannels,
  sliceChannels,
} from "./audio-engine";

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

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
}

export function renderAudioLabStudio(): string {
  return `<div data-audiolab-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initAudioLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const root = win.querySelector<HTMLElement>("[data-audiolab-root]");
  if (!root) return () => {};
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  let audioCtx: AudioContext | null = null;
  let activeSource: AudioBufferSourceNode | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let recStream: MediaStream | null = null;
  let isRecording = false;
  let playRate = 1.0;

  const demo = generateDemoAudio(44100);
  let fileName = "aurora-chime-demo.wav";
  let sampleRate = demo.sampleRate;
  let channels: Float32Array[] = demo.channels;
  let prevSnapshot: { channels: Float32Array[]; sampleRate: number } | null = null;
  let selStart = 0; // 0..1 normalized
  let selEnd = 1; // 0..1 normalized
  let draggingEdge: "start" | "end" | "new" | null = null;

  function ensureAudioCtx(): AudioContext {
    if (!audioCtx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume();
    return audioCtx;
  }

  function stopPlayback() {
    if (activeSource) {
      try {
        activeSource.stop();
      } catch {
        // already stopped
      }
      activeSource.disconnect();
      activeSource = null;
    }
  }

  function durationSec(): number {
    return (channels[0]?.length || 0) / Math.max(1, sampleRate);
  }

  function pushUndo() {
    prevSnapshot = { channels: cloneChannels(channels), sampleRate };
  }

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:auto;font-size:12.5px;";

  const btnCss =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const primaryCss =
    "padding:6px 14px;border-radius:9px;border:0;background:linear-gradient(135deg,#06b6d4,#6366f1);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";

  const fileInput = h("input", { type: "file", accept: "audio/*" });
  fileInput.style.display = "none";

  async function decodeFile(f: File) {
    try {
      stopPlayback();
      const buf = await f.arrayBuffer();
      const ac = ensureAudioCtx();
      const decoded = await ac.decodeAudioData(buf.slice(0));
      pushUndo();
      sampleRate = decoded.sampleRate;
      const next: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        next.push(new Float32Array(decoded.getChannelData(c)));
      }
      channels = next;
      fileName = f.name;
      selStart = 0;
      selEnd = 1;
      toast(`已解码 ${f.name}（${fmtSec(durationSec())} · ${sampleRate} Hz）`);
      render();
    } catch (err) {
      toast(`解码音频失败：${err instanceof Error ? err.message : "格式不支持"}`);
    }
  }

  fileInput.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    if (f) void decodeFile(f);
    fileInput.value = "";
  });

  shell.addEventListener("dragover", (e) => e.preventDefault());
  shell.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) void decodeFile(f);
  });

  // Top bar
  const topBar = h("div");
  topBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;";
  const leftActs = h("div");
  leftActs.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";

  const openBtn = h("button", { type: "button" }, "📂 打开音频");
  openBtn.style.cssText = btnCss;
  openBtn.addEventListener("click", () => fileInput.click());

  const recBtn = h("button", { type: "button" }, "🎙️ 麦克风录音");
  recBtn.style.cssText = btnCss;
  recBtn.addEventListener("click", async () => {
    if (isRecording) {
      mediaRecorder?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast("当前浏览器环境不支持麦克风录制");
      return;
    }
    try {
      stopPlayback();
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      mediaRecorder = new MediaRecorder(recStream);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        isRecording = false;
        recStream?.getTracks().forEach((t) => t.stop());
        recStream = null;
        recBtn.textContent = "🎙️ 麦克风录音";
        const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || "audio/webm" });
        const f = new File([blob], `voice-memo-${Date.now()}.webm`, { type: blob.type });
        await decodeFile(f);
      };
      mediaRecorder.start();
      isRecording = true;
      recBtn.textContent = "⏹ 停止录音";
      toast("正在录音…再次点击停止并载入波形");
    } catch {
      toast("未能获取麦克风权限");
    }
  });

  const demoBtn = h("button", { type: "button" }, "✨ 演示音频");
  demoBtn.style.cssText = btnCss;
  demoBtn.addEventListener("click", () => {
    stopPlayback();
    pushUndo();
    const d = generateDemoAudio(44100);
    channels = d.channels;
    sampleRate = d.sampleRate;
    fileName = "aurora-chime-demo.wav";
    selStart = 0;
    selEnd = 1;
    toast("已载入极光五声音阶演示音频");
    render();
  });

  const playBtn = h("button", { type: "button" }, "▶ 播放选区");
  playBtn.style.cssText = primaryCss;
  playBtn.addEventListener("click", () => {
    stopPlayback();
    const ac = ensureAudioCtx();
    const dur = durationSec();
    const a = Math.min(selStart, selEnd) * dur;
    const b = Math.max(selStart, selEnd) * dur;
    const sliced = sliceChannels(channels, sampleRate, a, Math.max(a + 0.05, b));
    const buf = ac.createBuffer(sliced.length, sliced[0].length, sampleRate);
    sliced.forEach((ch, idx) => buf.getChannelData(idx).set(ch));
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playRate;
    src.connect(ac.destination);
    src.onended = () => {
      if (activeSource === src) activeSource = null;
    };
    activeSource = src;
    src.start();
  });

  const stopBtn = h("button", { type: "button" }, "⏹ 停止");
  stopBtn.style.cssText = btnCss;
  stopBtn.addEventListener("click", () => stopPlayback());

  const rateSel = h("select");
  rateSel.style.cssText =
    "padding:5px 7px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.35);color:inherit;font:inherit;font-size:12px;";
  for (const r of [0.75, 1.0, 1.25, 1.5, 2.0]) {
    const o = h("option", { value: String(r) }, `${r}x 倍速`);
    if (r === playRate) o.selected = true;
    rateSel.append(o);
  }
  rateSel.addEventListener("change", () => {
    playRate = Number(rateSel.value) || 1;
  });

  leftActs.append(openBtn, recBtn, demoBtn, playBtn, stopBtn, rateSel, fileInput);

  const exportBtn = h("button", { type: "button" }, "⬇ 导出选区 WAV");
  exportBtn.style.cssText = primaryCss;
  exportBtn.addEventListener("click", () => {
    const dur = durationSec();
    const a = Math.min(selStart, selEnd) * dur;
    const b = Math.max(selStart, selEnd) * dur;
    const sliced = sliceChannels(channels, sampleRate, a, Math.max(a + 0.02, b));
    const wavBytes = encodeWavPcm16(sliced, sampleRate);
    const wavBuf = wavBytes.buffer.slice(
      wavBytes.byteOffset,
      wavBytes.byteOffset + wavBytes.byteLength,
    ) as ArrayBuffer;
    const base = fileName.replace(/\.[^.]+$/, "");
    downloadBlob(`${base}-edited.wav`, new Blob([wavBuf], { type: "audio/wav" }));
    toast(`已导出 16-bit WAV（${Math.round(wavBytes.length / 1024)} KB）`);
  });

  topBar.append(leftActs, exportBtn);

  // Waveform Canvas
  const waveCard = h("div");
  waveCard.style.cssText =
    "padding:10px;border-radius:12px;background:#0f172a;border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:6px;";
  const waveHint = h("div", undefined, "在波形上按住鼠标拖动即可框选 A/B 剪辑区间（支持拖放本地音频文件到窗口）");
  waveHint.style.cssText = "font-size:11px;color:#94a3b8;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;";
  const selInfo = h("span");
  waveHint.append(selInfo);

  const canvas = h("canvas");
  canvas.style.cssText = "width:100%;height:190px;display:block;border-radius:8px;cursor:crosshair;";
  waveCard.append(waveHint, canvas);

  function pointerToRatio(e: PointerEvent): number {
    const rect = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  }
  canvas.addEventListener("pointerdown", (e) => {
    const r = pointerToRatio(e);
    if (Math.abs(r - selStart) < 0.025) draggingEdge = "start";
    else if (Math.abs(r - selEnd) < 0.025) draggingEdge = "end";
    else {
      selStart = r;
      selEnd = r;
      draggingEdge = "new";
    }
    canvas.setPointerCapture(e.pointerId);
    drawWave();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!draggingEdge) return;
    const r = pointerToRatio(e);
    if (draggingEdge === "start") selStart = r;
    else selEnd = r;
    drawWave();
  });
  canvas.addEventListener("pointerup", () => {
    if (!draggingEdge) return;
    draggingEdge = null;
    if (Math.abs(selEnd - selStart) < 0.005) {
      selStart = 0;
      selEnd = 1;
    } else if (selStart > selEnd) {
      [selStart, selEnd] = [selEnd, selStart];
    }
    drawWave();
  });

  // DSP Effect Toolbar
  const dspBar = h("div");
  dspBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
  const mkDsp = (label: string, fn: () => void) => {
    const b = h("button", { type: "button" }, label);
    b.style.cssText = btnCss;
    b.addEventListener("click", fn);
    return b;
  };
  dspBar.append(
    mkDsp("✂️ 裁剪保留选区", () => {
      stopPlayback();
      const dur = durationSec();
      const a = Math.min(selStart, selEnd) * dur;
      const b = Math.max(selStart, selEnd) * dur;
      if (b - a < 0.05) {
        toast("选区过短，请至少框选 0.05 秒");
        return;
      }
      pushUndo();
      channels = sliceChannels(channels, sampleRate, a, b);
      selStart = 0;
      selEnd = 1;
      toast(`已裁剪保留 ${fmtSec(b - a)}`);
      render();
    }),
    mkDsp("🌅 淡入淡出 (0.4s)", () => {
      stopPlayback();
      pushUndo();
      channels = applyFade(channels, sampleRate, 0.4, 0.4);
      toast("已施加 0.4s 淡入与淡出包络");
      render();
    }),
    mkDsp("📈 响度归一化 (-1 dBFS)", () => {
      stopPlayback();
      pushUndo();
      channels = normalizePeak(channels, -1.0);
      toast("已完成峰值归一化至 -1.0 dBFS");
      render();
    }),
    mkDsp("🔊 +3 dB", () => {
      stopPlayback();
      pushUndo();
      channels = applyGainDb(channels, 3);
      toast("已增益 +3 dB");
      render();
    }),
    mkDsp("🔉 -3 dB", () => {
      stopPlayback();
      pushUndo();
      channels = applyGainDb(channels, -3);
      toast("已衰减 -3 dB");
      render();
    }),
    mkDsp("⏪ 音频倒放", () => {
      stopPlayback();
      pushUndo();
      channels = reverseChannels(channels);
      toast("已反转音频波形");
      render();
    }),
    mkDsp("↩ 撤销上一步", () => {
      if (!prevSnapshot) {
        toast("没有可撤销的历史记录");
        return;
      }
      stopPlayback();
      channels = prevSnapshot.channels;
      sampleRate = prevSnapshot.sampleRate;
      prevSnapshot = null;
      selStart = 0;
      selEnd = 1;
      toast("已撤销上一步处理");
      render();
    }),
  );

  // Loudness & Diagnostics cards
  const metricsGrid = h("div");
  metricsGrid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;";

  shell.append(topBar, waveCard, dspBar, metricsGrid);
  root.append(shell);

  function drawWave() {
    const W = 820;
    const H = 190;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.fillStyle = "#0b1220";
    g.fillRect(0, 0, W, H);

    // Center zero line
    g.strokeStyle = "rgba(148,163,184,0.2)";
    g.beginPath();
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    g.stroke();

    // Waveform peaks
    const mono = channels[0] || new Float32Array(0);
    const peaks = computeWaveformPeaks(mono, W);
    const a = Math.min(selStart, selEnd);
    const b = Math.max(selStart, selEnd);

    // Highlight selection
    g.fillStyle = "rgba(56,189,248,0.16)";
    g.fillRect(a * W, 0, Math.max(2, (b - a) * W), H);

    for (let x = 0; x < peaks.length; x++) {
      const ratio = x / W;
      const inSel = ratio >= a && ratio <= b;
      g.strokeStyle = inSel ? "#38bdf8" : "#475569";
      const y1 = H / 2 - peaks[x].max * (H * 0.44);
      const y2 = H / 2 - peaks[x].min * (H * 0.44);
      g.beginPath();
      g.moveTo(x + 0.5, y1);
      g.lineTo(x + 0.5, Math.max(y1 + 1, y2));
      g.stroke();
    }

    // Selection edge handles
    g.strokeStyle = "#f59e0b";
    g.lineWidth = 2;
    for (const edge of [a, b]) {
      g.beginPath();
      g.moveTo(edge * W, 0);
      g.lineTo(edge * W, H);
      g.stroke();
    }
    g.lineWidth = 1;

    const dur = durationSec();
    selInfo.textContent = `选区：${fmtSec(a * dur)} → ${fmtSec(b * dur)}（长度 ${fmtSec((b - a) * dur)} / 总长 ${fmtSec(dur)}）`;
  }

  function render() {
    drawWave();
    const loud = analyzeLoudness(channels);
    const cards: Array<[string, string]> = [
      ["文件 / 声道", `${fileName.slice(0, 18)} · ${channels.length}ch`],
      ["采样率 / 时长", `${sampleRate} Hz · ${fmtSec(durationSec())}`],
      ["峰值响度 Peak", `${loud.peakDbfs} dBFS`],
      ["有效响度 RMS", `${loud.rmsDbfs} dBFS`],
      ["削波样本检测", loud.clippingSamples > 0 ? `⚠️ ${loud.clippingSamples} 处削波` : "✅ 无削波"],
      ["静音占比", `${loud.silenceRatio}%`],
    ];
    metricsGrid.replaceChildren();
    for (const [k, v] of cards) {
      const c = h("div");
      c.style.cssText =
        "padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.2);";
      const kl = h("div", undefined, k);
      kl.style.cssText = "font-size:11px;opacity:.72;";
      const vl = h("strong", undefined, v);
      vl.style.cssText = "font-size:12.5px;display:block;margin-top:2px;font-variant-numeric:tabular-nums;";
      c.append(kl, vl);
      metricsGrid.append(c);
    }
  }

  render();

  return () => {
    stopPlayback();
    recStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) void audioCtx.close();
  };
}
