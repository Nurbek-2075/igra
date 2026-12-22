// И8: сцена 2.3 «Провозглашение, 1465» — торжественный экран на 25 с с автопереходом и пропуском.
import { FLOW, INTRO_UI, SCENE_TEXT } from '../story/texts';
import { button, h, line } from './dom';
import { t } from './i18n';
import { band, decoratePanel } from './ornament';
import './proclamation.css';

export const PROCLAMATION_SECONDS = 25;

/** Чистая логика таймера сцены 2.3, без DOM. */
export class ProclamationTimer {
  elapsed = 0;
  done = false;

  constructor(readonly duration = PROCLAMATION_SECONDS) {}

  get progress(): number {
    if (this.duration <= 0) return 1;
    return Math.min(1, Math.max(0, this.elapsed / this.duration));
  }

  get remaining(): number {
    return Math.max(0, Math.ceil(this.duration - this.elapsed));
  }

  /** Возвращает true ровно один раз — в момент истечения времени. */
  tick(dt: number): boolean {
    if (this.done) return false;
    if (Number.isFinite(dt) && dt > 0) this.elapsed += dt;
    if (this.elapsed >= this.duration) {
      this.elapsed = this.duration;
      this.done = true;
      return true;
    }
    return false;
  }

  complete(): boolean {
    if (this.done) return false;
    this.elapsed = this.duration;
    this.done = true;
    return true;
  }
}

export interface ProclamationView {
  el: HTMLElement;
  update(dt: number): void;
  skip(): void;
  destroy(): void;
}

export function createProclamation(onDone: () => void, initialElapsed = 0): ProclamationView {
  const timer = new ProclamationTimer(PROCLAMATION_SECONDS);
  if (initialElapsed > 0) timer.tick(initialElapsed);
  const text = SCENE_TEXT['2.3'];
  const fill = h('i', { class: 'proclamation-fill' });
  const clock = h('div', { class: 'proclamation-time', text: `${timer.remaining} с` });
  let active = true;

  const finish = () => {
    if (!active) return;
    if (!timer.complete()) return;
    active = false;
    cleanup();
    onDone();
  };

  const panel = decoratePanel(
    h(
      'div',
      { class: 'proclamation-card' },
      h('div', { class: 'scene-no', text: `${t(INTRO_UI.scene).toUpperCase()} 2.3` }),
      h('div', { class: 'proclamation-title' }, line(text.title, 'div')),
      band(),
      h('div', { class: 'big proclamation-line' }, line(text.intro, 'div')),
      h('div', { class: 'proclamation-sub' }, line(text.goal, 'div')),
      h('div', { class: 'proclamation-bar' }, fill),
      clock,
      button(FLOW.next, finish, 'btn small'),
      h('div', { class: 'hint', text: t(FLOW.skipHint) }),
    ),
  );

  const el = h('div', { class: 'screen proclamation' }, panel);
  el.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest('button')) return;
    finish();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab' || e.code === 'KeyN') return;
    e.preventDefault();
    finish();
  };
  window.addEventListener('keydown', onKey);

  function cleanup(): void {
    window.removeEventListener('keydown', onKey);
  }

  function render(): void {
    fill.style.transform = `scaleX(${timer.progress})`;
    clock.textContent = `${timer.remaining} с`;
  }
  render();

  return {
    el,
    update(dt) {
      if (!active) return;
      const finished = timer.tick(dt);
      render();
      if (finished) {
        active = false;
        cleanup();
        onDone();
      }
    },
    skip: finish,
    destroy() {
      active = false;
      cleanup();
      el.remove();
    },
  };
}
