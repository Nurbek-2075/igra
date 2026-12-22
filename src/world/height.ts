import { fbm, mix, ridged, smoothstep } from './noise';

/**
 * Форма карты. 1 единица = 1 метр, поле боя 400×400 вокруг нуля.
 * Центр почти ровный, горы кольцом за краем, река вдоль восточного края (+X).
 */
export const FIELD_HALF = 200;
/** Сторона всей земли вместе с горами. */
export const LAND_SIZE = 1040;
export const SEGMENTS = 340;

/** Ставка ханов: ровная площадка на западе, за ней холм Қозыбасы. */
export const CAMP = { x: -112, z: -58, radius: 40 } as const;
export const KHAN_HILL = { x: -112, z: -112, radius: 30, height: 6.5 } as const;

export function riverX(z: number): number {
  return 191 + 5 * Math.sin(z * 0.021) + 3 * Math.sin(z * 0.05 + 1);
}

/** Удаление от центра: у поля прямоугольные края, поэтому не простой радиус. */
export function edgeDistance(x: number, z: number): number {
  return Math.sqrt(Math.sqrt(x ** 4 + z ** 4));
}

export function riverDistance(x: number, z: number): number {
  return Math.abs(x - riverX(z));
}

/** Высоты, из которых строится сетка земли. Игре нужна функция heightAt ниже. */
function shape(x: number, z: number): number {
  const e = edgeDistance(x, z);
  const rough = smoothstep(35, 150, e);
  let h = 1.6 + fbm(x * 0.009, z * 0.009, 3, 1) * mix(1.1, 6.5, rough) + fbm(x * 0.04, z * 0.04, 2, 2) * mix(0.25, 0.7, rough);
  if (h < 1.2) h = 1.2 - (1.2 - h) * 0.2;
  h = Math.min(h, 6);

  // Горы кольцом. К югу ниже, чтобы не закрывать низкое солнце.
  const ring = smoothstep(222, 440, e + fbm(x * 0.01, z * 0.01, 3, 5) * 60);
  if (ring > 0) {
    const south = 1 - smoothstep(40, 420, z) * 0.45;
    const ridge = ridged(x * 0.0058, z * 0.0058, 6, 7);
    h += (ring * 20 + ring * ring * ridge * 190) * south;
  }

  const camp = smoothstep(CAMP.radius + 14, CAMP.radius - 8, Math.hypot(x - CAMP.x, z - CAMP.z));
  h = mix(h, 2.4 + fbm(x * 0.05, z * 0.05, 2, 9) * 0.2, camp);
  const hill = smoothstep(KHAN_HILL.radius, 5, Math.hypot(x - KHAN_HILL.x, z - KHAN_HILL.z));
  h = mix(h, Math.max(h, 2.4 + KHAN_HILL.height), hill);

  const d = riverDistance(x, z);
  h = mix(h, 0.9 + Math.max(0, d - 10) * 0.04, smoothstep(30, 12, d));
  return mix(h, -2, smoothstep(11.5, 5.5, d + fbm(x * 0.09, z * 0.09, 2, 8) * 1.8));
}

const N = SEGMENTS + 1;
const STEP = LAND_SIZE / SEGMENTS;
/** Высоты в узлах сетки: их же рисует земля, поэтому никто не висит в воздухе. */
export const heights = new Float32Array(N * N);
for (let iz = 0; iz < N; iz++) {
  for (let ix = 0; ix < N; ix++) heights[iz * N + ix] = shape(ix * STEP - LAND_SIZE / 2, iz * STEP - LAND_SIZE / 2);
}

/** Единственный источник высоты земли в игре. */
export function heightAt(x: number, z: number): number {
  const gx = Math.min(SEGMENTS - 1e-4, Math.max(0, x / STEP + SEGMENTS / 2));
  const gz = Math.min(SEGMENTS - 1e-4, Math.max(0, z / STEP + SEGMENTS / 2));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;
  const a = heights[iz * N + ix];
  const b = heights[(iz + 1) * N + ix];
  const c = heights[(iz + 1) * N + ix + 1];
  const d = heights[iz * N + ix + 1];
  return u + v < 1 ? a + u * (d - a) + v * (b - a) : c + (1 - u) * (b - c) + (1 - v) * (d - c);
}

export function slopeAt(x: number, z: number): number {
  const e = 1.5;
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
