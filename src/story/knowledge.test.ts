import { afterEach, describe, expect, it } from 'vitest';
import { on } from '../core/events';
import type { CartState, GameEvent, Knowledge, Progress } from '../core/types';
import { BattleStub, CART_FINISH_X } from './battleStub';
import { CART_MAX_HEALTH, LOSS_BANNER_SECONDS, LossBanners, cartHealthFraction, knowledgeRows, lostKnowledge } from './knowledge';
import { progressFor } from './progress';

const cart = (id: number, carries: Knowledge, status: CartState['status'], health = 300): CartState => ({
  id, carries, x: 0, z: 0, facing: 0, health, status,
});

describe('knowledge — логика', () => {
  it('lostKnowledge возвращает только разбитые повозки', () => {
    const carts = [cart(1, 'kui', 'saved'), cart(2, 'shezhire', 'lost', 0), cart(3, 'craft', 'moving')];
    expect(lostKnowledge(carts)).toEqual(['shezhire']);
    expect(lostKnowledge([])).toEqual([]);
  });

  it('cartHealthFraction в пределах 0…1, разбитая — 0', () => {
    expect(cartHealthFraction(cart(1, 'kui', 'moving', CART_MAX_HEALTH))).toBe(1);
    expect(cartHealthFraction(cart(1, 'kui', 'moving', 150))).toBe(0.5);
    expect(cartHealthFraction(cart(1, 'kui', 'moving', -20))).toBe(0);
    expect(cartHealthFraction(cart(1, 'kui', 'moving', 999))).toBe(1);
    expect(cartHealthFraction(cart(1, 'kui', 'lost', 120))).toBe(0);
  });

  it.each([
    [[], [false, false, false]],
    [['shezhire'], [false, true, false]],
    [['kui', 'craft'], [true, false, true]],
    [['craft', 'kui', 'shezhire'], [true, true, true]],
  ] as [Knowledge[], boolean[]][])('knowledgeRows для saved=%j — три строки по порядку', (saved, flags) => {
    const rows = knowledgeRows({ saved });
    expect(rows.map((r) => r.knowledge)).toEqual(['kui', 'shezhire', 'craft']);
    expect(rows.map((r) => r.saved)).toEqual(flags);
  });

  it('LossBanners: надпись висит 4 секунды, вторая ждёт очереди, повтор не показывается', () => {
    const b = new LossBanners();
    expect(b.update(1)).toBe(false);
    expect(b.push('kui')).toBe(true);
    expect(b.current).toBe('kui');
    expect(b.push('craft')).toBe(true);
    expect(b.push('kui')).toBe(false);
    expect(b.update(LOSS_BANNER_SECONDS - 0.5)).toBe(false);
    expect(b.current).toBe('kui');
    expect(b.update(1)).toBe(true);
    expect(b.current).toBe('craft');
    expect(b.update(LOSS_BANNER_SECONDS)).toBe(true);
    expect(b.current).toBeNull();
  });
});

describe('BattleStub — караван 1.2', () => {
  let offs: (() => void)[] = [];
  afterEach(() => {
    for (const off of offs) off();
    offs = [];
  });

  const listen = () => {
    const events: GameEvent[] = [];
    for (const type of ['cartLost', 'victory', 'hit', 'volley', 'charge'] as const) offs.push(on(type, (e) => events.push(e)));
    return events;
  };

  const run = (b: BattleStub, seconds: number, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) b.update(dt);
  };

  const start = (): BattleStub => {
    const b = new BattleStub();
    const p: Progress = progressFor('1.2');
    b.start('1.2', p);
    return b;
  };

  it('три повозки с полным здоровьем и разными знаниями', () => {
    const carts = start().carts();
    expect(carts.map((c) => c.carries).sort()).toEqual(['craft', 'kui', 'shezhire']);
    expect(carts.every((c) => c.health === CART_MAX_HEALTH && c.status === 'moving')).toBe(true);
  });

  it('повозки едут со скоростью 3 м/с', () => {
    const b = start();
    const x0 = b.carts().map((c) => c.x);
    run(b, 10);
    b.carts().forEach((c, i) => expect(c.x - x0[i]).toBeCloseTo(30, 0));
  });

  it('на паузе повозки стоят', () => {
    const b = start();
    const x0 = b.carts()[0].x;
    b.setPaused(true);
    run(b, 5);
    expect(b.carts()[0].x).toBe(x0);
  });

  it('cartLost один раз на повозку, итог: две доехали, одна разбита, victory один раз за 60–90 с', () => {
    const events = listen();
    const b = start();
    let victoryAt = -1;
    const dt = 1 / 30;
    for (let t = 0; t < 120; t += dt) {
      b.update(dt);
      if (victoryAt < 0 && events.some((e) => e.type === 'victory')) victoryAt = t;
    }
    const lost = events.filter((e) => e.type === 'cartLost');
    expect(lost).toHaveLength(1);
    const ids = lost.map((e) => (e.type === 'cartLost' ? e.cartId : 0));
    expect(new Set(ids).size).toBe(ids.length);

    const carts = b.carts();
    const lostCart = carts.find((c) => c.id === ids[0])!;
    expect(lostCart.status).toBe('lost');
    expect(lostCart.health).toBe(0);
    for (const c of carts.filter((c) => c.id !== ids[0])) {
      expect(c.status).toBe('saved');
      expect(c.x).toBe(CART_FINISH_X);
      expect(c.health).toBeGreaterThan(0);
    }
    expect(lostKnowledge(carts)).toEqual([lostCart.carries]);

    const victories = events.filter((e) => e.type === 'victory');
    expect(victories).toEqual([{ type: 'victory', scene: '1.2' }]);
    expect(victoryAt).toBeGreaterThanOrEqual(60);
    expect(victoryAt).toBeLessThanOrEqual(90);
  });

  it('звуковые события не чаще 3 в секунду', () => {
    const events = listen();
    const b = start();
    run(b, 90);
    const sound = events.filter((e) => e.type === 'hit' || e.type === 'volley' || e.type === 'charge');
    expect(sound.length).toBeGreaterThan(0);
    expect(sound.length).toBeLessThanOrEqual(3 * 90);
  });

  it('в других сценах повозок нет и victory сама не приходит', () => {
    const events = listen();
    const b = new BattleStub();
    b.start('1.1', progressFor('1.1'));
    run(b, 100);
    expect(b.carts()).toHaveLength(0);
    expect(events.some((e) => e.type === 'victory' || e.type === 'cartLost')).toBe(false);
    expect(events.some((e) => e.type === 'hit')).toBe(true);
  });
});
