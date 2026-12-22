import { describe, expect, it } from 'vitest';
import type { SquadState } from '../core/types';
import type { Lang } from '../ui/i18n';
import {
  FIGHT_INTERVAL_MAX,
  FIGHT_INTERVAL_MIN,
  P2_COOLDOWN_SEC,
  priorityFor,
  VOICE_LINES,
  VoiceController,
  voices,
  type VoiceBackend,
  type VoicePlayCallbacks,
} from './voices';

function sq(
  id: number,
  kind: SquadState['kind'],
  mode: SquadState['mode'],
  side: SquadState['side'] = 'khanate',
  alive = 20,
): SquadState {
  return { id, kind, side, x: 0, z: 0, facing: 0, alive, health: 1, morale: 1, mode, targetId: null };
}

interface PlayRecord {
  id: string;
  stopped: boolean;
  cb: VoicePlayCallbacks;
}

function makeRig(opts?: { lang?: Lang; rand?: () => number; asyncPlay?: boolean; failed?: Set<string> }) {
  let lang: Lang = opts?.lang ?? 'kk';
  let now = 0;
  let muted = false;
  const listeners = new Set<(l: Lang) => void>();
  const played: PlayRecord[] = [];
  const ducks: boolean[] = [];

  const backend: VoiceBackend = {
    isAvailable: (id) => !opts?.failed?.has(id),
    setMuted: (m) => {
      muted = m;
    },
    play: (id, cb) => {
      const rec: PlayRecord = { id, stopped: false, cb };
      played.push(rec);
      if (!opts?.asyncPlay) cb.onPlaying();
      return {
        stop: () => {
          rec.stopped = true;
        },
      };
    },
  };

  const ctrl = new VoiceController({
    backend,
    getLang: () => lang,
    onLangChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    now: () => now,
    rand: opts?.rand ?? (() => 0.3),
  });
  ctrl.setDuckHandler((active) => ducks.push(active));

  return {
    ctrl,
    played,
    ducks,
    isMuted: () => muted,
    advance: (sec: number) => {
      now += sec;
    },
    setLang: (next: Lang) => {
      lang = next;
      for (const fn of [...listeners]) fn(next);
    },
    finishLast: () => {
      played[played.length - 1]?.cb.onDone();
    },
  };
}

describe('озвучка: манифест и приоритеты', () => {
  it('VOICE_LINES содержит ровно 45 уникальных ID реплик', () => {
    const all = Object.values(VOICE_LINES).flat();
    expect(all.length).toBe(45);
    expect(new Set(all).size).toBe(45);
    expect(VOICE_LINES['archer:select']).toEqual(['archer_select_1', 'archer_select_2', 'archer_select_3']);
    expect(VOICE_LINES['spear:flee']).toEqual(['spear_flee_1']);
    expect(VOICE_LINES['batyr:attack']).toEqual(['batyr_attack_1', 'batyr_attack_2', 'batyr_attack_3']);
    expect(VOICE_LINES['khan:all']).toEqual(['khan_all_1', 'khan_all_2']);
    expect(VOICE_LINES['khan:retreat']).toEqual(['khan_retreat_1', 'khan_retreat_2']);
    expect(VOICE_LINES['khan:victory']).toEqual(['khan_victory']);
    expect(VOICE_LINES['khan:defeat']).toEqual(['khan_defeat']);
  });

  it('приоритеты P1 / P2 / P3 соответствуют ТЗ', () => {
    for (const c of ['retreat', 'uran', 'feint', 'kui', 'victory', 'defeat'] as const) {
      expect(priorityFor(c)).toBe(1);
    }
    for (const c of ['attack', 'move', 'select', 'all'] as const) {
      expect(priorityFor(c)).toBe(2);
    }
    for (const c of ['fight', 'flee'] as const) {
      expect(priorityFor(c)).toBe(3);
    }
  });
});

describe('озвучка: строгий языковой фильтр', () => {
  it('ru блокирует все реплики, kk разрешает', () => {
    const rig = makeRig({ lang: 'ru' });
    expect(rig.ctrl.speak('archer', 'select')).toBe(false);
    expect(rig.ctrl.speak('khan', 'uran')).toBe(false);
    expect(rig.played).toHaveLength(0);
    expect(rig.ducks).toHaveLength(0);

    rig.setLang('kk');
    expect(rig.ctrl.speak('archer', 'select')).toBe(true);
    expect(rig.played).toHaveLength(1);
    expect(rig.ducks).toEqual([true]);
    rig.ctrl.dispose();
  });

  it('переключение kk → ru мгновенно останавливает текущую реплику и снимает ducking', () => {
    const rig = makeRig({ lang: 'kk' });
    expect(rig.ctrl.speak('batyr', 'attack')).toBe(true);
    expect(rig.ducks).toEqual([true]);

    rig.setLang('ru');
    expect(rig.played[0].stopped).toBe(true);
    expect(rig.ducks).toEqual([true, false]);
    expect(rig.ctrl.speak('khan', 'victory')).toBe(false);
    rig.ctrl.dispose();
  });
});

