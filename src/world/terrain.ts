import * as THREE from 'three';
import { CAMP, edgeDistance, heightAt, heights, KHAN_HILL, LAND_SIZE, riverDistance, SEGMENTS } from './height';
import { fbm, smoothstep } from './noise';
import { glsl, shared } from './shared';

const MASK = 640;

/** Цвет степи: одинаковый для земли и травы, меняется между актами. */
export const STEPPE_COLOR = /* glsl */ `
vec3 steppeColor(vec2 xz, float moisture, sampler2D noiseTex, float act) {
  float big = texture2D(noiseTex, xz * 0.0045).r;
  float mid = texture2D(noiseTex, xz * 0.019).g;
  vec3 dry = mix(${glsl(0x847c56)}, ${glsl(0xb3a263)}, act);
  vec3 olive = mix(${glsl(0x676b45)}, ${glsl(0x8a8f4c)}, act);
  vec3 lush = mix(${glsl(0x4f6238)}, ${glsl(0x5f8039)}, act);
  vec3 c = mix(dry, olive, smoothstep(0.34, 0.66, big * 0.65 + mid * 0.35));
  c = mix(c, lush, clamp(moisture * (0.65 + mid * 0.7), 0.0, 1.0));
  // Цветочные поляны, видные издалека: маки, тюльпаны, шалфей. В дождь 1457 года приглушены.
  float patchy = texture2D(noiseTex, xz * 0.014 + 0.31).b * 0.75 + texture2D(noiseTex, xz * 0.07 + 0.13).g * 0.25;
  float bloom = smoothstep(0.54, 0.68, patchy) * (1.0 - moisture * 0.6);
  float hue = texture2D(noiseTex, xz * 0.0045 + 0.7).r;
  vec3 flowers = hue < 0.42 ? ${glsl(0xc2412a)} : (hue < 0.7 ? ${glsl(0xd9b02c)} : ${glsl(0x8e6aa8)});
  c = mix(c, c * 0.4 + flowers * 0.75, bloom * mix(0.35, 0.7, act));
  return c * (0.82 + mid * 0.36);
}
// Тени облаков плывут по степи в солнечном акте 2.
float cloudShade(vec2 xz, sampler2D noiseTex, float t, float act) {
  vec2 uv = xz * 0.0016 + vec2(t * 0.0022, t * 0.0009);
  float c = texture2D(noiseTex, uv).r * 0.7 + texture2D(noiseTex, uv * 2.3 + 0.4).g * 0.3;
  return 1.0 - smoothstep(0.5, 0.68, c) * 0.36 * act;
}
// Проекция с трёх сторон: на обрывах текстура не растягивается.
vec4 triplanar(sampler2D tex, vec3 p, vec3 n, float scale) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  return texture2D(tex, p.zy * scale) * w.x + texture2D(tex, p.xz * scale) * w.y + texture2D(tex, p.xy * scale) * w.z;
}`;

