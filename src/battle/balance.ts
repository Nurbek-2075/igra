export const TICKS_PER_SECOND = 30
export const SOLDIERS = 20
export const MAX_MORALE = 100
export const ENEMY_HP = 0.7
export const ADVANTAGE = 1.4
export const strongAgainst = { archer: 'spear', spear: 'batyr', batyr: 'archer' } as const
export const MORALE_LOSS_PER_PERCENT = 1.5
export const RECOVERY_PER_SECOND = 2
export const FLEE_TICKS = 10 * TICKS_PER_SECOND
export const RALLY_MORALE = 40
export const TARGET_INTERVAL = TICKS_PER_SECOND
export const MAP_HALF_SIZE = 200
export const ARCHER_DISTANCE = 40
export const SQUAD_GAP = 2.4
export const WAVE_SPACING = 16
export const SEPARATION_PASSES = 6
export const PICK_RADIUS = 8
export const CAMERA = { min: 40, max: 320, initial: 112, speed: 0.75, rotation: 1.6, edge: 16, zoom: 0.0018 }
export const MARK_DURATION = 650
export const DEFENSE_SECONDS = 90
export const DEFENSE_SOLDIERS = 30
export const REINFORCEMENT_FRONT = -64
export const BANNER = { x: 0, z: 48, radius: 8 }
export const RETRY_HP = 1.2
export const REINFORCEMENTS = [
  { at: 25, kinds: ['batyr', 'batyr', 'batyr'] },
  { at: 55, kinds: ['spear', 'batyr', 'batyr'] },
] as const

/** Эпичный стартовый строй сцены 1.1: 5×30 (150) наших против 4×30 (120) врагов = 270 воинов. */
export const DEFENSE_OPENING = [
  ['batyr', 'khanate', -50, 26],
  ['spear', 'khanate', -18, 20],
  ['archer', 'khanate', 0, 32],
  ['spear', 'khanate', 18, 20],
  ['batyr', 'khanate', 50, 26],
  ['batyr', 'enemy', -42, -26],
  ['spear', 'enemy', -14, -22],
  ['spear', 'enemy', 14, -22],
  ['batyr', 'enemy', 42, -26],
] as const

export const CART_HP = 300
export const CART_SPEED = 3
export const CARAVAN_START = -165
export const CARAVAN_END = 165
export const CART_GAP = 16
export const CARAVAN_KNOWLEDGE = ['kui', 'shezhire', 'craft'] as const
export const PURSUIT_MIN_DISTANCE = 72
export const CARAVAN_SQUADS = [
  ['archer', 'khanate', -128, -14],
  ['spear', 'khanate', -146, 14],
  ['batyr', 'khanate', -116, 12],
] as const
export const PURSUIT_WAVES = [
  { at: 15, kinds: ['spear'] },
  { at: 50, kinds: ['batyr'] },
  { at: 80, kinds: ['spear', 'batyr'] },
] as const

export const SKIRMISH_ROUNDS = [
  ['spear'],
  ['spear', 'batyr'],
] as const
export const FINAL_START_ENEMIES = ['spear', 'spear', 'batyr', 'archer'] as const
export const FINAL_WAVE_AT = 60
export const FINAL_WAVE_ENEMIES = ['spear', 'batyr', 'archer'] as const
export const FINAL_VICTORY_LOSS = 0.7

export const ABILITY_COOLDOWN = { uran: 40, feint: 50, kui: 45 } as const
export const ABILITY_DURATION = { uran: 10, feint: 6, kui: 15 } as const
export const URAN_DAMAGE = 1.25
export const FEINT_RETREAT = 40
export const FEINT_DAMAGE = 1.5
export const KUI_RECOVERY = 6
export const CRAFT_DAMAGE_TAKEN = 0.85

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
