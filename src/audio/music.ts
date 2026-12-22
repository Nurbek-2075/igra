// И9 «Музыка»: вся музыка генерируется кодом (Web Audio), аудиофайлов нет.
import type { SceneId } from '../core/types';
import { kuiPhraseNotes, MELODY_SCALE, midiToFreq, patternFor, stepDuration, type Pattern } from './patterns';
import { makeNoiseBuffer, makeReverbIR, playDrum, playPluck, PluckBank, VoiceLimiter } from './synth';

export type MusicCue = SceneId | 'menu';

export interface Music {
  /** Вызывать из обработчика первого клика/клавиши: до этого браузер блокирует звук. */
  init(): void;
  setMuted(muted: boolean): void;
  /** Включить музыку для сцены или меню с переходом 2 с. */
  play(cue: MusicCue): void;
  /** Короткий фрагмент домбры для приёма «Күй». */
  kuiPhrase(): void;
}

const MASTER = 0.35;
const FADE = 2;
const LOOKAHEAD = 0.15;
const TICK_MS = 30;

interface Track {
  cue: MusicCue;
  pattern: Pattern;
  out: GainNode;
  drone: OscillatorNode[];
  droneNodes: AudioNode[];
  step: number;
  nextTime: number;
  stepDur: number;
  /** Время, после которого петля не планирует новых нот (идёт затухание). */
  endAt: number;
}

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  bus: GainNode;
  kuiBus: GainNode;
  bank: PluckBank;
  noise: AudioBuffer;
  voices: VoiceLimiter;
  timer: ReturnType<typeof setInterval>;
}

let engine: Engine | null = null;
let failed = false;
let muted = false;
let pendingCue: MusicCue | null = null;
let current: Track | null = null;
const fading = new Set<Track>();
let kuiCount = 0;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function buildEngine(): Engine | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.25;
  comp.connect(master).connect(ctx.destination);

  // Общая шина: сухой сигнал + лёгкий реверб.
  const bus = ctx.createGain();
  bus.connect(comp);
  const send = ctx.createGain();
  send.gain.value = 0.22;
  const verb = ctx.createConvolver();
  verb.buffer = makeReverbIR(ctx);
  bus.connect(send).connect(verb).connect(comp);

  const kuiBus = ctx.createGain();
  kuiBus.gain.value = 1;
  kuiBus.connect(bus);

  const bank = new PluckBank(ctx);
  // Заранее считаем струны, чтобы не было подтормаживаний во время игры.
  for (const m of [...MELODY_SCALE, ...MELODY_SCALE.map((x) => x - 12), 50, 55, 57]) bank.get(m);
  const noise = makeNoiseBuffer(ctx);
  const voices = new VoiceLimiter(40);
  const timer = setInterval(tick, TICK_MS);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!engine) return;
      if (document.hidden) void engine.ctx.suspend().catch(() => {});
      else void engine.ctx.resume().catch(() => {});
    });
  }
  return { ctx, master, bus, kuiBus, bank, noise, voices, timer };
}

function makeTrack(e: Engine, cue: MusicCue): Track {
  const { ctx } = e;
  const pattern = patternFor(cue);
  const now = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, now);
  out.gain.linearRampToValueAtTime(1, now + FADE);
  out.connect(e.bus);

  // Бурдон: две слегка расстроенные пилы через фильтр — тихий фон.
  const drone: OscillatorNode[] = [];
  const droneNodes: AudioNode[] = [];
  if (pattern.drone.length) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const dg = ctx.createGain();
    dg.gain.value = pattern.droneGain;
    lp.connect(dg).connect(out);
    droneNodes.push(lp, dg);
    pattern.drone.forEach((m, i) => {
      for (const detune of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiToFreq(m);
        o.detune.value = detune + i * 2;
        o.connect(lp);
        o.start(now);
        drone.push(o);
      }
    });
  }

  const stepDur = stepDuration(pattern.bpm);
  return {
    cue,
    pattern,
    out,
    drone,
    droneNodes,
    step: 0,
    nextTime: now + 0.05,
    stepDur,
    endAt: Infinity,
  };
}

/** Ставит все ноты и удары одного шага сетки на время t. */
function scheduleStep(e: Engine, tr: Track, step: number, t: number): void {
  const p = tr.pattern;
  // Лёгкая «живая» неровность, детерминированная по шагу.
  const human = ((step * 37) % 7) * 0.0012;
  for (const n of notesAt(p, step)) {
    playPluck(e.ctx, e.bank, e.voices, tr.out, t + n.offset + human, n.midi, n.vel, n.pan);
  }
  for (const d of drumsAt(p, step)) {
    playDrum(e.ctx, e.noise, e.voices, tr.out, t + human, d.kind, d.vel);
  }
}

