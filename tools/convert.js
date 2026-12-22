// Переводит скачанные .dae в .glb для игры. Запуск: npm run dev, затем /tools/convert.html
// Модели: 0 A.D. и Terra Magna, CC BY-SA 3.0. Авторы и условия: public/models/LICENSE.txt
import * as THREE from 'three';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawHorn } from '../src/models/ornament.ts';
import * as kazakh from './kazakh.js';

const SRC = '/assets-src/';
/** Метров в одной единице 0 A.D.: конь выходит 1,6 м в холке, воин 1,8 м. */
const UNIT = 0.42;
const FRAMES = 16;
const ATLAS = 1024;

// Исходники смотрят на −Y, вверх Z. В игре вверх Y, вперёд +Z.
const TO_GAME = new THREE.Matrix4().makeScale(UNIT, UNIT, UNIT).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
const UNSCALE = new THREE.Matrix4().makeScale(1 / UNIT, 1 / UNIT, 1 / UNIT);

const cache = new Map();
async function load(file) {
  if (!cache.has(file)) cache.set(file, new ColladaLoader().loadAsync(SRC + file).then((c) => {
    c.scene.scale.setScalar(1);
    c.scene.rotation.set(0, 0, 0);
    c.scene.updateMatrixWorld(true);
    return c.scene;
  }));
  return cache.get(file);
}

const findMesh = (root) => {
  let mesh;
  root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  return mesh;
};

/** Положения костей в любой момент движения. */
async function sampler(file) {
  const root = await load(file);
  const clip = root.animations[0];
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  return {
    duration: clip.duration,
    at(time) {
      mixer.setTime(Math.min(Math.max(time, 0), clip.duration - 1e-4));
      root.updateMatrixWorld(true);
      const bones = new Map();
      root.traverse((o) => { if (o.isBone) bones.set(o.name, o.matrixWorld.clone()); });
      return bones;
    },
  };
}

/** Пиксели PNG без потери цвета там, где прозрачность равна нулю: в 0 A.D. это маска цвета войска. */
async function pixels(file, size) {
  const blob = await (await fetch(SRC + 'textures/skins/' + file)).blob();
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'high' });
  const gl = new OffscreenCanvas(4, 4).getContext('webgl2');
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const data = new Uint8ClampedArray(size[0] * size[1] * 4);
  gl.readPixels(0, 0, size[0], size[1], gl.RGBA, gl.UNSIGNED_BYTE, data);
  return data;
}

/** Общая картинка для всех частей воина: тогда он рисуется одним вызовом. */
class Atlas {
  constructor() {
    this.color = new OffscreenCanvas(ATLAS, ATLAS);
    this.mask = new OffscreenCanvas(ATLAS, ATLAS);
    this.c = this.color.getContext('2d');
    this.m = this.mask.getContext('2d');
    this.m.fillRect(0, 0, ATLAS, ATLAS);
    this.x = 0;
    this.y = 0;
    this.row = 0;
  }
  place(w, h) {
    if (this.x + w > ATLAS) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    const r = { x: this.x, y: this.y, w, h };
    this.x += w + 4;
    this.row = Math.max(this.row, h);
    if (this.y + h > ATLAS) throw new Error('Атлас переполнен');
    return r;
  }
  /** cloth — насколько вся ткань принимает цвет войска, 0–1. */
  async image(file, size, cloth, useAlpha, steel = 0) {
    const r = this.place(...size);
    const src = await pixels(file, size);
    const color = new ImageData(...size);
    const mask = new ImageData(...size);
    for (let i = 0; i < src.length; i += 4) {
      const team = useAlpha ? 1 - src[i + 3] / 255 : 0;
      const v = Math.max(cloth, team) * 255;
      // steel: цветная шнуровка доспеха уходит в серое железо, как у кольчуги.
      const grey = (src[i] * 0.4 + src[i + 1] * 0.45 + src[i + 2] * 0.15) * 1.25;
      color.data.set([0, 1, 2].map((k) => src[i + k] + (grey * [0.94, 0.99, 1.06][k] - src[i + k]) * steel).concat(255), i);
      mask.data.set([v, v, v, 255], i);
    }
    this.c.putImageData(color, r.x, r.y);
    this.m.putImageData(mask, r.x, r.y);
    return r;
  }
  paint(w, h, draw) {
    const r = this.place(w, h);
    this.c.save(); this.m.save();
    this.c.translate(r.x, r.y); this.m.translate(r.x, r.y);
    draw(this.c, this.m, w, h);
    this.c.restore(); this.m.restore();
    return r;
  }
}

