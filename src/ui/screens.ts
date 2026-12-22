import { emit } from '../core/events';
import type { BattleApi, Building, Progress, SceneId } from '../core/types';
import { music } from '../audio/music';
import { sfx } from '../audio/audio';
import type { Flow, FlowView } from '../story/flow';
import { FLOW } from '../story/texts';
import { createCamp } from './camp';
import { button, h, line } from './dom';
import { createCredits, createFinale } from './finale';
import { createHints } from './hints';
import { Hud } from './hud';
import { createIntro } from './intro';
import { createCartMarkers, createKnowledgeCards, createKnowledgeResult, type ToScreen } from './knowledge';
import { createMenu } from './menu';
import { decoratePanel } from './ornament';
import type { Steppe } from './steppe';

/** Сцены с боем — в них панель боя. 2.1 (ставка) и 2.3 (провозглашение) — свои экраны в И7 и позже. */
const BATTLE_SCENES: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4'];

export interface ScreensDeps {
  root: HTMLElement;
  steppe: Steppe;
  makeBattle(): BattleApi;
  /** true — бой ещё заглушка, показываем кнопки «Победа» / «Поражение». */
  stubButtons: boolean;
  /** WorldApi.showBuilding Участника 1; пока мира нет — заглушка. */
  showBuilding(building: Building): void;
  /** WorldApi.toScreen Участника 1; пока мира нет — простая проекция. */
  toScreen: ToScreen;
}

interface Extra {
  update(dt: number): void;
  destroy(): void;
}

/** Экраны поверх мира. Реализует FlowView: Flow решает, что показать, здесь — как. */
export class Screens implements FlowView {
  flow!: Flow;
  battle: BattleApi | null = null;
  hud: Hud | null = null;
  private readonly badge = h('div', { class: 'scene-badge' });
  /** Пропуск текущего шага вступления (клавиша в main.ts). */
  private introSkip: (() => void) | null = null;
  /** Подсказки, метки повозок — обновляются каждый кадр. */
  private extras: Extra[] = [];

  constructor(private readonly deps: ScreensDeps) {}

  private mount(el: HTMLElement, sceneLabel: string): void {
    this.battle = null;
    this.hud = null;
    this.introSkip = null;
    for (const x of this.extras) x.destroy();
    this.extras = [];
    // Пока нет мира Участника 1, степь — фон для всех экранов.
    this.deps.steppe.start();
    this.deps.root.replaceChildren(el, this.badge);
    this.badge.textContent = sceneLabel;
  }

  showMenu(canContinue: boolean): void {
    music.play('menu');
    this.mount(
      createMenu(canContinue, {
        start: () => this.flow.startNew(),
        continueGame: () => this.flow.continueGame(),
        credits: () => this.showCredits(() => this.flow.toMenu()),
        onMuteChange: (muted) => {
          music.setMuted(muted);
          sfx.setMuted(muted);
        },
      }),
      '',
    );
  }

  showCredits(onBack: () => void): void {
    this.mount(createCredits(onBack), '');
  }

  showIntro(scene: SceneId, progress: Progress): void {
    const intro = createIntro({
      scene,
      progress,
      // Перед 1.2 — карточки: кто едет в повозках (И5).
      onDone: () => (scene === '1.2' ? this.showKnowledgeCards() : this.flow.beginPlay()),
    });
    this.mount(intro.el, `Сахна ${scene}`);
    this.introSkip = () => intro.skip();
  }

  private showKnowledgeCards(): void {
    const cards = createKnowledgeCards(() => this.flow.beginPlay());
    this.mount(cards.el, 'Сахна 1.2');
    this.introSkip = () => cards.skip();
  }

  /** Клавиша во время вступления. false — вступления нет. */
  skipIntro(): boolean {
    if (!this.introSkip) return false;
    this.introSkip();
    return true;
  }

  update(dt: number): void {
    for (const x of this.extras) x.update(dt);
    sfx.update(dt, this.battle?.squads() ?? []);
  }

  showPlay(scene: SceneId, progress: Progress): void {
    const layer = h('div', { class: 'layer' });
    if (BATTLE_SCENES.includes(scene)) {
      const battle = this.deps.makeBattle();
      battle.start(scene, progress);
      const hud = new Hud(battle, scene, progress);
      layer.append(hud.el);
      this.mount(layer, `Сахна ${scene}`);
      this.battle = battle;
      this.hud = hud;
      hud.onPause = (p) => sfx.setPaused(p);
      const hints = createHints(scene);
      if (hints) {
        layer.append(hints.el);
        this.extras.push(hints);
        hud.onSelect = () => hints.notify('select');
      }
      if (scene === '1.2') {
        const markers = createCartMarkers(battle, this.deps.toScreen);
        layer.prepend(markers.el);
        this.extras.push(markers);
      }
    } else if (scene === '2.1') {
      layer.append(
        createCamp({
          progress,
          showBuilding: (b) => this.deps.showBuilding(b),
          onDone: (buildings) => {
            this.flow.victory({ buildings });
            emit({ type: 'victory', scene });
          },
        }),
      );
      this.mount(layer, `Сахна ${scene}`);
      return;
    } else {
      this.mount(layer, `Сахна ${scene}`);
    }

    if (this.deps.stubButtons || !BATTLE_SCENES.includes(scene)) {
      const win = button(BATTLE_SCENES.includes(scene) ? FLOW.victory : FLOW.next, () =>
        emit({ type: 'victory', scene }),
        'btn small',
      );
      const row = h('div', { class: 'row' }, win);
      if (BATTLE_SCENES.includes(scene)) row.append(button(FLOW.defeatStub, () => emit({ type: 'defeat', scene }), 'btn small danger'));
      layer.append(
        h('div', { class: 'stub-controls' }, row, h('div', { class: 'note', text: `${FLOW.stubNote.ru} · N — дальше` })),
      );
    }
  }

  showResult(scene: SceneId, progress: Progress): void {
    if (scene === '1.2') {
      this.mount(createKnowledgeResult(progress, () => this.flow.next()), 'Сахна 1.2');
      return;
    }
    const panel = decoratePanel(
      h(
        'div',
        {},
        h('div', { class: 'scene-no', text: scene }),
        line(FLOW.sceneDone, 'div'),
        progress.peopleSaved ? h('div', { class: 'ru', text: `${FLOW.people.kk} / ${FLOW.people.ru}: ${progress.peopleSaved}` }) : null,
        button(FLOW.next, () => this.flow.next()),
      ),
    );
    panel.children[1]?.classList.add('big');
    this.mount(h('div', { class: 'screen' }, panel), `Сахна ${scene}`);
  }

  showDefeat(scene: SceneId, _progress: Progress): void {
    const panel = decoratePanel(
      h('div', {}, h('div', { class: 'big' }, line(FLOW.defeat, 'div')), button(FLOW.retry, () => this.flow.retry())),
    );
    this.mount(h('div', { class: 'screen' }, panel), `Сахна ${scene}`);
  }

  /** Экран итогов (И8). */
  showFinale(progress: Progress): void {
    this.mount(
      createFinale({
        progress,
        onPlayAgain: () => this.flow.playAgain(),
        onCredits: () => this.showCredits(() => this.showFinale(progress)),
      }),
      'Сахна 2.5',
    );
  }
}
