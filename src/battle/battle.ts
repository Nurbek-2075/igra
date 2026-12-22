import type { BattleApi, GameEvent, Progress, SceneId, SquadKind, SquadState } from '../core/types'
import { createDefense, type Defense } from './scenes/s11'
import { createCaravan, type Caravan } from './scenes/s12'
import { createSkirmish, type Skirmish } from './scenes/s22'
import { createFinalBattle, type FinalBattle } from './scenes/s24'
import { createAbilities, type Abilities } from './abilities'
import { createEnemyAI, separateSquads, spawnWave, type Visible } from './enemyAI'
import { DEFENSE_SOLDIERS, MAP_HALF_SIZE, RETRY_HP, SOLDIERS, stats, TICKS_PER_SECOND } from './balance'
import { caravanSquads, defenseSquads, openingSquads } from './scenes'
import { createCombat } from './combat'

interface Point { x: number; z: number }

const BATTLE_SCENES = new Set<SceneId>(['1.1', '1.2', '2.2', '2.4'])

// Дополнительные команды нужны только управлению и стенду Б1.
export interface BattleController extends BattleApi {
  defense(): Readonly<Defense> | undefined
  caravan(): Readonly<Caravan> | undefined
  skirmish(): Readonly<Skirmish> | undefined
  finalBattle(): Readonly<FinalBattle> | undefined
  setVisibility(test: Visible): void
  retry(): boolean
  moveTo(point: Point): boolean
  attack(id: number): boolean
  spawnWave(kinds: readonly SquadKind[], visible: Visible): boolean
  isSelected(id: number): boolean
  isPaused(): boolean
  onPausedAction(listener: (action: 'move' | 'attack' | 'ability') => void): () => void
  finish(result: 'victory' | 'defeat'): void
}

export interface BattleOptions {
  /** 'classic' — 3×20 vs 2×20 (для математических тестов Б1–Б4), 'epic' (по умолчанию) — 5×30 vs 4×30 в 1.1. */
  scale?: 'epic' | 'classic'
}

