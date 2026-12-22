import * as THREE from 'three'
import { expect, it } from 'vitest'
import type { CameraView, GameEvent, Knowledge, Progress } from '../core/types'
import { createBattle } from './battle'
import { BANNER, TICKS_PER_SECOND } from './balance'
import type { Visible } from './enemyAI'

const CARAVAN_START_VIEW: CameraView = { x: -126, z: 6, distance: 66, yaw: -0.35 }

// Повторяет World.placeCamera() и проекцию из World.toScreen() без импорта src/world/.
function cameraVisible(getView: () => CameraView, aspect = 16 / 9): Visible {
  const camera = new THREE.PerspectiveCamera(42, aspect, 1, 3000)
  const v = new THREE.Vector3()
  let lastX = NaN
  let lastZ = NaN
  let lastDistance = NaN
  let lastYaw = NaN
  const updateCamera = () => {
    const { x, z, distance, yaw } = getView()
    if (x === lastX && z === lastZ && distance === lastDistance && yaw === lastYaw) return
    lastX = x
    lastZ = z
    lastDistance = distance
    lastYaw = yaw
    const zoom = THREE.MathUtils.smoothstep(distance, 18, 220)
    const pitch = THREE.MathUtils.lerp(0.2, 0.72, zoom)
    const flat = Math.cos(pitch) * distance
    camera.position.set(
      x + Math.sin(yaw) * flat,
      Math.max(Math.sin(pitch) * distance, 2.5),
      z + Math.cos(yaw) * flat,
    )
    camera.lookAt(x, 0, z)
    camera.updateMatrixWorld()
  }
  return (px, pz) => {
    updateCamera()
    v.set(px, 0, pz).project(camera)
    return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z >= -1 && v.z <= 1
  }
}

function progressFor(scene: Progress['scene'], overrides: Partial<Progress> = {}): Progress {
  return {
    scene,
    buildings: scene === '2.2' || scene === '2.4' ? ['yurt', 'corral', 'muster'] : [],
    saved: scene === '2.4' ? ['kui', 'shezhire', 'craft'] : [],
    peopleSaved: 0,
    skirmishesWon: scene === '2.4' ? 2 : 0,
    retries: 0,
    ...overrides,
  }
}

function run11(pace: number | null, retries = 0) {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  const view: CameraView = { x: 0, z: 6, distance: 112, yaw: 0 }
  b.setVisibility(cameraVisible(() => view))
  b.start('1.1', progressFor('1.1', { retries }))
  for (let s = 0; s < 140; s++) {
    if (pace !== null && s % pace === 0) {
      const allies = b.squads().filter(u => u.side === 'khanate' && u.mode !== 'dead')
      const enemies = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead')
      if (b.defense()?.retreat) {
        b.select(allies.map(u => u.id))
        b.moveTo(BANNER)
      } else if (enemies.length) {
        const near = enemies.reduce((best, e) => Math.hypot(e.x, e.z) < Math.hypot(best.x, best.z) ? e : best)
        b.select(allies.map(u => u.id))
        b.attack(near.id)
      }
    }
    b.update(1)
    const done = events.find(e => e.type === 'victory' || e.type === 'defeat')
    if (done) return { result: done.type, b, events }
  }
  return { result: 'timeout', b, events }
}

interface WaveSpawnCheck {
  wave: number
  x: number
  z: number
  visibleAtSpawn: boolean
  nearestTestedDist: number
}

