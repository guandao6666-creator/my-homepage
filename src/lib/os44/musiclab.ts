/**
 * Guandao OS 2.0.1 · 极光乐理和弦、节拍器与吉他/钢琴指板工坊（Aurora Music Theory, Chord & Metronome Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：和弦与音阶指板实验室（2 八度可弹钢琴键盘 + 6 弦 12 品吉他指板 + Web Audio 真实试听）
 *   - Tab 2：和弦进行与 12 调移调编曲台（6 套经典进行 + 实时循环演奏 + 导出标准 .mid MIDI 文件 & Notes 和弦谱）
 *   - Tab 3：精准节拍器与 Tap Tempo（30–240 BPM、多种拍号、强弱拍可视化与 Web Audio 精准滴答声）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildChordSheetMarkdown,
  buildProgressionMidi,
  CHORD_QUALITIES,
  CIRCLE_OF_FIFTHS,
  computeTapBpm,
  getChordNotes,
  getDiatonicChords,
  getScalePitchClasses,
  GUITAR_OPEN_MIDI,
  midiToFreq,
  mod12,
  NOTE_NAMES_SHARP,
  noteName,
  PROGRESSION_PRESETS,
  SCALES,
  transposeProgression,
  type ChordQualityId,
  type ScaleId,
} from "./music-engine";

export const renderMusicLabStudio = (): string =>
  `<div data-musiclab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initMusicLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-musiclab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  let tab: "explorer" | "progression" | "metronome" = "explorer";
  let rootPc = 0; // C
  let mode: "chord" | "scale" = "chord";
  let chordQuality: ChordQualityId = "maj7";
  let inversion = 0;
  let scaleId: ScaleId = "major";

  let progId = PROGRESSION_PRESETS[0].id;
  let progPlaying = false;
  let progStepIdx = -1;
  let progTimer: number | null = null;

  let bpm = 100;
  let beatsPerBar = 4;
  let metroRunning = false;
  let currentBeat = 0;
  let metroTimer: number | null = null;
  let tapHistory: number[] = [];

  let audioCtx: AudioContext | null = null;
  function getAudio(): AudioContext | null {
    try {
      if (!audioCtx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctor) audioCtx = new Ctor();
      }
      if (audioCtx && audioCtx.state === "suspended") void audioCtx.resume();
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playTone(midi: number, durationSec = 0.75, delaySec = 0, volume = 0.16): void {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime + delaySec;
    const osc = ac.createOscillator();
    const osc2 = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "triangle";
    osc2.type = "sine";
    const freq = midiToFreq(midi);
    osc.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    const subGain = ac.createGain();
    subGain.gain.value = 0.25;
    osc.connect(gain);
    osc2.connect(subGain);
    subGain.connect(gain);
    gain.connect(ac.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + durationSec + 0.03);
    osc2.stop(now + durationSec + 0.03);
  }

  function playClick(accent: boolean): void {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(accent ? 1280 : 880, now);
    gain.gain.setValueAtTime(accent ? 0.26 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  function stopProgression(): void {
    if (progTimer !== null) {
      window.clearInterval(progTimer);
      progTimer = null;
    }
    progPlaying = false;
    progStepIdx = -1;
  }

  function stopMetronome(): void {
    if (metroTimer !== null) {
      window.clearInterval(metroTimer);
      metroTimer = null;
    }
    metroRunning = false;
    currentBeat = 0;
  }

  function startMetronome(): void {
    stopMetronome();
    metroRunning = true;
    currentBeat = 0;
    const tick = () => {
      playClick(currentBeat === 0);
      render();
      currentBeat = (currentBeat + 1) % beatsPerBar;
    };
    tick();
    metroTimer = window.setInterval(tick, Math.round(60_000 / bpm));
  }

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(192,132,252,0.8)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(192,132,252,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;";

  function renderPiano(activePcs: Set<number>, rootClass: number): HTMLElement {
    const wrap = el("div", { css: "display:flex;gap:2px;overflow-x:auto;padding:8px;border-radius:10px;background:rgba(0,0,0,0.28);" });
    const startMidi = 60; // C4
    for (let m = startMidi; m < startMidi + 24; m++) {
      const pc = mod12(m);
      const isBlack = [1, 3, 6, 8, 10].includes(pc);
      const isActive = activePcs.has(pc);
      const isRoot = pc === rootClass;
      const key = el("button", {
        text: `${noteName(pc)}${Math.floor(m / 12) - 1}`,
        css:
          `min-width:${isBlack ? "26px" : "34px"};height:${isBlack ? "74px" : "104px"};` +
          `border-radius:0 0 7px 7px;border:1px solid rgba(255,255,255,0.16);cursor:pointer;font-size:10px;font-weight:700;` +
          "display:flex;align-items:flex-end;justify-content:center;padding-bottom:6px;flex-shrink:0;" +
          `background:${isRoot ? "#c084fc" : isActive ? "#38bdf8" : isBlack ? "#1e293b" : "rgba(241,245,249,0.9)"};` +
          `color:${isActive || isBlack ? "#0f172a" : "#0f172a"};` +
          `${isBlack && !isActive ? "color:#cbd5e1;" : ""}`,
      });
      key.type = "button";
      key.addEventListener("click", () => playTone(m, 0.8));
      wrap.appendChild(key);
    }
    return wrap;
  }

  function renderFretboard(activePcs: Set<number>, rootClass: number): HTMLElement {
    const wrap = el("div", { css: "overflow-x:auto;padding:8px;border-radius:10px;background:rgba(15,23,42,0.55);border:1px solid rgba(255,255,255,0.08);" });
    const table = el("div", { css: "display:grid;grid-template-columns:42px repeat(13,minmax(36px,1fr));gap:3px;min-width:540px;font-size:10.5px;" });

    // Fret headers
    table.appendChild(el("div", { text: "弦\\品", css: "opacity:0.6;text-align:center;" }));
    for (let f = 0; f <= 12; f++) {
      const marker = [3, 5, 7, 9, 12].includes(f) ? "•" : "";
      table.appendChild(el("div", { text: `${f}${marker}`, css: "opacity:0.65;text-align:center;font-weight:600;" }));
    }

    const stringNames = ["1e", "2B", "3G", "4D", "5A", "6E"];
    GUITAR_OPEN_MIDI.forEach((openMidi, sIdx) => {
      table.appendChild(el("div", { text: stringNames[sIdx], css: "font-weight:700;opacity:0.8;display:flex;align-items:center;justify-content:center;" }));
      for (let f = 0; f <= 12; f++) {
        const midi = openMidi + f;
        const pc = mod12(midi);
        const isActive = activePcs.has(pc);
        const isRoot = pc === rootClass;
        const cell = el("button", {
          text: isActive ? noteName(pc) : "·",
          css:
            `height:24px;border-radius:6px;border:1px solid ${isActive ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.06)"};` +
            `background:${isRoot ? "rgba(192,132,252,0.75)" : isActive ? "rgba(56,189,248,0.42)" : "rgba(255,255,255,0.03)"};` +
            "color:inherit;font-size:10.5px;font-weight:700;cursor:pointer;",
        });
        cell.type = "button";
        cell.addEventListener("click", () => playTone(midi, 0.85));
        table.appendChild(cell);
      }
    });
    wrap.appendChild(table);
    return wrap;
  }

  function render(): void {
    root.replaceChildren();
    const header = el("div", {
      css: "padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;",
    });
    const hl = el("div");
    hl.appendChild(el("div", { text: "🎼 极光乐理和弦、节拍器与吉他/钢琴指板工坊", css: "font-weight:700;font-size:14.5px;" }));
    hl.appendChild(el("div", { text: "12 调音阶和弦实时试听 · 吉他 12 品指板 · 和弦进行循环 & 标准 MIDI (.mid) 导出", css: "font-size:11.5px;opacity:0.72;" }));

    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, lbl] of [
      ["explorer", "🎹 和弦与指板"],
      ["progression", "🎵 和弦进行 & MIDI"],
      ["metronome", "⏱️ 节拍器 & Tap BPM"],
    ] as const) {
      const b = el("button", { text: lbl, css: btnCss(tab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        tab = k;
        render();
      });
      tabs.appendChild(b);
    }
    header.append(hl, tabs);
    root.appendChild(header);

    const body = el("div", { css: "flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;" });

    if (tab === "explorer") {
      // Key selector (Circle of Fifths order toggle or chromatic)
      const keyRow = el("div", { css: "display:flex;gap:4px;flex-wrap:wrap;align-items:center;" });
      keyRow.appendChild(el("span", { text: "根音 / 调性：", css: "font-size:12px;opacity:0.78;" }));
      NOTE_NAMES_SHARP.forEach((n, pc) => {
        const b = el("button", { text: n, css: btnCss(rootPc === pc) });
        b.type = "button";
        b.addEventListener("click", () => {
          rootPc = pc;
          render();
        });
        keyRow.appendChild(b);
      });
      body.appendChild(keyRow);

      const ctrlRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      const chordModeBtn = el("button", { text: "和弦查询", css: btnCss(mode === "chord") });
      chordModeBtn.type = "button";
      chordModeBtn.addEventListener("click", () => {
        mode = "chord";
        render();
      });
      const scaleModeBtn = el("button", { text: "音阶指板", css: btnCss(mode === "scale") });
      scaleModeBtn.type = "button";
      scaleModeBtn.addEventListener("click", () => {
        mode = "scale";
        render();
      });
      ctrlRow.append(chordModeBtn, scaleModeBtn);

      let activePcs = new Set<number>();
      let playMidis: number[] = [];
      let titleInfo = "";
      let subInfo = "";

      if (mode === "chord") {
        const qSel = el("select", { css: inputCss });
        (Object.keys(CHORD_QUALITIES) as ChordQualityId[]).forEach((q) => {
          const o = el("option", { text: `${noteName(rootPc)}${CHORD_QUALITIES[q].suffix} · ${CHORD_QUALITIES[q].label}` });
          o.value = q;
          o.selected = chordQuality === q;
          qSel.appendChild(o);
        });
        qSel.addEventListener("change", () => {
          chordQuality = qSel.value as ChordQualityId;
          inversion = 0;
          render();
        });
        const invSel = el("select", { css: inputCss });
        ["原位", "第一转位", "第二转位"].forEach((lbl, idx) => {
          const o = el("option", { text: lbl });
          o.value = String(idx);
          o.selected = inversion === idx;
          invSel.appendChild(o);
        });
        invSel.addEventListener("change", () => {
          inversion = Number(invSel.value) || 0;
          render();
        });
        ctrlRow.append(qSel, invSel);

        const chord = getChordNotes(rootPc, chordQuality, 4, inversion);
        activePcs = new Set(chord.pitchClasses);
        playMidis = chord.midiNotes;
        titleInfo = `${chord.symbol}（${CHORD_QUALITIES[chordQuality].label}）`;
        subInfo = `构成音：${chord.noteNames.join(" - ")}`;
      } else {
        const sSel = el("select", { css: inputCss });
        (Object.keys(SCALES) as ScaleId[]).forEach((s) => {
          const o = el("option", { text: SCALES[s].label });
          o.value = s;
          o.selected = scaleId === s;
          sSel.appendChild(o);
        });
        sSel.addEventListener("change", () => {
          scaleId = sSel.value as ScaleId;
          render();
        });
        ctrlRow.appendChild(sSel);

        const pcs = getScalePitchClasses(rootPc, scaleId);
        activePcs = new Set(pcs);
        playMidis = (SCALES[scaleId].intervals || []).map((iv) => 60 + rootPc + iv);
        playMidis.push(60 + rootPc + 12);
        titleInfo = `${noteName(rootPc)} ${SCALES[scaleId].label}`;
        subInfo = `音阶音：${pcs.map(noteName).join(" - ")} · 色彩：${SCALES[scaleId].vibe}`;
      }

      const playBlockBtn = el("button", { text: "▶ 柱式试听", css: btnCss(true) });
      playBlockBtn.type = "button";
      playBlockBtn.addEventListener("click", () => {
        playMidis.forEach((m) => playTone(m, 1.1, 0, 0.13));
      });
      const playArpBtn = el("button", { text: "🎶 琶音试听", css: btnCss(false) });
      playArpBtn.type = "button";
      playArpBtn.addEventListener("click", () => {
        playMidis.forEach((m, idx) => playTone(m, 0.9, idx * 0.13, 0.15));
      });
      ctrlRow.append(playBlockBtn, playArpBtn);
      body.appendChild(ctrlRow);

      const banner = el("div", { css: "padding:10px 12px;border-radius:10px;background:rgba(192,132,252,0.12);border:1px solid rgba(192,132,252,0.3);" });
      banner.appendChild(el("div", { text: titleInfo, css: "font-weight:800;font-size:15px;" }));
      banner.appendChild(el("div", { text: subInfo, css: "font-size:12px;opacity:0.85;margin-top:2px;" }));
      body.appendChild(banner);

      body.appendChild(el("div", { text: "🎹 交互式钢琴键盘（紫色为根音、蓝色为构成音，点击任意琴键发声）", css: "font-size:12px;font-weight:700;" }));
      body.appendChild(renderPiano(activePcs, rootPc));

      body.appendChild(el("div", { text: "🎸 标准 6 弦吉他指板（0–12 品，点击品位实时试听）", css: "font-size:12px;font-weight:700;" }));
      body.appendChild(renderFretboard(activePcs, rootPc));

      // Diatonic Chords strip
      const diaWrap = el("div", { css: "padding:10px;border-radius:10px;background:rgba(15,23,42,0.42);border:1px solid rgba(255,255,255,0.08);" });
      diaWrap.appendChild(el("div", { text: `🧭 ${noteName(rootPc)} 大调顺阶和弦（点击即弹并切换）`, css: "font-size:12px;font-weight:700;margin-bottom:6px;" }));
      const diaRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
      for (const d of getDiatonicChords(rootPc, "major")) {
        const db = el("button", { text: `${d.roman} · ${d.chord.symbol}`, css: btnCss(false) });
        db.type = "button";
        db.addEventListener("click", () => {
          d.chord.midiNotes.forEach((m, i) => playTone(m, 0.9, i * 0.04, 0.14));
          mode = "chord";
          rootPc = d.rootPc;
          chordQuality = d.quality;
          inversion = 0;
          render();
        });
        diaRow.appendChild(db);
      }
      diaWrap.appendChild(diaRow);
      body.appendChild(diaWrap);
    } else if (tab === "progression") {
      const preset = PROGRESSION_PRESETS.find((p) => p.id === progId) || PROGRESSION_PRESETS[0];
      const steps = transposeProgression(rootPc, preset);

      const topCtrl = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      const keySel = el("select", { css: inputCss });
      CIRCLE_OF_FIFTHS.forEach((pc) => {
        const o = el("option", { text: `调性：${noteName(pc)} 调（五度圈）` });
        o.value = String(pc);
        o.selected = pc === rootPc;
        keySel.appendChild(o);
      });
      keySel.addEventListener("change", () => {
        rootPc = Number(keySel.value) || 0;
        render();
      });

      const pSel = el("select", { css: inputCss });
      PROGRESSION_PRESETS.forEach((p) => {
        const o = el("option", { text: `${p.name} (${p.bpm} BPM)` });
        o.value = p.id;
        o.selected = p.id === progId;
        pSel.appendChild(o);
      });
      pSel.addEventListener("change", () => {
        stopProgression();
        progId = pSel.value;
        render();
      });

      const playBtn = el("button", { text: progPlaying ? "⏹ 停止循环" : "▶ 循环弹奏进行", css: btnCss(progPlaying) });
      playBtn.type = "button";
      playBtn.addEventListener("click", () => {
        if (progPlaying) {
          stopProgression();
          render();
          return;
        }
        progPlaying = true;
        progStepIdx = 0;
        const stepMs = Math.round((60_000 / preset.bpm) * 2);
        const fire = () => {
          const cur = transposeProgression(rootPc, preset)[progStepIdx];
          if (cur) {
            cur.chord.midiNotes.forEach((m, i) => playTone(m, 1.3, i * 0.04, 0.13));
            playTone(cur.chord.midiNotes[0] - 12, 1.3, 0, 0.12);
          }
          render();
          progStepIdx = (progStepIdx + 1) % preset.steps.length;
        };
        fire();
        progTimer = window.setInterval(fire, stepMs);
      });

      const midiBtn = el("button", { text: "💾 导出标准 MIDI (.mid)", css: btnCss(false) });
      midiBtn.type = "button";
      midiBtn.addEventListener("click", () => {
        const bytes = buildProgressionMidi(rootPc, preset);
        const ab = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(ab).set(bytes);
        downloadBlob(`${noteName(rootPc)}-${preset.id}.mid`, new Blob([ab], { type: "audio/midi" }));
        ctx.toast("已导出标准 SMF MIDI 文件，可直接拖入 DAW！");
      });

      const notesBtn = el("button", { text: "📝 存和弦谱至 Notes", css: btnCss(false) });
      notesBtn.type = "button";
      notesBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `和弦谱 · ${noteName(rootPc)} 调 ${preset.name}`,
          body: buildChordSheetMarkdown(rootPc, scaleId, preset),
          tags: ["乐理", "和弦进行"],
          folder: "灵感创作",
        });
        ctx.toast("已保存和弦进行谱至 Guandao Notes");
      });

      topCtrl.append(keySel, pSel, playBtn, midiBtn, notesBtn);
      body.appendChild(topCtrl);

      const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;" });
      steps.forEach((s, idx) => {
        const active = progPlaying && (progStepIdx - 1 + steps.length) % steps.length === idx;
        const card = el("button", {
          css:
            `padding:12px;border-radius:11px;text-align:left;color:inherit;cursor:pointer;` +
            `border:1px solid ${active ? "#c084fc" : "rgba(255,255,255,0.12)"};` +
            `background:${active ? "rgba(192,132,252,0.22)" : "rgba(15,23,42,0.45)"};`,
        });
        card.type = "button";
        card.appendChild(el("div", { text: `第 ${idx + 1} 小节 · ${s.roman}`, css: "font-size:11px;opacity:0.72;" }));
        card.appendChild(el("div", { text: s.chord.symbol, css: "font-size:20px;font-weight:800;margin:3px 0;" }));
        card.appendChild(el("div", { text: s.chord.noteNames.join(" · "), css: "font-size:11.5px;opacity:0.8;" }));
        card.addEventListener("click", () => s.chord.midiNotes.forEach((m, i) => playTone(m, 1.0, i * 0.04, 0.14)));
        grid.appendChild(card);
      });
      body.appendChild(grid);
    } else {
      // Metronome
      const mCard = el("div", { css: "padding:18px;border-radius:14px;border:1px solid rgba(192,132,252,0.3);background:rgba(15,23,42,0.5);display:flex;flex-direction:column;align-items:center;gap:14px;" });
      mCard.appendChild(el("div", { text: `${bpm} BPM`, css: "font-size:40px;font-weight:900;letter-spacing:1px;color:#c084fc;" }));

      const dots = el("div", { css: "display:flex;gap:10px;" });
      for (let i = 0; i < beatsPerBar; i++) {
        const lit = metroRunning && ((currentBeat - 1 + beatsPerBar) % beatsPerBar === i);
        dots.appendChild(
          el("div", {
            text: String(i + 1),
            css:
              `width:36px;height:36px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:800;` +
              `background:${lit ? (i === 0 ? "#fb7185" : "#38bdf8") : "rgba(255,255,255,0.08)"};` +
              `color:${lit ? "#0f172a" : "inherit"};`,
          }),
        );
      }
      mCard.appendChild(dots);

      const slider = el("input", { css: "width:min(380px,100%);" });
      slider.type = "range";
      slider.min = "40";
      slider.max = "220";
      slider.value = String(bpm);
      slider.addEventListener("input", () => {
        bpm = Number(slider.value) || 100;
        if (metroRunning) startMetronome();
        else render();
      });
      mCard.appendChild(slider);

      const controls = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;" });
      for (const sig of [2, 3, 4, 5, 6]) {
        const sb = el("button", { text: `${sig}/4 拍`, css: btnCss(beatsPerBar === sig) });
        sb.type = "button";
        sb.addEventListener("click", () => {
          beatsPerBar = sig;
          if (metroRunning) startMetronome();
          else render();
        });
        controls.appendChild(sb);
      }
      mCard.appendChild(controls);

      const actRow = el("div", { css: "display:flex;gap:10px;flex-wrap:wrap;" });
      const startBtn = el("button", { text: metroRunning ? "⏹ 停止节拍器" : "▶ 启动节拍器", css: btnCss(metroRunning) });
      startBtn.type = "button";
      startBtn.addEventListener("click", () => {
        if (metroRunning) {
          stopMetronome();
          render();
        } else {
          startMetronome();
        }
      });

      const tapBtn = el("button", { text: "🥁 Tap Tempo（连续点击测速）", css: btnCss(false) });
      tapBtn.type = "button";
      tapBtn.addEventListener("click", () => {
        const now = Date.now();
        if (tapHistory.length && now - tapHistory[tapHistory.length - 1] > 2500) tapHistory = [];
        tapHistory.push(now);
        const est = computeTapBpm(tapHistory);
        if (est !== null) {
          bpm = est;
          if (metroRunning) startMetronome();
          else render();
        }
      });

      actRow.append(startBtn, tapBtn);
      mCard.appendChild(actRow);
      body.appendChild(mCard);
    }

    root.appendChild(body);
  }

  render();

  return () => {
    stopProgression();
    stopMetronome();
    try {
      void audioCtx?.close();
    } catch {
      /* ignore */
    }
  };
}
