import * as THREE from 'three';
import type { CartState, SquadState } from '../core/types';
import { heightAt } from '../world/height';

/** Место воина в строю 5 на 4, в осях отряда: x вправо, z вперёд. */
export function slot(index: number, spacing: number): { x: number; z: number } {
  return { x: ((index % 5) - 2) * spacing, z: (1.5 - Math.floor(index / 5)) * spacing };
}

/** Запасной показ войска столбиками: работает, пока настоящие модели грузятся или не открылись. */
export class Columns {
  readonly group = new THREE.Group();
  private readonly men: THREE.InstancedMesh;
  private readonly carts: THREE.InstancedMesh;

  constructor() {
    this.men = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.4, 1.8, 8).translate(0, 0.9, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 400);
    this.carts = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 2.2, 4).translate(0, 1.1, 0), new THREE.MeshStandardMaterial({ color: 0xe0d5bb }), 4);
    for (const m of [this.men, this.carts]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.sync([], []);
  }

  sync(squads: readonly SquadState[], carts: readonly CartState[]): void {
    const m = new THREE.Matrix4();
    const own = new THREE.Color(0x4aa3d8);
    const enemy = new THREE.Color(0x6e1f2b);
    let n = 0;
    for (const s of squads) {
      const sin = Math.sin(s.facing);
      const cos = Math.cos(s.facing);
      for (let i = 0; i < s.alive && n < 400; i++) {
        const p = slot(i, 2.4);
        const x = s.x + p.x * cos + p.z * sin;
        const z = s.z - p.x * sin + p.z * cos;
        this.men.setMatrixAt(n, m.makeTranslation(x, heightAt(x, z), z));
        this.men.setColorAt(n++, s.side === 'khanate' ? own : enemy);
      }
    }
    this.men.count = n;
    this.men.instanceMatrix.needsUpdate = true;
    if (this.men.instanceColor) this.men.instanceColor.needsUpdate = true;
    let c = 0;
    for (const cart of carts) {
      if (cart.status === 'lost' || c >= 4) continue;
      m.makeRotationY(cart.facing).setPosition(cart.x, heightAt(cart.x, cart.z), cart.z);
      this.carts.setMatrixAt(c++, m);
    }
    this.carts.count = c;
    this.carts.instanceMatrix.needsUpdate = true;
  }
}
