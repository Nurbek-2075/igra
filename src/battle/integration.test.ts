import { expect, it } from 'vitest'
import type { GameEvent, Knowledge, Progress } from '../core/types'
import { createBattle } from './battle'

const ALL_COMBOS: Knowledge[][] = [
  [],
  ['kui'],
  ['shezhire'],
  ['craft'],
  ['kui', 'shezhire'],
  ['kui', 'craft'],
  ['shezhire', 'craft'],
  ['kui', 'shezhire', 'craft'],
]

function baseProgress(scene: Progress['scene'], saved: Knowledge[] = []): Progress {
  return {
    scene,
    buildings: ['yurt', 'corral', 'muster'],
    saved,
    peopleSaved: 1200 + saved.length * 300,
    skirmishesWon: 2,
    retries: 0,
  }
}

it.each(ALL_COMBOS)('все 8 сочетаний знаний работают в 2.4 через BattleApi: %j', (...combo) => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  b.start('2.4', baseProgress('2.4', combo))

  const hasKui = combo.includes('kui')
  const hasShezhire = combo.includes('shezhire')
  const hasCraft = combo.includes('craft')

  const allies = b.squads().filter(u => u.side === 'khanate')
  const enemies = b.squads().filter(u => u.side === 'enemy')
  expect(allies).toHaveLength(hasShezhire ? 8 : 7)
  expect(enemies).toHaveLength(4)

  // Проверяем «Күй»
  expect(b.useAbility('kui')).toBe(hasKui)
  expect(b.cooldown('kui')).toBe(hasKui ? 45 : 0)

  // Изолируем один поединок, чтобы точно проверить «Ремесло» и «Ұран»
  for (const u of b.squads()) Object.assign(u, { x: -180 + u.id * 20, z: u.side === 'enemy' ? -180 : 180 })
  const ally = allies.find(u => u.kind === 'spear')!
  const enemy = enemies.find(u => u.kind === 'spear')!
  Object.assign(ally, { x: 0, z: 0, morale: 50 })
  Object.assign(enemy, { x: 3, z: 0 })

  const allyStartHp = ally.health
  const enemyStartHp = enemy.health
  b.update(1 / 30)
  const expectedAllyLoss = (80 / 30) * (hasCraft ? 0.85 : 1)
  expect(allyStartHp - ally.health).toBeCloseTo(expectedAllyLoss, 4)
  expect(enemyStartHp - enemy.health).toBeCloseTo(80 / 30, 4)

  // Проверяем «Ұран» (+25% урона) и паузу на перезарядку
  expect(b.useAbility('uran')).toBe(true)
  expect(b.cooldown('uran')).toBe(40)
  const enemyHpBeforeUran = enemy.health
  b.update(1 / 30)
  expect(enemyHpBeforeUran - enemy.health).toBeCloseTo((80 / 30) * 1.25, 4)

  b.setPaused(true)
  const cdBeforePause = b.cooldown('uran')
  b.update(10)
  expect(b.cooldown('uran')).toBe(cdBeforePause)
  expect(b.useAbility('feint')).toBe(false)
  b.setPaused(false)

  // Проверяем восстановление духа вне боя с «Күй» (6/с) и без (2/с)
  Object.assign(enemy, { x: 180, z: 180 })
  Object.assign(ally, { x: 0, z: 0, morale: 20, mode: 'idle', targetId: null })
  b.update(1)
  expect(ally.morale).toBeCloseTo(20 + (hasKui ? 6 : 2), 2)
})

it('«Жалған шегініс» уводит отряд на 40 м и увеличивает урон по погоне на 50%', () => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  b.start('2.4', baseProgress('2.4', ['kui', 'shezhire', 'craft']))
  const allies = b.squads().filter(u => u.side === 'khanate')
  const enemies = b.squads().filter(u => u.side === 'enemy')
  for (const u of b.squads()) Object.assign(u, { x: -180 + u.id * 20, z: u.side === 'enemy' ? -180 : 180 })

  const archer = allies.find(u => u.kind === 'archer')!
  const spear = enemies.find(u => u.kind === 'spear')!
  Object.assign(archer, { x: 0, z: 0 })
  Object.assign(spear, { x: 0, z: -20 })

  b.select([archer.id])
  expect(b.useAbility('feint')).toBe(true)
  expect(events.some(e => e.type === 'ability' && e.name === 'feint')).toBe(true)
  expect(b.cooldown('feint')).toBe(50)

  // Отряд отходит на юг (+z)
  b.update(1)
  expect(archer.z).toBeGreaterThan(10)

  // Удар по отмеченному врагу получает бонус 1.5x (против spear: archer = 84 * 1.5 = 126/с)
  Object.assign(archer, { x: 0, z: 0, mode: 'idle' })
  Object.assign(spear, { x: 0, z: -40, mode: 'idle' })
  b.select([archer.id])
  b.attack(spear.id)
  const hpBefore = spear.health
  b.update(1 / 30)
  expect(hpBefore - spear.health).toBeCloseTo(126 / 30, 3)
})

it('стычки 2.2 проходят два раунда через createBattle с подкреплением и одной победой', () => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  b.start('2.2', {
    scene: '2.2',
    buildings: ['yurt', 'corral', 'muster'],
    saved: ['kui', 'shezhire', 'craft'],
    peopleSaved: 2100,
    skirmishesWon: 0,
    retries: 0,
  })
  expect(b.squads().filter(u => u.side === 'khanate')).toHaveLength(5)
  expect(b.squads().filter(u => u.side === 'enemy')).toHaveLength(1)
  expect(b.skirmish()?.round).toBe(1)

  for (const e of b.squads()) if (e.side === 'enemy') Object.assign(e, { mode: 'dead', alive: 0, health: 0 })
  b.update(1 / 30)
  expect(b.skirmish()).toMatchObject({ round: 2, won: 1 })
  expect(b.squads().filter(u => u.side === 'khanate')).toHaveLength(6)
  expect(b.squads().filter(u => u.side === 'enemy' && u.mode !== 'dead')).toHaveLength(2)

  for (const e of b.squads()) if (e.side === 'enemy') Object.assign(e, { mode: 'dead', alive: 0, health: 0 })
  b.update(1)
  expect(b.skirmish()?.won).toBe(2)
  expect(events.filter(e => e.type === 'victory')).toEqual([{ type: 'victory', scene: '2.2' }])
})

it('бой 2.4 шлёт события volley, hit и charge с ограничением частоты', () => {
  const events: GameEvent[] = []
  const b = createBattle(e => events.push(e))
  b.start('2.4', baseProgress('2.4', ['kui', 'shezhire', 'craft']))
  const allies = b.squads().filter(u => u.side === 'khanate')
  const enemies = b.squads().filter(u => u.side === 'enemy')

  b.select(allies.map(u => u.id))
  b.attack(enemies[0].id)
  b.update(15)

  expect(events.some(e => e.type === 'volley')).toBe(true)
  expect(events.some(e => e.type === 'hit')).toBe(true)
  expect(events.some(e => e.type === 'charge')).toBe(true)

  const countBeforePause = events.length
  b.setPaused(true)
  b.update(10)
  expect(events).toHaveLength(countBeforePause)
})
