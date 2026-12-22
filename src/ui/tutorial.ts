import type { AbilityName, SquadKind } from '../core/types';
import { TUTORIAL } from '../story/texts';
import { ABILITY_ART, KHAN_ART } from './art';
import { h } from './dom';
import type { HudVisibilityMask } from './hud';
import { t } from './i18n';
import './tutorial.css';

export type TutorialStage = 'intro' | 'camera' | 'firstShot' | 'tactics' | 'army' | 'ability' | 'freedom';

export const TUTORIAL_STAGES: readonly TutorialStage[] = [
  'intro',
  'camera',
  'firstShot',
  'tactics',
  'army',
  'ability',
  'freedom',
];

export type TutorialState = TutorialStage | 'done';

export type TutorialCameraCue =
  | 'introSweep'
  | 'overview'
  | 'archer'
  | 'archerAim'
  | 'enemyHit'
  | 'cavalryThreat'
  | 'spear'
  | 'ability'
  | 'reset';

export type TutorialHudMask = HudVisibilityMask & {
  highlightAllBtn?: boolean;
  highlightCommanders?: boolean;
  highlightPause?: boolean;
};

export interface TutorialSquadSnapshot {
  id: number;
  team: 'player' | 'enemy';
  kind: SquadKind;
  x: number;
  y?: number;
  z: number;
  alive: boolean;
}

export interface TutorialScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export type TutorialToScreen = (x: number, y: number, z: number) => TutorialScreenPoint | null;

export type TutorialMarkerId = 'archers' | 'attackEnemy' | 'enemyCavalry' | 'spears' | 'moveHere';

export type TutorialMarkerVariant = 'archer' | 'enemy' | 'cavalry' | 'spear' | 'intercept';

export interface TutorialWorldMarkerSpec {
  id: TutorialMarkerId;
  variant: TutorialMarkerVariant;
  symbol: string;
  labelKey: TutorialMarkerId;
  x: number;
  y: number;
  z: number;
  active: boolean;
}

const VOLLEY_DURATION = 1.6;
const FREEDOM_DURATION = 3.5;
const INTERCEPT_DISTANCE = 14;
const TIME_EPS = 1e-9;

const STAGE_FOCUS: Partial<Record<TutorialState, 'center' | 'archer' | 'spear' | 'reset'>> = {
  intro: 'center',
  camera: 'reset',
  firstShot: 'archer',
  tactics: 'spear',
  army: 'center',
};

const STAGE_CAMERA_CUE: Partial<Record<TutorialState, TutorialCameraCue>> = {
  intro: 'introSweep',
  camera: 'overview',
  firstShot: 'archer',
  tactics: 'cavalryThreat',
  army: 'reset',
  ability: 'ability',
};

const RPS_BADGES: readonly { strongIcon: string; weakIcon: string; rowIndex: number }[] = [
  { strongIcon: '🏹', weakIcon: '🛡️', rowIndex: 0 },
  { strongIcon: '🛡️', weakIcon: '🐎', rowIndex: 1 },
  { strongIcon: '🐎', weakIcon: '🏹', rowIndex: 2 },
];

/**
 * Чистый автомат интерактивного обучения (без DOM) — легко тестируется в Node/Vitest.
 */
export class TutorialFlow {
  state: TutorialState;
  nudgeActive = false;
  cameraChecks = { pan: false, zoom: false, reset: false };
  firstShotChecks = { archerSelected: false, attacked: false };
  showingVolley = false;
  tacticsChecks = { spearSelected: false, ordered: false };
  armyChecks = { selectAll: false, wing: false, paused: false };
  private volleyElapsed = 0;
  private freedomElapsed = 0;
  private pendingCameraGlides: TutorialCameraCue[] = [];
  private pendingUranFlash = false;

  constructor(initialStage: TutorialStage = 'intro') {
    this.state = initialStage;
  }

  get active(): boolean {
    return this.state !== 'done';
  }

  /** Порядковый номер шага 1..7 (для 'done' — 7). */
  get stageIndex(): number {
    if (this.state === 'done') return TUTORIAL_STAGES.length;
    return TUTORIAL_STAGES.indexOf(this.state) + 1;
  }

  /** Бой заморожен только на приветствии и знакомстве с камерой. */
  get freezeCombat(): boolean {
    return this.state === 'intro' || this.state === 'camera';
  }

  /** Псевдоним обратной совместимости для freezeCombat. */
  get shouldPauseBattle(): boolean {
    return this.freezeCombat;
  }

  /** Скорость течения боя во время обучения: 0 (стоп), 0.22 (слоу-мо), 1 (полная скорость). */
  get battleTimeScale(): number {
    if (this.state === 'intro' || this.state === 'camera') return 0;
    if (this.state === 'firstShot') return this.showingVolley ? 1 : 0.22;
    if (this.state === 'tactics' || this.state === 'army' || this.state === 'ability') return 0.22;
    return 1;
  }

  /** Прогресс ожидания залпа лучников на этапе 3 (0..1). */
  get volleyProgress(): number {
    return Math.min(1, this.volleyElapsed / VOLLEY_DURATION);
  }

  /** Прогресс автозавершения финального шага (0..1). */
  get freedomProgress(): number {
    return Math.min(1, this.freedomElapsed / FREEDOM_DURATION);
  }

  consumeCameraGlides(): TutorialCameraCue[] {
    if (!this.pendingCameraGlides.length) return [];
    const out = this.pendingCameraGlides;
    this.pendingCameraGlides = [];
    return out;
  }

  consumeUranFlash(): boolean {
    if (!this.pendingUranFlash) return false;
    this.pendingUranFlash = false;
    return true;
  }

  private enqueueGlide(cue: TutorialCameraCue): void {
    this.pendingCameraGlides.push(cue);
  }

  private transition(next: TutorialState): boolean {
    if (this.state === next) return false;
    this.state = next;
    this.nudgeActive = false;
    this.showingVolley = false;
    this.volleyElapsed = 0;
    if (next === 'freedom') this.freedomElapsed = 0;
    const cue = STAGE_CAMERA_CUE[next];
    if (cue) this.enqueueGlide(cue);
    return true;
  }

  advance(): boolean {
    if (this.state === 'intro') return this.transition('camera');
    if (this.state === 'camera') return this.transition('firstShot');
    if (this.state === 'freedom') return this.transition('done');
    return false;
  }

