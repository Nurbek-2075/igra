import type { AbilityName, BattleApi, Progress, SceneId, SquadKind, SquadState } from '../core/types';
import { ABILITY_COOLDOWN } from '../story/battleStub';
import { ABILITY_DESC, ABILITY_NAME, BATTLE_BANNER, HUD, KNOWLEDGE_LOST, KNOWLEDGE_NAME, SCENE_TEXT, SQUAD_DESC, SQUAD_NAME } from '../story/texts';
import { ALL_KNOWLEDGE } from '../story/progress';
import { ABILITY_ART, KHAN_ART, SQUAD_ART } from './art';
import { KNOWLEDGE_ICON } from './finale';
import { h } from './dom';
import { t } from './i18n';

export const MAX_CARDS = 8;
export { ABILITY_COOLDOWN };
/** В 1.1 держимся 90 секунд — таймер идёт вниз. */
const COUNTDOWN: Partial<Record<SceneId, number>> = { '1.1': 90 };

export interface HudVisibilityMask {
  showTop: boolean;
  showSquads: boolean;
  highlightSquadKind: SquadKind | 'all' | null;
  showCommanders: boolean;
  showAbilities: boolean;
  highlightAbility: AbilityName | null;
  showCamera: boolean;
  highlightCamera: boolean;
  highlightAllBtn?: boolean;
  highlightCommanders?: boolean;
  highlightPause?: boolean;
  active: boolean;
}

const TUT_PTR = {
  camera: '▼ + / − / ⟲',
  allBtn: '▼ A',
  commander: { kk: '▼ ҚАНАТ', ru: '▼ КРЫЛО' },
  pause: { kk: '▲ БОС ОРЫН', ru: '▲ ПРОБЕЛ' },
  ability: {
    uran: { kk: '► ҰРАН', ru: '► УРАН' },
    feint: { kk: '► ЖАЛҒАН ШЕГІНІС', ru: '► ЛОЖНЫЙ ОТХОД' },
    kui: { kk: '► КҮЙ', ru: '► КЮЙ' },
  } satisfies Record<AbilityName, { kk: string; ru: string }>,
};

function setTutPointer(el: HTMLElement, active: boolean, label: string): void {
  el.classList.toggle('tut-focus', active);
  if (active) {
    if (el.getAttribute('data-tut-ptr') !== label) el.setAttribute('data-tut-ptr', label);
  } else if (el.hasAttribute('data-tut-ptr')) {
    el.removeAttribute('data-tut-ptr');
  }
}

export interface WingsSummary {
  left: SquadState[];
  right: SquadState[];
  leftAlive: number;
  rightAlive: number;
  leftHealthFrac: number;
  rightHealthFrac: number;
}

interface Card {
  el: HTMLButtonElement;
  kind: SquadKind;
  slot: number;
  keyEl: HTMLElement;
  count: HTMLElement;
  health: HTMLElement;
  morale: HTMLElement;
  moraleBar: HTMLElement;
  maxHealth: number;
  last: string;
}

interface CommanderView {
  el: HTMLButtonElement;
  count: HTMLElement;
  health: HTMLElement;
  last: string;
}

interface AbilityView {
  el: HTMLButtonElement;
  cd: HTMLElement;
  cdText: HTMLElement;
  last: string;
}

