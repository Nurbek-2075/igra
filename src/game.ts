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
// Клавиша G меняет уровень графики в любой сцене (авто → низкая → средняя → высокая → ультра).
import './ui/graphics'
import { initLang, onLangChange, t } from './ui/i18n'
import { isMuted } from './ui/menu'
import { Screens } from './ui/screens'
import { TUTORIAL_STAGES, type TutorialStage } from './ui/tutorial'
import type { Steppe } from './ui/steppe'
import { Vector3 } from 'three'
import { CAMP, heightAt } from './world/height'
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
  const tutStore = safeStore(() => window.localStorage)
  const TUT_KEY = 'kh1465.tutorialDone'
  const stageParam = new URLSearchParams(window.location.search).get('tutorialStage')
  const tutorialInitialStage = TUTORIAL_STAGES.find((s): s is TutorialStage => s === stageParam)
  let tutorialMode = Boolean(tutorialInitialStage)
  if (tutorialInitialStage) first = '1.1'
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
          setTimeout(() => {
            voices.speak('khan', 'all')
            screens.hud?.syncSelection()
            if (screens.tutorial?.active) {
              const kinds = battle.squads()
                .filter(u => u.side === 'khanate' && u.mode !== 'dead')
                .map(u => u.kind)
              screens.tutorial.notifySelect(kinds, 'all')
            }
          }, 0)
        }
      } else if (!inEditable && /^Digit[1-8]$/.test(e.code)) {
        const target = ownSquads(battle.squads())[Number(e.code.slice(-1)) - 1]
        if (target && target.mode !== 'dead') {
          setTimeout(() => {
            if (battle.isSelected(target.id)) {
              voices.speak(target.kind, 'select')
              screens.hud?.syncSelection()
              screens.tutorial?.notifySelect([target.kind], 'world')
            }
          }, 0)
        }
      } else if (!inEditable && screens.tutorial?.active) {
        if (/^(Arrow(Up|Down|Left|Right)|Key[QE])$/.test(e.code)) {
          screens.tutorial.notifyCamera('pan')
        } else if (/^(Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code)) {
          screens.tutorial.notifyCamera('zoom')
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

  canvas.addEventListener('wheel', () => { screens.tutorial?.notifyCamera('zoom') }, { passive: true })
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
    toScreen3D: (x, y, z) => {
      const rect = canvas.getBoundingClientRect()
      const p = new Vector3(x, heightAt(x, z) + y, z)
      const ahead = p.clone().applyMatrix4(world.camera.matrixWorldInverse).z < 0
      p.project(world.camera)
      return {
        x: rect.left + ((p.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - p.y) / 2) * rect.height,
        visible: ahead && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05,
      }
    },
    onMenu: () => { voices.stop() },
    onZoomIn: () => field.zoomIn(),
    onZoomOut: () => field.zoomOut(),
    onResetCamera: () => field.resetView(),
    onTutorial: () => {
      tutorialMode = true
      voices.stop()
      // Обучение тоже начинается с пролога: flow.startNew сначала показывает ролик.
      flow.startNew()
    },
    startWithTutorial: (scene, progress) =>
      scene === '1.1' && (tutorialMode || (progress.retries === 0 && tutStore.getItem(TUT_KEY) !== '1')),
    tutorialInitialStage,
    onTutorialComplete: () => {
      tutorialMode = false
      tutStore.setItem(TUT_KEY, '1')
    },
    onFocusCamera: kind => {
      if (kind === 'reset') return field.resetView()
      if (kind === 'center') return field.focus(0, 22)
      const sq = battle.squads().find(u => u.side === 'khanate' && u.mode !== 'dead' && u.kind === kind)
      if (sq) field.focus(sq.x, sq.z)
      else field.focus(0, 22)
    },
    onCameraGlide: cue => {
      const alive = battle.squads().filter(u => u.mode !== 'dead')
      const own = alive.filter(u => u.side === 'khanate')
      const enemies = alive.filter(u => u.side !== 'khanate')
      const archer = own.find(u => u.kind === 'archer')
      const spear = own.find(u => u.kind === 'spear')
      const nearestEnemy = (ref: { x: number; z: number } | undefined) => {
        if (!enemies.length) return undefined
        if (!ref) return enemies[0]
        return enemies.reduce((best, cur) =>
          Math.hypot(cur.x - ref.x, cur.z - ref.z) < Math.hypot(best.x - ref.x, best.z - ref.z) ? cur : best)
      }
      switch (cue) {
        case 'introSweep': {
          const lead = spear ?? own[0]
          field.glideTo({ x: lead?.x ?? 0, z: (lead?.z ?? 20) - 2, distance: 26, yaw: 0.30 }, 1.8)
          break
        }
        case 'overview':
          field.glideTo({ x: 0, z: 14, distance: 56, yaw: 0 }, 1.2)
          break
        case 'reset':
          field.glideTo({ x: 0, z: 10, distance: 76, yaw: 0 }, 1.1)
          break
        case 'archer':
          if (archer) field.glideTo({ x: archer.x, z: archer.z - 4, distance: 28, yaw: -0.22 }, 1.1)
          else field.glideTo({ x: 0, z: 22, distance: 48, yaw: 0 }, 1.1)
          break
        case 'archerAim': {
          const target = nearestEnemy(archer)
          if (archer && target) {
            const dist = Math.hypot(target.x - archer.x, target.z - archer.z)
            field.glideTo({
              x: (archer.x + target.x) * 0.5,
              z: (archer.z + target.z) * 0.5,
              distance: Math.max(54, Math.min(82, dist * 1.15)),
              yaw: 0,
            }, 1.0)
          } else if (archer) {
            field.glideTo({ x: archer.x, z: archer.z - 22, distance: 56, yaw: 0 }, 1.0)
          } else {
            field.glideTo({ x: 0, z: 8, distance: 56, yaw: 0 }, 1.0)
          }
          break
        }
        case 'enemyHit': {
          const target = nearestEnemy(archer)
          if (target) field.glideTo({ x: target.x, z: target.z + 6, distance: 32, yaw: 0.14 }, 0.9)
          break
        }
        case 'cavalryThreat':
          field.glideTo({ x: spear?.x ?? 0, z: (spear?.z ?? 20) - 14, distance: 46, yaw: 0.16 }, 1.1)
          break
        case 'spear':
          field.glideTo({ x: (archer?.x ?? spear?.x ?? 0), z: (archer?.z ?? spear?.z ?? 20) - 14, distance: 48, yaw: -0.10 }, 1.0)
          break
        case 'ability':
          field.glideTo({ x: 0, z: 18, distance: 40, yaw: 0.12 }, 1.0)
          break
      }
    },
    onTutorialSpeak: stage => {
      if (stage === 'intro') voices.speak('khan', 'all')
      else if (stage === 'ability') voices.speak('khan', 'uran')
    },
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
    if (e.name === 'uran') screens.hud?.flashUran()
    voices.speak('khan', e.name)
    screens.tutorial?.notifyAbility(e.name)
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
  let prevCamX = world.view.x
  let prevCamZ = world.view.z
  let prevCamYaw = world.view.yaw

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
      if (tutorialMode && scene === '1.1') {
        world.skipFlight()
        flow.beginPlay()
        return
      }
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
      screens.tutorial?.notifyPause()
    }
    const ids = ownSquads(battle.squads()).filter(u => battle.isSelected(u.id)).map(u => u.id)
    if (ids.join() === picked) return
    picked = ids.join()
    hud.syncSelection()
    if (screens.tutorial?.active && ids.length === 1) {
      const sq = battle.squads().find(u => u.id === ids[0] && u.side === 'khanate' && u.mode !== 'dead')
      if (sq) screens.tutorial.notifySelect([sq.kind], 'world')
    }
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
      if (screens.tutorial?.active && !field.isGliding) {
        if (Math.hypot(world.view.x - prevCamX, world.view.z - prevCamZ) > 0.35 || Math.abs(world.view.yaw - prevCamYaw) > 0.02) {
          screens.tutorial.notifyCamera('pan')
        }
      }
      prevCamX = world.view.x
      prevCamZ = world.view.z
      prevCamYaw = world.view.yaw
      const battleScale = screens.tutorialTimeScale
      if (battleScale > 0) screens.battle?.update(dt * battleScale)
      arrange()
      if (flow.phase === 'play' && FIGHTS.includes(flow.scene)) {
        const bKey = `${flow.scene}:${flow.progress.retries}`
        if (bannerShownFor !== bKey && screens.hud && !screens.tutorial?.active) {
          bannerShownFor = bKey
          screens.hud.showBanner()
          emit({ type: 'charge', squadId: 0 })
        }
        const mark = field.mark()
        if (mark) {
          if (mark.until !== lastOrderUntil) {
            lastOrderUntil = mark.until
            screens.tutorial?.notifyOrder(mark.attack ? 'attack' : 'move')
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
    } else {
      prevCamX = world.view.x
      prevCamZ = world.view.z
      prevCamYaw = world.view.yaw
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
