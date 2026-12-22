import type { Building, Knowledge, Progress, SceneId } from '../core/types';

export const SCENES: readonly SceneId[] = ['1.1', '1.2', '2.1', '2.2', '2.3', '2.4', '2.5'];
export const ALL_KNOWLEDGE: readonly Knowledge[] = ['kui', 'shezhire', 'craft'];
export const ALL_BUILDINGS: readonly Building[] = ['yurt', 'corral', 'muster'];
export const SAVE_KEY = 'kh1465.progress';

/** Сколько людей уходит под защитой войска в 1.1 и сколько едет в каждой повозке. */
export const PEOPLE_RETREATED = 1200;
export const PEOPLE_PER_CART = 300;

export function isSceneId(value: unknown): value is SceneId {
  return typeof value === 'string' && (SCENES as readonly string[]).includes(value);
}

export function nextScene(scene: SceneId): SceneId | null {
  const i = SCENES.indexOf(scene);
  return i >= 0 && i < SCENES.length - 1 ? SCENES[i + 1] : null;
}

export function newProgress(): Progress {
  return { scene: '1.1', buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0 };
}

/**
 * Разумный прогресс для входа сразу в сцену (`?scene=2.4`, клавиша N):
 * всё, что было до неё, пройдено, все знания спасены.
 */
export function progressFor(scene: SceneId): Progress {
  const p = newProgress();
  const at = SCENES.indexOf(scene);
  p.scene = scene;
  if (at > SCENES.indexOf('1.1')) p.peopleSaved = PEOPLE_RETREATED;
  if (at > SCENES.indexOf('1.2')) {
    p.saved = [...ALL_KNOWLEDGE];
    p.peopleSaved += PEOPLE_PER_CART * ALL_KNOWLEDGE.length;
  }
  if (at > SCENES.indexOf('2.1')) p.buildings = [...ALL_BUILDINGS];
  if (at > SCENES.indexOf('2.2')) p.skirmishesWon = 2;
  return p;
}

/** Только допустимые значения: битое сохранение не должно ломать игру. */
export function sanitize(raw: unknown): Progress | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isSceneId(r.scene)) return null;
  const list = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is T => allowed.includes(x as T)))] : [];
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return {
    scene: r.scene,
    buildings: list(r.buildings, ALL_BUILDINGS),
    saved: list(r.saved, ALL_KNOWLEDGE),
    peopleSaved: num(r.peopleSaved),
    skirmishesWon: Math.min(2, num(r.skirmishesWon)),
    retries: num(r.retries),
  };
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Хранилище, которое не падает, если LocalStorage недоступен (приватный режим, file://). */
export function safeStore(get: () => KeyValueStore): KeyValueStore {
  const memory = new Map<string, string>();
  const tryStore = () => {
    try {
      return get();
    } catch {
      return null;
    }
  };
  return {
    getItem(key) {
      try {
        return tryStore()?.getItem(key) ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    setItem(key, value) {
      memory.set(key, value);
      try {
        tryStore()?.setItem(key, value);
      } catch {
        /* остаётся в памяти */
      }
    },
    removeItem(key) {
      memory.delete(key);
      try {
        tryStore()?.removeItem(key);
      } catch {
        /* нечего удалять */
      }
    },
  };
}

export function loadProgress(store: KeyValueStore): Progress | null {
  const text = store.getItem(SAVE_KEY);
  if (!text) return null;
  try {
    return sanitize(JSON.parse(text));
  } catch {
    return null;
  }
}

export function saveProgress(store: KeyValueStore, progress: Progress): void {
  store.setItem(SAVE_KEY, JSON.stringify(progress));
}

export function clearProgress(store: KeyValueStore): void {
  store.removeItem(SAVE_KEY);
}
