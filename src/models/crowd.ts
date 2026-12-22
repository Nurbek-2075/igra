import * as THREE from 'three';
import { FRAMES, type BakedUnit, type ClipName } from './bake';

export interface Figure {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  clip: ClipName;
  /** Доля движения, 0–1. */
  time: number;
  /** Кадр, из которого плавно переходим, и вес старой позы. */
  from: number;
  blend: number;
  /** Цвет ткани, линейный. */
  tint: THREE.Color;
  /** Общая яркость фигуры, около 1. */
  shade: number;
}

const HEAD = /* glsl */ `
uniform sampler2D uMotion;
uniform int uRows;
attribute vec4 iPlace; // x, y, z, поворот
attribute vec4 iFrame; // кадр, следующий кадр, доля, старый кадр
attribute vec2 iLook;  // вес старого кадра, размер
vec3 motionAt(float row) { return texelFetch(uMotion, ivec2(gl_VertexID, int(row)), 0).xyz; }
mat3 turn() { float s = sin(iPlace.w), c = cos(iPlace.w); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
`;
const POSITION = /* glsl */ `
vec3 transformed = mix(motionAt(iFrame.x), motionAt(iFrame.y), iFrame.z);
if (iLook.x > 0.001) transformed = mix(transformed, motionAt(iFrame.w), iLook.x);
transformed = turn() * transformed * iLook.y + iPlace.xyz;`;

/** Одинаковые фигуры одним вызовом. Вблизи полная модель, вдали упрощённая. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly layers: { mesh: THREE.Mesh; place: Float32Array; frame: Float32Array; look: Float32Array; color: Float32Array; count: number }[] = [];
  private readonly material: THREE.MeshStandardMaterial;

  constructor(private readonly unit: BakedUnit, private readonly capacity: number) {
    const uniforms = { uMotion: { value: unit.motion }, uRows: { value: unit.rows }, uMask: { value: unit.mask } };
    this.material = new THREE.MeshStandardMaterial({ map: unit.map, roughness: 0.82, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${HEAD}\nattribute vec4 iColor;\nvarying vec4 vTeam;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turn() * texelFetch(uMotion, ivec2(gl_VertexID, int(iFrame.x) + uRows), 0).xyz;')
        .replace('#include <begin_vertex>', `${POSITION}\nvTeam = iColor;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uMask;\nvarying vec4 vTeam;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float team = texture2D(uMask, vMapUv).g;
          float tone = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(tone), 0.22) * 1.6, vTeam.rgb * (0.4 + tone * 1.5), team) * vTeam.a;`,
        )
        // Подсветка контура: силуэты воинов и коней читаются на фоне степи.
        .replace(
          '#include <opaque_fragment>',
          `float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
          outgoingLight += vec3(0.55, 0.6, 0.7) * rim * 0.22 * (0.6 + 0.4 * diffuseColor.r);
          #include <opaque_fragment>`,
        );
    };
    this.material.customProgramCacheKey = () => 'igra-crowd';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <begin_vertex>', POSITION);
    };
    depth.customProgramCacheKey = () => 'igra-crowd-depth';

    // Третий слой рисует только тени, всегда упрощённой моделью.
    for (const [source, role] of [[unit.near, 'near'], [unit.far, 'far'], [unit.far, 'shadow']] as const) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = source.index;
      for (const key of ['position', 'normal', 'uv']) g.setAttribute(key, source.attributes[key]);
      const array = (name: string, size: number) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
        a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(name, a);
        return a.array as Float32Array;
      };
      const layer = { place: array('iPlace', 4), frame: array('iFrame', 4), look: array('iLook', 2), color: array('iColor', 4), count: 0 };
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, role === 'shadow' ? shadowOnly : this.material);
      mesh.customDepthMaterial = depth;
      mesh.castShadow = role === 'shadow';
      mesh.receiveShadow = role !== 'shadow';
      mesh.frustumCulled = false;
      mesh.name = `${unit.name}-${role}`;
      this.group.add(mesh);
      this.layers.push({ mesh, ...layer });
    }
  }

  begin(): void {
    for (const l of this.layers) l.count = 0;
  }

  /** distance — до камеры: от него зависит, какая модель нужна. */
  add(f: Figure, distance: number, nearLimit: number, shadow: boolean): void {
    this.write(this.layers[distance < nearLimit ? 0 : 1], f);
    if (shadow) this.write(this.layers[2], f);
  }

  end(): void {
    for (const l of this.layers) {
      const g = l.mesh.geometry as THREE.InstancedBufferGeometry;
      g.instanceCount = l.count;
      l.mesh.visible = l.count > 0;
      for (const [name, size] of [['iPlace', 4], ['iFrame', 4], ['iLook', 2], ['iColor', 4]] as const) {
        const a = g.attributes[name] as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, l.count * size);
        a.needsUpdate = true;
      }
    }
  }

  /** Номер строки текстуры для позы: нужен, чтобы плавно уйти из неё в другое движение. */
  frameOf(clip: ClipName, time: number): number {
    return this.unit.clips[clip].start + Math.round(THREE.MathUtils.clamp(time, 0, 1) * FRAMES);
  }

  duration(clip: ClipName): number {
    return this.unit.clips[clip].duration;
  }

  private write(l: (typeof this.layers)[number], f: Figure): void {
    if (l.count >= this.capacity) return;
    const i = l.count++;
    const t = THREE.MathUtils.clamp(f.time, 0, 0.99999) * FRAMES;
    const base = this.unit.clips[f.clip].start + Math.floor(t);
    l.place.set([f.x, f.y, f.z, f.yaw], i * 4);
    l.frame.set([base, base + 1, t - Math.floor(t), f.from], i * 4);
    l.look[i * 2] = f.blend;
    l.look[i * 2 + 1] = f.scale;
    l.color.set([f.tint.r, f.tint.g, f.tint.b, f.shade], i * 4);
  }
}

const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