  notifyCamera(kind: 'pan' | 'zoom' | 'reset'): boolean {
    if (this.state !== 'camera') return false;
    const prev = this.cameraChecks[kind];
    this.cameraChecks[kind] = true;
    const { pan, zoom, reset } = this.cameraChecks;
    const completed = Number(pan) + Number(zoom) + Number(reset);
    if ((pan && zoom) || completed >= 2) {
      return this.transition('firstShot');
    }
    return !prev;
  }

  notifySelect(kinds: readonly SquadKind[], source?: 'card' | 'all' | 'world'): boolean {
    if (this.state === 'firstShot') {
      if (this.showingVolley) return false;
      if (kinds.includes('archer')) {
        const wasSelected = this.firstShotChecks.archerSelected;
        const changed = !wasSelected || this.nudgeActive;
        this.firstShotChecks.archerSelected = true;
        this.nudgeActive = false;
        if (!wasSelected) this.enqueueGlide('archerAim');
        return changed;
      }
      const changed = !this.nudgeActive;
      this.nudgeActive = true;
      return changed;
    }

    if (this.state === 'tactics') {
      if (kinds.includes('spear')) {
        const wasSelected = this.tacticsChecks.spearSelected;
        const changed = !wasSelected || this.nudgeActive;
        this.tacticsChecks.spearSelected = true;
        this.nudgeActive = false;
        if (!wasSelected) this.enqueueGlide('spear');
        return changed;
      }
      const changed = !this.nudgeActive;
      this.nudgeActive = true;
      return changed;
    }

    if (this.state === 'army') {
      if (source === 'all') {
        const changed = !this.armyChecks.selectAll || this.nudgeActive;
        this.armyChecks.selectAll = true;
        this.nudgeActive = false;
        if (this.isArmyComplete()) return this.transition('ability');
        return changed;
      }
      if (kinds.length >= 2) {
        const changed = !this.armyChecks.wing || this.nudgeActive;
        this.armyChecks.wing = true;
        this.nudgeActive = false;
        if (this.isArmyComplete()) return this.transition('ability');
        return changed;
      }
      return false;
    }

    return false;
  }

  notifyWing(): boolean {
    if (this.state !== 'army') return false;
    const changed = !this.armyChecks.wing || this.nudgeActive;
    this.armyChecks.wing = true;
    this.nudgeActive = false;
    if (this.isArmyComplete()) return this.transition('ability');
    return changed;
  }

  notifyOrder(kind: 'move' | 'attack'): boolean {
    if (this.state === 'firstShot') {
      if (this.showingVolley) return false;
      if (this.firstShotChecks.archerSelected && kind === 'attack') {
        this.firstShotChecks.attacked = true;
        this.showingVolley = true;
        this.volleyElapsed = 0;
        this.nudgeActive = false;
        this.enqueueGlide('enemyHit');
        return true;
      }
      const changed = !this.nudgeActive;
      this.nudgeActive = true;
      return changed;
    }

    if (this.state === 'tactics') {
      if (this.tacticsChecks.spearSelected) {
        this.tacticsChecks.ordered = true;
        return this.transition('army');
      }
      const changed = !this.nudgeActive;
      this.nudgeActive = true;
      return changed;
    }

    return false;
  }

  notifyPause(): boolean {
    if (this.state !== 'army') return false;
    const changed = !this.armyChecks.paused || this.nudgeActive;
    this.armyChecks.paused = true;
    this.nudgeActive = false;
    if (this.isArmyComplete()) return this.transition('ability');
    return changed;
  }

  notifyAbility(name: AbilityName): boolean {
    if (this.state !== 'ability') return false;
    if (name === 'uran') {
      this.pendingUranFlash = true;
      return this.transition('freedom');
    }
    const changed = !this.nudgeActive;
    this.nudgeActive = true;
    return changed;
  }

  update(dt: number): boolean {
    const step = Math.max(0, dt);
    if (this.state === 'firstShot' && this.showingVolley) {
      this.volleyElapsed += step;
      if (this.volleyElapsed + TIME_EPS >= VOLLEY_DURATION) {
        return this.transition('tactics');
      }
      return false;
    }
    if (this.state === 'freedom') {
      this.freedomElapsed += step;
      if (this.freedomElapsed + TIME_EPS >= FREEDOM_DURATION) {
        return this.transition('done');
      }
      return false;
    }
    return false;
  }

  skip(): boolean {
    if (!this.active) return false;
    this.enqueueGlide('reset');
    return this.transition('done');
  }

  private isArmyComplete(): boolean {
    return this.armyChecks.selectAll && this.armyChecks.wing && this.armyChecks.paused;
  }

  hudMask(): TutorialHudMask {
    switch (this.state) {
      case 'intro':
        return {
          showTop: false,
          showSquads: false,
          highlightSquadKind: null,
          showCommanders: false,
          showAbilities: false,
          highlightAbility: null,
          showCamera: false,
          highlightCamera: false,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: true,
        };
      case 'camera':
        return {
          showTop: false,
          showSquads: false,
          highlightSquadKind: null,
          showCommanders: false,
          showAbilities: false,
          highlightAbility: null,
          showCamera: true,
          highlightCamera: true,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: true,
        };
      case 'firstShot':
        return {
          showTop: true,
          showSquads: true,
          highlightSquadKind: this.firstShotChecks.archerSelected ? null : 'archer',
          showCommanders: false,
          showAbilities: false,
          highlightAbility: null,
          showCamera: true,
          highlightCamera: false,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: true,
        };
      case 'tactics':
        return {
          showTop: true,
          showSquads: true,
          highlightSquadKind: this.tacticsChecks.spearSelected ? null : 'spear',
          showCommanders: false,
          showAbilities: false,
          highlightAbility: null,
          showCamera: true,
          highlightCamera: false,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: true,
        };
      case 'army': {
        const highlightAllBtn = !this.armyChecks.selectAll;
        const highlightCommanders = this.armyChecks.selectAll && !this.armyChecks.wing;
        const highlightPause = this.armyChecks.selectAll && this.armyChecks.wing && !this.armyChecks.paused;
        return {
          showTop: true,
          showSquads: true,
          highlightSquadKind: null,
          showCommanders: true,
          showAbilities: false,
          highlightAbility: null,
          showCamera: true,
          highlightCamera: false,
          highlightAllBtn,
          highlightCommanders,
          highlightPause,
          active: true,
        };
      }
      case 'ability':
        return {
          showTop: true,
          showSquads: true,
          highlightSquadKind: null,
          showCommanders: true,
          showAbilities: true,
          highlightAbility: 'uran',
          showCamera: true,
          highlightCamera: false,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: true,
        };
      case 'freedom':
      case 'done':
        return {
          showTop: true,
          showSquads: true,
          highlightSquadKind: null,
          showCommanders: true,
          showAbilities: true,
          highlightAbility: null,
          showCamera: true,
          highlightCamera: false,
          highlightAllBtn: false,
          highlightCommanders: false,
          highlightPause: false,
          active: false,
        };
    }
  }
}

