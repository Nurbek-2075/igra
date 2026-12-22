import { afterEach, describe, expect, it } from 'vitest';
import { buildMenuItems, isMuted, setMuted } from './menu';

afterEach(() => {
  setMuted(false);
});

describe('menu helpers (node environment)', () => {
  it('buildMenuItems(true) returns continue, newGame, tutorial, settings, credits in order', () => {
    expect(buildMenuItems(true)).toEqual([
      'continue',
      'newGame',
      'tutorial',
      'settings',
      'credits',
    ]);
  });

  it('buildMenuItems(false) omits continue and keeps exact order', () => {
    expect(buildMenuItems(false)).toEqual([
      'newGame',
      'tutorial',
      'settings',
      'credits',
    ]);
  });

  it('isMuted defaults to false and setMuted works safely without window/localStorage', () => {
    expect(typeof window).toBe('undefined');
    expect(isMuted()).toBe(false);

    setMuted(true);
    expect(isMuted()).toBe(true);

    setMuted(false);
    expect(isMuted()).toBe(false);
  });
});