function run12(pace: number | null, startAt = 0, retries = 0, followCamera = true, captureSpawns = false) {
  const events: GameEvent[] = []
  const spawns: WaveSpawnCheck[] = []
  const b = createBattle(e => events.push(e))
  let cam: CameraView = { ...CARAVAN_START_VIEW }
  const isVisible = cameraVisible(() => cam)
  const tested: { x: number; z: number; visible: boolean }[] = []
  b.setVisibility(captureSpawns
    ? (x, z) => {
        const result = isVisible(x, z)
        tested.push({ x, z, visible: result })
        return result
      }
    : isVisible)
  b.start('1.2', progressFor('1.2', { retries }))
  const initialCartHp = b.carts().map(c => c.health)
  const seenEnemies = new Set(b.squads().filter(u => u.side === 'enemy').map(u => u.id))
  const stepSeconds = captureSpawns ? 1 / TICKS_PER_SECOND : 1
  const totalSteps = captureSpawns ? 125 * TICKS_PER_SECOND : 125
  for (let i = 0; i < totalSteps; i++) {
    const atWholeSecond = !captureSpawns || i % TICKS_PER_SECOND === 0
    if (atWholeSecond) {
      const s = captureSpawns ? i / TICKS_PER_SECOND : i
      const moving = b.carts().filter(c => c.status === 'moving')
      if (followCamera && pace !== null && s >= startAt && moving.length) {
        const avgX = moving.reduce((sum, c) => sum + c.x, 0) / moving.length
        cam = { x: avgX, z: 0, distance: 112, yaw: 0 }
      }
      if (pace !== null && s >= startAt && s % pace === 0) {
        const threats = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead' && u.mode !== 'flee')
        const allies = b.squads().filter(u => u.side === 'khanate' && u.mode !== 'dead')
        if (threats.length && moving.length) {
          const dist = (e: typeof threats[number]) => Math.min(...moving.map(c => Math.hypot(e.x - c.x, e.z - c.z)))
          const target = threats.reduce((best, cur) => dist(cur) < dist(best) ? cur : best)
          b.select(allies.map(u => u.id))
          b.attack(target.id)
        } else if (moving.length) {
          const avgX = moving.reduce((sum, c) => sum + c.x, 0) / moving.length
          b.select(allies.map(u => u.id))
          b.moveTo({ x: Math.min(180, avgX + 6), z: 0 })
        }
      }
    }
    if (captureSpawns) tested.length = 0
    b.update(stepSeconds)
    if (captureSpawns) {
      const wave = b.caravan()?.wave ?? 0
      for (const u of b.squads()) {
        if (u.side !== 'enemy' || seenEnemies.has(u.id)) continue
        seenEnemies.add(u.id)
        let nearestTestedDist = Infinity
        let candidateVisible = isVisible(u.x, u.z)
        for (const t of tested) {
          const d = Math.hypot(u.x - t.x, u.z - t.z)
          if (d < nearestTestedDist) {
            nearestTestedDist = d
            candidateVisible = t.visible
          }
        }
        spawns.push({
          wave,
          x: u.x,
          z: u.z,
          visibleAtSpawn: candidateVisible || isVisible(u.x, u.z),
          nearestTestedDist,
        })
      }
    }
    const done = events.find(e => e.type === 'victory' || e.type === 'defeat')
    if (done) return { result: done.type, b, events, initialCartHp, spawns }
  }
  return { result: 'timeout', b, events, initialCartHp, spawns }
}

it('1.1: без приказов поражение, новичок (3 с) проходит с 1-й попытки, медленный (5 с) после повтора', () => {
  expect(run11(null, 0).result).toBe('defeat')
  expect(run11(3, 0).result).toBe('victory')
  expect(run11(5, 1).result).toBe('victory')
})

it.each([1, 3, 5])('1.2: сопровождение с реакцией %i с спасает все 3 повозки', pace => {
  const { result, b } = run12(pace, 0)
  expect(result).toBe('victory')
  expect(b.carts().filter(c => c.status === 'saved').map(c => c.carries)).toEqual(['kui', 'shezhire', 'craft'])
})

it('1.2: без приказов теряются все повозки, позднее сопровождение (после 35 с) сохраняет часть', () => {
  const idle = run12(null, 0)
  expect(idle.result).toBe('defeat')
  expect(idle.b.carts().filter(c => c.status === 'lost')).toHaveLength(3)

  const late = run12(1, 35)
  expect(late.result).toBe('victory')
  const savedCount = late.b.carts().filter(c => c.status === 'saved').length
  expect(savedCount).toBeGreaterThanOrEqual(1)
  expect(savedCount).toBeLessThanOrEqual(3)
})

it('1.2: повтор (retries = 1) даёт повозкам 360 HP (+20%) и помогает позднему сопровождению', () => {
  const first = run12(1, 50, 0)
  const retry = run12(1, 50, 1)
  expect(first.initialCartHp).toEqual([300, 300, 300])
  expect(retry.initialCartHp).toEqual([360, 360, 360])
  expect(retry.result).toBe('victory')
  const firstSaved = first.b.carts().filter(c => c.status === 'saved').length
  const retrySaved = retry.b.carts().filter(c => c.status === 'saved').length
  expect(retrySaved).toBeGreaterThanOrEqual(1)
  expect(retrySaved).toBeGreaterThan(firstSaved)
})

