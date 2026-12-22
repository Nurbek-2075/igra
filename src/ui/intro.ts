// И4. Экран вступления: номер сцены и место/год, затем текст «печатается» (в 1.1 синхронно с казахской озвучкой).
import type { Progress, SceneId } from '../core/types';
import { voices } from '../audio/voices';
import { FLOW, INTRO, INTRO_UI, SCENE_TEXT } from '../story/texts';
import { button, h, line } from './dom';
import { t } from './i18n';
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
  /** Очистка таймеров и остановка озвучки при уходе с экрана. */
  destroy(): void;
}

/** Озвученные строки вступлений (только казахский режим, голос george). */
export const INTRO_VOICE_IDS: Partial<Record<SceneId, readonly string[]>> = {
  '1.1': ['intro_1_1_1', 'intro_1_1_2'],
};

/** Букв в секунду при обычной «печати» (когда озвучки нет). */
const CPS = 55;
/** Пауза перед текстом — пока появляется шапка, мс. */
const START_DELAY = 650;
/** Пауза между строками, мс. */
const LINE_GAP = 380;
/** Небольшая пауза между фразами диктора, мс. */
const VOICE_LINE_GAP = 300;
/** Сколько ждём старта файла, прежде чем откатиться к обычной печати, мс. */
const VOICE_LOAD_TIMEOUT = 1500;

interface TypedLine {
  chars: string[];
  typed: HTMLElement;
  rest: HTMLElement;
  row: HTMLElement;
  voiceId: string | null;
  start: number;
  end: number;
  revealed: boolean;
}

