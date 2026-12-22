// Казахские детали войска и народа, сделаны кодом: дулыға, тымақ, мұрақ, қалпақ, кимешек, қылыш, кисть найзы.
// Форма дулыға — по шлему XV — начала XVII в. из Зайсанского музея (Бобров, Агатай, МАИАСП № 15, 2023):
// конус из девяти пластин с рёбрами, широкий обод, фестончатая накладка, «яблоко» и ступенчатый шпиль.
// Единицы и оси 0 A.D.: вверх Z, лицо смотрит на −Y, 1 единица = 0,42 м. Начало координат — середина головы.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawHorn } from '../src/models/ornament.ts';

/**
 * Поверхность вращения. profile — точки [радиус, высота, v на картинке], снизу вверх.
 * open — половина угла выреза для лица, в градусах. deep — вытянутость вперёд-назад.
 */
function turn(profile, { segments = 18, open = 0, deep = 1.08, shift = -0.03 } = {}) {
  const from = -Math.PI / 2 + THREE.MathUtils.degToRad(open);
  const sweep = Math.PI * 2 - THREE.MathUtils.degToRad(open) * 2;
  const pos = [];
  const uv = [];
  const at = (i, j) => {
    const [r, z, v] = profile[j];
    const a = from + (i / segments) * sweep;
    pos.push(Math.cos(a) * r, Math.sin(a) * r * deep + shift, z);
    uv.push(i / segments, v);
  };
  for (let i = 0; i < segments; i++) for (let j = 0; j < profile.length - 1; j++) {
    const quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]];
    // У вершины один из треугольников вырождается: его не берём.
    for (let t = 0; t < 6; t += 3) {
      if (profile[j + 1][0] === 0 && t === 3) continue;
      if (profile[j][0] === 0 && t === 0) continue;
      for (const [a, b] of quad.slice(t, t + 3)) at(a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return smooth(g, new THREE.Vector3(0, shift, 0));
}

/** Гладкие нормали: среднее по граням в одной точке, всегда наружу от оси. */
function smooth(g, axis) {
  g.computeVertexNormals();
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const sum = new Map();
  const key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((x) => x.toFixed(4)).join();
  for (let i = 0; i < p.count; i++) {
    const s = sum.get(key(i)) ?? sum.set(key(i), new THREE.Vector3()).get(key(i));
    s.add(new THREE.Vector3().fromBufferAttribute(n, i));
  }
  for (let i = 0; i < p.count; i++) {
    const v = sum.get(key(i)).clone().normalize();
    if (axis && v.x * (p.getX(i) - axis.x) + v.y * (p.getY(i) - axis.y) < -1e-3) v.negate();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

const join = (...parts) => mergeGeometries(parts.map((g) => {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv'].includes(k)) out.deleteAttribute(k);
  return out;
}));

const noise = (c, w, h, from, to, count, dark, light, long) => {
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    c.strokeStyle = r() < 0.5 ? dark : light;
    c.lineWidth = 1 + r();
    const x = r() * w;
    const y = h * (1 - to) + r() * h * (to - from);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 4, y + long * (0.5 + r())); c.stroke();
  }
};
/** Полоса картинки между v0 и v1. */
const band = (c, w, h, v0, v1, fill) => { c.fillStyle = fill; c.fillRect(0, h * (1 - v1), w, h * (v1 - v0) + 1); };

// ---------- Дулыға ----------
function dulyga() {
  const cap = turn([[0.262, 0.27, 0.3], [0.268, 0.3, 0.34], [0.26, 0.42, 0.48], [0.25, 0.44, 0.5], [0.22, 0.55, 0.64], [0.16, 0.67, 0.78], [0.08, 0.775, 0.9], [0.09, 0.785, 0.93], [0.04, 0.81, 0.95], [0.047, 0.84, 0.96], [0.02, 0.88, 0.97], [0.028, 0.905, 0.975], [0.015, 0.94, 0.98], [0.019, 0.965, 0.985], [0, 1.1, 1]], { segments: 18 });
  // Кольчужная бармица: закрывает шею и уши, лицо открыто.
  const mail = turn([[0.375, -0.24, 0], [0.33, -0.06, 0.12], [0.275, 0.12, 0.22], [0.258, 0.3, 0.28]], { segments: 14, open: 56 });
  return join(cap, mail);
}
function dulygaFace(c, m, w, h) {
  band(c, w, h, 0, 0.29, '#4b5157');
  c.fillStyle = '#2b3035';
  for (let y = 0; y < 14; y++) for (let x = 0; x < w / 5; x++) { c.beginPath(); c.arc(x * 5 + (y % 2) * 2.5, h * 0.71 + (y / 14) * h * 0.29 + 2, 1.35, 0, 7); c.fill(); }
  band(c, w, h, 0.29, 0.5, '#525d69');
  band(c, w, h, 0.5, 0.92, '#616d7a');
  for (let i = 0; i < 9; i++) {
    const x = (i / 9) * w;
    const g = c.createLinearGradient(x, 0, x + w / 9, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(20,24,30,0.35)');
    c.fillStyle = g; c.fillRect(x, h * 0.08, w / 9, h * 0.42);
    c.fillStyle = '#9b7328'; c.fillRect(x - 2.5, h * 0.08, 5, h * 0.42);
    c.beginPath(); c.arc(x + w / 18, h * 0.6, 4, 0, 7); c.fill();
  }
  for (const v of [0.305, 0.335, 0.47, 0.5]) band(c, w, h, v, v + 0.02, '#a87d2e');
  band(c, w, h, 0.9, 1, '#a87d2e');
}

// ---------- Тымақ ----------
function tymaq() {
  const crown = turn([[0.285, 0.44, 0.5], [0.26, 0.57, 0.65], [0.19, 0.69, 0.82], [0.1, 0.77, 0.93], [0, 0.8, 1]], { segments: 14 });
  const fur = turn([[0.255, 0.27, 0.24], [0.315, 0.3, 0.3], [0.33, 0.39, 0.4], [0.285, 0.46, 0.49]], { segments: 14 });
  const flaps = turn([[0.36, -0.2, 0], [0.32, 0.03, 0.12], [0.29, 0.31, 0.24]], { segments: 12, open: 64 });
  return join(crown, fur, flaps);
}
function tymaqFace(c, m, w, h) {
  band(c, w, h, 0, 0.5, '#4a3220');
  noise(c, w, h, 0, 0.5, 900, '#2c1c11', '#75553a', 6);
  band(c, w, h, 0.5, 1, '#c9c0ae'); band(m, w, h, 0.5, 1, '#fff');
  for (let i = 0; i < 4; i++) { const x = ((i + 0.5) * w) / 4; drawHorn(c, x, h * 0.48, h * 0.3, '#d8b25a', 1.5); drawHorn(m, x, h * 0.48, h * 0.3, '#000', 1.5); }
}

// ---------- Мұрақ ----------
function muraq() {
  const fur = turn([[0.25, 0.27, 0.02], [0.315, 0.3, 0.08], [0.325, 0.39, 0.16], [0.27, 0.45, 0.22]], { segments: 16 });
  const crown = turn([[0.265, 0.43, 0.24], [0.262, 0.62, 0.48], [0.225, 0.8, 0.7], [0.14, 0.95, 0.86], [0.05, 1.04, 0.96], [0.045, 1.08, 0.98], [0, 1.18, 1]], { segments: 16 });
  return join(fur, crown);
}
function muraqFace(c, m, w, h) {
  band(c, w, h, 0, 0.23, '#3b2618'); noise(c, w, h, 0, 0.23, 500, '#1f130b', '#6a4c33', 5);
  band(c, w, h, 0.23, 1, '#a59c88');
  band(c, w, h, 0.23, 0.29, '#9a6d1e'); band(c, w, h, 0.29, 0.32, '#5c1914'); band(c, w, h, 0.74, 0.77, '#9a6d1e'); band(c, w, h, 0.95, 1, '#b98a30');
  for (let i = 0; i < 4; i++) { const x = ((i + 0.5) * w) / 4; drawHorn(c, x, h * 0.67, h * 0.38, '#a8761f', 1.15); drawHorn(c, i * w / 4, h * 0.67, h * 0.24, '#5c1914', 1.1); }
  drawHorn(c, w, h * 0.67, h * 0.24, '#5c1914', 1.1);
}

// ---------- Қалпақ ----------
function qalpaq() {
  const crown = turn([[0.255, 0.28, 0.3], [0.245, 0.45, 0.5], [0.2, 0.62, 0.72], [0.11, 0.77, 0.9], [0, 0.85, 1]], { segments: 12 });
  const brim = turn([[0.258, 0.27, 0], [0.31, 0.32, 0.13], [0.305, 0.4, 0.26]], { segments: 12, open: 8 });
  return join(crown, brim);
}
function qalpaqFace(c, m, w, h) {
  band(c, w, h, 0, 1, '#b9b09d');
  band(c, w, h, 0.21, 0.28, '#2b2019');
  c.fillStyle = '#2b2019';
  for (let i = 0; i < 4; i++) { c.fillRect((i * w) / 4 - 1, 0, 2, h * 0.7); drawHorn(c, ((i + 0.5) * w) / 4, h * 0.68, h * 0.36, '#2b2019', 1.1); }
}

// ---------- Кимешек и юбка ----------
function kimeshek() {
  const top = turn([[0.25, 0.33, 0.7], [0.315, 0.38, 0.76], [0.325, 0.5, 0.86], [0.27, 0.6, 0.93], [0, 0.64, 1]], { segments: 14 });
  const sides = turn([[0.262, 0.02, 0.45], [0.25, 0.2, 0.58], [0.255, 0.36, 0.7]], { segments: 12, open: 38, deep: 1.16 });
  const cape = turn([[0.56, -0.62, 0], [0.5, -0.36, 0.18], [0.36, -0.12, 0.34], [0.262, 0.04, 0.45]], { segments: 14, deep: 1.05 });
  return join(top, sides, cape);
}
function kimeshekFace(c, m, w, h) {
  band(c, w, h, 0, 1, '#a39c8c');
  c.strokeStyle = 'rgba(70,60,48,0.35)'; c.lineWidth = 2;
  for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(0, h * (0.02 + i * 0.034)); c.lineTo(w, h * (0.05 + i * 0.03)); c.stroke(); }
  band(c, w, h, 0, 0.05, '#7c1f1a'); band(c, w, h, 0.05, 0.07, '#a87d2e');
  for (let i = 0; i < 10; i++) drawHorn(c, ((i + 0.5) * w) / 10, h * 0.93, h * 0.17, '#7c1f1a', 1.1);
}
/** Длинное платье: поверх ног, держится на поясе. Координаты стоящего человека, пол на z = 0. */
const skirt = () => turn([[0.6, 0.16, 0], [0.54, 0.9, 0.3], [0.44, 1.7, 0.7], [0.36, 2.25, 1]], { segments: 14, deep: 0.82, shift: 0.02 });
function skirtFace(c, m, w, h) {
  band(c, w, h, 0, 1, '#b8ae9c'); band(m, w, h, 0, 1, '#fff');
  c.fillStyle = 'rgba(40,28,20,0.16)';
  for (let i = 0; i < 9; i++) c.fillRect((i * w) / 9, 0, w / 24, h);
  for (const v of [0.02, 0.2]) { band(c, w, h, v, v + 0.025, '#c79a3f'); band(m, w, h, v, v + 0.025, '#000'); }
  for (let i = 0; i < 8; i++) { drawHorn(c, ((i + 0.5) * w) / 8, h * 0.94, h * 0.15, '#e0d3b2', 1.1); drawHorn(m, ((i + 0.5) * w) / 8, h * 0.94, h * 0.15, '#000', 1.1); }
}

// ---------- Қылыш ----------
function qylysh() {
  const steps = 9;
  const pos = [];
  const uv = [];
  // Клинок изгибается назад, к концу сужается. Сечение — ромб.
  const ring = (i) => {
    const t = i / steps;
    const z = 0.06 + t * 1.95;
    const y = 0.34 * t * t;
    const half = i === steps ? 0.004 : 0.062 - t * 0.022;
    const thick = i === steps ? 0.002 : 0.017;
    return [[0, y - half, z], [thick, y, z], [0, y + half, z], [-thick, y, z]];
  };
  for (let i = 0; i < steps; i++) {
    const a = ring(i);
    const b = ring(i + 1);
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      for (const p of [a[k], a[n], b[n], a[k], b[n], b[k]]) { pos.push(...p); uv.push(0.5, 0.45 + 0.5 * (i / steps)); }
    }
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  blade.computeVertexNormals();
  const flat = (g, v) => { const t = g.toNonIndexed(); const a = t.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, 0.5, v); return t; };
  return join(
    blade,
    flat(new THREE.BoxGeometry(0.05, 0.36, 0.05).translate(0, 0, 0.05), 0.32),
    flat(new THREE.CylinderGeometry(0.035, 0.04, 0.4, 6).rotateX(Math.PI / 2).translate(0, 0, -0.18), 0.1),
    flat(new THREE.SphereGeometry(0.055, 6, 4).translate(0, 0.03, -0.4), 0.32),
  );
}
const qylyshFace = (c, m, w, h) => { band(c, w, h, 0.4, 1, '#99a1a8'); band(c, w, h, 0.22, 0.4, '#a5782a'); band(c, w, h, 0, 0.22, '#3a2214'); };

