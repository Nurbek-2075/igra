import * as THREE from 'three';
import { LAND_SIZE, SEGMENTS } from './height';
import { seededRandom } from './noise';
import { glsl, shared } from './shared';
import { heightTexture, maskTexture, STEPPE_COLOR } from './terrain';

const BLADES = 6;

/**
 * Трава ездит за камерой, поэтому видна везде. Два слоя: густой рядом и крупный вдали.
 * density от 0 до 1 уменьшает число травинок на слабых компьютерах.
 */
export class Grass {
  readonly group = new THREE.Group();
  private readonly layers: { geometry: THREE.InstancedBufferGeometry; count: number }[] = [];

  constructor(noise: THREE.Texture) {
    this.group.name = 'grass';
    this.addLayer(noise, 96, 34000, 0.82, 77, 0);
    this.addLayer(noise, 230, 36000, 1.5, 78, 40);
  }

  setDensity(density: number): void {
    for (const l of this.layers) l.geometry.instanceCount = Math.round(l.count * density);
  }

  private addLayer(noise: THREE.Texture, area: number, count: number, scale: number, seed: number, hole: number): void {
    const random = seededRandom(seed);
    const positions: number[] = [];
    const tip: number[] = [];
    for (let b = 0; b < BLADES; b++) {
      const a = (b / BLADES) * Math.PI * 2 + random() * 0.9;
      const r = 0.05 + random() * 0.24;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const px = -Math.sin(a) * 0.075;
      const pz = Math.cos(a) * 0.075;
      const h = 0.62 + random() * 0.38;
      const lean = 0.12 + random() * 0.22;
      positions.push(cx - px, -0.06, cz - pz, cx + px, -0.06, cz + pz, cx + Math.cos(a) * lean, h, cz + Math.sin(a) * lean);
      tip.push(0, 0, 1);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const offsets = new Float32Array(count * 4);
    for (let i = 0; i < offsets.length; i++) offsets[i] = random();
    geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4));
    geometry.instanceCount = count;

    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uFocus = shared.uFocus;
      shader.uniforms.uAct = shared.uAct;
      shader.uniforms.uWind = shared.uWind;
      shader.uniforms.uNoise = { value: noise };
      shader.uniforms.uMask = { value: maskTexture };
      shader.uniforms.uHeight = { value: heightTexture };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uAct;
          uniform vec3 uFocus;
          uniform vec2 uWind;
          uniform sampler2D uNoise;
          uniform sampler2D uMask;
          uniform sampler2D uHeight;
          attribute float aTip;
          attribute vec4 aOffset;
          varying vec3 vGrass;
          ${STEPPE_COLOR}`,
        )
        .replace(
          '#include <begin_vertex>',
          `vec2 cell = fract(aOffset.xy - uFocus.xz / ${area.toFixed(1)}) - 0.5;
          vec2 root = uFocus.xz + cell * ${area.toFixed(1)};
          vec2 uvLand = root / ${LAND_SIZE.toFixed(1)} + 0.5;
          vec4 mk = texture2D(uMask, uvLand);
          // Высоты лежат в узлах сетки, поэтому сдвиг на полпикселя.
          float groundY = texture2D(uHeight, uvLand * ${(SEGMENTS / (SEGMENTS + 1)).toFixed(6)} + ${(0.5 / (SEGMENTS + 1)).toFixed(6)}).r;

          float clump = texture2D(uNoise, root * 0.021).b;
          float fadeOut = smoothstep(0.5, 0.36, length(cell));
          float dense = step(aOffset.w * 0.8, mk.r * (0.4 + clump * 0.95));
          float size = (0.32 + aOffset.z * 0.4 + mk.b * 0.2) * (0.65 + clump * 0.75) * fadeOut * dense * ${scale.toFixed(2)} * smoothstep(${(hole - 9).toFixed(1)}, ${(hole + 0.1).toFixed(1)}, length(cell) * ${area.toFixed(1)});

          float ang = aOffset.w * 43.0;
          mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
          vec3 transformed = position * size;
          transformed.xz = rot * transformed.xz * 1.25;

          // Волна ветра бежит по степи. В дождь ветер сильнее.
          float wave = texture2D(uNoise, root * 0.009 - uWind * uTime * mix(0.06, 0.032, uAct)).a;
          float sway = (wave - 0.4) * mix(2.2, 1.5, uAct) + sin(uTime * mix(4.0, 2.4, uAct) + ang) * 0.09;
          transformed.xz += uWind * sway * size * aTip * 0.8;
          transformed += vec3(root.x, groundY, root.y);

          vec3 base = steppeColor(root, mk.b, uNoise, uAct);
          // Степь неровного цвета: сухие жёлтые и сочные зелёные пятна.
          float patchN = texture2D(uNoise, root * 0.0045 + 0.37).r;
          base = mix(base, base * vec3(1.16, 1.04, 0.64), smoothstep(0.55, 0.8, patchN) * 0.55);
          base = mix(base, base * vec3(0.84, 1.07, 0.8), smoothstep(0.42, 0.18, patchN) * 0.45);
          // Ковыль: светлые верхушки, ярче на гребне волны.
          vec3 feather = mix(base * 1.32, mix(${glsl(0xa8a68a)}, ${glsl(0xe6cf94)}, uAct), 0.34 * (1.0 - mk.b));
          vGrass = mix(base * 0.8, feather, aTip * (0.4 + wave * 0.75));
          // Тюльпаны и маки на верхушках редких кустиков, полянами. Только в ближнем слое.
          float meadow = smoothstep(0.44, 0.66, texture2D(uNoise, root * 0.013 + 0.71).g) * mk.r * (1.0 - mk.b);
          float flower = ${hole === 0 ? '1.0' : '0.6'} * step(aOffset.w, 0.2 * meadow) * smoothstep(0.35, 1.0, aTip);
          vec3 petal = aOffset.z < 0.45 ? ${glsl(0xc8281c)} : (aOffset.z < 0.8 ? ${glsl(0xe8b820)} : ${glsl(0xeee6d6)});
          vGrass = mix(vGrass, petal * mix(0.7, 1.0, uAct), flower);
          vGrass *= cloudShade(root, uNoise, uTime, uAct);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrass;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vGrass;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    material.customProgramCacheKey = () => `igra-grass-${area}`;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.layers.push({ geometry, count });
  }
}