function remapUv(geometry, r) {
  const uv = geometry.attributes.uv;
  for (let t = 0; t < uv.count; t += 3) {
    const u0 = Math.floor(Math.min(uv.getX(t), uv.getX(t + 1), uv.getX(t + 2)) + 1e-3);
    const v0 = Math.floor(Math.min(uv.getY(t), uv.getY(t + 1), uv.getY(t + 2)) + 1e-3);
    for (let i = t; i < t + 3; i++) {
      const u = THREE.MathUtils.clamp(uv.getX(i) - u0, 0.004, 0.996);
      const v = THREE.MathUtils.clamp(uv.getY(i) - v0, 0.004, 0.996);
      uv.setXY(i, (r.x + u * r.w) / ATLAS, 1 - (r.y + (1 - v) * r.h) / ATLAS);
    }
  }
}

/** Предметы без готовой текстуры: цвет берём по положению точки. */
function projectUv(geometry, r, pick) {
  const pos = geometry.attributes.position;
  const box = new THREE.Box3().setFromBufferAttribute(pos);
  const size = box.getSize(new THREE.Vector3());
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(box.min).divide(size);
    const [u, v] = pick(p, size);
    uv[i * 2] = (r.x + THREE.MathUtils.clamp(u, 0.02, 0.98) * r.w) / ATLAS;
    uv[i * 2 + 1] = 1 - (r.y + (1 - THREE.MathUtils.clamp(v, 0.02, 0.98)) * r.h) / ATLAS;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const swatch = (colors) => (c, _m, w, h) => colors.forEach((col, i) => { c.fillStyle = col; c.fillRect(0, (i * h) / colors.length, w, h / colors.length); });

/** Қалқан: кожаный круглый щит с железными бляхами и рогами по кругу. */
function shieldFace(c, m, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const disc = (ctx, x, y, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, (r * w) / 2, 0, 7); ctx.fill(); };
  c.fillStyle = '#4a2f1c'; c.fillRect(0, 0, w, h);
  disc(c, cx, cy, 1, '#54585c'); disc(c, cx, cy, 0.93, '#5a3921');
  disc(c, cx, cy, 0.86, '#cfc6b2'); disc(m, cx, cy, 0.86, '#fff');
  disc(c, cx, cy, 0.4, '#a87a2e'); disc(m, cx, cy, 0.4, '#000'); disc(c, cx, cy, 0.35, '#5a3921');
  for (let i = 0; i < 4; i++) {
    for (const [ctx, col] of [[c, '#e8dcc0'], [m, '#000']]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((i * Math.PI) / 2);
      drawHorn(ctx, 0, -w * 0.19, w * 0.235, col, 1.25);
      ctx.restore();
    }
    const a = ((i + 0.5) * Math.PI) / 2;
    disc(c, cx + Math.cos(a) * w * 0.31, cy + Math.sin(a) * w * 0.31, 0.12, '#8d9398');
    disc(m, cx + Math.cos(a) * w * 0.31, cy + Math.sin(a) * w * 0.31, 0.12, '#000');
  }
  disc(c, cx, cy, 0.25, '#7e858b'); disc(c, cx - w * 0.02, cy - w * 0.02, 0.13, '#aeb4b8');
}

/** Чепрак под седлом: виден сверху и сразу показывает, чей это всадник. */
function saddleCloth() {
  const pos = [];
  const uv = [];
  const cols = 12;
  const rows = 4;
  const at = (i, j) => {
    const a = ((i / cols) * 2 - 1) * 1.95;
    const y = -1.62 + (j / rows) * 1.85;
    const flare = Math.abs(a) > 1.4 ? 1.06 : 1;
    pos.push(Math.sin(a) * 0.83 * flare, y, 3.08 + Math.cos(a) * 0.95);
    uv.push(i / cols, j / rows);
  };
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) for (const [di, dj] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) at(i + di, j + dj);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const centre = new THREE.Vector3(0, -0.67, 3.02);
  const v = new THREE.Vector3();
  // Нормали наружу: ткань видна с обеих сторон, но свет должен падать верно.
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(g.attributes.position, i).sub(centre).setY(0).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function clothFace(c, m, w, h) {
  c.fillStyle = '#d9d2c2'; c.fillRect(0, 0, w, h);
  m.fillStyle = '#fff'; m.fillRect(0, 0, w, h);
  for (const ctx of [c, m]) {
    ctx.strokeStyle = ctx === c ? '#d9ab48' : '#000';
    ctx.lineWidth = 7;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    // Рога на обоих боках: ими чепрак смотрит на зрителя.
    for (const x of [0.17, 0.83]) drawHorn(ctx, w * x, h * 0.88, h * 0.74, ctx === c ? '#e9d9ae' : '#000', 0.95);
  }
}

