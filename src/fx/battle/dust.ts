import * as THREE from 'three';
import type { SquadState } from '../../core/types';

export const DUST_POOL = 300;

const MIN_LIFE = 0.55;
const MAX_LIFE_DELTA = 0.4; // 0.55..0.95 s
const SCALE_START = 0.7;
const SCALE_END = 2.4;
const SPAWN_INTERVAL = 0.08;
const MAX_SPAWNS_PER_STEP = 4;

export class Dust {
  readonly mesh: THREE.InstancedMesh;

  private readonly geometry: THREE.IcosahedronGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly active = new Uint8Array(DUST_POOL);
  private readonly age = new Float32Array(DUST_POOL);
  private readonly life = new Float32Array(DUST_POOL);
  private readonly px = new Float32Array(DUST_POOL);
  private readonly py = new Float32Array(DUST_POOL);
  private readonly pz = new Float32Array(DUST_POOL);
  private readonly vx = new Float32Array(DUST_POOL);
  private readonly vy = new Float32Array(DUST_POOL);
  private readonly vz = new Float32Array(DUST_POOL);
  private readonly rotY = new Float32Array(DUST_POOL);
  private readonly rotSpeed = new Float32Array(DUST_POOL);

  private readonly timers = new Map<number, number>();
  private puffSeed = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly zeroScale = new THREE.Vector3(0, 0, 0);

  private cursor = 0;
  private count = 0;
  private seed = 0x517cc1b7;

  constructor() {
    this.geometry = new THREE.IcosahedronGeometry(0.55, 0);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xb8a483,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, DUST_POOL);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.clear();
  }

  private nextRand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private hideInstance(i: number): void {
    this.pos.set(0, 0, 0);
    this.quat.identity();
    this.matrix.compose(this.pos, this.quat, this.zeroScale);
    this.mesh.setMatrixAt(i, this.matrix);
  }

  private spawnPuff(x: number, y: number, z: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % DUST_POOL;

    if (this.active[i] === 0) {
      this.active[i] = 1;
      this.count++;
    }

    const angle = this.nextRand() * Math.PI * 2;
    const speed = 0.4 + this.nextRand() * 1.1;

    this.age[i] = 0;
    this.life[i] = MIN_LIFE + this.nextRand() * MAX_LIFE_DELTA;
    this.px[i] = x + (this.nextRand() - 0.5) * 3.0;
    this.py[i] = y + 0.35 + this.nextRand() * 0.25;
    this.pz[i] = z + (this.nextRand() - 0.5) * 3.0;
    this.vx[i] = Math.cos(angle) * speed;
    this.vy[i] = 0.9 + this.nextRand() * 1.1;
    this.vz[i] = Math.sin(angle) * speed;
    this.rotY[i] = this.nextRand() * Math.PI * 2;
    this.rotSpeed[i] = (this.nextRand() - 0.5) * 1.5;

    this.pos.set(this.px[i], this.py[i], this.pz[i]);
    this.quat.setFromAxisAngle(this.yAxis, this.rotY[i]);
    this.scale.set(SCALE_START, SCALE_START, SCALE_START);
    this.matrix.compose(this.pos, this.quat, this.scale);
    this.mesh.setMatrixAt(i, this.matrix);
  }

  update(
    dt: number,
    squads: readonly SquadState[],
    heightAt: (x: number, z: number) => number,
    squadCentre?: (id: number) => { x: number; z: number } | null,
  ): void {
    if (dt <= 0) return;

    let dirty = false;

    if (this.count > 0) {
      for (let i = 0; i < DUST_POOL; i++) {
        if (this.active[i] === 0) continue;

        const nextAge = this.age[i] + dt;
        const maxLife = this.life[i];
        if (nextAge >= maxLife) {
          this.active[i] = 0;
          this.count--;
          this.hideInstance(i);
          dirty = true;
          continue;
        }

        this.age[i] = nextAge;
        const x = this.px[i] + this.vx[i] * dt;
        const y = this.py[i] + this.vy[i] * dt;
        const z = this.pz[i] + this.vz[i] * dt;
        const r = this.rotY[i] + this.rotSpeed[i] * dt;
        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.rotY[i] = r;

        const t = nextAge / maxLife;
        const s = SCALE_START + (SCALE_END - SCALE_START) * t;

        this.pos.set(x, y, z);
        this.quat.setFromAxisAngle(this.yAxis, r);
        this.scale.set(s, s * 0.72, s);
        this.matrix.compose(this.pos, this.quat, this.scale);
        this.mesh.setMatrixAt(i, this.matrix);
        dirty = true;
      }
    }

    for (let i = 0; i < squads.length; i++) {
      const u = squads[i];
      const isCavalry = u.kind === 'archer' || u.kind === 'batyr';
      const isMoving = u.mode === 'move' || u.mode === 'flee';

      if (!isCavalry || u.alive <= 0 || !isMoving) {
        if (this.timers.has(u.id)) {
          this.timers.set(u.id, 0);
        }
        continue;
      }

      const prev = this.timers.get(u.id) ?? 0;
      let acc = prev + dt;
      const steps = Math.floor(acc / SPAWN_INTERVAL);
      if (steps > 0) {
        acc -= steps * SPAWN_INTERVAL;
        const spawns = steps > MAX_SPAWNS_PER_STEP ? MAX_SPAWNS_PER_STEP : steps;
        const centre = squadCentre ? squadCentre(u.id) : null;
        const cx = centre ? centre.x : u.x;
        const cz = centre ? centre.z : u.z;
        const groundY = heightAt(cx, cz);

        for (let k = 0; k < spawns; k++) {
          // Облачка по всему строю, а не из одной точки: за конницей тянется шлейф.
          this.puffSeed = (this.puffSeed + 0.618034) % 1;
          const a = this.puffSeed * Math.PI * 2 * 7.0;
          const r = 1.5 + ((this.puffSeed * 13.7) % 1) * 4.5;
          const px = cx + Math.cos(a) * r;
          const pz = cz + Math.sin(a) * r;
          this.spawnPuff(px, heightAt(px, pz), pz);
        }
        dirty = true;
      }

      this.timers.set(u.id, acc);
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  activeCount(): number {
    return this.count;
  }

  capacity(): number {
    return DUST_POOL;
  }

  clear(): void {
    this.active.fill(0);
    this.timers.clear();
    this.count = 0;
    this.cursor = 0;
    for (let i = 0; i < DUST_POOL; i++) {
      this.hideInstance(i);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}