export function createIntro(opts: IntroOptions): IntroView {
  const text = SCENE_TEXT[opts.scene];
  const voiceIds = INTRO_VOICE_IDS[opts.scene] ?? [];
  let done = false;
  let complete = false;
  let destroyed = false;
  let timer = 0;
  let stepTimer = 0;
  let voiceOwned = false;
  let currentVoiceIdx = -1;
  let activeLineEndFallback = Infinity;
  let activeVoiceMode = false;

  // Строки «печатаются» на активном языке; остаток прозрачен — вёрстка не прыгает.
  let at = START_DELAY;
  const lines: TypedLine[] = INTRO[opts.scene].map((l, idx) => {
    const str = t(l);
    const chars = Array.from(str);
    const typed = h('span', { class: 'typed' });
    const rest = h('span', { class: 'rest', text: str });
    const row = h('div', { class: 'intro-line' }, h('span', { class: 'kk' }, typed, rest));
    const start = at;
    const end = start + (chars.length / CPS) * 1000;
    at = end + LINE_GAP;
    return {
      chars,
      typed,
      rest,
      row,
      voiceId: voiceIds[idx] ?? null,
      start,
      end,
      revealed: false,
    };
  });

  const wave = h(
    'span',
    { class: 'voice-wave', 'aria-hidden': 'true' },
    h('i'),
    h('i'),
    h('i'),
  );
  const begin = button(FLOW.begin, () => finish());
  const panel = decoratePanel(
    h(
      'div',
      { class: 'intro-panel' },
      h(
        'div',
        { class: 'intro-head' },
        h('div', { class: 'scene-meta' }, h('div', { class: 'scene-no', text: `${t(INTRO_UI.scene).toUpperCase()} ${opts.scene}` }), wave),
        h('div', { class: 'intro-title' }, line(text.title, 'div')),
      ),
      h('hr', { class: 'gold-rule intro-rule' }),
      h('div', { class: 'intro-body big' }, ...lines.map((l) => l.row)),
      text.fiction ? h('div', { class: 'fiction' }, line(text.fiction, 'div')) : null,
      h('div', { class: 'intro-foot' }, begin, h('div', { class: 'hint', text: t(FLOW.skipHint) })),
    ),
  );
  const el = h('div', { class: 'screen intro', on: { click: () => skip() } }, panel);

  const t0 = performance.now();
  const clearStepTimer = () => {
    if (stepTimer) window.clearTimeout(stepTimer);
    stepTimer = 0;
  };
  const stopTick = () => {
    if (timer) window.clearInterval(timer);
    timer = 0;
  };
  const stopVoice = () => {
    el.classList.remove('speaking');
    if (voiceOwned) {
      voiceOwned = false;
      voices.stop();
    }
  };

  function show(l: TypedLine, n: number, ruIn: boolean): void {
    l.typed.textContent = l.chars.slice(0, n).join('');
    l.rest.textContent = l.chars.slice(n).join('');
    l.row.classList.toggle('typing', n > 0 && n < l.chars.length);
    l.row.classList.toggle('ru-in', ruIn);
  }

  function revealAll(): void {
    complete = true;
    for (const l of lines) {
      l.revealed = true;
      show(l, l.chars.length, true);
    }
    el.classList.add('complete');
  }

  function schedulePlainFrom(idx: number, baseMs: number): void {
    let cursor = baseMs;
    for (let i = idx; i < lines.length; i++) {
      const l = lines[i];
      l.start = cursor;
      l.end = cursor + (l.chars.length / CPS) * 1000;
      cursor = l.end + LINE_GAP;
    }
    at = cursor;
  }

  function finishLineAndAdvance(idx: number): void {
    if (destroyed || done || idx !== currentVoiceIdx) return;
    clearStepTimer();
    el.classList.remove('speaking');
    const cur = lines[idx];
    if (cur) {
      cur.revealed = true;
      show(cur, cur.chars.length, true);
    }
    const nextIdx = idx + 1;
    if (nextIdx >= lines.length) {
      revealAll();
      stopTick();
      return;
    }
    stepTimer = window.setTimeout(() => {
      if (destroyed || done) return;
      startVoiceLine(nextIdx);
    }, VOICE_LINE_GAP);
  }

  function startVoiceLine(idx: number): void {
    if (destroyed || done) return;
    const l = lines[idx];
    if (!l?.voiceId) {
      activeVoiceMode = false;
      schedulePlainFrom(idx, performance.now() - t0);
      return;
    }

    currentVoiceIdx = idx;
    let playing = false;
    activeLineEndFallback = Infinity;

    const started = voices.playId(l.voiceId, {
      onPlaying: (durationSec) => {
        if (destroyed || done || idx !== currentVoiceIdx) return;
        playing = true;
        clearStepTimer();
        el.classList.add('speaking');
        const ms = performance.now() - t0;
        const durMs = durationSec > 0 ? durationSec * 1000 : (l.chars.length / CPS) * 1000;
        if (!complete) {
          l.start = ms;
          // Допечатываем чуть раньше окончания речи диктора.
          l.end = ms + Math.max(900, durMs * 0.88);
        }
        activeLineEndFallback = ms + durMs + 1500;
      },
      onDone: () => {
        finishLineAndAdvance(idx);
      },
    });

    if (!started) {
      activeVoiceMode = false;
      voiceOwned = false;
      if (!complete) schedulePlainFrom(idx, performance.now() - t0);
      return;
    }

    voiceOwned = true;
    clearStepTimer();
    stepTimer = window.setTimeout(() => {
      if (destroyed || done || idx !== currentVoiceIdx || playing) return;
      // Файл не успел стартовать — продолжаем обычной печатью, не зависаем.
      activeVoiceMode = false;
      stopVoice();
      if (!complete) schedulePlainFrom(idx, performance.now() - t0);
    }, VOICE_LOAD_TIMEOUT);
  }

  function tick(): void {
    // Экран сменили (например, N) — таймер и голос больше не нужны.
    if (!el.isConnected && performance.now() - t0 > 100) {
      destroy();
      return;
    }
    const ms = performance.now() - t0;

    if (activeVoiceMode) {
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.revealed) continue;
        if (i < currentVoiceIdx) {
          l.revealed = true;
          show(l, l.chars.length, true);
        } else if (i === currentVoiceIdx && ms >= l.start) {
          const span = Math.max(1, l.end - l.start);
          const ratio = Math.max(0, Math.min(1, (ms - l.start) / span));
          const n = Math.floor(ratio * l.chars.length);
          show(l, n, n >= l.chars.length);
          if (n >= l.chars.length) l.revealed = true;
        }
      }
      if (currentVoiceIdx >= 0 && ms >= activeLineEndFallback) {
        finishLineAndAdvance(currentVoiceIdx);
      }
      return;
    }

    if (complete) return;
    for (const l of lines) {
      const n = Math.max(0, Math.min(l.chars.length, Math.floor(((ms - l.start) / 1000) * CPS)));
      show(l, n, ms >= l.end);
    }
    if (ms >= at - LINE_GAP) {
      revealAll();
      stopTick();
    }
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    clearStepTimer();
    stopTick();
    stopVoice();
  }

  function finish(): void {
    if (done) return;
    done = true;
    destroy();
    opts.onDone();
  }

  function skip(): void {
    if (done) return;
    if (!complete) {
      revealAll();
      if (!activeVoiceMode) stopTick();
    } else {
      finish();
    }
  }

  for (const l of lines) show(l, 0, false);

  if (voiceIds.length > 0) {
    activeVoiceMode = true;
    // Замораживаем обычный старт до ответа аудиосистемы.
    for (const l of lines) {
      l.start = Infinity;
      l.end = Infinity;
    }
    stepTimer = window.setTimeout(() => {
      if (!destroyed && !done) startVoiceLine(0);
    }, START_DELAY);
  }

  timer = window.setInterval(tick, 30);

  return { el, skip, destroy };
}
