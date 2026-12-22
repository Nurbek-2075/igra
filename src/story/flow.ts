import { emit } from '../core/events';
import type { Building, CartState, Knowledge, Progress, SceneId } from '../core/types';
import {
  ALL_BUILDINGS,
  ALL_KNOWLEDGE,
  PEOPLE_PER_CART,
  PEOPLE_RETREATED,
  clearProgress,
  loadProgress,
  newProgress,
  nextScene,
  progressFor,
  saveProgress,
  type KeyValueStore,
} from './progress';

/** Где сейчас игрок: меню → вступление → игра → итог → следующая сцена. */
export type Phase = 'menu' | 'intro' | 'play' | 'result' | 'defeat' | 'finale';

/** Экраны. Реализует src/ui/screens.ts, в тестах — заглушка. */
export interface FlowView {
  showMenu(canContinue: boolean): void;
  showIntro(scene: SceneId, progress: Progress): void;
  showPlay(scene: SceneId, progress: Progress): void;
  showResult(scene: SceneId, progress: Progress): void;
  showDefeat(scene: SceneId, progress: Progress): void;
  showFinale(progress: Progress): void;
}

/** Что принесла сцена. Если чего-то нет (кнопка-заглушка, клавиша N) — берём лучший исход. */
export interface SceneOutcome {
  saved?: Knowledge[];
  buildings?: Building[];
  skirmishesWon?: number;
}

const SESSION_KEY = 'kh1465.inGame';

/** Знания, которые доехали: повозка не разбита. */
export function savedFromCarts(carts: readonly CartState[]): Knowledge[] {
  return carts.filter((c) => c.status !== 'lost').map((c) => c.carries);
}

export class Flow {
  phase: Phase = 'menu';
  progress: Progress = newProgress();

  constructor(
    private readonly view: FlowView,
    private readonly store: KeyValueStore,
    private readonly session: KeyValueStore,
  ) {}

  get scene(): SceneId {
    return this.progress.scene;
  }

  /** Запуск страницы: `?scene=` → сразу в сцену; обновление во время игры → та же сцена; иначе меню. */
  boot(urlScene: SceneId | null): void {
    if (urlScene) {
      this.progress = progressFor(urlScene);
      this.enterScene(urlScene);
      return;
    }
    const saved = loadProgress(this.store);
    if (saved && this.session.getItem(SESSION_KEY)) {
      this.progress = saved;
      this.enterScene(saved.scene);
      return;
    }
    this.toMenu();
  }

  toMenu(): void {
    this.phase = 'menu';
    this.session.removeItem(SESSION_KEY);
    this.view.showMenu(loadProgress(this.store) !== null);
  }

  startNew(): void {
    clearProgress(this.store);
    this.progress = newProgress();
    this.enterScene('1.1');
  }

  continueGame(): void {
    const saved = loadProgress(this.store);
    if (!saved) return this.startNew();
    this.progress = saved;
    this.enterScene(saved.scene);
  }

  /** Начало сцены: тут же сохраняем прогресс. */
  enterScene(scene: SceneId): void {
    this.progress = { ...this.progress, scene };
    saveProgress(this.store, this.progress);
    this.session.setItem(SESSION_KEY, '1');
    this.phase = 'intro';
    emit({ type: 'sceneStart', scene });
    this.view.showIntro(scene, this.progress);
  }

  /** Вступление прочитано или пропущено. */
  beginPlay(): void {
    if (this.phase !== 'intro') return;
    if (this.scene === '2.5') {
      this.phase = 'finale';
      this.view.showFinale(this.progress);
      return;
    }
    this.phase = 'play';
    this.view.showPlay(this.scene, this.progress);
  }

  victory(outcome: SceneOutcome = {}): void {
    if (this.phase !== 'play') return;
    this.progress = applyOutcome(this.progress, outcome);
    saveProgress(this.store, this.progress);
    this.phase = 'result';
    this.view.showResult(this.scene, this.progress);
  }

  /** Поражение не тупик: сцена повторяется, отряды сильнее (retries читает бой). */
  defeat(): void {
    if (this.phase !== 'play') return;
    this.progress = { ...this.progress, retries: this.progress.retries + 1 };
    saveProgress(this.store, this.progress);
    this.phase = 'defeat';
    this.view.showDefeat(this.scene, this.progress);
  }

  retry(): void {
    if (this.phase === 'defeat') this.enterScene(this.scene);
  }

  next(): void {
    if (this.phase !== 'result') return;
    const to = nextScene(this.scene);
    if (!to) return;
    this.progress = { ...this.progress, retries: 0 };
    this.enterScene(to);
  }

  /** Клавиша N: сцена засчитана, все знания спасены. */
  skip(): void {
    if (this.phase === 'intro') this.beginPlay();
    if (this.phase === 'play' || this.phase === 'defeat') {
      this.phase = 'play';
      this.victory({ saved: [...ALL_KNOWLEDGE] });
    }
    if (this.phase === 'result') this.next();
  }

  /** «Сыграть ещё»: всё с нуля. */
  playAgain(): void {
    this.startNew();
  }
}

export function applyOutcome(p: Progress, outcome: SceneOutcome): Progress {
  const next: Progress = { ...p, saved: [...p.saved], buildings: [...p.buildings] };
  switch (p.scene) {
    case '1.1':
      next.peopleSaved = Math.max(next.peopleSaved, PEOPLE_RETREATED);
      break;
    case '1.2': {
      const saved = (outcome.saved ?? [...ALL_KNOWLEDGE]).filter((k) => ALL_KNOWLEDGE.includes(k));
      next.saved = [...new Set(saved)];
      next.peopleSaved = PEOPLE_RETREATED + PEOPLE_PER_CART * next.saved.length;
      break;
    }
    case '2.1':
      next.buildings = [...new Set(outcome.buildings ?? ALL_BUILDINGS)];
      break;
    case '2.2':
      next.skirmishesWon = Math.max(0, Math.min(2, outcome.skirmishesWon ?? 2));
      break;
  }
  return next;
}
