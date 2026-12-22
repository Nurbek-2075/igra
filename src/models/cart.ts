import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CartState, Knowledge } from '../core/types';
import { heightAt } from '../world/height';
import { seededRandom } from '../world/noise';
import type { BakedUnit } from './bake';
import { createKnowledgeSign, WIND_YAW } from './banners';
import { Crowd, type Figure } from './crowd';
import { FELT } from './ornament';
import { createYurt } from './yurt';

const wood = new THREE.MeshStandardMaterial({ color: 0x7d5a3c, roughness: 0.92 });
const charred = new THREE.MeshStandardMaterial({ color: 0x241d19, roughness: 1 });
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function pole(a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(radius * 0.85, radius, dir.length(), 7);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const WHEEL = 0.72;
const wheelGeometry = (() => {
  const parts: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(WHEEL - 0.05, 0.06, 6, 26).rotateY(Math.PI / 2),
    new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10).rotateZ(Math.PI / 2),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push(pole(v(0, 0, 0), v(0, Math.sin(a) * (WHEEL - 0.06), Math.cos(a) * (WHEEL - 0.06)), 0.03));
  }
  return mergeGeometries(parts);
})();

const bedGeometry = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(3.5, 0.16, 4.4).translate(0, 1.02, 0)];
  for (const x of [-1.72, 1.72]) parts.push(pole(v(x, 1.3, -2.2), v(x, 1.3, 2.2), 0.045));
  for (const x of [-1.72, 1.72]) for (const z of [-2.1, -0.7, 0.7, 2.1]) parts.push(pole(v(x, 0.95, z), v(x, 1.36, z), 0.04));
  for (const z of [-1.4, 1.4]) parts.push(new THREE.CylinderGeometry(0.07, 0.07, 3.9, 8).rotateZ(Math.PI / 2).translate(0, WHEEL, z));
  for (const x of [-0.9, 0.9]) parts.push(pole(v(x * 0.5, 0.95, 2.1), v(x * 1.2, 0.95, 5.6), 0.055));
  parts.push(pole(v(-1.3, 1.0, 5.45), v(1.3, 1.0, 5.45), 0.05));
  return mergeGeometries(parts);
})();

export const WHEEL_SPOTS = [[-1.95, -1.4], [1.95, -1.4], [-1.95, 1.4], [1.95, 1.4]] as const;

/** Повозка с юртой. Перёд смотрит на +Z. */
export function createWagon(): { group: THREE.Group; wheels: THREE.Mesh[] } {
  const group = new THREE.Group();
  const bed = new THREE.Mesh(bedGeometry, wood);
  bed.castShadow = bed.receiveShadow = true;
  const yurt = createYurt(FELT.madder);
  yurt.scale.setScalar(0.54);
  yurt.position.set(0, 1.1, -0.1);
  const wheels = WHEEL_SPOTS.map(([x, z]) => {
    const w = new THREE.Mesh(wheelGeometry, wood);
    w.position.set(x, WHEEL, z);
    w.castShadow = true;
    return w;
  });
  group.add(bed, yurt, ...wheels);
  return { group, wheels };
}

/** Остов юрты: торчат жерди уық. */
const ribsGeometry = (() => {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    const h = 1.6 + Math.sin(i * 5.3) * 0.7;
    parts.push(pole(v(Math.cos(a) * 1.5, 0.7, Math.sin(a) * 1.5), v(Math.cos(a) * 0.7, 0.7 + h, Math.sin(a) * 0.7), 0.045));
  }
  return mergeGeometries(parts);
})();

/** Обгоревший остов: разбитая повозка и декорации акта 1. */
export function createWreck(): THREE.Group {
  const group = new THREE.Group();
  const bed = new THREE.Mesh(bedGeometry, charred);
  bed.rotation.set(0.05, 0, 0.2);
  bed.position.y = -0.35;
  const ribs = new THREE.Mesh(ribsGeometry, charred);
  group.add(bed, ribs);
  [[-2.1, -1.4, 0.2], [1.8, 1.5, 0.15], [2.9, -0.4, 1.45]].forEach(([x, z, lean]) => {
    const w = new THREE.Mesh(wheelGeometry, charred);
    w.position.set(x, lean > 1 ? 0.12 : WHEEL - 0.1, z);
    w.rotation.z = lean;
    group.add(w);
  });
  group.traverse((o) => (o.castShadow = true));
  return group;
}

interface Cart {
  state: CartState;
  group: THREE.Group;
  wheels: THREE.Mesh[];
  sign: THREE.Group;
  wreck: THREE.Group | null;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  horses: Figure[];
  walkers: (Figure & { side: number; back: number; flee: number })[];
}

const CLOTHES = [0xd9cdb2, 0xb9843c, 0x8a3329, 0x35527c, 0x8a7a58, 0x6d4a63];

export class Carts {
  readonly group = new THREE.Group();
  /** Повозка разбита: здесь загорается огонь. */
  onLost: (x: number, y: number, z: number) => void = () => {};
  private readonly carts = new Map<number, Cart>();
  private readonly horses: Crowd;
  private readonly people: Crowd;
  private readonly random = seededRandom(33);

  constructor(horse: BakedUnit, people: BakedUnit) {
    this.horses = new Crowd(horse, 6);
    this.people = new Crowd(people, 15);
    this.group.add(this.horses.group, this.people.group);
  }

