import type { CartState, SceneId, SquadKind, SquadState } from '../core/types';
import type { World } from './world';

/**
 * Проверка мира без боя: войско ходит по кругу, камера на стрелках, Q, E и колесе.
 * Нужна только Участнику 1. Адреса: /tools/world.html?act=2, /tools/world.html?act=2&fly=2.3
 */
export function startDemo(world: World): (dt: number) => void {
  const params = new URLSearchParams(location.search);
  world.setMood(params.get('act') === '2' ? 2 : 1);
  const kinds: SquadKind[] = ['archer', 'spear', 'batyr'];
  const count = Number(params.get('squads') ?? 15);
  const squads: SquadState[] = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    kind: kinds[i % 3],
    side: i < count / 2 ? 'khanate' : 'enemy',
    x: ((i % 5) - 2) * 24,
    z: (Math.floor(i / 5) - 1) * 24 + 10,
    facing: i < count / 2 ? 0 : Math.PI,
    alive: 20,
    health: 1,
    morale: 100,
    mode: (['move', 'idle', 'fight'] as const)[Math.floor(i / 3) % 3],
    targetId: null,
  }));
  const carts: CartState[] = (['kui', 'shezhire', 'craft'] as const).map((carries, i) => ({
    id: i + 1, carries, x: -20 + i * 16, z: 52, facing: Math.PI / 2, health: 300, status: 'moving',
  }));

  const fly = params.get('fly') as SceneId | null;
  if (fly) {
    void world.ready.then(() => {
      for (const b of ['yurt', 'corral', 'muster'] as const) world.showBuilding(b);
      return world.flyCamera(fly);
    });
  }
  // В сценах 2.3 и 2.5 войска на поле нет.
  if (fly === '2.3' || fly === '2.5') squads.length = 0;
  if (fly && fly !== '1.2') carts.length = 0;

  const keys = new Set<string>();
  addEventListener('keydown', (e) => keys.add(e.code));
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('wheel', (e) => world.setCamera({ ...world.view, distance: world.view.distance * Math.exp(e.deltaY * 0.0012) }));

  return (dt) => {
    for (const s of squads) {
      if (s.mode !== 'move') continue;
      s.facing += dt * 0.12;
      s.x += Math.sin(s.facing) * dt * 7;
      s.z += Math.cos(s.facing) * dt * 7;
    }
    const v = world.view;
    const right = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
    const forward = Number(keys.has('ArrowUp')) - Number(keys.has('ArrowDown'));
    const turn = Number(keys.has('KeyQ')) - Number(keys.has('KeyE'));
    if (right || forward || turn) {
      const step = v.distance * dt;
      world.setCamera({
        x: v.x + (Math.cos(v.yaw) * right - Math.sin(v.yaw) * forward) * step,
        z: v.z - (Math.sin(v.yaw) * right + Math.cos(v.yaw) * forward) * step,
        distance: v.distance,
        yaw: v.yaw + turn * dt * 1.6,
      });
    }
    world.sync(squads, carts);
  };
}
