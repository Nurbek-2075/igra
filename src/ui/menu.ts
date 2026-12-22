import { safeStore } from '../story/progress';
import { FINALE, MENU } from '../story/texts';
import { MENU_BG_URL, MENU_VIDEO_URL } from './art';
import { h } from './dom';
import { getLang, setLang, t, type Lang } from './i18n';
import { openSettings } from './settings';
import './menu.css';

export type MenuItemId = 'continue' | 'newGame' | 'tutorial' | 'settings' | 'credits';

const MUTE_KEY = 'kh1465.muted';
const muteStore = safeStore(() =>
  typeof window !== 'undefined'
    ? window.localStorage
    : (() => {
        throw new Error('no window');
      })(),
);

export function isMuted(): boolean {
  return muteStore.getItem(MUTE_KEY) === '1';
}

export function setMuted(muted: boolean): void {
  muteStore.setItem(MUTE_KEY, muted ? '1' : '0');
}

export function buildMenuItems(canContinue: boolean): MenuItemId[] {
  return canContinue
    ? ['continue', 'newGame', 'tutorial', 'settings', 'credits']
    : ['newGame', 'tutorial', 'settings', 'credits'];
}

export interface MenuActions {
  start(): void;
  continueGame(): void;
  tutorial(): void;
  credits(): void;
  onMuteChange?(muted: boolean): void;
}

type AudioContextCtor = new () => AudioContext;

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getAudioContext(allowResume: boolean): AudioContext | null {
  if (isMuted() || typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const win = window as Window & { webkitAudioContext?: AudioContextCtor };
      const Ctor = typeof AudioContext !== 'undefined' ? AudioContext : win.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      if (!allowResume) return null;
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.08);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/** Quiet tactile brush/wood tick via Web Audio. Fails silently when unavailable or muted. */
function playUiTick(kind: 'hover' | 'click'): void {
  const ctx = getAudioContext(kind === 'click');
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    if (kind === 'hover') {
      const src = ctx.createBufferSource();
      src.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(780, now);
      filter.Q.setValueAtTime(0.9, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.028, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.06);
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(98, now + 0.055);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // Silent fallback in headless or restricted environments.
  }
}

function createMenuLangSwitcher(): HTMLElement {
  const active = getLang();
  const make = (lang: Lang, label: string) =>
    h('button', {
      class: `mm-lang-btn${active === lang ? ' active' : ''}`,
      type: 'button',
      'aria-pressed': active === lang ? 'true' : 'false',
      text: label,
      on: {
        click: (e) => {
          e.stopPropagation();
          playUiTick('click');
          setLang(lang);
        },
      },
    });
  return h(
    'div',
    { class: 'mm-lang', role: 'group', 'aria-label': 'Language' },
    make('kk', 'ҚАЗ'),
    h('span', { class: 'mm-lang-sep', 'aria-hidden': 'true', text: '/' }),
    make('ru', 'РУС'),
  );
}

function createBackground(): HTMLElement {
  const bg = h('img', {
    class: 'mm-bg',
    src: MENU_BG_URL,
    alt: '',
    decoding: 'async',
  });
  const wrap = h('div', { class: 'mm-bg-wrap', 'aria-hidden': 'true' }, bg);

  if (MENU_VIDEO_URL) {
    const video = h('video', {
      class: 'mm-video',
      src: MENU_VIDEO_URL,
      poster: MENU_BG_URL,
      autoplay: true,
      muted: true,
      loop: true,
      playsinline: true,
      preload: 'auto',
    });
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.playsInline = true;

    const showVideo = () => video.classList.add('is-ready');
    const hideVideo = () => {
      video.classList.remove('is-ready');
      video.style.display = 'none';
      video.remove();
    };
    video.addEventListener('loadeddata', showVideo, { once: true });
    video.addEventListener('canplay', showVideo, { once: true });
    video.addEventListener('error', hideVideo, { once: true });

    wrap.append(video);
  }

  return wrap;
}

export function createMenu(canContinue: boolean, actions: MenuActions): HTMLElement {
  const root = h('div', { class: 'mm' });
  const itemIds = buildMenuItems(canContinue);

  const labelById: Record<MenuItemId, string> = {
    continue: t(MENU.continue),
    newGame: t(MENU.newGame),
    tutorial: t(MENU.tutorial),
    settings: t(MENU.settings),
    credits: t(FINALE.credits),
  };

  const actionById: Record<MenuItemId, () => void> = {
    continue: () => actions.continueGame(),
    newGame: () => actions.start(),
    tutorial: () => actions.tutorial(),
    settings: () => {
      openSettings(root, { onMuteChange: actions.onMuteChange });
    },
    credits: () => actions.credits(),
  };

  let activeIdx = 0;
  let suppressNextFocusTick = true;
  const buttons: HTMLButtonElement[] = [];

  const setActive = (idx: number, withSound = false) => {
    if (idx === activeIdx && !withSound) return;
    const changed = idx !== activeIdx;
    activeIdx = idx;
    buttons.forEach((btn, i) => btn.classList.toggle('is-active', i === idx));
    if (withSound && changed) playUiTick('hover');
  };

  const nav = h('nav', { class: 'mm-nav', 'aria-label': t(MENU.title) });

  itemIds.forEach((id, idx) => {
    const btn = h(
      'button',
      {
        class: `mm-item${idx === 0 ? ' is-active' : ''}`,
        type: 'button',
        'data-item': id,
        on: {
          pointerenter: () => {
            setActive(idx, true);
          },
          focus: () => {
            if (suppressNextFocusTick) {
              suppressNextFocusTick = false;
              setActive(idx, false);
              return;
            }
            setActive(idx, true);
          },
          click: () => {
            playUiTick('click');
            actionById[id]();
          },
        },
      },
      h('span', { class: 'mm-item-label', text: labelById[id] }),
    );
    buttons.push(btn);
    nav.append(btn);
  });

  nav.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (buttons.length < 2) return;
      e.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const base = current === -1 ? activeIdx : current;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const next = (base + delta + buttons.length) % buttons.length;
      buttons[next].focus();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const target = document.activeElement as HTMLButtonElement | null;
      if (target && !buttons.includes(target) && buttons[activeIdx]) {
        e.preventDefault();
        buttons[activeIdx].click();
      }
    }
  });

  const content = h(
    'main',
    { class: 'mm-content' },
    h('h1', { class: 'mm-title', text: t(MENU.name) }),
    h('div', { class: 'mm-year', text: '1465' }),
    nav,
  );

  const footer = h('footer', { class: 'mm-footer' }, createMenuLangSwitcher());

  root.append(
    createBackground(),
    h('div', { class: 'mm-scrim', 'aria-hidden': 'true' }),
    h('div', { class: 'mm-grain', 'aria-hidden': 'true' }),
    content,
    footer,
  );

  queueMicrotask(() => {
    if (root.isConnected && buttons[0]) {
      buttons[0].focus({ preventScroll: true });
    } else {
      suppressNextFocusTick = false;
    }
  });

  return root;
}
