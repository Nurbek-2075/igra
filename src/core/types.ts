import type { Scene } from 'three';

export type SquadKind = 'archer' | 'spear' | 'batyr';
export type Side = 'khanate' | 'enemy';
export type SquadMode = 'idle' | 'move' | 'fight' | 'flee' | 'dead';
export type Knowledge = 'kui' | 'shezhire' | 'craft';
export type SceneId = '1.1' | '1.2' | '2.1' | '2.2' | '2.3' | '2.4' | '2.5';
/** Настройка графики из меню. auto — игра сама снижает качество, если не хватает кадров. */
export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
/** Меню хранит выбор в localStorage под этим ключом и шлёт window-событие GRAPHICS_EVENT с пресетом в detail. */
export const GRAPHICS_KEY = 'kh1465.graphics';
export const GRAPHICS_EVENT = 'kh1465:graphics';

export interface SquadState {
  id: number;
  kind: SquadKind;
  side: Side;
  x: number;
  z: number;
  facing: number;
  alive: number;
  health: number;
  morale: number;
  mode: SquadMode;
  targetId: number | null;
}

export interface CartState {
  id: number;
  carries: Knowledge;
  x: number;
  z: number;
  facing: number;
  health: number;
  status: 'moving' | 'saved' | 'lost';
}

export type Building = 'yurt' | 'corral' | 'muster';

export interface Progress {
  scene: SceneId;
  buildings: Building[];
  saved: Knowledge[];
  peopleSaved: number;
  skirmishesWon: number;
  retries: number;
}

export interface CameraView {
  x: number;
  z: number;
  distance: number;
  yaw: number;
}

// Делает Участник 1. sync, heightAt, setCamera и pickGround вызывает Участник 2, toScreen — Участник 3, setMood, flyCamera и showBuilding — Участник 3
export interface WorldApi {
  readonly scene: Scene; // сюда Участник 2 добавляет стрелы, пыль и метки
  setCamera(view: CameraView): void;
  pickGround(screenX: number, screenY: number): { x: number; z: number } | null;
  toScreen(x: number, z: number): { x: number; y: number; visible: boolean };
  heightAt(x: number, z: number): number;
  setMood(act: 1 | 2): void;
  sync(squads: readonly SquadState[], carts: readonly CartState[]): void;
  flyCamera(scene: SceneId): Promise<void>;
  showBuilding(building: Building): void;
  update(dt: number): void;
}

export type AbilityName = 'uran' | 'feint' | 'kui';

// Делает Участник 2, вызывает Участник 3
export interface BattleApi {
  start(scene: SceneId, progress: Progress): void;
  squads(): readonly SquadState[];
  carts(): readonly CartState[];
  select(squadIds: number[]): void;
  useAbility(name: AbilityName): boolean;
  cooldown(name: AbilityName): number;
  setPaused(paused: boolean): void;
  update(dt: number): void;
}

// Отправляют Участники 2 и 3, слушают все: эффекты, звук, сюжет
export type GameEvent =
  | { type: 'hit'; x: number; z: number; kind: SquadKind }
  | { type: 'volley'; fromId: number; toId: number }
  | { type: 'charge'; squadId: number }
  | { type: 'cartLost'; cartId: number }
  | { type: 'ability'; name: AbilityName }
  | { type: 'sceneStart' | 'victory' | 'defeat'; scene: SceneId };
