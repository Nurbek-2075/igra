import { startDemo } from '../src/world/demo';
import { createWorld } from '../src/world/world';

const world = createWorld(document.querySelector<HTMLCanvasElement>('#world')!);
const tick = startDemo(world);
void world.ready.then(() => Object.assign(window, { modelsReady: true }));
Object.assign(window, { world, tick });

let last = performance.now();
world.renderer.setAnimationLoop((now: number) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  tick(dt);
  world.update(dt);
});
