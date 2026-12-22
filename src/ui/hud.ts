import type { AbilityName, BattleApi, Progress, SceneId, SquadState } from '../core/types';
import { ABILITY_NAME, HUD, KNOWLEDGE_LOST, KNOWLEDGE_NAME, SCENE_TEXT, SQUAD_NAME } from '../story/texts';
import { ALL_KNOWLEDGE } from '../story/progress';
import { KNOWLEDGE_ICON } from './finale';
import { h } from './dom';
import { ABILITY_ICON, SQUAD_ICON } from './icons';
import { decoratePanel } from './ornament';

export const MAX_CARDS = 8;
/** Полная перезарядка приёмов (ТЗ §5). Для кюя в ТЗ числа нет — берём 45. */
export const ABILITY_COOLDOWN: Record<AbilityName, number> = { uran: 40, feint: 50, kui: 45 };
/** В 1.1 держимся 90 секунд — таймер идёт вниз. */
const COUNTDOWN: Partial<Record<SceneId, number>> = { '1.1': 90 };

interface Card {
  el: HTMLButtonElement;
  count: HTMLElement;
  health: HTMLElement;
  morale: HTMLElement;
  moraleBar: HTMLElement;
  maxHealth: number;
  last: string;
}

interface AbilityView {
  el: HTMLButtonElement;
  cd: HTMLElement;
  cdText: HTMLElement;
  last: string;
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Свои живые и павшие отряды в порядке id — первые 8 (клавиши 1–8). */
export function ownSquads(squads: readonly SquadState[]): SquadState[] {
  return squads.filter((s) => s.side === 'khanate').sort((a, b) => a.id - b.id).slice(0, MAX_CARDS);
}

/**
 * Панель боя: снизу карточки отрядов, справа приёмы, сверху цель, таймер и пауза.
 * Центр экрана не занимаем. Каждый кадр читаем состояние из BattleApi и меняем только то, что изменилось.
 */
export class Hud {
  readonly el: HTMLElement;
  private readonly squadsEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly pausedEl: HTMLElement;
  private readonly cards = new Map<number, Card>();
  private readonly abilities = new Map<AbilityName, AbilityView>();
  private readonly selected = new Set<number>();
  private elapsed = 0;
  paused = false;
  /** Крючки для подсказок (И4) и звука (И6). */
  onSelect: ((ids: number[]) => void) | null = null;
  onPause: ((paused: boolean) => void) | null = null;

  constructor(
    private readonly battle: BattleApi,
    private readonly scene: SceneId,
    progress: Progress,
  ) {
    const goal = SCENE_TEXT[scene].goal;
    this.timerEl = h('div', { class: 'hud-timer', text: '0:00' });
    this.pauseBtn = h('button', { class: 'btn small', type: 'button', on: { click: () => this.togglePause() } },
      h('span', { class: 'kk', text: HUD.pause.kk }),
      h('span', { class: 'ru', text: HUD.pause.ru }),
    );
    const top = decoratePanel(
      h('div', { class: 'hud-top' },
        h('div', { class: 'hud-goal' }, h('span', { class: 'kk', text: goal.kk }), h('span', { class: 'ru', text: goal.ru })),
        this.timerEl,
        this.pauseBtn,
      ),
    );

    const allBtn = h('button', { class: 'hud-all', type: 'button', title: 'A', on: { click: () => this.selectAll() } }, HUD.all.kk);
    this.squadsEl = h('div', { class: 'hud-squads' }, allBtn);
    decoratePanel(this.squadsEl);

    const abilitiesEl = decoratePanel(h('div', { class: 'hud-abilities' }));
    const afterCaravan = scene === '2.2' || scene === '2.4';
    for (const name of ['uran', 'feint', 'kui'] as const) {
      if (name === 'kui' && !afterCaravan && !progress.saved.includes('kui')) continue;
      const locked = name === 'kui' && !progress.saved.includes('kui');
      const cd = h('div', { class: 'cd' });
      const cdText = h('div', { class: 'cd-text' });
      const t = ABILITY_NAME[name];
      const el = h('button', {
        class: `ability${locked ? ' locked' : ''}`,
        type: 'button',
        title: locked ? `${t.kk} — ${HUD.locked.kk} / ${HUD.locked.ru}` : `${t.kk} — ${t.ru}`,
        on: { click: () => this.battle.useAbility(name) },
      });
      el.innerHTML = ABILITY_ICON[name];
      el.append(h('span', { class: 'label', text: t.kk }), cd, cdText);
      el.disabled = locked;
      abilitiesEl.append(el);
      if (!locked) this.abilities.set(name, { el, cd, cdText, last: '' });
    }
    // Сцена 2.4: под приёмами — значки спасённых знаний (И8).
    if (scene === '2.4') {
      const kn = h('div', { class: 'hud-knowledge' });
      for (const k of ALL_KNOWLEDGE) {
        const kept = progress.saved.includes(k);
        const t = kept ? KNOWLEDGE_NAME[k] : KNOWLEDGE_LOST[k];
        const el = h('div', { class: `kn${kept ? '' : ' lost'}`, title: `${t.kk} — ${t.ru}` });
        el.innerHTML = KNOWLEDGE_ICON[k];
        kn.append(el);
      }
      abilitiesEl.append(kn);
    }

    this.pausedEl = h('div', { class: 'hud-paused', text: HUD.paused.kk });
    this.pausedEl.style.display = 'none';

    this.el = h('div', { class: 'hud' }, top, this.squadsEl, abilitiesEl, this.pausedEl);
    this.update(0);
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.battle.setPaused(paused);
    this.onPause?.(paused);
    const t = paused ? HUD.resume : HUD.pause;
    this.pauseBtn.querySelector('.kk')!.textContent = t.kk;
    this.pauseBtn.querySelector('.ru')!.textContent = t.ru;
    this.pausedEl.style.display = paused ? '' : 'none';
  }