export function createBattle(emit: (event: GameEvent) => void, opts?: BattleOptions): BattleController {
  const classic = opts?.scale === 'classic'
  let active: SceneId | null = null
  let units: SquadState[] = []
  let selected = new Set<number>()
  const orders = new Map<number, Point>()
  const attacks = new Map<number, number>()
  const pausedListeners = new Set<(action: 'move' | 'attack' | 'ability') => void>()
  let paused = false
  let ticks = 0
  let run = 0
  let abilities: Abilities | undefined
  let combat = createCombat()
  let pendingEvents: GameEvent[] = []
  let think = createEnemyAI()
  let defense: ReturnType<typeof createDefense> | undefined
  let caravan: ReturnType<typeof createCaravan> | undefined
  let skirmish: ReturnType<typeof createSkirmish> | undefined
  let finalBattle: ReturnType<typeof createFinalBattle> | undefined
  let retryProgress: Progress | undefined
  let progress: Progress
  let visible: Visible = (x,z) => Math.abs(x) < 70 && Math.abs(z) < 50

  function notifyPaused(action: 'move' | 'attack' | 'ability') {
    for (const listener of pausedListeners) listener(action)
  }

  function finish(type: 'victory' | 'defeat') {
    if (!active) return
    const scene = active
    active = null
    if (type === 'defeat' && BATTLE_SCENES.has(scene)) {
      retryProgress = { ...progress, retries: progress.retries + 1 }
    }
    emit({ type, scene })
  }

  function step() {
    const currentRun = run
    pendingEvents.length = 0
    const carts = caravan?.carts ?? []
    caravan?.advance(units, visible)
    const cartTargets = think(units, carts)
    for (const unit of units) {
      const target = attacks.get(unit.id)
      const goal = target === undefined ? orders.get(unit.id) :
        units.find(u => u.id === target && u.mode !== 'dead' && u.mode !== 'flee')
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
        unit.x += travel * dx / distance
        unit.z += travel * dz / distance
        unit.mode = target !== undefined && distance - travel <= range + 1e-9 ? 'fight' : 'move'
      }
    }
    const lostCarts = combat(units, attacks, carts, cartTargets)
    abilities?.step(units)
    separateSquads(units)
    for (const unit of units) {
      if (unit.mode !== 'move') orders.delete(unit.id)
      if (unit.mode === 'dead' || unit.mode === 'flee') attacks.delete(unit.id)
      if (unit.mode === 'dead') selected.delete(unit.id)
    }
    for (const event of pendingEvents) {
      emit(event)
      if (run !== currentRun || !active) return
    }
    for (const cartId of lostCarts) {
      caravan?.syncState()
      emit({ type: 'cartLost', cartId })
      if (run !== currentRun || !active) return
    }
    const result =
      defense?.step(units, visible) ??
      caravan?.outcome() ??
      skirmish?.step(units, visible) ??
      finalBattle?.step(units, visible)
    if (result) finish(result)
  }

  return {
    start(scene, initial) {
      const currentRun = ++run
      active = scene
      progress = { ...initial, scene }
      retryProgress = undefined
      const isBattle = BATTLE_SCENES.has(scene)
      const allyHp = isBattle && initial.retries > 0 ? RETRY_HP : 1
      const squadSize = scene === '1.1' && !classic ? DEFENSE_SOLDIERS : SOLDIERS
      defense = scene === '1.1' ? createDefense(initial.retries, squadSize) : undefined
      caravan = scene === '1.2' ? createCaravan(initial.retries) : undefined
      skirmish = scene === '2.2' ? createSkirmish(progress, allyHp) : undefined
      finalBattle = scene === '2.4' ? createFinalBattle(progress, allyHp) : undefined
      if (skirmish) {
        units = skirmish.initialSquads()
      } else if (finalBattle) {
        units = finalBattle.initialSquads()
      } else {
        units = scene === '1.1' && !classic ? defenseSquads() : scene === '1.2' ? caravanSquads() : openingSquads()
        for (const u of units) if (u.side === 'khanate') u.health *= allyHp
      }
      abilities = createAbilities(initial.saved)
      combat = createCombat(allyHp, abilities, event => {
        if (run === currentRun && active) pendingEvents.push(event)
      }, squadSize)
      think = createEnemyAI()
      selected.clear()
      orders.clear()
      attacks.clear()
      paused = false
      ticks = 0
      emit({ type: 'sceneStart', scene })
    },
    defense: () => defense?.state,
    caravan: () => caravan?.state,
    skirmish: () => skirmish?.state,
    finalBattle: () => finalBattle?.state,
    setVisibility(test) { visible = test },
    retry() {
      if (!retryProgress) return false
      this.start(retryProgress.scene, retryProgress)
      return true
    },
    squads: () => units,
    spawnWave: (kinds, visible) => !!active && !paused && spawnWave(units, kinds, visible),
    carts: () => caravan?.carts ?? [],
    select(ids) {
      selected = new Set(units.filter(u => u.side === 'khanate' && u.mode !== 'dead' && ids.includes(u.id)).map(u => u.id))
    },
    isSelected: id => selected.has(id),
    isPaused: () => paused,
    onPausedAction(listener) {
      pausedListeners.add(listener)
      return () => { pausedListeners.delete(listener) }
    },
    attack(id) {
      if (!active || !units.some(u => u.id === id && u.side === 'enemy' && u.mode !== 'dead' && u.mode !== 'flee')) return false
      if (paused) {
        if (selected.size > 0) notifyPaused('attack')
        return false
      }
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
      if (!active || !Number.isFinite(x) || !Number.isFinite(z) ||
        Math.max(Math.abs(x), Math.abs(z)) > MAP_HALF_SIZE) return false
      if (paused) {
        if (selected.size > 0) notifyPaused('move')
        return false
      }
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
    useAbility(name) {
      if (!active || !abilities) return false
      if (paused) {
        notifyPaused('ability')
        return false
      }
      const result = abilities.use(name, units, selected)
      if (!result.ok) return false
      if (result.retreatOrders) {
        for (const [id, point] of result.retreatOrders) {
          const unit = units.find(u => u.id === id)
          if (!unit || unit.mode === 'dead' || unit.mode === 'flee') continue
          unit.targetId = null
          attacks.delete(id)
          orders.set(id, point)
          unit.mode = 'move'
        }
      }
      emit({ type: 'ability', name })
      return true
    },
    cooldown: name => abilities ? abilities.cooldown(name) : 0,
    setPaused(value) { paused = value },
    update(dt) {
      if (!active || paused || !Number.isFinite(dt) || dt <= 0) return
      ticks += dt * TICKS_PER_SECOND
      while (active && !paused && ticks >= 1 - 1e-9) {
        ticks--
        step()
      }
    },
    finish,
  }
}
