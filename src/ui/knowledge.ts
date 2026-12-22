// И5 «Знания в повозках»: карточки перед 1.2, метки над повозками в бою, экран итогов после 1.2.
import { on } from '../core/events';
import type { BattleApi, Knowledge, Progress } from '../core/types';
import { cartHealthFraction, knowledgeRows, LossBanners } from '../story/knowledge';
import { ALL_KNOWLEDGE } from '../story/progress';
import { FINALE, FLOW, KNOWLEDGE_LOST, KNOWLEDGE_NAME, KNOWLEDGE_UI, MASTER } from '../story/texts';
import { button, h, line } from './dom';
import { KNOWLEDGE_ICON } from './finale';
import { decoratePanel } from './ornament';
import './knowledge.css';

export type ToScreen = (x: number, z: number) => { x: number; y: number; visible: boolean };

function icon(k: Knowledge, cls: string): HTMLElement {
  const el = h('div', { class: cls, 'aria-hidden': 'true' });
  el.innerHTML = KNOWLEDGE_ICON[k];
  return el;
}

/** «Күй · Кюй»; если по-русски так же (Шежіре) — одно слово. */
function nameOf(k: Knowledge): string {
  const n = KNOWLEDGE_NAME[k];
  return n.kk === n.ru ? n.kk : `${n.kk} · ${n.ru}`;
}

/** Карточки «кто едет в повозках» перед боем 1.2. */
export function createKnowledgeCards(onDone: () => void): { el: HTMLElement; skip(): void } {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    onDone();
  };
  const cards = ALL_KNOWLEDGE.map((k, i) => {
    const m = MASTER[k];
    const card = h(
      'div',
      { class: 'kn-card' },
      icon(k, 'kn-icon'),
      h('div', { class: 'kn-name', text: nameOf(k) }),
      h('div', { class: 'kn-who' }, line(m.who, 'div')),
      h('div', { class: 'kn-about' }, h('p', { class: 'kk', text: m.about.kk }), h('p', { class: 'ru', text: m.about.ru })),
      h('div', { class: 'kn-bonus' }, line(m.bonus, 'div')),
    );
    card.style.animationDelay = `${0.25 + i * 0.7}s`;
    return card;
  });
  const hint = h('div', { class: 'kn-hint' }, line(KNOWLEDGE_UI.cardsHint, 'div'));
  const go = button(KNOWLEDGE_UI.cardsGo, finish);
  const tail = h('div', { class: 'kn-tail' }, hint, go);
  tail.style.animationDelay = `${0.25 + cards.length * 0.7}s`;
  const panel = decoratePanel(
    h('div', {}, h('div', { class: 'kn-title' }, line(KNOWLEDGE_UI.cardsTitle, 'div')), h('div', { class: 'kn-cards' }, ...cards), tail),
  );
  return { el: h('div', { class: 'screen kn-screen' }, panel), skip: finish };
}

export interface CartMarkers {
  el: HTMLElement;
  update(dt: number): void;
  destroy(): void;
}

interface Marker {
  el: HTMLElement;
  fill: HTMLElement;
  shown: boolean;
  status: string;
  frac: number;
}

/** В бою: значок и здоровье над повозками + крупная надпись о потере знания. */
export function createCartMarkers(battle: BattleApi, toScreen: ToScreen): CartMarkers {
  const root = h('div', { class: 'cart-markers' });
  const markers = new Map<number, Marker>();
  const banners = new LossBanners();
  const bannerKk = h('div', { class: 'kk' });
  const bannerRu = h('div', { class: 'ru' });
  const banner = h('div', { class: 'kn-loss', role: 'status', 'aria-live': 'assertive' }, bannerKk, bannerRu);
  root.append(banner);

  const showBanner = () => {
    const k = banners.current;
    if (!k) {
      banner.classList.remove('show');
      return;
    }
    bannerKk.textContent = KNOWLEDGE_LOST[k].kk;
    bannerRu.textContent = KNOWLEDGE_LOST[k].ru;
    // Перезапуск анимации появления.
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
  };

  const off = on('cartLost', (e) => {
    const cart = battle.carts().find((c) => c.id === e.cartId);
    if (!cart) return;
    const wasIdle = banners.current === null;
    if (banners.push(cart.carries) && wasIdle) showBanner();
  });

  const marker = (id: number, k: Knowledge): Marker => {
    let m = markers.get(id);
    if (m) return m;
    const fill = h('div', { class: 'cart-hp-fill' });
    const el = h(
      'div',
      { class: 'cart-marker', title: `${MASTER[k].who.kk} — ${KNOWLEDGE_NAME[k].ru}` },
      icon(k, 'cart-icon'),
      h('div', { class: 'cart-hp' }, fill),
    );
    root.append(el);
    m = { el, fill, shown: true, status: '', frac: -1 };
    markers.set(id, m);
    return m;
  };

  return {
    el: root,
    update(dt) {
      if (banners.update(dt)) showBanner();
      const w = window.innerWidth;
      const hgt = window.innerHeight;
      for (const cart of battle.carts()) {
        const m = marker(cart.id, cart.carries);
        const p = toScreen(cart.x, cart.z);
        const shown = p.visible && p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < hgt + 40;
        if (shown !== m.shown) {
          m.shown = shown;
          m.el.style.display = shown ? '' : 'none';
        }
        if (!shown) continue;
        m.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        if (cart.status !== m.status) {
          m.el.classList.toggle('lost', cart.status === 'lost');
          m.el.classList.toggle('saved', cart.status === 'saved');
          m.status = cart.status;
        }
        const frac = cartHealthFraction(cart);
        if (Math.abs(frac - m.frac) > 0.002) {
          m.frac = frac;
          m.fill.style.transform = `scaleX(${frac.toFixed(3)})`;
          m.el.classList.toggle('low', frac < 0.35);
        }
      }
    },
    destroy() {
      off();
      root.remove();
      markers.clear();
    },
  };
}

/** После 1.2: что сохранили и что утрачено навсегда. */
export function createKnowledgeResult(progress: Progress, onNext: () => void): HTMLElement {
  const rows = knowledgeRows(progress).map(({ knowledge: k, saved }, i) => {
    const card = saved
      ? h(
          'div',
          { class: 'kn-result saved' },
          icon(k, 'kn-icon'),
          h('div', { class: 'kn-name', text: nameOf(k) }),
          h('div', { class: 'kn-status' }, line(KNOWLEDGE_UI.saved, 'div')),
          h('div', { class: 'kn-who' }, line(MASTER[k].who, 'div')),
        )
      : h(
          'div',
          { class: 'kn-result lost' },
          icon(k, 'kn-icon'),
          h('div', { class: 'kn-name', text: nameOf(k) }),
          h('div', { class: 'kn-status' }, line(KNOWLEDGE_UI.lost, 'div')),
          h('div', { class: 'kn-who' }, line(KNOWLEDGE_LOST[k], 'div')),
        );
    card.style.animationDelay = `${0.2 + i * 0.35}s`;
    return card;
  });
  const people = h(
    'div',
    { class: 'kn-people' },
    h('div', { class: 'kn-people-num', text: progress.peopleSaved.toLocaleString('ru-RU') }),
    line(FINALE.people, 'div'),
  );
  const panel = decoratePanel(
    h(
      'div',
      {},
      h('div', { class: 'kn-title' }, line(KNOWLEDGE_UI.resultTitle, 'div')),
      h('div', { class: 'kn-cards' }, ...rows),
      people,
      button(FLOW.next, onNext),
    ),
  );
  return h('div', { class: 'screen kn-screen' }, panel);
}
