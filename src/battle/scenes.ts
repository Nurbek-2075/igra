import type { Side, SquadKind, SquadState } from '../core/types'
import { ENEMY_HP, MAX_MORALE, opening, SOLDIERS, stats } from './balance'

export function makeSquad(id: number, kind: SquadKind, side: Side, x: number, z: number): SquadState {
  return {
    id, kind, side, x, z,
    facing: side === 'khanate' ? Math.PI : 0,
    alive: SOLDIERS,
    health: Math.round(stats[kind].hp * SOLDIERS * (side === 'enemy' ? ENEMY_HP : 1)),
    morale: MAX_MORALE,
    mode: 'idle',
    targetId: null,
  }
}

export function openingSquads(): SquadState[] {
  return opening.map(([kind, side, x, z], i) => makeSquad(i + 1, kind, side, x, z))
}
