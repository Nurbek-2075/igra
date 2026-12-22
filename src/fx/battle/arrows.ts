import * as THREE from 'three';

export const ARROW_POOL = 400;
export const ARROWS_PER_VOLLEY = 20;
/** Сколько воткнувшихся стрел может торчать из земли. */
export const STUCK_POOL = 700;

const SHOOTER_SPREAD = 4;
const TARGET_SPREAD = 5;
const START_HEIGHT_OFFSET = 1.8;
const END_HEIGHT_OFFSET = 0.6;
const MIN_DURATION = 0.45;
const MAX_DURATION = 1.1;
const MIN_ARC = 2;
const MAX_ARC = 10;
const ARC_RATIO = 0.18;
const MAX_DELAY = 0.14;
const FLIGHT_SPEED = 45;

export interface ArrowSample {
  x: number;
  y: number;
  z: number;
}

export class Arrows {
  readonly mesh: THREE.InstancedMesh;
  /** Стрелы, воткнувшиеся в землю: остаются до конца сцены. */
  readonly stuck: THREE.InstancedMesh;
  private stuckAt = 0;

  private readonly geometry: THREE.BoxGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly active = new Uint8Array(ARROW_POOL);
  private readonly elapsed = new Float32Array(ARROW_POOL);
  private readonly duration = new Float32Array(ARROW_POOL);
  private readonly sx = new Float32Array(ARROW_POOL);
  private readonly sy = new Float32Array(ARROW_POOL);
  private readonly sz = new Float32Array(ARROW_POOL);
  private readonly dx = new Float32Array(ARROW_POOL);
  private readonly dy = new Float32Array(ARROW_POOL);
  private readonly dz = new Float32Array(ARROW_POOL);
  private readonly arc = new Float32Array(ARROW_POOL);
  private readonly px = new Float32Array(ARROW_POOL);
  private readonly py = new Float32Array(ARROW_POOL);
  private readonly pz = new Float32Array(ARROW_POOL);

  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly zeroScale = new THREE.Vector3(0, 0, 0);
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly dir = new THREE.Vector3();
  private readonly sampleOut: ArrowSample = { x: 0, y: 0, z: 0 };

  private cursor = 0;
  private count = 0;
  private seed = 0x9e3779b9;

