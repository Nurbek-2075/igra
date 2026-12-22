import { emit } from '../core/events';
import type { BattleApi, Building, Progress, SceneId, SquadKind, SquadState } from '../core/types';
import { music } from '../audio/music';
import { sfx } from '../audio/audio';
import { voices } from '../audio/voices';
import type { Flow, FlowView } from '../story/flow';
import { FLOW, INTRO_UI } from '../story/texts';
import { createCamp } from './camp';
import { button, createLangToggle, h, line } from './dom';
import { createCredits, createFinale } from './finale';
import { createHints, type HintsView } from './hints';
import { Hud } from './hud';
import { t } from './i18n';
import { createIntro } from './intro';
import { createCartMarkers, createKnowledgeCards, createKnowledgeResult, type ToScreen } from './knowledge';
import { createMenu } from './menu';
import { decoratePanel } from './ornament';
import { createProclamation } from './proclamation';
import type { Steppe } from './steppe';
import { createTutorial, type TutorialCameraCue, type TutorialStage, type TutorialToScreen, type TutorialView } from './tutorial';

/** Сцены с боем — в них панель боя. 2.1 (ставка) и 2.3 (провозглашение) — свои экраны. */
const BATTLE_SCENES: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4'];
const sceneBadge = (scene: SceneId): string => `${t(INTRO_UI.scene)} ${scene}`;
const ROLE_PRIORITY: Record<SquadKind, number> = { batyr: 3, spear: 2, archer: 1 };

function pickLeadRole(squads: readonly SquadState[], ids: readonly number[]): SquadKind | null {
  const idSet = new Set(ids);
  let best: SquadKind | null = null;
  for (const s of squads) {
    if (s.side !== 'khanate' || s.mode === 'dead' || !idSet.has(s.id)) continue;
    if (!best || ROLE_PRIORITY[s.kind] > ROLE_PRIORITY[best]) best = s.kind;
  }
  return best;
}

export interface ScreensDeps {
  root: HTMLElement;
  steppe: Steppe;
  makeBattle(scene: SceneId): BattleApi;
  /** true — бой ещё заглушка, показываем кнопки «Победа» / «Поражение». */
  stubButtons: boolean;
  /** Для конкретной сцены: true — реальный бой (кнопки-заглушки не нужны). */
  isRealBattle?: (scene: SceneId) => boolean;
  /** true — работает 3D-мир, 2D-степь за экранами не нужна. */
  hasWorld?: boolean;
  /** WorldApi.showBuilding Участника 1; пока мира нет — заглушка. */
  showBuilding(building: Building): void;
  /** WorldApi.toScreen Участника 1; пока мира нет — простая проекция. */
  toScreen: ToScreen;
  /** 3D-проекция с высотой y для живых маркеров обучения. */
  toScreen3D?: TutorialToScreen;
  /** Хуки жизненного цикла для стыковки с 3D-миром и управлением боем. */
  onEnterScene?: (scene: SceneId, progress: Progress) => void;
  onBattleMount?: (scene: SceneId, battle: BattleApi, layer: HTMLElement, hints: HintsView | null) => void;
  onMenu?: () => void;
  onUnmount?: () => void;
  onLangRefreshRetreat?: (layer: HTMLElement) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetCamera?: () => void;
  onTutorial?(): void;
  onFocusCamera?(kind: 'center' | 'archer' | 'spear' | 'reset'): void;
  onCameraGlide?(cue: TutorialCameraCue): void;
  onTutorialSpeak?(stage: string): void;
  startWithTutorial?(scene: SceneId, progress: Progress): boolean;
  tutorialInitialStage?: TutorialStage;
  onTutorialComplete?(): void;
}

interface Extra {
  update(dt: number): void;
  destroy(): void;
}

type CurrentScreen =
  | { kind: 'menu'; canContinue: boolean }
  | { kind: 'credits'; onBack: () => void }
  | { kind: 'intro'; scene: SceneId; progress: Progress }
  | { kind: 'knowledgeCards' }
  | { kind: 'play'; scene: SceneId; progress: Progress }
  | { kind: 'result'; scene: SceneId; progress: Progress }
  | { kind: 'defeat'; scene: SceneId; progress: Progress }
  | { kind: 'finale'; progress: Progress };

/** Экраны поверх мира. Реализует FlowView: Flow решает, что показать, здесь — как. */
export class Screens implements FlowView {
  flow!: Flow;
  battle: BattleApi | null = null;
  hud: Hud | null = null;
  tutorial: TutorialView | null = null;
  private tutorialFreezeCombat = false;
  private readonly badge = h('div', { class: 'scene-badge' });

  /** true — во время этапов 1–2 обучения бой стоит, но 3D-мир и камера живые. */
  get freezeCombat(): boolean {
    return Boolean(this.tutorial?.active && this.tutorialFreezeCombat);
  }

