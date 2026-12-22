import type { CameraView, GameEvent, WorldApi } from '../core/types'
import type { BattleController } from './battle'
import { bindControls } from './orders'
import { BANNER, CARAVAN_END, MAP_HALF_SIZE } from './balance'
import { mountDefensePanel } from './scenes/defensePanel'
import { mountCaravanPanel } from './scenes/caravanPanel'

// Временное поле до подключения М1. Прямое и обратное преобразования используют одну камеру.
export function mountPreview(root: HTMLElement, battle: BattleController,
  subscribe: (listener: (event: GameEvent) => void) => void) {
  root.innerHTML = `
    <style>
      body{margin:0;background:#101c23;color:#f3e8cf;font:16px system-ui}
      #app{width:min(94vw,149vh,1440px);margin:3vh auto;user-select:none}
      header,footer{display:flex;justify-content:space-between;align-items:center;gap:1em}
      small,output{color:#efc87f;letter-spacing:.12em}
      h1{font:normal clamp(24px,4vw,42px) Georgia;margin:.2em 0}
      section{position:relative;height:68vh;border:1px solid #897a59;margin:15px 0;overflow:hidden}
      canvas{width:100%;height:100%;cursor:crosshair;touch-action:none;display:block}
      section div{position:absolute;transform:translate(-50%,-18px);text-align:center;
        font-weight:600;font-size:clamp(11px,1.4vw,15px);pointer-events:none;white-space:nowrap;
        text-shadow:0 1px 4px #101c23}
      b{display:block;width:32px;aspect-ratio:1;line-height:32px;margin:0 auto 6px;
        background:#18627b;border:2px solid #8ddef9;border-radius:50%}
      [data-enemy=true] b{background:#833a40;border-color:#eb9c91}
      [data-enemy=true]{display:flex;flex-direction:column-reverse;transform:translate(-50%,calc(-100% + 18px))}
      [data-enemy=true] b{margin:6px auto 0}
      [data-enemy=true] br,section div[hidden]{display:none}
      [aria-pressed=true] b{outline:2px solid #ffd270;outline-offset:3px}
      button{font:inherit;border:1px solid #897a59;background:#162a34;color:#efc87f;padding:7px 14px;cursor:pointer}
      footer{font-size:14px;color:#ccd5d4;flex-wrap:wrap}
    </style>
    <header><div><small>1465　 /　 Б4</small><h1>Қазақ хандығы</h1></div><output></output>
    <button type="button">Пауза</button></header>
    <section><canvas></canvas></section>
    <footer><span>1–8 отряд · A все · Пробел пауза</span>
    <span>Клик по земле — идти · По врагу — атаковать</span>
    <span>← ↑ ↓ → камера · Q/E поворот · Колесо масштаб</span></footer>`
  const field = root.querySelector('section')!
  const canvas = root.querySelector('canvas')!
  const ctx = canvas.getContext('2d')!
  const status = root.querySelector('output')!
  const pause = root.querySelector('button')!
  pause.onclick = () => { battle.setPaused(!battle.isPaused()); pause.blur() }
  const labels = { archer: 'Садақшылар', spear: 'Найзагерлер', batyr: 'Батырлар' }
  const modes = { idle: 'Строй', fight: 'Бой', move: 'Марш', flee: 'Бегство', dead: 'Разбит' }
  let view: CameraView
  const markers: HTMLElement[] = []
  const world: Pick<WorldApi, 'setCamera' | 'pickGround'> = {
    setCamera(v) { view = { ...v } },
    pickGround(x, y) {
      // В ближнем бою значки раздвинуты. Попадание по значку важнее точки под ним.
      for (let i = markers.length - 1; i >= 0; i--) {
        if (markers[i].hidden) continue
        const badge = markers[i].children[0].getBoundingClientRect()
        if (x >= badge.left && x <= badge.right && y >= badge.top && y <= badge.bottom) {
          const unit = battle.squads()[i]
          return { x: unit.x, z: unit.z }
        }
      }
      const r = canvas.getBoundingClientRect()
      const scale = view.distance / r.height
      const dx = (x - r.left - r.width / 2) * scale
      const dz = (y - r.top - r.height / 2) * scale
      const c = Math.cos(view.yaw), s = Math.sin(view.yaw)
      const p = { x: view.x + dx * c + dz * s, z: view.z + dz * c - dx * s }
      return Math.max(Math.abs(p.x), Math.abs(p.z)) <= MAP_HALF_SIZE ? p : null
    },
  }
  const controls = bindControls(canvas, battle, world)
  const defense = mountDefensePanel(root, battle, subscribe, () => controls.reset())
  const caravan = mountCaravanPanel(root, battle, subscribe, () => controls.reset({ x: -120, z: 0, distance: 120, yaw: 0 }), controls.focus)
  battle.setVisibility((x,z) => {
    const dx = x - view.x, dz = z - view.z
    const c = Math.cos(view.yaw), s = Math.sin(view.yaw)
    return Math.abs(dx*c - dz*s) <= view.distance * canvas.clientWidth / (2*canvas.clientHeight)
      && Math.abs(dx*s + dz*c) <= view.distance / 2
  })
  subscribe(event => {
    if (!('scene' in event)) return
    const titles = { sceneStart: 'Сцена', victory: 'Победа', defeat: 'Поражение' }
    status.textContent = titles[event.type] + ' · ' + event.scene
    if (event.type !== 'sceneStart') return
    markers.splice(0).forEach(el => el.remove())
  })
  if (import.meta.env.DEV) window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'KeyV') battle.finish('victory')
    if (e.code === 'KeyL') battle.finish('defeat')
  })

  return (dt: number) => {
    defense()
    caravan()
    controls.update(dt)
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const pixel = window.devicePixelRatio
    if (canvas.width !== Math.round(w * pixel)) canvas.width = Math.round(w * pixel)
    if (canvas.height !== Math.round(h * pixel)) canvas.height = Math.round(h * pixel)
    ctx.setTransform(pixel, 0, 0, pixel, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.translate(w / 2, h / 2)
    const scale = h / view.distance
    ctx.scale(scale, scale)
    ctx.rotate(view.yaw)
    ctx.translate(-view.x, -view.z)
    const m = MAP_HALF_SIZE
    ctx.fillStyle = '#21383c'
    ctx.fillRect(-m, -m, 2 * m, 2 * m)
    ctx.strokeStyle = '#d6caa51a'
    ctx.lineWidth = 1 / scale
    ctx.beginPath()
    for (let i = -m; i <= m; i += 10) {
      ctx.moveTo(i, -m); ctx.lineTo(i, m)
      ctx.moveTo(-m, i); ctx.lineTo(m, i)
    }
    ctx.stroke()
    if (battle.defense()?.retreat) {
      ctx.beginPath()
      ctx.arc(BANNER.x, BANNER.z, BANNER.radius, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffd270'
      ctx.lineWidth = 3 / scale
      ctx.stroke()
    }
    const carts = battle.carts()
    if (carts.length > 0) {
      ctx.strokeStyle = '#78d29c88'
      ctx.lineWidth = 3 / scale
      ctx.beginPath()
      ctx.moveTo(CARAVAN_END, -40)
      ctx.lineTo(CARAVAN_END, 40)
      ctx.stroke()
      const names = { kui: 'Күй', shezhire: 'Шежіре', craft: 'Қолөнер' }
      ctx.font = `${12 / scale}px system-ui`
      ctx.textAlign = 'center'
      for (const cart of carts) {
        ctx.fillStyle = cart.status === 'lost' ? '#8c3b35' : cart.status === 'saved' ? '#4aa973' : '#d6a456'
        ctx.fillRect(cart.x - 4, cart.z - 2.5, 8, 5)
        ctx.strokeStyle = '#fff3d6'
        ctx.lineWidth = 1 / scale
        ctx.strokeRect(cart.x - 4, cart.z - 2.5, 8, 5)
        ctx.fillStyle = '#fff3d6'
        ctx.fillText(names[cart.carries] + ' ' + Math.ceil(cart.health), cart.x, cart.z - 4.5)
      }
    }
    const mark = controls.mark()
    if (mark) {
      ctx.beginPath()
      ctx.arc(mark.x, mark.z, 25 / scale, 0, Math.PI * 2)
      ctx.strokeStyle = mark.attack ? '#ff9879' : '#ffd270'
      ctx.lineWidth = 3 / scale
      ctx.stroke()
    }
    const matrix = ctx.getTransform()
    const units = battle.squads()
    units.forEach((unit, i) => {
      let marker = markers[i]
      if (!marker) {
        marker = document.createElement('div')
        marker.dataset.enemy = String(unit.side === 'enemy')
        marker.innerHTML = '<b>' + unit.id + '</b><span></span><br><small></small>'
        field.append(marker)
        markers.push(marker)
      }
      const pos = matrix.transformPoint({ x: unit.x, y: unit.z })
      marker.style.left = pos.x / pixel + 'px'
      const close = units.some(other => other.side !== unit.side && other.mode !== 'dead' &&
        Math.hypot(other.x - unit.x, other.z - unit.z) * scale < 42)
      const offset = close ? (unit.side === 'enemy' ? -22 : 22) : 0
      marker.style.top = pos.y / pixel + offset + 'px'
      marker.ariaPressed = String(battle.isSelected(unit.id))
      marker.hidden = unit.mode === 'dead'
      const label = labels[unit.kind] + ' · ' + unit.alive
      const detail = modes[unit.mode] + ' · Дух ' + Math.round(unit.morale)
      if (marker.children[1].textContent !== label) marker.children[1].textContent = label
      if (marker.lastElementChild!.textContent !== detail) marker.lastElementChild!.textContent = detail
    })
    const caption = battle.isPaused() ? 'Продолжить' : 'Пауза'
    if (pause.textContent !== caption) pause.textContent = caption
  }
}
