import type { GameEvent } from '../../core/types'
import type { BattleController } from '../battle'
import { PURSUIT_WAVES } from '../balance'

export function mountCaravanPanel(root: HTMLElement, battle: BattleController,
  subscribe: (listener: (event: GameEvent) => void) => void,
  reset: () => void, focus: (x: number, z: number) => void) {
  const panel = document.createElement('aside')
  panel.id = 'caravan'
  panel.hidden = true
  panel.innerHTML = `
    <style>
      #caravan{position:fixed;top:16px;left:50%;transform:translateX(-50%);text-align:center;
        padding:10px 22px;background:#101b22ed;border:1px solid #bc955a;color:#fff3d6;
        box-shadow:0 5px 18px #080e152b;pointer-events:none;min-width:340px;max-width:min(92vw,580px);z-index:2}
      #caravan[hidden]{display:none}
      #caravan strong{display:block;color:#ffd481;font:600 13px system-ui;letter-spacing:.08em}
      #caravan p{font:18px Georgia,serif;margin:4px 0 2px}
      #caravan span{display:block;color:#e2d8c3;font:13px system-ui}
      #caravan small{display:block;margin-top:4px;color:#b8b2a2;font:11px system-ui;letter-spacing:.03em}
      #caravan button{display:block;margin:10px auto 0;pointer-events:auto;color:#ffda79;border:1px solid #c39951}
      #caravan button[hidden]{display:none}
    </style>
    <strong></strong><p lang="kk"></p><span lang="ru"></span>
    <small>Бұл шайқас — көркем қиял. / Эта битва — художественный вымысел.</small>
    <button hidden></button>`
  root.append(panel)
  const heading = panel.querySelector('strong')!
  const goal = panel.querySelector('p')!
  const sub = panel.querySelector('span')!
  const action = panel.querySelector('button')!
  let lastHeading = ''

  function show(title: string, kk: string, ru: string) {
    heading.textContent = title
    goal.textContent = kk
    sub.textContent = ru
  }

  function focusCaravan() {
    const moving = battle.carts().filter(c => c.status === 'moving')
    if (!moving.length) return
    const x = moving.reduce((sum, c) => sum + c.x, 0) / moving.length
    focus(x, 0)
    action.blur()
  }

  subscribe(event => {
    if (event.type !== 'sceneStart') return
    panel.hidden = event.scene !== '1.2'
    if (event.scene !== '1.2') return
    lastHeading = ''
    action.hidden = false
    action.disabled = false
    action.textContent = 'Керуенге · К каравану'
    action.onclick = focusCaravan
    reset()
  })

  return () => {
    const state = battle.caravan()
    if (!state) return
    const title = '1.2  ·  ҰЛЫ КӨШ　·　ПОГОНЯ ' + state.wave + ' / ' + PURSUIT_WAVES.length +
      '　·　ПОВОЗКИ ' + state.remaining + ' / 3' + (state.retries ? '　·　+20% HP' : '')
    if (lastHeading !== title) {
      lastHeading = title
      show(title, 'Ұлы көш. Халықты Жетісуға аман жеткізіңіз.',
        'Великое кочевье. Доведите народ до Жетісу.')
    }
    action.disabled = state.remaining === 0
  }
}
