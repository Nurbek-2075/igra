import { describe, expect, it } from 'vitest'
import type { Progress } from '../../core/types'
import { MAP_HALF_SIZE, SOLDIERS, stats } from '../balance'
import { arrangeLine, composeArmy, createSkirmish } from './s22'

function makeProgress(overrides: Partial<Progress> = {}): Progress {
  return {
    scene: '2.2',
    buildings: [],
    saved: [],
    peopleSaved: 0,
    skirmishesWon: 0,
    retries: 0,
    ...overrides,
  }
}

describe('composeArmy', () => {
  it('сцена 2.2: база из 2 отрядов и до 5 со всеми постройками', () => {
    expect(composeArmy('2.2', makeProgress())).toEqual(['archer', 'spear'])
    expect(composeArmy('2.2', makeProgress({ buildings: ['yurt'] }))).toEqual(['archer', 'spear', 'spear'])
    expect(composeArmy('2.2', makeProgress({ buildings: ['yurt', 'corral'] }))).toEqual(['archer', 'spear', 'spear', 'batyr'])
    expect(
      composeArmy('2.2', makeProgress({ buildings: ['yurt', 'corral', 'muster'] })),
    ).toEqual(['archer', 'spear', 'spear', 'batyr', 'archer'])
  })

  it('дубликаты построек игнорируются', () => {
    expect(
      composeArmy('2.2', makeProgress({ buildings: ['yurt', 'yurt', 'corral', 'muster', 'corral'] })),
    ).toEqual(['archer', 'spear', 'spear', 'batyr', 'archer'])
    expect(
      composeArmy('2.4', makeProgress({ buildings: ['yurt', 'yurt', 'muster', 'muster'] })),
    ).toEqual(['archer', 'spear', 'spear', 'archer'])
  })

  it('сцена 2.2 игнорирует skirmishesWon и shezhire', () => {
    expect(
      composeArmy('2.2', makeProgress({ buildings: [], skirmishesWon: 2, saved: ['shezhire'] })),
    ).toEqual(['archer', 'spear'])
  })

  it('сцена 2.4: от 5 до 8 со всеми постройками, учётом skirmishesWon и shezhire, лимит 8', () => {
    const allBuildings = ['yurt', 'corral', 'muster'] as const
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 0, saved: [] }))).toHaveLength(5)
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 1, saved: [] }))).toEqual([
      'archer', 'spear', 'spear', 'batyr', 'archer', 'batyr',
    ])
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 2, saved: [] }))).toEqual([
      'archer', 'spear', 'spear', 'batyr', 'archer', 'batyr', 'archer',
    ])
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 0, saved: ['shezhire'] }))).toEqual([
      'archer', 'spear', 'spear', 'batyr', 'archer', 'batyr',
    ])
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 2, saved: ['shezhire'] }))).toEqual([
      'archer', 'spear', 'spear', 'batyr', 'archer', 'batyr', 'archer', 'batyr',
    ])
    expect(composeArmy('2.4', makeProgress({ buildings: [...allBuildings], skirmishesWon: 5, saved: ['shezhire'] }))).toHaveLength(8)
    expect(composeArmy('2.4', makeProgress({ buildings: [], skirmishesWon: -2, saved: [] }))).toEqual(['archer', 'spear'])
  })
})

describe('arrangeLine', () => {
  it('равномерно расставляет строй с шагом 22 м и применяет allyHp только к своим', () => {
    const allies = arrangeLine(['archer', 'spear', 'batyr'], 'khanate', 26, 1, 1.2)
    expect(allies.map(u => u.id)).toEqual([1, 2, 3])
    expect(allies.map(u => u.x)).toEqual([-22, 0, 22])
    expect(allies.every(u => u.z === 26 && u.facing === Math.PI)).toBe(true)
    expect(allies.map(u => u.health)).toEqual([
      stats.archer.hp * SOLDIERS * 1.2,
      stats.spear.hp * SOLDIERS * 1.2,
      stats.batyr.hp * SOLDIERS * 1.2,
    ])

    const enemies = arrangeLine(['spear', 'batyr'], 'enemy', -28, 4, 1.2)
    expect(enemies.map(u => u.id)).toEqual([4, 5])
    expect(enemies.map(u => u.x)).toEqual([-11, 11])
    expect(enemies.every(u => u.z === -28 && u.facing === 0)).toBe(true)
    expect(enemies[0].health).toBe(Math.round(stats.spear.hp * SOLDIERS * 0.7))
  })

  it.each([
    [5, 3, 2],
    [6, 3, 3],
    [7, 4, 3],
    [8, 4, 4],
  ])('раскладывает %i отрядов в 2 симметричных ряда (%i + %i) для обеих сторон', (count, frontCount, backCount) => {
    const kinds = Array.from({ length: count }, (_, i) => (['archer', 'spear', 'batyr'] as const)[i % 3])
    for (const [side, baseZ, rowDir, facing] of [
      ['khanate', 32, 1, Math.PI],
      ['enemy', -34, -1, 0],
    ] as const) {
      const units = arrangeLine(kinds, side, baseZ, 10)
      const front = units.filter(u => u.z === baseZ)
      const back = units.filter(u => u.z === baseZ + 16 * rowDir)

      expect(units).toHaveLength(count)
      expect(units.map(u => u.id)).toEqual(Array.from({ length: count }, (_, i) => 10 + i))
      expect(units.every(u => u.facing === facing)).toBe(true)
      expect(front).toHaveLength(frontCount)
      expect(back).toHaveLength(backCount)
      expect(units.slice(0, frontCount)).toEqual(front)
      expect(units.slice(frontCount)).toEqual(back)

      for (const row of [front, back]) {
        const xs = row.map(u => u.x)
        expect(xs).toEqual([...xs].reverse().map(x => (x === 0 ? 0 : -x)))
        for (let i = 1; i < xs.length; i++) {
          expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(22)
        }
      }

      expect(Math.abs(back[0].z - front[0].z)).toBeGreaterThanOrEqual(16)
      const allXs = units.map(u => u.x)
      expect(Math.max(...allXs) - Math.min(...allXs)).toBeLessThanOrEqual(66)
    }
  })

  it('оставляет 1–4 отряда в одном ряду без смещения по z (включая z = 0)', () => {
    for (const count of [1, 2, 3, 4]) {
      const kinds = Array.from({ length: count }, () => 'spear' as const)
      const allies = arrangeLine(kinds, 'khanate', 0, 1)
      const enemies = arrangeLine(kinds, 'enemy', 0, 1)
      expect(allies.every(u => Object.is(u.z, 0))).toBe(true)
      expect(enemies.every(u => Object.is(u.z, 0))).toBe(true)
    }
  })
})

