import * as THREE from 'three';
import type { SquadState } from '../core/types';
import { heightAt } from '../world/height';
import { seededRandom } from '../world/noise';
import type { BakedUnit, ClipName, UnitName } from './bake';
import { Crowd, type Figure } from './crowd';

const lin = (hex: number) => new THREE.Color(hex);
/** Палитра из раздела 10 ТЗ: у ханства небесно-голубой, у врага тёмно-серый и бордовый. */
const OWN = [lin(0x3aa0d8), lin(0x2f8fc9), lin(0x55b4e4)];
const ENEMY = [lin(0x7c1a26), lin(0x651420), lin(0x3c3a40)];
/** Павший лежит столько секунд и исчезает: поле боя заполняется, как в больших сражениях. */
const LIE = 24;
/** Сколько щитов и копий павших может лежать на поле. */
const DEBRIS = 600;
const FADE = 0.28;

interface Soldier extends Figure {
  offX: number;
  offZ: number;
  rate: number;
  speed: number;
  dead: number;
  slot: number;
  /** Скорость отброса от удара конницы, затухает. */
  kx: number;
  kz: number;
  /** Свой ритм выпадов в рукопашной. */
  phase: number;
}

interface Troop {
  state: SquadState;
  men: Soldier[];
  lastX: number;
  lastZ: number;
  /** Где показан центр строя и насколько он сдвинут, чтобы не слиться с соседним. */
  showX: number;
  showZ: number;
  pushX: number;
  pushZ: number;
  speed: number;
  seen: boolean;
}

/** Место в строю: для 30 воинов — широкий строй 6×5, иначе 5×4 (x вправо, z вперёд). */
export function slot(index: number, kind: SquadState['kind'], total = 20): { x: number; z: number } {
  const cols = total > 20 ? 6 : 5;
  const rows = Math.max(1, Math.ceil(total / cols));
  const gx = kind === 'spear' ? 1.45 : 2.3;
  const gz = kind === 'spear' ? 1.7 : 3.3;
  return { x: ((index % cols) - (cols - 1) / 2) * gx, z: ((rows - 1) / 2 - Math.floor(index / cols)) * gz };
}

const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** Показывает отряды из боя. Сама ничего не решает: только рисует то, что пришло в sync. */
export class Army {
  readonly group = new THREE.Group();
  /** До какого расстояния от камеры рисуем полную модель. */
  nearLimit = 62;
  shadowLimit = 170;
  /** Какую часть воинов рисовать. 0.75 — 15 вместо 20, бой при этом не меняется. */
  private share = 1;
  private readonly crowds: Record<'archer' | 'spear' | 'batyr', Crowd>;
  private readonly troops = new Map<number, Troop>();
  private readonly fallen: { crowd: Crowd; man: Soldier }[] = [];
  private readonly random = seededRandom(7);
  /** Щиты и копья павших на земле. */
  private readonly debris: THREE.InstancedMesh;
  private readonly spears: THREE.InstancedMesh;
  private debrisAt = 0;
  private spearAt = 0;

