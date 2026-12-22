// Чистые функции музыки: без Web Audio, тестируются в node.
import type { MusicCue } from './music';

export type MusicKind = 'dombra' | 'drums';

/** Нота струны: шаг сетки (шестнадцатые), MIDI-нота, громкость, панорама, сдвиг в секундах. */
export interface NoteEv {
  step: number;
  midi: number;
  vel: number;
  pan: number;
  offset: number;
}

/** Удар барабана: low — большой кос-барабан, high — короткий «тақ». */
export interface DrumEv {
  step: number;
  kind: 'low' | 'high';
  vel: number;
}

export interface Pattern {
  bpm: number;
  /** Длина петли в шестнадцатых. */
  steps: number;
  notes: NoteEv[];
  drums: DrumEv[];
  /** Бурдон под музыкой (MIDI), громкость бурдона. */
  drone: number[];
  droneGain: number;
}

interface CueConfig {
  kind: MusicKind;
  bpm: number;
  bars: number;
  seed: number;
  /** Насколько густой ритм: 0 — спокойный, 2 — плотный төкпе. */
  density: 0 | 1 | 2;
}

const CUES: Record<MusicCue, CueConfig> = {
  menu: { kind: 'dombra', bpm: 92, bars: 8, seed: 11, density: 1 },
  '1.1': { kind: 'drums', bpm: 100, bars: 4, seed: 21, density: 1 },
  '1.2': { kind: 'dombra', bpm: 108, bars: 16, seed: 31, density: 2 },
  '2.1': { kind: 'dombra', bpm: 84, bars: 8, seed: 41, density: 0 },
  '2.2': { kind: 'drums', bpm: 104, bars: 4, seed: 51, density: 1 },
  '2.3': { kind: 'dombra', bpm: 100, bars: 8, seed: 61, density: 1 },
  '2.4': { kind: 'drums', bpm: 138, bars: 4, seed: 71, density: 2 },
  '2.5': { kind: 'dombra', bpm: 116, bars: 16, seed: 81, density: 2 },
};

export function cueConfig(cue: MusicCue): CueConfig {
  return CUES[cue];
}

export function cueKind(cue: MusicCue): MusicKind {
  return CUES[cue].kind;
}

/** Детерминированный ГПСЧ mulberry32. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Ре-дорийский лад на верхней струне: D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5. */
export const MELODY_SCALE = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];
/** Опорные ступени (пентатоника D F G A C) — на них чаще останавливается мелодия. */
const STRONG = new Set([62, 65, 67, 69, 72, 74, 77, 79]);
/** Нижняя струна (домбра строится квартой): D3 и G3, иногда A3. */
const LOW_STRING = [50, 55, 57];

/** Ритмы такта (шестнадцатые). Чётные шаги — удар вниз по двум струнам, нечётные — вверх. */
const RHYTHMS: number[][][] = [
  // 0 — спокойный шертпе
  [
    [0, 3, 4, 8, 11, 12],
    [0, 4, 6, 8, 12],
    [0, 2, 3, 8, 10, 11],
  ],
  // 1 — средний
  [
    [0, 2, 3, 4, 6, 8, 10, 11, 12, 14],
    [0, 3, 4, 6, 8, 11, 12, 14],
    [0, 2, 4, 6, 7, 8, 10, 12, 14, 15],
  ],
  // 2 — плотный төкпе (быстрые триады)
  [
    [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14],
    [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15],
    [0, 1, 2, 4, 6, 8, 9, 10, 12, 14, 15],
  ],
];

type Motif = { rhythm: number[]; line: number[] };

function clampIdx(i: number): number {
  return Math.max(0, Math.min(MELODY_SCALE.length - 1, i));
}

/** Мотив на один такт: ритм + мелодическая линия (повторы нот — характерно для төкпе). */
function makeMotif(r: () => number, density: 0 | 1 | 2, startIdx: number): Motif {
  const pool = RHYTHMS[density];
  const rhythm = pool[Math.floor(r() * pool.length)];
  const line: number[] = [];
  let idx = startIdx;
  let hold = 0;
  for (let i = 0; i < rhythm.length; i++) {
    if (hold <= 0) {
      const stepSize = r() < 0.6 ? 1 : 2;
      idx = clampIdx(idx + (r() < 0.5 ? -stepSize : stepSize));
      hold = 1 + Math.floor(r() * 3);
    }
    line.push(idx);
    hold--;
  }
  return { rhythm, line };
}

/** Вариация мотива: пара нот сдвигается на ступень, ритм тот же. */
function vary(m: Motif, r: () => number): Motif {
  const line = m.line.slice();
  const changes = 1 + Math.floor(r() * 2);
  for (let c = 0; c < changes; c++) {
    const i = Math.floor(r() * line.length);
    line[i] = clampIdx(line[i] + (r() < 0.5 ? -1 : 1));
  }
  return { rhythm: m.rhythm, line };
}