describe('createSkirmish', () => {
  it('раунд 1 -> победа над врагом -> +1 батыр и спавн 2 врагов -> победа ровно один раз', () => {
    const s = createSkirmish(makeProgress({ retries: 1 }), 1.2)
    expect(s.state).toEqual({ round: 1, won: 0, retries: 1 })
    const units = s.initialSquads()
    const allies = units.filter(u => u.side === 'khanate')
    const enemies = units.filter(u => u.side === 'enemy')
    expect(allies).toHaveLength(2)
    expect(allies.every(u => u.z === 26)).toBe(true)
    expect(allies[0].health).toBe(stats.archer.hp * SOLDIERS * 1.2)
    expect(enemies).toHaveLength(1)
    expect(enemies[0].kind).toBe('spear')
    expect(enemies[0].z).toBe(-28)

    // Пока враг жив — бой продолжается.
    expect(s.step(units, () => false)).toBeUndefined()

    // Победа в раунде 1: приходит батыр-подкрепление и 2 врага раунда 2.
    enemies[0].mode = 'dead'
    enemies[0].alive = 0
    enemies[0].health = 0
    expect(s.step(units, () => true)).toBeUndefined()
    expect(s.state).toEqual({ round: 2, won: 1, retries: 1 })

    const alliesR2 = units.filter(u => u.side === 'khanate')
    expect(alliesR2).toHaveLength(3)
    const reinforcement = alliesR2[2]
    expect(reinforcement.kind).toBe('batyr')
    expect(reinforcement.health).toBe(stats.batyr.hp * SOLDIERS * 1.2)
    expect(reinforcement.x).toBeCloseTo(0)
    expect(reinforcement.z).toBeCloseTo(38)

    const liveEnemiesR2 = units.filter(u => u.side === 'enemy' && u.mode !== 'dead')
    expect(liveEnemiesR2.map(u => u.kind)).toEqual(['spear', 'batyr'])

    // Победа в раунде 2: victory возвращается ровно один раз.
    for (const e of liveEnemiesR2) {
      e.mode = 'dead'
      e.alive = 0
      e.health = 0
    }
    expect(s.step(units, () => false)).toBe('victory')
    expect(s.state).toEqual({ round: 2, won: 2, retries: 1 })
    expect(s.step(units, () => false)).toBeUndefined()
  })

  it('не добавляет союзника сверх лимита 8 и ограничивает координаты подкрепления', () => {
    const s = createSkirmish(makeProgress({ buildings: ['yurt', 'corral', 'muster'] }))
    const units = s.initialSquads()
    const [a0] = units.filter(u => u.side === 'khanate')
    Object.assign(a0, { x: 400, z: MAP_HALF_SIZE })
    for (const u of units) {
      if (u !== a0 && u.side === 'khanate') {
        u.mode = 'dead'
        u.alive = 0
      }
      if (u.side === 'enemy') {
        u.mode = 'dead'
        u.alive = 0
      }
    }
    expect(s.step(units, () => false)).toBeUndefined()
    const joined = units.filter(u => u.side === 'khanate').at(-1)!
    expect(joined.x).toBe(180)
    expect(joined.z).toBe(MAP_HALF_SIZE - 16)
  })

  it('не превышает 8 союзных отрядов при подкреплении', () => {
    const s = createSkirmish(makeProgress({ buildings: ['yurt', 'corral', 'muster'] }))
    const units = s.initialSquads()
    // Искусственно доводим до 8 союзных отрядов.
    while (units.filter(u => u.side === 'khanate').length < 8) {
      const nextId = Math.max(...units.map(u => u.id)) + 1
      units.push(...arrangeLine(['spear'], 'khanate', 26, nextId))
    }
    for (const u of units) if (u.side === 'enemy') u.mode = 'dead'
    expect(s.step(units, () => false)).toBeUndefined()
    expect(units.filter(u => u.side === 'khanate')).toHaveLength(8)
  })

  it('поражение при гибели всех союзников возвращается один раз', () => {
    const s = createSkirmish(makeProgress())
    const units = s.initialSquads()
    for (const u of units) {
      if (u.side === 'khanate') {
        u.mode = 'dead'
        u.alive = 0
        u.health = 0
      }
    }
    expect(s.step(units, () => false)).toBe('defeat')
    expect(s.step(units, () => false)).toBeUndefined()
  })
})