describe('озвучка: приоритеты, cooldown и ducking', () => {
  it('P3 играет только когда канал свободен; P2 перебивает P3', () => {
    const rig = makeRig();
    expect(rig.ctrl.speak('archer', 'fight')).toBe(true);
    expect(rig.ctrl.speak('spear', 'flee')).toBe(false);
    expect(rig.ctrl.speak('spear', 'move')).toBe(true);
    expect(rig.played[0].stopped).toBe(true);
    expect(rig.played[1].id.startsWith('spear_move_')).toBe(true);
    rig.ctrl.dispose();
  });

  it('P2 перебивает P2 только после паузы ≥ 0.7 с', () => {
    const rig = makeRig();
    expect(rig.ctrl.speak('archer', 'select')).toBe(true);
    rig.advance(P2_COOLDOWN_SEC - 0.1);
    expect(rig.ctrl.speak('batyr', 'attack')).toBe(false);
    rig.advance(0.11);
    expect(rig.ctrl.speak('batyr', 'attack')).toBe(true);
    expect(rig.played[0].stopped).toBe(true);
    rig.ctrl.dispose();
  });

  it('P1 перебивает всё (P2 и P1), а P2 не перебивает P1', () => {
    const rig = makeRig();
    expect(rig.ctrl.speak('archer', 'move')).toBe(true);
    expect(rig.ctrl.speak('khan', 'uran')).toBe(true);
    expect(rig.played[0].stopped).toBe(true);
    expect(rig.ctrl.speak('batyr', 'attack')).toBe(false);
    expect(rig.ctrl.speak('khan', 'retreat')).toBe(true);
    expect(rig.played[1].stopped).toBe(true);
    rig.ctrl.dispose();
  });

  it('устаревший onDone после перебивания не ломает текущую реплику и ducking', () => {
    const rig = makeRig({ asyncPlay: true });
    expect(rig.ctrl.speak('archer', 'select')).toBe(true);
    rig.played[0].cb.onPlaying();
    expect(rig.ducks).toEqual([true]);

    // Перебиваем P1 с асинхронной загрузкой — ducking временно снимается до onPlaying.
    expect(rig.ctrl.speak('khan', 'uran')).toBe(true);
    expect(rig.ducks).toEqual([true, false]);

    // Старая реплика шлёт onDone — игнорируем.
    rig.played[0].cb.onDone();
    rig.played[1].cb.onPlaying();
    expect(rig.ducks).toEqual([true, false, true]);

    // Новая завершается — ducking снимается.
    rig.played[1].cb.onDone();
    expect(rig.ducks).toEqual([true, false, true, false]);
    rig.ctrl.dispose();
  });
});

describe('озвучка: anti-repeat, mute и пауза', () => {
  it('не повторяет один и тот же id дважды подряд при пуле ≥ 2', () => {
    const rig = makeRig({ rand: () => 0 });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      expect(rig.ctrl.speak('archer', 'select')).toBe(true);
      seen.push(rig.played[i].id);
      rig.finishLast();
    }
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).not.toBe(seen[i - 1]);
    }
    rig.ctrl.dispose();
  });

  it('уважает setMuted и setPaused для всех категорий (включая victory/defeat)', () => {
    const rig = makeRig();
    expect(rig.ctrl.speak('archer', 'select')).toBe(true);
    rig.ctrl.setPaused(true);
    expect(rig.played[0].stopped).toBe(true);
    expect(rig.ducks).toEqual([true, false]);
    expect(rig.ctrl.speak('khan', 'victory')).toBe(false);

    rig.ctrl.setPaused(false);
    rig.ctrl.setMuted(true);
    expect(rig.isMuted()).toBe(true);
    expect(rig.ctrl.speak('khan', 'defeat')).toBe(false);
    rig.ctrl.setMuted(false);
    expect(rig.ctrl.speak('khan', 'defeat')).toBe(true);
    rig.ctrl.dispose();
  });

  it('пропускает недоступные id без падений и без зависшего ducking', () => {
    const failed = new Set(['khan_kui']);
    const rig = makeRig({ failed });
    expect(rig.ctrl.speak('khan', 'kui')).toBe(false);
    expect(rig.played).toHaveLength(0);
    expect(rig.ducks).toHaveLength(0);
    rig.ctrl.dispose();
  });
});

