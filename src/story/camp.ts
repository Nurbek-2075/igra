import type { Building, SquadKind } from '../core/types';

export const BUILDING_SQUAD: Record<Building, SquadKind> = { yurt: 'spear', corral: 'batyr', muster: 'archer' };

/** Порядок карточек на экране ставки. */
export const BUILDINGS: readonly Building[] = ['yurt', 'corral', 'muster'];

/** Логика ставки 2.1 без DOM: что поставлено и можно ли идти дальше. */
export class CampState {
  private readonly placed: Building[] = [];

  /** Поставить постройку. false — если уже стоит (повторно не ставится). */
  build(b: Building): boolean {
    if (!BUILDINGS.includes(b) || this.placed.includes(b)) return false;
    this.placed.push(b);
    return true;
  }

  isBuilt(b: Building): boolean {
    return this.placed.includes(b);
  }

  /** Постройки в порядке установки. */
  buildings(): Building[] {
    return [...this.placed];
  }

  /** Отряды, которые дадут поставленные постройки. */
  squads(): SquadKind[] {
    return this.placed.map((b) => BUILDING_SQUAD[b]);
  }

  /** Дальше — только когда стоят все три. */
  canFinish(): boolean {
    return BUILDINGS.every((b) => this.placed.includes(b));
  }
}
