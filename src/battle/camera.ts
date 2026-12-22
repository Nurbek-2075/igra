import type { CameraView, WorldApi } from '../core/types'
import { CAMERA, MAP_HALF_SIZE } from './balance'

const bound = (n: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, n))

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
  v.distance = Math.max(limits.min, Math.min(limits.max, v.distance * Math.exp(delta * CAMERA.zoom)))
}

export function cameraControls(field: HTMLElement, world: Pick<WorldApi, 'setCamera'>, signal: AbortSignal, setup?: CameraSetup) {
  let home: CameraView = setup ? { ...setup.start } : { x: 0, z: 0, distance: CAMERA.initial, yaw: 0 }
  const view: CameraView = { ...home }
  const keys = new Set<string>()
  let edgeX = 0, edgeZ = 0
  const clear = () => { edgeX = edgeZ = 0 }
  const edge = (n: number, size: number) => n < CAMERA.edge ? -1 : n > size - CAMERA.edge ? 1 : 0
  field.addEventListener('pointermove', e => {
    const rect = field.getBoundingClientRect()
    edgeX = edge(e.clientX - rect.left, rect.width)
    edgeZ = edge(e.clientY - rect.top, rect.height)
  }, { signal })
  field.addEventListener('pointerleave', clear, { signal })
  window.addEventListener('blur', () => { clear(); keys.clear() }, { signal })
  window.addEventListener('keyup', e => keys.delete(e.code), { signal })
  field.addEventListener('wheel', e => {
    e.preventDefault()
    zoom(view, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? field.clientHeight : 1), setup)
    world.setCamera(view)
  }, { passive: false, signal })
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b))
  world.setCamera(view)
  return {
    reset(nextStart?: CameraView) {
      if (nextStart) home = { ...nextStart }
      keys.clear()
      clear()
      Object.assign(view, home)
      world.setCamera(view)
    },
    focus(x: number, z: number) {
      clear()
      Object.assign(view, { x, z, yaw: 0, distance: CAMERA.initial })
      world.setCamera(view)
    },
    zoomBy(delta: number) {
      zoom(view, delta, setup)
      world.setCamera(view)
    },
    press(code: string) { keys.add(code) },
    update(dt: number) {
      const x = axis('ArrowRight', 'ArrowLeft') || edgeX
      const z = axis('ArrowDown', 'ArrowUp') || edgeZ
      const turn = axis('KeyE', 'KeyQ')
      if (!x && !z && !turn) return
      advanceCamera(view, x, z, turn, Math.min(dt, 0.1))
      world.setCamera(view)
    },
  }
}
