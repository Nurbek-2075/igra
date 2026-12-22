import * as THREE from 'three';
import { glsl, shared } from './shared';
import { heightAt, riverX } from './height';

/** Лента воды по руслу: течение, блики, отражение неба, пена у берегов. */
export function createRiver(noiseTexture: THREE.Texture): THREE.Mesh {
  const zStart = -500;
  const zEnd = 500;
  const along = 340;
  const across = 12;
  const half = 13;
  const positions: number[] = [];
  const flow: number[] = [];
  const depth: number[] = [];
  const index: number[] = [];
  let length = 0;

  for (let i = 0; i <= along; i++) {
    const z = zStart + ((zEnd - zStart) * i) / along;
    const x = riverX(z);
    const tx = riverX(z + 0.5) - riverX(z - 0.5);
    const inv = 1 / Math.hypot(tx, 1);
    const level = 0;
    if (i > 0) length += (zEnd - zStart) / along / inv;
    for (let j = 0; j <= across; j++) {
      const s = (j / across) * 2 - 1;
      const px = x + inv * s * half;
      const pz = z - tx * inv * s * half;
      positions.push(px, level, pz);
      flow.push(s * half, length);
      depth.push(level - heightAt(px, pz));
      if (i < along && j < across) {
        const a = i * (across + 1) + j;
        const b = a + across + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
  geometry.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0, transparent: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSkyLight = shared.uSkyLight;
    shader.uniforms.uNoise = { value: noiseTexture };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aFlow;\nattribute float aDepth;\nvarying vec2 vFlow;\nvarying float vDepth;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlow = aFlow;\nvDepth = aDepth;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSkyLight;
        uniform sampler2D uNoise;
        varying vec2 vFlow;
        varying float vDepth;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 w1 = texture2D(uNoise, vec2(vFlow.x * 0.045, vFlow.y * 0.022 - uTime * 0.034));
        vec4 w2 = texture2D(uNoise, vec2(vFlow.x * 0.11 + 0.37, vFlow.y * 0.06 - uTime * 0.115));
        float deep = smoothstep(0.0, 1.7, vDepth);
        vec3 water = mix(${glsl(0x5f9c8f)}, ${glsl(0x174f5e)}, deep);
        float foamLine = smoothstep(0.34, 0.04, vDepth) * smoothstep(0.62, 0.86, w2.r + w1.g * 0.45) * 0.8;
        float streak = smoothstep(0.68, 0.8, w2.g * 0.45 + w1.b * 0.7) * 0.16;
        float foam = clamp(foamLine + streak, 0.0, 1.0);
        diffuseColor.rgb = mix(water, vec3(0.86, 0.92, 0.93), foam);
        diffuseColor.a = clamp(smoothstep(-0.02, 0.16, vDepth) * (0.6 + deep * 0.34) + foam * 0.4, 0.0, 0.97) * step(-0.05, vDepth);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 ripple = (w1.ba - 0.5) * 0.26 + (w2.ba - 0.5) * 0.2;
        normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float fres = 0.05 + 0.95 * pow(1.0 - facing, 4.0);
        totalEmissiveRadiance += uSkyLight * fres * (1.0 - foam) * 0.75;`,
      );
  };
  material.customProgramCacheKey = () => 'igra-river';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'river';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}
