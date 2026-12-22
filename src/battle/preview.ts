import type { GameEvent } from '../core/types'
import type { createBattle } from './battle'

// Временный стенд без зависимостей от мира и сюжетного интерфейса.
export function mountPreview(
  root: HTMLElement,
  battle: ReturnType<typeof createBattle>,
  subscribe: (listener: (event: GameEvent) => void) => void,
) {
  root.innerHTML = `
    <style>
      body{margin:0;background:#101c23;color:#f3e8cf;font:16px system-ui}
      #app{width:min(90vw,110vh,1040px);margin:6vh auto}
      header,footer{display:flex;justify-content:space-between;align-items:center;gap:1em}
      small,output{color:#efc87f;letter-spacing:.12em}
      h1{font:normal clamp(24px,4vw,46px) Georgia;margin:.3em 0}
      section{position:relative;aspect-ratio:1.9;border:1px solid #897a59;margin:20px 0;cursor:crosshair;
        background:linear-gradient(#d6caa510 1px,transparent 1px),linear-gradient(90deg,#d6caa510 1px,transparent 1px),
        radial-gradient(ellipse at center,#314847,#182b33);background-size:5% 10%,5% 10%,100% 100%}
      section div{position:absolute;transform:translate(-50%,-50%);text-align:center;
        font-weight:600;font-size:clamp(11px,1.4vw,16px);pointer-events:none;white-space:nowrap}
      b{display:block;width:32px;aspect-ratio:1;line-height:32px;margin:0 auto 5px;
        background:#18627b;border:2px solid #8ddef9;border-radius:50%}
      [data-enemy=true] b{background:#833a40;border-color:#eb9c91}
      [aria-pressed=true] b{outline:2px solid #ffd270;outline-offset:3px}
      [data-enemy=false]{pointer-events:auto;cursor:pointer}
      footer{font-size:14px;color:#ccd5d4}
    </style>
    <header><div><small>1465　 /　 Б2</small><h1>Қазақ хандығы</h1></div><output></output></header>
    <section></section>
    <footer><span>Выберите голубой отряд и щёлкните по полю</span><span>V победа　 L поражение　 F5 заново</span></footer>`
  const field = root.querySelector('section')!
  const status = root.querySelector('output')!
  const labels = { archer: 'Садақшылар', spear: 'Найзагерлер', batyr: 'Батырлар' }
  let selected = 0
  const modes = { idle: 'Строй', fight: 'Бой', move: 'Марш', flee: 'Бегство', dead: 'Разбит' }
  subscribe(event => {
    if (!('scene' in event)) return
    const titles = { sceneStart: 'Сцена', victory: 'Победа', defeat: 'Поражение' }
    status.textContent = titles[event.type] + ' · ' + event.scene
    if (event.type !== 'sceneStart') return
    selected = 0
    field.replaceChildren(...battle.squads().map(unit => {
      const marker = document.createElement('div')
      marker.dataset.enemy = String(unit.side === 'enemy')
      marker.innerHTML = '<b>' + unit.id + '</b><span></span><br><small></small>'
      marker.onclick = () => {
        selected = unit.id
        battle.select([selected])
      }
      return marker
    }))
  })
  let width = 140, depth = 80
  field.onclick = event => {
    if (event.target !== field) return
    battle.moveTo({
      x: (event.offsetX / field.clientWidth - 0.5) * width,
      z: (event.offsetY / field.clientHeight - 0.5) * depth,
    })
  }
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.code === 'KeyV') battle.finish('victory')
    if (event.code === 'KeyL') battle.finish('defeat')
  })
  return () => {
    const units = battle.squads()
    width = Math.max(140, ...units.map(u => Math.abs(u.x) * 2.6))
    depth = Math.max(80, ...units.map(u => Math.abs(u.z) * 2.6))
    units.forEach((unit, i) => {
      const marker = field.children[i] as HTMLElement
      marker.style.left = (50 + unit.x / width * 100) + '%'
      marker.style.top = (50 + unit.z / depth * 100) + '%'
      marker.ariaPressed = String(selected === unit.id)
      const label = labels[unit.kind] + ' · ' + unit.alive
      const detail = modes[unit.mode] + ' · Дух ' + Math.round(unit.morale)
      if (marker.children[1].textContent !== label) marker.children[1].textContent = label
      if (marker.lastElementChild!.textContent !== detail) marker.lastElementChild!.textContent = detail
    })
  }
}
