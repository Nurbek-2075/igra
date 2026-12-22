// Синтез звуков через Web Audio. AudioContext создаётся только в music.init().
import { rng } from './patterns';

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