it.each([
  { label: 'статичная стартовая камера', followCamera: false },
  { label: 'камера за караваном', followCamera: true },
])('1.2: $label — все волны погони появляются вне фрустума камеры и бой сбалансирован', ({ followCamera }) => {
  const run = run12(3, 0, 0, followCamera, true)
  expect(run.result).toBe('victory')
  expect(run.b.carts().filter(c => c.status === 'saved')).toHaveLength(3)
  expect(run.b.caravan()?.wave).toBe(3)
  expect(run.spawns).toHaveLength(4)
  for (const spawn of run.spawns) {
    expect(spawn.nearestTestedDist).toBeLessThan(1)
    expect(spawn.visibleAtSpawn).toBe(false)
  }
})

it.each([0, 3])('2.2: стычки проходятся с %i постройками и дают +1 союзный отряд', count => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  const buildings = (['yurt', 'corral', 'muster'] as const).slice(0, count)
  b.start('2.2', progressFor('2.2', { buildings }))
  for (let s = 0; s < 120; s++) {
    const allies = b.squads().filter(u => u.side === 'khanate' && u.mode !== 'dead')
    const enemies = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead')
    if (enemies.length) {
      b.select(allies.map(u => u.id))
      b.attack(enemies[0].id)
    }
    b.update(1)
    if (events.some(e => e.type === 'victory' || e.type === 'defeat')) break
  }
  expect(events.find(e => e.type === 'victory')).toBeDefined()
  expect(b.skirmish()?.won).toBe(2)
  expect(b.squads().filter(u => u.side === 'khanate')).toHaveLength(2 + count + 1)
})

it.each<{ label: string; saved: Knowledge[]; skirmishesWon: number; useAbilities: boolean }>([
  { label: 'минимум (5 отрядов, 0 знаний)', saved: [], skirmishesWon: 0, useAbilities: false },
  { label: 'максимум (8 отрядов, 3 знания + приёмы)', saved: ['kui', 'shezhire', 'craft'], skirmishesWon: 2, useAbilities: true },
])('2.4: $label доходит до победы с >= 98/140 потерь и бегством выживших', ({ saved, skirmishesWon, useAbilities }) => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  b.start('2.4', progressFor('2.4', { saved, skirmishesWon }))
  for (let s = 0; s < 240; s++) {
    const allies = b.squads().filter(u => u.side === 'khanate' && u.mode !== 'dead')
    const enemies = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead')
    if (useAbilities && enemies.length) {
      if (b.cooldown('uran') === 0) b.useAbility('uran')
      if (saved.includes('kui') && b.cooldown('kui') === 0) b.useAbility('kui')
    }
    if (enemies.length) {
      for (const a of allies) {
        if (a.mode === 'flee') continue
        const near = enemies.reduce((best, e) => Math.hypot(e.x - a.x, e.z - a.z) < Math.hypot(best.x - a.x, best.z - a.z) ? e : best)
        b.select([a.id])
        b.attack(near.id)
      }
    }
    b.update(1)
    if (events.some(e => e.type === 'victory' || e.type === 'defeat')) break
  }
  expect(events.filter(e => e.type === 'victory')).toEqual([{ type: 'victory', scene: '2.4' }])
  expect(b.finalBattle()?.enemyLost).toBeGreaterThanOrEqual(98)
  const survivors = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead')
  expect(survivors.every(u => u.mode === 'flee')).toBe(true)
})

