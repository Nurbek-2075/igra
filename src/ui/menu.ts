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
      h('div', { class: 'buttons' }, start, cont, h('div', { class: 'row' }, sound, credits)),
      h('div', { class: 'letters', text: MENU.letters }),
    ),
  );

  const root = h('div', { class: 'menu' }, panel);
  // Фокус на главную кнопку: Enter сразу начинает (или продолжает).
  queueMicrotask(() => (canContinue ? cont : start).focus());
  return root;
}
