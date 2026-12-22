import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from '../world/height';
import { seededRandom } from '../world/noise';
import { pole } from './cart';
import { createFeltTexture } from './ornament';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Одна сетка из частей разного цвета. */
function painted(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([source, hex]) => {
    const g = source.index ? source.toNonIndexed() : source;
    g.deleteAttribute('uv');
    const c = new THREE.Color(hex);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }));
}

/** Қазан на треноге. Костёр под ним зажигает ставка: точка огня — начало координат. */
export function createQazan(): THREE.Group {
  const group = new THREE.Group();
  const legs = [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    return pole(v(Math.cos(a) * 1.25, -0.1, Math.sin(a) * 1.25), v(Math.cos(a) * -0.08, 2.5, Math.sin(a) * -0.08), 0.045);
  });
  const logs = [0, 1, 2, 3, 4].map((i) => {
    const a = (i / 5) * Math.PI * 2;
    return pole(v(Math.cos(a) * 0.65, 0.04, Math.sin(a) * 0.65), v(Math.cos(a) * 0.05, 0.26, Math.sin(a) * 0.05), 0.06);
  });
  const wood = new THREE.Mesh(mergeGeometries([...legs, ...logs]), new THREE.MeshStandardMaterial({ color: 0x5d4330, roughness: 0.95 }));
  // Чугунный котёл: половина шара с широким краем и ушками.
  const pot = new THREE.SphereGeometry(0.62, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.8, 1).translate(0, 1.32, 0);
  const rim = new THREE.TorusGeometry(0.63, 0.045, 6, 24).rotateX(Math.PI / 2).translate(0, 1.32, 0);
  const ears = [0, 1].map((i) => new THREE.TorusGeometry(0.1, 0.025, 5, 10).translate(i ? 0.72 : -0.72, 1.32, 0));
  const chains = [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    return pole(v(Math.cos(a) * 0.62, 1.34, Math.sin(a) * 0.62), v(0, 2.36, 0), 0.014);
  });
  const iron = new THREE.Mesh(mergeGeometries([pot, rim, ...ears, ...chains].map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
    return out;
  })), new THREE.MeshStandardMaterial({ color: 0x24211f, roughness: 0.6, metalness: 0.45, side: THREE.DoubleSide }));
  const broth = new THREE.Mesh(new THREE.CircleGeometry(0.58, 20).rotateX(-Math.PI / 2).translate(0, 1.24, 0), new THREE.MeshStandardMaterial({ color: 0xb48a55, roughness: 0.5 }));
  for (const m of [wood, iron]) m.castShadow = true;
  group.add(wood, iron, broth);
  return group;
}

function sheepGeometry(): THREE.BufferGeometry {
  const ball = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    return new THREE.SphereGeometry(r, 9, 7).scale(sx, sy, sz).translate(x, y, z);
  };
  const wool = 0xe2d8c4;
  const dark = 0x33271f;
  const parts: [THREE.BufferGeometry, number][] = [
    [ball(0.36, 0.92, 0.86, 1.3, 0, 0.62, 0), wool],
    // Курдюк: казахская овца жирнохвостая.
    [ball(0.2, 1.15, 0.9, 0.8, 0, 0.62, -0.5), wool],
    [ball(0.17, 0.8, 0.85, 1.1, 0, 0.72, 0.48), wool],
    [ball(0.12, 0.8, 0.9, 1.6, 0, 0.66, 0.68), dark],
  ];
  for (const x of [-0.17, 0.17]) {
    for (const z of [-0.28, 0.28]) parts.push([new THREE.CylinderGeometry(0.045, 0.035, 0.42, 5).translate(x, 0.2, z), dark]);
    parts.push([new THREE.ConeGeometry(0.035, 0.16, 4).rotateZ(x > 0 ? -1.9 : 1.9).translate(x * 0.85, 0.72, 0.56), dark]);
  }
  return painted(parts);
}

/** Отара: овцы медленно бродят вокруг своих мест. Рисуется одним вызовом. */
export class Flock {
  readonly mesh: THREE.InstancedMesh;
  private readonly sheep: { x: number; z: number; r: number; phase: number; pace: number; size: number }[] = [];
  private readonly helper = new THREE.Object3D();
  private time = 0;

