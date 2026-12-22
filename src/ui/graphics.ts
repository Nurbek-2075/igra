import { GRAPHICS_EVENT, GRAPHICS_KEY, type GraphicsPreset } from '../core/types';
import { MENU } from '../story/texts';
import { h } from './dom';
import { t } from './i18n';

/**
 * Настройка графики: авто → низкая → средняя → высокая → ультра.
 * Выбор хранится в localStorage, мир (src/world) слушает GRAPHICS_EVENT и меняет качество сразу.
 * Кнопка стоит в меню и в панели боя, клавиша G работает в любой сцене.
 */
const PRESETS: GraphicsPreset[] = ['auto', 'low', 'medium', 'high', 'ultra'];
const TEXT = {
  auto: MENU.graphicsAuto,
  low: MENU.graphicsLow,
  medium: MENU.graphicsMedium,
  high: MENU.graphicsHigh,
  ultra: MENU.graphicsUltra,
} as const;

let current: GraphicsPreset = (() => {
  try {
    const v = localStorage.getItem(GRAPHICS_KEY) as GraphicsPreset | null;
    return v && PRESETS.includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
})();

const buttons = new Set<HTMLElement>();

export function graphicsLabel(): string {
  return t(TEXT[current]);
}

export function nextGraphics(): GraphicsPreset {
  current = PRESETS[(PRESETS.indexOf(current) + 1) % PRESETS.length];
  try {
    localStorage.setItem(GRAPHICS_KEY, current);
  } catch {
    /* без сохранения */
  }
  window.dispatchEvent(new CustomEvent(GRAPHICS_EVENT, { detail: current }));
  for (const b of buttons) if (b.isConnected) b.querySelector('.gfx-label')!.textContent = graphicsLabel();
  else buttons.delete(b);
  return current;
}

/** Кнопка графики. className — стиль места, куда её ставят (меню или панель боя). */
export function createGraphicsButton(className: string): HTMLButtonElement {
  const btn = h(
    'button',
    {
      class: className,
      type: 'button',
      title: 'G',
      on: { click: () => { nextGraphics(); btn.blur(); } },
    },
    h('span', { class: 'gfx-label kk', text: graphicsLabel() }),
  );
  buttons.add(btn);
  return btn;
}

/** Короткая подсказка в углу экрана после нажатия G. */
let toast: HTMLElement | null = null;
let toastTimer = 0;
function showToast(): void {
  if (!toast) {
    toast = h('div', { class: 'gfx-toast' });
    toast.style.cssText =
      'position:fixed;right:18px;bottom:18px;z-index:60;padding:8px 14px;border:1px solid rgba(232,199,122,.6);' +
      'background:rgba(14,11,8,.82);color:#ebd08f;font:600 15px var(--serif, serif);border-radius:3px;' +
      'pointer-events:none;transition:opacity .3s;';
    document.body.appendChild(toast);
  }
  toast.textContent = `${graphicsLabel()}  ·  G`;
  toast.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { if (toast) toast.style.opacity = '0'; }, 1400);
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyG' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    nextGraphics();
    showToast();
  });
}
