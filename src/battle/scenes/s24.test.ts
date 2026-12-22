import { describe, expect, it } from 'vitest'
import type { Progress, SquadState } from '../../core/types'
import {
  FINAL_START_ENEMIES,
  FINAL_VICTORY_LOSS,
  FINAL_WAVE_AT,
  FINAL_WAVE_ENEMIES,
  REINFORCEMENT_FRONT,
  SOLDIERS,
  TICKS_PER_SECOND,
  stats,
} from '../balance'
import { createFinalBattle } from './s24'

function makeProgress(overrides: Partial<Progress> = {}): Progress {
  return {
    scene: '2.4',
    buildings: [],
    saved: [],
    peopleSaved: 0,
    skirmishesWon: 0,
    retries: 0,
    ...overrides,
  }
}

function killSoldiers(units: SquadState[], count: number) {
  let left = count
  for (const u of units) {
    if (u.side !== 'enemy' || u.mode === 'dead' || left <= 0) continue
    const take = Math.min(u.alive, left)
    u.alive -= take
    left -= take
    if (u.alive === 0) {
      u.mode = 'dead'
      u.health = 0
    }
  }
}

describe('createFinalBattle', () => {
  it('стартует 4 врага и выпускает 3 подкрепления ровно на 60-й секунде (тик 1800) вне видимости', () => {
    const f = createFinalBattle(
      makeProgress({ buildings: ['yurt', 'corral', 'muster'], skirmishesWon: 2, saved: ['shezhire'], retries: 2 }),
      1.2,
    )
    const total = (FINAL_START_ENEMIES.length + FINAL_WAVE_ENEMIES.length) * SOLDIERS
    expect(total).toBe(140)
    expect(f.state).toEqual({ wave: 1, enemyTotal: 140, enemyLost: 0, retries: 2 })

    const units = f.initialSquads()
    const allies = units.filter(u => u.side === 'khanate')
    const enemies = units.filter(u => u.side === 'enemy')
    expect(allies).toHaveLength(8)
    expect(allies.slice(0, 4).every(u => u.z === 32)).toBe(true)
    expect(allies.slice(4).every(u => u.z === 48)).toBe(true)
    const allyXs = allies.map(u => u.x)
    expect(Math.max(...allyXs) - Math.min(...allyXs)).toBe(66)
    expect(allies[0].health).toBe(stats.archer.hp * SOLDIERS * 1.2)
    expect(enemies.map(u => u.kind)).toEqual([...FINAL_START_ENEMIES])
    expect(enemies.every(u => u.z === -34)).toBe(true)

    const seenPoints: Array<{ x: number; z: number }> = []
    const visible = (x: number, z: number) => Math.hypot(x, z) < 20

    const waveTick = FINAL_WAVE_AT * TICKS_PER_SECOND
    for (let t = 1; t < waveTick; t++) {
      expect(f.step(units, visible)).toBeUndefined()
    }
    expect(f.state.wave).toBe(1)
    expect(units.filter(u => u.side === 'enemy')).toHaveLength(4)

    expect(f.step(units, (x, z) => {
      seenPoints.push({ x, z })
      return visible(x, z)
    })).toBeUndefined()

    expect(f.state.wave).toBe(2)
    const waveEnemies = units.filter(u => u.side === 'enemy').slice(4)
    expect(waveEnemies.map(u => u.kind)).toEqual([...FINAL_WAVE_ENEMIES])
    for (const w of waveEnemies) {
      expect(visible(w.x, w.z)).toBe(false)
      expect(w.z).toBeLessThanOrEqual(REINFORCEMENT_FRONT)
    }
    expect(seenPoints.length).toBeGreaterThan(0)
  })

  it('победа не наступает при 97/140 и наступает ровно один раз при >= 98/140, выжившие бегут', () => {
    const f = createFinalBattle(makeProgress())
    const units = f.initialSquads()
    const threshold = Math.ceil(140 * FINAL_VICTORY_LOSS)
    expect(threshold).toBe(98)

    // Доводим до 2-й волны.
    for (let t = 0; t < FINAL_WAVE_AT * TICKS_PER_SECOND; t++) {
      f.step(units, () => false)
    }
    expect(f.state.wave).toBe(2)

    killSoldiers(units, 97)
    expect(f.step(units, () => false)).toBeUndefined()
    expect(f.state.enemyLost).toBe(97)
    const stillFighting = units.filter(u => u.side === 'enemy' && u.mode !== 'dead')
    expect(stillFighting.every(u => u.mode !== 'flee')).toBe(true)

    // 98-я потеря запускает победу и обращает всех живых врагов в бегство.
    killSoldiers(units, 1)
    expect(f.step(units, () => false)).toBe('victory')
    expect(f.state.enemyLost).toBe(98)

    const survivors = units.filter(u => u.side === 'enemy' && u.mode !== 'dead')
    expect(survivors.length).toBeGreaterThan(0)
    for (const e of survivors) {
      expect(e.mode).toBe('flee')
      expect(e.morale).toBe(0)
      expect(e.targetId).toBeNull()
      expect(e.facing).toBe(Math.PI)
    }

    // Повторный вызов возвращает undefined.
    expect(f.step(units, () => false)).toBeUndefined()
  })

  it('поражение при гибели всех союзников возвращается один раз', () => {
    const f = createFinalBattle(makeProgress())
    const units = f.initialSquads()
    for (const u of units) {
      if (u.side === 'khanate') {
        u.mode = 'dead'
        u.alive = 0
        u.health = 0
      }
    }
    expect(f.step(units, () => false)).toBe('defeat')
    expect(f.step(units, () => false)).toBeUndefined()
  })

  it('применяет allyHp бонус только к союзникам', () => {
    const f = createFinalBattle(makeProgress({ saved: ['shezhire'] }), 1.2)
    const units = f.initialSquads()
    const allies = units.filter(u => u.side === 'khanate')
    const enemies = units.filter(u => u.side === 'enemy')
    expect(allies.map(u => u.health)).toEqual([
      stats.archer.hp * SOLDIERS * 1.2,
      stats.spear.hp * SOLDIERS * 1.2,
      stats.batyr.hp * SOLDIERS * 1.2,
    ])
    expect(enemies[0].health).toBe(Math.round(stats.spear.hp * SOLDIERS * 0.7))
  })
})
