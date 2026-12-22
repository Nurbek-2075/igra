// Синтез звуков через Web Audio. AudioContext создаётся только в music.init().
import type { SquadKind } from '../core/types';
import { rng } from './patterns';
import { clashPitchProfile } from './sfx-logic';

/**
 * Струна домбры (Karplus-Strong) в чистом JS: возвращает сэмплы.
 * Начальный шум «гребёнкой» имитирует щипок у подставки — звонкий, жильный тембр.
 */
export function karplusStrong(freq: number, sampleRate: number, dur: number, seed = 1): Float32Array {
  const len = Math.max(1, Math.floor(sampleRate * dur));
  const out = new Float32Array(len);
  if (!(freq > 20) || !(sampleRate > 0)) return out;
  const n = Math.max(2, Math.round(sampleRate / freq));
  const r = rng(seed);
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = r() * 2 - 1;
  const pluckPos = Math.max(1, Math.round(n / 6));
  const line = new Float32Array(n);
  for (let i = 0; i < n; i++) line[i] = 0.5 * (noise[i] - noise[(i + pluckPos) % n]);
  // Затухание: высокие ноты гаснут быстрее, как на жильных струнах.
  const rho = 0.996 - Math.min(0.006, freq / 200000);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const k = i % n;
    const cur = line[k];
    out[i] = cur;
    line[k] = rho * 0.5 * (cur + prev);
    prev = cur;
  }
  // Мягкое начало и конец буфера — без щелчков.
  const fadeIn = Math.min(len, Math.floor(sampleRate * 0.002));
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  const fadeOut = Math.min(len, Math.floor(sampleRate * 0.08));
  for (let i = 0; i < fadeOut; i++) out[len - 1 - i] *= i / fadeOut;
  return out;
}

/** Импульсная характеристика реверба: стерео-шум с экспоненциальным спадом. */
export function makeReverbIR(ctx: BaseAudioContext, seconds = 1.8, decay = 3): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const r = rng(101 + ch);
    for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function makeNoiseBuffer(ctx: BaseAudioContext, seconds = 0.5): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const r = rng(7);
  for (let i = 0; i < len; i++) d[i] = r() * 2 - 1;
  return buf;
}

/** Кэш буферов струн по MIDI-ноте. */
export class PluckBank {
  private bufs = new Map<number, AudioBuffer>();
  constructor(private ctx: BaseAudioContext) {}

  get(midi: number): AudioBuffer {
    let b = this.bufs.get(midi);
    if (!b) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const data = karplusStrong(freq, this.ctx.sampleRate, 1.6, midi * 13 + 5);
      b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
      b.getChannelData(0).set(data);
      this.bufs.set(midi, b);
    }
    return b;
  }
}

