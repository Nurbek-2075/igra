import * as THREE from 'three';
import { shared } from './shared';

export interface Mood {
  sunDirection: THREE.Vector3;
  sun: number;
  sunPower: number;
  sky: number;
  ground: number;
  ambient: number;
  /** Экранные цвета неба. */
  top: number;
  horizon: number;
  fogNear: number;
  fogFar: number;
  exposure: number;
}

export const MOODS: Record<1 | 2, Mood> = {
  // Дождь: рассеянный холодный свет, но воинов видно.
  1: {
    sunDirection: new THREE.Vector3(-0.55, 0.72, 0.42).normalize(),
    sun: 0xc3d0e2,
    sunPower: 2.1,
    sky: 0xa3b2c6,
    ground: 0x55534a,
    ambient: 2.0,
    top: 0x3a444f,
    horizon: 0x78848f,
    fogNear: 120,
    fogFar: 520,
    exposure: 1.14,
  },
  // Рассвет: низкое золотое солнце и голубая дымка.
  2: {
    sunDirection: new THREE.Vector3(-0.74, 0.36, 0.56).normalize(),
    sun: 0xffd3a0,
    sunPower: 3.7,
    sky: 0xbfd2f2,
    ground: 0x74694c,
    ambient: 1.35,
    top: 0x4b82c0,
    horizon: 0xc2cfdc,
    fogNear: 170,
    fogFar: 1150,
    exposure: 1.04,
  },
};

const UP = new THREE.Vector3(0, 1, 0);

export class Light {
  readonly sun = new THREE.DirectionalLight();
  readonly ambient = new THREE.HemisphereLight();
  readonly fog = new THREE.Fog(0);
  mood = MOODS[1];
  private size = 0;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.07;
    this.sun.shadow.radius = 2.5;
    scene.add(this.sun, this.sun.target, this.ambient);
    scene.fog = this.fog;
  }

  setMood(act: 1 | 2): void {
    const m = (this.mood = MOODS[act]);
    this.sun.color.setHex(m.sun);
    this.sun.intensity = m.sunPower;
    this.ambient.color.setHex(m.sky);
    this.ambient.groundColor.setHex(m.ground);
    this.ambient.intensity = m.ambient;
    this.fog.color.setHex(m.horizon);
    this.fog.near = m.fogNear;
    this.fog.far = m.fogFar;
    shared.uAct.value = act - 1;
    shared.uSkyLight.value.setHex(m.top).lerp(new THREE.Color(m.horizon), 0.6);
  }

  setShadowQuality(size: number): void {
    if (this.sun.shadow.mapSize.x === size) return;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }

  /** Тени считаются только вокруг того места, куда смотрит камера. */
  follow(focus: THREE.Vector3, viewDistance: number): void {
    const dir = this.mood.sunDirection;
    const size = THREE.MathUtils.clamp(Math.ceil((viewDistance * 0.95) / 15) * 15, 45, 150);
    const cam = this.sun.shadow.camera;
    if (size !== this.size) {
      this.size = size;
      cam.left = cam.bottom = -size;
      cam.right = cam.top = size;
      cam.near = 20;
      cam.far = 620;
      cam.updateProjectionMatrix();
    }
    // Привязка к сетке теневой карты: при движении камеры тени не мигают.
    const texel = (size * 2) / this.sun.shadow.mapSize.x;
    this.right.crossVectors(UP, dir).normalize();
    this.up.crossVectors(dir, this.right);
    this.sun.target.position
      .copy(this.right).multiplyScalar(Math.round(focus.dot(this.right) / texel) * texel)
      .addScaledVector(this.up, Math.round(focus.dot(this.up) / texel) * texel)
      .addScaledVector(dir, focus.dot(dir));
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 320);
  }
}
