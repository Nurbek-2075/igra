import type { Line } from '../story/texts';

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

/** Строка на двух языках: казахский крупно, русский под ним. */
export function line(t: Line, tag: 'span' | 'div' = 'span'): HTMLElement {
  return h(tag, {}, h('span', { class: 'kk', text: t.kk }), ' ', h('span', { class: 'ru', text: t.ru }));
}

export function button(t: Line, onClick: () => void, cls = 'btn'): HTMLButtonElement {
  return h(
    'button',
    { class: cls, type: 'button', on: { click: () => onClick() } },
    h('span', { class: 'kk', text: t.kk }),
    h('span', { class: 'ru', text: t.ru }),
  );
}
