import { describe, expect, it } from 'vitest';
import { ALL_KNOWLEDGE } from '../story/progress';
import { formatPeople, summarize } from './finale';

describe('summarize — итоги финала', () => {
  it('три знания спасены', () => {
    const s = summarize({ saved: [...ALL_KNOWLEDGE], peopleSaved: 2100 });
    expect(s).toMatchObject({ people: 2100, savedCount: 3, total: 3 });
    expect(s.places.every((p) => p.saved)).toBe(true);
  });

  it('одно и два знания: места в порядке ALL_KNOWLEDGE', () => {
    expect(summarize({ saved: ['shezhire'], peopleSaved: 1500 }).places).toEqual([
      { knowledge: 'kui', saved: false },
      { knowledge: 'shezhire', saved: true },
      { knowledge: 'craft', saved: false },
    ]);
    expect(summarize({ saved: ['craft', 'kui'], peopleSaved: 1800 }).savedCount).toBe(2);
  });

  it('ноль знаний и плохие данные не ломают экран', () => {
    const s = summarize({ saved: [], peopleSaved: Number.NaN });
    expect(s).toMatchObject({ people: 0, savedCount: 0, total: 3 });
    expect(summarize({ saved: ['kui', 'kui'], peopleSaved: -5 })).toMatchObject({ people: 0, savedCount: 1 });
  });
});

describe('formatPeople', () => {
  it('разделяет тысячи', () => {
    expect(formatPeople(2100)).toBe('2\u202f100');
    expect(formatPeople(300)).toBe('300');
  });
});
