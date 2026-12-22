import { describe, expect, it, vi } from 'vitest';
import { setLang } from './i18n';
import {
  TUTORIAL_STAGES,
  TutorialFlow,
  computeTutorialMarkers,
  createTutorial,
  type TutorialSquadSnapshot,
} from './tutorial';

const SAMPLE_SQUADS: TutorialSquadSnapshot[] = [
  { id: 1, team: 'player', kind: 'archer', x: 0, y: 0, z: 20, alive: true },
  { id: 2, team: 'player', kind: 'spear', x: -10, y: 0, z: 16, alive: true },
  { id: 3, team: 'enemy', kind: 'spear', x: 0, y: 0, z: -2, alive: true },
  { id: 4, team: 'enemy', kind: 'batyr', x: 0, y: 0, z: -20, alive: true },
  { id: 5, team: 'enemy', kind: 'batyr', x: 50, y: 0, z: -50, alive: false },
];

function reachStage(flow: TutorialFlow, target: 'camera' | 'firstShot' | 'tactics' | 'army' | 'ability' | 'freedom'): void {
  flow.advance(); // camera
  if (target === 'camera') return;
  flow.advance(); // firstShot
  if (target === 'firstShot') return;
  flow.notifySelect(['archer'], 'card');
  flow.notifyOrder('attack');
  flow.update(1.6); // tactics
  if (target === 'tactics') return;
  flow.notifySelect(['spear'], 'card');
  flow.notifyOrder('move'); // army
  if (target === 'army') return;
  flow.notifySelect(['archer', 'spear'], 'all');
  flow.notifyWing();
  flow.notifyPause(); // ability
  if (target === 'ability') return;
  flow.notifyAbility('uran'); // freedom
}

class FakeClassList {
  private readonly set = new Set<string>();
  toggle(name: string, force?: boolean): boolean {
    const on = force === undefined ? !this.set.has(name) : force;
    if (on) this.set.add(name);
    else this.set.delete(name);
    return on;
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
  reset(cls: string): void {
    this.set.clear();
    for (const part of cls.split(/\s+/)) {
      if (part) this.set.add(part);
    }
  }
  toString(): string {
    return [...this.set].join(' ');
  }
}

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  style: Record<string, string> = {};
  classList = new FakeClassList();
  hidden = false;
  textContent = '';

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(val: string) {
    this.classList.reset(val);
  }