  constructor() {
    this.geometry = new THREE.BoxGeometry(0.06, 0.06, 1.35);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xf2d99b,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, ARROW_POOL);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.stuck = new THREE.InstancedMesh(this.geometry, new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 0.8 }), STUCK_POOL);
    this.stuck.frustumCulled = false;
    this.stuck.count = 0;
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

  spawnVolley(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    heightAt: (x: number, z: number) => number,
  ): void {
    for (let n = 0; n < ARROWS_PER_VOLLEY; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % ARROW_POOL;

      if (this.active[i] === 0) {
        this.active[i] = 1;
        this.count++;
      }

      const sx = fromX + (this.nextRand() - 0.5) * SHOOTER_SPREAD;
      const sz = fromZ + (this.nextRand() - 0.5) * SHOOTER_SPREAD;
      const tx = toX + (this.nextRand() - 0.5) * TARGET_SPREAD;
      const tz = toZ + (this.nextRand() - 0.5) * TARGET_SPREAD;
      const sy = heightAt(sx, sz) + START_HEIGHT_OFFSET;
      const ey = heightAt(tx, tz) + END_HEIGHT_OFFSET;

      const dx = tx - sx;
      const dz = tz - sz;
      const d = Math.hypot(dx, dz);
      const rawDur = d / FLIGHT_SPEED;
      const dur = rawDur < MIN_DURATION ? MIN_DURATION : rawDur > MAX_DURATION ? MAX_DURATION : rawDur;
      const rawArc = d * ARC_RATIO;
      const arc = rawArc < MIN_ARC ? MIN_ARC : rawArc > MAX_ARC ? MAX_ARC : rawArc;
      const delay = this.nextRand() * MAX_DELAY;

      this.sx[i] = sx;
      this.sy[i] = sy;
      this.sz[i] = sz;
      this.dx[i] = dx;
      this.dy[i] = ey - sy;
      this.dz[i] = dz;
      this.arc[i] = arc;
      this.duration[i] = dur;
      this.elapsed[i] = -delay;
      this.px[i] = sx;
      this.py[i] = sy;
      this.pz[i] = sz;

      this.hideInstance(i);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    if (dt <= 0 || this.count === 0) return;

    let dirty = false;

    for (let i = 0; i < ARROW_POOL; i++) {
      if (this.active[i] === 0) continue;

      const nextElapsed = this.elapsed[i] + dt;
      this.elapsed[i] = nextElapsed;

      if (nextElapsed < 0) continue;

      const u = nextElapsed / this.duration[i];
      if (u >= 1) {
        this.active[i] = 0;
        this.count--;
        this.hideInstance(i);
        // Часть стрел втыкается в землю наклонно, по направлению полёта.
        if (this.nextRand() < 0.55) this.plant(this.sx[i] + this.dx[i], this.sy[i] + this.dy[i], this.sz[i] + this.dz[i], this.dx[i], this.dy[i] - 4 * this.arc[i], this.dz[i]);
        dirty = true;
        continue;
      }

      const arc = this.arc[i];
      const dx = this.dx[i];
      const dy = this.dy[i];
      const dz = this.dz[i];

      const x = this.sx[i] + dx * u;
      const z = this.sz[i] + dz * u;
      const y = this.sy[i] + dy * u + 4 * arc * u * (1 - u);

      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;

      const vy = dy + 4 * arc * (1 - 2 * u);
      this.dir.set(dx, vy, dz);
      if (this.dir.lengthSq() > 1e-8) {
        this.dir.normalize();
        this.quat.setFromUnitVectors(this.forward, this.dir);
      } else {
        this.quat.identity();
      }

      this.pos.set(x, y, z);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
      dirty = true;
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  sampleActive(): ArrowSample | null {
    if (this.count === 0) return null;

    let fallback = -1;
    for (let i = 0; i < ARROW_POOL; i++) {
      if (this.active[i] === 0) continue;
      if (this.elapsed[i] >= 0) {
        this.sampleOut.x = this.px[i];
        this.sampleOut.y = this.py[i];
        this.sampleOut.z = this.pz[i];
        return this.sampleOut;
      }
      if (fallback === -1) fallback = i;
    }

    if (fallback === -1) return null;
    this.sampleOut.x = this.px[fallback];
    this.sampleOut.y = this.py[fallback];
    this.sampleOut.z = this.pz[fallback];
    return this.sampleOut;
  }

  activeCount(): number {
    return this.count;
  }

  capacity(): number {
    return ARROW_POOL;
  }

  private plant(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    this.dir.set(vx, vy, vz);
    if (this.dir.lengthSq() < 1e-8) return;
    this.dir.normalize();
    this.quat.setFromUnitVectors(this.forward, this.dir);
    // Наконечник уходит в землю на треть древка.
    this.pos.set(x, y - 0.25, z).addScaledVector(this.dir, -0.25);
    this.matrix.compose(this.pos, this.quat, this.scale);
    this.stuck.setMatrixAt(this.stuckAt, this.matrix);
    this.stuckAt = (this.stuckAt + 1) % STUCK_POOL;
    this.stuck.count = Math.min(STUCK_POOL, Math.max(this.stuck.count, this.stuckAt || STUCK_POOL));
    this.stuck.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    if (this.stuck) {
      this.stuck.count = 0;
      this.stuckAt = 0;
    }
    this.active.fill(0);
    this.count = 0;
    this.cursor = 0;
    for (let i = 0; i < ARROW_POOL; i++) {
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
