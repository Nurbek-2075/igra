import type { Knowledge, Progress } from '../core/types';
import { ALL_KNOWLEDGE } from '../story/progress';
import { CREDITS, FINALE, KNOWLEDGE_LOST, KNOWLEDGE_NAME, MASTER } from '../story/texts';
import { button, h, line } from './dom';
import { getLang, t } from './i18n';
import { ABILITY_ICON } from './icons';
import { band, decoratePanel } from './ornament';
import './finale.css';

export interface FinaleOptions {
  progress: Progress;
  onPlayAgain(): void;
  onCredits(): void;
}

const glyph = (inner: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

/** Значки знаний: домбыра (күй), свиток-родословная (шежіре), молот и наковальня (қолөнер). */
export const KNOWLEDGE_ICON: Record<Knowledge, string> = {
  kui: ABILITY_ICON.kui,
  shezhire: glyph(
    '<path d="M16 5 V12"/><path d="M16 12 L9 19"/><path d="M16 12 L23 19"/><path d="M16 12 V19"/>' +
      '<circle cx="16" cy="4.5" r="2.4" fill="currentColor"/><circle cx="9" cy="21.5" r="2.2"/><circle cx="16" cy="21.5" r="2.2"/><circle cx="23" cy="21.5" r="2.2"/>' +
      '<path d="M9 24 V28"/><path d="M23 24 V28"/>',
  ),
  craft: glyph(
    '<path d="M6 22 H26 L23 26 H9 Z" fill="currentColor" fill-opacity="0.25"/><path d="M12 26 V29 H20 V26"/>' +
      '<path d="M10 17 L21 6"/><path d="M18 3 L24 9 L21 12 L15 6 Z" fill="currentColor" fill-opacity="0.35"/>',
  ),
};

export interface FinalePlace {
  knowledge: Knowledge;
  saved: boolean;
}

export interface FinaleSummary {
  people: number;
  savedCount: number;
  total: number;
  places: FinalePlace[];
}

/** Итоги без DOM: число людей и по одному месту на каждое знание (в порядке ALL_KNOWLEDGE). */
export function summarize(progress: Pick<Progress, 'saved' | 'peopleSaved'>): FinaleSummary {
  const saved = new Set(progress.saved ?? []);
  const places = ALL_KNOWLEDGE.map((knowledge) => ({ knowledge, saved: saved.has(knowledge) }));
  const raw = Number(progress.peopleSaved);
  return {
    people: Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0,
    savedCount: places.filter((p) => p.saved).length,
    total: places.length,
    places,
  };
}

/** Число с пробелом между тысячами: 2 100. */
export function formatPeople(n: number): string {
  return String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

/** Силуэты детей у ног мастера: разного роста, сидят и стоят. */
function childrenSvg(): SVGSVGElement {
  const kids = [
    { x: 9, s: 0.8 },
    { x: 26, s: 1 },
    { x: 43, s: 0.72 },
    { x: 60, s: 0.9 },
  ];
  let inner = '';
  for (const { x, s } of kids) {
    const base = 41;
    const top = base - 32 * s;
    const r = 4 * s;
    const neck = top + 2 * r + 1;
    const w = 6.5 * s;
    // Голова, халат-трапеция с плечами, чуть видны ноги.
    inner +=
      `<circle cx="${x}" cy="${(top + r).toFixed(1)}" r="${r.toFixed(1)}"/>` +
      `<path d="M${(x - 2.6 * s).toFixed(1)} ${neck.toFixed(1)} H${(x + 2.6 * s).toFixed(1)} L${(x + w).toFixed(1)} ${(base - 3 * s).toFixed(1)} H${(x - w).toFixed(1)} Z"/>` +
      `<rect x="${(x - 2.6 * s).toFixed(1)}" y="${(base - 3 * s).toFixed(1)}" width="${(1.8 * s).toFixed(1)}" height="${(3 * s).toFixed(1)}"/>` +
      `<rect x="${(x + 0.8 * s).toFixed(1)}" y="${(base - 3 * s).toFixed(1)}" width="${(1.8 * s).toFixed(1)}" height="${(3 * s).toFixed(1)}"/>`;
  }
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 70 42');
  el.setAttribute('class', 'finale-kids');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<g fill="currentColor">${inner}</g>`;
  return el;
}

function icon(k: Knowledge, cls: string): HTMLElement {
  const el = h('div', { class: cls });
  el.innerHTML = KNOWLEDGE_ICON[k];
  return el;
}

function savedPlace(k: Knowledge, delay: number): HTMLElement {
  const m = MASTER[k];
  const card = h(
    'div',
    { class: 'finale-place saved', title: t(KNOWLEDGE_NAME[k]) },
    icon(k, 'finale-icon'),
    h('div', { class: 'finale-who' }, line(m.who, 'div')),
    h('div', { class: 'finale-teaches' }, line(m.teaches, 'div')),
    childrenSvg(),
  );
  card.style.animationDelay = `${delay}s`;
  return card;
}

function lostPlace(k: Knowledge, delay: number): HTMLElement {
  const card = h(
    'div',
    { class: 'finale-place lost' },
    icon(k, 'finale-icon'),
    h('div', { class: 'finale-who' }, line(KNOWLEDGE_LOST[k], 'div')),
    h('div', { class: 'finale-teaches' }, line(FINALE.emptyPlace, 'div')),
    h('div', { class: 'finale-forever' }, line(FINALE.lostForever, 'div')),
  );
  card.style.animationDelay = `${delay}s`;
  return card;
}

function stat(value: string, label: { kk: string; ru: string }): HTMLElement {
  return h('div', { class: 'finale-stat' }, h('div', { class: 'finale-num', text: value }), line(label, 'div'));
}

export function createFinale(opts: FinaleOptions): HTMLElement {
  const s = summarize(opts.progress);
  const places = s.places.map((p, i) => (p.saved ? savedPlace(p.knowledge, 0.6 + i * 0.45) : lostPlace(p.knowledge, 0.6 + i * 0.45)));
  const after = 0.6 + s.places.length * 0.45;

  const phrase = h('div', { class: 'finale-phrase' }, line(FINALE.phrase, 'div'));
  phrase.style.animationDelay = `${after}s`;
  const buttons = h(
    'div',
    { class: 'row finale-buttons' },
    button(FINALE.playAgain, opts.onPlayAgain),
    button(FINALE.credits, opts.onCredits, 'btn small'),
  );
  buttons.style.animationDelay = `${after + 0.4}s`;

  const panel = decoratePanel(
    h(
      'div',
      { class: 'finale-panel' },
      h('div', { class: 'finale-title' }, line(FINALE.title, 'div')),
      h(
        'div',
        { class: 'finale-stats' },
        stat(formatPeople(s.people), FINALE.people),
        h('div', { class: 'finale-sep' }),
        stat(`${s.savedCount} / ${s.total}`, FINALE.knowledge),
      ),
      band(),
      h('div', { class: 'finale-children' }, line(FINALE.children, 'div')),
      h('div', { class: 'finale-places' }, ...places),
      phrase,
      buttons,
    ),
  );
  return h('div', { class: 'screen finale' }, panel);
}

export function createCredits(onBack: () => void): HTMLElement {
  const lines = CREDITS.linesByLang[getLang()];
  const panel = decoratePanel(
    h(
      'div',
      { class: 'credits-panel' },
      h('div', { class: 'finale-title' }, line(CREDITS.title, 'div')),
      band(),
      h('ul', { class: 'credits-lines' }, ...lines.map((item) => h('li', { text: item }))),
      button(FINALE.back, onBack),
    ),
  );
  return h('div', { class: 'screen finale credits' }, panel);
}
