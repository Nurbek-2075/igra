import type { CartState, Knowledge, SquadState } from '../../core/types'
import {
  CARAVAN_END, CARAVAN_KNOWLEDGE, CARAVAN_START, CART_GAP, CART_HP, CART_SPEED,
  PURSUIT_MIN_DISTANCE, PURSUIT_WAVES, RETRY_HP, TICKS_PER_SECOND,
} from '../balance'
import { spawnWave, type Visible } from '../enemyAI'

export interface Caravan {
  wave: number
  totalWaves: number
  saved: Knowledge[]
  lost: Knowledge[]
  remaining: number
  retries: number
}

export function createCaravan(retries: number) {
  const carts: CartState[] = CARAVAN_KNOWLEDGE.map((carries, i) => ({
    id: i + 1,
    carries,
    x: CARAVAN_START + (CARAVAN_KNOWLEDGE.length - 1 - i) * CART_GAP,
    z: 0,
    facing: Math.PI / 2,
    health: Math.round(CART_HP * (retries > 0 ? RETRY_HP : 1)),
    status: 'moving',
  }))
  const state: Caravan = {
    wave: 0,
    totalWaves: PURSUIT_WAVES.length,
    saved: [],
    lost: [],
    remaining: carts.length,
    retries,
  }
  let tick = 0

  function syncState() {
    state.saved = carts.filter(c => c.status === 'saved').map(c => c.carries)
    state.lost = carts.filter(c => c.status === 'lost').map(c => c.carries)
    state.remaining = carts.filter(c => c.status === 'moving').length
  }

  return {
    carts,
    state,
    syncState,
    advance(units: SquadState[], visible: Visible) {
      tick++
      for (const cart of carts) {
        if (cart.status !== 'moving') continue
        cart.x += CART_SPEED / TICKS_PER_SECOND
        cart.facing = Math.PI / 2
        if (cart.x >= CARAVAN_END - 1e-9) {
          cart.x = CARAVAN_END
          cart.status = 'saved'
        }
      }
      const next = PURSUIT_WAVES[state.wave]
      if (next && tick >= next.at * TICKS_PER_SECOND) {
        const moving = carts.filter(c => c.status === 'moving')
        if (moving.length > 0) {
          const anchor = { x: moving.reduce((sum, c) => sum + c.x, 0) / moving.length, z: 0 }
          const primary: Visible = (x, z) =>
            visible(x, z) || x > CARAVAN_END ||
            moving.some(c => Math.hypot(x - c.x, z - c.z) < PURSUIT_MIN_DISTANCE)
          if (spawnWave(units, next.kinds, primary, anchor) ||
              spawnWave(units, next.kinds, visible, anchor)) {
            state.wave++
          }
        }
      }
    },
    outcome(): 'victory' | 'defeat' | undefined {
      syncState()
      if (state.remaining === 0) {
        return state.saved.length > 0 ? 'victory' : 'defeat'
      }
      return undefined
    },
  }
}
