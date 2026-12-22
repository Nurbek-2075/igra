import { describe, expect, it } from 'vitest';
import type { SquadState } from '../core/types';
import { emit } from '../core/events';
import { sfx } from './audio';
import { ambienceFor, approach, gallopingCount, hoofLevel, RateLimiter } from './sfx-logic';

function sq(kind: SquadState['kind'], mode: SquadState['mode'], alive = 20): SquadState {
  return { id: 1, kind, side: 'khanate', x: 0, z: 0, facing: 0, alive, health: 1, morale: 1, mode, targetId: null };
}

describe('звуки: окружение по сцене', () => {
  it('акт 1 — ветер и дождь, акт 2 — только ветер, 2.5 — тихий ветер', () => {
    for (const s of ['1.1', '1.2'] as const) {
      expect(ambienceFor(s).rain).toBeGreaterThan(0);
      expect(ambienceFor(s).wind).toBeGreaterThan(0);
    }
    for (const s of ['2.1', '2.2', '2.3', '2.4', '2.5'] as const) expect(ambienceFor(s).rain).toBe(0);
    expect(ambienceFor('2.5').wind).toBeGreaterThan(0);
    expect(ambienceFor('2.5').wind).toBeLessThan(ambienceFor('2.4').wind);
    expect(ambienceFor(null)).toEqual({ wind: 0, rain: 0 });
  });
});

describe('звуки: копыта', () => {
  it('считаются только скачущие конные отряды', () => {
    expect(gallopingCount([])).toBe(0);
    expect(gallopingCount([sq('spear', 'move'), sq('archer', 'idle'), sq('batyr', 'flee'), sq('archer', 'dead')])).toBe(0);
    expect(gallopingCount([sq('archer', 'move'), sq('batyr', 'fight'), sq('spear', 'fight')])).toBe(2);
    expect(gallopingCount([sq('archer', 'move', 0)])).toBe(0);
  });
  it('громкость: 0 отрядов — тишина, растёт и не больше 1', () => {
    expect(hoofLevel(0)).toBe(0);
    expect(hoofLevel(NaN)).toBe(0);
    expect(hoofLevel(1)).toBeGreaterThan(0);
    expect(hoofLevel(3)).toBeGreaterThan(hoofLevel(1));
    expect(hoofLevel(100)).toBe(1);
  });
  it('сглаживание без NaN и за ~0.3 с почти доходит до цели', () => {
    let v = 0;
    for (let i = 0; i < 18; i++) v = approach(v, 1, 1 / 60, 0.1);
    expect(v).toBeGreaterThan(0.9);
    expect(approach(NaN, 0.5, 0.1, 0.1)).toBe(0.5);
    expect(approach(0.3, NaN, 0.1, 0.1)).toBe(0.3);
    expect(approach(0.3, 1, 0, 0.1)).toBe(0.3);
  });
});

describe('звуки: ограничение частоты', () => {
  it('удары не чаще 8 в секунду', () => {
    const lim = new RateLimiter(1 / 8);
    let n = 0;
    for (let t = 0; t < 1; t += 1 / 60) if (lim.tryFire(t)) n++;
    expect(n).toBeLessThanOrEqual(8);
    expect(n).toBeGreaterThanOrEqual(7);
  });
  it('рог не чаще раза в 3 с', () => {
    const lim = new RateLimiter(3);
    expect(lim.tryFire(0)).toBe(true);
    expect(lim.tryFire(2.9)).toBe(false);
    expect(lim.tryFire(3)).toBe(true);
    expect(lim.tryFire(NaN)).toBe(false);
  });
});

describe('звуки: без Web Audio', () => {
  it('все вызовы и события проходят без ошибок', () => {
    expect(() => {
      sfx.setMuted(true);
      sfx.setPaused(true);
      sfx.update(0.016, [sq('archer', 'move')]);
      sfx.init();
      sfx.setMuted(false);
      sfx.setPaused(false);
      sfx.update(NaN, []);
      emit({ type: 'sceneStart', scene: '1.1' });
      emit({ type: 'hit', x: 0, z: 0, kind: 'batyr' });
      emit({ type: 'volley', fromId: 1, toId: 2 });
      emit({ type: 'charge', squadId: 1 });
      emit({ type: 'ability', name: 'uran' });
      emit({ type: 'cartLost', cartId: 1 });
    }).not.toThrow();
  });
});
