/**
 * Guandao OS 1.9 · 外设与屏幕硬件诊断纯函数计算引擎
 *
 * - 鼠标回报率（Hz）与帧间隔抖动统计
 * - 微动异常双击故障检测（<80ms 连击判定）
 * - 显示器真实刷新率（Hz）与丢帧检测
 * - 87 键 ANSI 键盘可视化布局表
 */

export interface PollingStats {
  avgHz: number;
  peakHz: number;
  medianMs: number;
  samples: number;
}

export function computePollingRate(timestampsMs: number[]): PollingStats {
  if (timestampsMs.length < 2) {
    return { avgHz: 0, peakHz: 0, medianMs: 0, samples: timestampsMs.length };
  }
  const deltas: number[] = [];
  for (let i = 1; i < timestampsMs.length; i++) {
    const d = timestampsMs[i] - timestampsMs[i - 1];
    if (d > 0.05 && d < 250) deltas.push(d);
  }
  if (!deltas.length) {
    return { avgHz: 0, peakHz: 0, medianMs: 0, samples: timestampsMs.length };
  }
  const avgMs = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  const sorted = [...deltas].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];
  const minMs = sorted[Math.max(0, Math.floor(sorted.length * 0.05))];
  return {
    avgHz: Math.round(1000 / avgMs),
    peakHz: Math.min(8000, Math.round(1000 / Math.max(0.125, minMs))),
    medianMs: Math.round(medianMs * 100) / 100,
    samples: deltas.length,
  };
}

export interface DoubleClickReport {
  totalClicks: number;
  faultCount: number;
  minIntervalMs: number | null;
  healthy: boolean;
}

export function detectDoubleClickFault(
  clickTimestampsMs: number[],
  thresholdMs = 80,
): DoubleClickReport {
  if (clickTimestampsMs.length < 2) {
    return { totalClicks: clickTimestampsMs.length, faultCount: 0, minIntervalMs: null, healthy: true };
  }
  let faultCount = 0;
  let minInterval = Number.POSITIVE_INFINITY;
  for (let i = 1; i < clickTimestampsMs.length; i++) {
    const dt = clickTimestampsMs[i] - clickTimestampsMs[i - 1];
    if (dt >= 0) {
      if (dt < minInterval) minInterval = dt;
      if (dt < thresholdMs) faultCount++;
    }
  }
  return {
    totalClicks: clickTimestampsMs.length,
    faultCount,
    minIntervalMs: Number.isFinite(minInterval) ? Math.round(minInterval * 10) / 10 : null,
    healthy: faultCount === 0,
  };
}

export interface RefreshStats {
  hz: number;
  avgFrameMs: number;
  jitterMs: number;
  droppedFrames: number;
}

export function computeRefreshRate(frameTimestampsMs: number[]): RefreshStats {
  if (frameTimestampsMs.length < 3) {
    return { hz: 0, avgFrameMs: 0, jitterMs: 0, droppedFrames: 0 };
  }
  const deltas: number[] = [];
  for (let i = 1; i < frameTimestampsMs.length; i++) {
    const dt = frameTimestampsMs[i] - frameTimestampsMs[i - 1];
    if (dt > 1 && dt < 200) deltas.push(dt);
  }
  if (!deltas.length) return { hz: 0, avgFrameMs: 0, jitterMs: 0, droppedFrames: 0 };
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  const variance = deltas.reduce((s, d) => s + (d - avg) ** 2, 0) / deltas.length;
  const droppedFrames = deltas.filter((d) => d > median * 1.65).length;
  return {
    hz: Math.round(1000 / median),
    avgFrameMs: Math.round(avg * 100) / 100,
    jitterMs: Math.round(Math.sqrt(variance) * 100) / 100,
    droppedFrames,
  };
}

export interface KeyCapDef {
  code: string;
  label: string;
  w?: number; // flex weight, default 1
}

export const ANSI_KEY_ROWS: KeyCapDef[][] = [
  [
    { code: "Escape", label: "Esc" },
    { code: "F1", label: "F1" }, { code: "F2", label: "F2" }, { code: "F3", label: "F3" }, { code: "F4", label: "F4" },
    { code: "F5", label: "F5" }, { code: "F6", label: "F6" }, { code: "F7", label: "F7" }, { code: "F8", label: "F8" },
    { code: "F9", label: "F9" }, { code: "F10", label: "F10" }, { code: "F11", label: "F11" }, { code: "F12", label: "F12" },
    { code: "Delete", label: "Del" },
  ],
  [
    { code: "Backquote", label: "`" },
    { code: "Digit1", label: "1" }, { code: "Digit2", label: "2" }, { code: "Digit3", label: "3" },
    { code: "Digit4", label: "4" }, { code: "Digit5", label: "5" }, { code: "Digit6", label: "6" },
    { code: "Digit7", label: "7" }, { code: "Digit8", label: "8" }, { code: "Digit9", label: "9" },
    { code: "Digit0", label: "0" }, { code: "Minus", label: "-" }, { code: "Equal", label: "=" },
    { code: "Backspace", label: "⌫", w: 2 },
  ],
  [
    { code: "Tab", label: "Tab", w: 1.5 },
    { code: "KeyQ", label: "Q" }, { code: "KeyW", label: "W" }, { code: "KeyE", label: "E" },
    { code: "KeyR", label: "R" }, { code: "KeyT", label: "T" }, { code: "KeyY", label: "Y" },
    { code: "KeyU", label: "U" }, { code: "KeyI", label: "I" }, { code: "KeyO", label: "O" },
    { code: "KeyP", label: "P" }, { code: "BracketLeft", label: "[" }, { code: "BracketRight", label: "]" },
    { code: "Backslash", label: "\\", w: 1.5 },
  ],
  [
    { code: "CapsLock", label: "Caps", w: 1.8 },
    { code: "KeyA", label: "A" }, { code: "KeyS", label: "S" }, { code: "KeyD", label: "D" },
    { code: "KeyF", label: "F" }, { code: "KeyG", label: "G" }, { code: "KeyH", label: "H" },
    { code: "KeyJ", label: "J" }, { code: "KeyK", label: "K" }, { code: "KeyL", label: "L" },
    { code: "Semicolon", label: ";" }, { code: "Quote", label: "'" },
    { code: "Enter", label: "Enter", w: 2.2 },
  ],
  [
    { code: "ShiftLeft", label: "Shift", w: 2.2 },
    { code: "KeyZ", label: "Z" }, { code: "KeyX", label: "X" }, { code: "KeyC", label: "C" },
    { code: "KeyV", label: "V" }, { code: "KeyB", label: "B" }, { code: "KeyN", label: "N" },
    { code: "KeyM", label: "M" }, { code: "Comma", label: "," }, { code: "Period", label: "." },
    { code: "Slash", label: "/" },
    { code: "ShiftRight", label: "Shift", w: 1.8 },
    { code: "ArrowUp", label: "↑" },
  ],
  [
    { code: "ControlLeft", label: "Ctrl", w: 1.3 },
    { code: "MetaLeft", label: "Win", w: 1.2 },
    { code: "AltLeft", label: "Alt", w: 1.2 },
    { code: "Space", label: "Space", w: 5.5 },
    { code: "AltRight", label: "Alt", w: 1.2 },
    { code: "ControlRight", label: "Ctrl", w: 1.2 },
    { code: "ArrowLeft", label: "←" },
    { code: "ArrowDown", label: "↓" },
    { code: "ArrowRight", label: "→" },
  ],
];
