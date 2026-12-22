import * as THREE from 'three';
import { seededRandom } from '../../world/noise';
import { postUniforms, withPost } from '../../world/post';
import { shared } from '../../world/shared';

export interface Emitter {
  position: THREE.Vector3;
  /** Высота, на которую поднимается струя. */
  rise: number;
  size: number;
}

const VERTEX = /* glsl */ `
uniform float uTime;
uniform vec2 uWind;
uniform float uSpeed, uGrow0, uGrow1, uDrift, uTall, uSpin;
attribute vec3 aOrigin;
attribute vec4 aData; // фаза, подъём, размер, случайное
varying vec2 vUv;
varying float vLife;
varying float vRand;
varying float vDist;
void main() {
  float life = fract(uTime * uSpeed * (0.85 + aData.w * 0.3) + aData.x);
  vLife = life;
  vRand = aData.w;
  vUv = uv;
  vec3 p = aOrigin;
  p.y += life * aData.y;
  // Чем выше, тем сильнее сносит ветром.
  p.xz += uWind * life * life * aData.y * uDrift;
  p.x += sin(uTime * 0.7 + aData.w * 30.0 + life * 5.0) * 0.08 * aData.y * life;
  p.z += cos(uTime * 0.5 + aData.w * 21.0 + life * 4.0) * 0.07 * aData.y * life;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float a = (aData.w * 6.28 + life * (aData.w - 0.5) * 2.4) * uSpin;
  vec2 corner = mat2(cos(a), -sin(a), sin(a), cos(a)) * vec2(position.x, position.y * uTall);
  mv.xy += corner * aData.z * mix(uGrow0, uGrow1, life);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const NOISE_PARS = 'uniform sampler2D uNoise;\nuniform float uTime;\nuniform float uAct;\nvarying vec2 vUv;\nvarying float vLife;\nvarying float vRand;\nvarying float vDist;';

const KINDS = {
  smoke: {
    per: 18, uniforms: { uSpeed: 0.075, uGrow0: 0.35, uGrow1: 2.9, uDrift: 0.55, uTall: 1, uSpin: 1 }, blending: THREE.NormalBlending,
    fragment: `float d = length(vUv - 0.5) * 2.0;
      float n = texture2D(uNoise, vUv * 0.32 + vRand).r;
      float a = smoothstep(1.0, 0.15, d + (n - 0.5) * 0.9) * smoothstep(0.0, 0.1, vLife) * (1.0 - vLife) * 0.34;
      vec3 c = mix(vec3(0.22, 0.225, 0.235), vec3(0.93, 0.87, 0.8), uAct) * (0.82 + n * 0.32);
      gl_FragColor = vec4(c, a);`,
  },
  fire: {
    per: 22, uniforms: { uSpeed: 0.85, uGrow0: 1, uGrow1: 0.28, uDrift: 0.4, uTall: 1.35, uSpin: 0 }, blending: THREE.AdditiveBlending,
    fragment: `vec2 p = (vUv - 0.5) * 2.0;
      float n = texture2D(uNoise, vec2(vUv.x * 0.3 + vRand, vUv.y * 0.25 - uTime * 0.5)).r;
      float a = smoothstep(1.0, 0.1, length(vec2(p.x * (1.0 + vUv.y * 1.2), p.y)) + (n - 0.5) * 1.1) * (1.0 - vLife) * smoothstep(0.0, 0.08, vLife);
      vec3 c = mix(vec3(1.0, 0.8, 0.34), vec3(1.0, 0.26, 0.04), clamp(vLife * 1.3 + p.y * 0.3, 0.0, 1.0));
      gl_FragColor = vec4(c * a * 0.75, a);`,
  },
  sparks: {
    per: 14, uniforms: { uSpeed: 0.42, uGrow0: 1, uGrow1: 0.4, uDrift: 1.1, uTall: 1, uSpin: 1 }, blending: THREE.AdditiveBlending,
    fragment: `float a = smoothstep(1.0, 0.0, length(vUv - 0.5) * 2.0) * (1.0 - vLife) * step(0.25, fract(vRand * 17.0 + uTime * 3.0));
      gl_FragColor = vec4(vec3(1.0, 0.55, 0.16) * a, a);`,
  },
  glow: {
    // Отсвет огня на земле и в воздухе: дешевле настоящих источников света.
    per: 1, uniforms: { uSpeed: 0, uGrow0: 1, uGrow1: 1, uDrift: 0, uTall: 0.7, uSpin: 0 }, blending: THREE.AdditiveBlending,
    fragment: `float d = length(vUv - 0.5) * 2.0;
      float a = pow(max(1.0 - d, 0.0), 2.2) * (0.3 + 0.05 * sin(uTime * 11.0 + vRand * 9.0) + 0.04 * sin(uTime * 23.0)) * mix(1.0, 0.35, uAct);
      gl_FragColor = vec4(vec3(1.0, 0.42, 0.13) * a, a);`,
  },
} as const;

/** Частицы целиком считает видеокарта: процессору остаётся только список мест. */
export class Particles {
  readonly group = new THREE.Group();
  private readonly emitters: Emitter[] = [];
  private readonly material: THREE.ShaderMaterial;
  private mesh?: THREE.Mesh;

  constructor(private readonly kind: keyof typeof KINDS, noise: THREE.Texture) {
    const k = KINDS[kind];
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: k.blending,
      uniforms: {
        uTime: shared.uTime, uWind: shared.uWind, uAct: shared.uAct, uNoise: { value: noise }, ...postUniforms(),
        ...Object.fromEntries(Object.entries(k.uniforms).map(([key, value]) => [key, { value }])),
      },
      vertexShader: VERTEX,
      fragmentShader: withPost(`${NOISE_PARS}\nvoid main() {\n${k.fragment}\n}`, k.blending === THREE.AdditiveBlending ? 2.6 : 1),
    });
  }

  add(e: Emitter): Emitter {
    this.emitters.push(e);
    this.rebuild();
    return e;
  }

  remove(e: Emitter): void {
    const i = this.emitters.indexOf(e);
    if (i < 0) return;
    this.emitters.splice(i, 1);
    this.rebuild();
  }

  private rebuild(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    if (this.emitters.length === 0) return;
    const { per } = KINDS[this.kind];
    const random = seededRandom(this.kind.length * 97);
    const plane = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position);
    g.setAttribute('uv', plane.attributes.uv);
    const origin: number[] = [];
    const data: number[] = [];
    for (const e of this.emitters) {
      for (let i = 0; i < per; i++) {
        const spread = this.kind === 'fire' ? e.size * 1.25 : this.kind === 'sparks' ? e.rise * 0.12 : 0;
        origin.push(e.position.x + (random() - 0.5) * spread, e.position.y, e.position.z + (random() - 0.5) * spread);
        data.push((i + random() * 0.6) / per, e.rise, e.size, random());
      }
    }
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origin), 3));
    g.setAttribute('aData', new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    g.instanceCount = data.length / 4;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = this.kind === 'smoke' ? 4 : 5;
    this.group.add(this.mesh);
  }
}

/** Костёр целиком: огонь, дым, искры и отсвет. */
export class Fires {
  readonly group = new THREE.Group();
  private readonly parts: Particles[];
  private readonly lit: Emitter[][] = [];

  constructor(noise: THREE.Texture) {
    this.parts = (['smoke', 'fire', 'sparks', 'glow'] as const).map((k) => new Particles(k, noise));
    this.group.add(...this.parts.map((p) => p.group));
  }

  light(x: number, y: number, z: number, power: number): Emitter[] {
    const at = (h: number) => new THREE.Vector3(x, y + h, z);
    const e: Emitter[] = [
      { position: at(1.2 * power), rise: 17 * power, size: 1.9 * power },
      { position: at(0.35), rise: 2 * power, size: 1.25 * power },
      { position: at(0.6), rise: 6.5 * power, size: 0.09 },
      { position: at(0.9 * power), rise: 0, size: 11 * power },
    ];
    e.forEach((x2, i) => this.parts[i].add(x2));
    this.lit.push(e);
    return e;
  }

  /** Гасит один костёр: то, что вернул light(). */
  remove(fire: Emitter[]): void {
    const i = this.lit.indexOf(fire);
    if (i < 0) return;
    this.lit.splice(i, 1);
    fire.forEach((x, part) => this.parts[part].remove(x));
  }

  clear(): void {
    for (const e of [...this.lit]) this.remove(e);
  }
}
