import { describe, expect, it } from 'vitest'
import type { GameEvent, Progress } from '../core/types'
import { createBattle } from './battle'

function setup() {
  const events: GameEvent[] = []
  const battle = createBattle(event => events.push(event), { scale: 'classic' })
  const progress: Progress = {
    scene: '1.1', buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0,
  }
  battle.start(progress.scene, progress)
  return { battle, events, progress }
}

describe('Б1', () => {
  it('выдаёт данные для панели и уникальные номера', () => {
    const { battle } = setup()
    const units = battle.squads()
    expect(units.map(u => u.side)).toEqual(['khanate', 'khanate', 'khanate', 'enemy', 'enemy'])
    expect(new Set(units.map(u => u.id)).size).toBe(5)
    expect(units.map(u => u.health)).toEqual([800, 1400, 1200, 980, 840])
    expect(units.every(u => u.alive === 20 && u.morale === 100)).toBe(true)
    expect(battle.carts()).toEqual([])
    expect(battle.useAbility('kui')).toBe(false)
    expect(battle.cooldown('kui')).toBe(0)
    expect(battle.useAbility('uran')).toBe(true)
    expect(battle.cooldown('uran')).toBe(40)
  })

  it('двигает только выбранных союзников и останавливается точно в цели', () => {
    const { battle } = setup()
    const [a, b, , enemy] = battle.squads()
    const before = { ...b }
    const control = setup().battle
    battle.select([a.id, enemy.id, 999])
    const goal = { x: a.x + 21, z: a.z + 28 }
    battle.moveTo(goal)
    battle.update(1)
    expect(Math.hypot(a.x - goal.x, a.z - goal.z)).toBeCloseTo(21)
    battle.update(2)
    expect(a).toMatchObject({ ...goal, mode: 'idle' })
    control.select([a.id])
    control.moveTo(goal)
    control.update(3)
    expect(b).toEqual(before)
    expect(enemy).toEqual(control.squads()[3])
  })

  it('одинаково считает при 30 и 144 кадрах в секунду', () => {
    function run(fps: number) {
      const { battle } = setup()
      battle.select([1, 2, 3])
      battle.moveTo({ x: 10, z: -30 })
      for (let i = 0; i < fps; i++) battle.update(1 / fps)
      return battle.squads()
    }
    expect(run(30)).toEqual(run(144))
  })

  it('пауза замораживает движение, не накапливая время', () => {
    const { battle } = setup()
    const a = battle.squads()[0]
    const x = a.x
    battle.select([a.id])
    battle.moveTo({ x: x + 40, z: a.z })
    battle.setPaused(true)
    battle.update(10)
    expect(a.x).toBe(x)
    battle.setPaused(false)
    battle.update(1)
    expect(a.x).toBeCloseTo(x + 14)
  })

  it('один итог за запуск, при повторе старые приказы сбрасываются', () => {
    const { battle, events, progress } = setup()
    battle.select([1])
    battle.moveTo({ x: 0, z: 0 })
    battle.finish('victory')
    battle.finish('defeat')
    battle.start('1.1', { ...progress, scene: '1.1' })
    expect(battle.squads()[0]).toMatchObject({ mode: 'idle', x: -32, z: 22, targetId: null })
    battle.update(1)
    expect(battle.squads()[0]).toMatchObject({ mode: 'fight', x: -32, z: 22, targetId: 4 })
    battle.finish('defeat')
    expect(events.filter(e => 'scene' in e)).toEqual([
      { type: 'sceneStart', scene: '1.1' },
      { type: 'victory', scene: '1.1' },
      { type: 'sceneStart', scene: '1.1' },
      { type: 'defeat', scene: '1.1' },
    ])
  })
})