/** Ограничитель одновременных голосов, чтобы не трещало. */
export class VoiceLimiter {
  active = 0;
  constructor(public max: number) {}
  tryTake(): boolean {
    if (this.active >= this.max) return false;
    this.active++;
    return true;
  }
  release(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

/** Щипок струны в момент t. */
export function playPluck(
  ctx: AudioContext,
  bank: PluckBank,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  midi: number,
  vel: number,
  pan: number,
): void {
  if (!Number.isFinite(t) || !Number.isFinite(midi) || !(vel > 0)) return;
  if (!voices.tryTake()) return;
  const src = ctx.createBufferSource();
  src.buffer = bank.get(midi);
  const g = ctx.createGain();
  g.gain.value = 0.32 * Math.min(1, vel);
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(g).connect(p).connect(dest);
  src.onended = () => {
    voices.release();
    src.disconnect();
    g.disconnect();
    p.disconnect();
  };
  src.start(t);
  src.stop(t + 1.6);
}

/** Удар кос-барабана (low) или короткий «тақ» (high): синус с падением частоты + шум. */
export function playDrum(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  kind: 'low' | 'high',
  vel: number,
): void {
  if (!Number.isFinite(t) || !(vel > 0)) return;
  if (!voices.tryTake()) return;
  const low = kind === 'low';
  const dur = low ? 0.7 : 0.18;
  const v = Math.min(1, vel);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(low ? 120 : 220, t);
  osc.frequency.exponentialRampToValueAtTime(low ? 42 : 110, t + (low ? 0.35 : 0.1));
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime((low ? 0.9 : 0.35) * v, t + 0.005);
  og.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = low ? 600 : 1800;
  bp.Q.value = 0.8;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime((low ? 0.25 : 0.3) * v, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + (low ? 0.09 : 0.05));

  osc.connect(og).connect(dest);
  ns.connect(bp).connect(ng).connect(dest);
  osc.onended = () => {
    voices.release();
    osc.disconnect();
    og.disconnect();
    ns.disconnect();
    bp.disconnect();
    ng.disconnect();
  };
  osc.start(t);
  osc.stop(t + dur + 0.02);
  ns.start(t);
  ns.stop(t + 0.12);
}

function range(rand: () => number, min: number, max: number): number {
  return min + (max - min) * rand();
}

function releaseOnEnd(
  voices: VoiceLimiter,
  srcs: AudioScheduledSourceNode[],
  nodes: AudioNode[],
): void {
  srcs[0].onended = () => {
    voices.release();
    for (const s of srcs) s.disconnect();
    for (const n of nodes) n.disconnect();
  };
}

/**
 * Скрежет и звон мечей (`clash`): несколько резонансных полос 1.8–6.2 кГц,
 * быстрый шумовой скрежет стали о сталь и глухой удар щита.
 */
export function playSwordClash(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  kind: SquadKind,
  panVal: number,
  rand: () => number = Math.random,
): void {
  if (!voices.tryTake()) return;
  const prof = clashPitchProfile(kind);
  const out = ctx.createGain();
  out.gain.value = 0.34;
  const pan = ctx.createStereoPanner();
  pan.pan.value = Math.max(-1, Math.min(1, panVal));
  out.connect(pan).connect(dest);

  const srcs: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [out, pan];
  const dur = kind === 'spear' ? 0.24 : 0.36;
  const end = t + dur + 0.04;

  // 1. Глухой удар щита / древка.
  const thud = ctx.createOscillator();
  thud.type = kind === 'spear' ? 'triangle' : 'sine';
  const tf = range(rand, prof.thudFreq * 0.88, prof.thudFreq * 1.15);
  thud.frequency.setValueAtTime(tf, t);
  thud.frequency.exponentialRampToValueAtTime(Math.max(42, tf * 0.48), t + 0.085);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.0001, t);
  tg.gain.exponentialRampToValueAtTime(kind === 'spear' ? 0.65 : 0.42, t + 0.004);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  thud.connect(tg).connect(out);
  srcs.push(thud);
  nodes.push(tg);

  // 2. Резонансные металлические полосы (1.8–6.2 кГц) из шума.
  const ringCount = kind === 'spear' ? 2 : 3;
  for (let i = 0; i < ringCount; i++) {
    const ns = ctx.createBufferSource();
    ns.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const baseF = range(rand, prof.ringMin, prof.ringMax);
    bp.frequency.setValueAtTime(Math.min(6200, Math.max(1800, baseF)), t);
    bp.frequency.exponentialRampToValueAtTime(Math.min(6200, Math.max(1800, baseF * range(rand, 0.86, 1.06))), t + 0.18);
    bp.Q.value = range(rand, 9, 15);
    const g = ctx.createGain();
    const peak = (0.48 - i * 0.1) * prof.metalWeight;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.05, peak), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur - i * 0.04);
    ns.connect(bp).connect(g).connect(out);
    ns.start(t, range(rand, 0, 1.4));
    srcs.push(ns);
    nodes.push(bp, g);
  }

  // 3. Звонкие негармоничные синус-обертоны клинка.
  const f0 = range(rand, prof.ringMin, Math.min(3600, prof.ringMax));
  for (const [ratio, amp] of [
    [1, 0.24],
    [1.63, 0.16],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = Math.min(6200, f0 * ratio);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(amp * prof.metalWeight, t + 0.002);
    og.gain.exponentialRampToValueAtTime(0.0001, t + (dur * 0.85) / ratio);
    o.connect(og).connect(out);
    srcs.push(o);
    nodes.push(og);
  }

  // 4. Быстрый шумовой скрежет стали о сталь.
  const scrape = ctx.createBufferSource();
  scrape.buffer = noise;
  const sbp = ctx.createBiquadFilter();
  sbp.type = 'bandpass';
  const sf = range(rand, prof.scrapeMin, prof.scrapeMax);
  sbp.frequency.setValueAtTime(sf, t);
  sbp.frequency.exponentialRampToValueAtTime(Math.min(6200, Math.max(1800, sf * range(rand, 0.65, 1.2))), t + 0.09);
  sbp.Q.value = 3.2;
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t);
  sg.gain.exponentialRampToValueAtTime(kind === 'spear' ? 0.36 : 0.56, t + 0.003);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  scrape.connect(sbp).connect(sg).connect(out);
  scrape.start(t, range(rand, 0, 1.4));
  srcs.push(scrape);
  nodes.push(sbp, sg);

  // Запускаем осцилляторы (шумовые уже запущены с offset).
  thud.start(t);
  for (const s of srcs) {
    if (s instanceof OscillatorNode && s !== thud) s.start(t);
    s.stop(end);
  }
  releaseOnEnd(voices, srcs, nodes);
}

/**
 * Удар копыта (`charge_hooves`): обычный или тяжёлый (натиск конницы / батыры).
 */
