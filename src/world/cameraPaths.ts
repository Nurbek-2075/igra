import * as THREE from 'three';
import type { CameraView, SceneId } from '../core/types';
import { CAMP, heightAt, KHAN_HILL } from './height';

/** Вид, с которого начинается игра в сцене: пролёт приходит точно в него. */
export const START_VIEW: Record<SceneId, CameraView> = {
  '1.1': { x: 0, z: 6, distance: 112, yaw: 0 },
  // Последняя повозка стартует при x = −165: сдвиг влево, чтобы она не обрезалась краем экрана.
  '1.2': { x: -126, z: 6, distance: 66, yaw: -0.35 },
  '2.1': { x: CAMP.x, z: CAMP.z + 38, distance: 80, yaw: 0.08 },
  // 2.2 и 2.4: свои отряды стоят в линию через 22 м (до 8 отрядов, 154 м) — камера видит весь строй на 16:9.
  '2.2': { x: 0, z: 10, distance: 96, yaw: 0 },
  // Прямо на холм: ханы в центре, юрты аула не лезут в передний план.
  '2.3': { x: KHAN_HILL.x, z: KHAN_HILL.z + 8, distance: 50, yaw: 0 },
  '2.4': { x: 0, z: 14, distance: 160, yaw: 0 },
  '2.5': { x: CAMP.x, z: CAMP.z + 16, distance: 34, yaw: 0.25 },
};

/** Начальный вид под форму экрана: в бою на узком экране отходим дальше, чтобы видеть весь строй. */
export function startView(scene: SceneId, aspect: number): CameraView {
  const view = START_VIEW[scene];
  const fight = scene === '1.1' || scene === '1.2' || scene === '2.2' || scene === '2.4';
  return { ...view, distance: fight ? Math.min(220, Math.max(view.distance, 144 / aspect)) : view.distance };
}

/** Точка пути: x, высота над землёй, z. */
type Point = [x: number, above: number, z: number];

interface Flight {
  seconds: number;
  eye: Point[];
  look: Point[];
}

const H = KHAN_HILL;
const C = CAMP;

const FLIGHTS: Partial<Record<SceneId, Flight>> = {
  // Эпичный широкий пролёт за спинами 150 наших воинов и знамён навстречу 120 врагам.
  '1.1': {
    seconds: 6.5,
    eye: [[-72, 10, 56], [-32, 9, 46], [18, 12, 50], [36, 28, 78]],
    look: [[0, 3, -12], [0, 3, -24], [-8, 2, -16], [0, 2, 0]],
  },
  // Вдоль дороги каравана.
  '1.2': { seconds: 7, eye: [[-40, 26, 52], [-78, 12, 38], [-112, 13, 40]], look: [[60, 2, 0], [-60, 2, 2], [-112, 1.5, 0]] },
  // От гор к ставке.
  '2.1': { seconds: 7, eye: [[-30, 42, 60], [-62, 26, 30], [-90, 20, 12]], look: [[C.x, 6, C.z - 40], [C.x, 5, C.z - 6], [C.x, 3, C.z]] },
  '2.2': { seconds: 5, eye: [[60, 30, 90], [26, 26, 80]], look: [[-20, 2, -20], [0, 1, 0]] },
  // 1465 год: горы, аул, народ и ханы на холме.
  '2.3': {
    seconds: 25,
    eye: [[C.x + 78, 34, C.z + 62], [C.x + 44, 20, C.z + 38], [C.x + 24, 9, C.z + 10], [H.x + 27, 5.5, H.z + 25], [H.x + 12, 3.2, H.z + 11], [H.x - 7, 3, H.z + 11], [H.x - 24, 7, H.z + 24], [H.x - 14, 17, H.z + 48]],
    look: [[C.x, 14, C.z - 60], [C.x, 6, C.z - 30], [H.x, 4, H.z + 14], [H.x, 3, H.z + 4], [H.x, 3.2, H.z], [H.x, 3.4, H.z], [H.x, 3, H.z + 5], [H.x, 3, H.z + 6]],
  },
  // Над войском к врагу и назад.
  '2.4': { seconds: 8, eye: [[-52, 11, 92], [-30, 14, 40], [18, 20, 34], [16, 34, 66]], look: [[0, 2, 20], [6, 2, -40], [0, 2, -60], [0, 1, -10]] },
  '2.5': { seconds: 7, eye: [[C.x + 52, 30, C.z + 66], [C.x + 28, 14, C.z + 48]], look: [[C.x, 8, C.z - 20], [C.x, 2, C.z + 14]] },
};

const spline = (points: Point[]) => new THREE.CatmullRomCurve3(points.map(([x, a, z]) => new THREE.Vector3(x, heightAt(x, z) + a, z)), false, 'centripetal');

export class CameraFlight {
  private time = 0;
  private readonly seconds: number;
  private readonly eye: THREE.CatmullRomCurve3;
  private readonly look: THREE.CatmullRomCurve3;

  /** endEye и endLook — обычный вид игры, чтобы в конце не было скачка. */
  constructor(scene: SceneId, endEye: THREE.Vector3, endLook: THREE.Vector3) {
    const f = FLIGHTS[scene] ?? FLIGHTS['2.2']!;
    this.seconds = f.seconds;
    this.eye = spline(f.eye);
    this.look = spline(f.look);
    this.eye.points.push(endEye.clone());
    this.look.points.push(endLook.clone());
  }

  /** Возвращает true, когда пролёт закончен. */
  update(dt: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3): boolean {
    this.time += dt;
    const t = Math.min(1, this.time / this.seconds);
    // Мягкий разгон и торможение, середина почти с постоянной скоростью.
    const k = t + (Math.sin(t * Math.PI * 2) / (Math.PI * 2)) * -0.85;
    this.eye.getPoint(k, camera.position);
    this.look.getPoint(k, focus);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 2);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    return t >= 1;
  }
}
