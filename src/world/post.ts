import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { shared } from './shared';

/**
 * Свечение огня, искр и солнца, цветокоррекция и виньетка.
 * Сцена рисуется в буфер без тональной кривой, кривую и sRGB добавляет OutputPass.
 * Свои шейдеры (небо, дождь, птицы, частицы) пишут экранные цвета — для них toScene()
 * делает обратный пересчёт, и после OutputPass они выглядят как раньше.
 */

// Матрицы ACES из three (ACESFilmicToneMapping), по столбцам.
const ACES_IN = [0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777];
const ACES_OUT = [1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602];

function inverseColumns(cols: number[]): string {
  const m = new THREE.Matrix3().fromArray(cols).invert();
  return `mat3(${m.elements.map((v) => v.toFixed(6)).join(', ')})`;
}

/** GLSL: экранный цвет -> цвет сцены, который после ACES и sRGB даст тот же экранный. */
export const SCREEN_TO_SCENE = /* glsl */ `
uniform float uPost;
uniform float uExposureInv;
vec3 toScene(vec3 c) {
  if (uPost < 0.5) return c;
  c = clamp(c, 0.0, 0.995);
  vec3 lin = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 u = clamp(${inverseColumns(ACES_OUT)} * lin, 0.0, 1.0);
  vec3 A = 1.0 - 0.983729 * u;
  vec3 B = 0.0245786 - 0.4329510 * u;
  vec3 C = -0.000090537 - 0.238081 * u;
  vec3 v = (-B + sqrt(max(B * B - 4.0 * A * C, 0.0))) / (2.0 * A);
  return max(${inverseColumns(ACES_IN)} * v, 0.0) * uExposureInv;
}
`;

/** Добавляет toScene в конец фрагментного шейдера. gain — усиление для огня и искр: с ним они светятся. */
export function withPost(fragment: string, gain = 1): string {
  const end = fragment.lastIndexOf('}');
  return `${SCREEN_TO_SCENE}\n${fragment.slice(0, end)}\n  gl_FragColor.rgb = toScene(gl_FragColor.rgb) * mix(1.0, ${gain.toFixed(2)}, uPost);\n${fragment.slice(end)}`;
}

const IN_INV = new THREE.Matrix3().fromArray(ACES_IN).invert();
const OUT_INV = new THREE.Matrix3().fromArray(ACES_OUT).invert();

