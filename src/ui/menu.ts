import { safeStore } from '../story/progress';
import { FINALE, MENU } from '../story/texts';
import { createLangToggle, h } from './dom';
import { createGraphicsButton } from './graphics';
import { t } from './i18n';
import { band } from './ornament';
import './menu.css';

const MUTE_KEY = 'kh1465.muted';
const muteStore = safeStore(() => window.localStorage);

const ICON_SOUND_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/></svg>';

const ICON_SOUND_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';

/** Детерминированные параметры 10 золотых пылинок степи (только CSS-анимация). */
const EMBERS: readonly { left: number; top: number; size: number; dur: number; delay: number }[] = [
  { left: 18, top: 68, size: 3, dur: 11, delay: 0.4 },
  { left: 29, top: 82, size: 2.5, dur: 14, delay: 2.1 },
  { left: 41, top: 62, size: 3.5, dur: 12, delay: 5.0 },
  { left: 52, top: 76, size: 2, dur: 10, delay: 1.3 },
  { left: 60, top: 55, size: 3, dur: 15, delay: 3.8 },
  { left: 72, top: 69, size: 2.5, dur: 13, delay: 6.2 },
  { left: 83, top: 48, size: 3.5, dur: 16, delay: 0.9 },
  { left: 36, top: 90, size: 2, dur: 12, delay: 7.4 },
  { left: 66, top: 86, size: 3, dur: 11, delay: 4.5 },
  { left: 90, top: 64, size: 2.5, dur: 14, delay: 2.8 },
];

export function isMuted(): boolean {
  return muteStore.getItem(MUTE_KEY) === '1';
}

function setMuted(muted: boolean): void {
  muteStore.setItem(MUTE_KEY, muted ? '1' : '0');
}

function assetUrl(rel: string): string {
  const raw = (import.meta.env?.BASE_URL ?? '/').trim() || '/';
  const base = raw.endsWith('/') ? raw : `${raw}/`;
  return `${base}${rel.replace(/^\/+/, '')}`;
}

export interface MenuActions {
  start(): void;
  continueGame(): void;
  credits(): void;
  onMuteChange?(muted: boolean): void;
}

function makeAction(label: string, onClick: () => void, kind: 'primary' | 'secondary', disabled = false): HTMLButtonElement {
  return h(
    'button',
    {
      class: `mm-action ${kind}`,
      type: 'button',
      disabled,
      on: { click: () => onClick() },
    },
    h('span', { class: 'mm-diamond', 'aria-hidden': 'true' }),
    h('span', { class: 'mm-label', text: label }),
  );
}

export function createMenu(canContinue: boolean, actions: MenuActions): HTMLElement {
  const mutedNow = isMuted();
  const soundIcon = h('span', { class: 'mm-sound-icon' });
  soundIcon.innerHTML = mutedNow ? ICON_SOUND_OFF : ICON_SOUND_ON;
  const soundText = h('span', { class: 'mm-sound-text', text: t(mutedNow ? MENU.soundOff : MENU.soundOn) });
  const soundBtn = h(
    'button',
    {
      class: 'mm-icon-btn',
      type: 'button',
      'aria-pressed': mutedNow ? 'true' : 'false',
      title: t(mutedNow ? MENU.soundOff : MENU.soundOn),
      on: {
        click: () => {
          const next = !isMuted();
          setMuted(next);
          const label = t(next ? MENU.soundOff : MENU.soundOn);
          soundIcon.innerHTML = next ? ICON_SOUND_OFF : ICON_SOUND_ON;
          soundText.textContent = label;
          soundBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
          soundBtn.setAttribute('title', label);
          actions.onMuteChange?.(next);
        },
      },
    },
    soundIcon,
    soundText,
  );

  const startBtn = makeAction(t(MENU.start), actions.start, 'primary');
  const contBtn = makeAction(t(MENU.continue), actions.continueGame, 'secondary', !canContinue);
  const creditsBtn = h('button', { class: 'mm-link', type: 'button', text: t(FINALE.credits), on: { click: () => actions.credits() } });

  const bg = h('img', {
    class: 'mm-bg',
    src: assetUrl('images/menu-bg.jpg'),
    alt: '',
    decoding: 'async',
  });

  const embers = h(
    'div',
    { class: 'mm-embers', 'aria-hidden': 'true' },
    ...EMBERS.map((e) => {
      const dot = h('span', { class: 'mm-ember' });
      dot.style.cssText = `left:${e.left}%;top:${e.top}%;width:${e.size}px;height:${e.size}px;animation-duration:${e.dur}s;animation-delay:${e.delay}s;`;
      return dot;
    }),
  );

  const ornament = h('div', { class: 'mm-ornament', 'aria-hidden': 'true' }, band());

  const navItems = [startBtn, contBtn].filter((b) => !b.disabled);
  const nav = h('nav', { class: 'mm-nav', 'aria-label': t(MENU.title) }, startBtn, contBtn);
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const idx = navItems.indexOf(document.activeElement as HTMLButtonElement);
    if (idx === -1 || navItems.length < 2) return;
    e.preventDefault();
    const next = (idx + (e.key === 'ArrowDown' ? 1 : -1) + navItems.length) % navItems.length;
    navItems[next].focus();
  });

  const emblem = h('img', {
    class: 'mm-emblem',
    src: assetUrl('images/logo-emblem.svg'),
    alt: '',
    decoding: 'async',
  });

  const content = h(
    'main',
    { class: 'mm-content' },
    h(
      'div',
      { class: 'mm-lockup' },
      emblem,
      h(
        'div',
        { class: 'mm-brand' },
        h('div', { class: 'mm-eyebrow', text: t(MENU.subtitle) }),
        h('h1', { class: 'mm-title', text: t(MENU.name) }),
        h(
          'div',
          { class: 'mm-year-row' },
          h('span', { class: 'mm-year', text: '1465' }),
          h('span', { class: 'mm-year-rule', 'aria-hidden': 'true' }),
        ),
      ),
    ),
    ornament,
    h('p', { class: 'mm-slogan', text: t(MENU.slogan) }),
    h('div', { class: 'mm-meta', text: t(MENU.meta) }),
    nav,
  );

  const topbar = h('header', { class: 'mm-topbar' }, soundBtn, createGraphicsButton('mm-icon-btn mm-gfx'), createLangToggle('lang-toggle mm-lang'));
  const footer = h(
    'footer',
    { class: 'mm-footer' },
    h('span', { class: 'mm-stamp', text: t(MENU.controls) }),
    creditsBtn,
  );

  const root = h(
    'div',
    { class: 'mm' },
    h('div', { class: 'mm-bg-wrap', 'aria-hidden': 'true' }, bg),
    h('div', { class: 'mm-scrim', 'aria-hidden': 'true' }),
    h('div', { class: 'mm-grain', 'aria-hidden': 'true' }),
    embers,
    topbar,
    content,
    footer,
  );

  // Фокус на главную кнопку: Enter сразу начинает (или продолжает).
  queueMicrotask(() => (canContinue ? contBtn : startBtn).focus());
  return root;
}
