import type { Line } from '../story/texts';
import { getLang, setLang, t, type Lang } from './i18n';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>> } & Record<
    string,
    unknown
  > = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v as object)) el.addEventListener(ev, fn as EventListener);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** Строка на активном языке. Использует класс .kk для единого основного оформления. */
export function line(item: Line, tag: 'span' | 'div' = 'span'): HTMLElement {
  return h(tag, {}, h('span', { class: 'kk', text: t(item) }));
}

export function button(item: Line, onClick: () => void, cls = 'btn'): HTMLButtonElement {
  return h(
    'button',
    { class: cls, type: 'button', on: { click: () => onClick() } },
    h('span', { class: 'kk', text: t(item) }),
  );
}

/** Компактный переключатель языка ҚАЗ | РУС. */
export function createLangToggle(cls = 'lang-toggle'): HTMLElement {
  const active = getLang();
  const make = (lang: Lang, label: string) =>
    h('button', {
      class: `lang-btn${active === lang ? ' active' : ''}`,
      type: 'button',
      'aria-pressed': active === lang ? 'true' : 'false',
      text: label,
      on: {
        click: (e) => {
          e.stopPropagation();
          setLang(lang);
        },
      },
    });
  return h('div', { class: cls, role: 'group', 'aria-label': 'Language' }, make('kk', 'ҚАЗ'), make('ru', 'РУС'));
}