  setAttribute(name: string, val: string): void {
    this.attributes.set(name, val);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((item) => item !== fn));
  }

  append(...nodes: Array<FakeElement | string>): void {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.textContent += n;
        continue;
      }
      if (n.parentNode) n.remove();
      n.parentNode = this;
      this.children.push(n);
    }
  }

  replaceChildren(...nodes: Array<FakeElement | string>): void {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.textContent = '';
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  blur(): void {
    // no-op
  }

  querySelector(selector: string): FakeElement | null {
    const match = (el: FakeElement): boolean => {
      if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
      if (selector.startsWith('[data-marker="') && selector.endsWith('"]')) {
        const expected = selector.slice('[data-marker="'.length, -2);
        return el.getAttribute('data-marker') === expected;
      }
      if (selector.startsWith('[data-cinema-step="') && selector.endsWith('"]')) {
        const expected = selector.slice('[data-cinema-step="'.length, -2);
        return el.getAttribute('data-cinema-step') === expected;
      }
      return el.tagName.toLowerCase() === selector.toLowerCase();
    };
    for (const child of this.children) {
      if (match(child)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
}

function withFakeDom<T>(fn: (body: FakeElement) => T): T {
  const body = new FakeElement('body');
  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const prevDocument = (globalThis as { document?: unknown }).document;
  const prevWindow = (globalThis as { window?: unknown }).window;

  (globalThis as { document?: unknown }).document = {
    body,
    documentElement: { lang: 'kk', dataset: {} },
    title: '',
    createElement: (tag: string) => new FakeElement(tag),
  };
  (globalThis as { window?: unknown }).window = {
    addEventListener: (type: string, cb: (e: unknown) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(cb);
      winListeners.set(type, list);
    },
    removeEventListener: (type: string, cb: (e: unknown) => void) => {
      const list = winListeners.get(type);
      if (!list) return;
      winListeners.set(type, list.filter((item) => item !== cb));
    },
  };

  try {
    return fn(body);
  } finally {
    (globalThis as { document?: unknown }).document = prevDocument;
    (globalThis as { window?: unknown }).window = prevWindow;
  }
}

describe('TutorialFlow — автомат интерактивного обучения', () => {
  it('проходит все 7 этапов с freezeCombat, 1.6с паузой залпа и 3-шаговым armyChecks', () => {
    const flow = new TutorialFlow();
    expect(flow.state).toBe('intro');
    expect(flow.active).toBe(true);
    expect(flow.stageIndex).toBe(1);
    expect(flow.freezeCombat).toBe(true);
    expect(flow.shouldPauseBattle).toBe(true);
    expect(TUTORIAL_STAGES).toEqual(['intro', 'camera', 'firstShot', 'tactics', 'army', 'ability', 'freedom']);

    // intro -> camera
    expect(flow.advance()).toBe(true);
    expect(flow.state).toBe('camera');
    expect(flow.stageIndex).toBe(2);
    expect(flow.freezeCombat).toBe(true);
    expect(flow.shouldPauseBattle).toBe(true);
    expect(flow.consumeCameraGlides()).toEqual(['overview']);

    // camera -> firstShot (pan + zoom)
    expect(flow.notifyCamera('pan')).toBe(true);
    expect(flow.state).toBe('camera');
    expect(flow.cameraChecks).toEqual({ pan: true, zoom: false, reset: false });
    expect(flow.notifyCamera('pan')).toBe(false);
    expect(flow.notifyCamera('zoom')).toBe(true);
    expect(flow.state).toBe('firstShot');
    expect(flow.stageIndex).toBe(3);
    expect(flow.freezeCombat).toBe(false);
    expect(flow.shouldPauseBattle).toBe(false);
    expect(flow.consumeCameraGlides()).toEqual(['archer']);

    // firstShot: select archer -> attack -> showingVolley (1.6s) -> tactics
    expect(flow.notifySelect(['archer'], 'card')).toBe(true);
    expect(flow.firstShotChecks.archerSelected).toBe(true);
    expect(flow.nudgeActive).toBe(false);
    expect(flow.consumeCameraGlides()).toEqual(['archerAim']);

    expect(flow.notifyOrder('attack')).toBe(true);
    expect(flow.firstShotChecks.attacked).toBe(true);
    expect(flow.showingVolley).toBe(true);
    expect(flow.state).toBe('firstShot');
    expect(flow.consumeCameraGlides()).toEqual(['enemyHit']);

    // Extra events during showingVolley are ignored
    expect(flow.notifySelect(['spear'], 'card')).toBe(false);
    expect(flow.notifyOrder('move')).toBe(false);

    expect(flow.update(1.0)).toBe(false);
    expect(flow.state).toBe('firstShot');
    expect(flow.showingVolley).toBe(true);
    expect(flow.update(0.5)).toBe(false);
    expect(flow.state).toBe('firstShot');
    expect(flow.update(0.1)).toBe(true);
    expect(flow.state).toBe('tactics');
    expect(flow.showingVolley).toBe(false);
    expect(flow.stageIndex).toBe(4);
    expect(flow.consumeCameraGlides()).toEqual(['cavalryThreat']);

    // tactics -> army (spear + move)
    expect(flow.notifySelect(['spear'], 'card')).toBe(true);
    expect(flow.tacticsChecks.spearSelected).toBe(true);
    expect(flow.consumeCameraGlides()).toEqual(['spear']);
    expect(flow.notifyOrder('move')).toBe(true);
    expect(flow.state).toBe('army');
    expect(flow.stageIndex).toBe(5);
    expect(flow.consumeCameraGlides()).toEqual(['reset']);

    // army -> ability (selectAll + wing + pause)
    expect(flow.armyChecks).toEqual({ selectAll: false, wing: false, paused: false });
    expect(flow.notifySelect(['archer', 'spear'], 'all')).toBe(true);
    expect(flow.armyChecks).toEqual({ selectAll: true, wing: false, paused: false });
    expect(flow.state).toBe('army');

    expect(flow.notifyWing()).toBe(true);
    expect(flow.armyChecks).toEqual({ selectAll: true, wing: true, paused: false });
    expect(flow.state).toBe('army');

    expect(flow.notifyPause()).toBe(true);
    expect(flow.armyChecks).toEqual({ selectAll: true, wing: true, paused: true });
    expect(flow.state).toBe('ability');
    expect(flow.stageIndex).toBe(6);

    // ability -> freedom (uran triggers flash flag)
    expect(flow.notifyAbility('feint')).toBe(true);
    expect(flow.state).toBe('ability');
    expect(flow.nudgeActive).toBe(true);
    expect(flow.consumeUranFlash()).toBe(false);

    expect(flow.notifyAbility('uran')).toBe(true);
    expect(flow.consumeUranFlash()).toBe(true);
    expect(flow.consumeUranFlash()).toBe(false);
    expect(flow.state).toBe('freedom');
    expect(flow.stageIndex).toBe(7);
    expect(flow.nudgeActive).toBe(false);
    expect(flow.active).toBe(true);

    // freedom -> done (3.5s)
    expect(flow.update(2.0)).toBe(false);
    expect(flow.state).toBe('freedom');
    expect(flow.update(1.4)).toBe(false);
    expect(flow.state).toBe('freedom');
    expect(flow.update(0.1)).toBe(true);
    expect(flow.state).toBe('done');
    expect(flow.active).toBe(false);
    expect(flow.freezeCombat).toBe(false);
    expect(flow.shouldPauseBattle).toBe(false);
  });

  it('firstShot: неверный отряд и move без attack включают nudge, а skip() прерывает showingVolley', () => {
    const flow = new TutorialFlow();
    reachStage(flow, 'firstShot');

    expect(flow.notifySelect(['spear'], 'card')).toBe(true);
    expect(flow.firstShotChecks.archerSelected).toBe(false);
    expect(flow.nudgeActive).toBe(true);
    expect(flow.notifySelect(['batyr'], 'card')).toBe(false);
    expect(flow.notifyOrder('attack')).toBe(false);

    expect(flow.notifySelect(['archer'], 'card')).toBe(true);
    expect(flow.firstShotChecks.archerSelected).toBe(true);
    expect(flow.nudgeActive).toBe(false);

    expect(flow.notifyOrder('move')).toBe(true);
    expect(flow.nudgeActive).toBe(true);
    expect(flow.state).toBe('firstShot');

    expect(flow.notifyOrder('attack')).toBe(true);
    expect(flow.showingVolley).toBe(true);
    expect(flow.skip()).toBe(true);
    expect(flow.state).toBe('done');
    expect(flow.showingVolley).toBe(false);
  });

  it('army: принимает selectAll, wing (или >=2 отряда) и pause в любом порядке', () => {
    const outOfOrder = new TutorialFlow();
    reachStage(outOfOrder, 'army');

    // Single card select ignored
    expect(outOfOrder.notifySelect(['archer'], 'card')).toBe(false);
    expect(outOfOrder.armyChecks).toEqual({ selectAll: false, wing: false, paused: false });

    // Pause first
    expect(outOfOrder.notifyPause()).toBe(true);
    expect(outOfOrder.state).toBe('army');
    expect(outOfOrder.hudMask()).toMatchObject({
      highlightAllBtn: true,
      highlightCommanders: false,
      highlightPause: false,
    });

    // Multi-select from world counts as wing
    expect(outOfOrder.notifySelect(['archer', 'spear'], 'world')).toBe(true);
    expect(outOfOrder.state).toBe('army');
    expect(outOfOrder.armyChecks).toEqual({ selectAll: false, wing: true, paused: true });
    expect(outOfOrder.hudMask()).toMatchObject({
      highlightAllBtn: true,
      highlightCommanders: false,
      highlightPause: false,
    });

    // Select all completes stage 5
    expect(outOfOrder.notifySelect(['archer'], 'all')).toBe(true);
    expect(outOfOrder.state).toBe('ability');
  });

  it('hudMask() подсвечивает ровно одну следующую кнопку/цель на каждом шаге и подшаге', () => {
    const flow = new TutorialFlow();

    expect(flow.hudMask()).toEqual({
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
    });

    flow.advance(); // camera
    expect(flow.hudMask()).toMatchObject({
      showCamera: true,
      highlightCamera: true,
      highlightSquadKind: null,
      highlightAllBtn: false,
      highlightCommanders: false,
      highlightPause: false,
      active: true,
    });

    flow.advance(); // firstShot before archer selected
    expect(flow.hudMask()).toMatchObject({
      showTop: true,
      showSquads: true,
      highlightSquadKind: 'archer',
      showCommanders: false,
      showAbilities: false,
      highlightCamera: false,
      active: true,
    });

    flow.notifySelect(['archer'], 'card'); // firstShot after archer selected
    expect(flow.hudMask()).toMatchObject({
      showSquads: true,
      highlightSquadKind: null,
      active: true,
    });

    flow.notifyOrder('attack');
    flow.update(1.6); // tactics before spear selected
    expect(flow.hudMask()).toMatchObject({
      showSquads: true,
      highlightSquadKind: 'spear',
      active: true,
    });

    flow.notifySelect(['spear'], 'card'); // tactics after spear selected
    expect(flow.hudMask()).toMatchObject({
      showSquads: true,
      highlightSquadKind: null,
      active: true,
    });

    flow.notifyOrder('move'); // army step 1: highlightAllBtn
    expect(flow.hudMask()).toMatchObject({
      showCommanders: true,
      highlightSquadKind: null,
      highlightAllBtn: true,
      highlightCommanders: false,
      highlightPause: false,
      active: true,
    });

    flow.notifySelect(['archer', 'spear'], 'all'); // army step 2: highlightCommanders
    expect(flow.hudMask()).toMatchObject({
      highlightAllBtn: false,
      highlightCommanders: true,
      highlightPause: false,
      active: true,
    });

    flow.notifyWing(); // army step 3: highlightPause
    expect(flow.hudMask()).toMatchObject({
      highlightAllBtn: false,
      highlightCommanders: false,
      highlightPause: true,
      active: true,
    });

    flow.notifyPause(); // ability
    expect(flow.hudMask()).toMatchObject({
      showAbilities: true,
      highlightAbility: 'uran',
      highlightAllBtn: false,
      highlightCommanders: false,
      highlightPause: false,
      active: true,
    });

    flow.notifyAbility('uran'); // freedom
    expect(flow.hudMask()).toMatchObject({
      showAbilities: true,
      highlightAbility: null,
      active: false,
    });
  });

  it('skip() завершает обучение с любого активного шага', () => {
    for (const target of TUTORIAL_STAGES) {
      const flow = new TutorialFlow();
      if (target !== 'intro') reachStage(flow, target);
      expect(flow.state).toBe(target);
      expect(flow.skip()).toBe(true);
      expect(flow.state).toBe('done');
      expect(flow.active).toBe(false);
      expect(flow.skip()).toBe(false);
    }
  });
});

describe('computeTutorialMarkers — проекция 3D-маркеров для этапов 3 и 4', () => {
  it('не возвращает маркеры вне этапов firstShot и tactics', () => {
    const flow = new TutorialFlow();
    expect(computeTutorialMarkers(flow, SAMPLE_SQUADS)).toEqual([]);
    reachStage(flow, 'camera');
    expect(computeTutorialMarkers(flow, SAMPLE_SQUADS)).toEqual([]);
    reachStage(flow, 'army');
    expect(computeTutorialMarkers(flow, SAMPLE_SQUADS)).toEqual([]);
  });

  it('stage 3 (firstShot): шеврон над лучниками и красный прицел над ближайшим врагом', () => {
    const flow = new TutorialFlow();
    reachStage(flow, 'firstShot');

    const beforeSelect = computeTutorialMarkers(flow, SAMPLE_SQUADS);
    expect(beforeSelect.map((m) => m.id)).toEqual(['archers', 'attackEnemy']);
    expect(beforeSelect[0]).toMatchObject({ variant: 'archer', symbol: '↓', active: true, x: 0, z: 20 });
    expect(beforeSelect[1]).toMatchObject({ variant: 'enemy', symbol: '◎', active: false, x: 0, z: -2 });

    flow.notifySelect(['archer'], 'card');
    const afterSelect = computeTutorialMarkers(flow, SAMPLE_SQUADS);
    expect(afterSelect.find((m) => m.id === 'archers')?.active).toBe(false);
    expect(afterSelect.find((m) => m.id === 'attackEnemy')?.active).toBe(true);

    flow.notifyOrder('attack');
    const duringVolley = computeTutorialMarkers(flow, SAMPLE_SQUADS);
    expect(duringVolley.map((m) => m.id)).toEqual(['attackEnemy']);
    expect(duringVolley[0].active).toBe(true);
  });

  it('stage 4 (tactics): найзагерлер, угроза вражеской конницы и зелёный маячок ровно в 14м перед лучниками', () => {
    const flow = new TutorialFlow();
    reachStage(flow, 'tactics');

    const markers = computeTutorialMarkers(flow, SAMPLE_SQUADS);
    expect(markers.map((m) => m.id)).toEqual(['spears', 'enemyCavalry', 'moveHere']);

    const spears = markers.find((m) => m.id === 'spears')!;
    expect(spears).toMatchObject({ variant: 'spear', symbol: '↓', active: true, x: -10, z: 16 });

    const cavalry = markers.find((m) => m.id === 'enemyCavalry')!;
    // Picks alive batyr (id 4 at z=-20), ignores dead batyr (id 5 at z=-50)
    expect(cavalry).toMatchObject({ variant: 'cavalry', symbol: '!', x: 0, z: -20, active: true });

    const intercept = markers.find((m) => m.id === 'moveHere')!;
    expect(intercept.variant).toBe('intercept');
    expect(intercept.symbol).toBe('↓');
    expect(intercept.active).toBe(false);
    // 14m from archer (0, 20) toward enemy cavalry (0, -20) => (0, 6)
    expect(intercept.x).toBeCloseTo(0, 5);
    expect(intercept.z).toBeCloseTo(6, 5);
    expect(intercept.y).toBeCloseTo(0, 5);

    flow.notifySelect(['spear'], 'card');
    const afterSelect = computeTutorialMarkers(flow, SAMPLE_SQUADS);
    expect(afterSelect.find((m) => m.id === 'spears')?.active).toBe(false);
    expect(afterSelect.find((m) => m.id === 'moveHere')?.active).toBe(true);
  });
});

describe('createTutorial — слой маркеров, колбэки и очистка', () => {
  it('обновляет .tut-world-layer через toScreen, вызывает glides/speak/uranFlash и удаляется при dispose()', () => {
    withFakeDom((body) => {
      setLang('kk');
      const onMaskChange = vi.fn();
      const onBattlePauseHint = vi.fn();
      const onCameraGlide = vi.fn();
      const onSpeak = vi.fn();
      const onUranFlash = vi.fn();
      const toScreen = vi.fn((x: number, _y: number, z: number) => ({
        x: 400 + x * 5,
        y: 300 + z * 4,
        visible: true,
      }));

      const view = createTutorial({
        onMaskChange,
        onBattlePauseHint,
        onCameraGlide,
        onSpeak,
        onUranFlash,
        toScreen,
        getSquads: () => SAMPLE_SQUADS,
      });

      const worldLayer = body.querySelector('.tut-world-layer');
      expect(worldLayer).not.toBeNull();
      expect(onCameraGlide).toHaveBeenCalledWith('introSweep');
      expect(onSpeak).toHaveBeenCalledWith('intro');
      expect(onBattlePauseHint).toHaveBeenCalledWith(true);

      // Advance to camera -> firstShot
      const nextBtn = view.el.querySelector('.tut-btn-primary') as unknown as FakeElement;
      nextBtn.listeners.get('click')![0]({ stopPropagation: () => {} });
      expect(onCameraGlide).toHaveBeenCalledWith('overview');
      expect(onSpeak).toHaveBeenCalledWith('camera');

      view.notifyCamera('pan');
      view.notifyCamera('zoom');
      expect(onCameraGlide).toHaveBeenCalledWith('archer');
      expect(onBattlePauseHint).toHaveBeenCalledWith(false);
      expect(onSpeak).toHaveBeenCalledWith('firstShot');

      // Stage 3 live marker projection
      view.update(0.016);
      const archerMarker = worldLayer!.querySelector('[data-marker="archers"]')!;
      const enemyMarker = worldLayer!.querySelector('[data-marker="attackEnemy"]')!;
      expect(archerMarker.style.transform).toBe('translate(400.0px, 380.0px)');
      expect(enemyMarker.style.transform).toBe('translate(400.0px, 292.0px)');
      expect(archerMarker.querySelector('.tut-marker-label')!.textContent).toBe('Мергендер');

      // Switch language and verify marker label updates
      setLang('ru');
      view.refreshLanguage();
      expect(archerMarker.querySelector('.tut-marker-label')!.textContent).toBe('Лучники');

      // Select archer -> mask updates immediately (single-target highlight)
      onMaskChange.mockClear();
      view.notifySelect(['archer'], 'card');
      expect(onMaskChange).toHaveBeenCalledWith(expect.objectContaining({ highlightSquadKind: null }));

      // Attack -> volley camera glide -> 1.6s auto-advance to tactics
      view.notifyOrder('attack');
      expect(onCameraGlide).toHaveBeenCalledWith('enemyHit');
      view.update(1.6);
      expect(onCameraGlide).toHaveBeenCalledWith('cavalryThreat');
      expect(onSpeak).toHaveBeenCalledWith('tactics');

      const beaconMarker = worldLayer!.querySelector('[data-marker="moveHere"]')!;
      expect(beaconMarker.style.transform).toBe('translate(400.0px, 324.0px)');
      expect(beaconMarker.querySelector('.tut-marker-label')!.textContent).toBe('Сюда!');

      // Spear -> army -> ability -> uran flash
      view.notifySelect(['spear'], 'card');
      expect(onCameraGlide).toHaveBeenCalledWith('spear');
      view.notifyOrder('move');
      view.notifySelect(['archer', 'spear'], 'all');
      view.notifyWing();
      view.notifyPause();
      expect(onUranFlash).not.toHaveBeenCalled();
      view.notifyAbility('uran');
      expect(onUranFlash).toHaveBeenCalledTimes(1);

      // dispose() cleans up .tut-world-layer
      view.dispose();
      expect(body.querySelector('.tut-world-layer')).toBeNull();
      expect(view.active).toBe(false);
    });
  });

  it('stop() удаляет .tut-world-layer и сбрасывает состояние', () => {
    withFakeDom((body) => {
      const view = createTutorial({
        onMaskChange: vi.fn(),
        onBattlePauseHint: vi.fn(),
      });
      expect(body.querySelector('.tut-world-layer')).not.toBeNull();
      view.stop();
      expect(body.querySelector('.tut-world-layer')).toBeNull();
      expect(view.active).toBe(false);
    });
  });

  it('cinema prototype initialStage=firstShot: .tut-big-key -> archerAim -> .tut-big-mouse -> .tut-big-success', () => {
    setLang('kk');
    withFakeDom(() => {
      const onCameraGlide = vi.fn();
      const view = createTutorial({
        initialStage: 'firstShot',
        onMaskChange: vi.fn(),
        onBattlePauseHint: vi.fn(),
        onCameraGlide,
      });

      expect(onCameraGlide).toHaveBeenCalledWith('archer');
      expect(view.el.querySelector('.tut-big-key')).not.toBeNull();
      expect(view.el.querySelector('.tut-big-mouse')).toBeNull();
      expect(view.el.querySelector('.tut-cinema-caption')!.textContent).toBe('Мергендерді таңда');

      view.notifySelect(['archer'], 'card');
      expect(onCameraGlide).toHaveBeenCalledWith('archerAim');
      expect(view.el.querySelector('.tut-big-key')).toBeNull();
      expect(view.el.querySelector('.tut-big-mouse')).not.toBeNull();
      expect(view.el.querySelector('.tut-cinema-caption')!.textContent).toBe('Жауға оқ жаудыр');

      view.notifyOrder('attack');
      expect(onCameraGlide).toHaveBeenCalledWith('enemyHit');
      expect(view.el.querySelector('.tut-big-success')).not.toBeNull();
      view.dispose();
    });
  });

  it('battleTimeScale и cinema-виджеты всех 7 этапов', () => {
    setLang('kk');
    withFakeDom(() => {
      const onCameraGlide = vi.fn();
      const view = createTutorial({
        onMaskChange: vi.fn(),
        onBattlePauseHint: vi.fn(),
        onCameraGlide,
      });

      // Stage 1: intro (0x, ENTER)
      expect(view.battleTimeScale).toBe(0);
      expect(view.el.querySelector('[data-cinema-step="enter"]')).not.toBeNull();
      (view.el.querySelector('.tut-btn-primary') as unknown as { listeners: Map<string, Array<(e: unknown) => void>> })
        .listeners.get('click')![0]({ stopPropagation() {} });

      // Stage 2: camera (0x, arrows -> scroll mouse)
      expect(view.battleTimeScale).toBe(0);
      expect(view.el.querySelector('[data-cinema-step="arrows"]')).not.toBeNull();
      view.notifyCamera('pan');
      expect(view.el.querySelector('[data-cinema-step="scroll"]')).not.toBeNull();
      view.notifyCamera('zoom');

      // Stage 3: firstShot (0.22x -> 1x on volley)
      expect(view.battleTimeScale).toBeCloseTo(0.22);
      expect(view.el.querySelector('[data-cinema-step="key3"]')).not.toBeNull();
      view.notifySelect(['archer'], 'world');
      expect(view.el.querySelector('[data-cinema-step="rmb"]')).not.toBeNull();
      expect(view.el.querySelector('.tut-big-subhint')!.textContent).toBe('Доңғалақ — зум');
      view.notifyOrder('attack');
      expect(view.battleTimeScale).toBe(1);
      expect(view.el.querySelector('[data-cinema-step="volley"]')).not.toBeNull();
      view.update(1.6);

      // Stage 4: tactics (0.22x, [2] -> moveRmb + RPS)
      expect(view.battleTimeScale).toBeCloseTo(0.22);
      expect(view.el.querySelector('.tut-cinema-rps')).not.toBeNull();
      expect(view.el.querySelector('[data-cinema-step="key2"]')).not.toBeNull();
      view.notifySelect(['spear'], 'world');
      expect(view.el.querySelector('[data-cinema-step="moveRmb"]')).not.toBeNull();
      view.notifyOrder('move');

      // Stage 5: army (0.22x, [A] -> wingLmb -> space)
      expect(view.battleTimeScale).toBeCloseTo(0.22);
      expect(view.el.querySelector('[data-cinema-step="keyA"]')).not.toBeNull();
      view.notifySelect(['archer', 'spear'], 'all');
      expect(view.el.querySelector('[data-cinema-step="wingLmb"]')).not.toBeNull();
      view.notifyWing();
      expect(view.el.querySelector('[data-cinema-step="space"]')).not.toBeNull();
      view.notifyPause();

      // Stage 6: ability (0.22x, uran medallion + glide 'ability')
      expect(view.battleTimeScale).toBeCloseTo(0.22);
      expect(onCameraGlide).toHaveBeenCalledWith('ability');
      expect(view.el.querySelector('[data-cinema-step="uran"]')).not.toBeNull();
      view.notifyAbility('uran');

      // Stage 7: freedom (1x, open field + done button)
      expect(view.battleTimeScale).toBe(1);
      expect(view.el.querySelector('.tut-big-prompt')).toBeNull();
      expect(view.el.querySelector('.tut-cinema-done-btn')).not.toBeNull();
      view.dispose();
      expect(view.battleTimeScale).toBe(1);
    });
  });
});
