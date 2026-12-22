import * as THREE from 'three';
import type { BakedUnit } from '../models/bake';
import { Crowd, type Figure } from '../models/crowd';
import { Flock } from '../models/steppe';
import { BATTLE_CLEAR } from './flora';
import { CAMP, edgeDistance, heightAt, KHAN_HILL, riverDistance, slopeAt } from './height';
import { seededRandom } from './noise';

/**
 * Табуны лошадей и отары овец на краю степи (только в мирном акте 2).
 * Стоят за полем боя: войскам, дороге каравана и ставке не мешают.
 */
function pasture(x: number, z: number): { x: number; z: number } {
  let best = { x, z, s: Infinity };
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      const px = x + i * 6, pz = z + j * 6;
      if (edgeDistance(px, pz) < BATTLE_CLEAR + 6 || riverDistance(px, pz) < 16) continue;
      if (Math.hypot(px - CAMP.x, pz - CAMP.z) < CAMP.radius + 20 || Math.hypot(px - KHAN_HILL.x, pz - KHAN_HILL.z) < KHAN_HILL.radius + 12) continue;
      const s = slopeAt(px, pz);
      if (s < best.s) best = { x: px, z: pz, s };
    }
  }
  return best;
}

export class Herds {
  readonly group = new THREE.Group();
  private readonly horses: Crowd;
  private readonly herd: Figure[] = [];
  private readonly sheep: Flock;

  constructor(horse: BakedUnit) {
    this.group.name = 'herds';
    const random = seededRandom(1465);
    this.horses = new Crowd(horse, 48);
    const coats = [0x6b4a32, 0x3b2a20, 0x8a6a4a, 0xd8cfc0, 0x2a211c];
    for (const [cx, cz, n] of [[60, -168, 16], [-150, 40, 14], [168, 60, 12]] as const) {
      const p = pasture(cx, cz);
      for (let i = 0; i < n; i++) {
        const a = random() * Math.PI * 2;
        const d = Math.sqrt(random()) * 11;
        const x = p.x + Math.cos(a) * d * 1.3, z = p.z + Math.sin(a) * d;
        this.herd.push({
          x, z, y: heightAt(x, z), yaw: random() * Math.PI * 2, scale: 0.92 + random() * 0.16,
          clip: 'idle', time: random(), from: 0, blend: 0,
          tint: new THREE.Color(coats[Math.floor(random() * coats.length)]), shade: 0.85 + random() * 0.3,
        });
      }
    }
    const fold = (x: number, z: number, count: number, spread: number) => ({ ...pasture(x, z), count, spread });
    this.sheep = new Flock([fold(-60, 168, 40, 12), fold(110, -150, 34, 11)]);
    this.group.add(this.horses.group, this.sheep.mesh);
  }

  update(dt: number, camera: THREE.Vector3): void {
    this.sheep.update(dt);
    this.horses.begin();
    for (const h of this.herd) {
      h.time = (h.time + dt / this.horses.duration('idle')) % 1;
      this.horses.add(h, Math.hypot(h.x - camera.x, h.y - camera.y, h.z - camera.z), 70, true);
    }
    this.horses.end();
  }
}
