import { emit } from '../core/events';
import type { AbilityName, BattleApi, CartState, Knowledge, Progress, SceneId, SquadKind, SquadState } from '../core/types';
import { CART_MAX_HEALTH } from './knowledge';

/**
 * Заглушка BattleApi до Б1 Участника 2: отряды «дерутся» сами,
 * чтобы панель боя и переход между сценами можно было проверить.
 */
const KINDS: SquadKind[] = ['archer', 'spear', 'batyr'];
const HP: Record<SquadKind, number> = { archer: 40, spear: 70, batyr: 60 };
/**
 * Полная перезарядка приёмов (ТЗ §5).
 * ВНИМАНИЕ: для `kui` в ТЗ числа нет — 45 с временное значение до согласования с У2.
 */
export const ABILITY_COOLDOWN: Record<AbilityName, number> = { uran: 40, feint: 50, kui: 45 };
const PER_SQUAD = 20;

/**
 * Караван 1.2 в заглушке. По ТЗ: здоровье 300, 3 м/с, путь 330 м (−100…+230).
 * Чтобы сцена шла 60–90 с, повозки стартуют уже в пути (−24…−52 м).
 */
export const CART_SPEED = 3;
export const CART_FINISH_X = 230;
const CART_START: readonly { carries: Knowledge; x: number; z: number }[] = [
  { carries: 'kui', x: -24, z: -8 },
  { carries: 'shezhire', x: -38, z: 6 },
  { carries: 'craft', x: -52, z: -2 },
];

/**
 * Нападения погони (ТЗ: 15-я, 50-я, 80-я секунды). Урон идёт `duration` секунд.
 * Последнее нападение разбивает задний воз (ұста) — так в заглушке видно потерю знания.
 */
export const CART_ATTACKS: readonly { at: number; cartId: number; damage: number; duration: number }[] = [
  { at: 15, cartId: 3, damage: 90, duration: 6 },
  { at: 50, cartId: 2, damage: 110, duration: 6 },
  { at: 80, cartId: 3, damage: 260, duration: 3 },
];

/** Не чаще одного звукового события за столько секунд (≤ 3 в секунду). */
const EVENT_STEP = 0.4;
const CHARGE_GAP = 4;

/** Сколько своих отрядов в сцене: в 2.4 — 2 + постройки + стычки + шежіре (ТЗ §4). */
export function ownSquadKinds(scene: SceneId, p: Progress): SquadKind[] {
  if (scene !== '2.4' && scene !== '2.2') return [...KINDS];
  const kinds: SquadKind[] = ['archer', 'spear'];
  const fromBuilding = { yurt: 'spear', corral: 'batyr', muster: 'archer' } as const;
  for (const b of p.buildings) kinds.push(fromBuilding[b]);
  if (scene === '2.4') {
    for (let i = 0; i < p.skirmishesWon; i++) kinds.push(i % 2 ? 'archer' : 'batyr');
    if (p.saved.includes('shezhire')) kinds.push('batyr');
  }
  return kinds.slice(0, 8);
}

export class BattleStub implements BattleApi {
  private list: SquadState[] = [];
  private maxHp = new Map<number, number>();
  private cartList: CartState[] = [];
  private cds: Record<AbilityName, number> = { uran: 0, feint: 0, kui: 0 };
  private paused = false;
  private t = 0;
  private scene: SceneId = '1.1';
  private eventClock = 0;
  private eventTurn = 0;
  private lastCharge = -CHARGE_GAP;
  private finished = false;
  /** Отряд, который только что бросился в бой, — событие charge при ближайшем шаге. */
  private queueCharge: number | null = null;
  selected: number[] = [];

  start(scene: SceneId, progress: Progress): void {
    this.scene = scene;
    this.t = 0;
    this.eventClock = 0;
    this.finished = false;
    this.queueCharge = null;
    const boost = progress.retries > 0 ? 1.2 : 1;
    this.maxHp.clear();
    this.list = ownSquadKinds(scene, progress).map((kind, i) => {
      const s = squad(i + 1, kind, 'khanate', boost);
      this.maxHp.set(s.id, s.health);
      return s;
    });
    const enemy1 = squad(100, 'batyr', 'enemy', 1);
    const enemy2 = squad(101, 'archer', 'enemy', 1);
    this.maxHp.set(enemy1.id, enemy1.health);
    this.maxHp.set(enemy2.id, enemy2.health);
    this.list.push(enemy1, enemy2);
    this.cartList =
      scene === '1.2'
        ? CART_START.map((c, i) => ({
            id: i + 1, carries: c.carries, x: c.x, z: c.z, facing: 0, health: CART_MAX_HEALTH, status: 'moving' as const,
          }))
        : [];
  }

