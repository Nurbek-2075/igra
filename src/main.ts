import type { GameEvent, SceneId } from './core/types'
import { emit, on } from './core/events'
import { loop } from './core/loop'

const ids: SceneId[] = ['1.1', '1.2', '2.1', '2.2', '2.3', '2.4', '2.5']
const kinds: GameEvent['type'][] = ['hit', 'volley', 'charge', 'cartLost', 'ability', 'sceneStart', 'victory', 'defeat']
const params = new URLSearchParams(location.search)
const scene = ids.find(id => id === params.get('scene')) ?? null
const app = document.querySelector<HTMLElement>('#app')!

/** Все события игры подряд. */
const subscribe = (listener: (event: GameEvent) => void) => { for (const kind of kinds) on(kind, listener) }

async function boot() {
  const canvas = document.createElement('canvas')
  if (params.get('preview') !== '1' &&
      canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })) {
    const { startGame } = await import('./game')
    startGame(app, canvas, scene, subscribe)
    return
  }
  // Плоский стенд Участника 2: `?preview=1` или видеокарта без WebGL 2.
  const [{ createBattle }, { mountPreview }] = await Promise.all([import('./battle/battle'), import('./battle/preview')])
  const battle = createBattle(emit)
  const draw = mountPreview(app, battle, subscribe)
  const first = scene ?? '1.1'
  battle.start(first, { scene: first, buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0 })
  loop(dt => {
    battle.update(dt)
    draw(dt)
  })
}

void boot()
