import type { CameraView, WorldApi, SquadState } from '../core/types'
import type { BattleController } from './battle'
import { PICK_RADIUS, MARK_DURATION } from './balance'
import { cameraControls, type CameraSetup } from './camera'

type Point = { x: number; z: number }
type FormationView = { squadCentre?(id: number): Point | null }
export type OrderMark = Point & { attack: boolean; until: number }

export function issueOrder(battle: BattleController, point: Point, view?: FormationView) {
  let nearest: SquadState | undefined
  let best = PICK_RADIUS
  for (const u of battle.squads()) {
    if (u.mode === 'dead') continue
    const centre = view?.squadCentre?.(u.id) ?? u
    const d = Math.hypot(centre.x - point.x, centre.z - point.z)
    if (d <= best) {
      nearest = u
      best = d
    }
  }
  if (nearest?.side === 'khanate') {
    battle.select([nearest.id])
    return 'select'
  }
  if (nearest) return battle.attack(nearest.id) ? 'attack' : null
  return battle.moveTo(point) ? 'move' : null
}

export function selectByKey(battle: BattleController, code: string) {
  const allies = battle.squads().filter(u => u.side === 'khanate')
  if (code === 'KeyA') battle.select(allies.map(u => u.id))
  else {
    const unit = allies[Number(code.slice(-1)) - 1]
    if (unit) battle.select([unit.id])
  }
}

export function bindControls(field: HTMLElement, battle: BattleController,
  world: Pick<WorldApi, 'setCamera' | 'pickGround'> & FormationView, setup?: CameraSetup) {
  const lifecycle = new AbortController()
  const { signal } = lifecycle
  const camera = cameraControls(field, world, signal, setup)
  let mark: OrderMark | null = null
  // Слушаем только поверхность игры. Панели и кнопки находятся над ней.
  field.addEventListener('pointerdown', e => {
    if (e.target !== field || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return
    const point = world.pickGround(e.clientX, e.clientY)
    if (!point) return
    const action = issueOrder(battle, point, world)
    if (action === 'move' || action === 'attack') {
      mark = { ...point, attack: action === 'attack', until: performance.now() + MARK_DURATION }
    }
  }, { signal })
  field.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  window.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
    if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input,textarea,select,button,[role="button"]'))) return
    if (!/^(Digit[1-8]|Key[AEQ]|Space|Arrow(Up|Down|Left|Right)|Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code)) return
    e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Space') battle.setPaused(!battle.isPaused())
    else if (e.code === 'KeyA' || e.code.startsWith('Digit')) selectByKey(battle, e.code)
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') camera.zoomBy(-180)
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') camera.zoomBy(180)
    else camera.press(e.code)
  }, { signal })
  return {
    update: camera.update,
    reset(nextStart?: CameraView) { mark = null; camera.reset(nextStart) },
    focus: camera.focus,
    glideTo: (target: Partial<CameraView>, durationSec = 1.4) => camera.glideTo(target, durationSec),
    get isGliding() { return camera.isGliding },
    zoomIn: () => camera.zoomBy(-180),
    zoomOut: () => camera.zoomBy(180),
    mark: () => mark && mark.until > performance.now() ? mark : null,
    dispose: () => lifecycle.abort(),
  }
}