  squads(): readonly SquadState[] {
    return this.list;
  }
  carts(): readonly CartState[] {
    return this.cartList;
  }
  select(ids: number[]): void {
    this.selected = ids;
  }
  useAbility(name: AbilityName): boolean {
    if (this.cds[name] > 0 || this.paused) return false;
    this.cds[name] = ABILITY_COOLDOWN[name];
    emit({ type: 'ability', name });
    return true;
  }
  cooldown(name: AbilityName): number {
    return this.cds[name];
  }
  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  update(dt: number): void {
    if (this.paused) return;
    this.t += dt;
    for (const k of Object.keys(this.cds) as AbilityName[]) this.cds[k] = Math.max(0, this.cds[k] - dt);
    this.list.forEach((s, i) => {
      if (s.mode === 'dead') return;
      const wasFighting = s.mode === 'fight';
      const fighting = Math.sin(this.t * 0.4 + i) > 0;
      s.mode = s.mode === 'flee' && s.morale < 40 ? 'flee' : fighting ? 'fight' : 'idle';
      if (fighting) {
        const max = this.maxHp.get(s.id) ?? HP[s.kind] * PER_SQUAD;
        s.health = Math.max(0, s.health - dt * max * 0.004);
        s.alive = Math.min(PER_SQUAD, Math.ceil((s.health / max) * PER_SQUAD));
        s.morale = Math.max(0, s.morale - dt * 4);
      } else {
        s.morale = Math.min(100, s.morale + dt * 2);
      }
      if (s.morale <= 0) s.mode = 'flee';
      if (s.alive <= 0) s.mode = 'dead';
      if (fighting && !wasFighting && s.side === 'khanate' && this.t - this.lastCharge >= CHARGE_GAP) {
        this.lastCharge = this.t;
        this.queueCharge = s.id;
      }
    });
    if (this.cartList.length) this.updateCarts(dt);
    this.soundEvents(dt);
  }

  /** Караван едет, погоня бьёт по повозкам; все доехали или разбиты — победа. */
  private updateCarts(dt: number): void {
    for (const cart of this.cartList) {
      if (cart.status !== 'moving') continue;
      for (const a of CART_ATTACKS) {
        if (a.cartId !== cart.id) continue;
        const overlap = Math.min(this.t, a.at + a.duration) - Math.max(this.t - dt, a.at);
        if (overlap > 0) cart.health -= (a.damage / a.duration) * overlap;
      }
      if (cart.health <= 0) {
        cart.health = 0;
        cart.status = 'lost';
        emit({ type: 'cartLost', cartId: cart.id });
        continue;
      }
      cart.x = Math.min(CART_FINISH_X, cart.x + CART_SPEED * dt);
      if (cart.x >= CART_FINISH_X) cart.status = 'saved';
    }
    if (!this.finished && this.cartList.every((c) => c.status !== 'moving')) {
      this.finished = true;
      emit({ type: 'victory', scene: '1.2' });
    }
  }

  /** Повозка, по которой сейчас бьёт погоня (для места удара). */
  private attackedCart(): CartState | null {
    for (const a of CART_ATTACKS) {
      if (this.t >= a.at && this.t < a.at + a.duration) {
        const cart = this.cartList.find((c) => c.id === a.cartId && c.status === 'moving');
        if (cart) return cart;
      }
    }
    return null;
  }

  /** hit / volley / charge для звука — не чаще EVENT_STEP. */
  private soundEvents(dt: number): void {
    this.eventClock += dt;
    if (this.eventClock < EVENT_STEP) return;
    this.eventClock = 0;
    if (this.queueCharge !== null) {
      emit({ type: 'charge', squadId: this.queueCharge });
      this.queueCharge = null;
      return;
    }
    const cart = this.attackedCart();
    const fighters = this.list.filter((s) => s.mode === 'fight');
    if (this.scene === '1.2' && !cart) return;
    if (!cart && !fighters.length) return;
    const turn = this.eventTurn++ % 3;
    const enemy = this.list.find((s) => s.side === 'enemy' && s.kind === 'archer');
    const own = this.list.find((s) => s.side === 'khanate' && s.mode !== 'dead');
    if (turn === 2 && enemy && own) {
      emit({ type: 'volley', fromId: enemy.id, toId: own.id });
      return;
    }
    const at = cart ?? fighters[this.eventTurn % fighters.length];
    emit({ type: 'hit', x: at.x, z: at.z, kind: cart ? 'batyr' : (at as SquadState).kind });
  }
}

function squad(id: number, kind: SquadKind, side: SquadState['side'], boost: number): SquadState {
  return {
    id, kind, side, x: id * 4, z: 0, facing: 0,
    alive: PER_SQUAD,
    health: HP[kind] * PER_SQUAD * boost,
    morale: 100, mode: 'idle', targetId: null,
  };
}
