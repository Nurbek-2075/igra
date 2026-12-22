import { describe, expect, it } from 'vitest'
import { createAbilities } from './abilities'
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
import type { Knowledge, SquadState } from '../core/types'

function makeSquad(overrides: Partial<SquadState> = {}): SquadState {
  return {
    id: 1,
    kind: 'spear',
    side: 'khanate',
    x: 0,
    z: 0,
    facing: 0,
    alive: 20,
    health: 1400,
    morale: 100,
    mode: 'idle',
    targetId: null,
    ...overrides,
  }
}

function stepN(
  abilities: ReturnType<typeof createAbilities>,
  n: number,
  units: readonly SquadState[] = [],
) {
  for (let i = 0; i < n; i++) {
    abilities.step(units)
  }
}

const ALL_KNOWLEDGE_COMBOS: readonly (readonly Knowledge[])[] = [
  [],
  ['kui'],
  ['shezhire'],
  ['craft'],
  ['kui', 'shezhire'],
  ['kui', 'craft'],
  ['shezhire', 'craft'],
  ['kui', 'shezhire', 'craft'],
]

describe('createAbilities - all 8 Knowledge combinations', () => {
  for (const saved of ALL_KNOWLEDGE_COMBOS) {
    const label = saved.length === 0 ? '[]' : `[${saved.join(', ')}]`
    const hasKui = saved.includes('kui')
    const hasCraft = saved.includes('craft')

    it(`handles knowledge set ${label}`, () => {
      const abilities = createAbilities(saved)
      const ally = makeSquad({ id: 1, side: 'khanate', x: 0, z: 20 })
      const enemy = makeSquad({ id: 10, side: 'enemy', x: 0, z: -20, targetId: 1 })
      const units = [ally, enemy]

      // Passive craft damage reduction
      expect(abilities.allyDamageTakenMultiplier()).toBe(hasCraft ? CRAFT_DAMAGE_TAKEN : 1)

      // Kui gating, duration, recovery, cooldown
      expect(abilities.canUse('kui')).toBe(hasKui)
      expect(abilities.allyMoraleRecovery()).toBe(RECOVERY_PER_SECOND)
      const kuiResult = abilities.use('kui', units, new Set([1]))
      expect(kuiResult.ok).toBe(hasKui)

      if (hasKui) {
        expect(abilities.isActive('kui')).toBe(true)
        expect(abilities.allyMoraleRecovery()).toBe(KUI_RECOVERY)
        expect(abilities.cooldown('kui')).toBe(ABILITY_COOLDOWN.kui)
        expect(abilities.canUse('kui')).toBe(false)
      } else {
        expect(abilities.isActive('kui')).toBe(false)
        expect(abilities.allyMoraleRecovery()).toBe(RECOVERY_PER_SECOND)
        expect(abilities.cooldown('kui')).toBe(0)
        expect(abilities.canUse('kui')).toBe(false)
      }

      // Uran: 1.25x for exact 300 ticks, 1.0x after tick 300, cooldown exact 1200 ticks
      expect(abilities.canUse('uran')).toBe(true)
      expect(abilities.allyDamageMultiplier()).toBe(1)
      expect(abilities.use('uran', units, new Set()).ok).toBe(true)
      expect(abilities.isActive('uran')).toBe(true)
      expect(abilities.allyDamageMultiplier()).toBe(URAN_DAMAGE)
      expect(abilities.cooldown('uran')).toBe(ABILITY_COOLDOWN.uran)
      expect(abilities.canUse('uran')).toBe(false)

      const uranTicks = ABILITY_DURATION.uran * TICKS_PER_SECOND // 300
      stepN(abilities, uranTicks - 1, units)
      expect(abilities.isActive('uran')).toBe(true)
      expect(abilities.allyDamageMultiplier()).toBe(URAN_DAMAGE)

      stepN(abilities, 1, units)
      expect(abilities.isActive('uran')).toBe(false)
      expect(abilities.allyDamageMultiplier()).toBe(1)

      if (hasKui) {
        const kuiTicks = ABILITY_DURATION.kui * TICKS_PER_SECOND // 450
        stepN(abilities, kuiTicks - uranTicks - 1, units)
        expect(abilities.isActive('kui')).toBe(true)
        expect(abilities.allyMoraleRecovery()).toBe(KUI_RECOVERY)
        stepN(abilities, 1, units)
        expect(abilities.isActive('kui')).toBe(false)
        expect(abilities.allyMoraleRecovery()).toBe(RECOVERY_PER_SECOND)
      }

      // Finish uran cooldown (exact 1200 ticks total from activation)
      const uranCooldownTicks = ABILITY_COOLDOWN.uran * TICKS_PER_SECOND
      const elapsedSinceUran = hasKui ? ABILITY_DURATION.kui * TICKS_PER_SECOND : uranTicks
      stepN(abilities, uranCooldownTicks - elapsedSinceUran - 1, units)
      expect(abilities.canUse('uran')).toBe(false)
      expect(abilities.cooldown('uran')).toBeCloseTo(1 / TICKS_PER_SECOND, 6)

      stepN(abilities, 1, units)
      expect(abilities.canUse('uran')).toBe(true)
      expect(abilities.cooldown('uran')).toBe(0)

      // Feint works regardless of knowledge
      expect(abilities.canUse('feint')).toBe(true)
      const feintResult = abilities.use('feint', units, new Set([1]))
      expect(feintResult.ok).toBe(true)
      expect(abilities.isActive('feint')).toBe(true)
      expect(feintResult.retreatOrders?.get(1)).toEqual({ x: 0, z: 20 + FEINT_RETREAT })
      expect(abilities.enemyDamageTakenMultiplier(10)).toBe(FEINT_DAMAGE)
    })
  }
})

