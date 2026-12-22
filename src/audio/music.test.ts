import { describe, expect, it } from 'vitest';
import type { MusicCue } from './music';
import { cueKind, kuiPhraseNotes, patternFor, rng, stepDuration } from './patterns';
import { karplusStrong } from './synth';

const CUES: MusicCue[] = ['menu', '1.1', '1.2', '2.1', '2.2', '2.3', '2.4', '2.5'];

describe('музыка: выбор по сцене', () => {
  it('домбра в мирных сценах, барабаны в битвах', () => {
    for (const c of ['menu', '1.2', '2.1', '2.3', '2.5'] as MusicCue[]) expect(cueKind(c)).toBe('dombra');
    for (const c of ['1.1', '2.2', '2.4'] as MusicCue[]) expect(cueKind(c)).toBe('drums');
  });
  it('в 2.4 темп выше, чем в 2.2', () => {
    expect(patternFor('2.4').bpm).toBeGreaterThan(patternFor('2.2').bpm);
  });
});

describe('музыка: паттерны', () => {
  it('детерминированы и корректны', () => {
    for (const c of CUES) {
      const p = patternFor(c);
      expect(p.steps % 16).toBe(0);
      expect(p.steps / 16).toBeGreaterThanOrEqual(4);
      expect(p.steps / 16).toBeLessThanOrEqual(16);
      for (const n of [...p.notes, ...p.drums]) {
        expect(n.step).toBeGreaterThanOrEqual(0);
        expect(n.step).toBeLessThan(p.steps);
        expect(Number.isFinite(n.vel) && n.vel > 0 && n.vel <= 1).toBe(true);
      }
      for (const n of p.notes) {
        expect(Number.isInteger(n.midi)).toBe(true);
        expect(n.midi).toBeGreaterThanOrEqual(48);
        expect(n.midi).toBeLessThanOrEqual(84);
      }
      expect(Number.isFinite(stepDuration(p.bpm))).toBe(true);
    }
    expect(rng(5)()).toBe(rng(5)());
  });
  it('домбровая петля не повторяет один такт подряд целиком', () => {
    const p = patternFor('1.2');
    const bars: string[] = [];
    for (let b = 0; b < p.steps / 16; b++) {
      bars.push(JSON.stringify(p.notes.filter((n) => Math.floor(n.step / 16) === b).map((n) => [n.step % 16, n.midi])));
    }
    const distinct = new Set(bars).size;
    expect(distinct).toBeGreaterThanOrEqual(bars.length / 2);
  });
  it('фраза «Күй» длится 2–3 с', () => {
    const k = kuiPhraseNotes(1);
    const end = k[k.length - 1].time;
    expect(end).toBeGreaterThan(1.8);
    expect(end).toBeLessThan(3);
    for (const n of k) expect(Number.isFinite(n.midi)).toBe(true);
  });
});

describe('музыка: струна Karplus-Strong', () => {
  it('без NaN, затухает, без щелчка в конце', () => {
    const d = karplusStrong(293.66, 44100, 1.6, 3);
    expect(d.every((x) => Number.isFinite(x))).toBe(true);
    const peak = (a: number, b: number) => d.slice(a, b).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    expect(peak(0, 4410)).toBeGreaterThan(peak(60000, 66000));
    expect(Math.abs(d[d.length - 1])).toBeLessThan(1e-3);
    expect(karplusStrong(NaN, 44100, 0.1).every((x) => x === 0)).toBe(true);
  });
});
