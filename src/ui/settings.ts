import { MENU, SETTINGS } from '../story/texts';
import { h } from './dom';
import { getLang, onLangChange, setLang, t, type Lang } from './i18n';
import { isMuted, setMuted } from './menu';
import './settings.css';

const ICON_SOUND_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/></svg>';

const ICON_SOUND_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';

let titleSeq = 0;

export interface SettingsOptions {
  onMuteChange?(muted: boolean): void;
}

export function openSettings(parent: HTMLElement, opts: SettingsOptions = {}): () => void {
  const prevFocus =
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  const titleId = `st-title-${++titleSeq}`;
  const titleEl = h('h2', { id: titleId, class: 'st-title', text: t(SETTINGS.title) });

  const soundLabelEl = h('span', { class: 'st-label', text: t(SETTINGS.sound) });
  const soundIconEl = h('span', { class: 'st-sound-icon' });
  const soundTextEl = h('span', { class: 'st-sound-text' });

  const syncSound = () => {
    const muted = isMuted();
    soundIconEl.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    soundTextEl.textContent = t(muted ? MENU.soundOff : MENU.soundOn);
    soundBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    soundBtn.classList.toggle('is-muted', muted);
  };

  const soundBtn = h(
    'button',
    {
      class: 'st-sound-btn',
      type: 'button',
      on: {
        click: () => {
          const next = !isMuted();
          setMuted(next);
          syncSound();
          opts.onMuteChange?.(next);
        },
      },
    },
    soundIconEl,
    soundTextEl,
  );
  syncSound();

  const langLabelEl = h('span', { class: 'st-label', text: t(SETTINGS.language) });
  const langButtons: Array<{ lang: Lang; btn: HTMLButtonElement }> = [];
  const makeLangBtn = (lang: Lang, label: string) => {
    const btn = h('button', {
      class: 'st-lang-btn',
      type: 'button',
      text: label,
      on: {
        click: () => {
          setLang(lang);
        },
      },
    });
    langButtons.push({ lang, btn });
    return btn;
  };
  const syncLang = () => {
    const cur = getLang();
    for (const item of langButtons) {
      const active = item.lang === cur;
      item.btn.classList.toggle('active', active);
      item.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };
  const langGroup = h(
    'div',
    { class: 'st-lang', role: 'group', 'aria-label': t(SETTINGS.language) },
    makeLangBtn('kk', 'ҚАЗ'),
    h('span', { class: 'st-lang-sep', 'aria-hidden': 'true', text: '|' }),
    makeLangBtn('ru', 'РУС'),
  );
  syncLang();

  const controlsTitleEl = h('h3', { class: 'st-controls-title', text: t(SETTINGS.controlsTitle) });
  const moveEl = h('li', { class: 'st-control-item', text: t(SETTINGS.controlsMove) });
  const selectEl = h('li', { class: 'st-control-item', text: t(SETTINGS.controlsSelect) });
  const cameraEl = h('li', { class: 'st-control-item', text: t(SETTINGS.controlsCamera) });
  const pauseEl = h('li', { class: 'st-control-item', text: t(SETTINGS.controlsPause) });
  const controlsList = h('ul', { class: 'st-controls-list' }, moveEl, selectEl, cameraEl, pauseEl);

  const closeBtn = h('button', {
    class: 'st-close-btn',
    type: 'button',
    text: t(SETTINGS.close),
    on: {
      click: () => close(),
    },
  });

  const panel = h(
    'div',
    {
      class: 'st-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
    },
    h('div', { class: 'st-header' }, titleEl),
    h('div', { class: 'st-row' }, soundLabelEl, soundBtn),
    h('div', { class: 'st-row' }, langLabelEl, langGroup),
    h('div', { class: 'st-controls' }, controlsTitleEl, controlsList),
    h('div', { class: 'st-footer' }, closeBtn),
  );

  const backdrop = h(
    'div',
    {
      class: 'st-backdrop',
      role: 'presentation',
      on: {
        click: (e) => {
          if (e.target === backdrop) close();
        },
      },
    },
    panel,
  );

  let closed = false;

  const refreshLabels = () => {
    titleEl.textContent = t(SETTINGS.title);
    soundLabelEl.textContent = t(SETTINGS.sound);
    syncSound();
    langLabelEl.textContent = t(SETTINGS.language);
    langGroup.setAttribute('aria-label', t(SETTINGS.language));
    syncLang();
    controlsTitleEl.textContent = t(SETTINGS.controlsTitle);
    moveEl.textContent = t(SETTINGS.controlsMove);
    selectEl.textContent = t(SETTINGS.controlsSelect);
    cameraEl.textContent = t(SETTINGS.controlsCamera);
    pauseEl.textContent = t(SETTINGS.controlsPause);
    closeBtn.textContent = t(SETTINGS.close);
  };

  const offLang = onLangChange(() => {
    queueMicrotask(() => {
      if (closed) return;
      if (!backdrop.isConnected) {
        cleanup();
        return;
      }
      refreshLabels();
    });
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
    if (!backdrop.isConnected) {
      cleanup();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    offLang();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown, true);
    }
  };

  const close = () => {
    if (closed) return;
    cleanup();
    backdrop.remove();
    if (prevFocus && prevFocus.isConnected) {
      prevFocus.focus({ preventScroll: true });
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown, true);
  }

  parent.append(backdrop);
  queueMicrotask(() => {
    if (!closed && backdrop.isConnected) soundBtn.focus({ preventScroll: true });
  });

  return close;
}
