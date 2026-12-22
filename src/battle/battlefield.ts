import { DoubleSide, Mesh, MeshBasicMaterial, RingGeometry } from 'three'
import type { GameEvent, SceneId, WorldApi } from '../core/types'
import { createWorld, MIN_DISTANCE, MAX_DISTANCE } from '../world/world'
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

export async function mountBattlefield(root: HTMLElement, canvas: HTMLCanvasElement,
  battle: BattleController, scene: SceneId, subscribe: (listener: (event: GameEvent) => void) => void) {
  root.innerHTML = `
    <style>
      body{margin:0;overflow:hidden;background:#141f24;color:#fff2d2;font:14px system-ui}
      canvas{position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:crosshair}
      #app header,#app footer{position:fixed;left:20px;right:20px;display:flex;align-items:center;gap:8px;pointer-events:none}
      #app header{top:18px;justify-content:space-between}
      #app footer{bottom:18px;justify-content:center}
      #app output,#app button{background:#101b22e8;border:1px solid #c39951aa;color:inherit;padding:10px 16px;font:inherit}
      #app button{pointer-events:auto;cursor:pointer}
      #app button:hover,#app button[aria-pressed=true]{border-color:#ffda79;color:#ffda79;background:#282419}
      #app button:disabled{opacity:.55;cursor:default}
    </style>
    <header><output>1465 · Загрузка войска…</output><button disabled>Пауза</button></header>
    <footer></footer>`
  root.prepend(canvas)
  const status = root.querySelector('output')!
  const pause = root.querySelector('button')!
  const bar = root.querySelector('footer')!
  const world = createWorld(canvas)
  world.setMood(scene.startsWith('1.') ? 1 : 2)
  await world.ready
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
  const startView = (id: SceneId) => {
    const base = START_VIEW[id]
    return { ...base, distance: Math.min(MAX_DISTANCE, Math.max(base.distance, 144 / aspect)) }
  }
  const controls = bindControls(canvas, battle, world, {
    start: startView(scene),
    min: MIN_DISTANCE, max: MAX_DISTANCE,
  })
  const rings = Array.from({ length: 8 }, () => groundRing(world))
  const marker = groundRing(world)
  battle.setVisibility((x, z) => world.toScreen(x, z).visible)
  const defense = mountDefensePanel(root, battle, subscribe, () => controls.reset(startView('1.1')))
  const caravan = mountCaravanPanel(root, battle, subscribe, () => controls.reset(startView('1.2')), controls.focus)
  const banner = createKhanBanner('#12789a', '#ffda73')
  const rally = groundRing(world)
  banner.position.set(BANNER.x, world.heightAt(BANNER.x, BANNER.z), BANNER.z)
  banner.scale.setScalar(1.45)
  banner.visible = false
  world.scene.add(banner)
  const buttons = new Map<number, HTMLButtonElement>()
  const titles = { archer: 'Садақшылар', spear: 'Найзагерлер', batyr: 'Батырлар' }
  pause.disabled = false
  pause.onclick = () => { battle.setPaused(!battle.isPaused()); pause.blur() }
  subscribe(event => {
    world.handleEvent(event)
    if (!('scene' in event)) return
    const title = { sceneStart: 'Қазақ хандығы', victory: 'Победа', defeat: 'Поражение' }
    status.textContent = '1465　·　' + title[event.type] + '　/　' + event.scene
    if (event.type === 'sceneStart') {
      world.setMood(event.scene.startsWith('1.') ? 1 : 2)
      controls.reset(startView(event.scene))
      pause.disabled = false
      banner.visible = false
      rally.hide()
      buttons.clear()
      bar.replaceChildren()
    } else {
      pause.disabled = true
    }
  })
  if (import.meta.env.DEV) window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
    if (e.code === 'KeyV') battle.finish('victory')
    if (e.code === 'KeyL') battle.finish('defeat')
  })

  return (dt: number) => {
    defense()
    caravan()
    if (battle.defense()?.retreat) {
      if (!banner.visible) {
        banner.visible = true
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
    const units = battle.squads()
    world.sync(units, battle.carts())
    let count = 0
    for (const u of units) {
      if (u.side !== 'khanate') continue
      let button = buttons.get(u.id)
      if (!button) {
        const card = document.createElement('button')
        card.onclick = () => { battle.select([u.id]); card.blur() }
        button = card
        buttons.set(u.id, button)
        bar.append(button)
      }
      const text = (count + 1) + '　' + titles[u.kind] + ' · ' + u.alive + '　|　Дух ' + Math.round(u.morale)
      if (button.textContent !== text) button.textContent = text
      button.disabled = u.mode === 'dead'
      button.ariaPressed = String(battle.isSelected(u.id))
      const ring = rings[count++]
      if (battle.isSelected(u.id)) {
        const centre = world.squadCentre(u.id) ?? u
        ring.place(centre.x, centre.z, u.kind === 'spear' ? 5 : 7.5)
      } else ring.hide()
    }
    for (let i = count; i < rings.length; i++) rings[i].hide()
    const mark = controls.mark()
    if (mark) marker.place(mark.x, mark.z, mark.attack ? 6 : 2, mark.attack)
    else marker.hide()
    const caption = battle.isPaused() ? 'Продолжить' : 'Пауза'
    if (pause.textContent !== caption) pause.textContent = caption
    world.update(battle.isPaused() ? 0 : dt)
  }
}
