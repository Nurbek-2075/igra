import * as THREE from 'three';
import {
  createBlossomTexture,
  createCrownGeometry,
  createCrownMaterial,
  createRockGeometry,
  createSpruceGeometry,
  createSpruceMaterial,
  createTrunkGeometry,
} from '../models/trees';
import { CAMP, edgeDistance, heightAt, KHAN_HILL, riverDistance, slopeAt } from './height';
import { noise2, seededRandom } from './noise';

interface Spot {
  x: number;
  y: number;
  z: number;
  scale: number;
  tint: THREE.Color;
}

/** Ближе к центру ничего нет: там воюют отряды. */
export const BATTLE_CLEAR = 148;
const UP = new THREE.Vector3(0, 1, 0);

export function createFlora(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'flora';
  const random = seededRandom(1465);
  const nearCamp = (x: number, z: number) =>
    Math.hypot(x - CAMP.x, z - CAMP.z) < CAMP.radius + 12 || Math.hypot(x - KHAN_HILL.x, z - KHAN_HILL.z) < KHAN_HILL.radius + 4;

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], shadows: boolean, tilt = 0) => {
    if (spots.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const lean = new THREE.Quaternion();
    spots.forEach((s, i) => {
      q.setFromAxisAngle(UP, random() * Math.PI * 2);
      lean.setFromEuler(new THREE.Euler((random() - 0.5) * tilt, 0, (random() - 0.5) * tilt));
      m.compose(new THREE.Vector3(s.x, s.y, s.z), lean.multiply(q), new THREE.Vector3(s.scale, s.scale * (0.9 + random() * 0.25), s.scale));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, s.tint);
    });
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };

  // Тянь-шаньские ели на склонах вокруг поля.
  const near: Spot[] = [];
  const far: Spot[] = [];
  for (let i = 0; i < 40000 && near.length + far.length < 2500; i++) {
    const x = (random() - 0.5) * 860;
    const z = (random() - 0.5) * 860;
    const e = edgeDistance(x, z);
    if (e < 172 || e > 400 || nearCamp(x, z)) continue;
    const grove = noise2(x * 0.017, z * 0.017, 60);
    if (grove < (e < 225 ? 0.42 : 0.12)) continue;
    const y = heightAt(x, z);
    if (y > 60 + grove * 20 || slopeAt(x, z) > 0.95 || riverDistance(x, z) < 15) continue;
    const l = 0.8 + random() * 0.45;
    (e < 235 ? near : far).push({ x, y: y - 0.25, z, scale: 7 + random() * 7.5, tint: new THREE.Color(l * 0.95, l, l * 0.92) });
  }
  const spruce = createSpruceMaterial();
  add(createSpruceGeometry(7, 8), spruce, near, true, 0.06);
  add(createSpruceGeometry(4, 5), spruce, far, false, 0.06);

  // Ивы и тополя по берегу.
  const round: Spot[] = [];
  const tall: Spot[] = [];
  for (let i = 0; i < 6000 && round.length + tall.length < 95; i++) {
    const z = (random() - 0.5) * 420;
    const side = random() < 0.4 ? -1 : 1;
    const d = 13.5 + random() * 15;
    const x = 191 + side * d;
    if (riverDistance(x, z) < 12.5 || Math.abs(z) < 22 || noise2(x * 0.03, z * 0.03, 71) < 0.02) continue;
    const tint = new THREE.Color().lerpColors(new THREE.Color(0xc4d68e), new THREE.Color(0xf0c86a), random() ** 2);
    const isTall = random() < 0.4;
    (isTall ? tall : round).push({ x, y: heightAt(x, z) - 0.1, z, scale: isTall ? 10 + random() * 5 : 6 + random() * 4.5, tint });
  }
  const white = new THREE.Color(0xffffff);
  const crown = createCrownMaterial();
  add(createTrunkGeometry(), new THREE.MeshStandardMaterial({ color: 0x857a68, roughness: 1 }), [...round, ...tall].map((s) => ({ ...s, tint: white })), true);
  add(createCrownGeometry(100, 1), crown, round, true);
  add(createCrownGeometry(90, 1.7), crown, tall, true);

  // Камни только по краям поля.
  const rockMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  for (const seed of [3, 14, 27]) {
    const rocks: Spot[] = [];
    for (let i = 0; i < 9000 && rocks.length < 110; i++) {
      const x = (random() - 0.5) * 480;
      const z = (random() - 0.5) * 480;
      const e = edgeDistance(x, z);
      const d = riverDistance(x, z);
      const bank = d > 9 && d < 13.5;
      if (e < BATTLE_CLEAR || nearCamp(x, z) || (!bank && noise2(x * 0.025, z * 0.025, 80 + seed) < 0.25) || (bank && random() > 0.4)) continue;
      const big = bank ? 0.25 + random() * 0.6 : 0.35 + random() ** 3 * 2.8;
      const l = 0.8 + random() * 0.35;
      rocks.push({ x, y: heightAt(x, z) - big * 0.12, z, scale: big, tint: new THREE.Color(l, l * 0.98, l * 0.94) });
    }
    add(createRockGeometry(seed), rockMaterial, rocks, true, 0.5);
  }

  // Мелкие камни россыпью по краю поля.
  const pebbles: Spot[] = [];
  for (let i = 0; i < 12000 && pebbles.length < 260; i++) {
    const x = (random() - 0.5) * 540;
    const z = (random() - 0.5) * 540;
    const e = edgeDistance(x, z);
    if (e < BATTLE_CLEAR || e > 265 || nearCamp(x, z) || riverDistance(x, z) < 9 || noise2(x * 0.04, z * 0.04, 91) < 0.15) continue;
    const l = 0.75 + random() * 0.35;
    const big = 0.14 + random() ** 2 * 0.4;
    pebbles.push({ x, y: heightAt(x, z) - big * 0.2, z, scale: big, tint: new THREE.Color(l, l * 0.97, l * 0.92) });
  }
  add(createRockGeometry(41), rockMaterial, pebbles, false, 0.6);

  // Кусты таволги и караганы на краю степи. Дорога каравана (z около 0) остаётся чистой.
  const bushes: Spot[] = [];
  for (let i = 0; i < 12000 && bushes.length < 190; i++) {
    const x = (random() - 0.5) * 520;
    const z = (random() - 0.5) * 520;
    const e = edgeDistance(x, z);
    if (e < BATTLE_CLEAR + 4 || e > 235 || nearCamp(x, z) || riverDistance(x, z) < 13 || Math.abs(z) < 16) continue;
    if (noise2(x * 0.02, z * 0.02, 97) < 0.2) continue;
    const dry = random();
    const tint = new THREE.Color().lerpColors(new THREE.Color(0x6f8a4a), new THREE.Color(0xb49a5a), dry * dry);
    bushes.push({ x, y: heightAt(x, z) - 0.25, z, scale: 1.1 + random() * 1.3, tint });
  }
  add(createCrownGeometry(60, 0.55), crown, bushes, true, 0.1);

  // Редкие низкие кусты и камни внутри поля. Середина, где сходятся отряды, дорога каравана и ставка — чистые.
  const fieldBushes: Spot[] = [];
  const fieldStones: Spot[] = [];
  for (let i = 0; i < 20000 && (fieldBushes.length < 70 || fieldStones.length < 160); i++) {
    const x = (random() - 0.5) * 300;
    const z = (random() - 0.5) * 300;
    const e = edgeDistance(x, z);
    if (e < 40 || e > BATTLE_CLEAR || nearCamp(x, z) || riverDistance(x, z) < 12 || Math.abs(z - Math.sin(x * 0.02) * 5) < 14) continue;
    const core = Math.abs(x) < 72 && Math.abs(z) < 62;
    const y = heightAt(x, z);
    if (!core && fieldBushes.length < 70 && noise2(x * 0.03, z * 0.03, 113) > 0.3) {
      const tint = new THREE.Color().lerpColors(new THREE.Color(0x6b8546), new THREE.Color(0xa8925a), random() ** 2);
      fieldBushes.push({ x, y: y - 0.2, z, scale: 0.7 + random() * 0.6, tint });
    } else if (fieldStones.length < 160 && noise2(x * 0.05, z * 0.05, 127) > 0.25) {
      const l = 0.75 + random() * 0.3;
      const big = 0.12 + random() ** 2 * 0.3;
      fieldStones.push({ x, y: y - big * 0.2, z, scale: big, tint: new THREE.Color(l, l * 0.97, l * 0.92) });
    }
  }
  add(createCrownGeometry(60, 0.55), crown, fieldBushes, true, 0.1);

  // Валуны и выходы породы на предгорьях: группами, с лишайником.
  const boulders: Spot[] = [];
  for (let i = 0; i < 30000 && boulders.length < 220; i++) {
    const x = (random() - 0.5) * 600;
    const z = (random() - 0.5) * 600;
    const e = edgeDistance(x, z);
    const s = slopeAt(x, z);
    if (e < BATTLE_CLEAR + 6 || e > 290 || nearCamp(x, z) || riverDistance(x, z) < 11 || s < 0.08 || s > 0.75) continue;
    if (noise2(x * 0.018, z * 0.018, 141) < 0.35) continue;
    const l = 0.72 + random() * 0.3;
    const lichen = random() < 0.35 ? new THREE.Color(l * 0.95, l * 0.97, l * 0.72) : new THREE.Color(l, l * 0.97, l * 0.93);
    const big = 1.2 + random() ** 2 * 3.4;
    boulders.push({ x, y: heightAt(x, z) - big * 0.3, z, scale: big, tint: lichen });
  }
  add(createRockGeometry(67), rockMaterial, boulders, true, 0.7);

  // Дикая яблоня Сиверса — Жетісу родина яблок. Весной рощи в бело-розовом цвету.
  const apples: Spot[] = [];
  for (let i = 0; i < 30000 && apples.length < 90; i++) {
    const x = (random() - 0.5) * 520;
    const z = (random() - 0.5) * 520;
    const e = edgeDistance(x, z);
    const y = heightAt(x, z);
    if (e < BATTLE_CLEAR + 10 || e > 232 || nearCamp(x, z) || riverDistance(x, z) < 16 || y < 2 || y > 34 || slopeAt(x, z) > 0.45 || Math.abs(z) < 18) continue;
    if (noise2(x * 0.022, z * 0.022, 151) < 0.42) continue;
    const bloom = random();
    const tint = new THREE.Color().setScalar(0.88 + bloom * 0.12);
    apples.push({ x, y: y - 0.1, z, scale: 3.6 + random() * 2.2, tint });
  }
  add(createTrunkGeometry(), new THREE.MeshStandardMaterial({ color: 0x6f604f, roughness: 1 }), apples.map((s) => ({ ...s, tint: white })), true);
  add(createCrownGeometry(100, 0.9), createCrownMaterial(createBlossomTexture()), apples, true);
  add(createRockGeometry(53), rockMaterial, fieldStones, false, 0.6);
  return group;
}
