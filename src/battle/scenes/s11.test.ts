import { expect, it } from 'vitest'
import type { GameEvent, Progress } from '../../core/types'
import { createBattle } from '../battle'
import { BANNER } from '../balance'

function setup() {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  const p: Progress = { scene: '1.1', retries: 0, saved: [], peopleSaved: 0, skirmishesWon: 0, buildings: [] }
  b.start('1.1', p)
  return { b, p, events }
}

it('2 + 2 + 3 в точные секунды, при паузе время не идёт', () => {
  const { b } = setup()
  const count = () => b.squads().filter(u => u.side === 'enemy').length
  expect(count()).toBe(2)
  b.update(29 + 29 / 30)
  b.setPaused(true)
  b.update(75)
  expect(count()).toBe(2)
  b.setPaused(false)
  b.update(1 / 30)
  expect(count()).toBe(4)
  b.update(29 + 29 / 30)
  expect(count()).toBe(4)
  b.update(1 / 30)
  expect(count()).toBe(7)
})

it('до сигнала знамя не завершает сцену, после достаточно одного отряда', () => {
  const { b, events } = setup()
  const [a] = b.squads()
  Object.assign(a, { x: BANNER.x, z: BANNER.z })
  for (let second = 0; second < 89; second++) {
    for (const u of b.squads()) if (u.side === 'enemy') u.mode = 'dead'
    b.update(1)
  }
  expect(events.map(e=>e.type)).toEqual(['sceneStart'])
  expect(b.defense()?.retreat).toBe(false)
  a.x += 20
  b.update(1)
  expect(b.defense()?.retreat).toBe(true)
  expect(events).toHaveLength(1)
  b.select([a.id])
  b.moveTo(BANNER)
  b.update(5)
  b.update(60)
  expect(events.map(e=>e.type)).toEqual(['sceneStart','victory'])
})

it('гибель всех завершает бой один раз, новый бой даёт ровно +20% без накопления', () => {
  const { b, events } = setup()
  for (let n = 0; n < 2; n++) {
    for (const u of b.squads()) if (u.side === 'khanate') Object.assign(u,{mode:'dead',health:0,alive:0})
    b.update(1)
    b.update(1)
    expect(events.filter(e => e.type === 'defeat')).toHaveLength(n+1)
    expect(b.retry()).toBe(true)
    expect(b.squads().map(u=>u.health)).toEqual([960,1680,1440,980,840])
    expect(b.defense()?.remaining).toBe(90)
    expect(b.retry()).toBe(false)
    b.update(1)
    expect(b.squads()[0].alive).toBe(20)
  }
})

it('после повтора здоровье одного бойца и потеря духа учитывают бонус', () => {
  const { b, p } = setup()
  b.start('1.1',{ ...p, retries: 1 })
  const [a,,,e] = b.squads()
  Object.assign(e, { x:a.x + 3, z:a.z })
  b.update(1 / 30)
  expect(a.health).toBeCloseTo(960 - 80 / 30)
  expect(a.alive).toBe(20)
  expect(a.morale).toBeCloseTo(100 - 150 * 80 / 30 / 960)
})

it('полный бой без правки отрядов: поражение, повтор, отход и победа', () => {
  const { b, events } = setup()
  b.update(120)
  expect(events.at(-1)?.type).toBe('defeat')
  expect(b.retry()).toBe(true)
  b.select([1, 2, 3])
  b.moveTo({ x: 0, z: 12 })
  b.update(90)
  expect(b.defense()).toMatchObject({ retreat: true, wave: 3, retries: 1 })
  expect(b.moveTo(BANNER)).toBe(true)
  b.update(30)
  expect(events.filter(e => 'scene' in e).map(e => e.type)).toEqual(['sceneStart', 'defeat', 'sceneStart', 'victory'])
  expect(b.retry()).toBe(false)
})