/** Упрощение сетки для дальних отрядов: убираем рёбра, которые меньше всего меняют форму. */
function simplify(geometry, target) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const groupOf = new Int32Array(pos.count);
  const groups = [];
  const byKey = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => x.toFixed(4)).join();
    if (!byKey.has(key)) { byKey.set(key, groups.length); groups.push({ p: new THREE.Vector3().fromBufferAttribute(pos, i), v: [], q: new Float64Array(10), f: new Set() }); }
    groupOf[i] = byKey.get(key);
    groups[groupOf[i]].v.push(i);
  }
  const faces = [];
  for (let i = 0; i < geometry.index.count; i += 3) {
    const v = [0, 1, 2].map((k) => geometry.index.getX(i + k));
    const g = v.map((x) => groupOf[x]);
    if (g[0] === g[1] || g[1] === g[2] || g[0] === g[2]) continue;
    faces.push({ v, g, dead: false });
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const normal = (g) => n.crossVectors(a.subVectors(groups[g[1]].p, groups[g[0]].p), b.subVectors(groups[g[2]].p, groups[g[0]].p));
  const plane = (q, nx, ny, nz, d, w) => { const c = [nx, ny, nz, d]; let k = 0; for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) q[k++] += c[i] * c[j] * w; };
  const edges = new Map();
  faces.forEach((f, i) => {
    normal(f.g);
    const area = n.length() / 2;
    n.normalize();
    const d = -n.dot(groups[f.g[0]].p);
    for (let k = 0; k < 3; k++) {
      groups[f.g[k]].f.add(i);
      plane(groups[f.g[k]].q, n.x, n.y, n.z, d, area);
      const e = [f.g[k], f.g[(k + 1) % 3]].sort((x, y) => x - y).join();
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
  });
  // Края открытых сеток держим на месте.
  const border = new Set();
  for (const [e, count] of edges) if (count === 1) e.split(',').forEach((x) => border.add(+x));
  const err = (q, p) => q[0] * p.x * p.x + 2 * q[1] * p.x * p.y + 2 * q[2] * p.x * p.z + 2 * q[3] * p.x + q[4] * p.y * p.y + 2 * q[5] * p.y * p.z + 2 * q[6] * p.y + q[7] * p.z * p.z + 2 * q[8] * p.z + q[9];
  let alive = faces.length;
  while (alive > target) {
    let best = null;
    let bestCost = Infinity;
    for (const f of faces) {
      if (f.dead) continue;
      for (let k = 0; k < 3; k++) for (const [from, to] of [[f.g[k], f.g[(k + 1) % 3]], [f.g[(k + 1) % 3], f.g[k]]]) {
        const cost = err(groups[from].q, groups[to].p) + err(groups[to].q, groups[to].p) + groups[from].p.distanceToSquared(groups[to].p) * (border.has(from) ? 0.02 : 0.0006);
        if (cost >= bestCost) continue;
        let flips = false;
        for (const i of groups[from].f) {
          const g = faces[i];
          if (g.dead || g.g.includes(to)) continue;
          const before = normal(g.g).clone().normalize();
          if (normal(g.g.map((x) => (x === from ? to : x))).normalize().dot(before) < 0.15) { flips = true; break; }
        }
        if (!flips) { best = [from, to]; bestCost = cost; }
      }
    }
    if (!best) break;
    const [from, to] = best;
    for (const i of groups[from].f) {
      const f = faces[i];
      if (f.dead) continue;
      if (f.g.includes(to)) { f.dead = true; alive--; continue; }
      const k = f.g.indexOf(from);
      const old = f.v[k];
      f.g[k] = to;
      f.v[k] = groups[to].v.reduce((m, v) => (Math.hypot(uv.getX(v) - uv.getX(old), uv.getY(v) - uv.getY(old)) < Math.hypot(uv.getX(m) - uv.getX(old), uv.getY(m) - uv.getY(old)) ? v : m));
      groups[to].f.add(i);
    }
    for (let i = 0; i < 10; i++) groups[to].q[i] += groups[from].q[i];
  }
  return faces.filter((f) => !f.dead).flatMap((f) => f.v);
}

