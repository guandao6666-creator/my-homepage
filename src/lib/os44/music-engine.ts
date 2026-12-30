/**
 * Guandao OS 2.0.1 · 极光乐理和弦、节拍器与吉他/钢琴指板引擎（Music Engine）
 *
 * 纯 TypeScript 零外部依赖：
 *   - 12 平均律音阶推导（自然大/小调、和声小调、五声大小调、蓝调、Dorian/Mixolydian/Lydian）
 *   - 12 种常用和弦构成与转位（maj/min/dim/aug/sus2/sus4/maj7/7/min7/m7b5/add9/6）
 *   - 顺阶和弦（Diatonic Chords）与 8 套经典和弦进行（支持任意 12 调一键移调）
 *   - 6 弦标准调弦吉他指板音位映射 + 钢琴 MIDI 频率转换
 *   - 零依赖标准 SMF Type 0 二进制 MIDI (.mid) 编码器
 */

export const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
export const CIRCLE_OF_FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5] as const;

export type ScaleId =
  | "major"
  | "minor"
  | "harmonic_minor"
  | "pentatonic_major"
  | "pentatonic_minor"
  | "blues"
  | "dorian"
  | "mixolydian"
  | "lydian";

export type ChordQualityId =
  | "maj"
  | "min"
  | "dim"
  | "aug"
  | "sus2"
  | "sus4"
  | "maj7"
  | "7"
  | "min7"
  | "m7b5"
  | "add9"
  | "6";

export const SCALES: Record<ScaleId, { label: string; intervals: number[]; vibe: string }> = {
  major: { label: "自然大调 (Ionian)", intervals: [0, 2, 4, 5, 7, 9, 11], vibe: "明亮、阳光、流行基石" },
  minor: { label: "自然小调 (Aeolian)", intervals: [0, 2, 3, 5, 7, 8, 10], vibe: "抒情、忧郁、故事感" },
  harmonic_minor: { label: "和声小调", intervals: [0, 2, 3, 5, 7, 8, 11], vibe: "古典戏剧、异域张力" },
  pentatonic_major: { label: "大调五声音阶", intervals: [0, 2, 4, 7, 9], vibe: "国风、民谣、极易即兴" },
  pentatonic_minor: { label: "小调五声音阶", intervals: [0, 3, 5, 7, 10], vibe: "摇滚、吉他 Solo 万金油" },
  blues: { label: "布鲁斯蓝调音阶", intervals: [0, 3, 5, 6, 7, 10], vibe: "灵魂乐、爵士律动" },
  dorian: { label: "多利亚调式 (Dorian)", intervals: [0, 2, 3, 5, 7, 9, 10], vibe: "Funk、City Pop、现代微醺" },
  mixolydian: { label: "混合利底亚 (Mixolydian)", intervals: [0, 2, 4, 5, 7, 9, 10], vibe: "摇滚、凯尔特、洒脱感" },
  lydian: { label: "利底亚调式 (Lydian)", intervals: [0, 2, 4, 6, 7, 9, 11], vibe: "电影配乐、梦幻悬浮" },
};

export const CHORD_QUALITIES: Record<ChordQualityId, { suffix: string; label: string; intervals: number[] }> = {
  maj: { suffix: "", label: "大三和弦", intervals: [0, 4, 7] },
  min: { suffix: "m", label: "小三和弦", intervals: [0, 3, 7] },
  dim: { suffix: "dim", label: "减三和弦", intervals: [0, 3, 6] },
  aug: { suffix: "aug", label: "增三和弦", intervals: [0, 4, 8] },
  sus2: { suffix: "sus2", label: "挂二和弦", intervals: [0, 2, 7] },
  sus4: { suffix: "sus4", label: "挂四和弦", intervals: [0, 5, 7] },
  maj7: { suffix: "maj7", label: "大七和弦", intervals: [0, 4, 7, 11] },
  "7": { suffix: "7", label: "属七和弦", intervals: [0, 4, 7, 10] },
  min7: { suffix: "m7", label: "小七和弦", intervals: [0, 3, 7, 10] },
  m7b5: { suffix: "m7b5", label: "半减七和弦", intervals: [0, 3, 6, 10] },
  add9: { suffix: "add9", label: "加九和弦", intervals: [0, 4, 7, 14] },
  "6": { suffix: "6", label: "大六和弦", intervals: [0, 4, 7, 9] },
};

export type ProgressionPreset = {
  id: string;
  name: string;
  vibe: string;
  bpm: number;
  steps: Array<{ degreeSemitone: number; quality: ChordQualityId; roman: string }>;
};

