import type { GameEvent, Progress, SceneId } from './core/types'
import { createBattle } from './battle/battle'

const ids: SceneId[] = ['1.1', '1.2', '2.1', '2.2', '2.3', '2.4', '2.5']
const requested = new URLSearchParams(location.search).get('scene')
const scene = ids.find(id => id === requested) ?? '1.1'
const progress: Progress = {
  scene, buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0,
}

const app = document.querySelector<HTMLElement>('#app')!
app.textContent = '1465 — Қазақ хандығы · ' + scene

const events = new EventTarget()
export const battle = createBattle(event => {
  events.dispatchEvent(new CustomEvent<GameEvent>('game', { detail: event }))
})

export function onGameEvent(listener: (event: GameEvent) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<GameEvent>).detail)
  events.addEventListener('game', handler)
  return () => events.removeEventListener('game', handler)
}

async function boot() {
  const canvas = document.createElement('canvas')
  const flat = new URLSearchParams(location.search).get('preview') === '1'
  let draw: (dt: number) => void
  if (!flat && canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })) {
    const { mountBattlefield } = await import('./battle/battlefield')
    draw = await mountBattlefield(app, canvas, battle, scene, onGameEvent)
  } else {
    const { mountPreview } = await import('./battle/preview')
    draw = mountPreview(app, battle, onGameEvent)
  }
  battle.start(scene, progress)
  draw(0)
  let last = performance.now()
  function frame(now: number) {
    const dt = document.hidden ? 0 : Math.max(0, (now - last) / 1000)
    battle.update(dt)
    last = now
    draw(dt)
    requestAnimationFrame(frame)
  }
  document.addEventListener('visibilitychange', () => { last = performance.now() })
  requestAnimationFrame(frame)
}

void boot()
