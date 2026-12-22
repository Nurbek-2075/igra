import * as THREE from 'three';
import { seededRandom } from '../../world/noise';
import { postUniforms, withPost } from '../../world/post';
import { shared } from '../../world/shared';

/** Дождь вокруг камеры, только в акте 1. Капли тонкие и полупрозрачные, поле боя видно. */
export function createRain(count = 3200): THREE.Mesh {
  const random = seededRandom(51);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uWind: shared.uWind, ...postUniforms() },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWind;
      attribute vec4 aSeed;
      varying float vFade;
      const vec3 BOX = vec3(70.0, 34.0, 70.0);
      void main() {
        vec3 fall = vec3(uWind.x * 5.0, -30.0 - aSeed.w * 9.0, uWind.y * 5.0);
        vec3 p = aSeed.xyz * BOX + fall * uTime;
        p = cameraPosition + mod(p - cameraPosition, BOX) - BOX * 0.5;
        vec3 dir = normalize(fall);
        vec3 side = normalize(cross(dir, p - cameraPosition));
        float d = distance(p, cameraPosition);
        p += side * position.x * (0.008 + d * 0.00045) + dir * position.y * (0.65 + aSeed.w * 0.5);
        vFade = smoothstep(3.0, 9.0, d) * smoothstep(38.0, 20.0, d) * (0.5 + aSeed.w * 0.5);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: withPost('varying float vFade;\nvoid main() { gl_FragColor = vec4(0.78, 0.84, 0.92, vFade * 0.3); }'),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}
