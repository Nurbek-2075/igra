import * as THREE from 'three';
import { GRAPHICS_EVENT, type Building, type CameraView, type CartState, type GameEvent, type GraphicsPreset, type Knowledge, type SceneId, type SquadState, type WorldApi } from '../core/types';
import { createBirds } from '../fx/ambient/birds';
import { createButterflies, createPollen } from '../fx/ambient/butterflies';
import { createEagle } from '../fx/ambient/eagle';
import { Fires, Particles } from '../fx/ambient/particles';
import { createRain } from '../fx/ambient/rain';
import { Army } from '../models/army';
import { bakeUnit, type BakedUnit, type UnitName } from '../models/bake';
import { Pennants } from '../models/banners';
import { Carts, createWreck } from '../models/cart';
import { Columns } from '../models/columns';
import { Khans } from '../models/khans';
import { CameraFlight, startView } from './cameraPaths';
import { Camp } from './camp';
import { createFlora } from './flora';
import { Grass } from './grass';
import { Herds } from './herds';
import { FIELD_HALF, heightAt } from './height';
import { Light } from './light';
import './mist';
import { createNoiseTexture } from './noise';
import { Post } from './post';
import { applyQuality, QualityGuard, readGraphics } from './quality';
import { createRiver } from './river';
import { shared } from './shared';
import { Sky } from './sky';
import { createTerrain } from './terrain';

export const MIN_DISTANCE = 12;
export const MAX_DISTANCE = 220;

/** Костры и горящие повозки акта 1. Все дальше 70 м от центра, чтобы не мешать бою. */
const FIRES: { x: number; z: number; power: number; wreck?: number }[] = [
  { x: -74, z: -62, power: 1.9, wreck: 0.7 },
  { x: 62, z: -84, power: 2.1, wreck: 2.4 },
  { x: 104, z: -28, power: 1.4, wreck: 1.6 },
  // Дальше от дороги каравана: на старте 1.2 эту повозку принимали за свою разбитую.
  { x: -112, z: 64, power: 1.5, wreck: -2.1 },
  { x: 78, z: 66, power: 1.6, wreck: -0.6 },
];
const PENNANT = { khanate: new THREE.Color(0x3aa8e0), enemy: new THREE.Color(0x8a1626) };

/**
 * Мир игры. Договор с остальными частями: WorldApi из src/core/types.ts.
 * update(dt) вызывается раз в кадр и сам рисует картинку.
 */