function nearestSquad(
  candidates: readonly TutorialSquadSnapshot[],
  originX: number,
  originZ: number,
): TutorialSquadSnapshot | null {
  let best: TutorialSquadSnapshot | null = null;
  let bestDist = Infinity;
  for (const s of candidates) {
    const dx = s.x - originX;
    const dz = s.z - originZ;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      best = s;
    }
  }
  return best;
}

/**
 * Вычисляет 3D-позиции маркеров поля боя для этапов 3 (firstShot) и 4 (tactics).
 * Чистая функция — удобно проверять в unit-тестах без WebGL и DOM.
 */
export function computeTutorialMarkers(
  flow: Pick<TutorialFlow, 'state' | 'firstShotChecks' | 'tacticsChecks' | 'showingVolley'>,
  squads: readonly TutorialSquadSnapshot[],
): TutorialWorldMarkerSpec[] {
  if (flow.state !== 'firstShot' && flow.state !== 'tactics') return [];

  const alive = squads.filter((s) => s.alive);
  if (!alive.length) return [];

  const archers = alive.filter((s) => s.team === 'player' && s.kind === 'archer');
  const spears = alive.filter((s) => s.team === 'player' && s.kind === 'spear');
  const enemies = alive.filter((s) => s.team === 'enemy');
  const enemyCavalry = enemies.filter((s) => s.kind === 'batyr');

  const markers: TutorialWorldMarkerSpec[] = [];

  if (flow.state === 'firstShot') {
    const archer = archers[0] ?? null;
    if (archer) {
      if (!flow.showingVolley) {
        markers.push({
          id: 'archers',
          variant: 'archer',
          symbol: '↓',
          labelKey: 'archers',
          x: archer.x,
          y: (archer.y ?? 0) + 2.8,
          z: archer.z,
          active: !flow.firstShotChecks.archerSelected,
        });
      }
      const enemy = nearestSquad(enemies, archer.x, archer.z);
      if (enemy) {
        markers.push({
          id: 'attackEnemy',
          variant: 'enemy',
          symbol: '◎',
          labelKey: 'attackEnemy',
          x: enemy.x,
          y: (enemy.y ?? 0) + 2.8,
          z: enemy.z,
          active: flow.firstShotChecks.archerSelected || flow.showingVolley,
        });
      }
    } else if (enemies[0]) {
      markers.push({
        id: 'attackEnemy',
        variant: 'enemy',
        symbol: '◎',
        labelKey: 'attackEnemy',
        x: enemies[0].x,
        y: (enemies[0].y ?? 0) + 2.8,
        z: enemies[0].z,
        active: true,
      });
    }
    return markers;
  }

  // Stage 4: tactics
  const spear = spears[0] ?? null;
  const anchor = archers[0] ?? spear;
  const refEnemy = anchor
    ? nearestSquad(enemyCavalry.length ? enemyCavalry : enemies, anchor.x, anchor.z)
    : enemyCavalry[0] ?? enemies[0] ?? null;

  if (spear) {
    markers.push({
      id: 'spears',
      variant: 'spear',
      symbol: '↓',
      labelKey: 'spears',
      x: spear.x,
      y: (spear.y ?? 0) + 2.8,
      z: spear.z,
      active: !flow.tacticsChecks.spearSelected,
    });
  }

  const cavalryTarget = anchor ? nearestSquad(enemyCavalry, anchor.x, anchor.z) : enemyCavalry[0] ?? null;
  if (cavalryTarget) {
    markers.push({
      id: 'enemyCavalry',
      variant: 'cavalry',
      symbol: '!',
      labelKey: 'enemyCavalry',
      x: cavalryTarget.x,
      y: (cavalryTarget.y ?? 0) + 3.2,
      z: cavalryTarget.z,
      active: true,
    });
  }

  if (anchor) {
    let dirX = 0;
    let dirZ = -1;
    if (refEnemy) {
      const dx = refEnemy.x - anchor.x;
      const dz = refEnemy.z - anchor.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.01) {
        dirX = dx / len;
        dirZ = dz / len;
      }
    }
    markers.push({
      id: 'moveHere',
      variant: 'intercept',
      symbol: '↓',
      labelKey: 'moveHere',
      x: anchor.x + dirX * INTERCEPT_DISTANCE,
      y: anchor.y ?? 0,
      z: anchor.z + dirZ * INTERCEPT_DISTANCE,
      active: flow.tacticsChecks.spearSelected,
    });
  }

  return markers;
}

export interface TutorialDeps {
  initialStage?: TutorialStage;
  onMaskChange(mask: TutorialHudMask): void;
  onBattlePauseHint(shouldPause: boolean): void;
  onCameraFocus?(kind: 'center' | 'archer' | 'spear' | 'reset'): void;
  onCameraGlide?(cue: TutorialCameraCue): void;
  onSpeak?(stage: string): void;
  onUranFlash?(): void;
  toScreen?: TutorialToScreen;
  getSquads?: () => readonly TutorialSquadSnapshot[];
  onComplete?(): void;
}

export interface TutorialView {
  el: HTMLElement;
  readonly active: boolean;
  readonly battleTimeScale: number;
  notifySelect(kinds: readonly SquadKind[], source?: 'card' | 'all' | 'world'): void;
  notifyWing(): void;
  notifyOrder(kind: 'move' | 'attack'): void;
  notifyCamera(kind: 'pan' | 'zoom' | 'reset'): void;
  notifyPause(): void;
  notifyAbility(name: AbilityName): void;
  update(dt: number): void;
  refreshLanguage(): void;
  skip(): void;
  stop(): void;
  dispose(): void;
  destroy(): void;
}

