// Чистая логика звуков боя и природы: без Web Audio, тестируется в node.
import type { SceneId, SquadState } from '../core/types';

/** Громкости окружения для сцены (0..1, дальше умножаются на общую тихую громкость природы). */
export interface Ambience {
  wind: number;
  rain: number;
}

/** Акт 1 — ветер и дождь, акт 2 — только ветер, финал 2.5 — тихий ветер. */
export function ambienceFor(scene: SceneId | null): Ambience {
  if (!scene) return { wind: 0, rain: 0 };
  if (scene === '2.5') return { wind: 0.4, rain: 0 };
  if (scene.startsWith('1.')) return { wind: 0.8, rain: 1 };
  return { wind: 1, rain: 0 };
}

/** Сколько конных отрядов сейчас скачут (лучники и батыры в движении или в бою). */
export function gallopingCount(squads: readonly SquadState[]): number {
  let n = 0;
  for (const s of squads) {
    if ((s.kind === 'archer' || s.kind === 'batyr') && (s.mode === 'move' || s.mode === 'fight') && s.alive > 0) n++;
  }
  return n;
}

/** Громкость копыт по числу скачущих отрядов: 0 → тишина, дальше растёт и упирается в 1. */
export function hoofLevel(count: number): number {
  if (!(count > 0)) return 0;
  return Math.min(1, 0.35 + 0.13 * (count - 1));
}

/** Один шаг экспоненциального сглаживания: за ~tau секунд проходит ~63% пути. */
export function approach(current: number, target: number, dt: number, tau: number): number {
  if (!Number.isFinite(current)) return Number.isFinite(target) ? target : 0;
  if (!Number.isFinite(target)) return current;
  if (!(dt > 0)) return current;
  if (!(tau > 0)) return target;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

/** Ограничение частоты: не чаще одного раза в interval секунд. */
export class RateLimiter {
  private last = -Infinity;
  constructor(public interval: number) {}
  /** true — можно играть сейчас (и время запоминается). */
  tryFire(now: number): boolean {
    if (!Number.isFinite(now)) return false;
    if (now - this.last < this.interval) return false;
    this.last = now;
    return true;
  }
  reset(): void {
    this.last = -Infinity;
  }
}

/** Ритм галопа: три удара и пауза. Доли от периода. */
export const GALLOP_BEATS: readonly number[] = [0, 0.18, 0.34];
/** Период галопа в секундах: чем больше отрядов, тем «гуще» топот. */
export function gallopPeriod(count: number): number {
  return count >= 3 ? 0.4 : 0.46;
}