const PARTS = {
  headBeard: { file: 'meshes/props/xion_head_small_beard.dae', texture: ['props/head/xion_a.png', [128, 128], 0, false], bone: 'prop-head' },
  quiver: { file: 'meshes/props/weap_xion_quiver_cavalry_right.dae', texture: ['props/quivers/xion_quiver.png', [256, 256], 0, false], bone: 'prop-sheath_R' },
  bow: { file: 'meshes/props/weap_xion_bow.dae', paint: [32, 32, swatch(['#6d4322', '#8a5a2c', '#6d4322'])], uv: (p) => [0.5, p.z], bone: 'prop-weapon_bow' },
  spear: { file: 'meshes/props/weap_xion_spear_infantry_a.dae', paint: [32, 256, swatch(['#d4d8dc', '#8a1f1f', '#7a5230', '#7a5230', '#7a5230', '#7a5230', '#7a5230', '#7a5230'])], uv: (p) => [0.5, p.z], bone: 'prop-weapon_R' },
  shieldRound: { file: 'meshes/props/shield/xion_shield_round.dae', paint: [160, 160, shieldFace], uv: (p, s) => (s.y < s.x && s.y < s.z ? [p.x, p.z] : s.x < s.z ? [p.y, p.z] : [p.x, p.y]), bone: 'prop-shield' },
  qalqan: { file: 'meshes/props/shield/xion_shield_round.dae', scale: 1.28, paint: [160, 160, shieldFace], uv: (p) => [p.x, p.z], bone: 'prop-shield' },
  ...kazakh.PARTS,
};

const H = 'animation/quadraped/';
const R = 'animation/biped/rider/cavalry/';
const F = 'animation/biped/infantry/';
const HORSE = { idle: H + 'horse_idle_01.dae', move: H + 'horse_gallop.dae', attack: H + 'horse_idle_01.dae', death: H + 'horse_death_01.dae' };

export const UNITS = {
  horse: { horse: 'skeletal/horse_bay_01.png', parts: [], clips: { idle: null, move: null, death: null } },
  archer: {
    body: 'meshes/skeletal/new/m_armor_nomad_b.dae', skin: ['skeletal/xion/advanced_e.png', [256, 256], 0.55, true],
    horse: 'skeletal/horse_bay_01.png', parts: ['headBeard', 'tymaq', 'bow', 'quiver'],
    clips: { idle: R + 'javelin/idle_relax_01.dae', move: R + 'archer/gallop_ready.dae', attack: R + 'archer/attack_ranged_hip.dae', death: R + 'archer/death_01.dae' },
  },
  batyr: {
    body: 'meshes/skeletal/new/m_armor_nomad_e.dae', skin: ['skeletal/xion/elite_d.png', [256, 256], 0.4, true, 0.85],
    horse: 'skeletal/horse_dark_chestnut.png', parts: ['headBeard', 'dulyga', 'qylysh', 'shieldRound'],
    clips: { idle: R + 'generic/idle_relax_01.dae', move: R + 'generic/gallop_ready.dae', attack: R + 'generic/attack_melee_01.dae', death: R + 'generic/death_01.dae' },
  },
  spear: {
    body: 'meshes/skeletal/new/m_armor_nomad_e.dae', skin: ['skeletal/xion/advanced_e.png', [256, 256], 0.55, true],
    parts: ['headBeard', 'dulyga', 'spear', 'tassel', 'qalqan'],
    clips: { idle: F + 'spearman/idle_relax_shield_01.dae', move: F + 'spearman/run_relax_shield.dae', attack: F + 'spearman/attack_melee_smallshield.dae', death: F + 'death_a.dae' },
  },
  khan: {
    body: 'meshes/skeletal/new/m_armor_nomad_b.dae', skin: ['skeletal/xion/modu.png', [256, 256], 0.1, true],
    horse: 'skeletal/horse_gray.png', parts: ['headBeard', 'muraq', 'shapan', 'qylysh'],
    clips: { idle: R + 'generic/idle_relax_01.dae', move: R + 'generic/gallop_ready.dae', attack: R + 'generic/attack_melee_01.dae', death: R + 'generic/death_01.dae' },
  },
  people: {
    body: 'meshes/skeletal/new/m_armor_nomad_b.dae', skin: ['skeletal/xion/modu.png', [256, 256], 0.75, true],
    parts: ['headBeard', 'qalpaq'],
    clips: { idle: F + 'spearman/idle_relax_shield_01.dae', move: F + 'spearman/run_relax_shield.dae' },
  },
  women: {
    body: 'meshes/skeletal/new/m_armor_nomad_b.dae', skin: ['skeletal/xion/modu.png', [256, 256], 0.75, true],
    parts: ['headBeard', 'kimeshek', 'skirt'],
    clips: { idle: F + 'spearman/idle_relax_shield_01.dae' },
  },
};