  constructor(places: readonly { x: number; z: number; count: number; spread: number }[]) {
    const random = seededRandom(515);
    for (const p of places) {
      for (let i = 0; i < p.count; i++) {
        const a = random() * Math.PI * 2;
        const d = Math.sqrt(random()) * p.spread;
        this.sheep.push({ x: p.x + Math.cos(a) * d * 1.4, z: p.z + Math.sin(a) * d, r: 0.8 + random() * 1.6, phase: random() * 100, pace: (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.06), size: random() < 0.25 ? 0.62 : 0.92 + random() * 0.2 });
      }
    }
    this.mesh = new THREE.InstancedMesh(sheepGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), this.sheep.length);
    const tones = [0xffffff, 0xffffff, 0xf2e6d2, 0x8f7359, 0x4b3a2f];
    this.sheep.forEach((_, i) => this.mesh.setColorAt(i, new THREE.Color(tones[Math.floor(random() * tones.length)])));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.update(0);
    this.mesh.computeBoundingSphere();
    this.mesh.boundingSphere!.radius += 4;
  }

  update(dt: number): void {
    this.time += dt;
    const o = this.helper;
    this.sheep.forEach((s, i) => {
      // Часть времени овца идёт, часть щиплет траву на месте.
      const t = this.time * s.pace * 2 + s.phase;
      const a = t + Math.sin(t * 2.3) * 0.42;
      const x = s.x + Math.cos(a) * s.r;
      const z = s.z + Math.sin(a) * s.r;
      const dir = Math.sign(s.pace);
      o.position.set(x, heightAt(x, z), z);
      o.rotation.set(0.05 + 0.05 * Math.sin(t * 5), Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir), 0);
      o.scale.setScalar(s.size);
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Балбал: каменный воин с чашей у пояса, какие стоят в Жетісу с тюркских времён. */
function balbalGeometry(): THREE.BufferGeometry {
  const g = (source: THREE.BufferGeometry, hex = 0x9a9488): [THREE.BufferGeometry, number] => [source, hex];
  // Плоская каменная плита с покатыми плечами: шеи у балбалов почти нет.
  const outline = [[0.3, -0.25], [0.33, 0.1], [0.34, 0.6], [0.37, 1], [0.35, 1.16], [0.25, 1.28], [0.16, 1.34]].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(outline, 14).scale(1, 1, 0.6);
  const head = new THREE.SphereGeometry(0.24, 14, 10).scale(0.95, 1.25, 0.8).translate(0, 1.52, 0);
  // Камень неровный: сколы и выветренные места.
  for (const part of [body, head]) {
    const p = part.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + Math.sin(p.getY(i) * 9 + p.getX(i) * 13) * 0.03 + Math.sin(p.getY(i) * 23 + p.getZ(i) * 17) * 0.02;
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    part.computeVertexNormals();
  }
  const parts = [
    g(body),
    g(head),
    // Лицо: брови с носом, усы, глаза.
    g(new THREE.BoxGeometry(0.29, 0.035, 0.07).translate(0, 1.62, 0.17), 0xaaa498),
    g(new THREE.BoxGeometry(0.05, 0.17, 0.09).translate(0, 1.54, 0.19), 0xaaa498),
    g(new THREE.BoxGeometry(0.2, 0.035, 0.05).translate(0, 1.42, 0.185), 0x7d776c),
    ...[-0.085, 0.085].map((x) => g(new THREE.BoxGeometry(0.07, 0.025, 0.03).translate(x, 1.57, 0.185), 0x5f5a52)),
    // Руки держат чашу, ниже пояс.
    ...[-1, 1].map((s) => g(pole(v(s * 0.33, 1.02, 0.08), v(s * 0.07, 0.82, 0.25), 0.055), 0xa39d91)),
    g(new THREE.CylinderGeometry(0.085, 0.055, 0.15, 8).translate(0, 0.86, 0.25), 0xb0aa9e),
    g(new THREE.CylinderGeometry(0.352, 0.356, 0.07, 9).scale(1, 1, 0.64).translate(0, 0.56, 0), 0x7d776c),
  ];
  return painted(parts.map(([geometry, hex]) => {
    const out = geometry.index ? geometry.toNonIndexed() : geometry;
    return [out, hex];
  }));
}

/** Каменные воины по краям поля: группами, лицом на восток. */
export function createBalbals(): THREE.InstancedMesh {
  const spots = [
    [-74, 70, 1.25], [-79, 74, 1.05], [-70, 76, 0.95],
    [66, -74, 1.2], [72, -71, 1], [61, -79, 0.9],
    [112, 44, 1.15], [117, 49, 0.95],
    [-150, 8, 1.1], [-155, 13, 0.95],
  ];
  const mesh = new THREE.InstancedMesh(balbalGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97 }), spots.length);
  const o = new THREE.Object3D();
  const random = seededRandom(552);
  spots.forEach(([x, z, size], i) => {
    o.position.set(x, heightAt(x, z) - 0.05, z);
    o.rotation.set((random() - 0.5) * 0.12, Math.PI / 2 + (random() - 0.5) * 0.4, (random() - 0.5) * 0.16);
    o.scale.setScalar(size);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Белый войлок «ақ киіз»: на нём провозглашали хана. Лежит по земле. */
export function createWhiteFelt(x: number, z: number, width: number, depth: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(width, depth, 24, 16).rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(x + p.getX(i), z + p.getZ(i)) + 0.09);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: createFeltTexture(), roughness: 1, side: THREE.DoubleSide }));
  mesh.position.set(x, 0, z);
  mesh.receiveShadow = true;
  return mesh;
}
