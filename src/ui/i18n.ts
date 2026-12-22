import { safeStore } from '../story/progress';
import type { Line } from '../story/texts';

export type Lang = 'kk' | 'ru';

const LANG_KEY = 'kh1465.lang';
const DEFAULT_LANG: Lang = 'kk';

const TITLE_BY_LANG: Record<Lang, string> = {
  kk: 'Ұлы Көш: 1465',
  ru: 'Великое Кочевье: 1465',
};

type Listener = (lang: Lang) => void;

const listeners = new Set<Listener>();
let store = safeStore(() => (typeof window !== 'undefined' ? window.sessionStorage : (() => { throw new Error('no window'); })()));
let current: Lang = detectInitialLang();

function isLang(value: string | null | undefined): value is Lang {
  return value === 'kk' || value === 'ru';
}

function detectInitialLang(): Lang {
  if (typeof window !== 'undefined' && window.location) {
    const param = new URLSearchParams(window.location.search).get('lang');
    if (isLang(param)) return param;
  }
  const saved = store.getItem(LANG_KEY);
  return isLang(saved) ? saved : DEFAULT_LANG;
}

function syncDocument(lang: Lang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dataset.lang = lang;
  document.title = TITLE_BY_LANG[lang];
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang, persist = true): void {
  const changed = current !== lang;
  current = lang;
  if (persist) store.setItem(LANG_KEY, lang);
  syncDocument(lang);
  if (changed) {
    for (const fn of [...listeners]) fn(lang);
  }
}

export function initLang(): Lang {
  current = detectInitialLang();
  syncDocument(current);
  return current;
}

/** Текст на текущем выбранном языке. */
export function t(line: Line): string {
  return current === 'ru' ? line.ru : line.kk;
}

/** Подписка на смену языка. Возвращает функцию отписки. */
export function onLangChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Переопределение хранилища для тестов. */
export function _setLangStoreForTest(next: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }, initial?: Lang): void {
  store = next;
  current = initial ?? detectInitialLang();
}
