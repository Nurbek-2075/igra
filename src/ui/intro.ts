// И4. Экран вступления: номер сцены и место/год, затем текст «печатается» по-казахски, под ним по-русски.
import type { Progress, SceneId } from '../core/types';
import { FLOW, INTRO, INTRO_UI, SCENE_TEXT } from '../story/texts';
import { button, h, line } from './dom';
import { decoratePanel } from './ornament';
import './intro.css';

export interface IntroOptions {
  scene: SceneId;
  progress: Progress;
  /** Вступление закончено или пропущено. */
  onDone(): void;
}

export interface IntroView {
  el: HTMLElement;
  /** Любая клавиша / клик: пропустить (дописать текст сразу или закончить). */
  skip(): void;
}

/** Букв в секунду при «печати». */
const CPS = 55;
/** Пауза перед текстом — пока появляется шапка, мс. */
const START_DELAY = 650;
/** Пауза между строками, мс. */
const LINE_GAP = 380;

interface TypedLine {
  chars: string[];
  typed: HTMLElement;
  rest: HTMLElement;
  row: HTMLElement;
  start: number;
  end: number;
}

export function createIntro(opts: IntroOptions): IntroView {
  const t = SCENE_TEXT[opts.scene];
  let done = false;
  let complete = false;
  let timer = 0;

  // Строки: казахский «печатается» в видимую часть, остаток прозрачен — вёрстка не прыгает.
  let at = START_DELAY;
  const lines: TypedLine[] = INTRO[opts.scene].map((l) => {
    const chars = Array.from(l.kk);
    const typed = h('span', { class: 'typed' });
    const rest = h('span', { class: 'rest', text: l.kk });
    const row = h(
      'div',
      { class: 'intro-line' },
      h('span', { class: 'kk' }, typed, rest),
      h('span', { class: 'ru', text: l.ru }),
    );
    const start = at;
    const end = start + (chars.length / CPS) * 1000;
    at = end + LINE_GAP;
    return { chars, typed, rest, row, start, end };
  });

  const begin = button(FLOW.begin, () => finish());
  const panel = decoratePanel(
    h(
      'div',
      { class: 'intro-panel' },
      h(
        'div',
        { class: 'intro-head' },
        h('div', { class: 'scene-no', text: `${INTRO_UI.scene.kk.toUpperCase()} ${opts.scene}` }),
        h('div', { class: 'intro-title' }, line(t.title, 'div')),
      ),
      h('hr', { class: 'gold-rule intro-rule' }),
      h('div', { class: 'intro-body big' }, ...lines.map((l) => l.row)),
      t.fiction ? h('div', { class: 'fiction' }, line(t.fiction, 'div')) : null,
      h('div', { class: 'intro-foot' }, begin, h('div', { class: 'hint', text: `${FLOW.skipHint.kk} · ${FLOW.skipHint.ru}` })),
    ),
  );
  const el = h('div', { class: 'screen intro', on: { click: () => skip() } }, panel);

  const t0 = performance.now();
  const stop = () => {
    if (timer) window.clearInterval(timer);
    timer = 0;
  };

  function show(l: TypedLine, n: number, ruIn: boolean): void {
    l.typed.textContent = l.chars.slice(0, n).join('');
    l.rest.textContent = l.chars.slice(n).join('');
    l.row.classList.toggle('typing', n > 0 && n < l.chars.length);
    l.row.classList.toggle('ru-in', ruIn);
  }

  function revealAll(): void {
    stop();
    complete = true;
    for (const l of lines) show(l, l.chars.length, true);
    el.classList.add('complete');
  }

  function tick(): void {
    // Экран сменили (например, N) — таймер больше не нужен.
    if (!el.isConnected && performance.now() - t0 > 100) return stop();
    const ms = performance.now() - t0;
    for (const l of lines) {
      const n = Math.max(0, Math.min(l.chars.length, Math.floor(((ms - l.start) / 1000) * CPS)));
      show(l, n, ms >= l.end);
    }
    if (ms >= at - LINE_GAP) revealAll();
  }

  function finish(): void {
    if (done) return;
    done = true;
    stop();
    opts.onDone();
  }

  function skip(): void {
    if (done) return;
    if (!complete) revealAll();
    else finish();
  }

  for (const l of lines) show(l, 0, false);
  timer = window.setInterval(tick, 30);

  return { el, skip };
}
