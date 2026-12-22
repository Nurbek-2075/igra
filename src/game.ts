/**
 * Сборка трёх частей: мир (Участник 1), бой (Участник 2), сюжет, экраны и звук (Участник 3).
 * Flow решает, где игрок. Здесь по его фазе ставим камеру, войско и поле боя.
 */
import './ui/theme.css'
import './game.css'
import type { GameEvent, SceneId } from './core/types'
import { emit, on } from './core/events'
import { loop } from './core/loop'
import { sfx } from './audio/audio'
import { music } from './audio/music'
import { createBattle } from './battle/battle'
import { createField } from './battle/battlefield'
import { createPrologue } from './prologue/prologue'
import { Flow, savedFromCarts } from './story/flow'
import { safeStore } from './story/progress'
import { FLOW } from './story/texts'
import { ownSquads } from './ui/hud'
import { isMuted } from './ui/menu'
import { Screens } from './ui/screens'
import type { Steppe } from './ui/steppe'
import { CAMP } from './world/height'
import { createWorld } from './world/world'

const FIGHTS: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4']
/** Сцены, где бой сам доходит до победы и поражения. В остальных пока остаются временные кнопки. */
const FINISHED: readonly SceneId[] = ['1.1', '1.2', '2.2', '2.4']

export function startGame(app: HTMLElement, canvas: HTMLCanvasElement, first: SceneId | null,
  subscribe: (listener: (event: GameEvent) => void) => void) {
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
    }
  }, { capture: true })

  canvas.className = 'field'
  const ui = document.createElement('div')
  ui.className = 'layer ui-root'
  const skipHint = document.createElement('div')
  skipHint.className = 'skip-hint'
  skipHint.textContent = `${FLOW.skipHint.kk} · ${FLOW.skipHint.ru}`
  app.replaceChildren(canvas, ui, skipHint)

  const world = createWorld(canvas)
  subscribe(event => world.handleEvent(event))
  // О начале сцены сообщает Flow, второе такое же событие от боя не нужно.
  const battle = createBattle(event => { if (event.type !== 'sceneStart') emit(event) })
  const field = createField(app, canvas, battle, world, subscribe)

  const screens = new Screens({
    root: ui,
    // За экранами теперь настоящая степь, рисованная не включается.
    steppe: { start() {} } as unknown as Steppe,
    makeBattle: () => battle,
    get stubButtons() { return !FINISHED.includes(flow.scene) },
    showBuilding: building => world.showBuilding(building),
    toScreen: (x, z) => world.toScreen(x, z),
  })
  const flow: Flow = new Flow(screens, safeStore(() => window.localStorage), safeStore(() => window.sessionStorage))
  screens.flow = flow

  // Новая игра начинается с пролога. «Жалғастыру» и ссылка `?scene=` идут сразу в сцену.
  const prologue = createPrologue(app)
  const startNew = flow.startNew.bind(flow)
  flow.startNew = () => {
    if (prologue.playing) return
    music.setMuted(true)
    void prologue.play(isMuted()).then(() => {
      startNew()
      music.setMuted(isMuted())
    })
  }

  on('sceneStart', e => music.play(e.scene))
  on('ability', e => { if (e.name === 'kui') music.kuiPhrase() })
  on('victory', e => {
    if (e.scene !== flow.scene) return
    const carts = battle.carts()
    if (e.scene === '1.2' && carts.length) flow.victory({ saved: savedFromCarts(carts) })
    else if (e.scene === '2.2') flow.victory({ skirmishesWon: battle.skirmish()?.won ?? 2 })
    else flow.victory({})
  })
  on('defeat', e => { if (e.scene === flow.scene) flow.defeat() })

  // Браузер разрешает звук только после первого действия игрока.
  music.setMuted(isMuted())
  sfx.setMuted(isMuted())
  const unlock = new AbortController()
  for (const type of ['pointerdown', 'keydown']) {
    window.addEventListener(type, () => {
      unlock.abort()
      music.init()
      sfx.init()
    }, { capture: true, signal: unlock.signal })
  }

  flow.boot(first)

  let shown = ''
  let picked = ''
  let hud = screens.hud
  let clock = 0

  /** Один раз при смене экрана: настроение, ставка, войско, камера. */
  function arrange() {
    const { phase, scene, progress } = flow
    const key = `${phase} ${scene} ${progress.retries}`
    if (key === shown) return
    shown = key
    const fight = FIGHTS.includes(scene)
    if (phase !== 'play') field.end()
    if (phase === 'menu') {
      world.setMood(2)
      world.setBuildings([])
      world.skipFlight()
    } else if (phase === 'intro') {
      world.setMood(scene.startsWith('1.') ? 1 : 2)
      world.setBuildings(progress.buildings)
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
    if (hud.paused !== battle.isPaused()) hud.setPaused(battle.isPaused())
    const ids = ownSquads(battle.squads()).filter(u => battle.isSelected(u.id)).map(u => u.id)
    if (ids.join() === picked) return
    picked = ids.join()
    hud.select(ids)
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
    }
    syncHud()
    screens.hud?.update(flying ? 0 : dt)
    screens.update(flying ? 0 : dt)
    const fight = flow.phase !== 'menu' && FIGHTS.includes(flow.scene)
    world.sync(fight ? battle.squads() : [], fight ? battle.carts() : [])
    if (flow.phase === 'menu') world.setCamera({ x: CAMP.x, z: CAMP.z + 4, distance: 56, yaw: 0.15 + Math.sin(clock * 0.05) * 0.4 })
    world.update(screens.hud && battle.isPaused() ? 0 : dt)
  })
}
