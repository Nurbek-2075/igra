// И6 «Звуки боя и природы»: всё синтезируется кодом (Web Audio), аудиофайлов нет.
// AudioContext создаётся только в sfx.init() — из первого жеста игрока.
import { on } from '../core/events';
import type { SceneId, SquadKind, SquadState } from '../core/types';
import { ambienceFor, approach, GALLOP_BEATS, gallopPeriod, gallopingCount, hoofLevel, RateLimiter } from './sfx-logic';
import { makeNoiseBuffer, VoiceLimiter } from './synth';

export interface Sfx {
  /** Вызывать из первого клика/клавиши. */
  init(): void;
  setMuted(muted: boolean): void;
  /** Пауза боя: бой замолкает (природа может остаться тише). */
  setPaused(paused: boolean): void;
  /** Каждый кадр в бою: громкость копыт по числу скачущих отрядов. Вне боя — пустой массив. */
  update(dt: number, squads: readonly SquadState[]): void;
}

const MASTER = 0.5;
/** Общая тихая громкость природы (ветер/дождь — фон). */
const WIND_GAIN = 0.16;
const RAIN_GAIN = 0.07;
const NATURE_PAUSED = 0.3;
const MAX_VOICES = 24;
/** Капли дождя не занимают последние голоса — их оставляем бою. */
const DROP_VOICES = 14;
const LOOKAHEAD = 0.2;
const TICK_MS = 50;
const HOOF_TAU = 0.1;

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  nature: GainNode;
  battle: GainNode;
  hoofBus: GainNode;
  windLevel: GainNode;
  rainLevel: GainNode;
  noise: AudioBuffer;
  voices: VoiceLimiter;
  timer: ReturnType<typeof setInterval>;
}

let engine: Engine | null = null;
let failed = false;
let muted = false;
let paused = false;
let scene: SceneId | null = null;
let subscribed = false;

// Копыта: сглаженная громкость и lookahead-планировщик по ctx.currentTime.
let hoofCount = 0;
let hoofTarget = 0;
let hoofSmooth = 0;
let hoofNext = 0;
let hoofBeat = 0;
// Капли дождя.
let rainNext = 0;

const hitLimit = new RateLimiter(1 / 8);
const volleyLimit = new RateLimiter(0.25);
const hornLimit = new RateLimiter(3);
const cartLimit = new RateLimiter(0.8);

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** Плавно ведёт параметр к значению (без щелчков). */
function glide(param: AudioParam, value: number, now: number, tau: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.setTargetAtTime(value, now, tau);
}

function buildEngine(): Engine | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 10;
  comp.ratio.value = 5;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  comp.connect(master).connect(ctx.destination);

  const nature = ctx.createGain();
  nature.gain.value = paused ? NATURE_PAUSED : 1;
  nature.connect(comp);
  const battle = ctx.createGain();
  battle.gain.value = paused ? 0 : 1;
  battle.connect(comp);
  const hoofBus = ctx.createGain();
  hoofBus.gain.value = 0;
  hoofBus.connect(battle);

  // Один буфер шума на всё (2 с), создаётся один раз.
  const noise = makeNoiseBuffer(ctx, 2);

  // Ветер: петля шума → полоса, частота и громкость медленно «гуляют».
  const windSrc = ctx.createBufferSource();
  windSrc.buffer = noise;
  windSrc.loop = true;
  const windBp = ctx.createBiquadFilter();
  windBp.type = 'bandpass';
  windBp.frequency.value = 450;
  windBp.Q.value = 0.8;
  const windMod = ctx.createGain();
  windMod.gain.value = 0.65;
  const windLevel = ctx.createGain();
  windLevel.gain.value = 0;
  windSrc.connect(windBp).connect(windMod).connect(windLevel).connect(nature);
  const lfoF = ctx.createOscillator();
  lfoF.frequency.value = 0.07;
  const lfoFDepth = ctx.createGain();
  lfoFDepth.gain.value = 220;
  lfoF.connect(lfoFDepth).connect(windBp.frequency);
  const lfoA = ctx.createOscillator();
  lfoA.frequency.value = 0.11;
  const lfoADepth = ctx.createGain();
  lfoADepth.gain.value = 0.33;
  lfoA.connect(lfoADepth).connect(windMod.gain);

  // Дождь: петля шума через верхний фильтр — ровное шуршание; капли ставит планировщик.
  const rainSrc = ctx.createBufferSource();
  rainSrc.buffer = noise;
  rainSrc.loop = true;
  rainSrc.playbackRate.value = 0.93;
  const rainHp = ctx.createBiquadFilter();
  rainHp.type = 'highpass';
  rainHp.frequency.value = 1400;
  const rainLp = ctx.createBiquadFilter();
  rainLp.type = 'lowpass';
  rainLp.frequency.value = 7000;
  const rainLevel = ctx.createGain();
  rainLevel.gain.value = 0;
  rainSrc.connect(rainHp).connect(rainLp).connect(rainLevel).connect(nature);

  const t0 = ctx.currentTime;
  windSrc.start(t0);
  rainSrc.start(t0, 1);
  lfoF.start(t0);
  lfoA.start(t0);

  const voices = new VoiceLimiter(MAX_VOICES);
  const timer = setInterval(tick, TICK_MS);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!engine) return;
      if (document.hidden) void engine.ctx.suspend().catch(() => {});
      else void engine.ctx.resume().catch(() => {});
    });
  }
  return { ctx, master, nature, battle, hoofBus, windLevel, rainLevel, noise, voices, timer };
}