describe('озвучка: фоновые реплики fight и flee', () => {
  it('fight звучит через 9–15 с только при своих живых сражающихся отрядах', () => {
    const rig = makeRig({ rand: () => 0 }); // интервал ровно FIGHT_INTERVAL_MIN (9 с)
    const enemiesOnly = [sq(10, 'batyr', 'fight', 'enemy')];
    rig.ctrl.update(FIGHT_INTERVAL_MAX + 5, enemiesOnly);
    expect(rig.played).toHaveLength(0);

    const fighting = [sq(1, 'spear', 'fight', 'khanate')];
    rig.ctrl.update(FIGHT_INTERVAL_MIN - 0.5, fighting);
    expect(rig.played).toHaveLength(0);
    rig.ctrl.update(0.6, fighting);
    expect(rig.played).toHaveLength(1);
    expect(rig.played[0].id.startsWith('spear_fight_')).toBe(true);

    // Сброс вне боя (пустой массив).
    rig.finishLast();
    rig.ctrl.update(0.016, []);
    rig.ctrl.update(FIGHT_INTERVAL_MIN - 1, fighting);
    expect(rig.played).toHaveLength(1);
    rig.ctrl.dispose();
  });

  it('переход своего отряда в flee вызывает flee-реплику, если канал свободен', () => {
    const rig = makeRig();
    rig.ctrl.update(0.016, [sq(2, 'archer', 'fight')]);
    expect(rig.played).toHaveLength(0);

    // Занимаем канал — flee (P3) не перебивает.
    rig.ctrl.speak('khan', 'uran');
    rig.ctrl.update(0.016, [sq(2, 'archer', 'flee')]);
    expect(rig.played).toHaveLength(1);

    // Новый переход другого отряда при свободном канале — играет.
    rig.finishLast();
    rig.ctrl.update(0.016, [sq(2, 'archer', 'flee'), sq(3, 'batyr', 'fight')]);
    rig.ctrl.update(0.016, [sq(2, 'archer', 'flee'), sq(3, 'batyr', 'flee')]);
    expect(rig.played).toHaveLength(2);
    expect(rig.played[1].id).toBe('batyr_flee_1');
    rig.ctrl.dispose();
  });
});

describe('озвучка: синглтон без Web Audio', () => {
  it('все методы voices безопасны в node без исключений', () => {
    expect(() => {
      voices.init();
      voices.setDuckHandler(() => {});
      voices.setMuted(true);
      voices.setMuted(false);
      voices.setPaused(true);
      voices.setPaused(false);
      expect(voices.speak('archer', 'select')).toBe(false);
      expect(voices.playId('intro_1_1_1')).toBe(false);
      voices.update(0.016, [sq(1, 'archer', 'fight')]);
      voices.update(0.016, []);
      voices.stop();
      voices.setDuckHandler(null);
    }).not.toThrow();
  });
});

describe('озвучка: playId для вступления', () => {
  it('играет только в kk, включает ducking, передаёт длительность и вызывает onDone', () => {
    const events: string[] = [];
    let lang: Lang = 'ru';
    const listeners = new Set<(l: Lang) => void>();
    const ducks: boolean[] = [];
    let lastCb: VoicePlayCallbacks | null = null;
    let stopped = false;

    const backend: VoiceBackend = {
      setMuted: () => {},
      play: (id, cb) => {
        events.push(`play:${id}`);
        lastCb = cb;
        cb.onPlaying(6.5);
        return {
          stop: () => {
            stopped = true;
          },
        };
      },
    };

    const ctrl = new VoiceController({
      backend,
      getLang: () => lang,
      onLangChange: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    });
    ctrl.setDuckHandler((a) => ducks.push(a));

    expect(ctrl.playId('intro_1_1_1')).toBe(false);
    expect(events).toEqual([]);

    lang = 'kk';
    const started = ctrl.playId('intro_1_1_1', {
      onPlaying: (dur) => events.push(`playing:${dur}`),
      onDone: () => events.push('done'),
    });
    expect(started).toBe(true);
    expect(events).toEqual(['play:intro_1_1_1', 'playing:6.5']);
    expect(ducks).toEqual([true]);

    lastCb!.onDone();
    expect(events).toEqual(['play:intro_1_1_1', 'playing:6.5', 'done']);
    expect(ducks).toEqual([true, false]);

    // Переключение kk → ru останавливает речь и глушит поздний onDone.
    ctrl.playId('intro_1_1_2', {
      onDone: () => events.push('late-done'),
    });
    lang = 'ru';
    for (const fn of [...listeners]) fn('ru');
    expect(stopped).toBe(true);
    lastCb!.onDone();
    expect(events).not.toContain('late-done');
    ctrl.dispose();
  });

  it('перебивает боевую реплику и уважает mute/paused/недоступный файл', () => {
    const rig = makeRig({ failed: new Set(['missing_clip']) });
    expect(rig.ctrl.playId('missing_clip')).toBe(false);

    rig.ctrl.setMuted(true);
    expect(rig.ctrl.playId('intro_1_1_1')).toBe(false);
    rig.ctrl.setMuted(false);

    rig.ctrl.setPaused(true);
    expect(rig.ctrl.playId('intro_1_1_1')).toBe(false);
    rig.ctrl.setPaused(false);

    expect(rig.ctrl.speak('archer', 'select')).toBe(true);
    expect(rig.ctrl.playId('intro_1_1_1')).toBe(true);
    expect(rig.played[0].stopped).toBe(true);
    expect(rig.played[1].id).toBe('intro_1_1_1');
    rig.ctrl.dispose();
  });
});
