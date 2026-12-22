import { GRAPHICS_KEY, type GraphicsPreset } from '../core/types';
import type { World } from './world';

/** Уровень качества для каждого пресета меню. 4 — только для авто, на самых слабых машинах. */
export const PRESET_LEVEL: Record<Exclude<GraphicsPreset, 'auto'>, number> = { ultra: 0, high: 1, medium: 2, low: 3 };
/** Авто начинает с «Высокой»: «Ультра» тяжелее и включается только вручную. */
export const AUTO_START = 1;

export function readGraphics(): GraphicsPreset {
  try {
    const v = localStorage.getItem(GRAPHICS_KEY);
    return v === 'low' || v === 'medium' || v === 'high' || v === 'ultra' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** Уровни: 0 — ультра, 1 — высокая, 2 — средняя, 3 — низкая, 4 — ещё и 15 воинов в отряде вместо 20. */
export function applyQuality(world: World, level: number): void {
  const dpr = window.devicePixelRatio || 1;
  world.renderer.setPixelRatio(Math.min(dpr, [2, 1.5, 1, 0.8, 0.8][level]));
  // Уровень 0 — максимум: густая трава и тени 4096. Уровни ниже стоят как раньше.
  world.grass.setDensity([1, 0.6, 0.32, 0.14, 0.14][level]);
  world.light.setShadowQuality([4096, 2048, 1024, 1024, 1024][level]);
  // Резкая фильтрация: земля под углом камеры не размывается.
  const aniso = Math.min(world.renderer.capabilities.getMaxAnisotropy(), [16, 8, 4, 1, 1][level]);
  if (world.noise.anisotropy !== aniso) {
    world.noise.anisotropy = aniso;
    world.noise.needsUpdate = true;
  }
  world.setArmyDetail([62, 45, 28, 14, 14][level], [170, 140, 95, 60, 60][level], level < 4 ? 1 : 0.75);
}

/** Меньше 35 кадров в секунду — игра сама убирает часть травы и тени. */
export class QualityGuard {
  level = AUTO_START;
  /** Уровень, выбранный в меню. Пока он задан, авто-снижение не работает. */
  fixed: number | null = null;
  private time = 0;
  private frames = 0;
  private grace = 3;
  private last = 0;

  /** now — время кадра в миллисекундах. Свои часы: на паузе игра передаёт нулевой шаг. */
  /** Пресет из меню: ставит уровень и включает или выключает авто-снижение. */
  setPreset(preset: GraphicsPreset): void {
    this.fixed = preset === 'auto' ? null : PRESET_LEVEL[preset];
    this.level = this.fixed ?? AUTO_START;
    this.time = this.frames = 0;
    this.grace = 3;
  }

  update(now: number, world: World): void {
    if (this.fixed !== null) return;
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
