import {
  ABILITY_COOLDOWN,
  ABILITY_DURATION,
  CRAFT_DAMAGE_TAKEN,
  FEINT_DAMAGE,
  FEINT_RETREAT,
  KUI_RECOVERY,
  MAP_HALF_SIZE,
  RECOVERY_PER_SECOND,
  TICKS_PER_SECOND,
  URAN_DAMAGE,
} from './balance'
import type { AbilityName, Knowledge, SquadState } from '../core/types'

const FEINT_MARK_RADIUS = 55

export interface AbilityResult {
  ok: boolean
  retreatOrders?: Map<number, { x: number; z: number }>
}

export interface Abilities {
  use(name: AbilityName, units: readonly SquadState[], selectedIds: ReadonlySet<number>): AbilityResult
  cooldown(name: AbilityName): number
  step(units: readonly SquadState[]): void
  allyDamageMultiplier(): number
  allyDamageTakenMultiplier(): number
  enemyDamageTakenMultiplier(enemyId: number): number
  allyMoraleRecovery(): number
  isActive(name: AbilityName): boolean
  canUse(name: AbilityName): boolean
}

function clampCoord(value: number): number {
  return Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, value))
}

function isLiving(unit: SquadState): boolean {
  return unit.alive > 0 && unit.mode !== 'dead'
}

export function createAbilities(saved: readonly Knowledge[] = []): Abilities {
  const hasKui = saved.includes('kui')
  const hasCraft = saved.includes('craft')

  const cooldownTicks: Record<AbilityName, number> = {
    uran: 0,
    feint: 0,
    kui: 0,
  }
  const activeTicks = {
    uran: 0,
    kui: 0,
  }

  let feintWindowTicks = 0
  const feintingIds = new Set<number>()
  const feintVulnTicks = new Map<number, number>()

  function canUse(name: AbilityName): boolean {
    if (name === 'kui' && !hasKui) return false
    return cooldownTicks[name] === 0
  }

  function markEnemy(enemyId: number, ticks: number): void {
    const prev = feintVulnTicks.get(enemyId) ?? 0
    if (ticks > prev) feintVulnTicks.set(enemyId, ticks)
  }

  function use(
    name: AbilityName,
    units: readonly SquadState[],
    selectedIds: ReadonlySet<number>,
  ): AbilityResult {
    if (!canUse(name)) return { ok: false }

    if (name === 'uran') {
      cooldownTicks.uran = ABILITY_COOLDOWN.uran * TICKS_PER_SECOND
      activeTicks.uran = ABILITY_DURATION.uran * TICKS_PER_SECOND
      return { ok: true }
    }

    if (name === 'kui') {
      cooldownTicks.kui = ABILITY_COOLDOWN.kui * TICKS_PER_SECOND
      activeTicks.kui = ABILITY_DURATION.kui * TICKS_PER_SECOND
      return { ok: true }
    }

    const livingAllies = units.filter(
      (u) => u.side === 'khanate' && isLiving(u) && u.mode !== 'flee',
    )
    const selectedAllies = livingAllies.filter((u) => selectedIds.has(u.id))
    const feinting = selectedAllies.length > 0 ? selectedAllies : livingAllies
    if (feinting.length === 0) return { ok: false }

    cooldownTicks.feint = ABILITY_COOLDOWN.feint * TICKS_PER_SECOND
    feintWindowTicks = ABILITY_DURATION.feint * TICKS_PER_SECOND
    feintingIds.clear()

    const livingEnemies = units.filter((u) => u.side === 'enemy' && isLiving(u))
    const retreatOrders = new Map<number, { x: number; z: number }>()

    for (const u of feinting) {
      feintingIds.add(u.id)

      let nearest: SquadState | null = null
      let nearestDist = Infinity
      for (const e of livingEnemies) {
        const dist = Math.hypot(u.x - e.x, u.z - e.z)
        if (dist < nearestDist) {
          nearestDist = dist
          nearest = e
        }
      }

      let dirX = 0
      let dirZ = 1
      if (nearest !== null && nearestDist > 0) {
        dirX = (u.x - nearest.x) / nearestDist
        dirZ = (u.z - nearest.z) / nearestDist
      }

      retreatOrders.set(u.id, {
        x: clampCoord(u.x + dirX * FEINT_RETREAT),
        z: clampCoord(u.z + dirZ * FEINT_RETREAT),
      })
    }

    for (const e of livingEnemies) {
      const pursuing = e.targetId !== null && feintingIds.has(e.targetId)
      const nearby = feinting.some(
        (u) => Math.hypot(u.x - e.x, u.z - e.z) <= FEINT_MARK_RADIUS,
      )
      if (pursuing || nearby) {
        markEnemy(e.id, feintWindowTicks)
      }
    }

    return { ok: true, retreatOrders }
  }

  function step(units: readonly SquadState[]): void {
    cooldownTicks.uran = Math.max(0, cooldownTicks.uran - 1)
    cooldownTicks.feint = Math.max(0, cooldownTicks.feint - 1)
    cooldownTicks.kui = Math.max(0, cooldownTicks.kui - 1)

    activeTicks.uran = Math.max(0, activeTicks.uran - 1)
    activeTicks.kui = Math.max(0, activeTicks.kui - 1)
    feintWindowTicks = Math.max(0, feintWindowTicks - 1)

    for (const [id, ticks] of feintVulnTicks) {
      const next = ticks - 1
      if (next <= 0) feintVulnTicks.delete(id)
      else feintVulnTicks.set(id, next)
    }

    if (feintWindowTicks > 0) {
      for (const e of units) {
        if (e.side === 'enemy' && isLiving(e) && e.targetId !== null && feintingIds.has(e.targetId)) {
          markEnemy(e.id, feintWindowTicks)
        }
      }
    } else {
      feintingIds.clear()
    }
  }

  return {
    use,
    cooldown: (name) => cooldownTicks[name] / TICKS_PER_SECOND,
    step,
    allyDamageMultiplier: () => (activeTicks.uran > 0 ? URAN_DAMAGE : 1),
    allyDamageTakenMultiplier: () => (hasCraft ? CRAFT_DAMAGE_TAKEN : 1),
    enemyDamageTakenMultiplier: (enemyId) => ((feintVulnTicks.get(enemyId) ?? 0) > 0 ? FEINT_DAMAGE : 1),
    allyMoraleRecovery: () => (activeTicks.kui > 0 ? KUI_RECOVERY : RECOVERY_PER_SECOND),
    isActive: (name) => (name === 'feint' ? feintWindowTicks > 0 : activeTicks[name] > 0),
    canUse,
  }
}
