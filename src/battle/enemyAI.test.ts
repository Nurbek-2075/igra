import { expect, it } from 'vitest'
import { createBattle } from './battle'
import { openingSquads } from './scenes'
import { createEnemyAI, separateSquads } from './enemyAI'
import { createCombat } from './combat'
import type { SquadState } from '../core/types'

const distance = (a: SquadState, b: SquadState) => Math.hypot(a.x - b.x, a.z - b.z)

function setup() {
  const battle = createBattle(() => {}, { scale: 'classic' })
  battle.start('1.1', { scene: '1.1', buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0 })
  return battle
}

it('копейщики и батыры идут к ближайшему живому отряду со своей скоростью', () => {
  const b = setup()
  const [archer,, batyr, enemy, heavy] = b.squads()
  const before = [distance(archer, enemy), distance(batyr, heavy)]
  b.update(1)
  expect(distance(archer, enemy)).toBeCloseTo(before[0] - 6)
  expect(distance(batyr, heavy)).toBeCloseTo(before[1] - 13)
  expect(enemy.targetId).toBe(archer.id)
  expect(heavy.targetId).toBe(batyr.id)
  b.setPaused(true)
  const snapshot = structuredClone(b.squads())
  b.update(3)
  expect(b.squads()).toEqual(snapshot)
  b.setPaused(false)
  b.update(3)
  expect(batyr.health).toBeLessThan(1200)
})

it('цель фиксируется на секунду, мёртвые и бегущие враги не получают приказов', () => {
  const [a,b,,e,f] = openingSquads()
  const ai = createEnemyAI()
  a.x = -100
  f.mode = 'flee'
  const units = [a,b,e,f]
  ai(units)
  expect(e.targetId).toBe(b.id)
  Object.assign(a, { x: e.x, z: e.z + 5 })
  for (let i = 1; i < 30; i++) ai(units)
  expect(e.targetId).toBe(b.id)
  ai(units)
  expect(e.targetId).toBe(a.id)
  expect(f.mode).toBe('flee')
  e.mode = 'dead'
  const prev = { ...e }
  ai(units)
  expect(e).toEqual(prev)
})

it.each([10, 90])('лучник с расстояния %i м занимает рубеж 40 м и стреляет', start => {
  const b = setup()
  const [a,s,h,e,f] = b.squads()
  a.mode = h.mode = f.mode = 'dead'
  Object.assign(e, { kind: 'archer', x: s.x, z: s.z - start, health: 560 })
  b.update(5)
  expect(distance(e,s)).toBeCloseTo(40)
  expect(e.mode).toBe('fight')
  expect(s.health).toBeLessThan(1400)
  const pos = [e.x,e.z]
  b.update(2)
  expect([e.x,e.z]).toEqual(pos)
})

it('подкрепления появляются целиком за границей видимости, без повторов id', () => {
  const b = setup()
  const visible = (x: number,z: number) => Math.abs(x + z) < 140 && Math.abs(x - z) < 180
  expect(b.spawnWave(['archer','spear','batyr'], visible)).toBe(true)
  const units = b.squads()
  expect(units).toHaveLength(8)
  expect(new Set(units.map(u=>u.id)).size).toBe(8)
  for (const u of units.slice(5)) {
    expect(visible(u.x,u.z)).toBe(false)
    expect(Math.max(Math.abs(u.x), Math.abs(u.z))).toBeLessThanOrEqual(200)
    expect(u.side).toBe('enemy')
  }
  expect(b.spawnWave(['spear'], () => true)).toBe(false)
  expect(b.squads()).toHaveLength(8)
})

it('разводит отряды даже при совпадении координат на углу карты', () => {
  const units = openingSquads()
  for (const u of units) u.x = u.z = 200
  for (let i = 0; i < 30; i++) separateSquads(units)
  for (const u of units) {
    expect(Math.max(Math.abs(u.x), Math.abs(u.z))).toBeLessThanOrEqual(200)
    for (const other of units) if (u !== other) expect(distance(u, other)).toBeGreaterThan(1.9)
  }
})

it('второй отряд обходит первого при наступлении в колонне', () => {
  const [,s,,e,f] = openingSquads()
  Object.assign(s, { x: 0, z: 0 })
  Object.assign(e, { x: 0, z: -3 })
  Object.assign(f, { x: 0, z: -10 })
  const ai = createEnemyAI()
  const units = [s,e,f]
  for (let i = 0; i < 120; i++) {
    ai(units)
    separateSquads(units)
  }
  expect(distance(e,s)).toBeLessThanOrEqual(3.000001)
  expect(distance(f,s)).toBeLessThanOrEqual(3.000001)
  expect(distance(e,f)).toBeGreaterThan(2.39)
})

it('300 секунд непрерывного контакта без дрожания, застывания и наложений', () => {
  const [,target,,e,f] = openingSquads()
  const archer = { ...e, id: 6, kind: 'archer' as const, x: 0, z: -65 }
  const units = [target,e,f,archer]
  const ai = createEnemyAI(), combat = createCombat()
  const orders = new Map<number,number>()
  let minGap = Infinity, drift = 0, hits = 0
  for (let i = 0; i < 9000; i++) {
    const prev = units.map(u => ({ ...u }))
    ai(units)
    separateSquads(units)
    combat(units,orders)
    if (i > 300) {
      if (target.health < 1400) hits++
      for (const [j,u] of units.entries()) {
        drift = Math.max(drift,distance(u,prev[j]))
        for (const v of units) if (u !== v) minGap = Math.min(minGap,distance(u,v))
      }
    }
    // Поддерживаем длительный бой, восстанавливая потери на стенде.
    units.forEach((u,j) => Object.assign(u,{ health: prev[j].health, alive: 20, morale: 100 }))
  }
  expect(hits).toBe(8699)
  expect(minGap).toBeGreaterThan(1.9)
  expect(drift).toBeLessThan(0.001)
  expect(units.slice(1).every(u=>u.mode === 'fight')).toBe(true)
})

it('пять минут обычных боёв с потерями, преследованием и перезапусками', () => {
  let b = setup()
  let resets = 0, deaths = 0, changes = 0, minGap = Infinity
  let previous = new Map<number,number>()
  for (let i = 0; i < 9000; i++) {
    const before = b.squads().filter(u => u.mode !== 'dead')
    b.update(1 / 30)
    const live = before.filter(u => u.mode !== 'dead')
    deaths += before.length - live.length
    for (const u of live) {
      for (const v of live) if (u !== v) minGap = Math.min(minGap, distance(u,v))
      if (u.side !== 'enemy' || u.targetId === null) continue
      if (previous.has(u.id) && previous.get(u.id) !== u.targetId) changes++
      previous.set(u.id, u.targetId)
    }
    if (live.every(u => u.side === live[0].side)) {
      b = setup()
      previous.clear()
      resets++
    }
  }
  expect(minGap).toBeGreaterThan(1.9)
  expect(deaths).toBeGreaterThan(0)
  expect(changes).toBeGreaterThan(0)
  expect(resets).toBeGreaterThan(0)
})
