import type { World } from './world';

/** Уровни: 0 — вся красота, 3 — самый простой вид, 4 — ещё и 15 воинов в отряде вместо 20. */
export function applyQuality(world: World, level: number): void {
  const dpr = window.devicePixelRatio || 1;
  world.renderer.setPixelRatio(Math.min(dpr, [2, 1.5, 1, 0.8, 0.8][level]));
  world.grass.setDensity([1, 0.6, 0.35, 0.2, 0.2][level]);
  world.light.setShadowQuality([2048, 2048, 1024, 1024, 1024][level]);
  world.setArmyDetail([62, 45, 28, 14, 14][level], [170, 140, 95, 60, 60][level], level < 4 ? 1 : 0.75);
}

/** Меньше 35 кадров в секунду — игра сама убирает часть травы и тени. */
export class QualityGuard {
  level = 0;
  private time = 0;
  private frames = 0;
  private grace = 3;
  private last = 0;

  /** now — время кадра в миллисекундах. Свои часы: на паузе игра передаёт нулевой шаг. */
  update(now: number, world: World): void {
    const realDt = (now - this.last) / 1000;
    this.last = now;
    // Длинный кадр бывает при загрузке и на скрытой вкладке: он не считается.
    if (realDt > 0.4 || document.hidden) {
      this.time = this.frames = 0;
      return;
    }
    if (this.grace > 0) {
      this.grace -= realDt;
      return;
    }
    this.time += realDt;
    this.frames++;
    if (this.time < 2) return;
    const fps = this.frames / this.time;
    this.time = this.frames = 0;
    if (fps < 35 && this.level < 4) {
      applyQuality(world, ++this.level);
      this.grace = 1;
    }
  }
}
