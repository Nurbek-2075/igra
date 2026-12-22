import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleApi, Progress, Side, SquadKind, SquadMode, SquadState } from '../core/types';
import { _setLangStoreForTest, setLang } from './i18n';
import { Hud, MAX_CARDS, formatTime, ownSquads, splitWings, type HudVisibilityMask } from './hud';

function makeSquad(
  id: number,
  overrides: Partial<{
    kind: SquadKind;
    side: Side;
    alive: number;
    health: number;
    morale: number;
    mode: SquadMode;
  }> = {},
): SquadState {
  return {
    id,
    kind: overrides.kind ?? 'spear',
    side: overrides.side ?? 'khanate',
    x: 0,
    z: 0,
    facing: 0,
    alive: overrides.alive ?? 12,
    health: overrides.health ?? 100,
    morale: overrides.morale ?? 80,
    mode: overrides.mode ?? 'idle',
    targetId: null,
  };
}

describe('ownSquads', () => {
  it('filters khanate side, sorts by id ascending, and caps at MAX_CARDS (8)', () => {
    const squads: SquadState[] = [
      makeSquad(10, { side: 'khanate' }),
      makeSquad(2, { side: 'enemy' }),
      makeSquad(5, { side: 'khanate' }),
      makeSquad(1, { side: 'khanate' }),
      makeSquad(9, { side: 'khanate' }),
      makeSquad(3, { side: 'khanate' }),
      makeSquad(8, { side: 'khanate' }),
      makeSquad(4, { side: 'khanate' }),
      makeSquad(7, { side: 'khanate' }),
      makeSquad(6, { side: 'khanate' }),
    ];

    const result = ownSquads(squads);
    expect(result).toHaveLength(MAX_CARDS);
    expect(result.every((s) => s.side === 'khanate')).toBe(true);
    expect(result.map((s) => s.id)).toEqual([1, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe('formatTime', () => {
  it('defaults to ceil mode and handles floor vs ceil around minute boundaries', () => {
    expect(formatTime(60.2)).toBe('1:01');
    expect(formatTime(60.2, 'ceil')).toBe('1:01');
    expect(formatTime(60.2, 'floor')).toBe('1:00');
    expect(formatTime(89.9, 'floor')).toBe('1:29');
    expect(formatTime(89.1, 'ceil')).toBe('1:30');
    expect(formatTime(0, 'ceil')).toBe('0:00');
    expect(formatTime(0, 'floor')).toBe('0:00');
  });

  it('clamps negative and non-finite values to 0:00', () => {
    expect(formatTime(-5, 'ceil')).toBe('0:00');
    expect(formatTime(-0.2, 'ceil')).toBe('0:00');
    expect(formatTime(-0.2, 'floor')).toBe('0:00');
    expect(formatTime(-120, 'floor')).toBe('0:00');
    expect(formatTime(Number.NaN, 'floor')).toBe('0:00');
    expect(formatTime(Number.POSITIVE_INFINITY, 'ceil')).toBe('0:00');
  });
});

describe('splitWings', () => {
  it('handles 0 squads', () => {
    const res = splitWings([]);
    expect(res.left).toEqual([]);
    expect(res.right).toEqual([]);
    expect(res.leftAlive).toBe(0);
    expect(res.rightAlive).toBe(0);
    expect(res.leftHealthFrac).toBe(0);
    expect(res.rightHealthFrac).toBe(0);
  });

  it('handles 1 squad (assigned to left wing)', () => {
    const res = splitWings([makeSquad(1, { alive: 15, health: 75 })]);
    expect(res.left.map((s) => s.id)).toEqual([1]);
    expect(res.right).toEqual([]);
    expect(res.leftAlive).toBe(15);
    expect(res.rightAlive).toBe(0);
    expect(res.leftHealthFrac).toBe(1);
    expect(res.rightHealthFrac).toBe(0);
  });

  it('handles 2 squads (1 left, 1 right) with maxHealthById', () => {
    const squads = [
      makeSquad(4, { alive: 10, health: 50 }),
      makeSquad(2, { alive: 8, health: 120 }),
      makeSquad(99, { side: 'enemy', alive: 30, health: 300 }),
    ];
    const maxMap = new Map<number, number>([
      [2, 160],
      [4, 200],
    ]);
    const res = splitWings(squads, maxMap);
    expect(res.left.map((s) => s.id)).toEqual([2]);
    expect(res.right.map((s) => s.id)).toEqual([4]);
    expect(res.leftAlive).toBe(8);
    expect(res.rightAlive).toBe(10);
    expect(res.leftHealthFrac).toBeCloseTo(0.75);
    expect(res.rightHealthFrac).toBeCloseTo(0.25);
  });

  it('handles 5 squads (3 left, 2 right) with dead squads and fallback without maxHealthById', () => {
    const squads = [
      makeSquad(1, { alive: 10, health: 100 }),
      makeSquad(2, { alive: 0, health: 0, mode: 'dead' }),
      makeSquad(3, { alive: 6, health: 40 }),
      makeSquad(4, { alive: 5, health: 90, mode: 'dead' }),
      makeSquad(5, { alive: 12, health: 80 }),
    ];

    const fallback = splitWings(squads);
    expect(fallback.left.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(fallback.right.map((s) => s.id)).toEqual([4, 5]);
    expect(fallback.leftAlive).toBe(16);
    expect(fallback.rightAlive).toBe(12);
    expect(fallback.leftHealthFrac).toBeCloseTo(2 / 3);
    expect(fallback.rightHealthFrac).toBeCloseTo(1 / 2);

    const maxMap = new Map<number, number>([
      [1, 100],
      [2, 100],
      [3, 100],
      [4, 100],
      [5, 100],
    ]);
    const exact = splitWings(squads, maxMap);
    expect(exact.leftHealthFrac).toBeCloseTo(140 / 300);
    expect(exact.rightHealthFrac).toBeCloseTo(80 / 200);
  });

  it('handles 8 squads (4 left, 4 right) and ignores extra squads beyond cap', () => {
    const squads = Array.from({ length: 10 }, (_, idx) =>
      makeSquad(idx + 1, { alive: 10, health: idx < 4 ? 80 : 60 }),
    );
    const maxMap = new Map<number, number>(squads.map((s) => [s.id, 100]));
    const res = splitWings(squads, maxMap);
    expect(res.left.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(res.right.map((s) => s.id)).toEqual([5, 6, 7, 8]);
    expect(res.leftAlive).toBe(40);
    expect(res.rightAlive).toBe(40);
    expect(res.leftHealthFrac).toBeCloseTo(0.8);
    expect(res.rightHealthFrac).toBeCloseTo(0.6);
  });

  it('returns 0 health fraction when an entire wing is dead', () => {
    const squads = [
      makeSquad(1, { alive: 0, health: 0, mode: 'dead' }),
      makeSquad(2, { alive: 10, health: 100 }),
    ];
    expect(splitWings(squads).leftHealthFrac).toBe(0);
    expect(splitWings(squads, new Map([[1, 100], [2, 100]])).leftHealthFrac).toBe(0);
  });
});

interface FakeClassList {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  toggle(token: string, force?: boolean): boolean;
  contains(token: string): boolean;
  readonly history: Array<{ op: 'add' | 'remove'; token: string }>;
}

interface FakeElement {
  tagName: string;
  className: string;
  textContent: string;
  innerHTML: string;
  disabled: boolean;
  style: Record<string, string>;
  readonly offsetWidth: number;
  readonly children: FakeElement[];
  parentElement: FakeElement | null;
  readonly classList: FakeClassList;
  append(...nodes: Array<FakeElement | string>): void;
  insertBefore(node: FakeElement, ref: FakeElement | null): FakeElement;
  remove(): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: EventListener): void;
  blur(): void;
  querySelector(selector: string): FakeElement | null;
  querySelectorAll(selector: string): FakeElement[];
}

function createFakeDocument(): { document: Document; restore(): void } {
  const prev = (globalThis as { document?: Document }).document;

  function matches(el: FakeElement, selector: string): boolean {
    if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
    return el.tagName.toLowerCase() === selector.toLowerCase();
  }

  function makeElement(tag: string): FakeElement {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const history: Array<{ op: 'add' | 'remove'; token: string }> = [];
    const children: FakeElement[] = [];

    const syncClassAttr = () => {
      attrs.set('class', [...classes].join(' '));
    };

    const el: FakeElement = {
      tagName: tag.toUpperCase(),
      get className() {
        return [...classes].join(' ');
      },
      set className(val: string) {
        classes.clear();
        for (const tok of val.split(/\s+/).filter(Boolean)) classes.add(tok);
        syncClassAttr();
      },
      textContent: '',
      innerHTML: '',
      disabled: false,
      style: {},
      get offsetWidth() {
        return 100;
      },
      children,
      parentElement: null,
      classList: {
        history,
        add(...tokens: string[]) {
          for (const tok of tokens) {
            if (!tok) continue;
            classes.add(tok);
            history.push({ op: 'add', token: tok });
          }
          syncClassAttr();
        },
        remove(...tokens: string[]) {
          for (const tok of tokens) {
            if (!tok) continue;
            classes.delete(tok);
            history.push({ op: 'remove', token: tok });
          }
          syncClassAttr();
        },
        toggle(token: string, force?: boolean) {
          const next = force ?? !classes.has(token);
          if (next) classes.add(token);
          else classes.delete(token);
          syncClassAttr();
          return next;
        },
        contains(token: string) {
          return classes.has(token);
        },
      },
      append(...nodes: Array<FakeElement | string>) {
        for (const node of nodes) {
          if (typeof node === 'string') {
            el.textContent += node;
          } else {
            if (node.parentElement) node.remove();
            node.parentElement = el;
            children.push(node);
          }
        }
      },
      insertBefore(node: FakeElement, ref: FakeElement | null) {
        if (node.parentElement) node.remove();
        node.parentElement = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx === -1) children.push(node);
        else children.splice(idx, 0, node);
        return node;
      },
      remove() {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx !== -1) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      },
      setAttribute(name: string, value: string) {
        if (name === 'class') {
          el.className = value;
          return;
        }
        attrs.set(name, value);
      },
      getAttribute(name: string) {
        return attrs.get(name) ?? null;
      },
      hasAttribute(name: string) {
        return attrs.has(name);
      },
      removeAttribute(name: string) {
        attrs.delete(name);
      },
      addEventListener: () => {},
      blur: () => {},
      querySelector(selector: string) {
        return el.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector: string) {
        const out: FakeElement[] = [];
        const walk = (node: FakeElement) => {
          for (const child of node.children) {
            if (matches(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  }

  const fakeDoc = {
    documentElement: { lang: 'kk', dataset: {} as Record<string, string> },
    title: '',
    createElement: (tag: string) => makeElement(tag),
  } as unknown as Document;
  (globalThis as { document?: Document }).document = fakeDoc;

  return {
    document: fakeDoc,
    restore() {
      if (prev === undefined) delete (globalThis as { document?: Document }).document;
      else (globalThis as { document?: Document }).document = prev;
    },
  };
}

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

function makeHud(squads: SquadState[]): Hud {
  const battle: BattleApi = {
    start: vi.fn(),
    squads: () => squads,
    carts: () => [],
    select: vi.fn(),
    useAbility: vi.fn(() => true),
    cooldown: () => 0,
    setPaused: vi.fn(),
    update: vi.fn(),
  };
  const progress: Progress = {
    scene: '1.1',
    buildings: [],
    saved: ['kui'],
    peopleSaved: 0,
    skirmishesWon: 0,
    retries: 0,
  };
  return new Hud(battle, '1.1', progress);
}

function baseMask(overrides: Partial<HudVisibilityMask> = {}): HudVisibilityMask {
  return {
    showTop: true,
    showSquads: true,
    highlightSquadKind: null,
    showCommanders: true,
    showAbilities: true,
    highlightAbility: null,
    showCamera: true,
    highlightCamera: false,
    active: true,
    ...overrides,
  };
}

describe('Hud tutorial mask & flashUran', () => {
  let restoreDoc: (() => void) | null = null;

  beforeEach(() => {
    restoreDoc = createFakeDocument().restore;
    _setLangStoreForTest(memoryStore(), 'kk');
  });

  afterEach(() => {
    restoreDoc?.();
    restoreDoc = null;
    _setLangStoreForTest(memoryStore(), 'kk');
  });

  it('applies .tut-active, .tut-focus, localized data-tut-ptr, and .tut-dim across all targets', () => {
    const squads = [
      makeSquad(1, { kind: 'batyr' }),
      makeSquad(2, { kind: 'spear' }),
      makeSquad(3, { kind: 'archer' }),
    ];
    const hud = makeHud(squads);
    const root = hud.el as unknown as FakeElement;
    const camBox = root.querySelector('.hud-camera')!;
    const allBtn = root.querySelector('.hud-all')!;
    const commanders = root.querySelectorAll('.commander-card');
    const pauseBtn = root.querySelector('.hud-pause-btn')!;
    const topEl = root.querySelector('.hud-top')!;
    const cards = root.querySelectorAll('.squad-card');
    const abilities = root.querySelectorAll('.ability');

    hud.applyTutorialMask(baseMask({
      highlightCamera: true,
      highlightAllBtn: true,
      highlightCommanders: true,
      highlightPause: true,
      highlightSquadKind: 'archer',
      highlightAbility: 'uran',
    }));

    expect(root.classList.contains('tut-active')).toBe(true);
    expect(camBox.classList.contains('tut-focus')).toBe(true);
    expect(camBox.getAttribute('data-tut-ptr')).toBe('▼ + / − / ⟲');
    expect(allBtn.classList.contains('tut-focus')).toBe(true);
    expect(allBtn.getAttribute('data-tut-ptr')).toBe('▼ A');
    expect(commanders).toHaveLength(2);
    for (const cmd of commanders) {
      expect(cmd.classList.contains('tut-focus')).toBe(true);
      expect(cmd.getAttribute('data-tut-ptr')).toBe('▼ ҚАНАТ');
    }
    expect(pauseBtn.classList.contains('tut-focus')).toBe(true);
    expect(pauseBtn.classList.contains('tut-dim')).toBe(false);
    expect(topEl.classList.contains('tut-dim')).toBe(false);
    expect(topEl.classList.contains('tut-hidden')).toBe(false);
    expect(pauseBtn.getAttribute('data-tut-ptr')).toBe('◄ БОС ОРЫН');

    expect(cards[0].classList.contains('tut-dim')).toBe(true);
    expect(cards[0].classList.contains('tut-focus')).toBe(false);
    expect(cards[0].getAttribute('data-tut-ptr')).toBeNull();
    expect(cards[1].classList.contains('tut-dim')).toBe(true);
    expect(cards[2].classList.contains('tut-focus')).toBe(true);
    expect(cards[2].classList.contains('tut-dim')).toBe(false);
    expect(cards[2].getAttribute('data-tut-ptr')).toBe('▼ 3');

    expect(abilities[0].classList.contains('tut-focus')).toBe(true);
    expect(abilities[0].classList.contains('tut-dim')).toBe(false);
    expect(abilities[0].getAttribute('data-tut-ptr')).toBe('► ҰРАН');
    expect(abilities[1].classList.contains('tut-dim')).toBe(true);
    expect(abilities[1].getAttribute('data-tut-ptr')).toBeNull();
    expect(abilities[2].classList.contains('tut-dim')).toBe(true);
  });

  it('uses Russian pointer labels when lang is ru and respects explicit false overrides', () => {
    setLang('ru');
    const hud = makeHud([
      makeSquad(1, { kind: 'batyr' }),
      makeSquad(2, { kind: 'spear' }),
    ]);
    const root = hud.el as unknown as FakeElement;
    const allBtn = root.querySelector('.hud-all')!;
    const commanders = root.querySelectorAll('.commander-card');
    const pauseBtn = root.querySelector('.hud-pause-btn')!;
    const abilities = root.querySelectorAll('.ability');

    hud.applyTutorialMask(baseMask({
      highlightSquadKind: 'all',
      highlightAllBtn: true,
      highlightCommanders: false,
      highlightPause: true,
      highlightAbility: 'uran',
    }));

    expect(allBtn.classList.contains('tut-focus')).toBe(true);
    expect(allBtn.getAttribute('data-tut-ptr')).toBe('▼ A');
    for (const cmd of commanders) {
      expect(cmd.classList.contains('tut-focus')).toBe(false);
      expect(cmd.getAttribute('data-tut-ptr')).toBeNull();
    }
    expect(pauseBtn.getAttribute('data-tut-ptr')).toBe('◄ ПРОБЕЛ');
    expect(abilities[0].getAttribute('data-tut-ptr')).toBe('► УРАН');
  });

  it('falls back to highlightSquadKind="all" when optional booleans are omitted', () => {
    const hud = makeHud([makeSquad(1, { kind: 'spear' }), makeSquad(2, { kind: 'archer' })]);
    const root = hud.el as unknown as FakeElement;
    const allBtn = root.querySelector('.hud-all')!;
    const commanders = root.querySelectorAll('.commander-card');

    hud.applyTutorialMask(baseMask({ highlightSquadKind: 'all' }));

    expect(allBtn.classList.contains('tut-focus')).toBe(true);
    expect(allBtn.getAttribute('data-tut-ptr')).toBe('▼ A');
    for (const cmd of commanders) {
      expect(cmd.classList.contains('tut-focus')).toBe(true);
      expect(cmd.getAttribute('data-tut-ptr')).toBe('▼ ҚАНАТ');
    }
  });

  it('clears .tut-active, .tut-hidden, .tut-focus, .tut-dim, and data-tut-ptr when inactive or null', () => {
    const hud = makeHud([makeSquad(1, { kind: 'spear' }), makeSquad(2, { kind: 'archer' })]);
    const root = hud.el as unknown as FakeElement;

    hud.applyTutorialMask(baseMask({
      showTop: true,
      showCamera: true,
      highlightCamera: true,
      highlightAllBtn: true,
      highlightCommanders: true,
      highlightPause: true,
      highlightSquadKind: 'spear',
      highlightAbility: 'uran',
    }));

    const tracked = [
      root,
      root.querySelector('.hud-top')!,
      root.querySelector('.hud-dock')!,
      root.querySelector('.hud-squads')!,
      root.querySelector('.hud-abilities')!,
      root.querySelector('.hud-camera')!,
      root.querySelector('.hud-all')!,
      root.querySelector('.hud-pause-btn')!,
      ...root.querySelectorAll('.commander-card'),
      ...root.querySelectorAll('.squad-card'),
      ...root.querySelectorAll('.ability'),
    ];

    hud.applyTutorialMask(baseMask({ active: false }));

    expect(root.classList.contains('tut-active')).toBe(false);
    for (const el of tracked) {
      expect(el.classList.contains('tut-hidden')).toBe(false);
      expect(el.classList.contains('tut-focus')).toBe(false);
      expect(el.classList.contains('tut-dim')).toBe(false);
      expect(el.getAttribute('data-tut-ptr')).toBeNull();
    }

    hud.applyTutorialMask(baseMask({ showAbilities: false, highlightPause: true }));
    hud.applyTutorialMask(null);
    expect(root.classList.contains('tut-active')).toBe(false);
    expect(root.querySelector('.hud-abilities')!.classList.contains('tut-hidden')).toBe(false);
    expect(root.querySelector('.hud-pause-btn')!.classList.contains('tut-focus')).toBe(false);
    expect(root.querySelector('.hud-pause-btn')!.getAttribute('data-tut-ptr')).toBeNull();
  });

  it('flashUran() activates .hud-uran-flash.show, resets on re-trigger, and clears after ~1.3s', () => {
    const hud = makeHud([makeSquad(1, { kind: 'spear' })]);
    const root = hud.el as unknown as FakeElement;
    const flash = root.querySelector('.hud-uran-flash')!;

    expect(flash.classList.contains('show')).toBe(false);

    hud.flashUran();
    expect(flash.classList.contains('show')).toBe(true);

    hud.update(1.0);
    expect(flash.classList.contains('show')).toBe(true);

    // Re-trigger resets the timer and toggles .show cleanly.
    const historyLen = flash.classList.history.length;
    hud.flashUran();
    expect(flash.classList.history.slice(historyLen)).toEqual([
      { op: 'remove', token: 'show' },
      { op: 'add', token: 'show' },
    ]);
    expect(flash.classList.contains('show')).toBe(true);

    hud.update(0.8);
    expect(flash.classList.contains('show')).toBe(true);

    hud.update(0.5);
    expect(flash.classList.contains('show')).toBe(false);
  });
});