interface KeycapSpec {
  label: string;
  done?: boolean;
  active?: boolean;
}

interface MarkerNode {
  el: HTMLElement;
  labelEl: HTMLElement;
  lastLabel: string;
  lastTransform: string;
  shown: boolean;
  active: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function stageKeycaps(stage: TutorialStage, flow: TutorialFlow): HTMLElement | null {
  let caps: KeycapSpec[] = [];
  if (stage === 'camera') {
    const nextPan = !flow.cameraChecks.pan;
    const nextZoom = flow.cameraChecks.pan && !flow.cameraChecks.zoom;
    const nextReset = flow.cameraChecks.pan && flow.cameraChecks.zoom && !flow.cameraChecks.reset;
    caps = [
      { label: '↑↓←→', done: flow.cameraChecks.pan, active: nextPan },
      { label: '+ −', done: flow.cameraChecks.zoom, active: nextZoom },
      { label: '⟲', done: flow.cameraChecks.reset, active: nextReset },
    ];
  } else if (stage === 'firstShot') {
    caps = [
      {
        label: '3',
        done: flow.firstShotChecks.archerSelected,
        active: !flow.firstShotChecks.archerSelected,
      },
      {
        label: '◎',
        done: flow.firstShotChecks.attacked,
        active: flow.firstShotChecks.archerSelected && !flow.showingVolley,
      },
    ];
  } else if (stage === 'tactics') {
    caps = [
      {
        label: '2',
        done: flow.tacticsChecks.spearSelected,
        active: !flow.tacticsChecks.spearSelected,
      },
      {
        label: '↓',
        done: flow.tacticsChecks.ordered,
        active: flow.tacticsChecks.spearSelected,
      },
    ];
  } else if (stage === 'army') {
    const needAll = !flow.armyChecks.selectAll;
    const needPause = flow.armyChecks.selectAll && flow.armyChecks.wing && !flow.armyChecks.paused;
    caps = [
      { label: 'A', done: flow.armyChecks.selectAll, active: needAll },
      { label: 'Space', done: flow.armyChecks.paused, active: needPause },
    ];
  }
  if (!caps.length) return null;
  return h(
    'div',
    { class: 'tut-keys' },
    ...caps.map((cap) => {
      const cls = `tut-key${cap.done ? ' done' : ''}${cap.active ? ' active' : ''}`;
      return h('kbd', { class: cls, text: cap.label });
    }),
  );
}

function checkItem(label: string, done: boolean, active = false): HTMLLIElement {
  return h(
    'li',
    { class: `tut-check${done ? ' done' : ''}${active ? ' active' : ''}` },
    h('span', { class: 'tut-check-mark', 'aria-hidden': 'true', text: '✓' }),
    h('span', { text: label }),
  );
}

function buildRpsStrip(): HTMLElement {
  return h(
    'div',
    { class: 'tut-rps' },
    h(
      'div',
      { class: 'tut-rps-head' },
      h('span', { class: 'tut-rps-title', text: t(TUTORIAL.rpsTitle) }),
      h('span', { class: 'tut-rps-cycle', 'aria-hidden': 'true', text: '🏹 › 🛡️ › 🐎 › 🏹' }),
    ),
    h(
      'div',
      { class: 'tut-rps-badges' },
      ...RPS_BADGES.map(({ strongIcon, weakIcon, rowIndex }) => {
        const row = TUTORIAL.rpsRows[rowIndex];
        return h(
          'span',
          {
            class: 'tut-rps-chip',
            title: `${t(row.strong)} › ${t(row.weak)}`,
          },
          h('span', { class: 'tut-rps-ico', 'aria-hidden': 'true', text: strongIcon }),
          h('span', { class: 'tut-rps-strong', text: t(row.strong) }),
          h('span', { class: 'tut-rps-arrow', 'aria-hidden': 'true', text: '›' }),
          h('span', { class: 'tut-rps-ico', 'aria-hidden': 'true', text: weakIcon }),
        );
      }),
    ),
  );
}

const RIGHT_CLICK_MOUSE_SVG = `<svg viewBox="0 0 92 132" width="92" height="132" aria-hidden="true">
  <defs>
    <linearGradient id="tutMouseBody" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#222a36"/>
      <stop offset="100%" stop-color="#0e131b"/>
    </linearGradient>
    <linearGradient id="tutRmbGlow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffe194"/>
      <stop offset="45%" stop-color="#ef6c48"/>
      <stop offset="100%" stop-color="#c63226"/>
    </linearGradient>
    <filter id="tutRmbBlur" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect x="14" y="10" width="64" height="110" rx="32" fill="url(#tutMouseBody)" stroke="rgba(240,224,186,0.72)" stroke-width="2.5"/>
  <path class="tut-mouse-rmb-fill" d="M46 11.5 L46 57 L76.5 57 L76.5 42 A30.5 30.5 0 0 0 46 11.5 Z" fill="url(#tutRmbGlow)" filter="url(#tutRmbBlur)"/>
  <line x1="46" y1="11.5" x2="46" y2="57" stroke="rgba(240,224,186,0.6)" stroke-width="2"/>
  <line x1="15.5" y1="57" x2="76.5" y2="57" stroke="rgba(240,224,186,0.55)" stroke-width="2"/>
  <rect x="42" y="25" width="8" height="20" rx="4" fill="#18202b" stroke="rgba(240,224,186,0.78)" stroke-width="1.8"/>
  <path class="tut-mouse-rmb-arc" d="M64 20 Q74 14 79 25" fill="none" stroke="#ffd87d" stroke-width="2.6" stroke-linecap="round"/>
  <path class="tut-mouse-rmb-arc delay" d="M68 12 Q84 4 87 22" fill="none" stroke="#ff7c54" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const RIGHT_CLICK_MOVE_MOUSE_SVG = `<svg viewBox="0 0 92 132" width="92" height="132" aria-hidden="true">
  <defs>
    <linearGradient id="tutMouseBodyMove" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#222a36"/>
      <stop offset="100%" stop-color="#0e131b"/>
    </linearGradient>
    <linearGradient id="tutMoveGlow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#eaffc9"/>
      <stop offset="48%" stop-color="#7ec45c"/>
      <stop offset="100%" stop-color="#3c8744"/>
    </linearGradient>
    <filter id="tutMoveBlur" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect x="14" y="10" width="64" height="110" rx="32" fill="url(#tutMouseBodyMove)" stroke="rgba(218,242,196,0.72)" stroke-width="2.5"/>
  <path class="tut-mouse-rmb-fill" d="M46 11.5 L46 57 L76.5 57 L76.5 42 A30.5 30.5 0 0 0 46 11.5 Z" fill="url(#tutMoveGlow)" filter="url(#tutMoveBlur)"/>
  <line x1="46" y1="11.5" x2="46" y2="57" stroke="rgba(226,244,210,0.6)" stroke-width="2"/>
  <line x1="15.5" y1="57" x2="76.5" y2="57" stroke="rgba(226,244,210,0.55)" stroke-width="2"/>
  <rect x="42" y="25" width="8" height="20" rx="4" fill="#18202b" stroke="rgba(226,244,210,0.78)" stroke-width="1.8"/>
  <path class="tut-mouse-rmb-arc" d="M64 20 Q74 14 79 25" fill="none" stroke="#c8f29e" stroke-width="2.6" stroke-linecap="round"/>
  <path class="tut-mouse-rmb-arc delay" d="M68 12 Q84 4 87 22" fill="none" stroke="#7ec45c" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const LEFT_CLICK_MOUSE_SVG = `<svg viewBox="0 0 92 132" width="92" height="132" aria-hidden="true">
  <defs>
    <linearGradient id="tutMouseBodyLmb" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#222a36"/>
      <stop offset="100%" stop-color="#0e131b"/>
    </linearGradient>
    <linearGradient id="tutLmbGlow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4c4"/>
      <stop offset="48%" stop-color="#f2bd4e"/>
      <stop offset="100%" stop-color="#b57a1c"/>
    </linearGradient>
    <filter id="tutLmbBlur" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect x="14" y="10" width="64" height="110" rx="32" fill="url(#tutMouseBodyLmb)" stroke="rgba(240,224,186,0.72)" stroke-width="2.5"/>
  <path class="tut-mouse-rmb-fill" d="M46 11.5 L46 57 L15.5 57 L15.5 42 A30.5 30.5 0 0 1 46 11.5 Z" fill="url(#tutLmbGlow)" filter="url(#tutLmbBlur)"/>
  <line x1="46" y1="11.5" x2="46" y2="57" stroke="rgba(240,224,186,0.6)" stroke-width="2"/>
  <line x1="15.5" y1="57" x2="76.5" y2="57" stroke="rgba(240,224,186,0.55)" stroke-width="2"/>
  <rect x="42" y="25" width="8" height="20" rx="4" fill="#18202b" stroke="rgba(240,224,186,0.78)" stroke-width="1.8"/>
  <path class="tut-mouse-rmb-arc" d="M28 20 Q18 14 13 25" fill="none" stroke="#ffe194" stroke-width="2.6" stroke-linecap="round"/>
  <path class="tut-mouse-rmb-arc delay" d="M24 12 Q8 4 5 22" fill="none" stroke="#f2bd4e" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const SCROLL_MOUSE_SVG = `<svg viewBox="0 0 92 132" width="92" height="132" aria-hidden="true">
  <defs>
    <linearGradient id="tutMouseBodyScroll" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#222a36"/>
      <stop offset="100%" stop-color="#0e131b"/>
    </linearGradient>
    <linearGradient id="tutWheelGlow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff4c4"/>
      <stop offset="50%" stop-color="#f2bd4e"/>
      <stop offset="100%" stop-color="#b57a1c"/>
    </linearGradient>
  </defs>
  <rect x="14" y="10" width="64" height="110" rx="32" fill="url(#tutMouseBodyScroll)" stroke="rgba(240,224,186,0.72)" stroke-width="2.5"/>
  <line x1="46" y1="11.5" x2="46" y2="57" stroke="rgba(240,224,186,0.45)" stroke-width="2"/>
  <line x1="15.5" y1="57" x2="76.5" y2="57" stroke="rgba(240,224,186,0.45)" stroke-width="2"/>
  <rect class="tut-mouse-wheel" x="40" y="21" width="12" height="26" rx="6" fill="url(#tutWheelGlow)" stroke="#fff3cf" stroke-width="1.8"/>
  <path class="tut-wheel-arrow up" d="M39 14 L46 6 L53 14" fill="none" stroke="#ffd87d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  <path class="tut-wheel-arrow down" d="M39 54 L46 62 L53 54" fill="none" stroke="#ffd87d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function buildBigDots(doneFlags: readonly boolean[]): HTMLElement {
  return h(
    'div',
    { class: 'tut-big-dots', 'aria-hidden': 'true' },
    ...doneFlags.map((done, i) => {
      const active = !done && doneFlags.slice(0, i).every(Boolean);
      return h('span', { class: `tut-big-dot${done ? ' done' : ''}${active ? ' active' : ''}` });
    }),
  );
}