  constructor(units: Record<UnitName, BakedUnit>) {
    // Запас под масштабные битвы (например, 1.1 с отрядами по 30 воинов и волнами подкреплений) + павшие.
    this.crowds = { archer: new Crowd(units.archer, 480), spear: new Crowd(units.spear, 480), batyr: new Crowd(units.batyr, 480) };
    for (const c of Object.values(this.crowds)) this.group.add(c.group);
    const shield = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 14);
    this.debris = new THREE.InstancedMesh(shield, new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.15 }), DEBRIS);
    const spear = new THREE.CylinderGeometry(0.025, 0.025, 2.6, 5);
    spear.rotateZ(Math.PI / 2);
    this.spears = new THREE.InstancedMesh(spear, new THREE.MeshStandardMaterial({ color: 0x6b5238, roughness: 0.9 }), DEBRIS);
    for (const m of [this.debris, this.spears]) {
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /**
   * Удар конной атаки: воинов цели отбрасывает от атакующих, передние ряды — сильнее.
   * Только картинка: расчёт боя не меняется, воины потом сами возвращаются в строй.
   */
  impact(chargerId: number): void {
    const c = this.troops.get(chargerId);
    if (!c) return;
    let target = c.state.targetId === null ? undefined : this.troops.get(c.state.targetId);
    if (!target) {
      let best = 22;
      for (const t of this.troops.values()) {
        if (t.state.side === c.state.side) continue;
        const d = Math.hypot(t.showX - c.showX, t.showZ - c.showZ);
        if (d < best) { best = d; target = t; }
      }
    }
    if (!target) return;
    const dx = target.showX - c.showX, dz = target.showZ - c.showZ;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    let near = Infinity;
    for (const m of target.men) near = Math.min(near, (m.x - c.showX) * nx + (m.z - c.showZ) * nz);
    const power = c.state.kind === 'batyr' ? 11 : 6;
    for (const m of target.men) {
      const depth = (m.x - c.showX) * nx + (m.z - c.showZ) * nz - near;
      const k = power * Math.max(0.15, 1 - depth / 7) * (0.7 + this.random() * 0.6);
      const side = (this.random() - 0.5) * 0.8;
      m.kx += (nx - nz * side) * k;
      m.kz += (nz + nx * side) * k;
    }
  }

  /** Показывать только часть воинов. Лишние просто исчезают: они не погибли. */
  setShare(share: number): void {
    this.share = share;
    for (const t of this.troops.values()) t.men.length = Math.min(t.men.length, this.shown(t.state));
  }

  private shown(s: SquadState): number {
    return Math.ceil(s.alive * this.share);
  }

  /** Запоминает новое состояние боя. */
  sync(squads: readonly SquadState[]): void {
    for (const t of this.troops.values()) t.seen = false;
    for (const s of squads) {
      let t = this.troops.get(s.id);
      const restarted = t && (this.shown(s) > t.men.length || Math.hypot(s.x - t.lastX, s.z - t.lastZ) > 45 || t.state.kind !== s.kind || t.state.side !== s.side);
      if (!t || restarted) {
        t = { state: s, men: Array.from({ length: this.shown(s) }, (_, i) => this.recruit(s, i)), lastX: s.x, lastZ: s.z, showX: s.x, showZ: s.z, pushX: 0, pushZ: 0, speed: 0, seen: true };
        this.troops.set(s.id, t);
      }
      t.state = s;
      t.seen = true;
      while (t.men.length > this.shown(s)) this.fall(t);
    }
    for (const [id, t] of this.troops) {
      if (t.seen) continue;
      // Отряд пропал из боя. Разбитый падает, живой просто уходит со сцены.
      if (t.state.mode === 'dead' || t.state.alive === 0) while (t.men.length) this.fall(t);
      this.troops.delete(id);
    }
  }

  /** Убрать всех сразу, например при смене сцены. */
  clear(): void {
    this.troops.clear();
    this.fallen.length = 0;
    this.debris.count = this.spears.count = 0;
    this.debrisAt = this.spearAt = 0;
  }

  /** Рядом с павшим остаются щит или копьё и лежат до конца сцены. */
  private drop(s: SquadState, man: Soldier): void {
    const r = this.random;
    const m4 = new THREE.Matrix4();
    const a = r() * Math.PI * 2;
    const x = man.x + Math.cos(a) * (0.6 + r()), z = man.z + Math.sin(a) * (0.6 + r());
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.25, r() * Math.PI * 2, (r() - 0.5) * 0.25));
    if (s.kind === 'spear' && r() < 0.6) {
      m4.compose(new THREE.Vector3(x, heightAt(x, z) + 0.05, z), q, new THREE.Vector3(1, 1, 1));
      this.spears.setMatrixAt(this.spearAt, m4);
      this.spearAt = (this.spearAt + 1) % DEBRIS;
      this.spears.count = Math.min(DEBRIS, Math.max(this.spears.count, this.spearAt || DEBRIS));
      this.spears.instanceMatrix.needsUpdate = true;
      return;
    }
    m4.compose(new THREE.Vector3(x, heightAt(x, z) + 0.04, z), q, new THREE.Vector3(1, 1, 1));
    this.debris.setMatrixAt(this.debrisAt, m4);
    this.debris.setColorAt(this.debrisAt, s.side === 'khanate' ? new THREE.Color(0x2f86b8) : new THREE.Color(r() < 0.5 ? 0x6a1822 : 0x3a3640));
    this.debrisAt = (this.debrisAt + 1) % DEBRIS;
    this.debris.count = Math.min(DEBRIS, Math.max(this.debris.count, this.debrisAt || DEBRIS));
    this.debris.instanceMatrix.needsUpdate = true;
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  update(dt: number, camera: THREE.Vector3): void {
    for (const c of Object.values(this.crowds)) c.begin();
    this.arrange(dt);
    for (const t of this.troops.values()) this.march(t, dt, camera);
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const { crowd, man } = this.fallen[i];
      man.dead += dt;
      man.time = Math.min(1, man.dead / crowd.duration('death'));
      man.blend = Math.max(0, man.blend - dt / FADE);
      if (man.dead > LIE) man.y -= dt * 0.9;
      if (man.dead > LIE + 1.3) {
        this.fallen.splice(i, 1);
        continue;
      }
      this.draw(crowd, man, camera);
    }
    for (const c of Object.values(this.crowds)) c.end();
  }

  /** Середина отряда на экране: для знамён и ханов. */
  positions(): { state: SquadState; x: number; z: number; yaw: number; moving: boolean }[] {
    return [...this.troops.values()].filter((t) => t.men.length > 0).map((t) => {
      const lead = t.men[0];
      return { state: t.state, x: t.showX, z: t.showZ, yaw: lead.yaw, moving: t.speed > 1 };
    });
  }

  /** Где отряд виден на экране: рядом с соседями он чуть сдвинут от расчётного места. */
  centre(id: number): { x: number; z: number } | null {
    const t = this.troops.get(id);
    return t ? { x: t.showX, z: t.showZ } : null;
  }

  private recruit(s: SquadState, i: number): Soldier {
    const p = slot(i, s.kind);
    const r = this.random;
    const palette = s.side === 'khanate' ? OWN : ENEMY;
    const sin = Math.sin(s.facing);
    const cos = Math.cos(s.facing);
    const offX = (r() - 0.5) * 0.7;
    const offZ = (r() - 0.5) * 0.9;
    const x = s.x + (p.x + offX) * cos + (p.z + offZ) * sin;
    const z = s.z - (p.x + offX) * sin + (p.z + offZ) * cos;
    return {
      x, z, y: heightAt(x, z), yaw: s.facing, scale: 0.95 + r() * 0.1, clip: 'idle', time: r(), from: 0, blend: 0,
      tint: palette[Math.floor(r() * palette.length)], shade: (s.side === 'khanate' ? 1.02 : 0.82) + (r() - 0.5) * 0.24,
      offX, offZ, rate: 0.8 + r() * 0.4, speed: 0, dead: 0, slot: i, kx: 0, kz: 0, phase: r() * Math.PI * 2,
    };
  }

  private fall(t: Troop): void {
    const man = t.men.splice(Math.floor(this.random() * t.men.length), 1)[0];
    const crowd = this.crowds[t.state.kind];
    man.from = crowd.frameOf(man.clip, man.time);
    man.blend = 1;
    man.clip = 'death';
    man.time = 0;
    // Падают по-разному: чуть развёрнуты и не в такт.
    man.yaw += (this.random() - 0.5) * 1.3;
    man.kx *= 0.4;
    man.kz *= 0.4;
    this.fallen.push({ crowd, man });
    this.drop(t.state, man);
  }

  /**
   * Где показать центр каждого строя. В бою отряды сходятся до 2–3 м, а строй занимает до 10 м,
   * поэтому соседние строи раздвигаем только на картинке: расчёт боя от этого не меняется.
   */
  private arrange(dt: number): void {
    // Бой приходит 30 раз в секунду, картинка чаще: сглаживаем и место, и скорость.
    const k = 1 - Math.exp(-dt * 12);
    const live = [...this.troops.values()].filter((t) => t.men.length > 0);
    const at = live.map((t) => {
      const dx = t.state.x - t.lastX;
      const dz = t.state.z - t.lastZ;
      t.speed += (Math.hypot(dx, dz) * 12 - t.speed) * k;
      t.lastX += dx * k;
      t.lastZ += dz * k;
      return { x: t.lastX, z: t.lastZ };
    });
    const half = (t: Troop) => (t.state.kind === 'spear' ? 3.3 : 4.8);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < live.length; i++) {
        for (let j = i + 1; j < live.length; j++) {
          const a = live[i];
          const b = live[j];
          // Враги раздвигаются только в рукопашной между собой, а не когда проходят мимо.
          const duel = (a.state.mode === 'fight' && a.state.targetId === b.state.id) || (b.state.mode === 'fight' && b.state.targetId === a.state.id);
          if (a.state.side !== b.state.side && !duel) continue;
          const dx = at[j].x - at[i].x;
          const dz = at[j].z - at[i].z;
          const d = Math.hypot(dx, dz);
          const push = (half(a) + half(b) - d) / 2;
          if (push <= 0) continue;
          // Стоят в одной точке: расходятся в стороны, каждая пара в свою.
          const angle = a.state.id * 2.4 + b.state.id;
          const nx = d > 0.1 ? dx / d : Math.sin(angle);
          const nz = d > 0.1 ? dz / d : Math.cos(angle);
          at[i].x -= nx * push;
          at[i].z -= nz * push;
          at[j].x += nx * push;
          at[j].z += nz * push;
        }
      }
    }
    const ease = 1 - Math.exp(-dt * 5);
    live.forEach((t, i) => {
      // Сдвиг меняется плавно, а само движение отряда идёт без задержки.
      t.pushX += (at[i].x - t.lastX - t.pushX) * ease;
      t.pushZ += (at[i].z - t.lastZ - t.pushZ) * ease;
      t.showX = t.lastX + t.pushX;
      t.showZ = t.lastZ + t.pushZ;
    });
  }

  private march(t: Troop, dt: number, camera: THREE.Vector3): void {
    const s = t.state;
    const crowd = this.crowds[s.kind];

    const enemy = s.targetId === null ? undefined : this.troops.get(s.targetId);
    const melee = s.mode === 'fight' && s.kind !== 'archer' && enemy && Math.hypot(enemy.lastX - t.lastX, enemy.lastZ - t.lastZ) < 14;
    const sin = Math.sin(s.facing);
    const cos = Math.cos(s.facing);
    const top = s.kind === 'spear' ? 9 : 20;

    for (const m of t.men) {
      const p = slot(m.slot, s.kind, t.men.length);
      let gx = t.showX + (p.x + m.offX) * cos + (p.z + m.offZ) * sin;
      let gz = t.showZ - (p.x + m.offX) * sin + (p.z + m.offZ) * cos;
      let face = s.facing;
      if (melee && enemy.men.length) {
        // В рукопашной каждый подступает к своему противнику.
        const foe = enemy.men[m.slot % enemy.men.length];
        const e = enemy.state;
        const q = slot(foe.slot, e.kind, enemy.men.length);
        const ex = enemy.showX + q.x * Math.cos(e.facing) + q.z * Math.sin(e.facing);
        const ez = enemy.showZ - q.x * Math.sin(e.facing) + q.z * Math.cos(e.facing);
        // Пары сходятся посередине между строями и стоят вразброс, а не кучей.
        const d = Math.hypot(ex - gx, ez - gz) || 1;
        const reach = Math.max(0, Math.min(d / 2 - 1.2, 6));
        gx += ((ex - gx) / d) * reach + m.offX * 4.5;
        gz += ((ez - gz) / d) * reach + m.offZ * 4.5;
        // Выпад и отход в такт удару, шаг в сторону — пары кружат, а не стоят столбами.
        const beat = m.time * Math.PI * 2 + m.phase;
        const lunge = Math.sin(beat) * 0.75;
        const circle = Math.cos(beat * 0.5 + m.phase) * 0.55;
        gx += ((ex - gx) / d) * lunge - ((ez - gz) / d) * circle;
        gz += ((ez - gz) / d) * lunge + ((ex - gx) / d) * circle;
        face = Math.atan2(foe.x - m.x, foe.z - m.z);
      } else if (s.mode === 'fight' && enemy) face = Math.atan2(enemy.lastX - m.x, enemy.lastZ - m.z);

      // Отброс от удара конницы: летят назад, потом сами возвращаются в строй.
      const knock = Math.hypot(m.kx, m.kz);
      if (knock > 0.05) {
        m.x += m.kx * dt;
        m.z += m.kz * dt;
        const fade = Math.exp(-dt * 3.2);
        m.kx *= fade;
        m.kz *= fade;
      }
      const dx = gx - m.x;
      const dz = gz - m.z;
      const d = Math.hypot(dx, dz);
      const want = Math.min(top, d * 5.5 * m.rate) * (knock > 2 ? 0.15 : 1);
      m.speed += (want - m.speed) * (1 - Math.exp(-dt * 8));
      const step = Math.min(d, m.speed * dt);
      if (d > 1e-4) {
        m.x += (dx / d) * step;
        m.z += (dz / d) * step;
      }
      const running = m.speed > (m.clip === 'move' ? 0.7 : 1.5);
      m.yaw = turnTo(m.yaw, running && d > 0.4 ? Math.atan2(dx, dz) : face, 1 - Math.exp(-dt * 7));
      m.y = heightAt(m.x, m.z);

      const clip: ClipName = running ? 'move' : s.mode === 'fight' ? 'attack' : 'idle';
      if (clip !== m.clip) {
        m.from = crowd.frameOf(m.clip, m.time);
        m.blend = 1;
        m.clip = clip;
        m.time = this.random();
      }
      m.blend = Math.max(0, m.blend - dt / FADE);
      // Шаг подстраивается под скорость, чтобы копыта не скользили.
      const pace = clip === 'move' ? THREE.MathUtils.clamp(m.speed / (s.kind === 'spear' ? 5.5 : 12), 0.65, 1.35) : 1;
      m.time = (m.time + (dt * m.rate * pace) / crowd.duration(clip)) % 1;
      this.draw(crowd, m, camera);
    }
  }

  private draw(crowd: Crowd, m: Soldier, camera: THREE.Vector3): void {
    const d = Math.hypot(m.x - camera.x, m.y - camera.y, m.z - camera.z);
    crowd.add(m, d, this.nearLimit, d < this.shadowLimit);
  }
}
