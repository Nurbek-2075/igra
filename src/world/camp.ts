import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Building, Knowledge, SceneId } from '../core/types';
import type { Fires, Particles } from '../fx/ambient/particles';
import type { BakedUnit } from '../models/bake';
import { Pennants } from '../models/banners';
import { pole } from '../models/cart';
import { Crowd, type Figure } from '../models/crowd';
import { FELT } from '../models/ornament';
import { createQazan, createWhiteFelt, Flock } from '../models/steppe';
import { createYurt, YURT } from '../models/yurt';
import { CAMP, heightAt, KHAN_HILL } from './height';
import { seededRandom } from './noise';

const wood = new THREE.MeshStandardMaterial({ color: 0x7a5839, roughness: 0.92 });
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Готовые места построек вокруг ханской юрты. */
export const PLACES: Record<Building, { x: number; z: number }> = {
  yurt: { x: CAMP.x + 25, z: CAMP.z + 6 },
  corral: { x: CAMP.x - 25, z: CAMP.z + 10 },
  muster: { x: CAMP.x + 2, z: CAMP.z + 27 },
};

const CLOTHES = [0xe4dac2, 0xd9cdb2, 0xc08a3c, 0x8a2f28, 0x2f5f96, 0x8a7a58, 0x6d4a63, 0x3d7d78];

/** Ставка ханов: видна только в акте 2. */
export class Camp {
  readonly group = new THREE.Group();
  private readonly built = new Map<Building, { group: THREE.Group; age: number; putOut?: () => void }>();
  private readonly pennants = new Pennants(20);
  private readonly people: Crowd;
  private readonly women: Crowd;
  private readonly horses: Crowd;
  private readonly felt: THREE.Mesh;
  /** Отара пасётся за ставкой, вторая у подножия гор. */
  private readonly flock = new Flock([{ x: CAMP.x - 42, z: CAMP.z + 26, count: 34, spread: 13 }, { x: CAMP.x + 36, z: CAMP.z - 22, count: 20, spread: 8 }]);
  private readonly folk: Figure[] = [];
  private readonly female = new Set<Figure>();
  /** Финал: мастер и его ученики, отдельно по каждому знанию. */
  private readonly classes: Record<Knowledge, Figure[]> = { kui: [], shezhire: [], craft: [] };
  private masters: readonly Knowledge[] = ['kui', 'shezhire', 'craft'];
  private readonly herd: Figure[] = [];
  private readonly flagSpots: { x: number; z: number; color: THREE.Color; of?: Building }[] = [];
  private scene: SceneId = '1.1';

