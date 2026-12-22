import type { CartState, SquadKind, SquadState } from '../core/types'
import {
  ARCHER_DISTANCE, MAP_HALF_SIZE, SEPARATION_PASSES, SOLDIERS, SQUAD_GAP, stats,
  TARGET_INTERVAL, TICKS_PER_SECOND, WAVE_SPACING,
} from './balance'
import { makeSquad } from './scenes'

interface Point { x: number; z: number }

const clamp = (x: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, x))
const living = (u: SquadState) => u.mode !== 'dead' && u.alive > 0

function nearest(enemy: SquadState, units: readonly SquadState[]) {
  let best: SquadState | undefined
  let distance = Infinity
  for (const u of units) {
    if (u.side !== 'khanate' || !living(u)) continue
    const d = Math.hypot(u.x - enemy.x, u.z - enemy.z)
    if (d < distance || (d === distance && best && u.id < best.id)) {
      best = u
      distance = d
    }
  }
  return best
}

function nearestCart(enemy: SquadState, carts: readonly CartState[]) {
  let best: CartState | undefined
  let distance = Infinity
  for (const c of carts) {
    if (c.status !== 'moving') continue
    const d = Math.hypot(c.x - enemy.x, c.z - enemy.z)
    if (d < distance || (d === distance && best && c.id < best.id)) {
      best = c
      distance = d
    }
  }
  return best
}

// Если прямой подход занят, ищем свободное место на окружности удара.
function approach(enemy: SquadState, target: Point, units: readonly SquadState[], range: number,
  exclude?: SquadState) {
  const bearing = Math.atan2(enemy.z - target.z, enemy.x - target.x)
  const angle = 2 * Math.asin(SQUAD_GAP / (2 * range))
  const slots = Math.floor(2 * Math.PI / angle)
  for (let i = 0; i < slots; i++) {
    const a = bearing + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * angle
    const x = target.x + Math.cos(a) * range
    const z = target.z + Math.sin(a) * range
    if (Math.max(Math.abs(x), Math.abs(z)) > MAP_HALF_SIZE) continue
    if (units.some(u => u !== enemy && u !== exclude && living(u) &&
        Math.hypot(u.x - x, u.z - z) < SQUAD_GAP - 1e-8)) continue
    return { x, z }
  }
  return null
}

function moveToward(enemy: SquadState, target: Point, units: readonly SquadState[], exclude?: SquadState) {
  const dx = target.x - enemy.x, dz = target.z - enemy.z
  const d = Math.hypot(dx, dz)
  const { speed, range } = stats[enemy.kind]
  const bow = enemy.kind === 'archer'
  const desired = bow ? ARCHER_DISTANCE : range
  if (d > 0) enemy.facing = Math.atan2(dx, dz)
  if (d > desired + 1e-9 || (bow && d < desired - 1e-9)) {
    const spot = approach(enemy, target, units, desired, exclude)
    if (spot) {
      const x = spot.x - enemy.x, z = spot.z - enemy.z
      const scale = Math.min(1, speed / TICKS_PER_SECOND / Math.hypot(x, z))
      enemy.x = clamp(enemy.x + x * scale)
      enemy.z = clamp(enemy.z + z * scale)
    }
  }
  // Конные лучники могут стрелять при отходе, пока цель в пределах дальности.
  enemy.mode = Math.hypot(target.x - enemy.x, target.z - enemy.z) <= range + 1e-9 ? 'fight' : 'move'
}

