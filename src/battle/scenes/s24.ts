import type { Progress, SquadState } from '../../core/types'
import {
  FINAL_START_ENEMIES,
  FINAL_VICTORY_LOSS,
  FINAL_WAVE_AT,
  FINAL_WAVE_ENEMIES,
  REINFORCEMENT_FRONT,
  SOLDIERS,
  TICKS_PER_SECOND,
} from '../balance'
import { spawnWave, type Visible } from '../enemyAI'
import { arrangeLine, composeArmy } from './s22'

export interface FinalBattle {
  wave: number
  enemyTotal: number
  enemyLost: number
  retries: number
}

export function createFinalBattle(progress: Progress, allyHp = 1) {
  const enemyTotal = (FINAL_START_ENEMIES.length + FINAL_WAVE_ENEMIES.length) * SOLDIERS
  const state: FinalBattle = { wave: 1, enemyTotal, enemyLost: 0, retries: progress.retries }
  let tick = 0
  let done = false

  return {
    state,
    initialSquads(): SquadState[] {
      const allies = arrangeLine(composeArmy('2.4', progress), 'khanate', 32, 1, allyHp)
      const enemies = arrangeLine(FINAL_START_ENEMIES, 'enemy', -34, allies.length + 1)
      return [...allies, ...enemies]
    },
    step(units: SquadState[], visible: Visible): 'victory' | 'defeat' | undefined {
      if (done) return undefined
      tick++
      const allies = units.filter(u => u.side === 'khanate' && u.mode !== 'dead' && u.alive > 0)
      if (!allies.length) {
        done = true
        return 'defeat'
      }
      if (state.wave === 1 && tick >= FINAL_WAVE_AT * TICKS_PER_SECOND) {
        if (
          spawnWave(units, FINAL_WAVE_ENEMIES, (x, z) => z > REINFORCEMENT_FRONT || visible(x, z)) ||
          spawnWave(units, FINAL_WAVE_ENEMIES, visible)
        ) {
          state.wave = 2
        }
      }
      const aliveEnemies =
        units
          .filter(u => u.side === 'enemy' && u.mode !== 'dead')
          .reduce((sum, u) => sum + u.alive, 0) +
        (state.wave === 1 ? FINAL_WAVE_ENEMIES.length * SOLDIERS : 0)
      state.enemyLost = Math.max(0, state.enemyTotal - aliveEnemies)
      if (state.enemyLost >= Math.ceil(state.enemyTotal * FINAL_VICTORY_LOSS)) {
        done = true
        for (const u of units) {
          if (u.side === 'enemy' && u.mode !== 'dead') {
            u.mode = 'flee'
            u.morale = 0
            u.targetId = null
            u.facing = Math.PI
          }
        }
        return 'victory'
      }
      return undefined
    },
  }
}
