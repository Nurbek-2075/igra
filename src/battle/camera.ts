import type { CameraView, WorldApi } from '../core/types'
import { CAMERA, MAP_HALF_SIZE } from './balance'

const bound = (n: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, n))
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export function shortestYawDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  else if (d < -Math.PI) d += Math.PI * 2
  return d
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

interface GlideState {
  from: CameraView
  to: CameraView
  yawDelta: number
  elapsed: number
  duration: number
}

export function advanceCamera(v: CameraView, x: number, z: number, turn: number, dt: number) {
  v.yaw += turn * CAMERA.rotation * dt
  const scale = CAMERA.speed * v.distance * dt / Math.max(1, Math.hypot(x, z))
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw)
  v.x = bound(v.x + (x * c + z * s) * scale)
  v.z = bound(v.z + (z * c - x * s) * scale)
}

export interface CameraSetup {
  start: CameraView
  min: number
  max: number
}

export function zoom(v: CameraView, delta: number, limits: Pick<CameraSetup, 'min' | 'max'> = CAMERA) {
  v.distance = clamp(v.distance * Math.exp(delta * CAMERA.zoom), limits.min, limits.max)
}

export function cameraControls(field: HTMLElement, world: Pick<WorldApi, 'setCamera'>, signal: AbortSignal, setup?: CameraSetup) {
  let home: CameraView = setup ? { ...setup.start } : { x: 0, z: 0, distance: CAMERA.initial, yaw: 0 }
  const limits: Pick<CameraSetup, 'min' | 'max'> = setup ?? CAMERA
  const view: CameraView = { ...home }
  const keys = new Set<string>()
  let edgeX = 0, edgeZ = 0
  let glide: GlideState | null = null
  const clear = () => { edgeX = edgeZ = 0 }
  const cancelGlide = () => { glide = null }
  const edge = (n: number, size: number) => n < CAMERA.edge ? -1 : n > size - CAMERA.edge ? 1 : 0
  field.addEventListener('pointermove', e => {
    const rect = field.getBoundingClientRect()
    edgeX = edge(e.clientX - rect.left, rect.width)
    edgeZ = edge(e.clientY - rect.top, rect.height)
    if (edgeX || edgeZ) cancelGlide()
  }, { signal })
  field.addEventListener('pointerleave', clear, { signal })
  window.addEventListener('blur', () => { clear(); keys.clear() }, { signal })
  window.addEventListener('keyup', e => keys.delete(e.code), { signal })
  field.addEventListener('wheel', e => {
    e.preventDefault()
    cancelGlide()
    zoom(view, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? field.clientHeight : 1), setup)
    world.setCamera(view)
  }, { passive: false, signal })
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b))
  world.setCamera(view)
  return {
    get isGliding() { return glide !== null },
    reset(nextStart?: CameraView) {
      if (nextStart) home = { ...nextStart }
      cancelGlide()
      keys.clear()
      clear()
      Object.assign(view, home)
      world.setCamera(view)
    },
    focus(x: number, z: number) {
      cancelGlide()
      clear()
      Object.assign(view, { x, z, yaw: 0, distance: CAMERA.initial })
      world.setCamera(view)
    },
    glideTo(target: Partial<CameraView>, durationSec = 1.4) {
      clear()
      const from: CameraView = { ...view }
      const yawDelta = target.yaw !== undefined ? shortestYawDelta(from.yaw, target.yaw) : 0
      const to: CameraView = {
        x: target.x !== undefined ? bound(target.x) : from.x,
        z: target.z !== undefined ? bound(target.z) : from.z,
        distance: target.distance !== undefined ? clamp(target.distance, limits.min, limits.max) : from.distance,
        yaw: from.yaw + yawDelta,
      }
      if (!Number.isFinite(durationSec) || durationSec <= 0) {
        cancelGlide()
        Object.assign(view, to)
        world.setCamera(view)
        return
      }
      glide = { from, to, yawDelta, elapsed: 0, duration: durationSec }
    },
    zoomBy(delta: number) {
      cancelGlide()
      zoom(view, delta, setup)
      world.setCamera(view)
    },
    press(code: string) {
      if (/^(Arrow(Up|Down|Left|Right)|Key[QE])$/.test(code)) cancelGlide()
      keys.add(code)
    },
    update(dt: number) {
      const x = axis('ArrowRight', 'ArrowLeft') || edgeX
      const z = axis('ArrowDown', 'ArrowUp') || edgeZ
      const turn = axis('KeyE', 'KeyQ')
      if (x || z || turn) {
        cancelGlide()
        advanceCamera(view, x, z, turn, Math.min(dt, 0.1))
        world.setCamera(view)
        return
      }
      if (!glide) return
      glide.elapsed += Math.max(0, Math.min(dt, 0.1))
      const rawT = Math.min(1, glide.elapsed / glide.duration)
      if (rawT >= 1) {
        Object.assign(view, glide.to)
        glide = null
      } else {
        const k = easeInOutCubic(rawT)
        view.x = glide.from.x + (glide.to.x - glide.from.x) * k
        view.z = glide.from.z + (glide.to.z - glide.from.z) * k
        view.distance = glide.from.distance + (glide.to.distance - glide.from.distance) * k
        view.yaw = glide.from.yaw + glide.yawDelta * k
      }
      world.setCamera(view)
    },
  }
}
