// И4. Подсказки в первом бою 1.1: выбери отряд → отправь его → атакуй → «Жарайсыз!».
import type { SceneId } from '../core/types';
import { HINT_DONE, HINTS } from '../story/texts';
import { h, line } from './dom';
import { decoratePanel } from './ornament';
import './hints.css';

/** Действия игрока, после которых гаснет подсказка. */
export type HintAction = 'select' | 'move' | 'attack';

export interface HintsView {
  el: HTMLElement;
  notify(action: HintAction): void;
  update(dt: number): void;
  destroy(): void;
}

export const HINT_ORDER: readonly HintAction[] = ['select', 'move', 'attack'];

export type HintPhase = 'wait' | 'show' | 'praise' | 'end';

/** Чистая логика очереди подсказок, без DOM. */
export class HintQueue {
  phase: HintPhase = 'wait';
  index = 0;
  /** Секунд в текущем состоянии (для пульсации и «Жарайсыз!»). */
  time = 0;

  constructor(
    readonly steps: readonly HintAction[] = HINT_ORDER,
    readonly delay = 0.3,
    readonly praiseTime = 1.8,
    readonly pulseAfter = 4,
  ) {}

  /** Подсказка на экране; null — ничего не показано. */
  get current(): HintAction | null {
    return this.phase === 'show' ? (this.steps[this.index] ?? null) : null;
  }

  /** Игрок долго ничего не делает — подсказка мягко пульсирует. */
  get pulsing(): boolean {
    return this.phase === 'show' && this.time >= this.pulseAfter;
  }

  /** true — действие засчитано и подсказка сменилась. Действие раньше своей подсказки не считается. */
  notify(action: HintAction): boolean {
    if (this.current !== action) return false;
    this.index++;
    this.time = 0;
    this.phase = this.index >= this.steps.length ? 'praise' : 'show';
    return true;
  }

  /** true — сменилось состояние. */
  update(dt: number): boolean {
    this.time += dt;
    if (this.phase === 'wait' && this.time >= this.delay) {
      this.phase = this.steps.length ? 'show' : 'end';
      this.time = 0;
      return true;
    }
    if (this.phase === 'praise' && this.time >= this.praiseTime) {
      this.phase = 'end';
      this.time = 0;
      return true;
    }
    return false;
  }
}

/** Клики по интерфейсу не считаются приказом. */
const UI_SELECTOR = '.hud, .stub-controls, .hints, button';

/** Подсказки по очереди в первом бою; для других сцен — null. */
export function createHints(scene: SceneId): HintsView | null {
  if (scene !== '1.1') return null;
  const q = new HintQueue();
  const el = h('div', { class: 'hints' });
  let card: HTMLElement | null = null;

  function render(): void {
    card?.remove();
    card = null;
    const step = q.current;
    if (step) {
      const t = HINTS[step];
      const n = HINT_ORDER.indexOf(step) + 1;
      card = decoratePanel(
        h(
          'div',
          { class: `hint-card ${step === 'select' ? 'down' : 'up'}` },
          h('div', { class: 'hint-step', text: `${n}/${HINT_ORDER.length}` }),
          h('div', { class: 'hint-text' }, h('div', { class: 'hint-title' }, line(t.title, 'div')), h('div', { class: 'hint-how' }, line(t.how, 'div'))),
          h('div', { class: 'hint-arrow' }),
        ),
      );
    } else if (q.phase === 'praise') {
      card = decoratePanel(h('div', { class: 'hint-card praise' }, h('div', { class: 'hint-title' }, line(HINT_DONE, 'div'))));
    }
    if (card) el.append(card);
  }

  function notify(action: HintAction): void {
    if (q.notify(action)) render();
  }

  // TODO(С1): заменить слепой pointerdown на реальный сигнал приказа из orders.ts Участника 2.
  // Пока боя Участника 2 нет: клик левой или правой кнопкой мимо интерфейса — 'move', следующий — 'attack'.
  const onPointer = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    const target = e.target as Element | null;
    if (target?.closest?.(UI_SELECTOR)) return;
    const step = q.current;
    if (step === 'move' || step === 'attack') notify(step);
  };
  window.addEventListener('pointerdown', onPointer);

  return {
    el,
    notify,
    update(dt) {
      if (q.update(dt)) render();
      card?.classList.toggle('pulse', q.pulsing);
    },
    destroy() {
      window.removeEventListener('pointerdown', onPointer);
      el.remove();
    },
  };
}
