/**
 * Guandao OS 1.9 · 极光外设与屏幕硬件检测台（Aurora Hardware & Peripheral Lab）
 *
 * 100% 纯浏览器原生 API、纯 DOM 构建，零外部依赖、零 HTML/URL 安全汇：
 * - Tab 1：⌨️ 87 键可视化键盘全键无冲（NKRO）与按键响应测试
 * - Tab 2：🖱️ 鼠标回报率（Hz）实时监测 + <80ms 微动异常双击故障诊断
 * - Tab 3：🖥️ 显示器真实刷新率（Hz）/ 帧间隔抖动检测 + 全屏纯色坏点与 256 灰阶检测
 * - Tab 4：🎧 纯 Web Audio 左右声道独立测试 + 20Hz~20kHz 频率发生器 + 一键生成体检报告存 Notes
 */

import type { Ctx } from "../os14/core";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  ANSI_KEY_ROWS,
  computePollingRate,
  computeRefreshRate,
  detectDoubleClickFault,
} from "./hwtest-engine";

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

export function renderHwTestStudio(): string {
  return `<div data-hwtest-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initHwTestStudio(win: HTMLElement, ctx: Ctx): () => void {
  const root = win.querySelector<HTMLElement>("[data-hwtest-root]");
  if (!root) return () => {};
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  type HwTab = "keyboard" | "mouse" | "display" | "audio";
  let activeTab: HwTab = "keyboard";

  // Keyboard state
  const pressedKeys = new Set<string>();
  const testedKeys = new Set<string>();
  let peakNkro = 0;
  let lastKeyInfo = "按下任意键开始检测";
  const keyNodes = new Map<string, HTMLElement>();

  // Mouse state
  const moveTimes: number[] = [];
  const leftClicks: number[] = [];
  const rightClicks: number[] = [];
  let maxMouseHz = 0;

  // Display state
  const frameTimes: number[] = [];
  let rafId = 0;
  let measuredHz = 0;
  let measuredJitter = 0;
  let deadPixelOverlay: HTMLElement | null = null;

  // Audio state
  let audioCtx: AudioContext | null = null;
  let activeOsc: OscillatorNode | null = null;
  let toneFreq = 440;
  let tonePan = 0;

  function ensureAudio(): AudioContext {
    if (!audioCtx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume();
    return audioCtx;
  }

  function stopTone() {
    if (activeOsc) {
      try {
        activeOsc.stop();
      } catch {
        // already stopped
      }
      activeOsc.disconnect();
      activeOsc = null;
    }
  }

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const topBar = h("div");
  topBar.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;";
  const tabRow = h("div");
  tabRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
  const tabBtns = new Map<HwTab, HTMLButtonElement>();
  for (const t of [
    { id: "keyboard" as HwTab, label: "⌨️ 键盘全键无冲" },
    { id: "mouse" as HwTab, label: "🖱️ 鼠标回报率与双击" },
    { id: "display" as HwTab, label: "🖥️ 屏幕刷新率与坏点" },
    { id: "audio" as HwTab, label: "🎧 声道与频响测试" },
  ]) {
    const b = h("button", { type: "button" }, t.label);
    b.style.cssText =
      "padding:5px 11px;border-radius:10px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font:inherit;cursor:pointer;";
    b.addEventListener("click", () => {
      activeTab = t.id;
      render();
    });
    tabBtns.set(t.id, b);
    tabRow.append(b);
  }

  const saveReportBtn = h("button", { type: "button" }, "📝 体检报告存 Notes");
  saveReportBtn.style.cssText =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  saveReportBtn.addEventListener("click", () => {
    const dcL = detectDoubleClickFault(leftClicks);
    const dcR = detectDoubleClickFault(rightClicks);
    const report = [
      "# 🖥️ 外设与屏幕硬件体检报告",
      "",
      `- 检测时间：${new Date().toLocaleString()}`,
      `- 屏幕分辨率：${window.screen.width} × ${window.screen.height}（DPR ${window.devicePixelRatio || 1}）`,
      `- 实测屏幕刷新率：${measuredHz ? `${measuredHz} Hz（抖动 ${measuredJitter} ms）` : "尚未测试"}`,
      `- 键盘测试：已点亮 ${testedKeys.size} 键，最高同时按下（NKRO 峰值）${peakNkro} 键`,
      `- 鼠标回报率峰值：${maxMouseHz ? `${maxMouseHz} Hz` : "尚未测试"}`,
      `- 左键微动双击诊断：共点击 ${dcL.totalClicks} 次，异常连击 ${dcL.faultCount} 次（${dcL.healthy ? "✅ 正常" : "⚠️ 疑似双击故障"}）`,
      `- 右键微动双击诊断：共点击 ${dcR.totalClicks} 次，异常连击 ${dcR.faultCount} 次（${dcR.healthy ? "✅ 正常" : "⚠️ 疑似双击故障"}）`,
    ].join("\n");
    saveMarkdownToNotes({
      title: `硬件体检报告 (${new Date().toISOString().slice(0, 10)})`,
      body: report,
      tags: ["硬件检测", "外设诊断"],
    });
    toast("硬件体检报告已保存到 Guandao Notes");
  });

  topBar.append(tabRow, saveReportBtn);

  const body = h("div");
  body.style.cssText = "flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;";
  shell.append(topBar, body);
  root.append(shell);

  const btnCss =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";

  // Global keyboard listeners (active only when keyboard tab is shown and window is open)
  let kbStatLine: HTMLElement | null = null;
  const syncKeyStyles = () => {
    for (const [code, node] of keyNodes) {
      if (pressedKeys.has(code)) {
        node.style.background = "rgba(56,189,248,.65)";
        node.style.borderColor = "#38bdf8";
        node.style.transform = "translateY(1px)";
      } else if (testedKeys.has(code)) {
        node.style.background = "rgba(16,185,129,.28)";
        node.style.borderColor = "rgba(16,185,129,.55)";
        node.style.transform = "";
      } else {
        node.style.background = "rgba(15,23,42,.38)";
        node.style.borderColor = "rgba(148,163,184,.25)";
        node.style.transform = "";
      }
    }
    if (kbStatLine) {
      kbStatLine.textContent = `当前按下：${pressedKeys.size} 键  ·  NKRO 峰值：${peakNkro} 键  ·  已测试：${testedKeys.size} 键  ·  ${lastKeyInfo}`;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (deadPixelOverlay && e.key === "Escape") {
      deadPixelOverlay.remove();
      deadPixelOverlay = null;
      return;
    }
    if (activeTab !== "keyboard" || !document.body.contains(root)) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    pressedKeys.add(e.code);
    testedKeys.add(e.code);
    if (pressedKeys.size > peakNkro) peakNkro = pressedKeys.size;
    lastKeyInfo = `最近按键：${e.code} (key="${e.key}")`;
    syncKeyStyles();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (!pressedKeys.has(e.code)) return;
    pressedKeys.delete(e.code);
    syncKeyStyles();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  function renderKeyboardTab() {
    keyNodes.clear();
    const bar = h("div");
    bar.style.cssText =
      "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-radius:10px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);";
    kbStatLine = h("div");
    kbStatLine.style.cssText = "font-size:12px;font-variant-numeric:tabular-nums;";
    const resetBtn = h("button", { type: "button" }, "↺ 重置记录");
    resetBtn.style.cssText = btnCss;
    resetBtn.addEventListener("click", () => {
      pressedKeys.clear();
      testedKeys.clear();
      peakNkro = 0;
      lastKeyInfo = "已重置，按下任意键开始测试";
      syncKeyStyles();
    });
    bar.append(kbStatLine, resetBtn);

    const board = h("div");
    board.style.cssText =
      "display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:14px;background:rgba(15,23,42,.35);border:1px solid rgba(148,163,184,.24);user-select:none;";
    for (const row of ANSI_KEY_ROWS) {
      const rDiv = h("div");
      rDiv.style.cssText = "display:flex;gap:5px;";
      for (const k of row) {
        const cap = h("div", undefined, k.label);
        cap.style.cssText = `flex:${k.w || 1};height:40px;display:flex;align-items:center;justify-content:center;border-radius:8px;border:1px solid rgba(148,163,184,.25);background:rgba(15,23,42,.38);font-size:11.5px;font-weight:600;transition:background .08s ease;`;
        keyNodes.set(k.code, cap);
        rDiv.append(cap);
      }
      board.append(rDiv);
    }

    const legend = h(
      "div",
      undefined,
      "图例：蓝色 = 当前按下 · 绿色 = 已通过触发测试 · 同时按下多键即可验证全键无冲（NKRO）峰值",
    );
    legend.style.cssText = "font-size:11.5px;opacity:.75;";

    syncKeyStyles();
    body.append(bar, board, legend);
  }

  function renderMouseTab() {
    const statLine = h("div");
    statLine.style.cssText =
      "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;";
    const hzBox = h("div");
    const dcLBox = h("div");
    const dcRBox = h("div");
    for (const b of [hzBox, dcLBox, dcRBox]) {
      b.style.cssText =
        "padding:9px 11px;border-radius:10px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);font-size:12px;line-height:1.5;";
    }
    statLine.append(hzBox, dcLBox, dcRBox);

    const pad = h("div");
    pad.style.cssText =
      "flex:1;min-height:250px;border-radius:14px;background:radial-gradient(circle at center,rgba(56,189,248,.14),rgba(15,23,42,.42));border:1px dashed rgba(56,189,248,.45);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;cursor:crosshair;user-select:none;";
    pad.append(
      h("strong", undefined, "在此区域内快速画圈测回报率 (Hz) · 快速点击测左/右键微动双击"),
      h("span", undefined, "若单次按压间隔 < 80 ms 将自动标红为疑似微动双击故障"),
    );

    const syncMouse = () => {
      const p = computePollingRate(moveTimes);
      if (p.peakHz > maxMouseHz) maxMouseHz = p.peakHz;
      const dl = detectDoubleClickFault(leftClicks);
      const dr = detectDoubleClickFault(rightClicks);
      hzBox.textContent = `实时回报率：${p.avgHz} Hz\n峰值：${maxMouseHz} Hz（中位间隔 ${p.medianMs} ms）`;
      dcLBox.textContent = `左键点击：${dl.totalClicks} 次\n${dl.healthy ? "✅ 未发现异常双击" : `⚠️ 检出 ${dl.faultCount} 次 <80ms 连击`}${dl.minIntervalMs !== null ? ` (最短 ${dl.minIntervalMs}ms)` : ""}`;
      dcRBox.textContent = `右键点击：${dr.totalClicks} 次\n${dr.healthy ? "✅ 未发现异常双击" : `⚠️ 检出 ${dr.faultCount} 次 <80ms 连击`}${dr.minIntervalMs !== null ? ` (最短 ${dr.minIntervalMs}ms)` : ""}`;
    };

    pad.addEventListener("pointermove", (e) => {
      const coalesced = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
      for (const ev of coalesced) moveTimes.push(ev.timeStamp || performance.now());
      if (moveTimes.length > 180) moveTimes.splice(0, moveTimes.length - 180);
      syncMouse();
    });
    pad.addEventListener("mousedown", (e) => {
      const now = performance.now();
      if (e.button === 0) leftClicks.push(now);
      else if (e.button === 2) rightClicks.push(now);
      syncMouse();
    });
    pad.addEventListener("contextmenu", (e) => e.preventDefault());

    const resetBtn = h("button", { type: "button" }, "↺ 清空鼠标统计");
    resetBtn.style.cssText = `${btnCss}align-self:flex-start;`;
    resetBtn.addEventListener("click", () => {
      moveTimes.length = 0;
      leftClicks.length = 0;
      rightClicks.length = 0;
      maxMouseHz = 0;
      syncMouse();
    });

    syncMouse();
    body.append(statLine, pad, resetBtn);
  }

  function renderDisplayTab() {
    const info = h("div");
    info.style.cssText =
      "padding:10px 14px;border-radius:12px;background:rgba(15,23,42,.28);border:1px solid rgba(148,163,184,.22);font-family:ui-monospace,monospace;font-size:12.5px;line-height:1.7;";

    const canvas = h("canvas");
    canvas.width = 680;
    canvas.height = 110;
    canvas.style.cssText =
      "width:100%;height:110px;border-radius:10px;background:#0b1220;border:1px solid rgba(148,163,184,.2);";

    const modes: Array<{ label: string; bg: string }> = [
      { label: "纯红 (坏点)", bg: "#ff0000" },
      { label: "纯绿 (坏点)", bg: "#00ff00" },
      { label: "纯蓝 (坏点)", bg: "#0000ff" },
      { label: "纯白 (亮点/色偏)", bg: "#ffffff" },
      { label: "纯黑 (漏光)", bg: "#000000" },
      { label: "256 灰阶渐变", bg: "linear-gradient(90deg,#000000,#ffffff)" },
    ];

    const openDeadPixel = (startIdx: number) => {
      deadPixelOverlay?.remove();
      let idx = startIdx;
      const ov = h("div");
      ov.style.cssText =
        "position:fixed;inset:0;z-index:999999;cursor:pointer;display:flex;align-items:flex-end;justify-content:center;padding:24px;";
      const tip = h("div", undefined, "点击切换下一种测试画面 · 按 Esc 退出全屏坏点检测");
      tip.style.cssText =
        "padding:6px 14px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;";
      ov.append(tip);
      const apply = () => {
        ov.style.background = modes[idx].bg;
        tip.textContent = `[${idx + 1}/${modes.length}] ${modes[idx].label} · 点击切换 · Esc 退出`;
      };
      apply();
      ov.addEventListener("click", () => {
        idx = (idx + 1) % modes.length;
        apply();
      });
      document.body.append(ov);
      deadPixelOverlay = ov;
    };

    const btnGrid = h("div");
    btnGrid.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    modes.forEach((m, idx) => {
      const b = h("button", { type: "button" }, `🔍 ${m.label}`);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => openDeadPixel(idx));
      btnGrid.append(b);
    });

    body.append(info, canvas, h("strong", undefined, "全屏屏幕坏点 / 漏光 / 灰阶检测（点击启动）："), btnGrid);

    frameTimes.length = 0;
    const tick = (ts: number) => {
      if (activeTab !== "display" || !document.body.contains(root)) return;
      frameTimes.push(ts);
      if (frameTimes.length > 120) frameTimes.shift();
      const st = computeRefreshRate(frameTimes);
      measuredHz = st.hz;
      measuredJitter = st.jitterMs;
      info.textContent = `实测刷新率：${st.hz || "--"} Hz  ·  平均帧时间：${st.avgFrameMs} ms  ·  抖动：±${st.jitterMs} ms  ·  掉帧：${st.droppedFrames}\n逻辑分辨率：${window.screen.width} × ${window.screen.height}  ·  像素比 DPR：${window.devicePixelRatio || 1}  ·  色深：${window.screen.colorDepth} bit`;

      const g = canvas.getContext("2d");
      if (g && frameTimes.length > 2) {
        g.fillStyle = "#0b1220";
        g.fillRect(0, 0, canvas.width, canvas.height);
        const bw = canvas.width / 115;
        for (let i = 1; i < frameTimes.length; i++) {
          const dt = frameTimes[i] - frameTimes[i - 1];
          const bh = Math.min(canvas.height - 8, dt * 3);
          g.fillStyle = dt > 25 ? "#f43f5e" : "#38bdf8";
          g.fillRect((i - 1) * bw, canvas.height - bh, Math.max(2, bw - 1), bh);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function renderAudioTab() {
    const playPulse = (pan: number, freq: number) => {
      const ac = ensureAudio();
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      const panner = ac.createStereoPanner ? ac.createStereoPanner() : null;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.28, ac.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.65);
      osc.connect(gain);
      if (panner) {
        panner.pan.value = pan;
        gain.connect(panner);
        panner.connect(ac.destination);
      } else {
        gain.connect(ac.destination);
      }
      osc.start();
      osc.stop(ac.currentTime + 0.7);
    };

    const chRow = h("div");
    chRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
    const mkCh = (label: string, pan: number, freq: number) => {
      const b = h("button", { type: "button" }, label);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => {
        playPulse(pan, freq);
        toast(`正在播放：${label}`);
      });
      return b;
    };
    chRow.append(
      mkCh("◀ 仅左声道 (440 Hz)", -1, 440),
      mkCh("● 居中双声道 (523 Hz)", 0, 523.25),
      mkCh("▶ 仅右声道 (659 Hz)", 1, 659.25),
    );

    const genCard = h("div");
    genCard.style.cssText =
      "padding:12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:10px;";
    const fLabel = h("strong", undefined, `🎛️ 连续正弦波频率发生器：${toneFreq} Hz`);
    const fSlider = h("input", { type: "range", min: "20", max: "18000", value: String(toneFreq) });
    const panSlider = h("input", { type: "range", min: "-100", max: "100", value: String(Math.round(tonePan * 100)) });
    const panLabel = h("span", undefined, `声像平衡：居中 (0%)`);
    panLabel.style.cssText = "font-size:12px;opacity:.82;";

    let activePanner: StereoPannerNode | null = null;
    fSlider.addEventListener("input", () => {
      toneFreq = Number(fSlider.value);
      fLabel.textContent = `🎛️ 连续正弦波频率发生器：${toneFreq} Hz`;
      if (activeOsc) activeOsc.frequency.value = toneFreq;
    });
    panSlider.addEventListener("input", () => {
      tonePan = Number(panSlider.value) / 100;
      panLabel.textContent = `声像平衡：${tonePan < -0.05 ? `偏左 ${Math.round(-tonePan * 100)}%` : tonePan > 0.05 ? `偏右 ${Math.round(tonePan * 100)}%` : "居中 (0%)"}`;
      if (activePanner) activePanner.pan.value = tonePan;
    });

    const toggleBtn = h("button", { type: "button" }, "▶ 启动连续测试音");
    toggleBtn.style.cssText =
      "align-self:flex-start;padding:6px 14px;border-radius:9px;border:0;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;";
    toggleBtn.addEventListener("click", () => {
      if (activeOsc) {
        stopTone();
        activePanner = null;
        toggleBtn.textContent = "▶ 启动连续测试音";
        return;
      }
      const ac = ensureAudio();
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      gain.gain.value = 0.16;
      osc.type = "sine";
      osc.frequency.value = toneFreq;
      osc.connect(gain);
      if (ac.createStereoPanner) {
        activePanner = ac.createStereoPanner();
        activePanner.pan.value = tonePan;
        gain.connect(activePanner);
        activePanner.connect(ac.destination);
      } else {
        gain.connect(ac.destination);
      }
      osc.start();
      activeOsc = osc;
      toggleBtn.textContent = "⏹ 停止测试音";
    });

    const quickFreqs = h("div");
    quickFreqs.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    for (const f of [60, 120, 440, 1000, 4000, 8000, 14000]) {
      const b = h("button", { type: "button" }, `${f} Hz`);
      b.style.cssText = btnCss;
      b.addEventListener("click", () => {
        toneFreq = f;
        fSlider.value = String(f);
        fLabel.textContent = `🎛️ 连续正弦波频率发生器：${toneFreq} Hz`;
        if (activeOsc) activeOsc.frequency.value = toneFreq;
      });
      quickFreqs.append(b);
    }

    genCard.append(fLabel, fSlider, quickFreqs, panLabel, panSlider, toggleBtn);
    body.append(h("strong", undefined, "左右声道独立校验（请佩戴耳机或面对音箱）："), chRow, genCard);
  }

  function render() {
    cancelAnimationFrame(rafId);
    stopTone();
    for (const [id, b] of tabBtns) {
      const on = id === activeTab;
      b.style.background = on ? "rgba(16,185,129,.26)" : "rgba(255,255,255,.06)";
      b.style.borderColor = on ? "rgba(16,185,129,.58)" : "rgba(148,163,184,.28)";
      b.style.fontWeight = on ? "600" : "400";
    }
    body.replaceChildren();
    if (activeTab === "keyboard") renderKeyboardTab();
    else if (activeTab === "mouse") renderMouseTab();
    else if (activeTab === "display") renderDisplayTab();
    else renderAudioTab();
  }

  render();

  return () => {
    cancelAnimationFrame(rafId);
    stopTone();
    deadPixelOverlay?.remove();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    if (audioCtx) void audioCtx.close();
  };
}