  /** Скорость течения боя во время обучения (0 — стоп, 0.22 — слоу-мо, 1 — нормально). */
  get tutorialTimeScale(): number {
    return this.tutorial?.active ? this.tutorial.battleTimeScale : 1;
  }
  private introSkip: (() => void) | null = null;
  private introDestroy: (() => void) | null = null;
  private extras: Extra[] = [];
  private current: CurrentScreen | null = null;
  private campBuildings: Building[] = [];
  private proclamationElapsed = 0;

  constructor(private readonly deps: ScreensDeps) {}

  private mount(el: HTMLElement, sceneLabel: string, showCornerLang = true): void {
    this.deps.onUnmount?.();
    this.introDestroy?.();
    this.introDestroy = null;
    this.battle = null;
    this.hud = null;
    this.tutorial = null;
    this.tutorialFreezeCombat = false;
    this.introSkip = null;
    sfx.setPaused(false);
    music.setPaused(false);
    voices.setPaused(false);
    for (const x of this.extras) x.destroy();
    this.extras = [];
    if (!this.deps.hasWorld) this.deps.steppe.start();
    const children: HTMLElement[] = [el, this.badge];
    if (showCornerLang) children.push(createLangToggle('lang-toggle corner-lang'));
    this.deps.root.replaceChildren(...children);
    this.badge.textContent = sceneLabel;
  }

  private bindHudHooks(hud: Hud, battle: BattleApi, hints: HintsView | null, tutorial: TutorialView | null = null): void {
    hud.onPause = (p) => {
      sfx.setPaused(p);
      music.setPaused(p);
      voices.setPaused(p);
      tutorial?.notifyPause();
    };
    hud.onSelect = (ids, source) => {
      hints?.notify('select');
      const idSet = new Set(ids);
      if (tutorial) {
        const kinds = battle
          .squads()
          .filter((s) => s.side === 'khanate' && s.mode !== 'dead' && idSet.has(s.id))
          .map((s) => s.kind);
        tutorial.notifySelect(kinds, source);
      }
      if (source === 'card' || source === 'world') {
        const role = pickLeadRole(battle.squads(), ids);
        if (role) voices.speak(role, 'select');
      }
    };
    hud.onSelectAll = () => {
      voices.speak('khan', 'all');
      if (tutorial) {
        const kinds = battle
          .squads()
          .filter((s) => s.side === 'khanate' && s.mode !== 'dead')
          .map((s) => s.kind);
        tutorial.notifySelect(kinds, 'all');
      }
    };
    hud.onSelectWing = () => {
      tutorial?.notifyWing();
    };
    hud.onZoomIn = () => {
      this.deps.onZoomIn?.();
      tutorial?.notifyCamera('zoom');
    };
    hud.onZoomOut = () => {
      this.deps.onZoomOut?.();
      tutorial?.notifyCamera('zoom');
    };
    hud.onResetCamera = () => {
      this.deps.onResetCamera?.();
      tutorial?.notifyCamera('reset');
    };
  }

  private renderStubControls(scene: SceneId, layer: HTMLElement): void {
    const isReal = this.deps.isRealBattle?.(scene) ?? false;
    if ((this.deps.stubButtons && !isReal) || !BATTLE_SCENES.includes(scene)) {
      const win = button(BATTLE_SCENES.includes(scene) ? FLOW.victory : FLOW.next, () =>
        emit({ type: 'victory', scene }),
        'btn small',
      );
      const row = h('div', { class: 'row' }, win);
      if (BATTLE_SCENES.includes(scene)) row.append(button(FLOW.defeatStub, () => emit({ type: 'defeat', scene }), 'btn small danger'));
      layer.append(
        h('div', { class: 'stub-controls' }, row, h('div', { class: 'note', text: `${t(FLOW.stubNote)} · ${t(FLOW.skipNext)}` })),
      );
    }
  }

  showMenu(canContinue: boolean): void {
    this.current = { kind: 'menu', canContinue };
    music.play('menu');
    this.deps.onMenu?.();
    this.mount(
      createMenu(canContinue, {
        start: () => this.flow.startNew(),
        continueGame: () => this.flow.continueGame(),
        tutorial: () => this.deps.onTutorial?.(),
        credits: () => this.showCredits(() => this.flow.toMenu()),
        onMuteChange: (muted) => {
          music.setMuted(muted);
          sfx.setMuted(muted);
          voices.setMuted(muted);
        },
      }),
      '',
      false,
    );
  }

  showCredits(onBack: () => void): void {
    this.current = { kind: 'credits', onBack };
    this.mount(createCredits(onBack), '');
  }

