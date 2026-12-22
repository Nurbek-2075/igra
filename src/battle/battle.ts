import type { BattleApi, GameEvent, SceneId, SquadKind, SquadState } from '../core/types'
import { createEnemyAI, separateSquads, spawnWave, type Visible } from './enemyAI'
import { MAP_HALF_SIZE, stats, TICKS_PER_SECOND } from './balance'
import { openingSquads } from './scenes'
import { createCombat } from './combat'

interface Point { x: number; z: number }

// Дополнительные команды нужны только управлению и стенду Б1.
export interface BattleController extends BattleApi {
  moveTo(point: Point): boolean
  attack(id: number): boolean
  spawnWave(kinds: readonly SquadKind[], visible: Visible): boolean
  isSelected(id: number): boolean
  isPaused(): boolean
  finish(result: 'victory' | 'defeat'): void
}

export function createBattle(emit: (event: GameEvent) => void): BattleController {
  let active: SceneId | null = null
  let units: SquadState[] = []
  let selected = new Set<number>()
  const orders = new Map<number, Point>()
  const attacks = new Map<number, number>()
  let paused = false
  let ticks = 0
  let combat = createCombat()
  let think = createEnemyAI()

  function step() {
    for (const unit of units) {
      const target = attacks.get(unit.id)
      const goal = target === undefined ? orders.get(unit.id) :
        units.find(u => u.id === target && u.mode !== 'dead')
      if (!goal) {
        if (attacks.delete(unit.id)) {
          unit.mode = 'idle'
          unit.targetId = null
        }
        continue
      }
      const dx = goal.x - unit.x
      const dz = goal.z - unit.z
      const distance = Math.hypot(dx, dz)
      const range = target === undefined ? 0 : stats[unit.kind].range
      const travel = Math.min(stats[unit.kind].speed / TICKS_PER_SECOND, Math.max(0, distance - range))
      if (distance > 0) unit.facing = Math.atan2(dx, dz)
      if (target !== undefined && distance <= range + 1e-9) {
        unit.mode = 'fight'
      } else if (target === undefined && distance <= travel + 1e-9) {
        unit.x = goal.x
        unit.z = goal.z
        unit.mode = 'idle'
        orders.delete(unit.id)
      } else {
        unit.mode = 'move'
        unit.x += travel * dx / distance
        unit.z += travel * dz / distance
      }
    }
    think(units)
    combat(units, attacks)
    separateSquads(units)
    for (const unit of units) {
      if (unit.mode !== 'move') orders.delete(unit.id)
      if (unit.mode === 'dead' || unit.mode === 'flee') attacks.delete(unit.id)
      if (unit.mode === 'dead') selected.delete(unit.id)
    }
  }

  return {
    start(scene, _progress) {
      active = scene
      units = openingSquads()
      combat = createCombat()
      think = createEnemyAI()
      selected.clear()
      orders.clear()
      attacks.clear()
      paused = false
      ticks = 0
      emit({ type: 'sceneStart', scene })
    },
    squads: () => units,
    spawnWave: (kinds, visible) => !!active && !paused && spawnWave(units, kinds, visible),
    carts: () => [],
    select(ids) {
      selected = new Set(units.filter(u => u.side === 'khanate' && u.mode !== 'dead' && ids.includes(u.id)).map(u => u.id))
    },
    isSelected: id => selected.has(id),
    isPaused: () => paused,
    attack(id) {
      if (!active || paused || !units.some(u => u.id === id && u.side === 'enemy' && u.mode !== 'dead')) return false
      let accepted = false
      for (const u of units) {
        if (!selected.has(u.id) || u.mode === 'dead' || u.mode === 'flee') continue
        orders.delete(u.id)
        attacks.set(u.id, id)
        u.targetId = id
        u.mode = 'move'
        accepted = true
      }
      return accepted
    },
    moveTo({ x, z }) {
      if (!active || paused || !Number.isFinite(x) || !Number.isFinite(z) ||
        Math.max(Math.abs(x), Math.abs(z)) > MAP_HALF_SIZE) return false
      let accepted = false
      for (const unit of units) {
        if (unit.side !== 'khanate' || !selected.has(unit.id)) continue
        if (unit.mode === 'dead' || unit.mode === 'flee') continue
        unit.targetId = null
        attacks.delete(unit.id)
        orders.set(unit.id, { x, z })
        unit.mode = 'move'
        accepted = true
      }
      return accepted
    },
    // Приёмы появятся в Б8.
    useAbility: () => false,
    cooldown: () => 0,
    setPaused(value) { paused = value },
    update(dt) {
      if (!active || paused || !Number.isFinite(dt) || dt <= 0) return
      ticks += dt * TICKS_PER_SECOND
      while (ticks >= 1 - 1e-9) {
        step()
        ticks--
      }
    },
    finish(type) {
      if (!active) return
      const scene = active
      active = null
      emit({ type, scene })
    },
  }
}