/** Каденция: вторая половина такта плавно спускается к ближайшей тонике (D4 или D5). */
function cadence(m: Motif): Motif {
  const line = m.line.slice();
  const n = line.length;
  const lowT = MELODY_SCALE.indexOf(62);
  const highT = MELODY_SCALE.indexOf(74);
  const target = Math.abs(line[0] - highT) < Math.abs(line[0] - lowT) ? highT : lowT;
  const half = Math.floor(n / 2);
  for (let i = half; i < n; i++) {
    const t = (i - half + 1) / (n - half);
    line[i] = clampIdx(Math.round(line[i] + (target - line[i]) * t));
  }
  line[n - 1] = target;
  return { rhythm: m.rhythm, line };
}

/** Форма петли: A A' B B' A A'' C каденция (повторяется для 16 тактов с новыми вариациями). */
function dombraPattern(cfg: CueConfig): Pattern {
  const r = rng(cfg.seed);
  const A = makeMotif(r, cfg.density, 3);
  const B = makeMotif(r, cfg.density, 6);
  const C = makeMotif(r, cfg.density, 5);
  const notes: NoteEv[] = [];
  for (let bar = 0; bar < cfg.bars; bar++) {
    const pos = bar % 8;
    let m: Motif;
    if (pos === 0) m = bar === 0 ? A : vary(A, r);
    else if (pos === 1 || pos === 5) m = vary(A, r);
    else if (pos === 2) m = B;
    else if (pos === 3) m = vary(B, r);
    else if (pos === 4) m = A;
    else if (pos === 6) m = vary(C, r);
    else m = cadence(vary(A, r));
    const low = pos === 2 || pos === 3 ? LOW_STRING[1] : pos === 6 ? LOW_STRING[2] : LOW_STRING[0];
    m.rhythm.forEach((s, i) => {
      const step = bar * 16 + s;
      const down = s % 2 === 0;
      const accent = s % 4 === 0 ? 1 : 0.8;
      let midi = MELODY_SCALE[m.line[i]];
      // На сильной доле предпочитаем опорную ступень.
      if (s % 8 === 0 && !STRONG.has(midi)) midi = MELODY_SCALE[clampIdx(m.line[i] - 1)];
      notes.push({ step, midi, vel: (down ? 0.9 : 0.6) * accent, pan: 0.15, offset: 0 });
      if (down) notes.push({ step, midi: low, vel: 0.55 * accent, pan: -0.15, offset: 0.012 });
    });
  }
  return {
    bpm: cfg.bpm,
    steps: cfg.bars * 16,
    notes,
    drums: [],
    drone: [38],
    droneGain: 0.025,
  };
}

/** Битва: кос-барабан + «тақ», каждый 4-й такт — дробь-заполнение. */
function drumPattern(cfg: CueConfig): Pattern {
  const r = rng(cfg.seed);
  const drums: DrumEv[] = [];
  const base = cfg.density === 2 ? [0, 3, 6, 8, 10, 12, 14] : [0, 6, 8, 12];
  for (let bar = 0; bar < cfg.bars; bar++) {
    const last = bar === cfg.bars - 1;
    for (const s of base) {
      if (last && s >= 8) continue;
      drums.push({ step: bar * 16 + s, kind: 'low', vel: s === 0 ? 1 : 0.7 + r() * 0.15 });
    }
    for (const s of [4, 12]) {
      if (last && s >= 8) continue;
      drums.push({ step: bar * 16 + s, kind: 'high', vel: 0.5 + r() * 0.2 });
    }
    if (r() < 0.5 && !last) drums.push({ step: bar * 16 + 15, kind: 'high', vel: 0.35 });
    if (last) {
      // Дробь в конце петли: нарастающие удары.
      for (let s = 8; s < 16; s++) {
        drums.push({ step: bar * 16 + s, kind: s % 2 === 0 ? 'low' : 'high', vel: 0.45 + (s - 8) * 0.07 });
      }
    }
  }
  drums.sort((a, b) => a.step - b.step);
  return {
    bpm: cfg.bpm,
    steps: cfg.bars * 16,
    notes: [],
    drums,
    drone: [38, 45],
    droneGain: cfg.density === 2 ? 0.035 : 0.03,
  };
}

const cache = new Map<MusicCue, Pattern>();

export function patternFor(cue: MusicCue): Pattern {
  let p = cache.get(cue);
  if (!p) {
    const cfg = CUES[cue];
    p = cfg.kind === 'dombra' ? dombraPattern(cfg) : drumPattern(cfg);
    cache.set(cue, p);
  }
  return p;
}

/** Секунд на шестнадцатую. */
export function stepDuration(bpm: number): number {
  return 60 / bpm / 4;
}

/** Фраза «Күй»: быстрый яркий взлёт и спуск, ~2.4 с. Времена — в секундах от начала. */
export function kuiPhraseNotes(seed: number): { time: number; midi: number; vel: number }[] {
  const r = rng(seed * 7919 + 3);
  const dt = 0.1;
  const out: { time: number; midi: number; vel: number }[] = [];
  let idx = 3 + Math.floor(r() * 3);
  const n = 22;
  for (let i = 0; i < n; i++) {
    const up = i < n / 2;
    if (i % 3 !== 2) idx = clampIdx(idx + (up ? 1 : -1) * (r() < 0.7 ? 1 : 0));
    const midi = i === n - 1 ? 74 : MELODY_SCALE[idx];
    out.push({ time: i * dt + (i % 3 === 0 ? 0 : 0.01), midi, vel: i % 3 === 0 ? 1 : 0.7 });
  }
  return out;
}
