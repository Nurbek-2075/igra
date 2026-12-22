import type { GameEvent, Knowledge } from '../../core/types'
import type { BattleController } from '../battle'
import { PURSUIT_WAVES } from '../balance'

const MASTER_LABEL: Record<Knowledge, string> = {
  kui: 'Күйші · Күй',
  shezhire: 'Ақсақал · Шежіре',
  craft: 'Ұста · Қолөнер',
}

const KNOWLEDGE_NAME: Record<Knowledge, string> = {
  kui: 'Күй',
  shezhire: 'Шежіре',
  craft: 'Ремесло',
}

const LOST_TEXT: Record<Knowledge, string> = {
  kui: 'Күй ұмытылды · Кюй забыт',
  shezhire: 'Шежіре үзілді · Шежіре прервано',
  craft: 'Қолөнер ұмытылды · Ремесло забыто',
}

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
      #caravan .carts{display:flex;justify-content:center;gap:8px;margin-top:8px;flex-wrap:wrap}
      #caravan .cart{padding:3px 9px;border:1px solid #bc955a66;background:#17252d;font:12px system-ui;color:#f7ecd2}
      #caravan .cart.saved{border-color:#78d29c;color:#a8f0c3}
      #caravan .cart.lost{border-color:#d86a5e;color:#ffb4a8;text-decoration:line-through}
      #caravan .alert{margin-top:8px;padding:5px 10px;border:1px solid #d86a5e;background:#3a191a;
        color:#ffd4cc;font:600 13px system-ui}
      #caravan .alert[hidden]{display:none}
      #caravan button{display:block;margin:10px auto 0;pointer-events:auto;color:#ffda79;border:1px solid #c39951}
      #caravan button[hidden]{display:none}
      #caravan.result{top:50%;transform:translate(-50%,-50%);padding:26px 40px;pointer-events:auto}
    </style>
    <strong></strong><p lang="kk"></p><span lang="ru"></span>
    <div class="carts"></div>
    <div class="alert" hidden></div>
    <small>Бұл шайқас — көркем қиял. / Эта битва — художественный вымысел.</small>
    <button hidden></button>`
  root.append(panel)
  const heading = panel.querySelector('strong')!
  const goal = panel.querySelector('p')!
  const sub = panel.querySelector('span')!
  const cartsEl = panel.querySelector('.carts')!
  const alertEl = panel.querySelector<HTMLElement>('.alert')!
  const action = panel.querySelector('button')!
  let lastHeading = '', lastCarts = '', ended = false, alertUntil = 0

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

  function renderCarts() {
    const carts = battle.carts()
    const key = carts.map(c => c.id + ':' + c.status + ':' + Math.ceil(c.health)).join('|')
    if (key === lastCarts) return
    lastCarts = key
    cartsEl.replaceChildren(...carts.map(c => {
      const chip = document.createElement('div')
      chip.className = 'cart ' + c.status
      const status = c.status === 'saved' ? 'Аман' : c.status === 'lost' ? 'Жоғалды' : Math.ceil(c.health) + ' HP'
      chip.textContent = MASTER_LABEL[c.carries] + ' · ' + status
      return chip
    }))
  }

  subscribe(event => {
    if (event.type === 'cartLost') {
      const cart = battle.carts().find(c => c.id === event.cartId)
      if (!cart) return
      alertEl.textContent = LOST_TEXT[cart.carries]
      alertEl.hidden = false
      alertUntil = performance.now() + 6000
      renderCarts()
      return
    }
    if (!('scene' in event)) return
    if (event.type === 'sceneStart') panel.hidden = event.scene !== '1.2'
    if (event.scene !== '1.2') return
    ended = event.type !== 'sceneStart'
    panel.classList.toggle('result', ended)
    lastHeading = ''
    lastCarts = ''
    if (event.type === 'sceneStart') {
      alertEl.hidden = true
      alertUntil = 0
      action.hidden = false
      action.disabled = false
      action.textContent = 'Керуенге · К каравану'
      action.onclick = focusCaravan
      reset()
      return
    }
    if (event.type === 'defeat') {
      show('1.2  ·  ҰЛЫ КӨШ', 'Шайқас әлі біткен жоқ. Қайта бастаңыз.',
        'Битва ещё не окончена. Начните снова. При повторе у отрядов на 20% больше здоровья.')
      action.hidden = false
      action.disabled = false
      action.textContent = 'Қайта бастау · Повторить'
      action.onclick = () => battle.retry()
    } else {
      const saved = battle.caravan()?.saved ?? []
      const names = saved.map(k => KNOWLEDGE_NAME[k]).join(', ')
      show('1.2  ·  ЖЕТІСУ', 'Керуен жетті!',
        'Сохранено знаний: ' + saved.length + ' / 3' + (names ? ' — ' + names : ''))
      action.hidden = true
    }
    renderCarts()
  })

  return () => {
    const state = battle.caravan()
    if (!state || ended) return
    if (alertUntil && performance.now() > alertUntil) {
      alertEl.hidden = true
      alertUntil = 0
    }
    renderCarts()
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
