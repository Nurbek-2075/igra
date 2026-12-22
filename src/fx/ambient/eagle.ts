import * as THREE from 'three';
import { postUniforms, withPost } from '../../world/post';
import { shared } from '../../world/shared';

/** Беркут: медленно парит кругами над полем, изредка взмахивает крыльями. Только в акте 2. */
export function createEagle(): THREE.Mesh {
  // Тело и два широких крыла с «пальцами» на концах. x — размах, z — вперёд.
  const pts: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pts.push(...a, ...b, ...c);
  for (const s of [-1, 1]) {
    tri([0, 0, 0.5], [0, 0, -0.6], [s * 1.2, 0, -0.1]);
    tri([s * 1.2, 0, -0.1], [s * 1.2, 0, 0.35], [0, 0, 0.5]);
    tri([s * 1.2, 0, 0.35], [s * 1.2, 0, -0.1], [s * 2.3, 0, 0.05]);
    for (let f = 0; f < 3; f++) tri([s * 2.1, 0, 0.12 - f * 0.12], [s * 2.1, 0, 0.02 - f * 0.12], [s * 2.75, 0, 0.05 - f * 0.17]);
  }
  tri([0, 0.05, 0.95], [-0.16, 0, 0.3], [0.16, 0, 0.3]);
  tri([-0.35, 0, -0.55], [0.35, 0, -0.55], [0, 0, -1.25]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, ...postUniforms() },
    vertexShader: /* glsl */ `
      uniform float uTime;
      void main() {
        float a = uTime * 0.05;
        float r = 72.0 + sin(uTime * 0.07) * 18.0;
        vec3 c = vec3(cos(a) * r, 62.0 + sin(uTime * 0.11) * 6.0, sin(a) * r - 30.0);
        vec3 fwd = normalize(vec3(-sin(a), 0.0, cos(a)));
        vec3 right = vec3(fwd.z, 0.0, -fwd.x);
        vec3 p = position * 1.6;
        // Почти всё время парит; раз в полминуты несколько взмахов.
        float flap = sin(uTime * 5.0) * smoothstep(0.92, 1.0, sin(uTime * 0.21));
        p.y += abs(p.x) * (0.1 + flap * 0.45);
        // Крен в повороте: внутреннее крыло ниже.
        p.y -= p.x * 0.18;
        gl_Position = projectionMatrix * viewMatrix * vec4(c + right * p.x + vec3(0.0, p.y, 0.0) + fwd * p.z, 1.0);
      }`,
    fragmentShader: withPost('void main() { gl_FragColor = vec4(0.2, 0.15, 0.1, 1.0); }'),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'eagle';
  mesh.frustumCulled = false;
  return mesh;
}
