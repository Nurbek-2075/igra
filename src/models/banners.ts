import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Knowledge } from '../core/types';
import { shared } from '../world/shared';
import { drawHorn, FELT } from './ornament';

/** Полотнище смотрит по ветру: угол поворота вокруг вертикали. */
export const WIND_YAW = -Math.atan2(shared.uWind.value.y, shared.uWind.value.x);

const darkWood = new THREE.MeshStandardMaterial({ color: 0x4d3423, roughness: 0.95 });
const gold = new THREE.MeshStandardMaterial({ color: 0xd8a33a, roughness: 0.35, metalness: 0.6 });
const hair = new THREE.MeshStandardMaterial({ color: 0x1d1512, roughness: 1, side: THREE.DoubleSide });

/** Ткань на ветру. width — длина полотнища, от древка оно свободнее. */
function clothMaterial(params: THREE.MeshStandardMaterialParameters, width: number, key: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide, ...params });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
        #else
          float phase = 0.0;
        #endif
        float free = position.x / ${width.toFixed(2)};
        transformed.z += (sin(free * 6.0 - uTime * 4.6 + phase) * 0.1 + sin(free * 11.0 - uTime * 7.4 + position.y * 2.0 + phase) * 0.03) * free * ${width.toFixed(2)};
        transformed.y -= free * free * 0.07 * ${width.toFixed(2)};`,
      );
  };
  material.customProgramCacheKey = () => `igra-cloth-${key}`;
  return material;
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Большое ханское знамя с бунчуком. Начало координат у земли. */
export function createKhanBanner(ground: string, motif: string): THREE.Group {
  const map = canvasTexture(512, 320, (ctx) => {
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = motif;
    ctx.fillRect(0, 0, 512, 22);
    ctx.fillRect(0, 298, 512, 22);
    ctx.fillStyle = FELT.ochre;
    ctx.fillRect(0, 22, 512, 8);
    ctx.fillRect(0, 290, 512, 8);
    for (const flip of [1, -1]) {
      ctx.save();
      ctx.translate(235, 162);
      ctx.scale(1, flip);
      drawHorn(ctx, 0, -2, 118, motif, 1.2);
      ctx.restore();
    }
  });
  const group = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    group.add(mesh);
  };
  add(new THREE.CylinderGeometry(0.05, 0.075, 7.6, 8).translate(0, 3.8, 0), darkWood);
  add(new THREE.SphereGeometry(0.13, 14, 10).translate(0, 7.65, 0), gold);
  add(new THREE.ConeGeometry(0.07, 0.5, 8).translate(0, 7.98, 0), gold);
  // Бунчук: девять конских хвостов по кругу под навершием. Девять — знак верховного хана.
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14).translate(0, 7.42, 0), gold);
  const tails = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    return new THREE.CylinderGeometry(0.035, 0.012, 0.85 + (i % 3) * 0.12, 5).translate(0, -0.45, 0).rotateZ(0.09).rotateY(-a).translate(Math.cos(a) * 0.19, 7.42, Math.sin(a) * 0.19);
  });
  add(mergeGeometries(tails), hair);
  add(new THREE.PlaneGeometry(3.2, 2, 26, 8).translate(1.65, 5.6, 0), clothMaterial({ map }, 3.2, 'khan'));
  group.rotation.y = WIND_YAW;
  return group;
}

/** Небольшие значки отрядов: сверху сразу видно, где чей отряд. */
export class Pennants {
  readonly group = new THREE.Group();
  private readonly poles: THREE.InstancedMesh;
  private readonly cloths: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private count = 0;

  constructor(private readonly capacity = 24) {
    const pole = mergeGeometries([
      new THREE.CylinderGeometry(0.03, 0.04, 4.6, 6).translate(0, 2.3, 0),
      new THREE.ConeGeometry(0.06, 0.32, 6).translate(0, 4.75, 0),
    ]);
    this.poles = new THREE.InstancedMesh(pole, darkWood, capacity);
    // Косица: полотнище сужается к концу.
    const cloth = new THREE.PlaneGeometry(1.9, 1.05, 14, 3).translate(0.97, 3.95, 0);
    const pos = cloth.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, 3.95 + (pos.getY(i) - 3.95) * (1 - (pos.getX(i) / 1.92) * 0.62));
    this.cloths = new THREE.InstancedMesh(cloth, clothMaterial({ roughness: 0.85 }, 1.9, 'pennant'), capacity);
    for (const m of [this.poles, this.cloths]) {
      m.castShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, z: number, color: THREE.Color): void {
    if (this.count >= this.capacity) return;
    this.matrix.makeRotationY(WIND_YAW).setPosition(x, y, z);
    this.poles.setMatrixAt(this.count, this.matrix);
    this.cloths.setMatrixAt(this.count, this.matrix);
    this.cloths.setColorAt(this.count++, color);
  }

  end(): void {
    this.poles.count = this.cloths.count = this.count;
    this.poles.instanceMatrix.needsUpdate = this.cloths.instanceMatrix.needsUpdate = true;
    if (this.cloths.instanceColor) this.cloths.instanceColor.needsUpdate = true;
  }
}

const signPole = new THREE.CylinderGeometry(0.035, 0.045, 3, 6).translate(0, 1.5, 0);
const signCloth = new THREE.PlaneGeometry(1.5, 1.5, 12, 4).translate(0.77, 2.25, 0);
const signMaterials = new Map<Knowledge, THREE.Material>();

function signMaterial(kind: Knowledge): THREE.Material {
  const ready = signMaterials.get(kind);
  if (ready) return ready;
  const map = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = { kui: '#1f3a63', shezhire: '#82261f', craft: '#4a2f20' }[kind];
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = FELT.ochre;
    ctx.lineWidth = 12;
    ctx.strokeRect(12, 12, 232, 232);
    ctx.fillStyle = ctx.strokeStyle = '#f3e6c6';
    ctx.lineCap = 'round';
    if (kind === 'kui') {
      ctx.translate(128, 128);
      ctx.rotate(0.62);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.bezierCurveTo(38, 4, 44, 74, 0, 82);
      ctx.bezierCurveTo(-44, 74, -38, 4, 0, -8);
      ctx.fill();
      ctx.fillRect(-6, -92, 12, 90);
      ctx.fillRect(-13, -98, 26, 16);
      ctx.strokeStyle = '#1f3a63';
      ctx.lineWidth = 2.5;
      for (const x of [-2.5, 2.5]) { ctx.beginPath(); ctx.moveTo(x, -84); ctx.lineTo(x, 60); ctx.stroke(); }
    } else if (kind === 'shezhire') {
      ctx.fillRect(66, 62, 124, 132);
      for (const y of [54, 184]) { ctx.beginPath(); ctx.roundRect(52, y, 152, 20, 10); ctx.fill(); }
      ctx.strokeStyle = '#82261f';
      ctx.lineWidth = 6;
      for (const y of [94, 116, 138, 160]) { ctx.beginPath(); ctx.moveTo(84, y); ctx.lineTo(y === 160 ? 140 : 172, y); ctx.stroke(); }
    } else {
      ctx.translate(128, 128);
      ctx.rotate(-0.7);
      ctx.fillRect(-9, -40, 18, 122);
      ctx.beginPath();
      ctx.roundRect(-58, -76, 116, 48, 8);
      ctx.fill();
    }
  });
  const material = clothMaterial({ map }, 1.5, 'sign');
  signMaterials.set(kind, material);
  return material;
}

/** Знак повозки: домбра у күйші, свиток у ақсақала, молот у ұсты. */
export function createKnowledgeSign(kind: Knowledge): THREE.Group {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(signPole, darkWood);
  const cloth = new THREE.Mesh(signCloth, signMaterial(kind));
  pole.castShadow = cloth.castShadow = true;
  group.add(pole, cloth);
  return group;
}