export const PROGRESSION_PRESETS: ProgressionPreset[] = [
  {
    id: "pop4",
    name: "流行万能 1-5-6-4",
    vibe: "华语/欧美流行金曲之王",
    bpm: 96,
    steps: [
      { degreeSemitone: 0, quality: "maj", roman: "I" },
      { degreeSemitone: 7, quality: "maj", roman: "V" },
      { degreeSemitone: 9, quality: "min", roman: "vi" },
      { degreeSemitone: 5, quality: "maj", roman: "IV" },
    ],
  },
  {
    id: "royal",
    name: "日系王道 4-5-3-6",
    vibe: "J-Pop / 动漫燃曲 / City Pop",
    bpm: 112,
    steps: [
      { degreeSemitone: 5, quality: "maj7", roman: "IVmaj7" },
      { degreeSemitone: 7, quality: "7", roman: "V7" },
      { degreeSemitone: 4, quality: "min7", roman: "iii7" },
      { degreeSemitone: 9, quality: "min7", roman: "vi7" },
    ],
  },
  {
    id: "canon",
    name: "卡农经典 1-5-6-3-4-1-4-5",
    vibe: "温暖循环、古典与民谣",
    bpm: 88,
    steps: [
      { degreeSemitone: 0, quality: "maj", roman: "I" },
      { degreeSemitone: 7, quality: "maj", roman: "V" },
      { degreeSemitone: 9, quality: "min", roman: "vi" },
      { degreeSemitone: 4, quality: "min", roman: "iii" },
      { degreeSemitone: 5, quality: "maj", roman: "IV" },
      { degreeSemitone: 0, quality: "maj", roman: "I" },
      { degreeSemitone: 5, quality: "maj", roman: "IV" },
      { degreeSemitone: 7, quality: "maj", roman: "V" },
    ],
  },
  {
    id: "jazz251",
    name: "爵士 2-5-1-6",
    vibe: "咖啡馆 Lo-Fi / 爵士摇摆",
    bpm: 92,
    steps: [
      { degreeSemitone: 2, quality: "min7", roman: "ii7" },
      { degreeSemitone: 7, quality: "7", roman: "V7" },
      { degreeSemitone: 0, quality: "maj7", roman: "Imaj7" },
      { degreeSemitone: 9, quality: "min7", roman: "vi7" },
    ],
  },
  {
    id: "emotional",
    name: "抒情小调 6-4-1-5",
    vibe: "深夜治愈、史诗感副歌",
    bpm: 82,
    steps: [
      { degreeSemitone: 9, quality: "min", roman: "vi" },
      { degreeSemitone: 5, quality: "maj", roman: "IV" },
      { degreeSemitone: 0, quality: "maj", roman: "I" },
      { degreeSemitone: 7, quality: "maj", roman: "V" },
    ],
  },
  {
    id: "lofi",
    name: "午夜 Lo-Fi 4-3-2-1",
    vibe: "慵懒七和弦下行",
    bpm: 78,
    steps: [
      { degreeSemitone: 5, quality: "maj7", roman: "IVmaj7" },
      { degreeSemitone: 4, quality: "min7", roman: "iii7" },
      { degreeSemitone: 2, quality: "min7", roman: "ii7" },
      { degreeSemitone: 0, quality: "maj7", roman: "Imaj7" },
    ],
  },
];

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function noteName(pc: number): string {
  return NOTE_NAMES_SHARP[mod12(pc)];
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function getScalePitchClasses(rootPc: number, scaleId: ScaleId): number[] {
  const def = SCALES[scaleId] || SCALES.major;
  return def.intervals.map((i) => mod12(rootPc + i));
}

export function getChordNotes(
  rootPc: number,
  quality: ChordQualityId,
  baseOctave = 4,
  inversion = 0,
): { symbol: string; pitchClasses: number[]; midiNotes: number[]; noteNames: string[] } {
  const def = CHORD_QUALITIES[quality] || CHORD_QUALITIES.maj;
  const baseMidi = (baseOctave + 1) * 12 + mod12(rootPc);
  const midiNotes = def.intervals.map((iv) => baseMidi + iv);
  const inv = Math.max(0, Math.min(midiNotes.length - 1, Math.floor(inversion)));
  for (let i = 0; i < inv; i++) {
    const first = midiNotes.shift();
    if (first !== undefined) midiNotes.push(first + 12);
  }
  const pitchClasses = midiNotes.map((m) => mod12(m));
  return {
    symbol: `${noteName(rootPc)}${def.suffix}`,
    pitchClasses,
    midiNotes,
    noteNames: pitchClasses.map(noteName),
  };
}

export function getDiatonicChords(rootPc: number, scaleId: "major" | "minor" = "major") {
  const majorTemplate: Array<{ iv: number; q: ChordQualityId; roman: string }> = [
    { iv: 0, q: "maj", roman: "I" },
    { iv: 2, q: "min", roman: "ii" },
    { iv: 4, q: "min", roman: "iii" },
    { iv: 5, q: "maj", roman: "IV" },
    { iv: 7, q: "maj", roman: "V" },
    { iv: 9, q: "min", roman: "vi" },
    { iv: 11, q: "dim", roman: "vii°" },
  ];
  const minorTemplate: Array<{ iv: number; q: ChordQualityId; roman: string }> = [
    { iv: 0, q: "min", roman: "i" },
    { iv: 2, q: "dim", roman: "ii°" },
    { iv: 3, q: "maj", roman: "III" },
    { iv: 5, q: "min", roman: "iv" },
    { iv: 7, q: "min", roman: "v" },
    { iv: 8, q: "maj", roman: "VI" },
    { iv: 10, q: "maj", roman: "VII" },
  ];
  const tpl = scaleId === "minor" ? minorTemplate : majorTemplate;
  return tpl.map((t) => {
    const pc = mod12(rootPc + t.iv);
    return {
      roman: t.roman,
      rootPc: pc,
      quality: t.q,
      chord: getChordNotes(pc, t.q, 4, 0),
    };
  });
}

export function transposeProgression(rootPc: number, preset: ProgressionPreset) {
  return preset.steps.map((s) => {
    const pc = mod12(rootPc + s.degreeSemitone);
    return {
      roman: s.roman,
      rootPc: pc,
      quality: s.quality,
      chord: getChordNotes(pc, s.quality, 4, 0),
    };
  });
}

/** 标准 6 弦吉他（1 弦高音 E4 到 6 弦低音 E2）指板 0..12 品音高矩阵 */
export const GUITAR_OPEN_MIDI = [64, 59, 55, 50, 45, 40] as const; // e B G D A E

export function computeTapBpm(timestampsMs: number[]): number | null {
  if (timestampsMs.length < 2) return null;
  const recent = timestampsMs.slice(-8);
  let sum = 0;
  let count = 0;
  for (let i = 1; i < recent.length; i++) {
    const diff = recent[i] - recent[i - 1];
    if (diff > 180 && diff < 2500) {
      sum += diff;
      count++;
    }
  }
  if (count === 0) return null;
  const avg = sum / count;
  return Math.max(30, Math.min(240, Math.round(60_000 / avg)));
}

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/** 纯 TypeScript 生成标准 SMF Type 0 二进制 MIDI 文件（可直接导入 GarageBand / Logic / FL Studio） */
export function buildProgressionMidi(rootPc: number, preset: ProgressionPreset, bpm = preset.bpm): Uint8Array {
  const ticksPerBeat = 480;
  const chordTicks = ticksPerBeat * 4; // 1 bar (4/4) per chord
  const tempoUs = Math.round(60_000_000 / Math.max(30, Math.min(240, bpm)));

  const track: number[] = [];
  // Meta Tempo event (FF 51 03 tt tt tt)
  track.push(0x00, 0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff);
  // Program Change: Acoustic Grand Piano (0)
  track.push(0x00, 0xc0, 0x00);

  const steps = transposeProgression(rootPc, preset);
  for (const step of steps) {
    const notes = step.chord.midiNotes;
    notes.forEach((m, idx) => {
      track.push(...writeVarLen(idx === 0 ? 0 : 0), 0x90, m & 0x7f, 0x5c);
    });
    notes.forEach((m, idx) => {
      track.push(...writeVarLen(idx === 0 ? chordTicks : 0), 0x80, m & 0x7f, 0x00);
    });
  }
  // End of Track
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header length 6
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ticksPerBeat >> 8) & 0xff,
    ticksPerBeat & 0xff,
  ];
  const trkLen = track.length;
  const trkHead = [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (trkLen >>> 24) & 0xff,
    (trkLen >>> 16) & 0xff,
    (trkLen >>> 8) & 0xff,
    trkLen & 0xff,
  ];
  return new Uint8Array([...header, ...trkHead, ...track]);
}

export function buildChordSheetMarkdown(rootPc: number, scaleId: ScaleId, preset: ProgressionPreset): string {
  const steps = transposeProgression(rootPc, preset);
  const scaleNotes = getScalePitchClasses(rootPc, scaleId).map(noteName).join(" - ");
  const lines = [
    `# 🎼 ${noteName(rootPc)} 调 · ${preset.name}`,
    "",
    `- **调式参考**：${noteName(rootPc)} ${SCALES[scaleId].label}（${scaleNotes}）`,
    `- **建议速度**：${preset.bpm} BPM · **氛围**：${preset.vibe}`,
    "",
    "## 和弦进行谱",
    "",
    "| 小节 | 级数 | 和弦名 | 构成音 |",
    "| :---: | :---: | :---: | --- |",
  ];
  steps.forEach((s, idx) => {
    lines.push(`| ${idx + 1} | ${s.roman} | **${s.chord.symbol}** | ${s.chord.noteNames.join(" - ")} |`);
  });
  return lines.join("\n");
}
