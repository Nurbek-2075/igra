import { describe, expect, it } from 'vitest';
import { PROCLAMATION_SECONDS, ProclamationTimer } from './proclamation';

describe('сцена 2.3: таймер провозглашения', () => {
  it('идёт 25 секунд и завершается ровно один раз', () => {
    const t = new ProclamationTimer();
    expect(t.duration).toBe(PROCLAMATION_SECONDS);
    expect(t.remaining).toBe(25);
    expect(t.progress).toBe(0);

    expect(t.tick(10)).toBe(false);
    expect(t.remaining).toBe(15);
    expect(t.progress).toBeCloseTo(0.4, 5);

    expect(t.tick(14.9)).toBe(false);
    expect(t.remaining).toBe(1);

    expect(t.tick(0.2)).toBe(true);
    expect(t.done).toBe(true);
    expect(t.progress).toBe(1);
    expect(t.remaining).toBe(0);

    // Повторные тики и пропуск не срабатывают второй раз.
    expect(t.tick(5)).toBe(false);
    expect(t.complete()).toBe(false);
  });

  it('игнорирует NaN и отрицательный dt, поддерживает ручной пропуск', () => {
    const t = new ProclamationTimer(10);
    expect(t.tick(NaN)).toBe(false);
    expect(t.tick(-5)).toBe(false);
    expect(t.elapsed).toBe(0);
    expect(t.complete()).toBe(true);
    expect(t.tick(20)).toBe(false);
  });
});
