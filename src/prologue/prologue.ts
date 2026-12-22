/**
 * Пролог: ролик перед первой сценой новой игры. Любая клавиша или щелчок его пропускают.
 * Голос и музыка лежат в самом ролике, субтитры рисует игра. Не загрузился — игра идёт дальше без него.
 */
import './prologue.css'
import { FLOW } from '../story/texts'
import script from './script.json'

interface Cue { from: number; to: number; kk: string; ru: string }
type Slot = 'line' | 'tag' | 'note'

const VIDEO = `${import.meta.env.BASE_URL}prologue/prologue.mp4`
/** Сколько ждём первый кадр. Дольше держать игрока на чёрном экране нельзя. */
const PATIENCE = 5000
/** Щелчок по «Ойынды бастау» не должен заодно пропустить ролик. */
const DEAF = 500

export const cueAt = (cues: readonly Cue[], time: number) => cues.find(cue => time >= cue.from && time < cue.to) ?? null

export function createPrologue(root: HTMLElement) {
  let finish: (() => void) | null = null
  let started = 0

  function play(muted: boolean): Promise<void> {
    if (finish) return Promise.resolve()
    const box = document.createElement('div')
    box.className = 'prologue'
    const video = document.createElement('video')
    Object.assign(video, { src: VIDEO, muted, playsInline: true, preload: 'auto', disablePictureInPicture: true })
    box.append(video)

    const slots = (['tag', 'line', 'note'] as Slot[]).map(name => {
      const el = document.createElement('div')
      el.className = name
      const kk = document.createElement('span'), ru = document.createElement('span')
      kk.className = 'kk'
      ru.className = 'ru'
      el.append(kk, ru)
      box.append(el)
      return { el, kk, ru, cues: script[name] as Cue[], shown: null as Cue | null }
    })
    const skip = document.createElement('div')
    skip.className = 'skip'
    skip.textContent = `${FLOW.skipHint.kk} · ${FLOW.skipHint.ru}`
    box.append(skip)
    root.append(box)
    started = performance.now()

    return new Promise(resolve => {
      let frame = 0
      const watch = () => {
        frame = requestAnimationFrame(watch)
        for (const slot of slots) {
          const cue = cueAt(slot.cues, video.currentTime)
          if (cue === slot.shown) continue
          slot.shown = cue
          slot.el.classList.toggle('on', !!cue)
          // Текст меняем только на новый: уходящий гаснет вместе со словами.
          if (cue) { slot.kk.textContent = cue.kk; slot.ru.textContent = cue.ru }
        }
        skip.classList.toggle('on', video.currentTime > 1.5 && video.currentTime < 8)
      }
      const onHidden = () => { if (document.hidden) video.pause(); else void video.play().catch(end) }
      const patience = setTimeout(() => { if (!video.currentTime) end() }, PATIENCE)
      function end() {
        if (!finish) return
        finish = null
        clearTimeout(patience)
        cancelAnimationFrame(frame)
        document.removeEventListener('visibilitychange', onHidden)
        const from = video.volume, t0 = performance.now()
        const fade = setInterval(() => {
          const left = 1 - (performance.now() - t0) / 600
          video.volume = Math.max(0, from * left)
          if (left > 0) return
          clearInterval(fade)
          video.pause()
          video.removeAttribute('src')
          video.load()
          box.remove()
        }, 40)
        box.classList.add('leaving')
        resolve()
      }
      finish = end
      video.addEventListener('ended', end)
      video.addEventListener('error', end)
      box.addEventListener('pointerdown', () => api.skip())
      document.addEventListener('visibilitychange', onHidden)
      watch()
      video.play().catch(end)
    })
  }

  const api = {
    play,
    get playing() { return finish !== null },
    skip() { if (performance.now() - started > DEAF) finish?.() },
  }
  return api
}
