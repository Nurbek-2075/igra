import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDoorTexture, createRoofTexture, createWallTexture, FELT } from './ornament';

/** Размеры юрты в метрах при масштабе 1. */
export const YURT = { radius: 3.1, wall: 1.75, top: 3.45, ring: 0.62 } as const;

const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.8 });
const redWood = new THREE.MeshStandardMaterial({ color: 0x9c3322, roughness: 0.7 });
const rope = new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 1 });
/** Свет очага изнутри. */
const yurtGlow = new THREE.MeshStandardMaterial({ color: 0x1a0f08, emissive: 0xff8a34, emissiveIntensity: 0.35 });

function roofPoint(t: number): THREE.Vector2 {
  // Уық выходит из стены круто и ложится к шаңыраку: характерный купол казахской юрты.
  const r = THREE.MathUtils.lerp(YURT.radius + 0.1, YURT.ring, t);
  const y = YURT.wall - 0.06 + (YURT.top - YURT.wall) * Math.sin(t * Math.PI * 0.5) ** 0.92;
  return new THREE.Vector2(r, y);
}

const geometry = (() => {
  const wallProfile = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return new THREE.Vector2(YURT.radius + Math.sin(t * Math.PI) * 0.09, -0.15 + t * (YURT.wall + 0.15));
  });
  const wall = new THREE.LatheGeometry(wallProfile, 64);
  // Войлок лежит мягкими волнами на решётке кереге.
  const wp = wall.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < wp.count; i++) {
    const a = Math.atan2(wp.getX(i), wp.getZ(i));
    const k = 1 + Math.sin(a * 24) * 0.006 + Math.sin(a * 7 + wp.getY(i)) * 0.006;
    wp.setX(i, wp.getX(i) * k);
    wp.setZ(i, wp.getZ(i) * k);
  }
  wall.computeVertexNormals();

  const roof = new THREE.LatheGeometry(Array.from({ length: 15 }, (_, i) => roofPoint(i / 14)), 64);

  const ropes: THREE.BufferGeometry[] = [];
  for (const y of [0.55, 1.12]) {
    ropes.push(new THREE.TorusGeometry(YURT.radius + 0.1, 0.028, 5, 64).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    const twist = i % 2 ? 0.3 : -0.3;
    const points = Array.from({ length: 9 }, (_, k) => {
      const t = k / 8;
      const p = roofPoint(t);
      const b = a + twist * (t - 0.5);
      return new THREE.Vector3(Math.sin(b) * (p.x + 0.03), p.y + 0.035, Math.cos(b) * (p.x + 0.03));
    });
    ropes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 10, 0.022, 4));
  }

  // Шаңырақ: обод и две перекрещенные связки изогнутых жердей.
  const ring: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(YURT.ring, 0.085, 8, 36).rotateX(Math.PI / 2).translate(0, YURT.top, 0),
  ];
  for (const turn of [0, Math.PI / 2]) {
    for (const offset of [-0.17, 0, 0.17]) {
      const half = Math.sqrt(YURT.ring ** 2 - offset ** 2);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-half, YURT.top, offset),
        new THREE.Vector3(0, YURT.top + 0.42, offset),
        new THREE.Vector3(half, YURT.top, offset),
      );
      ring.push(new THREE.TubeGeometry(curve, 10, 0.032, 5).rotateY(turn));
    }
  }

  const z = YURT.radius + 0.12;
  const frame = mergeGeometries([
    new THREE.BoxGeometry(0.15, 1.72, 0.24).translate(-0.62, 0.8, z),
    new THREE.BoxGeometry(0.15, 1.72, 0.24).translate(0.62, 0.8, z),
    new THREE.BoxGeometry(1.5, 0.17, 0.27).translate(0, 1.68, z),
    new THREE.BoxGeometry(1.4, 0.12, 0.34).translate(0, 0.04, z),
  ]);

  return {
    wall,
    roof,
    ropes: mergeGeometries(ropes),
    ring: mergeGeometries(ring),
    frame,
    door: new THREE.PlaneGeometry(1.1, 1.52).translate(0, 0.84, z + 0.03),
    gap: new THREE.PlaneGeometry(1.24, 1.66).translate(0, 0.84, z - 0.02),
    hole: new THREE.CircleGeometry(YURT.ring, 24).rotateX(-Math.PI / 2).translate(0, YURT.top - 0.04, 0),
    // Түндік: войлок, прикрывающий половину шаңырака.
    flap: new THREE.SphereGeometry(YURT.ring + 0.12, 16, 6, Math.PI, Math.PI, 0, Math.PI / 2).scale(1, 0.46, 1).translate(0, YURT.top + 0.01, 0),
  };
})();

const materials = new Map<string, { wall: THREE.Material; roof: THREE.Material; door: THREE.Material; flap: THREE.Material }>();

function feltMaterials(accent: string) {
  let set = materials.get(accent);
  if (!set) {
    const felt = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.96, side: THREE.DoubleSide });
    set = {
      wall: felt(createWallTexture(accent)),
      roof: felt(createRoofTexture(accent)),
      door: felt(createDoorTexture(accent)),
      flap: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.95, side: THREE.DoubleSide }),
    };
    materials.set(accent, set);
  }
  return set;
}

/**
 * Казахская юрта. Дверь смотрит на +Z, начало координат на земле в центре.
 * Геометрия и материалы общие, поэтому новые юрты почти ничего не стоят.
 */
export function createYurt(accent: string = FELT.madder): THREE.Group {
  const m = feltMaterials(accent);
  const group = new THREE.Group();
  group.name = 'yurt';
  const add = (g: THREE.BufferGeometry, material: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(geometry.wall, m.wall);
  add(geometry.roof, m.roof);
  add(geometry.ropes, rope, false);
  add(geometry.ring, redWood);
  add(geometry.frame, wood);
  add(geometry.gap, yurtGlow, false);
  add(geometry.door, m.door, false);
  add(geometry.hole, yurtGlow, false);
  add(geometry.flap, m.flap);
  return group;
}