function buildBigKey(
  label: string,
  pillText: string,
  stepId: string,
  opts: {
    extraKeyClass?: string;
    dots?: readonly boolean[];
    onClick?: () => void;
  } = {},
): HTMLElement {
  const keyCls = `tut-big-key${opts.extraKeyClass ? ` ${opts.extraKeyClass}` : ''}`;
  const keyNode = opts.onClick
    ? h(
        'button',
        {
          class: `${keyCls} is-clickable tut-btn-primary`,
          type: 'button',
          on: {
            click: (e) => {
              e.stopPropagation();
              opts.onClick?.();
            },
          },
        },
        h('span', { class: 'tut-big-key-cap', text: label }),
      )
    : h(
        'div',
        { class: keyCls, 'aria-hidden': 'true' },
        h('span', { class: 'tut-big-key-cap', text: label }),
      );

  return h(
    'div',
    {
      class: `tut-big-prompt is-key${opts.onClick ? ' is-interactive' : ''}`,
      'aria-live': 'polite',
      'data-cinema-step': stepId,
    },
    h('div', { class: `tut-big-key-stage${opts.extraKeyClass ? ` ${opts.extraKeyClass}` : ''}` },
      h('span', { class: 'tut-big-ring', 'aria-hidden': 'true' }),
      h('span', { class: 'tut-big-ring ring-2', 'aria-hidden': 'true' }),
      keyNode,
    ),
    h('div', { class: 'tut-big-pill', text: pillText }),
    opts.dots ? buildBigDots(opts.dots) : null,
  );
}

