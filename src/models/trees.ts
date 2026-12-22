import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addWind } from '../world/shared';
import { seededRandom } from '../world/noise';

function paint(geometry: THREE.BufferGeometry, color: (x: number, y: number, z: number) => THREE.Color) {
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    color(pos.getX(i), pos.getY(i), pos.getZ(i)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Тянь-шаньская ель: узкая, с зубчатыми ярусами. Высота около 1, масштабируется при расстановке. */
export function createSpruceGeometry(tiers: number, teeth: number): THREE.BufferGeometry {
  const random = seededRandom(5);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.014, 0.024, 0.2, 5, 1, true).translate(0, 0.08, 0).toNonIndexed();
  trunk.deleteAttribute('uv');
  parts.push(paint(trunk, () => new THREE.Color(0x4a3526)));

  const inner = new THREE.Color(0x14281c);
  const outer = new THREE.Color(0x3f6b3c);
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers;
    const base = 0.12 + k * 0.76;
    const radius = 0.185 * (1 - k * 0.86);
    const top = base + 0.3 * (1 - k * 0.45);
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const ring: THREE.Vector3[] = [];
    const spin = random() * 6;
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2 + spin;
      const out = i % 2 === 0;
      const r = radius * (out ? 0.92 + random() * 0.2 : 0.62);
      ring.push(new THREE.Vector3(Math.cos(a) * r, base - (out ? 0.035 : -0.01), Math.sin(a) * r));
    }
    const c = new THREE.Color();
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      const verts = [new THREE.Vector3(0, top, 0), ring[next], ring[i]];
      for (const v of verts) {
        pos.push(v.x, v.y, v.z);
        const n = new THREE.Vector3(v.x, radius * 0.75, v.z).normalize();
        nor.push(n.x, n.y, n.z);
        const lit = v === verts[0] ? 0.12 : (v === ring[i] ? i : next) % 2 === 0 ? 1 : 0.32;
        c.lerpColors(inner, outer, lit * (0.75 + k * 0.3));
        col.push(c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export function createSpruceMaterial(): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  addWind(material, 'igra-spruce', 0.012);
  return material;
}

/** Ствол и ветви лиственного дерева, высота около 1. */
export function createTrunkGeometry(): THREE.BufferGeometry {
  const random = seededRandom(9);
  const parts = [new THREE.CylinderGeometry(0.022, 0.042, 0.5, 7, 3).translate(0, 0.22, 0)];
  for (let i = 0; i < 5; i++) {
    const branch = new THREE.CylinderGeometry(0.007, 0.017, 0.36, 5).translate(0, 0.18, 0);
    branch.rotateZ(0.45 + random() * 0.35);
    branch.rotateY((i / 5) * Math.PI * 2 + random());
    branch.translate(0, 0.32 + random() * 0.14, 0);
    parts.push(branch);
  }
  return mergeGeometries(parts);
}

/** Крона из карточек с листьями: пышная и дешёвая. */
export function createCrownGeometry(cards: number, stretch: number): THREE.BufferGeometry {
  const random = seededRandom(Math.round(stretch * 100));
  const parts: THREE.BufferGeometry[] = [];
  const lobes = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    const spread = i === 0 ? 0 : 0.13;
    return new THREE.Vector3(Math.cos(a) * spread, 0.66 + (random() - 0.35) * 0.24 * stretch, Math.sin(a) * spread);
  });
  const centre = new THREE.Vector3(0, 0.6, 0);
  const dark = new THREE.Color(0x4a6130);
  const light = new THREE.Color(0xffffff);
  for (let i = 0; i < cards; i++) {
    const lobe = lobes[i % lobes.length];
    const dir = new THREE.Vector3(random() * 2 - 1, random() * 1.8 - 0.75, random() * 2 - 1).normalize();
    const p = lobe.clone().addScaledVector(dir, 0.17 * (0.55 + random() * 0.5));
    p.y = centre.y + (p.y - centre.y) * stretch;
    const size = 0.15 + random() * 0.09;
    const card = new THREE.PlaneGeometry(size, size);
    card.rotateZ(random() * 6);
    card.lookAt(dir.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.9)));
    card.translate(p.x, p.y, p.z);
    const n = p.clone().sub(centre).setY((p.y - centre.y) / stretch + 0.1).normalize();
    const nor = card.attributes.normal as THREE.BufferAttribute;
    for (let v = 0; v < nor.count; v++) nor.setXYZ(v, n.x, n.y, n.z);
    const lit = THREE.MathUtils.clamp(0.35 + n.y * 0.4 + p.distanceTo(centre) * 1.1, 0, 1);
    const c = new THREE.Color().lerpColors(dark, light, lit);
    parts.push(paint(card, () => c));
  }
  return mergeGeometries(parts);
}

function createLeafTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(31);
  for (let i = 0; i < 70; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * size * 0.4;
    ctx.save();
    ctx.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r);
    ctx.rotate(random() * 6.3);
    const l = 0.55 + random() * 0.45;
    ctx.fillStyle = `rgb(${120 * l + 30}, ${150 * l + 40}, ${62 * l + 10})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Цветущая крона дикой яблони: бело-розовые лепестки и редкие листья. */
export function createBlossomTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(37);
  for (let i = 0; i < 90; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * size * 0.4;
    ctx.save();
    ctx.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r);
    ctx.rotate(random() * 6.3);
    const leaf = random() < 0.22;
    const l = 0.8 + random() * 0.2;
    ctx.fillStyle = leaf ? `rgb(${110 * l}, ${145 * l}, ${70 * l})` : random() < 0.5 ? `rgb(${250 * l}, ${236 * l}, ${240 * l})` : `rgb(${246 * l}, ${196 * l}, ${212 * l})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, leaf ? 9 : 6.5, leaf ? 4.4 : 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCrownMaterial(map: THREE.Texture = createLeafTexture()): THREE.Material {
  const material = new THREE.MeshStandardMaterial({
    map,
    vertexColors: true,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
  });
  addWind(material, 'igra-crown', 0.022);
  const wind = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    wind.call(material, shader, renderer);
    // Крона освещается как цельный объём, а не как набор плоскостей.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
    );
  };
  return material;
}

export function createRockGeometry(seed: number): THREE.BufferGeometry {
  const random = seededRandom(seed);
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const planes = Array.from({ length: 9 }, () => ({
    n: new THREE.Vector3(random() * 2 - 1, random() * 1.6 - 0.5, random() * 2 - 1).normalize(),
    d: 0.62 + random() * 0.26,
  }));
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Срезаем шар плоскостями: получаются естественные сколы.
    for (const p of planes) {
      const over = v.dot(p.n) - p.d;
      if (over > 0) v.addScaledVector(p.n, -over);
    }
    pos.setXYZ(i, v.x * 1.15, v.y * 0.72, v.z);
  }
  g.computeVertexNormals();
  const top = new THREE.Color(0xb3ab9b);
  const low = new THREE.Color(0x6a645c);
  return paint(g, (_x, y) => new THREE.Color().lerpColors(low, top, THREE.MathUtils.clamp(y * 0.9 + 0.5, 0, 1)));
}