function applyAmbience(e: Engine): void {
  const a = ambienceFor(scene);
  const now = e.ctx.currentTime;
  glide(e.windLevel.gain, a.wind * WIND_GAIN, now, 0.8);
  glide(e.rainLevel.gain, a.rain * RAIN_GAIN, now, 0.8);
}

function applyPause(e: Engine): void {
  const now = e.ctx.currentTime;
  glide(e.battle.gain, paused ? 0 : 1, now, 0.05);
  glide(e.nature.gain, paused ? NATURE_PAUSED : 1, now, 0.15);
}

/** Можно ли сейчас ставить одноразовый звук. */
function live(): Engine | null {
  const e = engine;
  if (!e || e.ctx.state !== 'running') return null;
  return e;
}

/**
 * Запускает источники и чистит все ноды по окончании: голос освобождается,
 * всё отключается в onended. Все источники останавливаются в один момент.
 */
function oneShot(e: Engine, srcs: AudioScheduledSourceNode[], nodes: AudioNode[], start: number, stop: number): void {
  for (const s of srcs) s.start(start);
  for (const s of srcs) s.stop(stop);
  srcs[0].onended = () => {
    e.voices.release();
    for (const s of srcs) s.disconnect();
    for (const n of nodes) n.disconnect();
  };
}

function noiseSrc(e: Engine): AudioBufferSourceNode {
  const s = e.ctx.createBufferSource();
  s.buffer = e.noise;
  return s;
}

/** Глухой удар копыта: синус с падением частоты + низкий шумовой «тук». */
function playHoof(e: Engine, t: number, vel: number): void {
  if (!e.voices.tryTake()) return;
  const { ctx } = e;
  const v = Math.min(1, vel);
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  const f = rand(85, 110);
  osc.frequency.setValueAtTime(f, t);
  osc.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.08);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.55 * v, t + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  const ns = noiseSrc(e);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = rand(500, 800);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.4 * v, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.4, 0.4);
  osc.connect(og).connect(pan);
  ns.connect(lp).connect(ng).connect(pan);
  pan.connect(e.hoofBus);
  ns.start(t, rand(0, 1.8));
  oneShot(e, [osc], [og, lp, ng, pan], t, t + 0.14);
  ns.stop(t + 0.14);
  ns.onended = () => ns.disconnect();
}

/** Капля: короткий щелчок шума в узкой полосе на случайной высоте. */
function playDrop(e: Engine, t: number): void {
  if (e.voices.active >= DROP_VOICES || !e.voices.tryTake()) return;
  const { ctx } = e;
  const ns = noiseSrc(e);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = rand(2500, 6500);
  bp.Q.value = 6;
  const g = ctx.createGain();
  g.gain.setValueAtTime(rand(1.2, 2.8), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.8, 0.8);
  ns.connect(bp).connect(g).connect(pan).connect(e.rainLevel);
  const end = t + 0.04;
  ns.start(t, rand(0, 1.9));
  ns.stop(end);
  ns.onended = () => {
    e.voices.release();
    ns.disconnect();
    bp.disconnect();
    g.disconnect();
    pan.disconnect();
  };
}

/** Удар оружия: металл (звенящие негармоничные обертоны) или дерево (глухой щелчок). */
function playHit(e: Engine, kind: SquadKind): void {
  if (!e.voices.tryTake()) return;
  const { ctx } = e;
  const t = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.gain.value = 0.32;
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.5, 0.5);
  out.connect(pan).connect(e.battle);
  const srcs: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [out, pan];
  let dur: number;
  if (kind === 'spear') {
    // Дерево: треугольник с падением + полосовой шум.
    dur = 0.12;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    const f = rand(170, 260);
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.7, t + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(og).connect(out);
    srcs.push(o);
    nodes.push(og);
  } else {
    // Металл: три негармоничных синуса с быстрым спадом.
    dur = 0.3;
    const f = rand(650, 1150);
    for (const [ratio, amp] of [
      [1, 0.4],
      [2.76, 0.25],
      [5.4, 0.12],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * ratio;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(amp, t + 0.002);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur / ratio + 0.05);
      o.connect(og).connect(out);
      srcs.push(o);
      nodes.push(og);
    }
  }
  // Общий шумовой щелчок удара.
  const ns = noiseSrc(e);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = kind === 'spear' ? rand(700, 1100) : rand(2500, 4000);
  bp.Q.value = 2;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.5, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  ns.connect(bp).connect(ng).connect(out);
  srcs.push(ns);
  nodes.push(bp, ng);
  oneShot(e, srcs, nodes, t, t + dur + 0.06);
}