export class World implements WorldApi {
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 3000);
  /** Текущий вид. facing отрядов и yaw камеры отсчитываются от +Z к +X. */
  readonly view: CameraView = { x: 0, z: 0, distance: 70, yaw: 0 };

  readonly light: Light;
  readonly grass: Grass;
  /** Общая карта шума: земля, трава, небо. Резкость (анизотропию) задаёт уровень графики. */
  readonly noise: THREE.DataTexture;
  private readonly sky: Sky;
  private readonly columns = new Columns();
  private army: Army | null = null;
  private khans: Khans | null = null;
  private carts: Carts | null = null;
  private camp: Camp | null = null;
  private readonly pennants = new Pennants();
  private readonly rain = createRain();
  private readonly birds = createBirds();
  /** Акт 2: беркут, бабочки и пыльца, табуны и отары. */
  private readonly eagle = createEagle();
  private readonly butterflies = createButterflies();
  private readonly pollen = createPollen();
  private herds: Herds | null = null;
  /** Всё, что видно только в акте 1: огонь, дым, остовы повозок. */
  private readonly ruins = new THREE.Group();
  private readonly battleFires: Fires;
  private readonly cartFires: Fires;
  private readonly campSmoke: Particles;
  private readonly campFires: Fires;
  private readonly quality = new QualityGuard();
  /** Свечение, цветокоррекция и виньетка. */
  private readonly post: Post;
  private flight: { path: CameraFlight; done: () => void } | null = null;
  /** Скорость пролёта: пока открыто вступление, камера почти стоит в его начале. */
  private flightPace = 1;
  private act: 1 | 2 = 1;
  private pending: Building[] = [];
  private sceneId: SceneId = '1.1';
  private masters: readonly Knowledge[] = ['kui', 'shezhire', 'craft'];
  private shake = 0;
  /** Готово, когда модели загружены. До этого войско показано столбиками. */
  readonly ready: Promise<void>;
  private readonly focus = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly observer: ResizeObserver;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.post = new Post(this.renderer, this.scene, this.camera);

    const noise = (this.noise = createNoiseTexture());
    this.light = new Light(this.scene);
    this.sky = new Sky(noise);
    this.grass = new Grass(noise);
    this.scene.add(this.sky.mesh, createTerrain(noise), createRiver(noise), createFlora(), this.grass.group, this.columns.group);

    this.battleFires = new Fires(noise);
    this.cartFires = new Fires(noise);
    this.campFires = new Fires(noise);
    this.campSmoke = new Particles('smoke', noise);
    for (const f of FIRES) {
      const y = heightAt(f.x, f.z);
      this.battleFires.light(f.x, y, f.z, f.power);
      if (f.wreck === undefined) continue;
      const wreck = createWreck();
      wreck.position.set(f.x, y, f.z);
      wreck.rotation.y = f.wreck;
      this.ruins.add(wreck);
    }
    this.ruins.add(this.battleFires.group);
    this.scene.add(this.ruins, this.cartFires.group, this.campFires.group, this.campSmoke.group, this.rain, this.birds, this.eagle, this.butterflies, this.pollen, this.pennants.group);
    this.setMood(1);
    this.setCamera(this.view);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.ready = this.loadModels();
    // Настройка графики из меню: сохранённая при старте и новая при каждом выборе.
    this.setGraphics(readGraphics());
    window.addEventListener(GRAPHICS_EVENT, (e) => this.setGraphics((e as CustomEvent<GraphicsPreset>).detail));

    // Пропуск пролёта ловим раньше всех: иначе пробел заодно поставит паузу, а клик отдаст приказ.
    const skip = (e: Event) => {
      if (!this.flight) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      this.endFlight();
    };
    window.addEventListener('pointerdown', (e) => {
      if (e.target === canvas) skip(e);
    }, { capture: true });
    window.addEventListener('keydown', (e) => {
      if (['Escape', 'Enter', 'Space'].includes(e.code)) skip(e);
    }, { capture: true });
  }

  setMood(act: 1 | 2): void {
    this.light.setMood(act);
    this.sky.setMood(act);
    this.renderer.toneMappingExposure = this.light.mood.exposure;
    this.act = act;
    this.ruins.visible = this.rain.visible = act === 1;
    this.birds.visible = this.campFires.group.visible = this.campSmoke.group.visible = act === 2;
    this.eagle.visible = this.butterflies.visible = this.pollen.visible = act === 2;
    if (this.herds) this.herds.group.visible = act === 2;
    this.camp?.setAct(act);
  }

  heightAt(x: number, z: number): number {
    return heightAt(x, z);
  }

  /** Камера смотрит на точку земли. yaw 0 — взгляд на север, расстояние держим в пределах. */
  setCamera(view: CameraView): void {
    this.view.x = THREE.MathUtils.clamp(view.x, -FIELD_HALF, FIELD_HALF);
    this.view.z = THREE.MathUtils.clamp(view.z, -FIELD_HALF, FIELD_HALF);
    this.view.distance = THREE.MathUtils.clamp(view.distance, MIN_DISTANCE, MAX_DISTANCE);
    this.view.yaw = view.yaw;
    if (!this.flight) this.placeCamera();
  }

  /** Экранные координаты мыши (clientX, clientY) в точку земли. */
  pickGround(screenX: number, screenY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((screenX - rect.left) / rect.width) * 2 - 1, 1 - ((screenY - rect.top) / rect.height) * 2);
    this.raycaster.setFromCamera(ndc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    const p = new THREE.Vector3();
    let previous = 0;
    // Шагаем вдоль луча по карте высот: быстрее и точнее, чем проверять треугольники.
    for (let t = 0; t < 900; t += Math.max(0.6, t * 0.012)) {
      p.copy(origin).addScaledVector(direction, t);
      if (p.y <= heightAt(p.x, p.z)) {
        let lo = previous;
        let hi = t;
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2;
          p.copy(origin).addScaledVector(direction, mid);
          if (p.y <= heightAt(p.x, p.z)) hi = mid;
          else lo = mid;
        }
        return { x: p.x, z: p.z };
      }
      previous = t;
    }
    return null;
  }

  /** Точка земли в экранные пиксели. visible = false, если она за спиной или за краем экрана. */
  toScreen(x: number, z: number): { x: number; y: number; visible: boolean } {
    const rect = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector3(x, heightAt(x, z), z);
    const ahead = p.clone().applyMatrix4(this.camera.matrixWorldInverse).z < 0;
    p.project(this.camera);
    return {
      x: rect.left + ((p.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - p.y) / 2) * rect.height,
      visible: ahead && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1,
    };
  }

  sync(squads: readonly SquadState[], carts: readonly CartState[]): void {
    if (this.army) {
      this.army.sync(squads);
      this.carts!.sync(carts);
      if (!carts.some((c) => c.status === 'lost')) this.cartFires.clear();
    } else this.columns.sync(squads, carts);
  }

  /**
   * Пролёт перед сценой. Готовит саму сцену: народ и ханов на холме в 2.3, учеников в 2.5.
   * Клик, пробел, Enter или Escape пропускают его. В конце камера стоит в START_VIEW этой сцены.
   */
  flyCamera(scene: SceneId): Promise<void> {
    this.endFlight();
    this.sceneId = scene;
    this.camp?.setScene(scene);
    if (this.khans) this.khans.onHill = scene === '2.3';
    this.flightPace = 1;
    this.setCamera(startView(scene, this.camera.aspect));
    this.placeCamera();
    const path = new CameraFlight(scene, this.camera.position, this.focus);
    return new Promise((done) => {
      this.flight = { path, done };
    });
  }

  /** Место для круга под отрядом: совпадает с тем, где отряд виден. */
  squadCentre(id: number): { x: number; z: number } | null {
    return this.army?.centre(id) ?? null;
  }

  /** События игры. Удар конницы слегка трясёт камеру, новый бой убирает павших прошлого. */
  handleEvent(event: GameEvent): void {
    if (event.type === 'charge') {
      this.shake = Math.min(1, this.shake + 0.6);
      // Удар конной атаки: ряды цели отбрасывает.
      this.army?.impact(event.squadId);
    }
    if (event.type === 'sceneStart') {
      this.army?.clear();
      this.cartFires.clear();
      this.shake = 0;
    }
  }

  /** Финал 2.5: какие мастера спасены. Место потерянного остаётся пустым. */
  setMasters(saved: readonly Knowledge[]): void {
    this.masters = saved;
    this.camp?.setMasters(saved);
  }

  /** Идёт ли сейчас пролёт: в это время камерой управляет мир. */
  get flying(): boolean {
    return this.flight !== null;
  }

  showBuilding(building: Building): void {
    if (this.camp) this.camp.show(building);
    else this.pending.push(building);
  }

  /** Ставка целиком: стоят ровно эти постройки. Нужна при новой игре и после обновления страницы. */
  setBuildings(buildings: readonly Building[]): void {
    if (this.camp) this.camp.setBuildings(buildings);
    else this.pending = [...buildings];
  }

  /** true — камера ждёт в начале пролёта, пока игрок читает вступление. false — летим. */
  holdFlight(hold: boolean): void {
    this.flightPace = hold ? 0.08 : 1;
  }

  /** Закончить пролёт сразу: камера встаёт в начальный вид сцены. */
  skipFlight(): void {
    this.endFlight();
  }

  /** Пресет графики: низкая, средняя, высокая, ультра или авто. */
  setGraphics(preset: GraphicsPreset): void {
    this.quality.setPreset(preset);
    applyQuality(this, this.quality.level);
  }

  /** Подробность войска: до какого расстояния полные модели и тени, какую часть воинов рисовать. */
  setArmyDetail(near: number, shadow: number, share = 1): void {
    if (!this.army) return;
    this.army.nearLimit = near;
    this.army.shadowLimit = shadow;
    this.army.setShare(share);
  }

  update(dt: number): void {
    this.quality.update(performance.now(), this);
    // После рывка войско должно догнать бой, поэтому ему отдаём почти всё прошедшее время.
    const armyDt = Math.min(dt, 0.6);
    dt = Math.min(dt, 0.1);
    shared.uTime.value += dt;
    if (this.flight) {
      if (this.flight.path.update(dt * this.flightPace, this.camera, this.focus)) this.endFlight();
    } else this.placeCamera();
    if (this.shake > 0) {
      const a = this.shake * this.shake * 0.35;
      const t = shared.uTime.value;
      this.camera.position.x += Math.sin(t * 41) * a;
      this.camera.position.y += Math.sin(t * 53 + 1) * a;
      this.camera.updateMatrixWorld();
      this.shake = Math.max(0, this.shake - dt * 1.8);
    }
    shared.uFocus.value.copy(this.focus);
    if (this.army) this.updateModels(armyDt, this.army);
    this.light.follow(this.focus, this.flight ? Math.max(40, this.camera.position.distanceTo(this.focus)) : this.view.distance);
    this.sky.mesh.position.copy(this.camera.position);
    this.post.render(this.scene, this.camera, this.quality.level);
  }

  private updateModels(dt: number, army: Army): void {
    const eye = this.camera.position;
    army.update(dt, eye);
    this.khans!.update(dt, army, eye);
    this.carts!.update(dt, eye);
    this.camp!.update(dt, eye);
    this.herds?.update(dt, eye);
    this.pennants.begin();
    for (const p of army.positions()) {
      // Значок сзади справа от строя.
      const f = p.state.facing;
      const back = p.state.kind === 'spear' ? -4 : -7;
      const x = p.x + Math.cos(f) * 1.2 + Math.sin(f) * back;
      const z = p.z - Math.sin(f) * 1.2 + Math.cos(f) * back;
      this.pennants.add(x, heightAt(x, z), z, PENNANT[p.state.side]);
    }
    this.pennants.end();
  }

  private endFlight(): void {
    const flight = this.flight;
    if (!flight) return;
    this.flight = null;
    this.placeCamera();
    flight.done();
  }

  /** Женщины только в толпе: если их модель не пришла, стоят обычные люди. */
  private bake(name: UnitName): Promise<BakedUnit> {
    return name === 'women' ? bakeUnit(name).catch(() => bakeUnit('people')) : bakeUnit(name);
  }

  private async loadModels(): Promise<void> {
    try {
      const names: UnitName[] = ['archer', 'spear', 'batyr', 'khan', 'people', 'women', 'horse'];
      const units = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await this.bake(n)]))) as Record<UnitName, BakedUnit>;
      const army = new Army(units);
      const khans = new Khans(units.khan);
      const carts = new Carts(units.horse, units.people);
      const camp = new Camp(units, this.campSmoke, this.campFires);
      khans.onHill = this.sceneId === '2.3';
      carts.onLost = (x, y, z) => this.cartFires.light(x, y + 0.4, z, 1.7);
      camp.setScene(this.sceneId);
      camp.setAct(this.act);
      camp.setMasters(this.masters);
      this.pending.splice(0).forEach((b) => camp.show(b));
      // Включаем всё разом: если что-то не собралось, остаёмся на столбиках целиком.
      const herds = new Herds(units.horse);
      herds.group.visible = this.act === 2;
      Object.assign(this, { army, khans, carts, camp, herds });
      this.scene.add(army.group, khans.group, carts.group, camp.group, herds.group);
      applyQuality(this, this.quality.level);
      this.columns.sync([], []);
      this.columns.group.visible = false;
    } catch (error) {
      // Игра не должна остановиться из-за модели: остаёмся на столбиках.
      console.warn('Модели не загрузились, показываю столбики', error);
    }
  }

  private placeCamera(): void {
    const { x, z, distance, yaw } = this.view;
    this.focus.set(x, heightAt(x, z), z);
    // Вблизи камера ложится к горизонту, издалека смотрит сверху.
    const zoom = THREE.MathUtils.smoothstep(distance, 18, 220);
    const pitch = THREE.MathUtils.lerp(0.2, 0.72, zoom);
    const flat = Math.cos(pitch) * distance;
    const cx = x + Math.sin(yaw) * flat;
    const cz = z + Math.cos(yaw) * flat;
    this.camera.position.set(cx, Math.max(this.focus.y + Math.sin(pitch) * distance, heightAt(cx, cz) + 2.5), cz);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
  }

  private resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}

export function createWorld(canvas: HTMLCanvasElement): World {
  return new World(canvas);
}
