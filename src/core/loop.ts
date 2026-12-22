/** Кадры. Пока вкладка скрыта, время игры стоит. */
export function loop(frame: (dt: number) => void) {
  let last = performance.now()
  function next(now: number) {
    requestAnimationFrame(next)
    const dt = document.hidden ? 0 : Math.max(0, (now - last) / 1000)
    last = now
    frame(dt)
  }
  document.addEventListener('visibilitychange', () => { last = performance.now() })
  requestAnimationFrame(next)
}