it('приёмы действуют точное число тиков: uran 300, kui 450, feint 180', () => {
  const b = createBattle(() => {})
  b.start('2.4', progressFor('2.4', { saved: ['kui', 'shezhire', 'craft'] }))
  const allies = b.squads().filter(u => u.side === 'khanate')
  const enemies = b.squads().filter(u => u.side === 'enemy')
  for (const u of b.squads()) Object.assign(u, { x: -180 + u.id * 20, z: u.side === 'enemy' ? -180 : 180 })

  const ally = allies.find(u => u.kind === 'spear')!
  const archer = allies.find(u => u.kind === 'archer')!
  const enemy = enemies.find(u => u.kind === 'spear')!
  for (const u of b.squads()) {
    if (u !== ally && u !== archer && u !== enemy) {
      Object.assign(u, { mode: 'dead', alive: 0, health: 0 })
    }
  }
  Object.assign(archer, { x: -180, z: 180, health: 800, alive: 20, morale: 100 })
  Object.assign(ally, { x: 0, z: 0, health: 1400, alive: 20, morale: 100 })
  Object.assign(enemy, { x: 3, z: 0, health: 980, alive: 20, morale: 100 })

  expect(b.useAbility('uran')).toBe(true)
  // 1-й тик: +25%
  const hp1 = enemy.health
  b.update(1 / 30)
  expect(hp1 - enemy.health).toBeCloseTo((80 / 30) * 1.25, 4)
  // Держим бой живым до 299-го тика включительно
  for (let t = 2; t <= 299; t++) {
    Object.assign(ally, { health: 1400, alive: 20, morale: 100 })
    Object.assign(enemy, { health: 980, alive: 20, morale: 100 })
    b.update(1 / 30)
  }
  // 300-й тик: всё ещё +25%
  Object.assign(ally, { health: 1400, alive: 20, morale: 100 })
  Object.assign(enemy, { health: 980, alive: 20, morale: 100 })
  b.update(1 / 30)
  expect(980 - enemy.health).toBeCloseTo((80 / 30) * 1.25, 4)
  // 301-й тик: бонус закончился (1.0x)
  Object.assign(ally, { health: 1400, alive: 20, morale: 100 })
  Object.assign(enemy, { health: 980, alive: 20, morale: 100 })
  b.update(1 / 30)
  expect(980 - enemy.health).toBeCloseTo(80 / 30, 4)

  // Проверяем «Күй»: 450-й тик = 6/с, 451-й = 2/с
  Object.assign(enemy, { x: 180, z: 180 })
  Object.assign(ally, { x: 0, z: 0, morale: 10, mode: 'idle', targetId: null })
  expect(b.useAbility('kui')).toBe(true)
  for (let t = 1; t < 450; t++) {
    ally.morale = 10
    b.update(1 / 30)
  }
  ally.morale = 10
  b.update(1 / 30)
  expect(ally.morale).toBeCloseTo(10 + 6 / 30, 4)
  ally.morale = 10
  b.update(1 / 30)
  expect(ally.morale).toBeCloseTo(10 + 2 / 30, 4)

  // Проверяем «Жалған шегініс»: 180-й тик = 1.5x, 181-й = 1.0x
  Object.assign(ally, { x: -180, z: 180, mode: 'idle', targetId: null })
  Object.assign(archer, { x: 0, z: 0, health: 800, alive: 20, morale: 100 })
  Object.assign(enemy, { x: 0, z: -40, health: 980, alive: 20, morale: 100 })
  b.select([archer.id])
  expect(b.useAbility('feint')).toBe(true)
  b.select([archer.id])
  b.attack(enemy.id)
  for (let t = 1; t < 180; t++) {
    Object.assign(archer, { x: 0, z: 0, health: 800, alive: 20, morale: 100 })
    Object.assign(enemy, { x: 0, z: -40, health: 980, alive: 20, morale: 100 })
    b.update(1 / 30)
  }
  Object.assign(archer, { x: 0, z: 0, health: 800, alive: 20, morale: 100 })
  Object.assign(enemy, { x: 0, z: -40, health: 980, alive: 20, morale: 100 })
  b.update(1 / 30)
  expect(980 - enemy.health).toBeCloseTo((84 / 30) * 1.5, 3)
  Object.assign(archer, { x: 0, z: 0, health: 800, alive: 20, morale: 100 })
  Object.assign(enemy, { x: 0, z: -40, health: 980, alive: 20, morale: 100 })
  b.update(1 / 30)
  expect(980 - enemy.health).toBeCloseTo(84 / 30, 3)
})

it('3 полных прогона подряд (1.1 → 1.2 → 2.2 → 2.4) на одном BattleController сбрасывают состояние чисто', () => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  for (let run = 0; run < 3; run++) {
    b.start('1.1', progressFor('1.1'))
    expect(b.defense()).toBeDefined()
    expect(b.carts()).toEqual([])
    expect(b.cooldown('uran')).toBe(0)
    expect(b.useAbility('uran')).toBe(true)
    b.finish('victory')

    b.start('1.2', progressFor('1.2'))
    expect(b.defense()).toBeUndefined()
    expect(b.caravan()).toBeDefined()
    expect(b.carts()).toHaveLength(3)
    expect(b.cooldown('uran')).toBe(0)
    expect(b.isSelected(1)).toBe(false)
    b.finish('victory')

    b.start('2.2', progressFor('2.2'))
    expect(b.caravan()).toBeUndefined()
    expect(b.carts()).toEqual([])
    expect(b.skirmish()).toMatchObject({ round: 1, won: 0 })
    b.finish('victory')

    b.start('2.4', progressFor('2.4'))
    expect(b.skirmish()).toBeUndefined()
    expect(b.finalBattle()).toMatchObject({ wave: 1, enemyLost: 0 })
    expect(b.squads().filter(u => u.side === 'khanate')).toHaveLength(8)
    b.finish('victory')
  }
  expect(events.filter(e => e.type === 'victory')).toHaveLength(12)
})
