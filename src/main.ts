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
  let draw: (() => void) | undefined
  if (import.meta.env.DEV) {
    const { mountPreview } = await import('./battle/preview')
    draw = mountPreview(app, battle, onGameEvent)
  }
  battle.start(scene, progress)
  let last = performance.now()
  function frame(now: number) {
    battle.update((now - last) / 1000)
    last = now
    draw?.()
    requestAnimationFrame(frame)
  }
  document.addEventListener('visibilitychange', () => { last = performance.now() })
  requestAnimationFrame(frame)
}

void boot()