// ---------- Ханский шапан ----------
/** Накидка с меховым воротом поверх платья: держится на груди, спереди открыта. Координаты стоящего человека. */
function shapan() {
  const cloak = turn([[0.74, 1.5, 0], [0.66, 2.1, 0.3], [0.63, 2.75, 0.62], [0.57, 3.1, 0.76], [0.4, 3.4, 0.86]], { segments: 16, open: 42, deep: 0.72, shift: 0.06 });
  const collar = turn([[0.31, 3.36, 0.87], [0.37, 3.45, 0.91], [0.33, 3.57, 0.95], [0.24, 3.6, 0.98], [0.19, 3.52, 1]], { segments: 14, open: 80, deep: 0.95, shift: 0.02 });
  return join(cloak, collar);
}
function shapanFace(c, m, w, h) {
  band(c, w, h, 0, 0.87, '#b3a992'); band(m, w, h, 0, 0.87, '#fff');
  for (const [v, t] of [[0.02, 0.03], [0.27, 0.025], [0.7, 0.025]]) { band(c, w, h, v, v + t, '#b98a30'); band(m, w, h, v, v + t, '#000'); }
  for (const x of [0, w - 9]) for (const [ctx, col] of [[c, '#b98a30'], [m, '#000']]) { ctx.fillStyle = col; ctx.fillRect(x, h * 0.13, 9, h * 0.87); }
  for (let i = 0; i < 7; i++) for (const [ctx, col] of [[c, '#dcbf74'], [m, '#000']]) { drawHorn(ctx, ((i + 0.5) * w) / 7, h * 0.94, h * 0.2, col, 1.15); if (i % 2) drawHorn(ctx, ((i + 0.5) * w) / 7, h * 0.66, h * 0.3, col, 1.1); }
  band(c, w, h, 0.865, 1, '#3b2618'); band(m, w, h, 0.865, 1, '#000'); noise(c, w, h, 0.865, 1, 420, '#1f130b', '#6a4c33', 5);
}

