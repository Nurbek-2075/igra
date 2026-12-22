import type { CartState, GameEvent, SquadState } from '../core/types'
import type { Abilities } from './abilities'
import {
  ADVANTAGE, ENEMY_HP, FLEE_TICKS, MAP_HALF_SIZE, MAX_MORALE,
  MORALE_LOSS_PER_PERCENT, RALLY_MORALE, RECOVERY_PER_SECOND, SOLDIERS,
  stats, strongAgainst, TARGET_INTERVAL, TICKS_PER_SECOND,
} from './balance'

const distance = (a: SquadState, b: SquadState) => Math.hypot(a.x - b.x, a.z - b.z)
const clamp = (x: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, x))
const emptyTargets: ReadonlyMap<number, number> = new Map()
const VOLLEY_INTERVAL = 36
const HIT_INTERVAL = 12
const CHARGE_INTERVAL = 150

function nearest(unit: SquadState, units: readonly SquadState[]) {
  let target: SquadState | undefined
  let best: number = stats[unit.kind].range + 1e-9
  for (const other of units) {
    if (other.side === unit.side || other.mode === 'dead') continue
    const d = distance(unit, other)
    if (d < best || (d === best && (!target || other.id < target.id))) {
      best = d
      target = other
    }
  }
  return target
}

interface Incoming {
  damage: number
  source: SquadState
}

