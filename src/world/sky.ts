import * as THREE from 'three';
import { MOODS } from './light';
import { postUniforms, withPost } from './post';
import { shared } from './shared';

/** Купол неба: тяжёлые тучи в акте 1, рассвет с подсвеченными облаками в акте 2. */
export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;

  constructor(noise: THREE.Texture) {
    this.uniforms = {
      uTime: shared.uTime,
      uAct: shared.uAct,
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() },
      uNoise: { value: noise },
      ...postUniforms(),
    };
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: withPost(/* glsl */ `
        uniform vec3 uTop, uHorizon, uSun, uSunDir;
        uniform float uTime, uAct;
        uniform sampler2D uNoise;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          float s = max(dot(d, uSunDir), 0.0);
          // У горизонта со стороны солнца небо золотое, с другой стороны голубое.
          float side = pow(max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz)) * 0.5 + 0.5, 1e-4), 2.2);
          vec3 low = mix(uHorizon, vec3(1.0, 0.8, 0.52), side * uAct * 0.85 * smoothstep(0.5, 0.0, h) * smoothstep(-0.02, 0.05, d.y));
          vec3 c = mix(low, uTop, pow(smoothstep(0.0, 0.72, h) + 1e-4, 0.62));
          c += uSun * uAct * (pow(s + 1e-4, 9.0) * 0.26 + pow(s + 1e-4, 160.0) * 0.5);
          c = mix(c, vec3(1.0, 0.96, 0.84), uAct * smoothstep(0.9990, 0.9994, s) * step(0.0, d.y));

          vec2 uv = d.xz / (d.y + 0.17);
          float drift = uTime * mix(0.0045, 0.0011, uAct);
          float n1 = texture2D(uNoise, uv * 0.055 + vec2(drift, 0.0)).r;
          float n = n1 * 0.62 + texture2D(uNoise, uv * 0.16 + vec2(drift * 1.8, drift * 0.7)).g * 0.38;

          // Акт 1: сплошные тучи с тёмным брюхом.
          vec3 storm = mix(uTop * 0.62, uHorizon * 1.05, smoothstep(0.3, 0.72, n));
          vec3 act1 = mix(uHorizon, storm, smoothstep(0.24, 0.62, d.y));

          // Акт 2: редкие облака, край к солнцу светится.
          float cover = smoothstep(0.46, 0.7, n) * smoothstep(0.03, 0.2, d.y);
          float lit = texture2D(uNoise, uv * 0.055 + uSunDir.xz * 0.02 + vec2(drift, 0.0)).r;
          vec3 cloud = mix(uHorizon * vec3(0.86, 0.82, 0.88), vec3(1.0, 0.89, 0.74), clamp((n - lit) * 3.6 + 0.6, 0.0, 1.0));
          vec3 act2 = mix(c, cloud, cover * 0.88);
          gl_FragColor = vec4(mix(act1, act2, uAct), 1.0);
        }`),
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1300, 40, 24), material);
    this.mesh.name = 'sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  setMood(act: 1 | 2): void {
    const m = MOODS[act];
    const c = new THREE.Color();
    // Небо выводится без тональной кривой, поэтому берём экранные цвета.
    c.setHex(m.top).getRGB(this.uniforms.uTop.value as THREE.Color, THREE.SRGBColorSpace);
    c.setHex(m.horizon).getRGB(this.uniforms.uHorizon.value as THREE.Color, THREE.SRGBColorSpace);
    c.setHex(m.sun).getRGB(this.uniforms.uSun.value as THREE.Color, THREE.SRGBColorSpace);
    (this.uniforms.uSunDir.value as THREE.Vector3).copy(m.sunDirection);
  }
}