export function formatTime(seconds: number, mode: 'ceil' | 'floor' = 'ceil'): string {
  const raw = Number.isFinite(seconds) ? seconds : 0;
  const rounded = mode === 'floor' ? Math.floor(raw) : Math.ceil(raw);
  const s = Math.max(0, rounded);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Свои живые и павшие отряды в порядке id — первые 8 (клавиши 1–8). */
export function ownSquads(squads: readonly SquadState[]): SquadState[] {
  return squads.filter((s) => s.side === 'khanate').sort((a, b) => a.id - b.id).slice(0, MAX_CARDS);
}

function isAliveSquad(s: SquadState): boolean {
  return s.mode !== 'dead' && s.alive > 0;
}

function wingAliveCount(wing: readonly SquadState[]): number {
  let total = 0;
  for (const s of wing) {
    if (isAliveSquad(s)) total += s.alive;
  }
  return total;
}

function wingHealthFrac(wing: readonly SquadState[], maxHealthById?: ReadonlyMap<number, number>): number {
  if (wing.length === 0) return 0;
  let totalHp = 0;
  let totalMax = 0;
  let hasKnownMax = false;
  for (const s of wing) {
    const hp = isAliveSquad(s) ? Math.max(0, s.health) : 0;
    const knownMax = maxHealthById?.get(s.id);
    if (knownMax !== undefined && knownMax > 0) {
      totalHp += hp;
      totalMax += Math.max(knownMax, hp);
      hasKnownMax = true;
    } else if (hp > 0) {
      totalHp += hp;
      totalMax += hp;
    }
  }
  if (!hasKnownMax) {
    if (totalMax <= 0) return 0;
    const aliveSquads = wing.filter(isAliveSquad).length;
    return Math.max(0, Math.min(1, aliveSquads / wing.length));
  }
  if (totalMax <= 0) return 0;
  return Math.max(0, Math.min(1, totalHp / totalMax));
}

export function splitWings(squads: readonly SquadState[], maxHealthById?: ReadonlyMap<number, number>): WingsSummary {
  const own = ownSquads(squads);
  const mid = Math.ceil(own.length / 2);
  const left = own.slice(0, mid);
  const right = own.slice(mid);
  return {
    left,
    right,
    leftAlive: wingAliveCount(left),
    rightAlive: wingAliveCount(right),
    leftHealthFrac: wingHealthFrac(left, maxHealthById),
    rightHealthFrac: wingHealthFrac(right, maxHealthById),
  };
}

/**
 * Панель боя: снизу командиры крыльев и карточки отрядов, справа приёмы, сверху цель, таймер и пауза.
 * Центр экрана не занимаем. Каждый кадр читаем состояние из BattleApi и меняем только то, что изменилось.
 */
export class Hud {
  readonly el: HTMLElement;
  private readonly topEl: HTMLElement;
  private readonly dockEl: HTMLElement;
  private readonly squadsEl: HTMLElement;
  private readonly allBtn: HTMLButtonElement;
  private readonly abilitiesEl: HTMLElement;
  private readonly camBox: HTMLElement;
  private readonly leftCommander: CommanderView;
  private readonly rightCommander: CommanderView;
  private readonly timerEl: HTMLElement;
  private readonly alliesNumEl: HTMLElement;
  private readonly enemiesNumEl: HTMLElement;
  private readonly balanceFillEl: HTMLElement;
  private readonly bannerEl: HTMLElement | null;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly pausedEl: HTMLElement;
  private readonly uranFlashEl: HTMLElement;
  private readonly cards = new Map<number, Card>();
  private readonly maxHealthById = new Map<number, number>();
  private readonly abilities = new Map<AbilityName, AbilityView>();
  private readonly allAbilityEls = new Map<AbilityName, HTMLButtonElement>();
  private readonly selected = new Set<number>();
  private leftWingIds: number[] = [];
  private rightWingIds: number[] = [];
  private tutorialMask: HudVisibilityMask | null = null;
  private elapsed = 0;
  private lastBalance = '';
  private bannerTimer = 0;
  private uranFlashTimer = 0;
  paused = false;
  /** Крючки для подсказок (И4), камеры и звука (И6). */
  onSelect: ((ids: number[], source?: 'card' | 'all' | 'world') => void) | null = null;
  onSelectAll: (() => void) | null = null;
  onSelectWing: ((wing: 'left' | 'right', ids: number[]) => void) | null = null;
  onPause: ((paused: boolean) => void) | null = null;
  onZoomIn: (() => void) | null = null;
  onZoomOut: (() => void) | null = null;
  onResetCamera: (() => void) | null = null;

  constructor(
    private readonly battle: BattleApi,
    private readonly scene: SceneId,
    progress: Progress,
  ) {
    const goal = SCENE_TEXT[scene].goal;
    this.timerEl = h('div', { class: 'hud-timer', text: '0:00' });
    this.pauseBtn = h('button', {
      class: 'btn small hud-pause-btn',
      type: 'button',
      on: { click: () => { this.togglePause(); this.pauseBtn.blur(); } },
    },
      h('span', { class: 'kk', text: t(HUD.pause) }),
    );
    this.alliesNumEl = h('span', { class: 'bal-num allies', text: `${t(HUD.allies)}: 0` });
    this.enemiesNumEl = h('span', { class: 'bal-num enemies', text: `${t(HUD.enemies)}: 0` });
    this.balanceFillEl = h('i', { class: 'bal-fill' });
    const balance = h(
      'div',
      { class: 'hud-balance' },
      this.alliesNumEl,
      h('div', { class: 'bal-track' }, this.balanceFillEl, h('span', { class: 'bal-mid' })),
      this.enemiesNumEl,
    );
    this.topEl = h(
      'div',
      { class: 'hud-top hud-surface' },
      h('div', { class: 'hud-top-main' },
        h('div', { class: 'hud-goal' }, h('span', { class: 'kk', text: t(goal) })),
        this.timerEl,
        this.pauseBtn,
      ),
      balance,
    );

    this.leftCommander = this.createCommanderCard('left', 'kerey', t(HUD.kerey), t(HUD.leftWing));
    this.rightCommander = this.createCommanderCard('right', 'zhanibek', t(HUD.zhanibek), t(HUD.rightWing));

    this.allBtn = h('button', {
      class: 'hud-all',
      type: 'button',
      title: `${t(HUD.all)} (A)`,
      on: { click: () => { this.selectAll(); this.allBtn.blur(); } },
    },
      h('span', { class: 'hud-all-label', text: t(HUD.all) }),
      h('span', { class: 'hud-all-key', text: 'A' }),
    );
    this.squadsEl = h('div', { class: 'hud-squads' }, this.allBtn);
    this.dockEl = h('div', { class: 'hud-dock hud-surface' }, this.leftCommander.el, this.squadsEl, this.rightCommander.el);

    this.abilitiesEl = h('div', { class: 'hud-abilities hud-surface' });
    const afterCaravan = scene === '2.2' || scene === '2.4';
    for (const name of ['uran', 'feint', 'kui'] as const) {
      if (name === 'kui' && !afterCaravan && !progress.saved.includes('kui')) continue;
      const locked = name === 'kui' && !progress.saved.includes('kui');
      const cd = h('div', { class: 'cd' });
      const cdText = h('div', { class: 'cd-text' });
      const label = t(ABILITY_NAME[name]);
      const desc = t(ABILITY_DESC[name]);
      const art = h('img', {
        class: 'ability-art',
        src: ABILITY_ART[name],
        alt: '',
        draggable: 'false',
        decoding: 'async',
      });
      const imgWrap = h('div', { class: 'ability-img-wrap' }, art, cd, cdText);
      const el = h('button', {
        class: `ability${locked ? ' locked' : ''}`,
        type: 'button',
        title: locked ? `${label} — ${t(HUD.locked)}` : `${label} — ${desc}`,
        on: { click: () => { this.battle.useAbility(name); el.blur(); } },
      }, imgWrap, h('span', { class: 'label', text: label }));
      el.disabled = locked;
      this.abilitiesEl.append(el);
      this.allAbilityEls.set(name, el);
      if (!locked) this.abilities.set(name, { el, cd, cdText, last: '' });
    }
    // Сцена 2.4: под приёмами — значки спасённых знаний (И8).
    if (scene === '2.4') {
      const kn = h('div', { class: 'hud-knowledge' });
      for (const k of ALL_KNOWLEDGE) {
        const kept = progress.saved.includes(k);
        const label = t(kept ? KNOWLEDGE_NAME[k] : KNOWLEDGE_LOST[k]);
        const el = h('div', { class: `kn${kept ? '' : ' lost'}`, title: label });
        el.innerHTML = KNOWLEDGE_ICON[k];
        kn.append(el);
      }
      this.abilitiesEl.append(kn);
    }

    const zoomInBtn = h('button', {
      class: 'cam-btn',
      type: 'button',
      title: t(HUD.zoomIn),
      text: '+',
      on: { click: () => { this.onZoomIn?.(); zoomInBtn.blur(); } },
    });
    const zoomOutBtn = h('button', {
      class: 'cam-btn',
      type: 'button',
      title: t(HUD.zoomOut),
      text: '−',
      on: { click: () => { this.onZoomOut?.(); zoomOutBtn.blur(); } },
    });
    const resetBtn = h('button', {
      class: 'cam-btn',
      type: 'button',
      title: t(HUD.resetCamera),
      text: '⟲',
      on: { click: () => { this.onResetCamera?.(); resetBtn.blur(); } },
    });
    this.camBox = h(
      'div',
      { class: 'hud-camera', title: t(HUD.cameraHint) },
      h('div', { class: 'cam-btns' }, zoomInBtn, zoomOutBtn, resetBtn),
      h('div', { class: 'cam-hint', text: t(HUD.cameraHint) }),
    );

    const bText = BATTLE_BANNER[scene];
    this.bannerEl = bText
      ? h(
          'div',
          { class: 'battle-banner', 'aria-live': 'polite' },
          h('div', { class: 'bb-sub', text: t(bText.sub) }),
          h('div', { class: 'bb-title', text: t(bText.title) }),
        )
      : null;

    this.pausedEl = h('div', { class: 'hud-paused', text: t(HUD.paused) });
    this.pausedEl.style.display = 'none';
    this.uranFlashEl = h('div', { class: 'hud-uran-flash', 'aria-hidden': 'true' });

    this.el = h('div', { class: 'hud' }, this.topEl, this.dockEl, this.abilitiesEl, this.camBox, this.bannerEl, this.pausedEl, this.uranFlashEl);
    this.update(0);
  }

  private createCommanderCard(wing: 'left' | 'right', khan: 'kerey' | 'zhanibek', name: string, wingLabel: string): CommanderView {
    const art = h('img', {
      class: 'commander-art',
      src: KHAN_ART[khan],
      alt: '',
      draggable: 'false',
      decoding: 'async',
    });
    const count = h('span', { class: 'commander-count', text: '0' });
    const health = h('i');
    const el = h('button', {
      class: `commander-card ${wing}`,
      type: 'button',
      title: `${name} — ${wingLabel}`,
      on: {
        click: () => {
          const ids = wing === 'left' ? [...this.leftWingIds] : [...this.rightWingIds];
          if (ids.length) {
            this.select(ids, false, 'card');
            this.onSelectWing?.(wing, ids);
          }
          el.blur();
        },
      },
    },
      art,
      h('div', { class: 'commander-meta' },
        h('span', { class: 'commander-name', text: name }),
        h('span', { class: 'commander-wing', text: wingLabel }),
        count,
      ),
      h('div', { class: 'bar health commander-hp' }, health),
    );
    return { el, count, health, last: '' };
  }

  applyTutorialMask(mask: HudVisibilityMask | null): void {
    this.tutorialMask = mask;
    if (!mask || !mask.active) {
      this.el.classList.remove('tut-active');
      this.topEl.classList.remove('tut-hidden');
      this.dockEl.classList.remove('tut-hidden');
      this.squadsEl.classList.remove('tut-hidden');
      this.leftCommander.el.classList.remove('tut-hidden', 'tut-dim');
      this.rightCommander.el.classList.remove('tut-hidden', 'tut-dim');
      this.abilitiesEl.classList.remove('tut-hidden');
      this.camBox.classList.remove('tut-hidden', 'tut-dim');
      this.allBtn.classList.remove('tut-dim');
      this.pauseBtn.classList.remove('tut-dim');
      setTutPointer(this.camBox, false, '');
      setTutPointer(this.leftCommander.el, false, '');
      setTutPointer(this.rightCommander.el, false, '');
      setTutPointer(this.allBtn, false, '');
      setTutPointer(this.pauseBtn, false, '');
      for (const c of this.cards.values()) {
        c.el.classList.remove('tut-dim');
        setTutPointer(c.el, false, '');
      }
      for (const el of this.allAbilityEls.values()) {
        el.classList.remove('tut-dim');
        setTutPointer(el, false, '');
      }
      return;
    }

    this.el.classList.add('tut-active');
    this.topEl.classList.toggle('tut-hidden', !mask.showTop);
    this.squadsEl.classList.toggle('tut-hidden', !mask.showSquads);
    this.leftCommander.el.classList.toggle('tut-hidden', !mask.showCommanders);
    this.rightCommander.el.classList.toggle('tut-hidden', !mask.showCommanders);
    this.dockEl.classList.toggle('tut-hidden', !mask.showSquads && !mask.showCommanders);
    this.abilitiesEl.classList.toggle('tut-hidden', !mask.showAbilities);
    this.camBox.classList.toggle('tut-hidden', !mask.showCamera);
    setTutPointer(this.camBox, mask.showCamera && mask.highlightCamera, TUT_PTR.camera);

    const legacyAll = mask.highlightSquadKind === 'all';
    const focusAllBtn = mask.showSquads && (mask.highlightAllBtn ?? legacyAll);
    const focusCommanders = mask.showCommanders && (mask.highlightCommanders ?? legacyAll);
    const focusPause = mask.showTop && Boolean(mask.highlightPause);

    const commanderPtr = t(TUT_PTR.commander);
    setTutPointer(this.leftCommander.el, focusCommanders, commanderPtr);
    setTutPointer(this.rightCommander.el, focusCommanders, commanderPtr);
    setTutPointer(this.allBtn, focusAllBtn, TUT_PTR.allBtn);
    setTutPointer(this.pauseBtn, focusPause, t(TUT_PTR.pause));
    if (focusPause) this.pauseBtn.classList.remove('tut-dim');

    this.applyTutorialMaskToItems();
  }

  private applyTutorialMaskToItems(): void {
    const mask = this.tutorialMask;
    if (!mask || !mask.active) return;

    const kindTarget = mask.highlightSquadKind;
    const filterSquads = mask.showSquads && kindTarget !== null && kindTarget !== 'all';
    for (const c of this.cards.values()) {
      const focused = filterSquads && c.kind === kindTarget;
      setTutPointer(c.el, focused, `▼ ${c.slot}`);
      c.el.classList.toggle('tut-dim', filterSquads && !focused);
    }

    const abTarget = mask.showAbilities ? mask.highlightAbility : null;
    for (const [name, el] of this.allAbilityEls) {
      const focused = abTarget !== null && name === abTarget;
      setTutPointer(el, focused, t(TUT_PTR.ability[name]));
      el.classList.toggle('tut-dim', abTarget !== null && !focused);
    }
  }

  /** Вспышка золотого сияния по краям экрана при боевом кличе «Ұран» (~1.3 с). */
  flashUran(): void {
    this.uranFlashTimer = 1.3;
    this.uranFlashEl.classList.remove('show');
    void this.uranFlashEl.offsetWidth;
    this.uranFlashEl.classList.add('show');
  }

  /** Показать торжественный титр-баннер начала битвы на 3.8 секунды. */
  showBanner(): void {
    if (!this.bannerEl) return;
    this.bannerTimer = 3.8;
    this.bannerEl.classList.remove('show');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  private syncPauseView(paused: boolean): void {
    this.paused = paused;
    this.pauseBtn.querySelector('.kk')!.textContent = t(paused ? HUD.resume : HUD.pause);
    this.pausedEl.style.display = paused ? '' : 'none';
  }

  setPaused(paused: boolean): void {
    this.battle.setPaused(paused);
    this.onPause?.(paused);
    this.syncPauseView(paused);
  }

  select(ids: number[], add = false, source: 'card' | 'all' | 'world' = 'card'): void {
    let added = false;
    if (!add) {
      this.selected.clear();
      for (const id of ids) {
        this.selected.add(id);
        added = true;
      }
    } else {
      for (const id of ids) {
        if (this.selected.has(id)) this.selected.delete(id);
        else {
          this.selected.add(id);
          added = true;
        }
      }
    }
    this.battle.select([...this.selected]);
    if (this.selected.size && (!add || added)) this.onSelect?.([...this.selected], source);
    this.syncSelectionVisuals();
  }

  selectAll(): void {
    const ids = ownSquads(this.battle.squads()).filter(isAliveSquad).map((s) => s.id);
    this.select(ids, false, 'all');
    if (ids.length) this.onSelectAll?.();
  }

  /** Тихая синхронизация выделения с BattleApi (после клавиш 1–8 / A или общей кнопки отступления). */
  syncSelection(): void {
    const ext = this.battle as BattleApi & { isSelected?: (id: number) => boolean };
    if (!ext.isSelected) return;
    const own = ownSquads(this.battle.squads());
    this.selected.clear();
    for (const s of own) {
      if (ext.isSelected(s.id)) this.selected.add(s.id);
    }
    this.syncSelectionVisuals();
  }

  private syncSelectionVisuals(): void {
    for (const [id, c] of this.cards) c.el.classList.toggle('selected', this.selected.has(id));
    const leftSelected = this.leftWingIds.length > 0 && this.leftWingIds.every((id) => this.selected.has(id));
    const rightSelected = this.rightWingIds.length > 0 && this.rightWingIds.every((id) => this.selected.has(id));
    this.leftCommander.el.classList.toggle('selected', leftSelected);
    this.rightCommander.el.classList.toggle('selected', rightSelected);
  }

  private updateCommander(view: CommanderView, alive: number, hpFrac: number, liveIds: number[]): void {
    const dead = liveIds.length === 0;
    const key = `${alive}|${hpFrac.toFixed(3)}|${dead ? 1 : 0}`;
    if (key !== view.last) {
      view.last = key;
      view.count.textContent = String(alive);
      view.health.style.transform = `scaleX(${Math.max(0, Math.min(1, hpFrac))})`;
      view.el.classList.toggle('dead', dead);
      view.el.disabled = dead;
    }
  }

  update(dt: number): void {
    const ext = this.battle as BattleApi & {
      isPaused?: () => boolean;
      isSelected?: (id: number) => boolean;
      defense?: () => { remaining: number; wave: number; retreat: boolean; retries: number } | undefined;
    };
    if (ext.isPaused) {
      const realPaused = ext.isPaused();
      if (realPaused !== this.paused) {
        this.onPause?.(realPaused);
        this.syncPauseView(realPaused);
      }
    }
    if (!this.paused) this.elapsed += dt;
    if (this.bannerEl && this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
    if (this.uranFlashTimer > 0) {
      this.uranFlashTimer -= dt;
      if (this.uranFlashTimer <= 0) {
        this.uranFlashTimer = 0;
        this.uranFlashEl.classList.remove('show');
      }
    }
    const def = ext.defense?.();
    if (def) {
      this.timerEl.textContent = formatTime(def.remaining, 'ceil');
    } else {
      const limit = COUNTDOWN[this.scene];
      this.timerEl.textContent = limit !== undefined
        ? formatTime(limit - this.elapsed, 'ceil')
        : formatTime(this.elapsed, 'floor');
    }

    const allSquads = this.battle.squads();
    let allyMen = 0;
    let allyLiveSquads = 0;
    let enemyMen = 0;
    let enemyLiveSquads = 0;
    for (const u of allSquads) {
      if (!isAliveSquad(u)) continue;
      if (u.side === 'khanate') {
        allyMen += u.alive;
        allyLiveSquads++;
      } else {
        enemyMen += u.alive;
        enemyLiveSquads++;
      }
    }
    const balKey = `${allyMen}|${allyLiveSquads}|${enemyMen}|${enemyLiveSquads}`;
    if (balKey !== this.lastBalance) {
      this.lastBalance = balKey;
      this.alliesNumEl.textContent = `${t(HUD.allies)}: ${allyMen} (${allyLiveSquads})`;
      this.enemiesNumEl.textContent = `${t(HUD.enemies)}: ${enemyMen} (${enemyLiveSquads})`;
      const total = allyMen + enemyMen;
      const pct = total > 0 ? Math.max(4, Math.min(96, (allyMen / total) * 100)) : 50;
      this.balanceFillEl.style.width = `${pct}%`;
    }

    const own = ownSquads(allSquads);
    own.forEach((s, i) => this.renderCard(s, i));
    for (const [id, c] of this.cards) {
      if (!own.some((s) => s.id === id)) {
        c.el.remove();
        this.cards.delete(id);
        this.maxHealthById.delete(id);
        this.selected.delete(id);
      }
    }

    const wings = splitWings(allSquads, this.maxHealthById);
    this.leftWingIds = wings.left.filter(isAliveSquad).map((s) => s.id);
    this.rightWingIds = wings.right.filter(isAliveSquad).map((s) => s.id);
    this.updateCommander(this.leftCommander, wings.leftAlive, wings.leftHealthFrac, this.leftWingIds);
    this.updateCommander(this.rightCommander, wings.rightAlive, wings.rightHealthFrac, this.rightWingIds);

    if (ext.isSelected) {
      const next = new Set<number>();
      let added = false;
      for (const s of own) {
        const isSel = ext.isSelected(s.id);
        if (isSel) {
          next.add(s.id);
          if (!this.selected.has(s.id)) added = true;
        }
      }
      const removedAlive = [...this.selected].some((id) => {
        if (next.has(id)) return false;
        const sq = own.find((s) => s.id === id);
        return sq !== undefined && sq.mode !== 'dead';
      });
      const changed = added || (next.size > 0 && removedAlive);
      this.selected.clear();
      for (const id of next) this.selected.add(id);
      if (changed && this.selected.size > 0) this.onSelect?.([...this.selected], 'world');
    }
    this.syncSelectionVisuals();
    this.applyTutorialMaskToItems();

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
      const label = t(SQUAD_NAME[s.kind]);
      const art = h('img', {
        class: 'squad-art',
        src: SQUAD_ART[s.kind],
        alt: '',
        draggable: 'false',
        decoding: 'async',
      });
      const keyEl = h('span', { class: 'key', text: String(index + 1) });
      const el = h('button', {
        class: 'squad-card',
        type: 'button',
        title: `${label} — ${t(SQUAD_DESC[s.kind])}`,
        on: {
          click: (e) => {
            this.select([s.id], (e as MouseEvent).shiftKey, 'card');
            el.blur();
          },
        },
      },
        art,
        count,
        h('span', { class: 'name', text: label }),
        h('div', { class: 'bars' }, h('div', { class: 'bar health' }, health), moraleBar),
        keyEl,
      );
      const initialMax = Math.max(1, s.health);
      c = { el, kind: s.kind, slot: index + 1, keyEl, count, health, morale, moraleBar, maxHealth: initialMax, last: '' };
      this.cards.set(s.id, c);
      this.maxHealthById.set(s.id, initialMax);
    }
    if (c.slot !== index + 1) {
      c.slot = index + 1;
      c.keyEl.textContent = String(c.slot);
    }
    // Порядок как в клавишах 1–8 (+1: первой стоит кнопка «Все»).
    if (this.squadsEl.children[index + 1] !== c.el) this.squadsEl.insertBefore(c.el, this.squadsEl.children[index + 1] ?? null);
    const nextMax = Math.max(c.maxHealth, s.health);
    c.maxHealth = nextMax;
    this.maxHealthById.set(s.id, nextMax);

    const morale = Math.max(0, Math.min(100, s.morale));
    const key = `${s.alive}|${Math.round(s.health)}|${Math.round(morale)}|${s.mode}`;
    if (key === c.last) return;
    c.last = key;
    c.count.textContent = String(s.alive);
    c.health.style.transform = `scaleX(${Math.max(0, s.health) / c.maxHealth})`;
    c.morale.style.transform = `scaleX(${morale / 100})`;
    c.moraleBar.classList.toggle('low', morale < 30);
    c.el.classList.toggle('flee', s.mode === 'flee');
    c.el.classList.toggle('dead', !isAliveSquad(s));
    c.el.disabled = !isAliveSquad(s);
  }
}