export async function convert(name) {
  const unit = UNITS[name];
  const atlas = new Atlas();
  const joints = []; // { bind, source: 'horse' | 'rider', bone }
  const pieces = [];
  const used = new Map();
  const joint = (source, bone, bind) => {
    const key = `${source}:${bone}:${bind.elements.map((e) => e.toFixed(4)).join()}`;
    if (!used.has(key)) used.set(key, joints.push({ bind, source, bone }) - 1);
    return used.get(key);
  };

  const horseMesh = unit.horse ? findMesh(await load('meshes/skeletal/horse_persian.dae')) : null;
  const seat = horseMesh ? horseMesh.skeleton.bones.find((b) => b.name === 'prop_rider') : null;
  const seatRest = seat ? new THREE.Matrix4().copy(horseMesh.skeleton.boneInverses[horseMesh.skeleton.bones.indexOf(seat)]).invert() : new THREE.Matrix4();

  const strip = (g) => {
    const out = new THREE.BufferGeometry();
    for (const key of ['position', 'normal', 'uv']) out.setAttribute(key, g.attributes[key].clone());
    return out;
  };
  const addSkinned = (mesh, source, place, rect) => {
    const g = strip(mesh.geometry);
    remapUv(g, rect);
    const si = mesh.geometry.attributes.skinIndex;
    const sw = mesh.geometry.attributes.skinWeight;
    const map = mesh.skeleton.bones.map((b, i) => joint(source, b.name, mesh.skeleton.boneInverses[i].clone().invert()));
    const index = new Uint16Array(si.count * 4);
    const weight = new Float32Array(si.count * 4);
    for (let i = 0; i < si.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += sw.getComponent(i, k);
      for (let k = 0; k < 4; k++) {
        index[i * 4 + k] = map[si.getComponent(i, k)];
        weight[i * 4 + k] = sw.getComponent(i, k) / (sum || 1);
      }
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(TO_GAME, place));
    pieces.push(g);
  };

  if (horseMesh) addSkinned(horseMesh, 'horse', new THREE.Matrix4(), await atlas.image(unit.horse, [512, 256], 0, false));
  const bodyMesh = unit.body ? findMesh(await load(unit.body)) : null;
  if (bodyMesh) addSkinned(bodyMesh, 'rider', seatRest, await atlas.image(...unit.skin));
  if (horseMesh) {
    const g = saddleCloth();
    remapUv(g, atlas.paint(256, 112, clothFace));
    const saddle = horseMesh.skeleton.bones.findIndex((b) => b.name === 'Horse_Spine');
    const j = joint('horse', 'Horse_Spine', horseMesh.skeleton.boneInverses[saddle].clone().invert());
    const n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 ? 0 : j)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    g.applyMatrix4(TO_GAME);
    pieces.push(g);
  }

  for (const id of unit.parts) {
    const part = PARTS[id];
    const mesh = part.file ? findMesh(await load(part.file)) : null;
    const b = bodyMesh.skeleton.bones.findIndex((x) => x.name === part.bone);
    const own = bodyMesh.skeleton.bones[b] ?? (await load(unit.body)).getObjectByName(part.bone);
    const bind = b >= 0 ? bodyMesh.skeleton.boneInverses[b].clone().invert() : own.matrixWorld.clone();
    // Свои детали строятся кодом сразу с развёрткой, чужие берём из файла.
    const g = mesh ? strip(mesh.geometry).applyMatrix4(mesh.matrixWorld) : strip(part.make());
    if (part.scale) g.scale(part.scale, 1, part.scale);
    if (part.make) remapUv(g, atlas.paint(...part.paint));
    else if (part.texture) remapUv(g, await atlas.image(...part.texture));
    else projectUv(g, atlas.paint(...part.paint), part.uv);
    const n = g.attributes.position.count;
    const j = joint('rider', part.bone, bind);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 ? 0 : j)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    // rest: деталь уже стоит на своём месте у стоящего человека, а не в осях кости.
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(TO_GAME, seatRest).multiply(part.rest ? new THREE.Matrix4() : bind));
    pieces.push(g);
  }

  const geometry = mergeVertices(mergeGeometries(pieces), 1e-4);
  const inGame = (j, world) => new THREE.Matrix4().multiplyMatrices(TO_GAME, world).multiply(UNSCALE);
  const bones = joints.map((j, i) => {
    const bone = new THREE.Bone();
    bone.name = `j${i}`;
    inGame(j, j.source === 'rider' ? new THREE.Matrix4().multiplyMatrices(seatRest, j.bind) : j.bind).decompose(bone.position, bone.quaternion, bone.scale);
    return bone;
  });

  const clips = [];
  for (const [clipName, file] of Object.entries(unit.clips)) {
    const rider = file ? await sampler(file) : null;
    const horse = unit.horse ? await sampler(HORSE[clipName]) : null;
    const loop = clipName !== 'death';
    const length = rider ? Math.max(rider.duration, clipName === 'death' && horse ? horse.duration : 0) : horse.duration;
    const times = Array.from({ length: FRAMES + 1 }, (_, i) => (i / FRAMES) * length);
    const pos = joints.map(() => []);
    const rot = joints.map(() => []);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (const t of times) {
      const wrap = (d) => (loop ? (t / length) * Math.max(1, Math.round(length / d)) % 1 * d : Math.min(t, d));
      const riderBones = rider?.at(wrap(rider.duration));
      const horseBones = horse?.at(wrap(horse.duration));
      const seatNow = horseBones?.get('prop_rider') ?? new THREE.Matrix4();
      joints.forEach((j, i) => {
        let world = j.source === 'horse' ? horseBones.get(j.bone) : riderBones.get(j.bone);
        if (!world) {
          // Кости, которых нет в файле движения, следуют за тазом.
          const hip = bodyMesh.skeleton.bones.findIndex((b) => b.name === 'hip');
          world = new THREE.Matrix4().multiplyMatrices(riderBones.get('hip'), bodyMesh.skeleton.boneInverses[hip]).multiply(j.bind);
        }
        if (j.source === 'rider') world = new THREE.Matrix4().multiplyMatrices(seatNow, world);
        inGame(j, world).decompose(p, q, s);
        pos[i].push(p.x, p.y, p.z);
        rot[i].push(q.x, q.y, q.z, q.w);
      });
    }
    clips.push(new THREE.AnimationClip(clipName, length, joints.flatMap((_, i) => [
      new THREE.VectorKeyframeTrack(`j${i}.position`, times, pos[i]),
      new THREE.QuaternionKeyframeTrack(`j${i}.quaternion`, times, rot[i]),
    ])));
  }

  const texture = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const material = new THREE.MeshStandardMaterial({ map: texture(atlas.color, true), aoMap: texture(atlas.mask, false), roughness: 0.85, metalness: 0 });
  material.side = THREE.DoubleSide;
  material.name = name;
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = name;
  const root = new THREE.Group();
  root.name = name;
  bones.forEach((b) => root.add(b));
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  // Те же точки, но меньше треугольников: для дальних отрядов и теней.
  const far = geometry.clone();
  for (const key of Object.keys(geometry.attributes)) far.setAttribute(key, geometry.attributes[key]);
  far.setIndex(simplify(geometry, unit.horse ? (unit.body ? 950 : 560) : 420));
  const farMesh = new THREE.SkinnedMesh(far, material);
  farMesh.name = `${name}_far`;
  root.add(farMesh);
  farMesh.bind(skeleton);
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false });
  return { glb, vertices: geometry.attributes.position.count, triangles: geometry.index.count / 3, far: far.index.count / 3, joints: joints.length };
}

const log = document.querySelector('#log');
if (log) {
  log.textContent = 'Готовые файлы положите в public/models:\n';
  for (const name of Object.keys(UNITS)) {
    try {
      const r = await convert(name);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.glb], { type: 'model/gltf-binary' }));
      a.download = `${name}.glb`;
      a.textContent = `${name}.glb — ${(r.glb.byteLength / 1024).toFixed(0)} КБ, ${r.triangles} треугольников (вдали ${r.far}), ${r.joints} костей\n`;
      log.append(a);
      (window.results ??= {})[name] = r;
    } catch (e) {
      log.append(`${name}: ошибка ${e.message}\n`);
      console.error(e);
    }
  }
  window.converted = true;
}