export function playChargeHoof(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  vel: number,
  heavy: boolean,
  rand: () => number = Math.random,
): void {
  if (!voices.tryTake()) return;
  const v = Math.min(1, vel) * (heavy ? 1.18 : 1);
  const dur = heavy ? 0.16 : 0.13;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  const f = heavy ? range(rand, 64, 90) : range(rand, 85, 110);
  osc.frequency.setValueAtTime(f, t);
  osc.frequency.exponentialRampToValueAtTime(f * 0.46, t + (heavy ? 0.1 : 0.08));
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.58 * v, t + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = heavy ? range(rand, 360, 620) : range(rand, 500, 820);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime((heavy ? 0.48 : 0.38) * v, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + (heavy ? 0.08 : 0.06));

  const pan = ctx.createStereoPanner();
  pan.pan.value = range(rand, heavy ? -0.55 : -0.4, heavy ? 0.55 : 0.4);
  osc.connect(og).connect(pan);
  ns.connect(lp).connect(ng).connect(pan);
  pan.connect(dest);

  ns.start(t, range(rand, 0, 1.8));
  osc.start(t);
  osc.stop(t + dur + 0.02);
  ns.stop(t + dur + 0.02);
  releaseOnEnd(voices, [osc, ns], [og, lp, ng, pan]);
}

/**
 * Свист залпа стрел (`arrow_whoosh`): серия быстрых направленных свистов через bandpass-свип.
 */
export function playArrowWhoosh(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  rand: () => number = Math.random,
): void {
  if (!voices.tryTake()) return;
  const out = ctx.createGain();
  out.gain.value = 0.56;
  out.connect(dest);
  const srcs: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [out];
  const end = t + 0.88;

  // Короткий щелчок тетивы.
  const twang = ctx.createBufferSource();
  twang.buffer = noise;
  const tbp = ctx.createBiquadFilter();
  tbp.type = 'bandpass';
  tbp.frequency.value = range(rand, 1600, 2300);
  tbp.Q.value = 3.5;
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.0001, t);
  tg.gain.exponentialRampToValueAtTime(0.32, t + 0.005);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
  twang.connect(tbp).connect(tg).connect(out);
  twang.start(t, range(rand, 0, 1.4));
  srcs.push(twang);
  nodes.push(tbp, tg);

  // 5 направленных свистов стрел с движением по панораме.
  const dir = rand() < 0.5 ? 1 : -1;
  for (let i = 0; i < 5; i++) {
    const t1 = t + range(rand, 0, 0.19);
    const ns = ctx.createBufferSource();
    ns.buffer = noise;
    ns.playbackRate.value = range(rand, 0.9, 1.15);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = range(rand, 2.2, 3.8);
    bp.frequency.setValueAtTime(range(rand, 3200, 4800), t1);
    bp.frequency.exponentialRampToValueAtTime(range(rand, 850, 1350), t1 + 0.52);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setValueAtTime(0.0001, t1);
    g.gain.exponentialRampToValueAtTime(range(rand, 0.24, 0.38), t1 + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.58);
    const pan = ctx.createStereoPanner();
    const startPan = dir * range(rand, -0.75, -0.2);
    const endPan = dir * range(rand, 0.25, 0.75);
    pan.pan.setValueAtTime(startPan, t);
    pan.pan.linearRampToValueAtTime(endPan, t1 + 0.5);
    ns.connect(bp).connect(g).connect(pan).connect(out);
    ns.start(t, range(rand, 0, 1.1));
    srcs.push(ns);
    nodes.push(bp, g, pan);
  }
  for (const s of srcs) s.stop(end);
  releaseOnEnd(voices, srcs, nodes);
}

/**
 * Дальний боевой выкрик (неразборчивый формантный импульс, работает в kk и ru).
 */