  sync(carts: readonly CartState[]): void {
    const ids = new Set(carts.map((c) => c.id));
    for (const [id, c] of this.carts) if (!ids.has(id)) this.remove(id, c);
    for (const s of carts) {
      let c = this.carts.get(s.id);
      if (c && (Math.hypot(s.x - c.x, s.z - c.z) > 30 || (c.wreck && s.status !== 'lost') || c.state.carries !== s.carries)) {
        this.remove(s.id, c);
        c = undefined;
      }
      if (!c) this.carts.set(s.id, (c = this.build(s)));
      const wasLost = c.wreck !== null;
      c.state = s;
      if (s.status === 'lost' && !wasLost) {
        c.wreck = createWreck();
        c.wreck.position.copy(c.group.position);
        c.wreck.rotation.y = c.yaw;
        this.group.add(c.wreck);
        c.group.visible = false;
        this.onLost(c.x, heightAt(c.x, c.z), c.z);
      }
    }
  }

  update(dt: number, camera: THREE.Vector3): void {
    this.horses.begin();
    this.people.begin();
    for (const c of this.carts.values()) {
      const s = c.state;
      const lost = s.status === 'lost';
      if (!lost) {
        const k = 1 - Math.exp(-dt * 10);
        const dx = (s.x - c.x) * k;
        const dz = (s.z - c.z) * k;
        c.x += dx;
        c.z += dz;
        c.yaw += Math.atan2(Math.sin(s.facing - c.yaw), Math.cos(s.facing - c.yaw)) * k;
        c.speed += (Math.hypot(dx, dz) / Math.max(dt, 1e-3) - c.speed) * (1 - Math.exp(-dt * 6));
        const y = heightAt(c.x, c.z);
        // Повозка наклоняется вместе с землёй.
        const sin = Math.sin(c.yaw);
        const cos = Math.cos(c.yaw);
        const front = heightAt(c.x + sin * 1.8, c.z + cos * 1.8);
        const back = heightAt(c.x - sin * 1.8, c.z - cos * 1.8);
        c.group.position.set(c.x, (y + front + back) / 3, c.z);
        c.group.rotation.set(Math.atan2(back - front, 3.6), c.yaw, 0, 'YXZ');
        for (const w of c.wheels) w.rotation.x += (c.speed * dt) / WHEEL;
        c.sign.rotation.y = WIND_YAW - c.yaw;
        c.horses.forEach((h, i) => {
          const side = i ? 0.85 : -0.85;
          h.x = c.x + cos * side + sin * 4.4;
          h.z = c.z - sin * side + cos * 4.4;
          h.y = heightAt(h.x, h.z);
          h.yaw = c.yaw;
          this.animate(h, this.horses, c.speed > 0.4, dt, 0.42);
          this.horses.add(h, h2(h, camera), 70, true);
        });
      }
      for (const p of c.walkers) {
        // Повозку разбили: люди спасаются, бегут прочь от дороги.
        if (lost) p.flee += dt;
        if (p.flee > 7) continue;
        const sin = Math.sin(c.yaw);
        const cos = Math.cos(c.yaw);
        const side = p.side * (1 + p.flee * 1.9);
        const gx = c.x + cos * side - sin * p.back;
        const gz = c.z - sin * side - cos * p.back;
        const dx = gx - p.x;
        const dz = gz - p.z;
        const running = lost || c.speed > 0.4;
        if (Math.hypot(dx, dz) > 0.05 && running) p.yaw = Math.atan2(dx, dz);
        p.x += dx * Math.min(1, dt * 6);
        p.z += dz * Math.min(1, dt * 6);
        p.y = heightAt(p.x, p.z);
        this.animate(p, this.people, running, dt, lost ? 1.1 : 0.6);
        this.people.add(p, h2(p, camera), 50, true);
      }
    }
    this.horses.end();
    this.people.end();
  }

  private animate(f: Figure, crowd: Crowd, moving: boolean, dt: number, pace: number): void {
    const clip = moving ? 'move' : 'idle';
    if (clip !== f.clip) {
      f.from = crowd.frameOf(f.clip, f.time);
      f.blend = 1;
      f.clip = clip;
    }
    f.blend = Math.max(0, f.blend - dt / 0.3);
    f.time = (f.time + (dt * (moving ? pace : 1)) / crowd.duration(clip)) % 1;
  }

  private figure(tint: number, scale: number, shade: number): Figure {
    return { x: 0, y: 0, z: 0, yaw: 0, scale, clip: 'idle', time: this.random(), from: 0, blend: 0, tint: new THREE.Color(tint), shade };
  }

  private build(s: CartState): Cart {
    const { group, wheels } = createWagon();
    const sign = createKnowledgeSign(s.carries as Knowledge);
    sign.position.set(-1.5, 1.1, -1.9);
    group.add(sign);
    this.group.add(group);
    const walkers = Array.from({ length: 5 }, (_, i) => ({
      ...this.figure(CLOTHES[Math.floor(this.random() * CLOTHES.length)], i === 4 ? 0.68 : 0.95 + this.random() * 0.1, 1),
      side: (i % 2 ? 1 : -1) * (2.9 + this.random() * 1.4), back: -2.5 + i * 1.7, flee: 0, x: s.x, z: s.z, yaw: s.facing,
    }));
    return { state: { ...s, status: 'moving' }, group, wheels, sign, wreck: null, x: s.x, z: s.z, yaw: s.facing, speed: 0, horses: [this.figure(0x8e3a2e, 1, 1), this.figure(0x8e3a2e, 0.97, 1.35)], walkers };
  }

  private remove(id: number, c: Cart): void {
    this.group.remove(c.group);
    if (c.wreck) this.group.remove(c.wreck);
    this.carts.delete(id);
  }
}

const h2 = (f: Figure, c: THREE.Vector3) => Math.hypot(f.x - c.x, f.y - c.y, f.z - c.z);
