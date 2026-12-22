import type { SquadKind, SquadState } from '../src/core/types';
import { START_VIEW } from '../src/world/cameraPaths';
import { createWorld } from '../src/world/world';

/** Замер по ТЗ: 300 воинов в рукопашной, вид сцены 2.4, 1920×1080. Открыть /tools/speed.html и подождать 20 секунд. */
const WARM = 5;
const MEASURE = 15;
const NORM = 50;

const at = (id: string) => document.getElementById(id)!;
const errors: string[] = [];
const report = (text: unknown) => {
  errors.push(String(text).slice(0, 400));
  at('errors').textContent = errors.slice(0, 6).join('\n');
};
addEventListener('error', (e) => report(e.message));
addEventListener('unhandledrejection', (e) => report(e.reason));
for (const kind of ['error', 'warn'] as const) {
  const print = console[kind].bind(console);
  console[kind] = (...args: unknown[]) => {
    print(...args);
    report(args.join(' '));
  };
}

const canvas = at('world') as HTMLCanvasElement;
const world = createWorld(canvas);
world.setMood(2);

const kinds: SquadKind[] = ['archer', 'spear', 'batyr'];
// 8 своих и 7 вражеских отрядов стоят парами и дерутся.
const squads: SquadState[] = Array.from({ length: 15 }, (_, i) => {
  const own = i < 8;
  const n = own ? i : i - 8;
  return {
    id: i + 1, kind: kinds[i % 3], side: own ? 'khanate' : 'enemy',
    x: (n % 4 - 1.5) * 24, z: Math.floor(n / 4) * 26 - 10 + (own ? 5 : -5),
    facing: own ? Math.PI : 0, alive: 20, health: 1, morale: 100, mode: 'fight', targetId: own ? Math.min(15, n + 9) : n + 1,
  };
});

const full = () => {
  // Свой размер вместо размера окна и плотности экрана: так числа с разных компьютеров можно сравнить.
  world.renderer.setPixelRatio(1);
  world.renderer.setSize(1920, 1080, false);
  world.camera.aspect = 1920 / 1080;
  world.camera.updateProjectionMatrix();
};

void world.ready.then(() => {
  const start = performance.now();
  let last = start;
  let frames = 0;
  let worst = 0;
  let from = 0;
  const tick = (now: number) => {
    const dt = (now - last) / 1000;
    last = now;
    const time = (now - start) / 1000;
    if (canvas.width !== 1920 || canvas.height !== 1080) full();
    world.setCamera({ ...START_VIEW['2.4'], yaw: Math.sin(time * 0.2) * 0.3 });
    world.sync(squads, []);
    world.update(dt);
    if (time < WARM) at('fps').textContent = 'Подождите 20 секунд…';
    else {
      if (!from) from = now;
      else {
        frames++;
        worst = Math.max(worst, dt * 1000);
      }
      if (now - from >= MEASURE * 1000) return finish(frames / ((now - from) / 1000), worst);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

function finish(fps: number, worst: number): void {
  const gl = world.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) as string;
  const browser = /Version\/[\d.]+ .*Safari/.test(navigator.userAgent) ? 'Safari' : /Chrome\/(\d+)/.test(navigator.userAgent) ? 'Chrome' : navigator.userAgent;
  at('fps').textContent = `${Math.round(fps)} кадров/с`;
  at('fps').className = fps >= NORM ? 'good' : 'bad';
  at('note').textContent = `Норма по ТЗ: ${NORM}. Худший кадр ${Math.round(worst)} мс. 300 воинов, 1920×1080. ${browser}, ${card}. Ошибок: ${errors.length}.`;
  Object.assign(window, { result: { fps, worst, errors } });
}