  showIntro(scene: SceneId, progress: Progress): void {
    this.current = { kind: 'intro', scene, progress };
    this.deps.onEnterScene?.(scene, progress);
    voices.init();
    const intro = createIntro({
      scene,
      progress,
      onDone: () => (scene === '1.2' ? this.showKnowledgeCards() : this.flow.beginPlay()),
    });
    this.mount(intro.el, sceneBadge(scene));
    this.introSkip = () => intro.skip();
    this.introDestroy = () => intro.destroy();
  }

  private showKnowledgeCards(): void {
    this.current = { kind: 'knowledgeCards' };
    const cards = createKnowledgeCards(() => this.flow.beginPlay());
    this.mount(cards.el, sceneBadge('1.2'));
    this.introSkip = () => cards.skip();
  }

  skipIntro(): boolean {
    if (!this.introSkip) return false;
    this.introSkip();
    return true;
  }

  update(dt: number): void {
    if (this.current?.kind === 'play' && this.current.scene === '2.3') {
      this.proclamationElapsed += dt;
    }
    for (const x of this.extras) x.update(dt);
    const squads = this.battle?.squads() ?? [];
    sfx.update(dt, squads);
    voices.update(dt, squads);
  }

  showPlay(scene: SceneId, progress: Progress): void {
    this.current = { kind: 'play', scene, progress };
    this.campBuildings = [...progress.buildings];
    this.proclamationElapsed = 0;
    const layer = h('div', { class: 'layer' });
    if (BATTLE_SCENES.includes(scene)) {
      const battle = this.deps.makeBattle(scene);
      battle.start(scene, progress);
      const hud = new Hud(battle, scene, progress);
      layer.append(hud.el);
      this.mount(layer, sceneBadge(scene));
      this.battle = battle;
      this.hud = hud;
      let hints: HintsView | null = null;
      let tutorial: TutorialView | null = null;
      if (scene === '1.1' && this.deps.startWithTutorial?.(scene, progress)) {
        tutorial = createTutorial({
          initialStage: this.deps.tutorialInitialStage,
          onMaskChange: (mask) => this.hud?.applyTutorialMask(mask),
          onBattlePauseHint: (p) => { this.tutorialFreezeCombat = p; },
          onCameraFocus: (kind) => this.deps.onFocusCamera?.(kind),
          onCameraGlide: (cue) => this.deps.onCameraGlide?.(cue),
          onSpeak: (stage) => {
            if (stage === 'ability' && this.hud?.paused) {
              battle.setPaused(false);
              this.hud.setPaused(false);
              sfx.setPaused(false);
              music.setPaused(false);
              voices.setPaused(false);
            }
            this.deps.onTutorialSpeak?.(stage);
          },
          onUranFlash: () => this.hud?.flashUran(),
          toScreen: this.deps.toScreen3D ?? ((x, _y, z) => this.deps.toScreen(x, z)),
          getSquads: () =>
            battle.squads().map((s) => ({
              id: s.id,
              team: s.side === 'khanate' ? 'player' : 'enemy',
              kind: s.kind,
              x: s.x,
              z: s.z,
              alive: s.mode !== 'dead',
            })),
          onComplete: () => {
            this.tutorialFreezeCombat = false;
            this.hud?.applyTutorialMask(null);
            this.deps.onTutorialComplete?.();
          },
        });
        this.tutorial = tutorial;
        layer.append(tutorial.el);
        this.extras.push(tutorial);
      } else {
        hints = createHints(scene);
        if (hints) {
          layer.append(hints.el);
          this.extras.push(hints);
        }
      }
      this.bindHudHooks(hud, battle, hints, tutorial);
      if (scene === '1.2') {
        const markers = createCartMarkers(battle, this.deps.toScreen);
        layer.prepend(markers.el);
        this.extras.push(markers);
      }
      this.deps.onBattleMount?.(scene, battle, layer, hints);
    } else if (scene === '2.1') {
      layer.append(
        createCamp({
          progress,
          initialBuildings: this.campBuildings,
          showBuilding: (b) => this.deps.showBuilding(b),
          onChange: (b) => { this.campBuildings = b; },
          onDone: (buildings) => this.flow.victory({ buildings }),
        }),
      );
      this.mount(layer, sceneBadge(scene));
      return;
    } else if (scene === '2.3') {
      const proclamation = createProclamation(() => emit({ type: 'victory', scene: '2.3' }));
      layer.append(proclamation.el);
      this.mount(layer, sceneBadge(scene));
      this.extras.push(proclamation);
      return;
    } else {
      this.mount(layer, sceneBadge(scene));
    }

    this.renderStubControls(scene, layer);
  }

