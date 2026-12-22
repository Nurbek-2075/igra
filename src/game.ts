/**
 * Сборка трёх частей: мир (Участник 1), бой (Участник 2), сюжет, экраны и звук (Участник 3).
 * Flow решает, где игрок. Здесь по его фазе ставим камеру, войско и поле боя.
 */
import './ui/theme.css'
import './game.css'
import type { GameEvent, SceneId, SquadKind, SquadState } from './core/types'
import { emit, on } from './core/events'
import { loop } from './core/loop'
import { sfx } from './audio/audio'
import { music } from './audio/music'
import { voices } from './audio/voices'
import { createBattle } from './battle/battle'
import { createField } from './battle/battlefield'
import { createPrologue } from './prologue/prologue'
import { Flow, savedFromCarts } from './story/flow'
import { safeStore } from './story/progress'
import { FLOW } from './story/texts'
import { ownSquads } from './ui/hud'
import { initLang, onLangChange, t } from './ui/i18n'
import { isMuted } from './ui/menu'
import { Screens } from './ui/screens'
import type { Steppe } from './ui/steppe'
import { CAMP } from './world/height'
import { createWorld } from './world/world'

const FIGHTS: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4']
/** Сцены, где бой сам доходит до победы и поражения. В остальных пока остаются временные кнопки. */
const FINISHED: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4']
const ROLE_PRIORITY: Record<SquadKind, number> = { batyr: 3, spear: 2, archer: 1 }

function pickLeadSelectedRole(units: readonly SquadState[], isSelected: (id: number) => boolean): SquadKind | null {
  let best: SquadKind | null = null
  for (const u of units) {
    if (u.side !== 'khanate' || u.mode === 'dead' || !isSelected(u.id)) continue
    if (!best || ROLE_PRIORITY[u.kind] > ROLE_PRIORITY[best]) best = u.kind
  }
  return best
}

