import * as THREE from 'three';
import { seededRandom } from '../../world/noise';
import { postUniforms, withPost } from '../../world/post';
import { shared } from '../../world/shared';

/** Стая в небе акта 2. Кружит над полем, машет крыльями вразнобой. */
export function createBirds(count = 26): THREE.Mesh {
  const random = seededRandom(19);
  const g = new THREE.InstancedBufferGeometry();
  // Два крыла и тело: x — размах, z — вперёд.
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.42, 0, 0, -0.34, -1.25, 0, -0.12, 0, 0, 0.42, 1.25, 0, -0.12, 0, 0, -0.34, 0, 0.03, 0.62, -0.09, 0, -0.55, 0.09, 0, -0.55], 3));
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, ...postUniforms() },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec4 aSeed;
      void main() {
        float a = -uTime * 0.09 + (aSeed.x - 0.5) * 0.75;
        float r = 95.0 + aSeed.y * 26.0 + sin(uTime * 0.21) * 14.0;
        vec3 c = vec3(cos(a) * r - 10.0, 46.0 + aSeed.z * 12.0 + sin(uTime * 0.6 + aSeed.w * 6.28) * 1.4, sin(a) * r - 45.0);
        vec3 fwd = vec3(sin(a), 0.0, -cos(a));
        vec3 right = vec3(fwd.z, 0.0, -fwd.x);
        // Несколько взмахов, потом парение.
        float beat = sin(uTime * 8.0 + aSeed.w * 40.0) * smoothstep(-0.2, 0.5, sin(uTime * 0.8 + aSeed.w * 20.0));
        vec3 p = position * (0.85 + aSeed.w * 0.4);
        p.y += abs(p.x) * (beat * 0.55 + 0.12);
        gl_Position = projectionMatrix * viewMatrix * vec4(c + right * p.x + vec3(0.0, p.y, 0.0) + fwd * p.z, 1.0);
      }`,
    fragmentShader: withPost('void main() { gl_FragColor = vec4(0.17, 0.15, 0.15, 1.0); }'),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  return mesh;
}
