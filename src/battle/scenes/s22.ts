import type { Building, Progress, Side, SquadKind, SquadState } from '../../core/types'
import { MAP_HALF_SIZE, SKIRMISH_ROUNDS } from '../balance'
import { spawnWave, type Visible } from '../enemyAI'
import { makeSquad } from '../scenes'

const BUILDING_SQUAD: Record<Building, SquadKind> = {
  yurt: 'spear',
  corral: 'batyr',
  muster: 'archer',
}

const LINE_SPACING = 22
const MAX_ROW_SQUADS = 4
const ROW_DEPTH = 16
const MAX_ARMY_SQUADS = 8
const REINFORCEMENT_X_LIMIT = 180
const REINFORCEMENT_Z_OFFSET = 12
const REINFORCEMENT_Z_MARGIN = 16

const living = (u: SquadState) => u.mode !== 'dead' && u.alive > 0

export function composeArmy(scene: '2.2' | '2.4', progress: Progress): SquadKind[] {
  const army: SquadKind[] = ['archer', 'spear']
  for (const building of new Set(progress.buildings)) {
    army.push(BUILDING_SQUAD[building])
  }
  if (scene === '2.4') {
    const wins = Math.min(2, Math.max(0, progress.skirmishesWon))
    for (let i = 0; i < wins; i++) {
      army.push(i % 2 === 0 ? 'batyr' : 'archer')
    }
    if (progress.saved.includes('shezhire')) {
      army.push('batyr')
    }
  }
  return army.slice(0, MAX_ARMY_SQUADS)
}

export function arrangeLine(
  kinds: readonly SquadKind[],
  side: Side,
  z: number,
  firstId: number,
  allyHp = 1,
): SquadState[] {
  const twoRows = kinds.length > MAX_ROW_SQUADS
  const frontCount = twoRows ? Math.ceil(kinds.length / 2) : kinds.length
  const backCount = kinds.length - frontCount
  const rowDir = side === 'khanate' ? 1 : -1
  return kinds.map((kind, i) => {
    const row = i < frontCount ? 0 : 1
    const col = row === 0 ? i : i - frontCount
    const rowLen = row === 0 ? frontCount : backCount
    const x = (col - (rowLen - 1) / 2) * LINE_SPACING
    const rowZ = row === 0 ? z : z + ROW_DEPTH * rowDir
    const squad = makeSquad(firstId + i, kind, side, x, rowZ)
    if (side === 'khanate') squad.health *= allyHp
    return squad
  })
}

export interface Skirmish {
  round: 1 | 2
  won: number
  retries: number
}

export function createSkirmish(progress: Progress, allyHp = 1) {
  const state: Skirmish = { round: 1, won: 0, retries: progress.retries }
  let done = false

  return {
    state,
    initialSquads(): SquadState[] {
      const allies = arrangeLine(composeArmy('2.2', progress), 'khanate', 26, 1, allyHp)
      const enemies = arrangeLine(SKIRMISH_ROUNDS[0], 'enemy', -28, allies.length + 1)
      return [...allies, ...enemies]
    },
    step(units: SquadState[], visible: Visible): 'victory' | 'defeat' | undefined {
      if (done) return undefined
      const allies = units.filter(u => u.side === 'khanate' && living(u))
      if (!allies.length) {
        done = true
        return 'defeat'
      }
      const enemies = units.filter(u => u.side === 'enemy' && living(u))
      if (!enemies.length) {
        if (state.round === 1) {
          state.won = 1
          state.round = 2
          if (units.filter(u => u.side === 'khanate').length < MAX_ARMY_SQUADS) {
            const avgX = allies.reduce((sum, u) => sum + u.x, 0) / allies.length
            const avgZ = allies.reduce((sum, u) => sum + u.z, 0) / allies.length
            const x = Math.max(-REINFORCEMENT_X_LIMIT, Math.min(REINFORCEMENT_X_LIMIT, avgX))
            const z = Math.min(MAP_HALF_SIZE - REINFORCEMENT_Z_MARGIN, avgZ + REINFORCEMENT_Z_OFFSET)
            const maxId = units.reduce((max, u) => Math.max(max, u.id), 0)
            const reinforcement = makeSquad(maxId + 1, 'batyr', 'khanate', x, z)
            reinforcement.health *= allyHp
            units.push(reinforcement)
          }
          spawnWave(units, SKIRMISH_ROUNDS[1], visible) || spawnWave(units, SKIRMISH_ROUNDS[1], () => false)
          return undefined
        }
        state.won = 2
        done = true
        return 'victory'
      }
      return undefined
    },
  }
}
