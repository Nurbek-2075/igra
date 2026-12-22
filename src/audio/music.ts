// И9 «Музыка»: вся музыка генерируется кодом (Web Audio), аудиофайлов нет.
import { on } from '../core/events';
import type { SceneId } from '../core/types';
import { kuiPhraseNotes, MELODY_SCALE, midiToFreq, patternFor, stepDuration, type Pattern } from './patterns';
import { makeNoiseBuffer, makeReverbIR, playDrum, playPluck, PluckBank, VoiceLimiter } from './synth';

export type MusicCue = SceneId | 'menu';

export interface Music {
  /** Вызывать из обработчика первого клика/клавиши: до этого браузер блокирует звук. */
  init(): void;
  setMuted(muted: boolean): void;
  /** На паузе боя музыка приглушается и новые барабаны/ноты не планируются. */
  setPaused(paused: boolean): void;
  /** Резкий обрыв музыки при потере повозки (И5) с плавным возвратом. */
  cut(holdSeconds?: number): void;
  /** Включить музыку для сцены или меню с переходом 2 с. */
  play(cue: MusicCue): void;
  /** Короткий фрагмент домбры для приёма «Күй». */
  kuiPhrase(): void;
  /** Плавное приглушение музыки под реплики голоса (−6 дБ). */
  setDucking(active: boolean): void;
}

export const MUSIC_MASTER = 0.35;
export const MUSIC_PAUSE_FACTOR = 0.18;
export const MUSIC_CUT_HOLD = 1.7;
const VOICE_DUCK_GAIN = 0.5;
const VOICE_DUCK_ATTACK = 0.08;
const VOICE_DUCK_RELEASE = 0.45;
const MUSIC_CUT_DOWN = 0.03;
const MUSIC_CUT_UP = 0.8;
const FADE = 2;
const LOOKAHEAD = 0.15;
const TICK_MS = 30;

/** Целевая громкость мастера с учётом mute, паузы и обрыва на потере повозки. */
export function targetMasterGain(muted: boolean, paused: boolean, ducked: boolean): number {
  if (muted || ducked) return 0;
  return paused ? MUSIC_MASTER * MUSIC_PAUSE_FACTOR : MUSIC_MASTER;
}

/** При быстром пропуске (N) оставляем не больше maxActive затухающих треков. */
export function trimFadingTracks<T>(tracks: Set<T>, dispose: (tr: T) => void, maxActive = 0): void {
  const list = [...tracks];
  const dropCount = Math.max(0, list.length - maxActive);
  for (let i = 0; i < dropCount; i++) dispose(list[i]);
}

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
  fadeTimer: ReturnType<typeof setTimeout> | null;
}

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  voiceDuck: GainNode;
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
let paused = false;
let ducked = false;
let voiceDucked = false;
let cutTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCue: MusicCue | null = null;
let current: Track | null = null;
const fading = new Set<Track>();
let kuiCount = 0;

function applyMasterGain(e: Engine, rampSec: number): void {
  const now = e.ctx.currentTime;
  const g = e.master.gain;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  g.linearRampToValueAtTime(targetMasterGain(muted, paused, ducked), now + rampSec);
}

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
  master.gain.value = targetMasterGain(muted, paused, ducked);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.25;
  const voiceDuck = ctx.createGain();
  voiceDuck.gain.value = voiceDucked ? VOICE_DUCK_GAIN : 1;
  comp.connect(voiceDuck).connect(master).connect(ctx.destination);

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
  return { ctx, master, voiceDuck, bus, kuiBus, bank, noise, voices, timer };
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
    fadeTimer: null,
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
  if (!e || e.ctx.state !== 'running' || paused) return;
  if (current) runTrack(e, current);
  for (const tr of fading) runTrack(e, tr);
}

function disposeTrack(tr: Track): void {
  if (tr.fadeTimer !== null) {
    clearTimeout(tr.fadeTimer);
    tr.fadeTimer = null;
  }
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
  tr.fadeTimer = setTimeout(() => disposeTrack(tr), FADE * 1000 + 200);
}

function startCue(e: Engine, cue: MusicCue): void {
  if (current && current.cue === cue) return;
  // Завершаем ранее затухающие треки, чтобы при быстром N не звучало > 2 мелодий.
  trimFadingTracks(fading, disposeTrack, 0);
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
      applyMasterGain(e, 0.2);
    } catch {
      /* ignore */
    }
  },

  setPaused(p: boolean) {
    paused = p;
    const e = engine;
    if (!e) return;
    try {
      applyMasterGain(e, 0.2);
    } catch {
      /* ignore */
    }
  },

  cut(holdSeconds = MUSIC_CUT_HOLD) {
    if (cutTimer !== null) clearTimeout(cutTimer);
    ducked = true;
    const e = engine;
    if (e) {
      try {
        applyMasterGain(e, MUSIC_CUT_DOWN);
      } catch {
        /* ignore */
      }
    }
    const ms = Math.max(0, Number.isFinite(holdSeconds) ? holdSeconds : MUSIC_CUT_HOLD) * 1000;
    cutTimer = setTimeout(() => {
      cutTimer = null;
      ducked = false;
      const eng = engine;
      if (!eng) return;
      try {
        applyMasterGain(eng, MUSIC_CUT_UP);
      } catch {
        /* ignore */
      }
    }, ms);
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

  setDucking(active: boolean) {
    voiceDucked = active;
    const e = engine;
    if (!e) return;
    try {
      const now = e.ctx.currentTime;
      const g = e.voiceDuck.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(active ? VOICE_DUCK_GAIN : 1, now + (active ? VOICE_DUCK_ATTACK : VOICE_DUCK_RELEASE));
    } catch {
      /* ignore */
    }
  },
};

// И5: при потере повозки музыка резко обрывается и плавно возвращается, бой не останавливается.
on('cartLost', () => music.cut());
