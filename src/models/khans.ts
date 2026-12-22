import * as THREE from 'three';
import { heightAt, KHAN_HILL } from '../world/height';
import type { Army } from './army';
import type { BakedUnit } from './bake';
import { createKhanBanner } from './banners';
import { Crowd, type Figure } from './crowd';
import { FELT } from './ornament';

interface Khan extends Figure {
  banner: THREE.Group;
  speed: number;
  /** Номер отряда, который хан ведёт сейчас. */
  leads: number | null;
  /** Скачет к новому отряду. */
  riding: boolean;
}

/** Керей и Жанибек: едут впереди двух первых отрядов. Погибнуть не могут. */
export class Khans {
  readonly group = new THREE.Group();
  /** Сцена 1465 года: ханы стоят на холме перед народом. */
  onHill = false;
  private readonly crowd: Crowd;
  private readonly khans: Khan[];

  constructor(unit: BakedUnit) {
    this.crowd = new Crowd(unit, 2);
    this.group.add(this.crowd.group);
    this.khans = [
      { tint: 0x2b86c4, ground: '#2d86bd', motif: '#f1e4bf' },
      { tint: 0xd9d2bf, ground: '#efe7d4', motif: FELT.madder },
    ].map(({ tint, ground, motif }, i) => {
      const banner = createKhanBanner(ground, motif);
      this.group.add(banner);
      return { x: 0, y: 0, z: 0, yaw: 0, scale: 1.15, clip: 'idle', time: i * 0.4, from: 0, blend: 0, tint: new THREE.Color(tint), shade: 1.12, banner, speed: 0, leads: null, riding: false };
    });
  }

  update(dt: number, army: Army, camera: THREE.Vector3): void {
    this.crowd.begin();
    const own = army.positions().filter((p) => p.state.side === 'khanate');
    this.khans.forEach((k, i) => {
      // Хан держится своего отряда. Отряд погиб — скачет к ближайшему, где нет второго хана.
      let squad = own.find((p) => p.state.id === k.leads);
      let ride = false;
      if (!squad && own.length) {
        const other = this.khans[1 - i].leads;
        const free = own.filter((p) => p.state.id !== other);
        const list = free.length ? free : own;
        const far = (p: (typeof own)[number]) => (k.leads === null ? 0 : Math.hypot(p.x - k.x, p.z - k.z));
        squad = list.reduce((a, b) => (far(b) < far(a) ? b : a));
        ride = k.leads !== null;
        k.leads = squad.state.id;
      }
      if (!squad) k.leads = null;
      const shown = this.onHill || squad !== undefined;
      k.banner.visible = shown;
      if (!shown) return;
      const shared = squad !== undefined && this.khans[1 - i].leads === k.leads && i === 1;

      let gx: number;
      let gz: number;
      let face: number;
      if (this.onHill) {
        gx = KHAN_HILL.x + (i ? 2.6 : -2.6);
        gz = KHAN_HILL.z + 1;
        face = i ? -0.12 : 0.12;
      } else {
        // Чуть в стороне и сзади строя: хан ведёт отряд, но не закрывает его.
        const s = squad!;
        const side = shared ? -6.8 : 6.8;
        face = s.state.facing;
        gx = s.x + Math.cos(face) * side - Math.sin(face) * 1.5;
        gz = s.z - Math.sin(face) * side - Math.cos(face) * 1.5;
      }
      const dx = gx - k.x;
      const dz = gz - k.z;
      const d = Math.hypot(dx, dz);
      // Далеко от своего отряда бывает только после повтора боя: тогда хан сразу на месте.
      if (ride) k.riding = true;
      if (d < 12) k.riding = false;
      if (d > 45 && !k.riding) {
        k.x = gx;
        k.z = gz;
        k.yaw = face;
        k.speed = 0;
      } else {
        k.speed += (Math.min(17, d * 4) - k.speed) * (1 - Math.exp(-dt * 6));
        const step = Math.min(d, k.speed * dt);
        if (d > 1e-3) {
          k.x += (dx / d) * step;
          k.z += (dz / d) * step;
        }
      }
      const running = k.speed > (k.clip === 'move' ? 0.8 : 1.8);
      const want = running ? Math.atan2(dx, dz) : face;
      k.yaw += Math.atan2(Math.sin(want - k.yaw), Math.cos(want - k.yaw)) * (1 - Math.exp(-dt * 6));
      const clip = running ? 'move' : 'idle';
      if (clip !== k.clip) {
        k.from = this.crowd.frameOf(k.clip, k.time);
        k.blend = 1;
        k.clip = clip;
        k.time = 0;
      }
      k.blend = Math.max(0, k.blend - dt / 0.3);
      k.time = (k.time + dt / this.crowd.duration(clip)) % 1;
      k.y = heightAt(k.x, k.z);
      this.crowd.add(k, Math.hypot(k.x - camera.x, k.y - camera.y, k.z - camera.z), 110, true);
      // Знаменосец сразу за ханом: древко у седла.
      const bx = k.x - Math.sin(k.yaw) * 1.7 + Math.cos(k.yaw) * 0.5;
      const bz = k.z - Math.cos(k.yaw) * 1.7 - Math.sin(k.yaw) * 0.5;
      k.banner.position.set(bx, heightAt(bx, bz) + (this.onHill ? 0 : 0.35), bz);
    });
    this.crowd.end();
  }
}