/** Залп: несколько шуршащих свистов, полоса шума скользит сверху вниз. */
function playVolley(e: Engine): void {
  if (!e.voices.tryTake()) return;
  const { ctx } = e;
  const t = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.gain.value = 0.5;
  out.connect(e.battle);
  const srcs: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [out];
  const end = t + 0.85;
  for (let i = 0; i < 3; i++) {
    const t1 = t + rand(0, 0.12);
    const ns = noiseSrc(e);
    ns.playbackRate.value = rand(0.9, 1.1);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(rand(2800, 3600), t1);
    bp.frequency.exponentialRampToValueAtTime(rand(900, 1300), t1 + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setValueAtTime(0.0001, t1);
    g.gain.exponentialRampToValueAtTime(0.35, t1 + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.65);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.6, 0.6);
    ns.connect(bp).connect(g).connect(pan).connect(out);
    srcs.push(ns);
    nodes.push(bp, g, pan);
  }
  for (const s of srcs) (s as AudioBufferSourceNode).start(t, rand(0, 1.1));
  for (const s of srcs) s.stop(end);
  srcs[0].onended = () => {
    e.voices.release();
    for (const s of srcs) s.disconnect();
    for (const n of nodes) n.disconnect();
  };
}

/** Рог (кернай): низкий медный тон — две пилы через раскрывающийся фильтр, с вибрато. */
function playHorn(e: Engine): void {
  if (!e.voices.tryTake()) return;
  const { ctx } = e;
  const t = ctx.currentTime + 0.02;
  const dur = 1.9;
  const f = 98; // соль большой октавы
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 2;
  lp.frequency.setValueAtTime(250, t);
  lp.frequency.linearRampToValueAtTime(1500, t + 0.3);
  lp.frequency.linearRampToValueAtTime(950, t + 0.9);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.38, t + 0.15);
  g.gain.setValueAtTime(0.38, t + dur - 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lp.connect(g).connect(e.battle);
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.2;
  const vibDepth = ctx.createGain();
  vibDepth.gain.setValueAtTime(0, t);
  vibDepth.gain.linearRampToValueAtTime(22, t + 0.6); // центы, вибрато «разгорается»
  vib.connect(vibDepth);
  const srcs: AudioScheduledSourceNode[] = [vib];
  const nodes: AudioNode[] = [lp, g, vibDepth];
  for (const [mul, det, amp] of [
    [1, -4, 0.6],
    [1, 5, 0.6],
    [2, 0, 0.25],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    // «Подъезд» губами снизу к ноте.
    o.frequency.setValueAtTime(f * mul * 0.93, t);
    o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.18);
    o.detune.value = det;
    vibDepth.connect(o.detune);
    const og = ctx.createGain();
    og.gain.value = amp;
    o.connect(og).connect(lp);
    srcs.push(o);
    nodes.push(og);
  }
  oneShot(e, srcs, nodes, t, t + dur + 0.05);
}

