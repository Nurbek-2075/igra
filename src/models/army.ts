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
/** Павший лежит столько секунд и исчезает. */
const LIE = 4;
const FADE = 0.28;

interface Soldier extends Figure {
  offX: number;
  offZ: number;
  rate: number;
  speed: number;
  dead: number;
  slot: number;
}

interface Troop {
  state: SquadState;
  men: Soldier[];
  lastX: number;
  lastZ: number;
  /** Где показан центр строя: в рукопашной чуть отодвинут от врага. */
  showX: number;
  showZ: number;
  speed: number;
  seen: boolean;
}

/** Место в строю 5 на 4: x вправо, z вперёд. */
export function slot(index: number, kind: SquadState['kind']): { x: number; z: number } {
  const gx = kind === 'spear' ? 1.45 : 2.3;
  const gz = kind === 'spear' ? 1.7 : 3.3;
  return { x: ((index % 5) - 2) * gx, z: (1.5 - Math.floor(index / 5)) * gz };
}

const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** Показывает отряды из боя. Сама ничего не решает: только рисует то, что пришло в sync. */
export class Army {
  readonly group = new THREE.Group();
  /** До какого расстояния от камеры рисуем полную модель. */
  nearLimit = 62;
  shadowLimit = 170;
  private readonly crowds: Record<'archer' | 'spear' | 'batyr', Crowd>;
  private readonly troops = new Map<number, Troop>();
  private readonly fallen: { crowd: Crowd; man: Soldier }[] = [];
  private readonly random = seededRandom(7);

  constructor(units: Record<UnitName, BakedUnit>) {
    this.crowds = { archer: new Crowd(units.archer, 220), spear: new Crowd(units.spear, 220), batyr: new Crowd(units.batyr, 220) };
    for (const c of Object.values(this.crowds)) this.group.add(c.group);
  }

  /** Запоминает новое состояние боя. */
  sync(squads: readonly SquadState[]): void {
    for (const t of this.troops.values()) t.seen = false;
    for (const s of squads) {
      let t = this.troops.get(s.id);
      const restarted = t && (s.alive > t.men.length || Math.hypot(s.x - t.lastX, s.z - t.lastZ) > 45 || t.state.kind !== s.kind || t.state.side !== s.side);
      if (!t || restarted) {
        t = { state: s, men: Array.from({ length: s.alive }, (_, i) => this.recruit(s, i)), lastX: s.x, lastZ: s.z, showX: s.x, showZ: s.z, speed: 0, seen: true };
        this.troops.set(s.id, t);
      }
      t.state = s;
      t.seen = true;
      while (t.men.length > s.alive) this.fall(t);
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
  }

  update(dt: number, camera: THREE.Vector3): void {
    for (const c of Object.values(this.crowds)) c.begin();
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
      offX, offZ, rate: 0.88 + r() * 0.24, speed: 0, dead: 0, slot: i,
    };
  }

  private fall(t: Troop): void {
    const man = t.men.splice(Math.floor(this.random() * t.men.length), 1)[0];
    const crowd = this.crowds[t.state.kind];
    man.from = crowd.frameOf(man.clip, man.time);
    man.blend = 1;
    man.clip = 'death';
    man.time = 0;
    this.fallen.push({ crowd, man });
  }

  private march(t: Troop, dt: number, camera: THREE.Vector3): void {
    const s = t.state;
    const crowd = this.crowds[s.kind];
    const moved = Math.hypot(s.x - t.lastX, s.z - t.lastZ);
    // Бой приходит 30 раз в секунду, картинка чаще: сглаживаем и место, и скорость.
    const k = 1 - Math.exp(-dt * 12);
    t.speed += (moved * 12 - t.speed) * k;
    t.lastX += (s.x - t.lastX) * k;
    t.lastZ += (s.z - t.lastZ) * k;

    const enemy = s.targetId === null ? undefined : this.troops.get(s.targetId);
    // В бою центры отрядов сходятся до 3 м. Показываем строи раздвинутыми, чтобы они не слились.
    let cx = t.lastX;
    let cz = t.lastZ;
    if (s.mode === 'fight' && s.kind !== 'archer' && enemy) {
      const dx = t.lastX - enemy.lastX;
      const dz = t.lastZ - enemy.lastZ;
      const d = Math.hypot(dx, dz);
      const push = Math.max(0, (9 - d) / 2);
      const back = s.facing + Math.PI;
      cx += (d > 0.2 ? dx / d : Math.sin(back)) * push;
      cz += (d > 0.2 ? dz / d : Math.cos(back)) * push;
    }
    const ck = 1 - Math.exp(-dt * 14);
    t.showX += (cx - t.showX) * ck;
    t.showZ += (cz - t.showZ) * ck;
    const melee = s.mode === 'fight' && s.kind !== 'archer' && enemy && Math.hypot(enemy.lastX - t.lastX, enemy.lastZ - t.lastZ) < 14;
    const sin = Math.sin(s.facing);
    const cos = Math.cos(s.facing);
    const top = s.kind === 'spear' ? 9 : 20;

    for (const m of t.men) {
      const p = slot(m.slot, s.kind);
      let gx = t.showX + (p.x + m.offX) * cos + (p.z + m.offZ) * sin;
      let gz = t.showZ - (p.x + m.offX) * sin + (p.z + m.offZ) * cos;
      let face = s.facing;
      if (melee && enemy.men.length) {
        // В рукопашной каждый подступает к своему противнику.
        const foe = enemy.men[m.slot % enemy.men.length];
        const e = enemy.state;
        const q = slot(foe.slot, e.kind);
        const ex = enemy.showX + q.x * Math.cos(e.facing) + q.z * Math.sin(e.facing);
        const ez = enemy.showZ - q.x * Math.sin(e.facing) + q.z * Math.cos(e.facing);
        // Пары сходятся посередине между строями и стоят вразброс, а не кучей.
        const d = Math.hypot(ex - gx, ez - gz) || 1;
        const reach = Math.max(0, Math.min(d / 2 - 1.2, 6));
        gx += ((ex - gx) / d) * reach + m.offX * 4.5;
        gz += ((ez - gz) / d) * reach + m.offZ * 4.5;
        face = Math.atan2(foe.x - m.x, foe.z - m.z);
      } else if (s.mode === 'fight' && enemy) face = Math.atan2(enemy.lastX - m.x, enemy.lastZ - m.z);

      const dx = gx - m.x;
      const dz = gz - m.z;
      const d = Math.hypot(dx, dz);
      const want = Math.min(top, d * 5.5 * m.rate);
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
