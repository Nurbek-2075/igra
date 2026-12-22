import * as THREE from 'three';

/** Генератор случайных чисел с зерном: карта одинакова у всех при каждом запуске. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function grad(h: number, x: number, z: number): number {
  const a = (h / 4294967296) * Math.PI * 2;
  return Math.cos(a) * x + Math.sin(a) * z;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Градиентный шум, примерно от −1 до 1. period > 0 делает его бесшовным. */
export function noise2(x: number, z: number, seed = 0, period = 0): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const wrap = (v: number) => (period > 0 ? ((v % period) + period) % period : v);
  const x0 = wrap(ix);
  const x1 = wrap(ix + 1);
  const z0 = wrap(iz);
  const z1 = wrap(iz + 1);
  const u = fade(fx);
  const v = fade(fz);
  const a = grad(hash(x0, z0, seed), fx, fz);
  const b = grad(hash(x1, z0, seed), fx - 1, fz);
  const c = grad(hash(x0, z1, seed), fx, fz - 1);
  const d = grad(hash(x1, z1, seed), fx - 1, fz - 1);
  return (a + (b - a) * u + (c + (d - c) * u - (a + (b - a) * u)) * v) * 1.5;
}

export function fbm(x: number, z: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * f, z * f, seed + i) * amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum;
}

/** Гребневой шум от 0 до 1: острые хребты гор. */
export function ridged(x: number, z: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 0.55;
  let f = 1;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(x * f, z * f, seed + i));
    const r = n * n;
    sum += r * amp * prev;
    prev = r;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum;
}

/** Работает и при e0 > e1 (тогда кривая убывает). */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Бесшовная текстура с четырьмя разными шумами. Общая для земли, травы, воды и неба. */
export function createNoiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        let amp = 0.55;
        let period = 4 + c * 2;
        for (let o = 0; o < 5; o++) {
          sum += noise2((x / size) * period, (y / size) * period, 40 + c * 11 + o, period) * amp;
          amp *= 0.55;
          period *= 2;
        }
        data[(y * size + x) * 4 + c] = Math.max(0, Math.min(255, (sum * 0.5 + 0.5) * 255));
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
