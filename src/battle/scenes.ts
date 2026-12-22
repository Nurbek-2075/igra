import type { SquadState } from '../core/types'
import { ENEMY_HP, MAX_MORALE, opening, SOLDIERS, stats } from './balance'

// Б1. Общая расстановка для проверки панели до появления сценариев.
export function openingSquads(): SquadState[] {
  return opening.map(([kind, side, x, z], i) => ({
    id: i + 1, kind, side, x, z,
    facing: side === 'khanate' ? Math.PI : 0,
    alive: SOLDIERS,
    health: Math.round(stats[kind].hp * SOLDIERS * (side === 'enemy' ? ENEMY_HP : 1)),
    morale: MAX_MORALE,
    mode: 'idle',
    targetId: null,
  }))
}
