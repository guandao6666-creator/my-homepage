/**
 * Guandao OS 1.9 · 纯 TypeScript 离线音频 DSP 与 PCM-16 WAV 二进制编码引擎
 *
 * 100% 本地离线运算，零外部依赖：
 * - 精准区间裁剪、淡入/淡出包络、峰值响度归一化（Peak Normalize to dBFS）、倒放
 * - 响度诊断（Peak dBFS / RMS dBFS / 削波样本数 / 静音占比）
 * - 高精度波形峰谷下采样（Waveform Peaks）
 * - 标准 RIFF / WAVE 16-bit PCM 二进制文件编码器
 */

export interface AudioLoudness {
  peak: number;
  peakDbfs: number;
  rms: number;
  rmsDbfs: number;
  clippingSamples: number;
  silenceRatio: number;
}

export interface WaveformBucket {
  min: number;
  max: number;
}

export function ampToDbfs(amp: number): number {
  if (amp <= 1e-6) return -120;
  return Math.round(20 * Math.log10(amp) * 10) / 10;
}

export function cloneChannels(channels: Float32Array[]): Float32Array[] {
  return channels.map((ch) => new Float32Array(ch));
}

export function sliceChannels(
  channels: Float32Array[],
  sampleRate: number,
  startSec: number,
  endSec: number,
): Float32Array[] {
  if (!channels.length) return [];
  const total = channels[0].length;
  const s = Math.max(0, Math.min(total, Math.floor(startSec * sampleRate)));
  const e = Math.max(s + 1, Math.min(total, Math.floor(endSec * sampleRate)));
  return channels.map((ch) => ch.slice(s, e));
}

export function applyFade(
  channels: Float32Array[],
  sampleRate: number,
  fadeInSec: number,
  fadeOutSec: number,
): Float32Array[] {
  const out = cloneChannels(channels);
  if (!out.length) return out;
  const len = out[0].length;
  const inSamples = Math.min(len, Math.max(0, Math.floor(fadeInSec * sampleRate)));
  const outSamples = Math.min(len, Math.max(0, Math.floor(fadeOutSec * sampleRate)));

  for (const ch of out) {
    for (let i = 0; i < inSamples; i++) {
      ch[i] *= i / Math.max(1, inSamples);
    }
    for (let i = 0; i < outSamples; i++) {
      const idx = len - 1 - i;
      ch[idx] *= i / Math.max(1, outSamples);
    }
  }
  return out;
}

export function normalizePeak(channels: Float32Array[], targetDbfs = -1.0): Float32Array[] {
  const out = cloneChannels(channels);
  let maxPeak = 0;
  for (const ch of out) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxPeak) maxPeak = a;
    }
  }
  if (maxPeak < 1e-6) return out;
  const targetAmp = Math.min(0.999, Math.pow(10, targetDbfs / 20));
  const gain = targetAmp / maxPeak;
  for (const ch of out) {
    for (let i = 0; i < ch.length; i++) {
      ch[i] = Math.max(-1, Math.min(1, ch[i] * gain));
    }
  }
  return out;
}

export function reverseChannels(channels: Float32Array[]): Float32Array[] {
  return channels.map((ch) => {
    const rev = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) rev[i] = ch[ch.length - 1 - i];
    return rev;
  });
}

export function applyGainDb(channels: Float32Array[], gainDb: number): Float32Array[] {
  const factor = Math.pow(10, gainDb / 20);
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      out[i] = Math.max(-1, Math.min(1, ch[i] * factor));
    }
    return out;
  });
}

export function analyzeLoudness(channels: Float32Array[]): AudioLoudness {
  let peak = 0;
  let sumSq = 0;
  let total = 0;
  let clippingSamples = 0;
  let silentSamples = 0;

  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
      if (a >= 0.995) clippingSamples++;
      if (a < 0.004) silentSamples++;
      sumSq += ch[i] * ch[i];
      total++;
    }
  }
  const rms = total ? Math.sqrt(sumSq / total) : 0;
  return {
    peak,
    peakDbfs: ampToDbfs(peak),
    rms,
    rmsDbfs: ampToDbfs(rms),
    clippingSamples,
    silenceRatio: total ? Math.round((silentSamples / total) * 1000) / 10 : 0,
  };
}

export function computeWaveformPeaks(
  channel: Float32Array,
  bucketCount: number,
): WaveformBucket[] {
  const n = Math.max(1, Math.floor(bucketCount));
  if (!channel.length) return Array.from({ length: n }, () => ({ min: 0, max: 0 }));
  const step = channel.length / n;
  const out: WaveformBucket[] = [];
  for (let b = 0; b < n; b++) {
    const start = Math.floor(b * step);
    const end = Math.max(start + 1, Math.min(channel.length, Math.floor((b + 1) * step)));
    let lo = 1;
    let hi = -1;
    for (let i = start; i < end; i++) {
      const v = channel[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out.push({ min: lo, max: hi });
  }
  return out;
}

/** 编码标准 RIFF/WAVE 16-bit Linear PCM 二进制字节流 */
export function encodeWavPcm16(channels: Float32Array[], sampleRate: number): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const numFrames = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i] ?? 0));
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      view.setInt16(pos, int16, true);
      pos += 2;
    }
  }
  return new Uint8Array(buffer);
}

/** 合成 3.2 秒立体声极光五声音阶演示音频 */
export function generateDemoAudio(sampleRate = 44100): {
  channels: Float32Array[];
  sampleRate: number;
} {
  const duration = 3.2;
  const frames = Math.floor(sampleRate * duration);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]; // C5 D5 E5 G5 A5 C6
  const noteLen = 0.45;

  for (let n = 0; n < notes.length; n++) {
    const start = Math.floor(n * 0.48 * sampleRate);
    const len = Math.floor(noteLen * sampleRate);
    const freq = notes[n];
    for (let i = 0; i < len && start + i < frames; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.015) * Math.exp(-t * 5.2);
      const tone =
        (Math.sin(2 * Math.PI * freq * t) * 0.6 +
          Math.sin(2 * Math.PI * freq * 2 * t) * 0.22) *
        env *
        0.55;
      const pan = 0.35 + (n / Math.max(1, notes.length - 1)) * 0.3;
      left[start + i] += tone * (1 - pan * 0.4);
      right[start + i] += tone * (0.6 + pan * 0.4);
    }
  }
  return { channels: [left, right], sampleRate };
}
