import { expect, it } from 'vitest'
import { createBattle } from './battle'
import { issueOrder, selectByKey } from './orders'
import { advanceCamera, zoom } from './camera'

function setup() {
  const battle = createBattle(() => {}, { scale: 'classic' })
  battle.start('1.1', { scene: '1.1', saved: [], buildings: [], retries: 0, skirmishesWon: 0, peopleSaved: 0 })
  return battle
}

it('радиус 8 м и 20 последовательных приказов', () => {
  const b = setup()
  const u = b.squads()[0]
  // Свободный коридор для проверки движения без перехвата противником и подкреплениями.
  b.setVisibility(() => true)
  for (const enemy of b.squads().filter(u => u.side === 'enemy')) enemy.mode = 'dead'
  expect(issueOrder(b, { x: u.x + 8, z: u.z })).toBe('select')
  for (let i = 0; i < 20; i++) {
    const goal = { x: i % 2 ? -50 : -65, z: 50 }
    expect(issueOrder(b, goal)).toBe('move')
    b.update(4)
    expect(u).toMatchObject(goal)
  }
})

it('ручная цель важнее ближайшей, приказ идти отменяет преследование', () => {
  const b = setup()
  const [a,,,near,far] = b.squads()
  selectByKey(b, 'Digit1')
  expect(issueOrder(b, far)).toBe('attack')
  b.update(0.5)
  expect(a.mode).toBe('move')
  b.update(2)
  expect(a.targetId).toBe(far.id)
  expect(near.health).toBe(980)
  expect(far.health).toBeLessThan(840)
  issueOrder(b, { x: -80, z: 10 })
  expect(a).toMatchObject({ mode: 'move', targetId: null })
  b.update(6)
  expect(a).toMatchObject({ x: -80, z: 10 })
  expect(a.targetId).not.toBe(far.id)
})

it('выбор и атака по видимому центру строя не меняют физические координаты', () => {
  const b = setup()
  const [ally,,,enemy] = b.squads()
  const original = { x: ally.x, z: ally.z }
  const friend = { x: 1, z: 6 }, foe = { x: 1, z: -6 }
  const view = {
    squadCentre(id: number) {
      return id === ally.id ? friend : id === enemy.id ? foe : null
    },
  }
  expect(issueOrder(b, friend, view)).toBe('select')
  expect(b.isSelected(ally.id)).toBe(true)
  expect(issueOrder(b, foe, view)).toBe('attack')
  expect(ally).toMatchObject({ ...original, targetId: enemy.id })
  expect(issueOrder(b, b.squads()[1], view)).toBe('select')
  expect(b.isSelected(2)).toBe(true)
})

it('группа, пауза, сброс и защита от выбора врага', () => {
  const b = setup()
  const pausedActions: Array<'move' | 'attack' | 'ability'> = []
  b.onPausedAction(action => pausedActions.push(action))
  selectByKey(b, 'KeyA')
  expect(b.squads().filter(u => b.isSelected(u.id))).toHaveLength(3)
  const enemy = b.squads().find(u => u.side === 'enemy')!
  b.setPaused(true)
  expect(issueOrder(b, { x: 0, z: 0 })).toBeNull()
  expect(issueOrder(b, enemy)).toBeNull()
  expect(pausedActions).toEqual(['move', 'attack'])
  b.setPaused(false)
  b.select([4])
  expect(b.isSelected(4)).toBe(false)
  expect(issueOrder(b, { x: 0, z: 0 })).toBeNull()
  expect(pausedActions).toEqual(['move', 'attack'])
})

it('камера учитывает поворот, ограничивает центр и масштаб', () => {
  const v = { x: 0, z: 0, yaw: Math.PI / 2, distance: 100 }
  advanceCamera(v, 1, 0, 0, 10)
  expect(v.z).toBe(-200)
  expect(v.x).toBeCloseTo(0)
  zoom(v, -100000)
  expect(v.distance).toBe(40)
  zoom(v, 100000)
  expect(v.distance).toBe(320)
})

it('камера 3D сразу реагирует на обратную прокрутку после достижения предела', () => {
  const view = { x: 0, z: 8, yaw: 0, distance: 74 }
  const limits = { min: 14, max: 170 }
  zoom(view, 100000, limits)
  expect(view.distance).toBe(170)
  zoom(view, -10, limits)
  expect(view.distance).toBeLessThan(170)
  zoom(view, -100000, limits)
  expect(view.distance).toBe(14)
})
