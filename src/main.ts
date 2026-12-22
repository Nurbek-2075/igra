/**
 * Точка входа. По T0 её ведёт Участник 2 (игровой цикл, мир, бой);
 * здесь — минимальная версия, чтобы сюжет и интерфейс работали до сборки 1.
 */
import './ui/theme.css';
import { on } from './core/events';
import { sfx } from './audio/audio';
import { music } from './audio/music';
import { BattleStub } from './story/battleStub';
import { Flow, savedFromCarts } from './story/flow';
import { isSceneId, safeStore } from './story/progress';
import { Screens } from './ui/screens';
import { isMuted } from './ui/menu';
import { Steppe } from './ui/steppe';

const app = document.getElementById('app')!;
const steppe = new Steppe();
const ui = document.createElement('div');
ui.className = 'layer ui-root';
app.append(steppe.canvas, ui);

const screens = new Screens({
  root: ui,
  steppe,
  makeBattle: () => new BattleStub(),
  stubButtons: true,
  // Пока нет WorldApi Участника 1 (М8).
  showBuilding: (b) => console.info('[world stub] showBuilding', b),
  // Пока нет WorldApi: поле 200×200 м в центр экрана.
  toScreen: (x, z) => ({ x: innerWidth / 2 + (x - 90) * 2.2, y: innerHeight * 0.55 + z * 2.2, visible: true }),
});
const flow = new Flow(
  screens,
  safeStore(() => window.localStorage),
  safeStore(() => window.sessionStorage),
);
screens.flow = flow;

on('victory', (e) => {
  if (e.scene !== flow.scene) return;
  const carts = screens.battle?.carts() ?? [];
  flow.victory(e.scene === '1.2' && carts.length ? { saved: savedFromCarts(carts) } : {});
});
on('sceneStart', (e) => music.play(e.scene));
on('ability', (e) => {
  if (e.name === 'kui') music.kuiPhrase();
});

// Браузер разрешает звук только после первого действия игрока.
music.setMuted(isMuted());
sfx.setMuted(isMuted());
const unlockAudio = () => {
  music.init();
  sfx.init();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
};
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

on('defeat', (e) => {
  if (e.scene === flow.scene) flow.defeat();
});

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyN') {
    flow.skip();
    return;
  }
  // Любая клавиша пропускает вступление.
  if (flow.phase === 'intro' && e.code !== 'Tab') {
    e.preventDefault();
    screens.skipIntro();
    return;
  }
  // Пока бой — заглушка, пробел ставит паузу через панель (потом это делает orders.ts Участника 2).
  if (e.code === 'Space' && screens.hud) {
    e.preventDefault();
    screens.hud.togglePause();
  }
});

const param = new URLSearchParams(location.search).get('scene');
flow.boot(isSceneId(param) ? param : null);

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  screens.battle?.update(dt);
  screens.hud?.update(dt);
  screens.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
