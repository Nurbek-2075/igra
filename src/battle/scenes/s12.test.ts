import { expect, it } from 'vitest'
import type { GameEvent, Knowledge, Progress } from '../../core/types'
import { createBattle } from '../battle'

function setup(retries = 0) {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  const p: Progress = {
    scene: '1.2',
    buildings: [],
    saved: [],
    peopleSaved: 0,
    skirmishesWon: 0,
    retries,
  }
  b.start('1.2', p)
  return { b, p, events }
}

it('стартует с 3 союзными отрядами полного здоровья и 3 повозками по 3 м/с; пауза всё останавливает', () => {
  const { b } = setup()
  const squads = b.squads()
  expect(squads.map(u => [u.kind, u.side, u.health])).toEqual([
    ['archer', 'khanate', 800],
    ['spear', 'khanate', 1400],
    ['batyr', 'khanate', 1200],
  ])
  expect(squads.filter(u => u.side === 'enemy')).toHaveLength(0)

  const carts = b.carts()
  expect(carts.map(c => [c.id, c.carries, c.x, c.z, c.facing, c.health, c.status])).toEqual([
    [1, 'kui', -133, 0, Math.PI / 2, 300, 'moving'],
    [2, 'shezhire', -149, 0, Math.PI / 2, 300, 'moving'],
    [3, 'craft', -165, 0, Math.PI / 2, 300, 'moving'],
  ])

  b.update(10)
  expect(b.carts()[0].x).toBeCloseTo(-103)
  expect(b.carts()[1].x).toBeCloseTo(-119)
  expect(b.carts()[2].x).toBeCloseTo(-135)
  expect(b.carts().every(c => c.z === 0 && c.status === 'moving')).toBe(true)

  b.setPaused(true)
  b.update(30)
  expect(b.carts()[0].x).toBeCloseTo(-103)
  expect(b.carts()[1].x).toBeCloseTo(-119)
  expect(b.carts()[2].x).toBeCloseTo(-135)
  expect(b.squads().filter(u => u.side === 'enemy')).toHaveLength(0)

  b.setPaused(false)
  b.update(1)
  expect(b.carts()[0].x).toBeCloseTo(-100)
})

it('погоня приходит на 15, 50 и 80 секунде (1 + 1 + 2) за границей видимости', () => {
  const { b } = setup()
  const visible = (x: number, z: number) => Math.abs(x - b.carts()[1].x) < 40 && Math.abs(z) < 30
  b.setVisibility(visible)
  const enemies = () => b.squads().filter(u => u.side === 'enemy')

  b.update(14 + 29 / 30)
  expect(enemies()).toHaveLength(0)
  b.update(1 / 30)
  expect(enemies()).toHaveLength(1)
  expect(visible(enemies()[0].x, enemies()[0].z)).toBe(false)
  expect(Math.max(Math.abs(enemies()[0].x), Math.abs(enemies()[0].z))).toBeLessThanOrEqual(200)
  Object.assign(enemies()[0], { mode: 'dead', alive: 0, health: 0 })

  b.update(34 + 29 / 30)
  expect(enemies()).toHaveLength(1)
  b.update(1 / 30)
  expect(enemies()).toHaveLength(2)
  Object.assign(enemies()[1], { mode: 'dead', alive: 0, health: 0 })

  b.update(29 + 29 / 30)
  expect(enemies()).toHaveLength(2)
  b.update(1 / 30)
  expect(enemies()).toHaveLength(4)
  for (const e of enemies()) {
    expect(Math.max(Math.abs(e.x), Math.abs(e.z))).toBeLessThanOrEqual(200)
  }
})

it('без приказов теряется минимум одна повозка с событием cartLost', () => {
  const { b, events } = setup()
  b.update(120)
  const lost = b.carts().filter(c => c.status === 'lost')
  expect(lost.length).toBeGreaterThanOrEqual(1)
  const lostEvents = events.filter(e => e.type === 'cartLost')
  expect(lostEvents.map(e => e.cartId).sort()).toEqual(lost.map(c => c.id).sort())
  for (const c of lost) expect(c.health).toBe(0)
})

it('гибель всех трёх повозок шлёт cartLost перед поражением; повтор даёт ровно +20% HP без накопления', () => {
  const { b, events } = setup()
  for (let n = 0; n < 2; n++) {
    b.update(15)
    const enemy = b.squads().find(u => u.side === 'enemy')!
    // Ставим сильного врага рядом с повозками, чтобы проверить потерю всех трёх.
    Object.assign(enemy, { x: b.carts()[0].x, z: 0, kind: 'batyr', alive: 60, health: 3600 })
    b.select([1, 2, 3])
    b.moveTo({ x: 180, z: 180 })
    b.update(60)
    b.update(5)
    const lost = events.filter(e => e.type === 'cartLost')
    expect(lost).toHaveLength((n + 1) * 3)
    const defeats = events.filter(e => e.type === 'defeat')
    expect(defeats).toHaveLength(n + 1)
    const lastCartLostIndex = events.map(e => e.type).lastIndexOf('cartLost')
    const lastDefeatIndex = events.map(e => e.type).lastIndexOf('defeat')
    expect(lastCartLostIndex).toBeLessThan(lastDefeatIndex)
    expect(b.carts().every(c => c.status === 'lost' && c.health === 0)).toBe(true)

    expect(b.retry()).toBe(true)
    expect(b.squads().map(u => u.health)).toEqual([960, 1680, 1440])
    expect(b.carts().map(c => [c.id, c.health, c.status])).toEqual([
      [1, 360, 'moving'],
      [2, 360, 'moving'],
      [3, 360, 'moving'],
    ])
    expect(b.retry()).toBe(false)
  }
})