/** Потеря повозки: тяжёлый низкий удар с гулким хвостом. */
function playCartLost(e: Engine): void {
  if (!e.voices.tryTake()) return;
  const { ctx } = e;
  const t = ctx.currentTime + 0.01;
  const dur = 2.2;
  const out = ctx.createGain();
  out.gain.value = 0.7;
  out.connect(e.battle);
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(75, t);
  o.frequency.exponentialRampToValueAtTime(32, t + 1.4);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(1, t + 0.008);
  og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(og).connect(out);
  const drone = ctx.createOscillator();
  drone.type = 'sawtooth';
  drone.frequency.value = 55;
  const dlp = ctx.createBiquadFilter();
  dlp.type = 'lowpass';
  dlp.frequency.value = 220;
  const dg = ctx.createGain();
  dg.gain.setValueAtTime(0.0001, t);
  dg.gain.exponentialRampToValueAtTime(0.22, t + 0.25);
  dg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  drone.connect(dlp).connect(dg).connect(out);
  const ns = noiseSrc(e);
  const nlp = ctx.createBiquadFilter();
  nlp.type = 'lowpass';
  nlp.frequency.value = 200;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(1.2, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  ns.connect(nlp).connect(ng).connect(out);
  oneShot(e, [o, drone, ns], [out, og, dlp, dg, nlp, ng], t, t + dur + 0.05);
}

/** Планировщик: копыта и капли ставятся заранее на LOOKAHEAD по ctx.currentTime. */
function tick(): void {
  const e = live();
  if (!e) return;
  try {
    const now = e.ctx.currentTime;
    const horizon = now + LOOKAHEAD;

    // Копыта.
    if (!paused && hoofSmooth > 0.02 && hoofCount > 0) {
      if (hoofNext < now - 0.1) {
        hoofNext = now + 0.03;
        hoofBeat = 0;
      }
      const period = gallopPeriod(hoofCount);
      let guard = 0;
      while (hoofNext < horizon && guard++ < 32) {
        const t = hoofNext + rand(0, 0.012);
        playHoof(e, t, hoofBeat === 2 ? 1 : 0.75);
        // Второй слой — другие отряды скачут чуть вразнобой.
        if (hoofCount >= 2) playHoof(e, t + rand(0.05, 0.09), 0.55);
        hoofBeat++;
        if (hoofBeat >= GALLOP_BEATS.length) {
          hoofBeat = 0;
          hoofNext += period - GALLOP_BEATS[GALLOP_BEATS.length - 1] * period;
        } else {
          hoofNext += (GALLOP_BEATS[hoofBeat] - GALLOP_BEATS[hoofBeat - 1]) * period;
        }
      }
    } else {
      hoofNext = 0;
    }

    // Капли дождя (на паузе тоже — природа лишь тише).
    if (ambienceFor(scene).rain > 0) {
      if (rainNext < now - 0.1) rainNext = now + 0.02;
      let guard = 0;
      while (rainNext < horizon && guard++ < 32) {
        playDrop(e, rainNext);
        // Случайные интервалы, в среднем ~12 капель в секунду.
        rainNext += Math.min(0.3, -Math.log(1 - Math.random() * 0.999) / 12);
      }
    } else {
      rainNext = 0;
    }
  } catch {
    /* без звука — не ломаем игру */
  }
}

/** Обёртка обработчика события: до init() и без звука — тихо ничего. */
function guarded(fn: (e: Engine) => void): void {
  const e = live();
  if (!e) return;
  try {
    fn(e);
  } catch {
    /* ignore */
  }
}

function subscribe(): void {
  if (subscribed) return;
  subscribed = true;
  on('sceneStart', (ev) => {
    scene = ev.scene;
    paused = false;
    hoofCount = 0;
    hoofTarget = 0;
    const e = engine;
    if (!e) return;
    try {
      applyAmbience(e);
      applyPause(e);
    } catch {
      /* ignore */
    }
  });
  on('hit', (ev) => {
    if (paused) return;
    guarded((e) => {
      if (hitLimit.tryFire(e.ctx.currentTime)) playHit(e, ev.kind);
    });
  });
  on('volley', () => {
    if (paused) return;
    guarded((e) => {
      if (volleyLimit.tryFire(e.ctx.currentTime)) playVolley(e);
    });
  });
  const horn = () => {
    if (paused) return;
    guarded((e) => {
      if (hornLimit.tryFire(e.ctx.currentTime)) playHorn(e);
    });
  };
  on('charge', horn);
  on('ability', (ev) => {
    if (ev.name === 'uran') horn();
  });
  on('cartLost', () => {
    if (paused) return;
    guarded((e) => {
      if (cartLimit.tryFire(e.ctx.currentTime)) playCartLost(e);
    });
  });
}

export const sfx: Sfx = {
  init() {
    subscribe();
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
      try {
        applyAmbience(engine);
      } catch {
        /* ignore */
      }
    }
    const e = engine;
    if (e.ctx.state === 'suspended') void e.ctx.resume().catch(() => {});
  },

  setMuted(m: boolean) {
    subscribe();
    muted = m;
    const e = engine;
    if (!e) return;
    try {
      glide(e.master.gain, m ? 0 : MASTER, e.ctx.currentTime, 0.07);
    } catch {
      /* ignore */
    }
  },

  setPaused(p: boolean) {
    subscribe();
    paused = p;
    const e = engine;
    if (!e) return;
    try {
      applyPause(e);
    } catch {
      /* ignore */
    }
  },

  update(dt: number, squads: readonly SquadState[]) {
    subscribe();
    hoofCount = gallopingCount(squads);
    hoofTarget = paused ? 0 : hoofLevel(hoofCount);
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.25) : 0;
    const prev = hoofSmooth;
    hoofSmooth = approach(hoofSmooth, hoofTarget, step, HOOF_TAU);
    if (hoofSmooth < 0.001 && hoofTarget === 0) hoofSmooth = 0;
    const e = engine;
    if (!e || Math.abs(hoofSmooth - prev) < 0.002) return;
    try {
      glide(e.hoofBus.gain, hoofSmooth, e.ctx.currentTime, 0.05);
    } catch {
      /* ignore */
    }
  },
};
