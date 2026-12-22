import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const CLIPS = ['idle', 'move', 'attack', 'death'] as const;
export type ClipName = (typeof CLIPS)[number];
export type UnitName = 'archer' | 'spear' | 'batyr' | 'khan' | 'people' | 'women' | 'horse';

/** Кадров на движение. Записываем на один больше: последний равен первому, петля идёт без рывка. */
export const FRAMES = 16;

export interface BakedUnit {
  name: UnitName;
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  /** Строка — кадр, столбец — точка модели. Сначала все положения, ниже все нормали. */
  motion: THREE.DataTexture;
  rows: number;
  map: THREE.Texture;
  mask: THREE.Texture;
  clips: Record<ClipName, { start: number; duration: number }>;
}

/** Проигрывает движения один раз и записывает их в текстуру. Дальше всё считает видеокарта. */
export async function bakeUnit(name: UnitName): Promise<BakedUnit> {
  const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
  let near!: THREE.SkinnedMesh;
  let far!: THREE.SkinnedMesh;
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    if (o.name.endsWith('_far')) far = o;
    else near = o;
  });
  const g = near.geometry;
  const count = g.attributes.position.count;
  if (far.geometry.attributes.position.count !== count) throw new Error(`${name}: у дальней модели другие точки`);

  const rows = gltf.animations.length * (FRAMES + 1);
  const data = new Uint16Array(count * rows * 2 * 4);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const { bones, boneInverses } = near.skeleton;
  const matrices = bones.map(() => new THREE.Matrix4());
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const half = THREE.DataUtils.toHalfFloat;
  const clips = {} as BakedUnit['clips'];

  let row = 0;
  for (const clipName of CLIPS) {
    const clip = gltf.animations.find((c) => c.name === clipName);
    if (!clip) continue;
    clips[clipName] = { start: row, duration: clip.duration };
    mixer.stopAllAction();
    mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    for (let f = 0; f <= FRAMES; f++, row++) {
      mixer.setTime((f / FRAMES) * clip.duration);
      gltf.scene.updateMatrixWorld(true);
      bones.forEach((b, i) => matrices[i].multiplyMatrices(b.matrixWorld, boneInverses[i]));
      for (let v = 0; v < count; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        const nx = nor.getX(v), ny = nor.getY(v), nz = nor.getZ(v);
        let ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(v, k);
          if (w === 0) continue;
          const e = matrices[si.getComponent(v, k)].elements;
          ax += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
          ay += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
          az += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
          bx += w * (e[0] * nx + e[4] * ny + e[8] * nz);
          by += w * (e[1] * nx + e[5] * ny + e[9] * nz);
          bz += w * (e[2] * nx + e[6] * ny + e[10] * nz);
        }
        const p = (row * count + v) * 4;
        data[p] = half(ax); data[p + 1] = half(ay); data[p + 2] = half(az); data[p + 3] = half(1);
        const q = ((row + rows) * count + v) * 4;
        const l = Math.hypot(bx, by, bz) || 1;
        data[q] = half(bx / l); data[q + 1] = half(by / l); data[q + 2] = half(bz / l); data[q + 3] = half(0);
      }
    }
  }
  clips.move ??= clips.idle;
  clips.attack ??= clips.idle;
  clips.death ??= clips.idle;

  const motion = new THREE.DataTexture(data, count, rows * 2, THREE.RGBAFormat, THREE.HalfFloatType);
  motion.needsUpdate = true;
  const material = near.material as THREE.MeshStandardMaterial;
  // Резкость текстур воинов под углом камеры (видеокарта сама ограничит своим максимумом).
  material.map!.anisotropy = 16;
  const slim = (source: THREE.BufferGeometry) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', source.attributes.position);
    out.setAttribute('normal', source.attributes.normal);
    out.setAttribute('uv', source.attributes.uv);
    out.setIndex(source.index);
    return out;
  };
  return { name, near: slim(g), far: slim(far.geometry), motion, rows, map: material.map!, mask: material.aoMap!, clips };
}