describe('createAbilities - feint mechanics', () => {
  it('moves selected allies 40m away from nearest enemy and ignores unselected', () => {
    const abilities = createAbilities()
    const ally1 = makeSquad({ id: 1, side: 'khanate', x: 10, z: 0 })
    const ally2 = makeSquad({ id: 2, side: 'khanate', x: 0, z: 50 })
    const nearEnemy = makeSquad({ id: 10, side: 'enemy', x: 0, z: 0, targetId: null })
    const farEnemy = makeSquad({ id: 11, side: 'enemy', x: 100, z: 0, targetId: null })

    const res = abilities.use('feint', [ally1, ally2, nearEnemy, farEnemy], new Set([1]))
    expect(res.ok).toBe(true)
    expect(res.retreatOrders?.size).toBe(1)
    const order = res.retreatOrders?.get(1)
    expect(order?.x).toBeCloseTo(10 + FEINT_RETREAT, 5)
    expect(order?.z).toBeCloseTo(0, 5)
    expect(res.retreatOrders?.has(2)).toBe(false)
  })

  it('falls back to all living non-fleeing allies when selection has none', () => {
    const abilities = createAbilities()
    const alive1 = makeSquad({ id: 1, side: 'khanate', x: 0, z: 10, mode: 'fight' })
    const alive2 = makeSquad({ id: 2, side: 'khanate', x: 30, z: 0, mode: 'idle' })
    const fleeing = makeSquad({ id: 3, side: 'khanate', x: 0, z: 30, mode: 'flee' })
    const dead = makeSquad({ id: 4, side: 'khanate', x: 0, z: 40, alive: 0, mode: 'dead' })
    const enemy = makeSquad({ id: 10, side: 'enemy', x: 0, z: 0 })

    // selectedIds references only fleeing/dead/nonexistent squads
    const res = abilities.use('feint', [alive1, alive2, fleeing, dead, enemy], new Set([3, 4, 99]))
    expect(res.ok).toBe(true)
    expect(res.retreatOrders?.size).toBe(2)
    expect(res.retreatOrders?.get(1)).toEqual({ x: 0, z: 10 + FEINT_RETREAT })
    expect(res.retreatOrders?.get(2)).toEqual({ x: 30 + FEINT_RETREAT, z: 0 })
    expect(res.retreatOrders?.has(3)).toBe(false)
    expect(res.retreatOrders?.has(4)).toBe(false)
  })

  it('clamps retreat target coordinates to [-200, 200]', () => {
    const abilities = createAbilities()
    const ally = makeSquad({ id: 1, side: 'khanate', x: 185, z: -190 })
    const enemy = makeSquad({ id: 10, side: 'enemy', x: 175, z: -180 })

    const res = abilities.use('feint', [ally, enemy], new Set([1]))
    expect(res.ok).toBe(true)
    const target = res.retreatOrders?.get(1)
    expect(target?.x).toBe(MAP_HALF_SIZE)
    expect(target?.z).toBe(-MAP_HALF_SIZE)
  })

  it('retreats south (0, 1) when no living enemy exists or distance is 0', () => {
    const abilitiesNoEnemy = createAbilities()
    const ally = makeSquad({ id: 1, side: 'khanate', x: 10, z: 10 })
    const deadEnemy = makeSquad({ id: 10, side: 'enemy', x: 10, z: 0, alive: 0, mode: 'dead' })

    const resNoEnemy = abilitiesNoEnemy.use('feint', [ally, deadEnemy], new Set([1]))
    expect(resNoEnemy.ok).toBe(true)
    expect(resNoEnemy.retreatOrders?.get(1)).toEqual({ x: 10, z: 10 + FEINT_RETREAT })

    const abilitiesZeroDist = createAbilities()
    const overlappingEnemy = makeSquad({ id: 11, side: 'enemy', x: 10, z: 10 })
    const resZeroDist = abilitiesZeroDist.use('feint', [ally, overlappingEnemy], new Set([1]))
    expect(resZeroDist.ok).toBe(true)
    expect(resZeroDist.retreatOrders?.get(1)).toEqual({ x: 10, z: 10 + FEINT_RETREAT })
  })

  it('returns { ok: false } without cooldown when no living non-fleeing allies exist', () => {
    const abilities = createAbilities()
    const fleeing = makeSquad({ id: 1, side: 'khanate', mode: 'flee' })
    const dead = makeSquad({ id: 2, side: 'khanate', alive: 0, mode: 'dead' })
    const enemy = makeSquad({ id: 10, side: 'enemy', x: 0, z: 0 })

    const res = abilities.use('feint', [fleeing, dead, enemy], new Set([1, 2]))
    expect(res).toEqual({ ok: false })
    expect(abilities.isActive('feint')).toBe(false)
    expect(abilities.cooldown('feint')).toBe(0)
    expect(abilities.canUse('feint')).toBe(true)
  })

  it('marks pursuing and within-55m enemies for exact 180 ticks, expires on tick 180, cooldown 1500 ticks', () => {
    const abilities = createAbilities()
    const ally = makeSquad({ id: 1, side: 'khanate', x: 0, z: 0 })
    const nearEnemy = makeSquad({ id: 10, side: 'enemy', x: 55, z: 0, targetId: null })
    const farPursuer = makeSquad({ id: 11, side: 'enemy', x: 120, z: 0, targetId: 1 })
    const farNeutral = makeSquad({ id: 12, side: 'enemy', x: 56, z: 0, targetId: null })
    const latePursuer = makeSquad({ id: 13, side: 'enemy', x: 150, z: 0, targetId: null })
    const units = [ally, nearEnemy, farPursuer, farNeutral, latePursuer]

    const res = abilities.use('feint', units, new Set([1]))
    expect(res.ok).toBe(true)
    expect(abilities.enemyDamageTakenMultiplier(10)).toBe(FEINT_DAMAGE)
    expect(abilities.enemyDamageTakenMultiplier(11)).toBe(FEINT_DAMAGE)
    expect(abilities.enemyDamageTakenMultiplier(12)).toBe(1)
    expect(abilities.enemyDamageTakenMultiplier(13)).toBe(1)

    // Enemy starts pursuing mid-feint at tick 50
    stepN(abilities, 50, units)
    latePursuer.targetId = 1
    stepN(abilities, 1, units)
    expect(abilities.enemyDamageTakenMultiplier(13)).toBe(FEINT_DAMAGE)

    // Still active on tick 179 (128 more steps -> 50 + 1 + 128 = 179)
    stepN(abilities, 128, units)
    expect(abilities.isActive('feint')).toBe(true)
    expect(abilities.enemyDamageTakenMultiplier(10)).toBe(FEINT_DAMAGE)
    expect(abilities.enemyDamageTakenMultiplier(11)).toBe(FEINT_DAMAGE)
    expect(abilities.enemyDamageTakenMultiplier(13)).toBe(FEINT_DAMAGE)

    // Expires on tick 180
    stepN(abilities, 1, units)
    expect(abilities.isActive('feint')).toBe(false)
    expect(abilities.enemyDamageTakenMultiplier(10)).toBe(1)
    expect(abilities.enemyDamageTakenMultiplier(11)).toBe(1)
    expect(abilities.enemyDamageTakenMultiplier(13)).toBe(1)

    // Cooldown exact 1500 ticks
    const feintCooldownTicks = ABILITY_COOLDOWN.feint * TICKS_PER_SECOND
    stepN(abilities, feintCooldownTicks - 180 - 1, units)
    expect(abilities.canUse('feint')).toBe(false)
    expect(abilities.cooldown('feint')).toBeCloseTo(1 / TICKS_PER_SECOND, 6)

    stepN(abilities, 1, units)
    expect(abilities.canUse('feint')).toBe(true)
    expect(abilities.cooldown('feint')).toBe(0)
  })
})

