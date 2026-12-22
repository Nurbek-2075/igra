import type { SquadState } from '../../core/types'
import { BANNER, DEFENSE_SECONDS, REINFORCEMENT_FRONT, REINFORCEMENTS, TICKS_PER_SECOND } from '../balance'
import { spawnWave, type Visible } from '../enemyAI'

export interface Defense {
  remaining: number
  wave: number
  retreat: boolean
  retries: number
}

export function createDefense(retries: number) {
  // Первая волна уже на карте в openingSquads().
  const state: Defense = { remaining: DEFENSE_SECONDS, wave: 1, retreat: false, retries }
  let tick = 0
  return {
    state,
    step(units: SquadState[], visible: Visible) {
      tick++
      const allies = units.filter(u => u.side === 'khanate' && u.mode !== 'dead' && u.alive > 0)
      if (!allies.length) return 'defeat' as const
      const next = REINFORCEMENTS[state.wave - 1]
      if (next && tick >= next.at * TICKS_PER_SECOND) {
        // Сначала пробуем север и фланги, оставляя свободным путь к знамени.
        if (spawnWave(units, next.kinds, (x,z) => z > REINFORCEMENT_FRONT || visible(x,z)) ||
            spawnWave(units, next.kinds, visible)) state.wave++
      }
      state.remaining = Math.max(0, DEFENSE_SECONDS - Math.floor(tick / TICKS_PER_SECOND))
      state.retreat = state.remaining === 0
      if (state.retreat && allies.some(u => Math.hypot(u.x - BANNER.x, u.z - BANNER.z) <= BANNER.radius)) {
        return 'victory' as const
      }
    },
  }
}
