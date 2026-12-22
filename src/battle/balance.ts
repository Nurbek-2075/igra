export const TICKS_PER_SECOND = 30
export const SOLDIERS = 20
export const MAX_MORALE = 100
export const ENEMY_HP = 0.7

export const stats = {
  archer: { hp: 40, speed: 14, damage: 3, range: 50 },
  spear:  { hp: 70, speed: 6, damage: 4, range: 3 },
  batyr:  { hp: 60, speed: 13, damage: 5, range: 3 },
} as const

export const opening = [
  ['archer', 'khanate', -32, 22],
  ['spear', 'khanate', 0, 22],
  ['batyr', 'khanate', 32, 22],
  ['spear', 'enemy', -18, -24],
  ['batyr', 'enemy', 18, -24],
] as const