it('старт с retries > 0 сразу даёт повозкам +20% HP', () => {
  const { b } = setup(1)
  expect(b.carts().map(c => [c.id, c.health, c.status])).toEqual([
    [1, 360, 'moving'],
    [2, 360, 'moving'],
    [3, 360, 'moving'],
  ])
})

it.each<[number[], Knowledge[]]>([
  [[], ['kui', 'shezhire', 'craft']],
  [[1], ['shezhire', 'craft']],
  [[1, 3], ['shezhire']],
])('прохождение с потерянными повозками %j сохраняет знания %j', (lostIds, expectedSaved) => {
  const { b, events } = setup()
  // Уводим союзников и проверяем потерю именно указанных повозок.
  b.select([1, 2, 3])
  b.moveTo({ x: 0, z: 190 })
  for (const id of lostIds) {
    const cart = b.carts().find(c => c.id === id)!
    expect(b.spawnWave(['batyr'], () => false)).toBe(true)
    const e = b.squads().filter(u => u.side === 'enemy').at(-1)!
    for (let i = 0; i < 6 && cart.status === 'moving'; i++) {
      Object.assign(e, { x: cart.x, z: 0, kind: 'batyr', alive: 60, health: 3600, mode: 'idle', morale: 100 })
      b.update(1)
    }
    expect(cart.status).toBe('lost')
    Object.assign(e, { mode: 'dead', alive: 0, health: 0 })
  }

  // Когда первая живая повозка доходит до x = 165, а остальные ещё в пути, победы ещё нет.
  let checkedEarly = false
  for (let i = 0; i < 120; i++) {
    for (const u of b.squads()) {
      if (u.side === 'enemy') Object.assign(u, { mode: 'dead', alive: 0, health: 0 })
    }
    b.update(1)
    const moving = b.carts().filter(c => c.status === 'moving')
    const saved = b.carts().filter(c => c.status === 'saved')
    if (saved.length > 0 && moving.length > 0) {
      checkedEarly = true
      expect(events.some(e => e.type === 'victory')).toBe(false)
    }
  }
  if (expectedSaved.length > 1) expect(checkedEarly).toBe(true)

  expect(events.filter(e => e.type === 'victory')).toEqual([{ type: 'victory', scene: '1.2' }])
  expect(events.filter(e => e.type === 'cartLost').map(e => e.cartId)).toEqual(lostIds)
  expect(b.carts().filter(c => c.status === 'saved').map(c => c.carries)).toEqual(expectedSaved)
  expect(b.caravan()?.saved).toEqual(expectedSaved)
  expect(b.retry()).toBe(false)
})

it('полное сопровождение приказами без правки состояния доводит караван до победы', () => {
  const { b, events } = setup()
  for (let sec = 0; sec < 115; sec++) {
    const moving = b.carts().filter(c => c.status === 'moving')
    const threats = b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead' && u.mode !== 'flee')
    const allIds = b.squads().filter(u => u.side === 'khanate').map(u => u.id)
    if (threats.length > 0 && moving.length > 0) {
      const dist = (e: typeof threats[number]) => Math.min(...moving.map(c => Math.hypot(e.x - c.x, e.z - c.z)))
      const target = threats.reduce((best, cur) => dist(cur) < dist(best) ? cur : best)
      b.select(allIds)
      b.attack(target.id)
    } else if (moving.length > 0) {
      const avgX = moving.reduce((s, c) => s + c.x, 0) / moving.length
      b.select(allIds)
      b.moveTo({ x: Math.min(180, avgX + 10), z: 0 })
    }
    b.update(1)
    if (events.some(e => e.type === 'victory' || e.type === 'defeat')) break
  }
  expect(events.at(-1)).toEqual({ type: 'victory', scene: '1.2' })
  expect(b.carts().filter(c => c.status === 'saved').length).toBeGreaterThanOrEqual(1)
})

it('одинаково считает караван при 30 и 144 FPS и чисто переключается между 1.1 и 1.2', () => {
  function run(fps: number) {
    const { b } = setup()
    b.select([1, 2, 3])
    b.moveTo({ x: -60, z: 0 })
    for (let i = 0; i < 20 * fps; i++) b.update(1 / fps)
    return { squads: b.squads(), carts: b.carts() }
  }
  expect(run(30)).toEqual(run(144))

  const { b, p } = setup()
  expect(b.defense()).toBeUndefined()
  expect(b.caravan()).toBeDefined()
  expect(b.carts()).toHaveLength(3)

  b.start('1.1', { ...p, scene: '1.1' })
  expect(b.caravan()).toBeUndefined()
  expect(b.carts()).toEqual([])
  expect(b.defense()).toBeDefined()

  b.start('1.2', { ...p, scene: '1.2' })
  expect(b.defense()).toBeUndefined()
  expect(b.caravan()).toBeDefined()
  expect(b.carts()).toHaveLength(3)
})
