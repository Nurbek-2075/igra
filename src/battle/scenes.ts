import type { Side, SquadKind, SquadState } from '../core/types'
import { CARAVAN_SQUADS, DEFENSE_OPENING, DEFENSE_SOLDIERS, ENEMY_HP, MAX_MORALE, opening, SOLDIERS, stats } from './balance'

export function makeSquad(id: number, kind: SquadKind, side: Side, x: number, z: number,
  facing = side === 'khanate' ? Math.PI : 0, count = SOLDIERS): SquadState {
  return {
    id, kind, side, x, z,
    facing,
    alive: count,
    health: Math.round(stats[kind].hp * count * (side === 'enemy' ? ENEMY_HP : 1)),
    morale: MAX_MORALE,
    mode: 'idle',
    targetId: null,
  }
}

export function openingSquads(): SquadState[] {
  return opening.map(([kind, side, x, z], i) => makeSquad(i + 1, kind, side, x, z))
}

export function defenseSquads(): SquadState[] {
  return DEFENSE_OPENING.map(([kind, side, x, z], i) =>
    makeSquad(i + 1, kind, side, x, z, side === 'khanate' ? Math.PI : 0, DEFENSE_SOLDIERS),
  )
}

export function caravanSquads(): SquadState[] {
  return CARAVAN_SQUADS.map(([kind, side, x, z], i) => makeSquad(i + 1, kind, side, x, z, Math.PI / 2))
}