export function playBattleCry(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  rand: () => number = Math.random,
): void {
  if (!voices.tryTake()) return;
  const dur = range(rand, 0.38, 0.72);
  const end = t + dur + 0.04;
  const out = ctx.createGain();
  out.gain.value = range(rand, 0.14, 0.24);
  const pan = ctx.createStereoPanner();
  pan.pan.value = range(rand, -0.82, 0.82);
  out.connect(pan).connect(dest);

  // Источник: хриплый тон + шум.
  const mix = ctx.createGain();
  mix.gain.setValueAtTime(0.0001, t);
  mix.gain.exponentialRampToValueAtTime(1, t + dur * 0.16);
  mix.gain.setValueAtTime(0.85, t + dur * 0.45);
  mix.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.Q.value = range(rand, 4, 6);
  f1.frequency.setValueAtTime(range(rand, 460, 620), t);
  f1.frequency.linearRampToValueAtTime(range(rand, 640, 820), t + dur * 0.35);
  f1.frequency.linearRampToValueAtTime(range(rand, 420, 560), t + dur);

  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.Q.value = range(rand, 4.5, 6.5);
  f2.frequency.setValueAtTime(range(rand, 1080, 1420), t);
  f2.frequency.linearRampToValueAtTime(range(rand, 1450, 1850), t + dur * 0.35);
  f2.frequency.linearRampToValueAtTime(range(rand, 980, 1250), t + dur);

  mix.connect(f1).connect(out);
  mix.connect(f2).connect(out);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const pitch = range(rand, 130, 210);
  osc.frequency.setValueAtTime(pitch * 0.9, t);
  osc.frequency.exponentialRampToValueAtTime(pitch * 1.15, t + dur * 0.3);
  osc.frequency.exponentialRampToValueAtTime(pitch * 0.85, t + dur);
  const og = ctx.createGain();
  og.gain.value = 0.28;
  osc.connect(og).connect(mix);

  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const ng = ctx.createGain();
  ng.gain.value = 0.85;
  ns.connect(ng).connect(mix);

  osc.start(t);
  ns.start(t, range(rand, 0, 1.2));
  osc.stop(end);
  ns.stop(end);
  releaseOnEnd(voices, [osc, ns], [out, pan, mix, f1, f2, og, ng]);
}

/**
 * Непрерывный формантный хоровой гул схватки (`battle_cries`).
 * Возвращает GainNode `level` для плавного управления громкостью (0..1).
 */
export function createRoarBed(
  ctx: AudioContext,
  noise: AudioBuffer,
  dest: AudioNode,
): GainNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;

  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.value = 470;
  f1.Q.value = 2.1;

  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.value = 1120;
  f2.Q.value = 2.4;

  const body = ctx.createBiquadFilter();
  body.type = 'lowpass';
  body.frequency.value = 280;

  const f1Gain = ctx.createGain();
  f1Gain.gain.value = 0.55;
  const f2Gain = ctx.createGain();
  f2Gain.gain.value = 0.35;
  const bodyGain = ctx.createGain();
  bodyGain.gain.value = 0.38;

  const level = ctx.createGain();
  level.gain.value = 0;

  src.connect(f1).connect(f1Gain).connect(level);
  src.connect(f2).connect(f2Gain).connect(level);
  src.connect(body).connect(bodyGain).connect(level);
  level.connect(dest);

  const lfo1 = ctx.createOscillator();
  lfo1.frequency.value = 0.19;
  const d1 = ctx.createGain();
  d1.gain.value = 115;
  lfo1.connect(d1).connect(f1.frequency);

  const lfo2 = ctx.createOscillator();
  lfo2.frequency.value = 0.31;
  const d2 = ctx.createGain();
  d2.gain.value = 230;
  lfo2.connect(d2).connect(f2.frequency);

  const t0 = ctx.currentTime;
  src.start(t0, 0.3);
  lfo1.start(t0);
  lfo2.start(t0);
  return level;
}

/**
 * Глухой раскат грома (`thunder`) без резких пиков для дождливого Акта 1.
 */
export function playThunder(
  ctx: AudioContext,
  noise: AudioBuffer,
  voices: VoiceLimiter,
  dest: AudioNode,
  t: number,
  rand: () => number = Math.random,
): void {
  if (!voices.tryTake()) return;
  const dur = range(rand, 4.6, 6.8);
  const end = t + dur + 0.1;

  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  ns.loop = true;
  ns.playbackRate.value = range(rand, 0.72, 0.88);

  const lp1 = ctx.createBiquadFilter();
  lp1.type = 'lowpass';
  lp1.frequency.setValueAtTime(range(rand, 180, 260), t);
  lp1.frequency.exponentialRampToValueAtTime(85, t + dur);

  const lp2 = ctx.createBiquadFilter();
  lp2.type = 'lowpass';
  lp2.frequency.value = 220;

  const g = ctx.createGain();
  const peak = range(rand, 0.55, 0.75);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + range(rand, 0.32, 0.58));
  g.gain.linearRampToValueAtTime(peak * 0.42, t + dur * 0.36);
  g.gain.linearRampToValueAtTime(peak * 0.62, t + dur * 0.52);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const sub = ctx.createOscillator();
  sub.type = 'sine';
  const sf = range(rand, 46, 60);
  sub.frequency.setValueAtTime(sf, t);
  sub.frequency.exponentialRampToValueAtTime(30, t + dur * 0.85);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t);
  sg.gain.linearRampToValueAtTime(0.22, t + 0.45);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);

  ns.connect(lp1).connect(lp2).connect(g).connect(dest);
  sub.connect(sg).connect(dest);

  ns.start(t, range(rand, 0, 1.5));
  sub.start(t);
  ns.stop(end);
  sub.stop(end);
  releaseOnEnd(voices, [ns, sub], [lp1, lp2, g, sg]);
}