export function createEnemyAI() {
  let tick = 0
  const targets = new Map<number, { unit: SquadState; until: number }>()
  const cartLocks = new Map<number, { cart: CartState; until: number }>()
  return (units: readonly SquadState[], carts: readonly CartState[] = []): ReadonlyMap<number, number> => {
    const cartTargets = new Map<number, number>()
    const hasMovingCarts = carts.some(c => c.status === 'moving')
    for (const enemy of units) {
      if (enemy.side !== 'enemy') continue
      if (!living(enemy) || enemy.mode === 'flee') {
        targets.delete(enemy.id)
        cartLocks.delete(enemy.id)
        continue
      }
      if (hasMovingCarts) {
        targets.delete(enemy.id)
        const lock = cartLocks.get(enemy.id)
        let cart = lock?.cart
        if (!lock || lock.cart.status !== 'moving' || tick >= lock.until) {
          cart = nearestCart(enemy, carts)
          if (cart) cartLocks.set(enemy.id, { cart, until: tick + TARGET_INTERVAL })
          else cartLocks.delete(enemy.id)
        }
        if (cart) {
          enemy.targetId = null
          cartTargets.set(enemy.id, cart.id)
          moveToward(enemy, cart, units)
          continue
        }
      } else {
        cartLocks.delete(enemy.id)
      }
      const lock = targets.get(enemy.id)
      let target = lock?.unit
      if (!lock || tick >= lock.until) {
        target = nearest(enemy, units)
        if (target) targets.set(enemy.id, { unit: target, until: tick + TARGET_INTERVAL })
        else targets.delete(enemy.id)
      }
      if (!target || !living(target)) {
        enemy.mode = 'idle'
        enemy.targetId = null
        continue
      }

      enemy.targetId = target.id
      moveToward(enemy, target, units, target)
    }
    tick++
    return cartTargets
  }
}

// Минимальный интервал меньше дальности копья. Коррекция не выталкивает из ближнего боя.
export function separateSquads(units: readonly SquadState[]) {
  for (let pass = 0; pass < SEPARATION_PASSES; pass++) {
    let changed = false
    for (let i = 0; i < units.length; i++) {
      const a = units[i]
      if (!living(a)) continue
      for (let j = i + 1; j < units.length; j++) {
        const b = units[j]
        if (!living(b)) continue
        const dx = b.x - a.x, dz = b.z - a.z
        const d = Math.hypot(dx, dz)
        if (d >= SQUAD_GAP - 1e-8) continue
        const push = (SQUAD_GAP - d) / 2
        const x = d ? dx / d : 1, z = d ? dz / d : 0
        a.x = clamp(a.x - x * push)
        a.z = clamp(a.z - z * push)
        b.x = clamp(b.x + x * push)
        b.z = clamp(b.z + z * push)
        changed = true
      }
    }
    if (!changed) break
  }
}

export type Visible = (x: number, z: number) => boolean

// Проверяем весь строй до добавления. Если видна вся карта, сценарий повторит попытку.
export function spawnWave(units: SquadState[], kinds: readonly SquadKind[], visible: Visible,
  anchor: Point = { x: 0, z: 0 }, count = SOLDIERS) {
  if (!kinds.length) return false
  const pending: SquadState[] = []
  const firstId = units.reduce((id, u) => Math.max(id, u.id + 1), 1)
  const margin = WAVE_SPACING / 2
  const maxRadius = anchor.x === 0 && anchor.z === 0 ? MAP_HALF_SIZE - margin : 2 * MAP_HALF_SIZE - margin
  for (let radius = WAVE_SPACING; radius <= maxRadius; radius += WAVE_SPACING) {
    for (const [dx, dz] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      for (let n = 0; n <= 2 * radius / WAVE_SPACING; n++) {
        const offset = Math.ceil(n / 2) * (n % 2 ? -1 : 1) * WAVE_SPACING
        const x = anchor.x + dx * radius - dz * offset
        const z = anchor.z + dz * radius + dx * offset
        if (Math.max(Math.abs(x), Math.abs(z)) > MAP_HALF_SIZE - margin) continue
        if (visible(x, z) || visible(x - margin, z - margin) || visible(x + margin, z - margin) ||
            visible(x - margin, z + margin) || visible(x + margin, z + margin)) continue
        if (units.some(u => living(u) && Math.hypot(u.x - x, u.z - z) < WAVE_SPACING)) continue
        if (pending.some(u => Math.hypot(u.x - x, u.z - z) < WAVE_SPACING)) continue
        pending.push(makeSquad(firstId + pending.length, kinds[pending.length], 'enemy', x, z, 0, count))
        if (pending.length === kinds.length) {
          units.push(...pending)
          return true
        }
      }
    }
  }
  return false
}