function buildBigMouse(
  svg: string,
  pillText: string,
  stepId: string,
  variant: 'rmb' | 'move' | 'lmb' | 'scroll',
  opts: { subHint?: string; dots?: readonly boolean[] } = {},
): HTMLElement {
  const mouseArt = h('div', { class: `tut-big-mouse-art is-${variant}`, 'aria-hidden': 'true' });
  mouseArt.innerHTML = svg;
  return h(
    'div',
    { class: `tut-big-prompt is-mouse is-${variant}`, 'aria-live': 'polite', 'data-cinema-step': stepId },
    h('div', { class: `tut-big-mouse is-${variant}` },
      h('span', { class: `tut-big-ring ${variant}`, 'aria-hidden': 'true' }),
      h('span', { class: `tut-big-ring ${variant} ring-2`, 'aria-hidden': 'true' }),
      mouseArt,
    ),
    h('div', { class: `tut-big-pill ${variant}`, text: pillText }),
    opts.subHint ? h('div', { class: 'tut-big-subhint', text: opts.subHint }) : null,
    opts.dots ? buildBigDots(opts.dots) : null,
  );
}

function buildBigArrows(pillText: string, dots: readonly boolean[]): HTMLElement {
  const key = (dir: string, cls: string) =>
    h('span', { class: `tut-arrow-key ${cls}`, 'aria-hidden': 'true', text: dir });
  return h(
    'div',
    { class: 'tut-big-prompt is-arrows', 'aria-live': 'polite', 'data-cinema-step': 'arrows' },
    h('div', { class: 'tut-big-arrows' },
      h('span', { class: 'tut-big-ring arrows', 'aria-hidden': 'true' }),
      h('div', { class: 'tut-arrow-row top' }, key('↑', 'dir-up')),
      h('div', { class: 'tut-arrow-row bottom' },
        key('←', 'dir-left'),
        key('↓', 'dir-down'),
        key('→', 'dir-right'),
      ),
    ),
    h('div', { class: 'tut-big-pill', text: pillText }),
    buildBigDots(dots),
  );
}

function buildBigAbility(pillText: string): HTMLElement {
  return h(
    'div',
    { class: 'tut-big-prompt is-ability', 'aria-live': 'polite', 'data-cinema-step': 'uran' },
    h('div', { class: 'tut-big-ability-wrap' },
      h('div', { class: 'tut-big-ability-stage' },
        h('span', { class: 'tut-big-ring ability', 'aria-hidden': 'true' }),
        h('span', { class: 'tut-big-ring ability ring-2', 'aria-hidden': 'true' }),
        h('div', { class: 'tut-big-ability' },
          h('img', {
            src: ABILITY_ART.uran,
            alt: pillText,
            draggable: 'false',
            decoding: 'async',
          }),
        ),
      ),
      h('span', { class: 'tut-big-ability-arrow', 'aria-hidden': 'true', text: '➜' }),
    ),
    h('div', { class: 'tut-big-pill', text: pillText }),
  );
}