/** R — густота травы, G — вытоптанность, B — влажность. */
export const maskTexture = (() => {
  const data = new Uint8Array(MASK * MASK * 4);
  for (let j = 0; j < MASK; j++) {
    for (let i = 0; i < MASK; i++) {
      const x = ((i + 0.5) / MASK - 0.5) * LAND_SIZE;
      const z = ((j + 0.5) / MASK - 0.5) * LAND_SIZE;
      const e = edgeDistance(x, z);
      const d = riverDistance(x, z);
      const wobble = fbm(x * 0.16, z * 0.16, 3, 12) * 2.4;
      // Тропа каравана через поле и вытоптанная площадь ставки.
      let dirt = smoothstep(4.6, 1.2, Math.abs(z - Math.sin(x * 0.02) * 5) + wobble) * 0.62 * smoothstep(188, 168, Math.abs(x));
      dirt = Math.max(dirt, smoothstep(15, 5, Math.hypot(x - CAMP.x, z - CAMP.z) + wobble * 1.4) * 0.8);
      const shore = d < 26 ? smoothstep(0.2, 0.85, heightAt(x, z)) : 1;
      const moisture = smoothstep(42, 12, d) * 0.9 + fbm(x * 0.012, z * 0.012, 3, 21) * 0.4;
      const o = (j * MASK + i) * 4;
      // На вершине Қозыбасы лежит белый войлок: травы под ним нет.
      const felt = smoothstep(0.85, 1.25, Math.hypot((x - KHAN_HILL.x) / 6.5, (z - KHAN_HILL.z - 1.4) / 4.6));
      data[o] = felt * shore * (1 - dirt * 0.9) * smoothstep(330, 250, e) * 255;
      data[o + 1] = dirt * 255;
      data[o + 2] = Math.max(0, Math.min(1, moisture)) * 255;
      data[o + 3] = shore * 255;
    }
  }
  const tex = new THREE.DataTexture(data, MASK, MASK, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();

/** Та же карта высот для видеокарты: по ней трава встаёт на землю. */
export const heightTexture = (() => {
  const n = SEGMENTS + 1;
  const data = new Uint16Array(n * n);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();

export function createTerrain(noise: THREE.Texture): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(LAND_SIZE, LAND_SIZE, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heights[i]);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMask = { value: maskTexture };
    shader.uniforms.uNoise = { value: noise };
    shader.uniforms.uAct = shared.uAct;
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position;\nvWNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform sampler2D uMask;
        uniform sampler2D uNoise;
        uniform float uAct;
        uniform float uTime;
        ${STEPPE_COLOR}
        float gRock;
        float gSnow;
        float gPuddle;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 mk = texture2D(uMask, vWPos.xz / ${LAND_SIZE.toFixed(1)} + 0.5);
        vec4 fine = texture2D(uNoise, vWPos.xz * 0.16);
        vec4 mid = texture2D(uNoise, vWPos.xz * 0.031);
        // Мелкие детали только вблизи камеры: комья, камушки, неровности.
        vec4 micro = texture2D(uNoise, vWPos.xz * 0.93);
        float near = smoothstep(60.0, 12.0, distance(vWPos, cameraPosition));
        float slope = 1.0 - normalize(vWNormal).y;
        vec3 ground = steppeColor(vWPos.xz, mk.b, uNoise, uAct) * (0.72 + fine.r * 0.5);
        ground *= 1.0 + (micro.r - 0.5) * 0.22 * near;
        // На склонах трава темнее: холмы читаются объёмнее.
        ground *= mix(1.0, 0.84, smoothstep(0.04, 0.26, slope));

        // В дождь тропа темнеет, в ней стоят лужи.
        vec3 dirt = mix(${glsl(0x8a6c48)}, ${glsl(0xb0926a)}, fine.g) * mix(0.55, 1.0, uAct);
        float path = clamp(mk.g * 1.35 - fine.b * 0.4, 0.0, 1.0);
        ground = mix(ground, dirt, path);
        // Камушки: светлые крапины на тропе и где трава реже.
        float pebble = smoothstep(0.8, 0.86, micro.g) * near * (0.35 + path * 0.65 + (1.0 - mk.r) * 0.4);
        ground = mix(ground, mix(${glsl(0x9a948a)}, ${glsl(0xc9c2b4)}, micro.b), clamp(pebble, 0.0, 1.0));
        gPuddle = (1.0 - uAct) * smoothstep(0.53, 0.6, mid.b * 0.7 + fine.r * 0.3) * (0.35 + path * 0.65) * step(slope, 0.02);

        vec3 shore = mix(${glsl(0x77705f)}, ${glsl(0xa89c82)}, fine.a);
        ground = mix(shore, ground, smoothstep(0.15, 0.7, mk.a));

        float strata = texture2D(uNoise, vec2(vWPos.y * 0.03 + mid.r * 0.5, (vWPos.x + vWPos.z) * 0.004)).g;
        vec3 wn = normalize(vWNormal);
        vec4 rockFine = triplanar(uNoise, vWPos, wn, 0.16);
        vec4 rockMicro = triplanar(uNoise, vWPos, wn, 0.6);
        vec3 rock = mix(${glsl(0x5a585c)}, ${glsl(0x8f857b)}, strata * 0.75 + rockFine.r * 0.3);
        rock *= 0.86 + rockMicro.g * 0.28;
        // Слои породы: тёплые и холодные полосы по высоте, тёмные трещины.
        float bands = sin(vWPos.y * 0.42 + mid.r * 7.0 + fine.g * 1.5) * 0.5 + 0.5;
        rock *= mix(vec3(0.9, 0.92, 0.98), vec3(1.08, 1.02, 0.94), bands);
        rock *= 0.78 + 0.32 * smoothstep(0.18, 0.55, fine.r + micro.r * 0.25);
        gRock = smoothstep(0.13, 0.28, slope + (mid.g - 0.5) * 0.16) * smoothstep(9.0, 20.0, vWPos.y);
        gRock = max(gRock, smoothstep(52.0, 82.0, vWPos.y + mid.b * 22.0));
        // Осыпи у подножий: серый гравий на средних склонах.
        float scree = smoothstep(0.08, 0.18, slope) * smoothstep(0.34, 0.2, slope) * smoothstep(4.0, 12.0, vWPos.y) * smoothstep(60.0, 30.0, vWPos.y);
        ground = mix(ground, mix(${glsl(0x6e6a63)}, ${glsl(0xa49a8c)}, fine.g) * (0.85 + micro.r * 0.3), scree * 0.55 * (1.0 - gRock));
        ground = mix(ground, rock, gRock);

        float snowLine = vWPos.y + (mid.r - 0.5) * 40.0 + (fine.b - 0.5) * 10.0;
        gSnow = uAct * smoothstep(56.0, 78.0, snowLine) * smoothstep(0.66, 0.36, slope + (fine.g - 0.5) * 0.14);
        ground = mix(ground, ${glsl(0xeef4fb)}, gSnow);
        diffuseColor.rgb = ground * (1.0 - gPuddle * 0.55) * cloudShade(vWPos.xz, uNoise, uTime, uAct);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, gPuddle);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 bump = (fine.ba - 0.5) * (0.35 + gRock * 1.1) + (mid.ba - 0.5) * (0.12 + gRock * 1.4) + (micro.ba - 0.5) * 0.45 * near + (rockMicro.ba - 0.5) * 0.7 * gRock;
        normal = normalize(normal + (viewMatrix * vec4(bump.x, 0.0, bump.y, 0.0)).xyz * (1.0 - gSnow * 0.6) * (1.0 - gPuddle));`,
      );
  };
  material.customProgramCacheKey = () => 'igra-terrain';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  return mesh;
}