  constructor(units: { people: BakedUnit; women: BakedUnit; horse: BakedUnit }, private readonly smoke: Particles, private readonly fires: Fires) {
    this.people = new Crowd(units.people, 150);
    this.women = new Crowd(units.women, 90);
    this.horses = new Crowd(units.horse, 12);
    this.felt = createWhiteFelt(KHAN_HILL.x, KHAN_HILL.z + 1.4, 11, 7);
    this.group.add(this.people.group, this.women.group, this.horses.group, this.pennants.group, this.flock.mesh, this.felt);

    // Қазан у ханской юрты: огонь горит всегда, пока видна ставка.
    const pot = { x: CAMP.x - 9.5, z: CAMP.z + 9 };
    const qazan = createQazan();
    qazan.position.set(pot.x, heightAt(pot.x, pot.z), pot.z);
    this.group.add(qazan);
    this.fires.light(pot.x, heightAt(pot.x, pot.z), pot.z, 0.4);
    this.group.visible = false;

    // Большая ханская юрта в центре и семь юрт аула дугой за ней.
    this.pitch(CAMP.x, CAMP.z, 0, 2.25, FELT.madder);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.62 + i * 0.127);
      const x = CAMP.x + Math.sin(a) * 33 * (i % 2 ? 1.12 : 1);
      const z = CAMP.z + Math.cos(a) * 21 - 6;
      if (Math.abs(x - KHAN_HILL.x) < 15) continue;
      this.pitch(x, z, Math.atan2(CAMP.x - x, CAMP.z - z), 0.95 + (i % 3) * 0.08, [FELT.indigo, FELT.brown, FELT.madder][i % 3]);
    }
    const blue = new THREE.Color(0x3aa0d8);
    const white = new THREE.Color(0xf0e8d4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.52;
      this.flagSpots.push({ x: CAMP.x + Math.sin(a) * 11, z: CAMP.z + Math.cos(a) * 11, color: i % 2 ? blue : white });
    }
    for (let i = -3; i <= 3; i++) if (i !== 0) this.flagSpots.push({ x: KHAN_HILL.x + i * 4.6, z: KHAN_HILL.z - 5 + Math.abs(i) * 0.9, color: i % 2 ? white : blue });
    for (const dx of [-7, 7]) this.flagSpots.push({ x: PLACES.muster.x + dx, z: PLACES.muster.z + 4, color: blue, of: 'muster' });

    this.gather();
  }

  /** Постройка вырастает на своём месте. Повторный вызов ничего не меняет. */
  show(building: Building): void {
    if (this.built.has(building)) return;
    const { x, z } = PLACES[building];
    const group = new THREE.Group();
    let putOut: (() => void) | undefined;
    group.position.set(x, heightAt(x, z), z);
    if (building === 'yurt') {
      const yurt = createYurt(FELT.indigo);
      yurt.rotation.y = -0.9;
      yurt.scale.setScalar(1.35);
      group.add(yurt);
      const smoke = this.smoke.add({ position: v(x, heightAt(x, z) + (YURT.top + 0.2) * 1.35, z), rise: 9, size: 1.2 });
      putOut = () => this.smoke.remove(smoke);
    } else if (building === 'corral') {
      group.add(this.fence());
    } else {
      group.add(this.racks());
      const fire = this.fires.light(x, heightAt(x, z), z - 1, 0.55);
      putOut = () => this.fires.remove(fire);
    }
    this.group.add(group);
    this.built.set(building, { group, age: 0, putOut });
  }

  /** Стоят ровно эти постройки. Новая игра присылает пустой список. */
  setBuildings(buildings: readonly Building[]): void {
    for (const [name, b] of this.built) {
      if (buildings.includes(name)) continue;
      this.group.remove(b.group);
      b.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      b.putOut?.();
      this.built.delete(name);
    }
    for (const b of buildings) this.show(b);
  }

  setScene(scene: SceneId): void {
    this.scene = scene;
    this.felt.visible = scene === '2.3';
  }

  setMasters(saved: readonly Knowledge[]): void {
    this.masters = saved;
  }

  setAct(act: 1 | 2): void {
    this.group.visible = act === 2;
  }

  update(dt: number, camera: THREE.Vector3): void {
    if (!this.group.visible) return;
    this.flock.update(dt);
    for (const b of this.built.values()) {
      b.age = Math.min(1, b.age + dt / 0.9);
      // Лёгкий перелёт за единицу: постройка встаёт с пружиной.
      const t = b.age - 1;
      b.group.scale.setScalar(Math.max(0.001, 1 + 2.4 * t * t * t + 1.4 * t * t));
    }
    this.pennants.begin();
    for (const f of this.flagSpots) if (!f.of || this.built.has(f.of)) this.pennants.add(f.x, heightAt(f.x, f.z), f.z, f.color);
    this.pennants.end();

    this.people.begin();
    this.women.begin();
    this.horses.begin();
    const crowd = this.scene === '2.3' ? this.folk : this.scene === '2.5' ? this.masters.flatMap((k) => this.classes[k]) : this.folk.slice(0, 14);
    for (const p of crowd) this.stand(p, this.female.has(p) ? this.women : this.people, dt, camera, 55);
    if (this.built.has('corral')) for (const h of this.herd) this.stand(h, this.horses, dt, camera, 70);
    this.people.end();
    this.women.end();
    this.horses.end();
  }

  private stand(f: Figure, crowd: Crowd, dt: number, camera: THREE.Vector3, near: number): void {
    f.time = (f.time + dt / crowd.duration('idle')) % 1;
    crowd.add(f, Math.hypot(f.x - camera.x, f.y - camera.y, f.z - camera.z), near, true);
  }

  private pitch(x: number, z: number, angle: number, scale: number, accent: string): void {
    const y = heightAt(x, z);
    const yurt = createYurt(accent);
    yurt.position.set(x, y, z);
    yurt.rotation.y = angle;
    yurt.scale.setScalar(scale);
    this.group.add(yurt);
    this.smoke.add({ position: v(x, y + (YURT.top + 0.2) * scale, z), rise: 9 * Math.sqrt(scale), size: 1.15 * scale });
  }

  private person(x: number, z: number, yaw: number, scale: number, r: () => number): Figure {
    return {
      x, z, y: heightAt(x, z), yaw, scale, clip: 'idle', time: r(), from: 0, blend: 0,
      tint: new THREE.Color(CLOTHES[Math.floor(r() * CLOTHES.length)]), shade: 0.95 + r() * 0.25,
    };
  }

  private gather(): void {
    const r = seededRandom(2024);
    // Народ полукругом у подножия холма, лицом к ханам. Дети впереди.
    for (let row = 0; row < 6; row++) {
      const radius = 19 + row * 2.5;
      const n = 13 + row * 2;
      for (let i = 0; i < n; i++) {
        const a = ((i + r() * 0.5) / n - 0.5) * 2.5;
        const d = radius + (r() - 0.5) * 1.3;
        const x = KHAN_HILL.x + Math.sin(a) * d;
        const z = KHAN_HILL.z + Math.cos(a) * d;
        const child = row === 0 && r() < 0.6;
        this.folk.push(this.person(x, z, Math.atan2(KHAN_HILL.x - x, KHAN_HILL.z - z) + (r() - 0.5) * 0.3, child ? 0.62 + r() * 0.12 : 0.93 + r() * 0.13, r));
      }
    }
    this.folk.sort(() => r() - 0.5);
    this.folk.forEach((p, i) => { if (i % 5 < 2) this.female.add(p); });
    // Финал: три мастера, вокруг каждого ученики.
    (['kui', 'shezhire', 'craft'] as const).forEach((knowledge, g) => {
      const group = this.classes[knowledge];
      const cx = CAMP.x - 15 + g * 15;
      const cz = CAMP.z + 17 + (g === 1 ? 4 : 0);
      group.push(this.person(cx, cz, 0, 1.03, r));
      for (let i = 0; i < 7; i++) {
        const a = (i / 6 - 0.5) * 2.4;
        group.push(this.person(cx + Math.sin(a) * 3.1, cz + Math.cos(a) * 3.1, Math.PI + a, 0.58 + r() * 0.14, r));
      }
    });
    for (let i = 0; i < 8; i++) {
      const a = r() * 6.3;
      const d = 1.8 + r() * 4;
      const p = this.person(PLACES.corral.x + Math.sin(a) * d, PLACES.corral.z + Math.cos(a) * d, r() * 6.3, 0.94 + r() * 0.1, r);
      p.shade = 0.85 + r() * 1.1;
      this.herd.push(p);
    }
  }

  private fence(): THREE.Mesh {
    const parts: THREE.BufferGeometry[] = [];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const b = ((i + 1) / n) * Math.PI * 2;
      const at = (q: number, y: number) => v(Math.sin(q) * 8.6, y, Math.cos(q) * 8.6);
      parts.push(pole(at(a, -0.3), at(a, 1.6), 0.09));
      if (i === 0) continue; // ворота
      for (const y of [0.65, 1.25]) parts.push(pole(at(a, y), at(b, y + 0.05), 0.05));
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts), wood);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** Место сбора: стойки с копьями и щитами вокруг костра. */
  private racks(): THREE.Group {
    const group = new THREE.Group();
    const shafts: THREE.BufferGeometry[] = [];
    const tips: THREE.BufferGeometry[] = [];
    const shields: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const x = side * 5;
      shafts.push(pole(v(x, 0, -3), v(x, 1.3, -3), 0.07), pole(v(x, 0, 3), v(x, 1.3, 3), 0.07), pole(v(x, 1.2, -3.2), v(x, 1.2, 3.2), 0.05));
      for (let i = 0; i < 8; i++) {
        const z = -2.7 + i * 0.77;
        shafts.push(pole(v(x + side * 0.55, 0, z), v(x - side * 0.12, 2.5, z), 0.028));
        tips.push(new THREE.ConeGeometry(0.06, 0.34, 6).translate(x - side * 0.16, 2.65, z));
      }
      for (let i = 0; i < 3; i++) shields.push(new THREE.CylinderGeometry(0.42, 0.46, 0.09, 20).rotateZ(Math.PI / 2 - side * 0.35).translate(x - side * 0.32, 0.55, -1.9 + i * 1.9));
    }
    // Дрова под костром: огонь горит в точке (0, −1).
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      shafts.push(pole(v(Math.cos(a) * 0.8, 0.05, -1 + Math.sin(a) * 0.8), v(Math.cos(a) * 0.05, 0.42, -1 + Math.sin(a) * 0.05), 0.08));
    }
    for (const [g, m] of [
      [shafts, wood],
      [tips, new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.7, roughness: 0.35 })],
      [shields, new THREE.MeshStandardMaterial({ color: 0x2f7fb3, roughness: 0.7 })],
    ] as const) {
      const mesh = new THREE.Mesh(mergeGeometries([...g]), m);
      mesh.castShadow = true;
      group.add(mesh);
    }
    return group;
  }
}
