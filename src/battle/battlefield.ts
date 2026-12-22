import { DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three'
import type { CameraView, GameEvent, SceneId, WorldApi } from '../core/types'
import { MIN_DISTANCE, MAX_DISTANCE, type World } from '../world/world'
import { START_VIEW } from '../world/cameraPaths'
import type { BattleController } from './battle'
import { bindControls } from './orders'
import { createKhanBanner } from '../models/banners'
import { createBattleFx } from '../fx/battle'
import { BANNER, CARAVAN_END } from './balance'
import { mountDefensePanel } from './scenes/defensePanel'
import { mountCaravanPanel } from './scenes/caravanPanel'

// Кольцо повторяет рельеф по обеим кромкам, в том числе на склоне.
function groundRing(world: WorldApi) {
  const geometry = new RingGeometry(0.92, 1, 64)
  const vertices = geometry.getAttribute('position')
  const base = vertices.array.slice()
  const mesh = new Mesh(geometry, new MeshBasicMaterial({
    color: 0xffd86a, side: DoubleSide, toneMapped: false, depthWrite: false,
  }))
  mesh.visible = false
  mesh.frustumCulled = false
  world.scene.add(mesh)
  let lastX = NaN, lastZ = NaN, lastRadius = NaN
  return {
    hide() { mesh.visible = false },
    place(x: number, z: number, radius: number, attack = false) {
      mesh.visible = true
      mesh.material.color.setHex(attack ? 0xff6848 : 0xffd86a)
      if (x === lastX && z === lastZ && radius === lastRadius) return
      lastX = x
      lastZ = z
      lastRadius = radius
      for (let i = 0; i < vertices.count; i++) {
        const px = x + radius * base[i * 3], pz = z + radius * base[i * 3 + 1]
        vertices.setXYZ(i, px, world.heightAt(px, pz) + 0.19, pz)
      }
      vertices.needsUpdate = true
    },
  }
}

/**
 * Поле боя на карте: камера, приказы, круги под отрядами, знамя отхода и цель каравана.
 * Карточки, пауза, таймер, метки повозок и итоги рисует интерфейс Участника 3 (src/ui).
 */
export function createField(root: HTMLElement, canvas: HTMLCanvasElement, battle: BattleController, world: World,
  subscribe?: (listener: (event: GameEvent) => void) => void) {
  const rings = Array.from({ length: 8 }, () => groundRing(world))
  const marker = groundRing(world)
  const rally = groundRing(world)
  const banner = createKhanBanner('#12789a', '#ffda73')
  banner.position.set(BANNER.x, world.heightAt(BANNER.x, BANNER.z), BANNER.z)
  banner.scale.setScalar(1.45)
  banner.visible = false
  world.scene.add(banner)
  const fx = createBattleFx(world, () => battle.squads())
  subscribe?.(fx.handleEvent)
  battle.setVisibility((x, z) => world.toScreen(x, z).visible)

  let controls: ReturnType<typeof bindControls> | null = null
  let pendingGlide: { target: Partial<CameraView>; durationSec: number } | null = null
  let activeScene: SceneId = '1.1'
  const startView = (scene: SceneId) => {
    const start = START_VIEW[scene]
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    return { ...start, distance: Math.min(MAX_DISTANCE, Math.max(start.distance, 144 / aspect)) }
  }
  // Панели 1.1 нужны только начала боя: победу и поражение показывает интерфейс.
  const panels: ((event: GameEvent) => void)[] = []
  const listen = (listener: (event: GameEvent) => void) => { panels.push(listener) }
  const defense = mountDefensePanel(root, battle, listen, () => controls?.reset())
  // В 1.2 от панели остаются счёт погонь и кнопка «К каравану», остальное скрыто в src/game.css.
  const caravan = mountCaravanPanel(root, battle, listen, () => controls?.reset(), (x, z) => controls?.focus(x, z))
  const caravanPanel = root.querySelector<HTMLElement>('#caravan')!
  const panel = root.querySelector<HTMLElement>('#defense')!
  panel.hidden = true
  const pauseHint = document.createElement('aside')
  pauseHint.id = 'battle-pause-hint'
  pauseHint.hidden = true
  pauseHint.style.cssText =
    'position:fixed;top:132px;left:50%;transform:translateX(-50%);padding:7px 16px;' +
    'background:rgba(14,12,10,.86);border:1px solid #bc955a;color:#ffda79;' +
    'box-shadow:0 5px 18px #080e152b;font:600 13px "Khan Sans",system-ui;' +
    'letter-spacing:.04em;white-space:nowrap;text-align:center;pointer-events:none;z-index:6'
  pauseHint.textContent = 'Үзіліс · Снимите паузу (Пробел)'

  root.append(pauseHint)
  let unsubPause: (() => void) | null = null
  let hintUntil = 0

  function end(keepPendingGlide = false) {
    unsubPause?.()
    unsubPause = null
    pauseHint.hidden = true
    hintUntil = 0
    controls?.dispose()
    controls = null
    if (!keepPendingGlide) pendingGlide = null
    for (const ring of [...rings, marker, rally]) ring.hide()
    banner.visible = false
    panel.hidden = caravanPanel.hidden = true
    fx.clear()
  }

  return {
    /** Бой начался или начался заново. Вызывать после battle.start. */
    begin(scene: SceneId) {
      end(true)
      activeScene = scene
      controls = bindControls(canvas, battle, world, {
        start: startView(scene),
        min: MIN_DISTANCE, max: MAX_DISTANCE,
      })
      unsubPause = battle.onPausedAction(() => {
        pauseHint.hidden = false
        hintUntil = performance.now() + 1600
      })
      for (const tell of panels) tell({ type: 'sceneStart', scene })
      // Приказ отходить появится через 90 секунд.
      panel.hidden = true
      if (pendingGlide) {
        controls.glideTo(pendingGlide.target, pendingGlide.durationSec)
        pendingGlide = null
      }
    },
    /** Игрок ушёл с поля: приказы больше не принимаются. */
    end,
    /** Приблизить / отдалить / сбросить камеру с кнопок интерфейса. */
    zoomIn: () => controls?.zoomIn(),
    zoomOut: () => controls?.zoomOut(),
    resetView: () => controls?.reset(startView(activeScene)),
    focus: (x: number, z: number) => controls?.focus(x, z),
    glideTo: (target: Partial<CameraView>, durationSec = 1.4) => {
      if (controls) controls.glideTo(target, durationSec)
      else pendingGlide = { target, durationSec }
    },
    get isGliding() { return controls?.isGliding ?? false },
    /** Текущая метка приказа (для озвучки движения и атаки). */
    mark: () => controls?.mark() ?? null,
    update(dt: number) {
      if (!controls) return
      if (hintUntil && (!battle.isPaused() || performance.now() >= hintUntil)) {
        pauseHint.hidden = true
        hintUntil = 0
      }
      defense()
      caravan()
      if (battle.defense()?.retreat) {
        if (!banner.visible) {
          banner.visible = true
          panel.hidden = false
          rally.place(BANNER.x, BANNER.z, BANNER.radius)
          controls.focus(BANNER.x, BANNER.z / 2)
        }
      } else if (battle.caravan()) {
        banner.visible = false
        rally.place(CARAVAN_END, 0, 10)
      } else {
        banner.visible = false
        rally.hide()
      }
      controls.update(dt)
      const chosen = battle.squads().filter(u => battle.isSelected(u.id))
      rings.forEach((ring, i) => {
        const u = chosen[i]
        if (!u) return ring.hide()
        const centre = world.squadCentre(u.id) ?? u
        ring.place(centre.x, centre.z, u.kind === 'spear' ? 5 : 7.5)
      })
      const mark = controls.mark()
      if (mark) marker.place(mark.x, mark.z, mark.attack ? 6 : 2, mark.attack)
      else marker.hide()
      fx.update(battle.isPaused() ? 0 : dt)
    },
  }
}