function renderCinemaStage(
  stage: TutorialStage,
  flow: TutorialFlow,
  isStageChange: boolean,
  onSkip: () => void,
  onAdvance: () => void,
): { nodes: HTMLElement[]; freedomBarEl: HTMLElement | null } {
  const idx = flow.stageIndex;
  const total = TUTORIAL_STAGES.length;
  const vignette = h('div', { class: 'tut-cinema-vignette', 'aria-hidden': 'true' });

  const pips = h(
    'div',
    { class: 'tut-cinema-pips', 'aria-hidden': 'true' },
    ...TUTORIAL_STAGES.map((_, i) => {
      const step = i + 1;
      const cls = step < idx ? 'tut-pip done' : step === idx ? 'tut-pip current' : 'tut-pip';
      return h('span', { class: cls });
    }),
  );

  const nextTopBtn = stage === 'camera'
    ? h('button', {
        class: 'tut-btn-skip tut-cinema-next tut-btn-primary',
        type: 'button',
        text: t(TUTORIAL.next),
        on: {
          click: (e) => {
            e.stopPropagation();
            onAdvance();
            nextTopBtn?.blur();
          },
        },
      })
    : null;

  const skipBtn = h('button', {
    class: 'tut-btn-skip tut-cinema-skip',
    type: 'button',
    text: t(TUTORIAL.skip),
    on: {
      click: (e) => {
        e.stopPropagation();
        onSkip();
        skipBtn.blur();
      },
    },
  });

  const top = h(
    'div',
    { class: 'tut-cinema-top' },
    h('span', { class: 'tut-cinema-step', text: `${idx}/${total}` }),
    pips,
    nextTopBtn,
    skipBtn,
  );

  let bigPrompt: HTMLElement | null = null;
  let captionText = '';
  let subExtra: HTMLElement | null = null;
  let freedomBarEl: HTMLElement | null = null;
  let freedomBtn: HTMLButtonElement | null = null;

  switch (stage) {
    case 'intro':
      captionText = t(TUTORIAL.cinema.introCaption);
      bigPrompt = buildBigKey('ENTER ↵', t(TUTORIAL.cinema.startBtn), 'enter', {
        extraKeyClass: 'wide',
        onClick: onAdvance,
      });
      break;
    case 'camera': {
      const dots = [flow.cameraChecks.pan, flow.cameraChecks.zoom];
      if (!flow.cameraChecks.pan) {
        captionText = t(TUTORIAL.cinema.camPan);
        bigPrompt = buildBigArrows(t(TUTORIAL.cinema.camPanPill), dots);
      } else {
        captionText = t(TUTORIAL.cinema.camZoom);
        bigPrompt = buildBigMouse(SCROLL_MOUSE_SVG, t(TUTORIAL.cinema.camZoomPill), 'scroll', 'scroll', { dots });
      }
      break;
    }
    case 'firstShot':
      if (flow.showingVolley) {
        captionText = t(TUTORIAL.cinema.volleyHit);
        bigPrompt = h(
          'div',
          { class: 'tut-big-prompt is-success', 'aria-live': 'polite', 'data-cinema-step': 'volley' },
          h('div', { class: 'tut-big-success' },
            h('span', { class: 'tut-big-check', 'aria-hidden': 'true', text: '✓' }),
            h('span', { class: 'tut-big-success-text', text: t(TUTORIAL.cinema.volleyHit) }),
          ),
        );
      } else if (!flow.firstShotChecks.archerSelected) {
        captionText = t(TUTORIAL.cinema.selectArchers);
        bigPrompt = buildBigKey('3', t(TUTORIAL.cinema.pressKey), 'key3');
      } else {
        captionText = t(TUTORIAL.cinema.attackEnemy);
        bigPrompt = buildBigMouse(RIGHT_CLICK_MOUSE_SVG, t(TUTORIAL.cinema.rightClick), 'rmb', 'rmb', {
          subHint: t(TUTORIAL.cinema.zoomHint),
        });
      }
      break;
    case 'tactics':
      subExtra = h('div', { class: 'tut-cinema-rps' }, buildRpsStrip());
      if (!flow.tacticsChecks.spearSelected) {
        captionText = t(TUTORIAL.cinema.selectSpears);
        bigPrompt = buildBigKey('2', t(TUTORIAL.cinema.pressKey), 'key2');
      } else {
        captionText = t(TUTORIAL.cinema.moveSpears);
        bigPrompt = buildBigMouse(RIGHT_CLICK_MOVE_MOUSE_SVG, t(TUTORIAL.cinema.rightClick), 'moveRmb', 'move');
      }
      break;
    case 'army': {
      const dots = [flow.armyChecks.selectAll, flow.armyChecks.wing, flow.armyChecks.paused];
      if (!flow.armyChecks.selectAll) {
        captionText = t(TUTORIAL.cinema.selectAll);
        bigPrompt = buildBigKey('A', t(TUTORIAL.cinema.pressKey), 'keyA', { dots });
      } else if (!flow.armyChecks.wing) {
        captionText = t(TUTORIAL.cinema.selectWing);
        bigPrompt = buildBigMouse(LEFT_CLICK_MOUSE_SVG, t(TUTORIAL.cinema.wingPill), 'wingLmb', 'lmb', {
          subHint: t(TUTORIAL.cinema.leftClick),
          dots,
        });
      } else {
        captionText = t(TUTORIAL.cinema.pauseCaption);
        bigPrompt = buildBigKey(t(TUTORIAL.cinema.spaceKey), t(TUTORIAL.cinema.pausePill), 'space', {
          extraKeyClass: 'spacebar',
          dots,
        });
      }
      break;
    }
    case 'ability':
      captionText = t(TUTORIAL.cinema.uranCaption);
      bigPrompt = buildBigAbility(t(TUTORIAL.cinema.uranPill));
      break;
    case 'freedom': {
      captionText = t(TUTORIAL.cinema.freedomCaption);
      freedomBarEl = h('i', { class: 'tut-freedom-bar' });
      freedomBarEl.style.transform = `scaleX(${1 - flow.freedomProgress})`;
      freedomBtn = h('button', {
        class: 'tut-btn-primary tut-cinema-done-btn',
        type: 'button',
        text: t(TUTORIAL.doneBtn),
        on: {
          click: (e) => {
            e.stopPropagation();
            onAdvance();
            freedomBtn?.blur();
          },
        },
      });
      subExtra = h('div', { class: 'tut-cinema-freedom-track', 'aria-hidden': 'true' }, freedomBarEl);
      break;
    }
  }

  const subBar = h(
    'div',
    { class: `tut-cinema-sub${stage === 'freedom' ? ' is-freedom' : ''}${isStageChange ? ' enter' : ''}` },
    h('div', { class: 'tut-cinema-avatar' },
      h('img', {
        src: KHAN_ART.kerey,
        alt: t(TUTORIAL.mentorName),
        draggable: 'false',
        decoding: 'async',
      }),
    ),
    h('span', { class: 'tut-cinema-caption', text: captionText }),
    freedomBtn,
  );

  const subStack = h(
    'div',
    { class: 'tut-cinema-sub-stack', 'data-stage': stage },
    subBar,
    subExtra,
  );

  const nodes: HTMLElement[] = [vignette, top, subStack];
  if (bigPrompt) nodes.push(bigPrompt);
  return { nodes, freedomBarEl };
}

