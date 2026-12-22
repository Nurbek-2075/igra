import type { BattleApi, GameEvent, SceneId, SquadState } from '../core/types'
import { stats, TICKS_PER_SECOND } from './balance'
import { openingSquads } from './scenes'
import { createCombat } from './combat'

interface Point { x: number; z: number }

// Дополнительные команды нужны только управлению и стенду Б1.
interface BattleController extends BattleApi {
  moveTo(point: Point): void
  finish(result: 'victory' | 'defeat'): void
}

export function createBattle(emit: (event: GameEvent) => void): BattleController {
  let active: SceneId | null = null
  let units: SquadState[] = []
  let selected = new Set<number>()
  const orders = new Map<number, Point>()
  let paused = false
  let ticks = 0
  let combat = createCombat()

  function step() {
    for (const unit of units) {
      const goal = orders.get(unit.id)
      if (!goal || unit.mode !== 'move') continue
      const dx = goal.x - unit.x
      const dz = goal.z - unit.z
      const distance = Math.hypot(dx, dz)
      const travel = stats[unit.kind].speed / TICKS_PER_SECOND
      if (distance > 0) unit.facing = Math.atan2(dx, dz)
      if (distance <= travel + 1e-9) {
        unit.x = goal.x
        unit.z = goal.z
        unit.mode = 'idle'
        orders.delete(unit.id)
      } else {
        unit.x += travel * dx / distance
        unit.z += travel * dz / distance
      }
    }
    combat(units)
    for (const unit of units) {
      if (unit.mode !== 'move') orders.delete(unit.id)
    }
  }

  return {
    start(scene, _progress) {
      active = scene
      units = openingSquads()
      combat = createCombat()
      selected.clear()
      orders.clear()
      paused = false
      ticks = 0
      emit({ type: 'sceneStart', scene })
    },
    squads: () => units,
    carts: () => [],
    select(ids) {
      selected = new Set(ids)
    },
    moveTo({ x, z }) {
      if (!active || paused || !Number.isFinite(x) || !Number.isFinite(z)) return
      for (const unit of units) {
        if (unit.side !== 'khanate' || !selected.has(unit.id)) continue
        if (unit.mode === 'dead' || unit.mode === 'flee') continue
        unit.targetId = null
        orders.set(unit.id, { x, z })
        unit.mode = 'move'
      }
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