export function startGame(app: HTMLElement, canvas: HTMLCanvasElement, first: SceneId | null,
  subscribe: (listener: (event: GameEvent) => void) => void) {
  initLang()
  // Раньше мира и приказов: клавиша, закрывшая вступление, не должна заодно поставить паузу.
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (prologue.playing) {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) prologue.skip()
      return
    }
    if (e.code === 'KeyN') {
      if (!e.repeat) flow.skip()
    } else if (flow.phase === 'intro' && e.code !== 'Tab') {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) screens.skipIntro()
    } else if (app.classList.contains('flying') && !e.repeat) {
      // Любая клавиша пропускает пролёт и больше ничего не делает.
      e.preventDefault()
      e.stopImmediatePropagation()
      world.skipFlight()
    } else if (flow.phase === 'play' && FIGHTS.includes(flow.scene) && !e.repeat && !e.isComposing) {
      const inEditable = e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input,textarea,select,button,[role="button"]'))
      if (!inEditable && e.code === 'KeyA') {
        const hasAlive = battle.squads().some(u => u.side === 'khanate' && u.mode !== 'dead')
        if (hasAlive) {
          queueMicrotask(() => {
            voices.speak('khan', 'all')
            screens.hud?.syncSelection()
          })
        }
      } else if (!inEditable && /^Digit[1-8]$/.test(e.code)) {
        const target = ownSquads(battle.squads())[Number(e.code.slice(-1)) - 1]
        if (target && target.mode !== 'dead') {
          queueMicrotask(() => {
            if (battle.isSelected(target.id)) {
              voices.speak(target.kind, 'select')
              screens.hud?.syncSelection()
            }
          })
        }
      }
    }
  }, { capture: true })

  canvas.className = 'field'
  const ui = document.createElement('div')
  ui.className = 'layer ui-root'
  const skipHint = document.createElement('div')
  skipHint.className = 'skip-hint'
  skipHint.textContent = t(FLOW.skipHint)
  app.replaceChildren(canvas, ui, skipHint)

  const world = createWorld(canvas)
  subscribe(event => world.handleEvent(event))
  // О начале сцены сообщает Flow, второе такое же событие от боя не нужно.
  const battle = createBattle(event => { if (event.type !== 'sceneStart') emit(event) })
  const field = createField(app, canvas, battle, world, subscribe)

  const screens = new Screens({
    root: ui,
    // За экранами в бою настоящая степь, рисованная не включается.
    hasWorld: true,
    steppe: { start() {} } as unknown as Steppe,
    makeBattle: () => battle,
    get stubButtons() { return !FINISHED.includes(flow.scene) },
    showBuilding: building => world.showBuilding(building),
    toScreen: (x, z) => world.toScreen(x, z),
    onMenu: () => { voices.stop() },
    onZoomIn: () => field.zoomIn(),
    onZoomOut: () => field.zoomOut(),
    onResetCamera: () => field.resetView(),
  })
  const flow: Flow = new Flow(screens, safeStore(() => window.localStorage), safeStore(() => window.sessionStorage))
  screens.flow = flow

  // Новая игра начинается с пролога. «Жалғастыру» и ссылка `?scene=` идут сразу в сцену.
  const prologue = createPrologue(app)
  const startNew = flow.startNew.bind(flow)
  flow.startNew = () => {
    if (prologue.playing) return
    voices.stop()
    music.setMuted(true)
    sfx.setMuted(true)
    voices.setMuted(true)
    void prologue.play(isMuted()).then(() => {
      const muted = isMuted()
      music.setMuted(muted)
      sfx.setMuted(muted)
      voices.setMuted(muted)
      startNew()
    })
  }

  onLangChange(lang => {
    skipHint.textContent = t(FLOW.skipHint)
    if (lang !== 'kk') voices.stop()
    screens.refreshLanguage()
  })

  on('sceneStart', e => music.play(e.scene))
  on('ability', e => {
    if (e.name === 'kui') music.kuiPhrase()
    voices.speak('khan', e.name)
  })
  on('charge', e => {
    if (e.squadId > 0) {
      const sq = battle.squads().find(u => u.id === e.squadId)
      if (sq && sq.side === 'khanate') voices.speak(sq.kind, 'attack')
    }
  })
  on('victory', e => {
    if (e.scene !== flow.scene) return
    voices.speak('khan', 'victory')
    const carts = battle.carts()
    if (e.scene === '1.2' && carts.length) flow.victory({ saved: savedFromCarts(carts) })
    else if (e.scene === '2.2') flow.victory({ skirmishesWon: battle.skirmish()?.won ?? 2 })
    else flow.victory({})
  })
  on('defeat', e => {
    if (e.scene !== flow.scene) return
    voices.speak('khan', 'defeat')
    flow.defeat()
  })

  // Браузер разрешает звук только после первого действия игрока.
  music.setMuted(isMuted())
  sfx.setMuted(isMuted())
  voices.setMuted(isMuted())
  voices.setDuckHandler(active => {
    music.setDucking(active)
    sfx.setDucking(active)
  })
  const unlock = new AbortController()
  for (const type of ['pointerdown', 'keydown']) {
    window.addEventListener(type, () => {
      unlock.abort()
      music.init()
      sfx.init()
      voices.init()
    }, { capture: true, signal: unlock.signal })
  }

  flow.boot(first)

  let shown = ''
  let picked = ''
  let hud = screens.hud
  let clock = 0
  let lastOrderUntil: number | null = null
  let retreatSpoken = false
  let bannerShownFor = ''

  /** Один раз при смене экрана: настроение, ставка, войско, камера. */
  function arrange() {
    const { phase, scene, progress } = flow
    const key = `${phase} ${scene} ${progress.retries}`
    if (key === shown) return
    shown = key
    const fight = FIGHTS.includes(scene)
    if (phase !== 'play') field.end()
    lastOrderUntil = null
    retreatSpoken = false
    if (phase === 'menu') {
      bannerShownFor = ''
      voices.stop()
      world.setMood(2)
      world.setBuildings([])
      world.skipFlight()
    } else if (phase === 'intro') {
      world.setMood(scene.startsWith('1.') ? 1 : 2)
      // 2.1 всегда начинается с пустой ставки, даже если победа уже сохранила постройки.
      world.setBuildings(scene === '2.1' ? [] : progress.buildings)
      world.setMasters(progress.saved)
      // Войска уже стоят на поле, пока камера летит над ним. Время боя ещё не идёт.
      if (fight) battle.start(scene, progress)
      // Пока открыто вступление, камера ждёт в начале пролёта.
      void world.flyCamera(scene)
      world.holdFlight(true)
    } else if (phase === 'play' || phase === 'finale') {
      // При повторе боя пролёт уже видели.
      if (progress.retries) world.skipFlight()
      else world.holdFlight(false)
      if (fight) field.begin(scene)
    }
  }

  /** Панель и поле видят одно и то же: выбор с карты и клавиш, пауза пробелом. */
  function syncHud() {
    if (hud !== screens.hud) picked = ''
    hud = screens.hud
    if (!hud) return
    if (hud.paused !== battle.isPaused()) {
      const paused = battle.isPaused()
      hud.setPaused(paused)
      sfx.setPaused(paused)
      music.setPaused(paused)
      voices.setPaused(paused)
    }
    const ids = ownSquads(battle.squads()).filter(u => battle.isSelected(u.id)).map(u => u.id)
    if (ids.join() === picked) return
    picked = ids.join()
    hud.syncSelection()
  }

  loop(elapsed => {
    const dt = Math.min(elapsed, 0.25)
    clock += dt
    // Под роликом мира не видно: видеокарта свободна для него.
    if (prologue.playing) return
    arrange()
    // Во время пролёта панелей нет и время боя стоит.
    const flying = world.flying && (flow.phase === 'play' || flow.phase === 'finale')
    app.classList.toggle('flying', flying)
    if (!flying) {
      field.update(dt)
      screens.battle?.update(dt)
      arrange()
      if (flow.phase === 'play' && FIGHTS.includes(flow.scene)) {
        const bKey = `${flow.scene}:${flow.progress.retries}`
        if (bannerShownFor !== bKey && screens.hud) {
          bannerShownFor = bKey
          screens.hud.showBanner()
          emit({ type: 'charge', squadId: 0 })
        }
        const mark = field.mark()
        if (mark) {
          if (mark.until !== lastOrderUntil) {
            lastOrderUntil = mark.until
            const role = pickLeadSelectedRole(battle.squads(), id => battle.isSelected(id))
            if (role) voices.speak(role, mark.attack ? 'attack' : 'move')
          }
        } else {
          lastOrderUntil = null
        }
        const retreat = Boolean(battle.defense()?.retreat)
        if (retreat && !retreatSpoken) {
          retreatSpoken = true
          voices.speak('khan', 'retreat')
        } else if (!retreat) {
          retreatSpoken = false
        }
      }
    }
    syncHud()
    screens.hud?.update(flying ? 0 : dt)
    screens.update(flying ? 0 : dt)
    // В главном меню показывается полноэкранный арт — 3D-рендер ставим на паузу.
    if (flow.phase === 'menu') return
    const fight = FIGHTS.includes(flow.scene)
    world.sync(fight ? battle.squads() : [], fight ? battle.carts() : [])
    if (flow.phase === 'finale') world.setCamera({ x: CAMP.x, z: CAMP.z + 4, distance: 56, yaw: 0.15 + Math.sin(clock * 0.05) * 0.4 })
    world.update(screens.hud && battle.isPaused() ? 0 : dt)
  })
}
