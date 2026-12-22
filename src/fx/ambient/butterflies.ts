import * as THREE from 'three';
import { LAND_SIZE, SEGMENTS } from '../../world/height';
import { seededRandom } from '../../world/noise';
import { postUniforms, withPost } from '../../world/post';
import { shared } from '../../world/shared';
import { heightTexture } from '../../world/terrain';

/**
 * Бабочки и светящаяся пыльца над степью в солнечном акте 2.
 * Ездят за камерой, как трава: видны вокруг того места, куда она смотрит.
 */
const GROUND = /* glsl */ `
uniform sampler2D uHeight;
float groundAt(vec2 xz) {
  vec2 uv = xz / ${LAND_SIZE.toFixed(1)} + 0.5;
  return texture2D(uHeight, uv * ${(SEGMENTS / (SEGMENTS + 1)).toFixed(6)} + ${(0.5 / (SEGMENTS + 1)).toFixed(6)}).r;
}`;

export function createButterflies(count = 90): THREE.Mesh {
  const random = seededRandom(77);
  const g = new THREE.InstancedBufferGeometry();
  // Два крыла: x — размах, z — вперёд.
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.5, 0, 0, -0.5, 1, 0, -0.3, 0, 0, 0.5, 1, 0, -0.3, 1, 0, 0.6,
    0, 0, 0.5, 0, 0, -0.5, -1, 0, -0.3, 0, 0, 0.5, -1, 0, -0.3, -1, 0, 0.6,
  ], 3));
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uFocus: shared.uFocus, uHeight: { value: heightTexture }, ...postUniforms() },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFocus;
      attribute vec4 aSeed;
      varying vec3 vColor;
      ${GROUND}
      void main() {
        float area = 64.0;
        vec2 cell = fract(aSeed.xy - uFocus.xz / area) - 0.5;
        vec2 root = uFocus.xz + cell * area;
        float fade = smoothstep(0.5, 0.36, length(cell));
        float t = uTime * (0.8 + aSeed.z * 0.6) + aSeed.w * 40.0;
        vec3 c = vec3(root.x + sin(t * 0.7) * 1.6, groundAt(root) + 0.5 + aSeed.z * 1.1 + sin(t * 2.1) * 0.25, root.y + cos(t * 0.53) * 1.6);
        float yaw = t * 0.7 + aSeed.x * 6.28;
        vec3 p = position * 0.1 * fade;
        p.y += abs(p.x) * sin(uTime * 19.0 + aSeed.w * 50.0) * 1.3;
        p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
        vColor = aSeed.z < 0.45 ? vec3(0.96, 0.94, 0.86) : (aSeed.z < 0.8 ? vec3(0.96, 0.8, 0.22) : vec3(0.92, 0.45, 0.12));
        gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.0);
      }`,
    fragmentShader: withPost('varying vec3 vColor;\nvoid main() { gl_FragColor = vec4(vColor, 1.0); }'),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'butterflies';
  mesh.frustumCulled = false;
  return mesh;
}

export function createPollen(count = 420): THREE.Points {
  const random = seededRandom(78);
  const g = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uFocus: shared.uFocus, uHeight: { value: heightTexture }, ...postUniforms() },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFocus;
      attribute vec4 aSeed;
      varying float vA;
      ${GROUND}
      void main() {
        float area = 80.0;
        vec2 drift = vec2(uTime * 0.25, uTime * 0.1) / area;
        vec2 cell = fract(aSeed.xy + drift - uFocus.xz / area) - 0.5;
        vec2 root = uFocus.xz + cell * area;
        float rise = fract(aSeed.z + uTime * 0.02);
        vec3 c = vec3(root.x, groundAt(root) + 0.4 + rise * 6.0, root.y);
        vA = smoothstep(0.5, 0.3, length(cell)) * sin(rise * 3.14159) * (0.55 + 0.45 * sin(uTime * 2.0 + aSeed.w * 30.0));
        vec4 mv = viewMatrix * vec4(c, 1.0);
        gl_PointSize = clamp(90.0 / -mv.z, 1.0, 5.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: withPost(/* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.0, d) * vA;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.5) * a * 0.8, a);
      }`, 2.2),
  });
  const points = new THREE.Points(g, material);
  points.name = 'pollen';
  points.frustumCulled = false;
  return points;
}
