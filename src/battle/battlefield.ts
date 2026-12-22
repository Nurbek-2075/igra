import { DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three'
import type { GameEvent, SceneId, WorldApi } from '../core/types'
import { MIN_DISTANCE, MAX_DISTANCE, type World } from '../world/world'
import { START_VIEW } from '../world/cameraPaths'
import type { BattleController } from './battle'
import { bindControls } from './orders'
import { createKhanBanner } from '../models/banners'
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
 * Поле боя на карте: камера, приказы, круги под отрядами, знамя отхода.
 * Карточки, пауза, таймер и итоги рисует интерфейс Участника 3 (src/ui).
 */
export function createField(root: HTMLElement, canvas: HTMLCanvasElement, battle: BattleController, world: World) {
  const rings = Array.from({ length: 8 }, () => groundRing(world))
  const marker = groundRing(world)
  const rally = groundRing(world)
  const banner = createKhanBanner('#12789a', '#ffda73')
  banner.position.set(BANNER.x, world.heightAt(BANNER.x, BANNER.z), BANNER.z)
  banner.scale.setScalar(1.45)
  banner.visible = false
  world.scene.add(banner)
  battle.setVisibility((x, z) => world.toScreen(x, z).visible)

  let controls: ReturnType<typeof bindControls> | null = null
  // Панелям боя сообщаем только о начале: потери, победу и поражение показывает интерфейс.
  const panels: ((event: GameEvent) => void)[] = []
  const listen = (listener: (event: GameEvent) => void) => { panels.push(listener) }
  const defense = mountDefensePanel(root, battle, listen, () => controls?.reset())
  const caravan = mountCaravanPanel(root, battle, listen, () => controls?.reset(), (x, z) => controls?.focus(x, z))
  const panel = root.querySelector<HTMLElement>('#defense')!
  const caravanPanel = root.querySelector<HTMLElement>('#caravan')!
  panel.hidden = true

  function end() {
    controls?.dispose()
    controls = null
    for (const ring of [...rings, marker, rally]) ring.hide()
    banner.visible = false
    panel.hidden = caravanPanel.hidden = true
  }

  return {
    /** Бой начался или начался заново. Вызывать после battle.start. */
    begin(scene: SceneId) {
      end()
      const start = START_VIEW[scene]
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      controls = bindControls(canvas, battle, world, {
        start: { ...start, distance: Math.min(MAX_DISTANCE, Math.max(start.distance, 144 / aspect)) },
        min: MIN_DISTANCE, max: MAX_DISTANCE,
      })
      for (const tell of panels) tell({ type: 'sceneStart', scene })
      // Приказ отходить появится через 90 секунд.
      panel.hidden = true
      if (battle.caravan()) rally.place(CARAVAN_END, 0, 10)
    },
    /** Игрок ушёл с поля: приказы больше не принимаются. */
    end,
    update(dt: number) {
      if (!controls) return
      defense()
      caravan()
      if (!banner.visible && battle.defense()?.retreat) {
        banner.visible = true
        panel.hidden = false
        rally.place(BANNER.x, BANNER.z, BANNER.radius)
        controls.focus(BANNER.x, BANNER.z / 2)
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
    },
  }
}