/** То же, что toScene в шейдере: нужно для цвета тумана. */
export function toSceneColor(screen: THREE.Color, exposureInv: number, out: THREE.Color): THREE.Color {
  const lin = [screen.r, screen.g, screen.b].map((c) => {
    c = Math.min(Math.max(c, 0), 0.995);
    return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const u = new THREE.Vector3(...lin).applyMatrix3(OUT_INV);
  const solve = (x: number) => {
    x = Math.min(Math.max(x, 0), 1);
    const A = 1 - 0.983729 * x, B = 0.0245786 - 0.432951 * x, C = -0.000090537 - 0.238081 * x;
    return (-B + Math.sqrt(Math.max(B * B - 4 * A * C, 0))) / (2 * A);
  };
  const v = new THREE.Vector3(solve(u.x), solve(u.y), solve(u.z)).applyMatrix3(IN_INV);
  return out.setRGB(Math.max(v.x, 0) * exposureInv, Math.max(v.y, 0) * exposureInv, Math.max(v.z, 0) * exposureInv);
}

export const postUniforms = () => ({ uPost: shared.uPost, uExposureInv: shared.uExposureInv });

/**
 * Перед свечением: «не-числа» (NaN, бесконечность) из отдельных пикселей заменяем нулём и
 * ограничиваем яркость. Без этого на встроенных видеокартах Intel свечение размазывало
 * такой пиксель на пол-экрана чёрным прямоугольником.
 */
const SANITIZE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Intel при сглаживании превращает «не-число» в огромное значение — его тоже убираем.
      bool bad = any(isnan(c)) || any(isinf(c)) || max(c.r, max(c.g, c.b)) > 64.0;
      gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(min(c.rgb, vec3(32.0)), c.a);
    }`,
};

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uAct: shared.uAct, uTime: shared.uTime, uEpic: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAct;
    uniform float uTime;
    uniform float uEpic;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // 1457 — холоднее и бледнее, 1465 — теплее и сочнее.
      c = mix(vec3(l), c, mix(0.9, 1.1, uAct));
      c = (c - 0.5) * (mix(1.04, 1.07, uAct) + uEpic * 0.05) + 0.5;
      vec3 warm = mix(vec3(0.97, 1.0, 1.05), vec3(1.04, 1.0, 0.94), uAct);
      c *= mix(vec3(1.0), warm, smoothstep(0.15, 0.85, l) * 0.8);
      // Ультра: тёплые света и холодные тени, как в кино, и лёгкое зерно плёнки.
      vec3 shadowTint = mix(vec3(0.95, 0.99, 1.06), vec3(0.94, 1.0, 1.05), uAct);
      c *= mix(vec3(1.0), shadowTint, uEpic * smoothstep(0.5, 0.05, l));
      float grain = fract(sin(dot(vUv * 1000.0 + fract(uTime * 7.3) * 91.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += grain * 0.018 * uEpic;
      vec2 d = vUv - 0.5;
      c *= 1.0 - dot(d, d) * (0.6 + uEpic * 0.25);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class Post {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  /**
   * На встроенных видеокартах Intel полные модели воинов в буфере постобработки дают неверный цвет
   * (белые пятна на отрядах). Там постобработку не включаем: картинка как без неё, всё остальное работает.
   */
  private readonly safeMode: boolean;
  private ratio = 0;
  private width = 0;
  private height = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // Свой буфер с MSAA: обычное сглаживание холста в постобработке не работает.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    this.safeMode = /intel/i.test(gpu);
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new ShaderPass(SANITIZE));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.55, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
  }

  /** level — уровень авто-качества: с 2 нет свечения, с 3 нет постобработки вообще. */
  render(scene: THREE.Scene, camera: THREE.Camera, level: number): void {
    const on = level < 3 && !this.safeMode;
    shared.uPost.value = on ? 1 : 0;
    shared.uExposureInv.value = 0.6 / this.renderer.toneMappingExposure;
    this.fixFog(scene, on);
    if (!on) {
      this.renderer.render(scene, camera);
      return;
    }
    this.sync();
    this.bloom.enabled = level < 2;
    const epic = level === 0 ? 1 : 0;
    this.bloom.strength = 0.32 + shared.uAct.value * 0.14 + epic * 0.12;
    this.grade.uniforms.uEpic.value = epic;
    this.composer.render();
  }

  /**
   * В three туман подмешивается после тональной кривой, то есть в экранных цветах.
   * С постобработкой кривая идёт в конце, поэтому цвет тумана пересчитываем, как небо —
   * иначе дальние горы темнее неба и их вершины торчат зубцами.
   */
  private fogBase = new THREE.Color();
  private fogSet = new THREE.Color(-1, -1, -1);
  private fixFog(scene: THREE.Scene, on: boolean): void {
    const fog = scene.fog as THREE.Fog | null;
    if (!fog) return;
    if (!fog.color.equals(this.fogSet)) this.fogBase.copy(fog.color);
    // Без постобработки туман подмешивается к экранному цвету как sRGB-цвет горизонта.
    if (on) toSceneColor(this.fogBase.clone().convertLinearToSRGB(), shared.uExposureInv.value, fog.color);
    else fog.color.copy(this.fogBase);
    this.fogSet.copy(fog.color);
  }

  private sync(): void {
    const ratio = this.renderer.getPixelRatio();
    const size = this.renderer.getSize(new THREE.Vector2());
    if (ratio === this.ratio && size.x === this.width && size.y === this.height) return;
    this.ratio = ratio;
    this.width = size.x;
    this.height = size.y;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(size.x, size.y);
  }
}
