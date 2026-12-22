import { DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three'
import type { GameEvent, SceneId, WorldApi } from '../core/types'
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

  function end() {
    controls?.dispose()
    controls = null
    for (const ring of [...rings, marker, rally]) ring.hide()
    banner.visible = false
    panel.hidden = caravanPanel.hidden = true
    fx.clear()
  }

  return {
    /** Бой начался или начался заново. Вызывать после battle.start. */
    begin(scene: SceneId) {
      end()
      activeScene = scene
      controls = bindControls(canvas, battle, world, {
        start: startView(scene),
        min: MIN_DISTANCE, max: MAX_DISTANCE,
      })
      for (const tell of panels) tell({ type: 'sceneStart', scene })
      // Приказ отходить появится через 90 секунд.
      panel.hidden = true
    },
    /** Игрок ушёл с поля: приказы больше не принимаются. */
    end,
    /** Приблизить / отдалить / сбросить камеру с кнопок интерфейса. */
    zoomIn: () => controls?.zoomIn(),
    zoomOut: () => controls?.zoomOut(),
    resetView: () => controls?.reset(startView(activeScene)),
    /** Текущая метка приказа (для озвучки движения и атаки). */
    mark: () => controls?.mark() ?? null,
    update(dt: number) {
      if (!controls) return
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
