import { describe, expect, it } from 'vitest';
import { HintQueue } from './hints';

describe('HintQueue — подсказки первого боя', () => {
  it('сначала пауза, потом «выбери отряд»', () => {
    const q = new HintQueue();
    expect(q.current).toBeNull();
    expect(q.notify('select')).toBe(false);
    q.update(0.5);
    expect(q.current).toBe('select');
  });

  it('три шага по порядку, потом «Жарайсыз!» и конец', () => {
    const q = new HintQueue();
    q.update(1);
    expect(q.notify('select')).toBe(true);
    expect(q.current).toBe('move');
    expect(q.notify('move')).toBe(true);
    expect(q.current).toBe('attack');
    expect(q.notify('attack')).toBe(true);
    expect(q.phase).toBe('praise');
    expect(q.current).toBeNull();
    q.update(2);
    expect(q.phase).toBe('end');
  });

  it('действие раньше своей подсказки не засчитывается', () => {
    const q = new HintQueue();
    q.update(1);
    expect(q.notify('move')).toBe(false);
    expect(q.notify('attack')).toBe(false);
    expect(q.current).toBe('select');
    q.notify('select');
    expect(q.notify('attack')).toBe(false);
    expect(q.notify('select')).toBe(false);
    expect(q.current).toBe('move');
  });

  it('пульсирует, если игрок долго ничего не делает', () => {
    const q = new HintQueue();
    q.update(1);
    expect(q.pulsing).toBe(false);
    q.update(5);
    expect(q.pulsing).toBe(true);
    q.notify('select');
    expect(q.pulsing).toBe(false);
  });
});
