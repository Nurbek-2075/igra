import type { GameEvent } from '../../core/types'
import type { BattleController } from '../battle'
import { BANNER, REINFORCEMENTS } from '../balance'

// Временный сигнал до подключения звука участника 3. Аудио доступно после первого жеста.
function prepareHorn() {
  let audio: AudioContext | undefined
  function unlock() {
    if (!window.AudioContext) return
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
  }
  window.addEventListener('pointerdown', unlock)
  window.addEventListener('keydown', unlock)
  return () => {
    try {
      if (localStorage.getItem('kh1465.muted') === '1') return
    } catch { /* без доступа к хранилищу */ }
    if (!audio || audio.state !== 'running') return
    const t = audio.currentTime
    const volume = audio.createGain()
    volume.gain.setValueAtTime(0, t)
    volume.gain.linearRampToValueAtTime(0.12, t + 0.1)
    volume.gain.exponentialRampToValueAtTime(0.001, t + 2.3)
    volume.connect(audio.destination)
    const horn = audio.createOscillator()
    horn.type = 'triangle'
    horn.frequency.setValueAtTime(142, t)
    horn.frequency.linearRampToValueAtTime(147, t + 0.12)
    horn.frequency.setValueAtTime(147, t + 0.55)
    horn.frequency.linearRampToValueAtTime(220, t + 0.63)
    horn.connect(volume)
    horn.start(t)
    horn.stop(t + 2.4)
  }
}

export function mountDefensePanel(root: HTMLElement, battle: BattleController,
  subscribe: (listener: (event: GameEvent) => void) => void, reset: () => void) {
  const panel = document.createElement('aside')
  panel.id = 'defense'
  panel.innerHTML = `
    <style>
      #defense{position:fixed;top:78px;left:50%;transform:translateX(-50%);text-align:center;
        padding:10px 22px 14px;background:rgba(14,12,10,.86);border:1px solid #bc955a;color:#f3e9d2;
        box-shadow:0 5px 18px #080e152b;pointer-events:none;min-width:300px;z-index:2}
      #defense strong{display:block;color:#d4a94f;font:600 14px 'Khan Sans',system-ui;letter-spacing:.08em}
      #defense p{font:700 19px 'Khan Serif',Georgia,serif;margin:5px 0 2px}
      #defense span{color:#e2d8c3;font:13px 'Khan Sans',system-ui}
      #defense button{display:block;margin:10px auto 0;padding:9px 22px;pointer-events:auto;cursor:pointer;
        color:#ffda79;background:#282014;border:1px solid #c39951;font:16px 'Khan Serif',Georgia,serif}
      #defense button:hover:enabled{border-color:#ffda79;background:#3a2e1b}
      #defense button:disabled{opacity:.55;cursor:default}
      #defense button[hidden]{display:none}
      #defense.result{top:50%;transform:translate(-50%,-50%);padding:26px 40px;pointer-events:auto}
    </style>
    <strong></strong><p lang="kk"></p><span lang="ru"></span><button hidden></button>`
  root.append(panel)
  const heading = panel.querySelector('strong')!
  const goal = panel.querySelector('p')!
  const sub = panel.querySelector('span')!
  const action = panel.querySelector('button')!
  const sound = prepareHorn()
  let last = '', retreat = false, ended = false
  function show(title: string, kk: string, ru: string) {
    heading.textContent = title
    goal.textContent = kk
    sub.textContent = ru
  }
  function orderRetreat() {
    battle.select(battle.squads().filter(u => u.side === 'khanate').map(u => u.id))
    battle.moveTo(BANNER)
    action.blur()
  }
  subscribe(event => {
    if (!('scene' in event)) return
    if (event.type === 'sceneStart') panel.hidden = event.scene !== '1.1'
    if (event.scene !== '1.1') return
    ended = event.type !== 'sceneStart'
    panel.classList.toggle('result', ended)
    last = ''
    retreat = false
    action.hidden = true
    action.disabled = false
    if (event.type === 'sceneStart') {
      reset()
      return
    }
    if (event.type === 'defeat') {
      show('1457  ·  СЫҒАНАҚ', 'Шайқас әлі біткен жоқ. Қайта бастаңыз.',
        'Битва ещё не окончена. При повторе у отрядов на 20% больше здоровья.')
      action.hidden = false
      action.textContent = 'Қайта бастау · Повторить'
      action.onclick = () => battle.retry()
    } else {
      show('1.1  ·  ЖЕҢІС', 'Халық аман қалды!', 'Оборона завершена. Люди успели уйти.')
    }
  })
  return () => {
    const state = battle.defense()
    if (!state || ended) return
    if (state.retreat) {
      if (!retreat) {
        retreat = true
        sound()
        show('⚑  1457  ·  СЫҒАНАҚ', 'Туға қарай шегініңіз!', 'Отступайте к знамени! Достаточно одного отряда.')
        action.hidden = false
        action.onclick = orderRetreat
      }
      const available = battle.squads().some(u =>
        u.side === 'khanate' && u.mode !== 'dead' && u.mode !== 'flee')
      const label = available ? 'Всем к знамени' : 'Отряды собираются…'
      if (action.textContent !== label) action.textContent = label
      action.disabled = battle.isPaused() || !available
      return
    }
    const seconds = String(state.remaining % 60).padStart(2, '0')
    const title = 'ВОЛНА ' + state.wave + ' / ' + (1 + REINFORCEMENTS.length) +
      '　·　' + Math.floor(state.remaining / 60) + ':' + seconds + (state.retries ? '　·　+20% HP' : '')
    if (last === title) return
    last = title
    show(title, 'Халық кеткенше шепті ұстаңыз!', 'Держите строй, пока народ уходит!')
  }
}
