// И5 «Знания в повозках» — чистая логика без DOM.
import type { CartState, Knowledge, Progress } from '../core/types';
import { ALL_KNOWLEDGE } from './progress';

/** Здоровье повозки по ТЗ §17. */
export const CART_MAX_HEALTH = 300;
/** Сколько секунд висит надпись «Күй ұмытылды». */
export const LOSS_BANNER_SECONDS = 4;

/** Какие знания потеряны сейчас: повозки со статусом lost. */
export function lostKnowledge(carts: readonly CartState[]): Knowledge[] {
  return carts.filter((c) => c.status === 'lost').map((c) => c.carries);
}

/** Доля здоровья повозки 0…1 (для полоски). */
export function cartHealthFraction(cart: Pick<CartState, 'health' | 'status'>): number {
  if (cart.status === 'lost') return 0;
  const f = cart.health / CART_MAX_HEALTH;
  return Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 0;
}

export interface KnowledgeRow {
  knowledge: Knowledge;
  saved: boolean;
}

/** Итог 1.2 по каждому знанию — всегда три строки в постоянном порядке. */
export function knowledgeRows(progress: Pick<Progress, 'saved'>): KnowledgeRow[] {
  return ALL_KNOWLEDGE.map((knowledge) => ({ knowledge, saved: progress.saved.includes(knowledge) }));
}

/**
 * Очередь крупных надписей о потере: каждая висит LOSS_BANNER_SECONDS,
 * если повозок разбили две сразу — вторая покажется после первой.
 * Одно знание показывается один раз.
 */
export class LossBanners {
  current: Knowledge | null = null;
  private left = 0;
  private readonly queue: Knowledge[] = [];
  private readonly seen = new Set<Knowledge>();

  /** true — знание добавлено (раньше его не теряли). */
  push(k: Knowledge): boolean {
    if (this.seen.has(k)) return false;
    this.seen.add(k);
    if (this.current === null) this.show(k);
    else this.queue.push(k);
    return true;
  }

  /** true — надпись сменилась (появилась новая или исчезла). */
  update(dt: number): boolean {
    if (this.current === null) return false;
    this.left -= dt;
    if (this.left > 0) return false;
    const next = this.queue.shift();
    if (next) this.show(next);
    else this.current = null;
    return true;
  }

  private show(k: Knowledge): void {
    this.current = k;
    this.left = LOSS_BANNER_SECONDS;
  }
}