  /** Перерисовка текущего экрана при смене языка без потери боя и прогресса. */
  refreshLanguage(): void {
    const cur = this.current;
    if (!cur) return;
    switch (cur.kind) {
      case 'menu':
        this.showMenu(cur.canContinue);
        break;
      case 'credits':
        this.showCredits(cur.onBack);
        break;
      case 'intro': {
        const intro = createIntro({
          scene: cur.scene,
          progress: cur.progress,
          onDone: () => (cur.scene === '1.2' ? this.showKnowledgeCards() : this.flow.beginPlay()),
        });
        this.mount(intro.el, sceneBadge(cur.scene));
        this.introSkip = () => intro.skip();
        this.introDestroy = () => intro.destroy();
        break;
      }
      case 'knowledgeCards':
        this.showKnowledgeCards();
        break;
      case 'result':
        this.showResult(cur.scene, cur.progress);
        break;
      case 'defeat':
        this.showDefeat(cur.scene, cur.progress);
        break;
      case 'finale':
        this.showFinale(cur.progress);
        break;
      case 'play': {
        const layer = h('div', { class: 'layer' });
        if (BATTLE_SCENES.includes(cur.scene) && this.battle) {
          const battle = this.battle;
          const prevPaused = this.hud?.paused ?? false;
          const activeTutorial = cur.scene === '1.1' && this.tutorial?.active ? this.tutorial : null;
          const hud = new Hud(battle, cur.scene, cur.progress);
          for (const x of this.extras) {
            if (x !== activeTutorial) x.destroy();
          }
          this.extras = [];
          layer.append(hud.el);
          this.hud = hud;
          let hints: HintsView | null = null;
          if (activeTutorial) {
            this.extras.push(activeTutorial);
            layer.append(activeTutorial.el);
            activeTutorial.refreshLanguage();
          } else {
            hints = createHints(cur.scene);
            if (hints) {
              layer.append(hints.el);
              this.extras.push(hints);
            }
          }
          this.bindHudHooks(hud, battle, hints, activeTutorial);
          if (prevPaused && !activeTutorial) hud.setPaused(true);
          if (cur.scene === '1.2') {
            const markers = createCartMarkers(battle, this.deps.toScreen);
            layer.prepend(markers.el);
            this.extras.push(markers);
          }
          this.deps.onLangRefreshRetreat?.(layer);
          this.renderStubControls(cur.scene, layer);
          this.badge.textContent = sceneBadge(cur.scene);
          this.deps.root.replaceChildren(layer, this.badge, createLangToggle('lang-toggle corner-lang'));
        } else if (cur.scene === '2.1') {
          layer.append(
            createCamp({
              progress: cur.progress,
              initialBuildings: this.campBuildings,
              showBuilding: (b) => this.deps.showBuilding(b),
              onChange: (b) => { this.campBuildings = b; },
              onDone: (buildings) => this.flow.victory({ buildings }),
            }),
          );
          this.mount(layer, sceneBadge(cur.scene));
        } else if (cur.scene === '2.3') {
          const proclamation = createProclamation(() => emit({ type: 'victory', scene: '2.3' }), this.proclamationElapsed);
          layer.append(proclamation.el);
          this.mount(layer, sceneBadge(cur.scene));
          this.extras.push(proclamation);
        }
        break;
      }
    }
  }

  showResult(scene: SceneId, progress: Progress): void {
    this.current = { kind: 'result', scene, progress };
    if (scene === '1.2') {
      this.mount(createKnowledgeResult(progress, () => this.flow.next()), sceneBadge('1.2'));
      return;
    }
    const panel = decoratePanel(
      h(
        'div',
        {},
        h('div', { class: 'scene-no', text: scene }),
        line(FLOW.sceneDone, 'div'),
        progress.peopleSaved ? h('div', { class: 'ru', text: `${t(FLOW.people)}: ${progress.peopleSaved}` }) : null,
        button(FLOW.next, () => this.flow.next()),
      ),
    );
    panel.children[1]?.classList.add('big');
    this.mount(h('div', { class: 'screen' }, panel), sceneBadge(scene));
  }

  showDefeat(scene: SceneId, progress: Progress): void {
    this.current = { kind: 'defeat', scene, progress };
    const panel = decoratePanel(
      h('div', {}, h('div', { class: 'big' }, line(FLOW.defeat, 'div')), button(FLOW.retry, () => this.flow.retry())),
    );
    this.mount(h('div', { class: 'screen' }, panel), sceneBadge(scene));
  }

  /** Экран итогов (И8). */
  showFinale(progress: Progress): void {
    this.current = { kind: 'finale', progress };
    this.mount(
      createFinale({
        progress,
        onPlayAgain: () => this.flow.playAgain(),
        onCredits: () => this.showCredits(() => this.showFinale(progress)),
      }),
      sceneBadge('2.5'),
    );
  }
}