const noteIndex = new WeakMap<Pattern, { notes: Pattern['notes'][]; drums: Pattern['drums'][] }>();
function indexOf(p: Pattern) {
  let idx = noteIndex.get(p);
  if (!idx) {
    const notes: Pattern['notes'][] = Array.from({ length: p.steps }, () => []);
    const drums: Pattern['drums'][] = Array.from({ length: p.steps }, () => []);
    for (const n of p.notes) if (n.step >= 0 && n.step < p.steps) notes[n.step].push(n);
    for (const d of p.drums) if (d.step >= 0 && d.step < p.steps) drums[d.step].push(d);
    idx = { notes, drums };
    noteIndex.set(p, idx);
  }
  return idx;
}
function notesAt(p: Pattern, step: number) {
  return indexOf(p).notes[step] ?? [];
}
function drumsAt(p: Pattern, step: number) {
  return indexOf(p).drums[step] ?? [];
}

function runTrack(e: Engine, tr: Track): void {
  const now = e.ctx.currentTime;
  // После паузы/подвисания вкладки не догоняем пропущенные ноты пачкой.
  if (tr.nextTime < now - 0.1) tr.nextTime = now + 0.02;
  const horizon = Math.min(now + LOOKAHEAD, tr.endAt);
  let guard = 0;
  while (tr.nextTime < horizon && guard++ < 64) {
    scheduleStep(e, tr, tr.step, tr.nextTime);
    tr.nextTime += tr.stepDur;
    tr.step = (tr.step + 1) % tr.pattern.steps;
  }
}

function tick(): void {
  const e = engine;
  if (!e || e.ctx.state !== 'running') return;
  if (current) runTrack(e, current);
  for (const tr of fading) runTrack(e, tr);
}

function disposeTrack(tr: Track): void {
  for (const o of tr.drone) {
    try {
      o.stop();
    } catch {
      /* уже остановлен */
    }
    o.disconnect();
  }
  for (const n of tr.droneNodes) n.disconnect();
  tr.out.disconnect();
  tr.drone = [];
  tr.droneNodes = [];
  fading.delete(tr);
}

function fadeOut(e: Engine, tr: Track): void {
  const now = e.ctx.currentTime;
  const g = tr.out.gain;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  g.linearRampToValueAtTime(0, now + FADE);
  tr.endAt = now + FADE;
  fading.add(tr);
  // Звенящие хвосты нот (до 1.6 с) уже приглушены гейном — можно отключать.
  setTimeout(() => disposeTrack(tr), FADE * 1000 + 200);
}

function startCue(e: Engine, cue: MusicCue): void {
  if (current && current.cue === cue) return;
  if (current) fadeOut(e, current);
  current = makeTrack(e, cue);
}

export const music: Music = {
  init() {
    if (failed) return;
    if (!engine) {
      try {
        engine = buildEngine();
      } catch {
        engine = null;
      }
      if (!engine) {
        failed = true;
        return;
      }
    }
    const e = engine;
    if (e.ctx.state === 'suspended') void e.ctx.resume().catch(() => {});
    if (pendingCue) {
      const cue = pendingCue;
      pendingCue = null;
      try {
        startCue(e, cue);
      } catch {
        /* без звука — не ломаем игру */
      }
    }
  },

  setMuted(m: boolean) {
    muted = m;
    const e = engine;
    if (!e) return;
    try {
      const now = e.ctx.currentTime;
      const g = e.master.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(m ? 0 : MASTER, now + 0.2);
    } catch {
      /* ignore */
    }
  },

  play(cue: MusicCue) {
    if (!engine) {
      pendingCue = cue;
      return;
    }
    try {
      startCue(engine, cue);
    } catch {
      /* ignore */
    }
  },

  kuiPhrase() {
    const e = engine;
    if (!e || e.ctx.state !== 'running') return;
    try {
      const t0 = e.ctx.currentTime + 0.05;
      for (const n of kuiPhraseNotes(++kuiCount)) {
        playPluck(e.ctx, e.bank, e.voices, e.kuiBus, t0 + n.time, n.midi, n.vel * 1.1, 0.3);
        // Октавный призвук делает фразу ярче на фоне битвы.
        if (n.vel >= 1) playPluck(e.ctx, e.bank, e.voices, e.kuiBus, t0 + n.time + 0.008, n.midi - 12, 0.6, -0.2);
      }
    } catch {
      /* ignore */
    }
  },
};