describe('createAbilities - pause semantics & double activation', () => {
  it('freezes cooldowns and active bonuses when step() is not called', () => {
    const abilities = createAbilities(['kui', 'craft'])
    const ally = makeSquad({ id: 1, side: 'khanate', x: 0, z: 0 })
    const enemy = makeSquad({ id: 10, side: 'enemy', x: 20, z: 0, targetId: 1 })
    const units = [ally, enemy]

    expect(abilities.use('uran', units, new Set([1])).ok).toBe(true)
    expect(abilities.use('kui', units, new Set([1])).ok).toBe(true)
    expect(abilities.use('feint', units, new Set([1])).ok).toBe(true)

    stepN(abilities, 10, units)
    const uranCd = abilities.cooldown('uran')
    const kuiCd = abilities.cooldown('kui')
    const feintCd = abilities.cooldown('feint')

    // No step() calls -> everything stays frozen
    expect(abilities.cooldown('uran')).toBe(uranCd)
    expect(abilities.cooldown('kui')).toBe(kuiCd)
    expect(abilities.cooldown('feint')).toBe(feintCd)
    expect(abilities.allyDamageMultiplier()).toBe(URAN_DAMAGE)
    expect(abilities.allyMoraleRecovery()).toBe(KUI_RECOVERY)
    expect(abilities.enemyDamageTakenMultiplier(10)).toBe(FEINT_DAMAGE)
    expect(abilities.allyDamageTakenMultiplier()).toBe(CRAFT_DAMAGE_TAKEN)

    // Cannot double-activate while on cooldown
    expect(abilities.use('uran', units, new Set([1])).ok).toBe(false)
    expect(abilities.use('kui', units, new Set([1])).ok).toBe(false)
    expect(abilities.use('feint', units, new Set([1])).ok).toBe(false)
    expect(abilities.cooldown('uran')).toBe(uranCd)
    expect(abilities.cooldown('kui')).toBe(kuiCd)
    expect(abilities.cooldown('feint')).toBe(feintCd)
  })
})
