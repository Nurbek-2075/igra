import { expect, it } from 'vitest'
import type { SquadKind, SquadState } from '../core/types'
import { createBattle } from './battle'

function setup(kind: SquadKind = 'archer', enemyKind: SquadKind = 'spear', range = 20) {
  const battle = createBattle(() => {}, { scale: 'classic' })
  battle.start('1.1', { scene: '1.1', buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0 })
  const units = battle.squads()
  const a = units.find(u => u.kind === kind && u.side === 'khanate')!
  const b = units[3]
  const c = units[4]
  for (const u of units) Object.assign(u, { x: u.id * 60 - 180, z: u.side === 'enemy' ? -150 : 150 })
  Object.assign(a, { x: 0, z: 0 })
  Object.assign(b, { x: range, z: 0, kind: enemyKind, health: { archer: 560, spear: 980, batyr: 840 }[enemyKind] })
  return { battle, a, b, c }
}

it.each([
  ['archer', 'spear', 84], ['spear', 'batyr', 112], ['batyr', 'archer', 140],
  ['archer', 'batyr', 60], ['spear', 'archer', 80], ['batyr', 'spear', 100],
] as const)('%s против %s — %i урона в секунду', (kind, enemy, dps) => {
  // Лучник за первый шаг успевает отъехать на 14/30 м.
  const { battle, b } = setup(kind, enemy, enemy === 'archer' ? 2.5 : 3)
  const hp = b.health
  battle.update(1 / 30)
  expect(hp - b.health).toBeCloseTo(dps / 30)
})

it('считает живых по здоровью и снижает урон после потерь', () => {
  const { battle, a, b } = setup()
  Object.assign(a, { alive: 10, health: 400 })
  battle.update(1)
  expect(b.health).toBeCloseTo(938)
  expect(b.alive).toBe(20)
  battle.update(1)
  expect(b.alive).toBe(19)
})

it('снимает 1,5 духа за процент здоровья и восстанавливает 2/с вне боя', () => {
  const { battle, a, b } = setup('archer', 'spear', 50)
  a.morale = 75
  battle.update(1)
  expect(b.health).toBeCloseTo(896)
  expect(b.morale).toBeCloseTo(100 - 150 * 84 / 980)
  expect(a.morale).toBe(75)
  b.x = 190
  battle.update(1)
  expect(b.health).toBeCloseTo(896)
  expect(a.morale).toBeCloseTo(77)
  battle.update(20)
  expect(b.morale).toBe(100)
})

it('цель можно сменить только через 30 шагов', () => {
  const { battle, a, b, c } = setup()
  battle.update(1 / 30)
  expect(a.targetId).toBe(b.id)
  Object.assign(c, { x: 10, z: 0 })
  battle.update(29 / 30)
  expect(a.targetId).toBe(b.id)
  battle.update(1 / 30)
  expect(a.targetId).toBe(c.id)
})

it('бежит от удара ровно 10 секунд игрового времени, затем слушается', () => {
  const { battle, a } = setup('archer', 'batyr', 2)
  a.morale = 0.1
  battle.select([a.id])
  battle.moveTo({ x: 0, z: 10 })
  battle.update(1 / 30)
  expect(a).toMatchObject({ mode: 'flee', morale: 0, targetId: null })
  battle.moveTo({ x: 40, z: 0 })
  battle.setPaused(true)
  battle.update(12)
  battle.setPaused(false)
  battle.update(299 / 30)
  expect(a.mode).toBe('flee')
  expect(a.x).toBeLessThan(-100)
  battle.update(1 / 30)
  expect(a).toMatchObject({ mode: 'idle', morale: 40 })
  battle.moveTo({ x: 40, z: 0 })
  const x = a.x
  battle.update(1 / 30)
  expect(a.x).toBeGreaterThan(x)
})

it('одновременная гибель не зависит от порядка отрядов, мёртвые не двигаются', () => {
  const { battle, a, b } = setup('spear', 'spear', 1)
  for (const u of [a, b]) Object.assign(u, { health: 0.1, alive: 1 })
  battle.update(1 / 30)
  for (const u of [a, b]) expect(u).toMatchObject({ health: 0, alive: 0, mode: 'dead', targetId: null })
  battle.select([a.id])
  battle.moveTo({ x: 40, z: 0 })
  battle.update(15)
  expect(a.x).toBe(0)
  expect(a.mode).toBe('dead')
})

it('складывает удары и сразу снимает погибшую цель у обоих атакующих', () => {
  const { battle, a, b, c } = setup('spear', 'spear', 1)
  Object.assign(c, { x: -1, z: 0 })
  Object.assign(a, { health: 6, alive: 1 })
  battle.update(1 / 30)
  expect(a.health).toBe(0)
  for (const u of [b, c]) expect(u).toMatchObject({ mode: 'idle', targetId: null })
})

it('воспроизводит бой с бегством при разной частоте кадров', () => {
  function run(fps: number): SquadState[] {
    const { battle, a, b } = setup()
    for (let i = 0; i < 22 * fps; i++) battle.update(1 / fps)
    expect(b.health).toBeLessThan(980)
    return [a, b]
  }
  expect(run(30)).toEqual(run(144))
})

it('свободный ближний отряд реагирует на врага на точной границе 3 м в первый шаг', () => {
  for (const offset of [
    { x: 3, z: 0 },
    { x: 3 / Math.SQRT2, z: 3 / Math.SQRT2 },
    { x: 3 * Math.SQRT1_2, z: 3 * Math.SQRT1_2 },
  ]) {
    const { battle, a, b } = setup('spear', 'spear', 3)
    Object.assign(b, offset)
    const hpBefore = b.health
    battle.update(1 / 30)
    expect(a).toMatchObject({ mode: 'fight', targetId: b.id })
    expect(b.health).toBeLessThan(hpBefore)
  }
})
