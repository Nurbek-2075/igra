import { describe, expect, it } from 'vitest';
import type { Progress, SceneId } from '../core/types';
import { Flow, savedFromCarts, type FlowView } from './flow';
import { SAVE_KEY, SCENES, loadProgress, progressFor, sanitize, type KeyValueStore } from './progress';

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function recorder() {
  const log: string[] = [];
  let finale: Progress | null = null;
  const view: FlowView = {
    showMenu: (c) => log.push(`menu:${c}`),
    showIntro: (s) => log.push(`intro:${s}`),
    showPlay: (s) => log.push(`play:${s}`),
    showResult: (s) => log.push(`result:${s}`),
    showDefeat: (s) => log.push(`defeat:${s}`),
    showFinale: (p) => {
      finale = p;
      log.push('finale');
    },
  };
  return { view, log, finale: () => finale };
}

function setup() {
  const store = memory();
  const session = memory();
  const r = recorder();
  return { store, session, r, flow: new Flow(r.view, store, session) };
}

describe('Flow', () => {
  it('проходит от меню до финала по пустым сценам', () => {
    const { flow, r } = setup();
    flow.boot(null);
    flow.startNew();
    for (const scene of SCENES.slice(0, -1)) {
      expect(flow.phase).toBe('intro');
      expect(flow.scene).toBe(scene);
      flow.beginPlay();
      flow.victory();
      flow.next();
    }
    flow.beginPlay();
    expect(flow.phase).toBe('finale');
    expect(r.finale()?.saved).toEqual(['kui', 'shezhire', 'craft']);
    expect(r.finale()?.buildings).toHaveLength(3);
    expect(r.log[0]).toBe('menu:false');
  });

  it('сохраняет прогресс в начале каждой сцены', () => {
    const { flow, store } = setup();
    flow.startNew();
    expect(loadProgress(store)?.scene).toBe('1.1');
    flow.skip();
    expect(loadProgress(store)?.scene).toBe('1.2');
  });

  it('обновление страницы возвращает в ту же сцену', () => {
    const { store, session } = setup();
    const first = new Flow(recorder().view, store, session);
    first.startNew();
    first.skip();
    first.skip();
    expect(first.scene).toBe('2.1');

    const r = recorder();
    const reloaded = new Flow(r.view, store, session);
    reloaded.boot(null);
    expect(reloaded.phase).toBe('intro');
    expect(reloaded.scene).toBe('2.1');
    expect(reloaded.progress.saved).toHaveLength(3);
  });

  it('новая вкладка показывает меню с «Жалғастыру»', () => {
    const { store } = setup();
    const first = new Flow(recorder().view, store, memory());
    first.startNew();
    first.skip();
    const r = recorder();
    const fresh = new Flow(r.view, store, memory());
    fresh.boot(null);
    expect(r.log).toEqual(['menu:true']);
    fresh.continueGame();
    expect(fresh.scene).toBe('1.2');
  });

  it('«Сыграть ещё» начинает с нуля', () => {
    const { flow, store } = setup();
    flow.boot('2.5');
    flow.beginPlay();
    flow.playAgain();
    expect(flow.scene).toBe('1.1');
    expect(flow.progress.saved).toEqual([]);
    expect(flow.progress.peopleSaved).toBe(0);
    expect(loadProgress(store)?.scene).toBe('1.1');
  });

  it('поражение повторяет сцену и считает попытки', () => {
    const { flow } = setup();
    flow.startNew();
    flow.beginPlay();
    flow.defeat();
    expect(flow.phase).toBe('defeat');
    flow.retry();
    expect(flow.scene).toBe('1.1');
    expect(flow.progress.retries).toBe(1);
    flow.beginPlay();
    flow.victory();
    flow.next();
    expect(flow.progress.retries).toBe(0);
  });

  it('потерянные знания не возвращаются', () => {
    const { flow } = setup();
    flow.boot('1.2');
    flow.beginPlay();
    flow.victory({
      saved: savedFromCarts([
        { id: 1, carries: 'kui', x: 0, z: 0, facing: 0, health: 0, status: 'lost' },
        { id: 2, carries: 'shezhire', x: 0, z: 0, facing: 0, health: 300, status: 'saved' },
        { id: 3, carries: 'craft', x: 0, z: 0, facing: 0, health: 0, status: 'lost' },
      ]),
    });
    expect(flow.progress.saved).toEqual(['shezhire']);
    flow.next();
    flow.skip();
    expect(flow.progress.saved).toEqual(['shezhire']);
  });

  it('победа засчитывается один раз', () => {
    const { flow } = setup();
    flow.boot('2.2');
    flow.beginPlay();
    flow.victory({ skirmishesWon: 1 });
    flow.victory({ skirmishesWon: 2 });
    expect(flow.progress.skirmishesWon).toBe(1);
  });

  it('?scene= даёт разумный прогресс', () => {
    for (const s of SCENES) {
      const { flow } = setup();
      flow.boot(s as SceneId);
      expect(flow.scene).toBe(s);
      expect(flow.phase).toBe('intro');
    }
    expect(progressFor('2.4').buildings).toHaveLength(3);
    expect(progressFor('1.2').saved).toEqual([]);
  });
});

describe('progress', () => {
  it('битое сохранение не ломает игру', () => {
    const store = memory();
    store.setItem(SAVE_KEY, '{oops');
    expect(loadProgress(store)).toBeNull();
    expect(sanitize({ scene: '9.9' })).toBeNull();
    expect(sanitize({ scene: '2.4', saved: ['kui', 'kui', 'x'], peopleSaved: -5 })).toEqual({
      scene: '2.4',
      buildings: [],
      saved: ['kui'],
      peopleSaved: 0,
      skirmishesWon: 0,
      retries: 0,
    });
  });
});