export function createCombat(allyHp = 1, abilities?: Abilities, onEvent?: (event: GameEvent) => void,
  squadSize = SOLDIERS) {
  const fleeing = new Map<number, number>()
  const nextSearch = new Map<number, number>()
  const nextVolley = new Map<number, number>()
  const nextHit = new Map<number, number>()
  const nextCharge = new Map<number, number>()
  const prevMode = new Map<number, SquadState['mode']>()
  const hits = new Map<number, Incoming>()
  const cartHits = new Map<number, number>()
  let tick = 0

  return function step(units: readonly SquadState[], attacks: ReadonlyMap<number, number>,
    carts: readonly CartState[] = [], cartTargets: ReadonlyMap<number, number> = emptyTargets): number[] {
    hits.clear()
    cartHits.clear()
    const lostCartIds: number[] = []
    for (const u of units) {
      if (u.mode !== 'flee') continue
      const travel = stats[u.kind].speed / TICKS_PER_SECOND
      u.x = clamp(u.x + Math.sin(u.facing) * travel)
      u.z = clamp(u.z + Math.cos(u.facing) * travel)
    }

    const allyDmgMult = abilities?.allyDamageMultiplier() ?? 1
    const allyTakenMult = abilities?.allyDamageTakenMultiplier() ?? 1
    const allyRecovery = abilities?.allyMoraleRecovery() ?? RECOVERY_PER_SECOND

    // Сначала фиксируем все удары по составу войск на начало шага.
    for (const u of units) {
      const wasMode = prevMode.get(u.id)
      if (u.mode === 'dead' || u.mode === 'flee' || u.mode === 'move') {
        prevMode.set(u.id, u.mode)
        continue
      }
      if (u.side === 'enemy') {
        const cartId = cartTargets.get(u.id)
        if (cartId !== undefined) {
          const cart = carts.find(c => c.id === cartId && c.status === 'moving')
          if (cart && Math.hypot(cart.x - u.x, cart.z - u.z) <= stats[u.kind].range + 1e-9) {
            u.mode = 'fight'
            u.targetId = null
            u.facing = Math.atan2(cart.x - u.x, cart.z - u.z)
            const damage = stats[u.kind].damage * u.alive / TICKS_PER_SECOND
            cartHits.set(cart.id, (cartHits.get(cart.id) ?? 0) + damage)
            if (onEvent && tick >= (nextHit.get(u.id) ?? 0)) {
              nextHit.set(u.id, tick + HIT_INTERVAL)
              onEvent({ type: 'hit', x: cart.x, z: cart.z, kind: u.kind })
            }
          } else {
            u.targetId = null
            u.mode = 'idle'
          }
          prevMode.set(u.id, u.mode)
          continue
        }
      }
      let target: SquadState | undefined
      if (u.side === 'enemy') {
        target = units.find(v => v.id === u.targetId)
      } else if (attacks.has(u.id)) {
        target = units.find(v => v.id === attacks.get(u.id))
      } else if (tick >= (nextSearch.get(u.id) ?? 0)) {
        target = nearest(u, units)
        nextSearch.set(u.id, tick + TARGET_INTERVAL)
      } else if (u.targetId !== null) {
        target = units.find(v => v.id === u.targetId)
      }
      if (!target || target.mode === 'dead' || distance(u, target) > stats[u.kind].range + 1e-9) {
        u.targetId = null
        u.mode = 'idle'
        prevMode.set(u.id, u.mode)
        continue
      }
      const enteringFight = wasMode === 'move'
      u.mode = 'fight'
      u.targetId = target.id
      u.facing = Math.atan2(target.x - u.x, target.z - u.z)
      if (onEvent) {
        if (u.kind === 'batyr' && enteringFight && tick >= (nextCharge.get(u.id) ?? 0)) {
          nextCharge.set(u.id, tick + CHARGE_INTERVAL)
          onEvent({ type: 'charge', squadId: u.id })
        }
        if (u.kind === 'archer') {
          if (tick >= (nextVolley.get(u.id) ?? 0)) {
            nextVolley.set(u.id, tick + VOLLEY_INTERVAL)
            onEvent({ type: 'volley', fromId: u.id, toId: target.id })
          }
        } else if (tick >= (nextHit.get(u.id) ?? 0)) {
          nextHit.set(u.id, tick + HIT_INTERVAL)
          onEvent({ type: 'hit', x: target.x, z: target.z, kind: u.kind })
        }
      }
      const factor = strongAgainst[u.kind] === target.kind ? ADVANTAGE : 1
      const atkMult = u.side === 'khanate' ? allyDmgMult : 1
      const defMult = target.side === 'khanate'
        ? allyTakenMult
        : (abilities?.enemyDamageTakenMultiplier(target.id) ?? 1)
      const damage = stats[u.kind].damage * u.alive * factor * atkMult * defMult / TICKS_PER_SECOND
      const hit = hits.get(target.id)
      if (hit) hit.damage += damage
      else hits.set(target.id, { damage, source: u })
      prevMode.set(u.id, u.mode)
    }

    for (const u of units) {
      if (u.mode === 'dead') continue
      const hit = hits.get(u.id)
      if (hit) {
        const hp = stats[u.kind].hp * (u.side === 'enemy' ? ENEMY_HP : allyHp)
        // Исключаем дробный остаток на границе гибели бойца.
        u.health = Math.max(0, u.health - hit.damage)
        u.alive = Math.ceil(Math.max(0, u.health - 1e-9) / hp)
        if (!u.alive) {
          u.health = u.morale = 0
          u.mode = 'dead'
          u.targetId = null
          fleeing.delete(u.id)
          for (const attacker of units) {
            if (attacker.targetId !== u.id) continue
            attacker.mode = 'idle'
            attacker.targetId = null
          }
          continue
        }
        const lostPercent = hit.damage * 100 / (hp * squadSize)
        u.morale = Math.max(0, u.morale - lostPercent * MORALE_LOSS_PER_PERCENT)
      }
      if (u.mode === 'flee') {
        if (tick === fleeing.get(u.id)) {
          fleeing.delete(u.id)
          u.morale = RALLY_MORALE
          u.mode = 'idle'
        }
      } else if (hit && u.morale <= 1e-9) {
        u.mode = 'flee'
        u.morale = 0
        u.targetId = null
        u.facing = Math.atan2(u.x - hit.source.x, u.z - hit.source.z)
        fleeing.set(u.id, tick + FLEE_TICKS)
      } else if (!hit && u.mode !== 'fight') {
        const rec = u.side === 'khanate' ? allyRecovery : RECOVERY_PER_SECOND
        u.morale = Math.min(MAX_MORALE, u.morale + rec / TICKS_PER_SECOND)
      }
    }
    for (const cart of carts) {
      if (cart.status !== 'moving') continue
      const damage = cartHits.get(cart.id)
      if (!damage) continue
      cart.health = Math.max(0, cart.health - damage)
      if (cart.health <= 1e-9) {
        cart.health = 0
        cart.status = 'lost'
        lostCartIds.push(cart.id)
      }
    }
    tick++
    return lostCartIds
  }
}