/** DOM-представление интерактивного обучения: компактная полоска ментора + 3D-маркеры на поле боя. */
export function createTutorial(deps: TutorialDeps): TutorialView {
  const flow = new TutorialFlow(deps.initialStage ?? 'intro');
  const el = h('div', { class: 'tutorial' });
  const worldLayer = h('div', { class: 'tut-world-layer', 'aria-hidden': 'true' });
  const markers = new Map<TutorialMarkerId, MarkerNode>();

  if (typeof document !== 'undefined' && document.body) {
    document.body.append(worldLayer);
  }

  let renderedState: TutorialState | null = null;
  let freedomBarEl: HTMLElement | null = null;
  let completed = false;
  let destroyed = false;

  function teardownWorldLayer(): void {
    markers.clear();
    worldLayer.replaceChildren();
    worldLayer.remove();
  }

  function flushSideEffects(): void {
    const glides = flow.consumeCameraGlides();
    for (const cue of glides) deps.onCameraGlide?.(cue);
    if (flow.consumeUranFlash()) deps.onUranFlash?.();
  }

  function getOrCreateMarker(spec: TutorialWorldMarkerSpec): MarkerNode {
    const existing = markers.get(spec.id);
    if (existing) return existing;

    const ringEl = spec.variant === 'intercept' || spec.variant === 'enemy'
      ? h('span', { class: `tut-marker-ring tut-ring-${spec.variant}`, 'aria-hidden': 'true' })
      : null;
    const glyphEl = h('span', { class: 'tut-marker-glyph', 'aria-hidden': 'true', text: spec.symbol });
    const labelText = t(TUTORIAL.markers[spec.labelKey]);
    const labelEl = h('span', { class: 'tut-marker-label', text: labelText });
    const badgeEl = h('div', { class: 'tut-marker-badge' }, glyphEl, labelEl);
    const anchorEl = h('div', { class: 'tut-marker-anchor' }, ringEl, badgeEl);
    const rootEl = h(
      'div',
      {
        class: `tut-marker tut-marker-${spec.variant}${spec.active ? ' active' : ' is-muted'}`,
        'data-marker': spec.id,
      },
      anchorEl,
    );
    worldLayer.append(rootEl);

    const node: MarkerNode = {
      el: rootEl,
      labelEl,
      lastLabel: labelText,
      lastTransform: '',
      shown: true,
      active: spec.active,
    };
    markers.set(spec.id, node);
    return node;
  }

  function updateWorldMarkers(): void {
    if (destroyed || flow.state === 'done') {
      if (markers.size > 0) {
        for (const node of markers.values()) {
          node.el.style.display = 'none';
          node.shown = false;
        }
      }
      return;
    }

    const toScreen = deps.toScreen;
    const getSquads = deps.getSquads;
    if (!toScreen || !getSquads) {
      for (const node of markers.values()) {
        if (node.shown) {
          node.el.style.display = 'none';
          node.shown = false;
        }
      }
      return;
    }

    const specs = computeTutorialMarkers(flow, getSquads());
    const visibleIds = new Set<TutorialMarkerId>();

    for (const spec of specs) {
      const pt = toScreen(spec.x, spec.y, spec.z);
      const valid = Boolean(pt && pt.visible && Number.isFinite(pt.x) && Number.isFinite(pt.y));
      if (!valid || !pt) continue;

      visibleIds.add(spec.id);
      const node = getOrCreateMarker(spec);
      if (!node.shown) {
        node.el.style.display = '';
        node.shown = true;
      }

      const nextLabel = t(TUTORIAL.markers[spec.labelKey]);
      if (nextLabel !== node.lastLabel) {
        node.lastLabel = nextLabel;
        node.labelEl.textContent = nextLabel;
      }

      if (spec.active !== node.active) {
        node.active = spec.active;
        node.el.classList.toggle('active', spec.active);
        node.el.classList.toggle('is-muted', !spec.active);
      }

      const tx = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
      if (tx !== node.lastTransform) {
        node.lastTransform = tx;
        node.el.style.transform = tx;
      }
    }

    for (const [id, node] of markers) {
      if (!visibleIds.has(id) && node.shown) {
        node.el.style.display = 'none';
        node.shown = false;
      }
    }
  }

  function sync(prevState: TutorialState): void {
    flushSideEffects();
    deps.onMaskChange(flow.hudMask());
    if (flow.state === prevState) return;
    deps.onBattlePauseHint(flow.freezeCombat);
    const focus = STAGE_FOCUS[flow.state];
    if (focus && !deps.onCameraGlide) deps.onCameraFocus?.(focus);
    if (flow.state !== 'done') {
      deps.onSpeak?.(flow.state);
    } else {
      teardownWorldLayer();
      if (!completed) {
        completed = true;
        deps.onComplete?.();
      }
    }
  }

  function render(): void {
    freedomBarEl = null;
    if (flow.state === 'done') {
      renderedState = 'done';
      el.replaceChildren();
      el.hidden = true;
      return;
    }

    const stage = flow.state;
    const isStageChange = renderedState !== stage;
    renderedState = stage;
    el.hidden = false;

    const cinema = renderCinemaStage(
      stage,
      flow,
      isStageChange,
      () => applyEvent(() => flow.skip()),
      () => applyEvent(() => flow.advance()),
    );
    freedomBarEl = cinema.freedomBarEl;
    el.replaceChildren(...cinema.nodes);
  }

  function applyEvent(fn: () => boolean): void {
    if (destroyed) return;
    const prevState = flow.state;
    if (!fn()) return;
    sync(prevState);
    render();
    updateWorldMarkers();
  }

  function disposeInternal(): void {
    if (destroyed) return;
    destroyed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
    }
    freedomBarEl = null;
    renderedState = null;
    teardownWorldLayer();
    el.replaceChildren();
    el.hidden = true;
    el.remove();
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (destroyed || flow.state !== 'intro') return;
    if (e.key !== 'Enter' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isEditableTarget(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    applyEvent(() => flow.advance());
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  flushSideEffects();
  deps.onMaskChange(flow.hudMask());
  deps.onBattlePauseHint(flow.freezeCombat);
  const initialCue = STAGE_CAMERA_CUE[flow.state] ?? 'introSweep';
  if (deps.onCameraGlide) {
    deps.onCameraGlide(initialCue);
  } else {
    deps.onCameraFocus?.(STAGE_FOCUS[flow.state] ?? 'center');
  }
  deps.onSpeak?.(flow.state);
  render();
  updateWorldMarkers();

  return {
    el,
    get active() {
      return !destroyed && flow.active;
    },
    get battleTimeScale() {
      return destroyed ? 1 : flow.battleTimeScale;
    },
    notifySelect(kinds, source) {
      applyEvent(() => flow.notifySelect(kinds, source));
    },
    notifyWing() {
      applyEvent(() => flow.notifyWing());
    },
    notifyOrder(kind) {
      applyEvent(() => flow.notifyOrder(kind));
    },
    notifyCamera(kind) {
      applyEvent(() => flow.notifyCamera(kind));
    },
    notifyPause() {
      applyEvent(() => flow.notifyPause());
    },
    notifyAbility(name) {
      applyEvent(() => flow.notifyAbility(name));
    },
    update(dt) {
      if (destroyed) return;
      const prevState = flow.state;
      if (flow.update(dt)) {
        sync(prevState);
        render();
      } else if (flow.state === 'freedom' && freedomBarEl) {
        freedomBarEl.style.transform = `scaleX(${1 - flow.freedomProgress})`;
      }
      if (flow.state !== 'done') {
        updateWorldMarkers();
      }
    },
    refreshLanguage() {
      if (destroyed) return;
      deps.onMaskChange(flow.hudMask());
      render();
      updateWorldMarkers();
    },
    skip() {
      applyEvent(() => flow.skip());
    },
    stop: disposeInternal,
    dispose: disposeInternal,
    destroy: disposeInternal,
  };
}
