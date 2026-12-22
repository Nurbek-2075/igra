import * as THREE from 'three';

export const SPARK_POOL = 240;
export const SPARKS_PER_HIT = 10;

const GRAVITY = -14;
const MIN_LIFE = 0.22;
const MAX_LIFE_DELTA = 0.2; // 0.22..0.42 s

export class Sparks {
  readonly mesh: THREE.InstancedMesh;

  private readonly geometry: THREE.BoxGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly active = new Uint8Array(SPARK_POOL);
  private readonly age = new Float32Array(SPARK_POOL);
  private readonly life = new Float32Array(SPARK_POOL);
  private readonly px = new Float32Array(SPARK_POOL);
  private readonly py = new Float32Array(SPARK_POOL);
  private readonly pz = new Float32Array(SPARK_POOL);
  private readonly vx = new Float32Array(SPARK_POOL);
  private readonly vy = new Float32Array(SPARK_POOL);
  private readonly vz = new Float32Array(SPARK_POOL);

  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly zeroScale = new THREE.Vector3(0, 0, 0);
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly dir = new THREE.Vector3();

  private cursor = 0;
  private count = 0;
  private seed = 0x85ebca6b;

  constructor() {
    this.geometry = new THREE.BoxGeometry(0.14, 0.14, 0.28);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffde7a,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, SPARK_POOL);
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

  spawnBurst(x: number, y: number, z: number): void {
    for (let n = 0; n < SPARKS_PER_HIT; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % SPARK_POOL;

      if (this.active[i] === 0) {
        this.active[i] = 1;
        this.count++;
      }

      const angle = this.nextRand() * Math.PI * 2;
      const speed = 2.2 + this.nextRand() * 4.5;
      const vx = Math.cos(angle) * speed;
      const vy = 2.8 + this.nextRand() * 4.2;
      const vz = Math.sin(angle) * speed;

      this.age[i] = 0;
      this.life[i] = MIN_LIFE + this.nextRand() * MAX_LIFE_DELTA;
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.vz[i] = vz;

      this.dir.set(vx, vy, vz);
      if (this.dir.lengthSq() > 1e-8) {
        this.dir.normalize();
        this.quat.setFromUnitVectors(this.forward, this.dir);
      } else {
        this.quat.identity();
      }
      this.pos.set(x, y, z);
      this.scale.set(1, 1, 1);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    if (dt <= 0 || this.count === 0) return;

    let dirty = false;

    for (let i = 0; i < SPARK_POOL; i++) {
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
      const vx = this.vx[i];
      const vy = this.vy[i] + GRAVITY * dt;
      const vz = this.vz[i];
      this.vy[i] = vy;

      const x = this.px[i] + vx * dt;
      const y = this.py[i] + vy * dt;
      const z = this.pz[i] + vz * dt;
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;

      const s = 1 - nextAge / maxLife;
      this.dir.set(vx, vy, vz);
      if (this.dir.lengthSq() > 1e-8) {
        this.dir.normalize();
        this.quat.setFromUnitVectors(this.forward, this.dir);
      } else {
        this.quat.identity();
      }

      this.pos.set(x, y, z);
      this.scale.set(s, s, s);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
      dirty = true;
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  activeCount(): number {
    return this.count;
  }

  capacity(): number {
    return SPARK_POOL;
  }

  clear(): void {
    this.active.fill(0);
    this.count = 0;
    this.cursor = 0;
    for (let i = 0; i < SPARK_POOL; i++) {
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
