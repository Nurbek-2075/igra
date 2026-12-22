// Чистая логика звуков боя и природы: без Web Audio, тестируется в node.
import type { SceneId, SquadKind, SquadState } from '../core/types';

/** Громкости окружения для сцены (0..1, дальше умножаются на общую тихую громкость природы). */
export interface Ambience {
  wind: number;
  rain: number;
}

/** Интервалы раскатов грома в дождливых сценах Акта 1 (секунды). */
export const THUNDER_MIN_SEC = 18;
export const THUNDER_MAX_SEC = 35;
/** Длительность усиленного топота после события charge (секунды). */
export const CHARGE_BOOST_SEC = 3.5;

/** Акт 1 — ветер и дождь, акт 2 — только ветер, финал 2.5 — тихий ветер. */
export function ambienceFor(scene: SceneId | null): Ambience {
  if (!scene) return { wind: 0, rain: 0 };
  if (scene === '2.5') return { wind: 0.4, rain: 0 };
  if (scene.startsWith('1.')) return { wind: 0.8, rain: 1 };
  return { wind: 1, rain: 0 };
}

/** Нужен ли гром в текущей сцене (только дождливые сцены Акта 1: 1.1, 1.2). */
export function shouldThunder(scene: SceneId | null): boolean {
  return ambienceFor(scene).rain > 0;
}

/** Случайная пауза до следующего раската грома (18–35 с). */
export function nextThunderDelay(rand: () => number = Math.random): number {
  const r = Math.min(1, Math.max(0, Number.isFinite(rand()) ? rand() : 0.5));
  return THUNDER_MIN_SEC + (THUNDER_MAX_SEC - THUNDER_MIN_SEC) * r;
}

/** Сколько конных отрядов сейчас скачут (лучники и батыры в движении или в бою). */
export function gallopingCount(squads: readonly SquadState[]): number {
  let n = 0;
  for (const s of squads) {
    if ((s.kind === 'archer' || s.kind === 'batyr') && (s.mode === 'move' || s.mode === 'fight') && s.alive > 0) n++;
  }
  return n;
}

/** Сколько тяжёлых конных отрядов (batyr) сейчас в движении или схватке. */
export function batyrChargeCount(squads: readonly SquadState[]): number {
  let n = 0;
  for (const s of squads) {
    if (s.kind === 'batyr' && (s.mode === 'move' || s.mode === 'fight') && s.alive > 0) n++;
  }
  return n;
}

/** Сколько живых отрядов любой стороны сейчас в ближней/активной схватке. */
export function fightingCount(squads: readonly SquadState[]): number {
  let n = 0;
  for (const s of squads) {
    if (s.mode === 'fight' && s.alive > 0) n++;
  }
  return n;
}

/** Громкость копыт по числу скачущих отрядов: 0 → тишина, дальше растёт и упирается в 1. */
export function hoofLevel(count: number): number {
  if (!(count > 0)) return 0;
  return Math.min(1, 0.35 + 0.13 * (count - 1));
}

/** Громкость топота с учётом временного буста натиска (chargeBoost: 0..1). */
export function hoofLevelWithCharge(count: number, chargeBoost: number): number {
  const boost = Number.isFinite(chargeBoost) ? Math.min(1, Math.max(0, chargeBoost)) : 0;
  if (!(count > 0) && boost <= 0) return 0;
  const base = count > 0 ? hoofLevel(count) : 0;
  return Math.min(1, Math.max(base + boost * 0.25, boost * 0.55));
}

/** Громкость хорового гула схватки по числу сражающихся отрядов (0..1). */
export function roarLevel(fighting: number): number {
  if (!(fighting > 0)) return 0;
  return Math.min(1, 0.34 + 0.22 * (fighting - 1));
}

/** Пауза до следующего дальнего боевого выкрика (учащается с ростом схватки). */
export function nextCryDelay(fighting: number, rand: () => number = Math.random): number {
  if (!(fighting > 0)) return Infinity;
  const r = Math.min(1, Math.max(0, Number.isFinite(rand()) ? rand() : 0.5));
  const intensity = Math.min(1, (fighting - 1) / 4);
  const min = 3.2 - intensity * 1.4;
  const max = 5.6 - intensity * 2.0;
  return min + (max - min) * r;
}

/** Профиль частот звона и скрежета клинков по типу отряда (1.8–6.2 кГц). */
export function clashPitchProfile(kind: SquadKind): {
  ringMin: number;
  ringMax: number;
  scrapeMin: number;
  scrapeMax: number;
  thudFreq: number;
  metalWeight: number;
} {
  switch (kind) {
    case 'batyr':
      return { ringMin: 1850, ringMax: 3400, scrapeMin: 2600, scrapeMax: 4600, thudFreq: 120, metalWeight: 1 };
    case 'archer':
      return { ringMin: 2800, ringMax: 5200, scrapeMin: 3600, scrapeMax: 6100, thudFreq: 155, metalWeight: 0.85 };
    case 'spear':
      return { ringMin: 2100, ringMax: 4200, scrapeMin: 2400, scrapeMax: 4400, thudFreq: 205, metalWeight: 0.45 };
  }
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
/** Период галопа в секундах: чем больше отрядов или сильнее натиск, тем «гуще» топот. */
export function gallopPeriod(count: number, chargeBoost = 0): number {
  const boost = Number.isFinite(chargeBoost) ? Math.min(1, Math.max(0, chargeBoost)) : 0;
  const base = count >= 3 ? 0.4 : 0.46;
  return Math.max(0.32, base - boost * 0.08);
}