/** Кисть из конского волоса под наконечником найзы. */
const tassel = () => turn([[0.17, 2.32, 0], [0.13, 2.6, 0.5], [0.05, 2.84, 1]], { segments: 8, deep: 1, shift: 0 });
const tasselFace = (c, m, w, h) => { band(c, w, h, 0, 1, '#5e1512'); noise(c, w, h, 0, 1, 160, '#33090a', '#8a2a22', 12); };

export const PARTS = {
  dulyga: { make: dulyga, paint: [256, 192, dulygaFace], bone: 'prop-helmet' },
  tymaq: { make: tymaq, paint: [192, 128, tymaqFace], bone: 'prop-helmet' },
  muraq: { make: muraq, paint: [256, 160, muraqFace], bone: 'prop-helmet' },
  qalpaq: { make: qalpaq, paint: [192, 128, qalpaqFace], bone: 'prop-helmet' },
  kimeshek: { make: kimeshek, paint: [192, 160, kimeshekFace], bone: 'prop-helmet' },
  skirt: { make: skirt, paint: [256, 160, skirtFace], bone: 'hip', rest: true },
  shapan: { make: shapan, paint: [256, 192, shapanFace], bone: 'chest', rest: true },
  qylysh: { make: qylysh, paint: [16, 64, qylyshFace], bone: 'prop-weapon_R' },
  tassel: { make: tassel, paint: [48, 32, tasselFace], bone: 'prop-weapon_R' },
};