  select(ids: number[], add = false): void {
    if (!add) this.selected.clear();
    for (const id of ids) {
      if (add && this.selected.has(id)) this.selected.delete(id);
      else this.selected.add(id);
    }
    this.battle.select([...this.selected]);
    if (this.selected.size) this.onSelect?.([...this.selected]);
    for (const [id, c] of this.cards) c.el.classList.toggle('selected', this.selected.has(id));
  }

  selectAll(): void {
    this.select(ownSquads(this.battle.squads()).filter((s) => s.mode !== 'dead').map((s) => s.id));
  }

  update(dt: number): void {
    if (!this.paused) this.elapsed += dt;
    const limit = COUNTDOWN[this.scene];
    this.timerEl.textContent = formatTime(limit ? limit - this.elapsed : this.elapsed);

    const own = ownSquads(this.battle.squads());
    own.forEach((s, i) => this.renderCard(s, i));
    for (const [id, c] of this.cards) {
      if (!own.some((s) => s.id === id)) {
        c.el.remove();
        this.cards.delete(id);
        this.selected.delete(id);
      }
    }

    for (const [name, a] of this.abilities) {
      const left = Math.max(0, this.battle.cooldown(name));
      const key = left > 0 ? String(Math.ceil(left)) : '';
      a.cd.style.transform = `scaleY(${Math.min(1, left / ABILITY_COOLDOWN[name])})`;
      if (key !== a.last) {
        a.last = key;
        a.cdText.textContent = key;
        a.el.disabled = left > 0;
      }
    }
  }

  private renderCard(s: SquadState, index: number): void {
    let c = this.cards.get(s.id);
    if (!c) {
      const count = h('span', { class: 'count' });
      const health = h('i');
      const morale = h('i');
      const moraleBar = h('div', { class: 'bar morale' }, morale);
      const t = SQUAD_NAME[s.kind];
      const el = h('button', {
        class: 'squad-card',
        type: 'button',
        title: `${t.kk} — ${t.ru}`,
        on: { click: (e) => this.select([s.id], (e as MouseEvent).shiftKey) },
      });
      el.innerHTML = SQUAD_ICON[s.kind];
      el.append(
        h('span', { class: 'name', text: t.kk }),
        count,
        h('div', { class: 'bars' }, h('div', { class: 'bar health' }, health), moraleBar),
        h('span', { class: 'key', text: String(index + 1) }),
      );
      c = { el, count, health, morale, moraleBar, maxHealth: Math.max(1, s.health), last: '' };
      this.cards.set(s.id, c);
    }
    // Порядок как в клавишах 1–8 (+1: первой стоит кнопка «Все»).
    if (this.squadsEl.children[index + 1] !== c.el) this.squadsEl.insertBefore(c.el, this.squadsEl.children[index + 1] ?? null);
    c.maxHealth = Math.max(c.maxHealth, s.health);

    const morale = Math.max(0, Math.min(100, s.morale));
    const key = `${s.alive}|${Math.round(s.health)}|${Math.round(morale)}|${s.mode}`;
    if (key === c.last) return;
    c.last = key;
    c.count.textContent = String(s.alive);
    c.health.style.transform = `scaleX(${Math.max(0, s.health) / c.maxHealth})`;
    c.morale.style.transform = `scaleX(${morale / 100})`;
    c.moraleBar.classList.toggle('low', morale < 30);
    c.el.classList.toggle('flee', s.mode === 'flee');
    c.el.classList.toggle('dead', s.mode === 'dead' || s.alive <= 0);
    c.el.disabled = s.mode === 'dead' || s.alive <= 0;
  }
}
