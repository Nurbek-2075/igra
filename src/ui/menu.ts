import { GRAPHICS_EVENT, GRAPHICS_KEY, type GraphicsPreset } from '../core/types';
import { FINALE, MENU } from '../story/texts';
import { button, h } from './dom';
import { band, decoratePanel } from './ornament';

const MUTE_KEY = 'kh1465.muted';

export function isMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* без сохранения */
  }
}

const PRESETS: GraphicsPreset[] = ['auto', 'low', 'medium', 'high', 'ultra'];
const PRESET_TEXT = {
  auto: MENU.graphicsAuto,
  low: MENU.graphicsLow,
  medium: MENU.graphicsMedium,
  high: MENU.graphicsHigh,
  ultra: MENU.graphicsUltra,
} as const;

function readGraphics(): GraphicsPreset {
  try {
    const v = localStorage.getItem(GRAPHICS_KEY) as GraphicsPreset | null;
    return v && PRESETS.includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** Сохраняет выбор и сообщает миру (src/world слушает GRAPHICS_EVENT). */
function setGraphics(preset: GraphicsPreset): void {
  try {
    localStorage.setItem(GRAPHICS_KEY, preset);
  } catch {
    /* без сохранения */
  }
  window.dispatchEvent(new CustomEvent(GRAPHICS_EVENT, { detail: preset }));
}

export interface MenuActions {
  start(): void;
  continueGame(): void;
  credits(): void;
  onMuteChange?(muted: boolean): void;
}

export function createMenu(canContinue: boolean, actions: MenuActions): HTMLElement {
  const sound = button(isMuted() ? MENU.soundOff : MENU.soundOn, () => {
    const muted = !isMuted();
    setMuted(muted);
    const t = muted ? MENU.soundOff : MENU.soundOn;
    sound.querySelector('.kk')!.textContent = t.kk;
    sound.querySelector('.ru')!.textContent = t.ru;
    actions.onMuteChange?.(muted);
  }, 'btn small');

  // Графика: авто → низкая → средняя → высокая → ультра → авто.
  let current = readGraphics();
  const graphics = button(PRESET_TEXT[current], () => {
    const next = PRESETS[(PRESETS.indexOf(current) + 1) % PRESETS.length];
    current = next;
    setGraphics(next);
    graphics.querySelector('.kk')!.textContent = PRESET_TEXT[next].kk;
    graphics.querySelector('.ru')!.textContent = PRESET_TEXT[next].ru;
  }, 'btn small');

  const cont = button(MENU.continue, actions.continueGame);
  cont.disabled = !canContinue;

  const start = button(MENU.start, actions.start);
  const credits = button(FINALE.credits, actions.credits, 'btn small');

  const panel = decoratePanel(
    h(
      'div',
      {},
      h('div', { class: 'year', text: '1465' }),
      h(
        'div',
        { class: 'title' },
        h('span', { class: 'kk', text: 'Қазақ хандығы' }),
        h('span', { class: 'ru', text: MENU.title.ru }),
      ),
      band(),
      h(
        'div',
        { class: 'slogan' },
        h('span', { class: 'kk', text: MENU.slogan.kk }),
        h('span', { class: 'ru', text: MENU.slogan.ru }),
      ),
      h('div', { class: 'buttons' }, start, cont, h('div', { class: 'row' }, sound, graphics, credits)),
      h('div', { class: 'letters', text: MENU.letters }),
    ),
  );

  const root = h('div', { class: 'menu' }, panel);
  // Фокус на главную кнопку: Enter сразу начинает (или продолжает).
  queueMicrotask(() => (canContinue ? cont : start).focus());
  return root;
}
