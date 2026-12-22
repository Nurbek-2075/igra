import * as THREE from 'three';
import type { GameEvent, SquadState, WorldApi } from '../../core/types';
import { Arrows, ARROW_POOL, ARROWS_PER_VOLLEY } from './arrows';
import { Dust, DUST_POOL } from './dust';
import { Sparks, SPARK_POOL, SPARKS_PER_HIT } from './sparks';

export { Arrows, ARROW_POOL, ARROWS_PER_VOLLEY } from './arrows';
export { Dust, DUST_POOL } from './dust';
export { Sparks, SPARK_POOL, SPARKS_PER_HIT } from './sparks';

export type BattleFxWorld = Pick<WorldApi, 'scene' | 'heightAt'> & {
  squadCentre?(id: number): { x: number; z: number } | null;
};

export interface BattleFx {
  readonly group: THREE.Group;
  readonly arrows: Arrows;
  readonly dust: Dust;
  readonly sparks: Sparks;
  handleEvent(event: GameEvent): void;
  update(dt: number): void;
  clear(): void;
  dispose(): void;
}

export function createBattleFx(
  world: BattleFxWorld,
  getSquads: () => readonly SquadState[],
): BattleFx {
  const group = new THREE.Group();
  const arrows = new Arrows();
  const dust = new Dust();
  const sparks = new Sparks();

  group.add(arrows.mesh, dust.mesh, sparks.mesh);
  world.scene.add(group);

  // Bound once at creation time to preserve `this` and avoid per-frame allocations.
  const heightAt = (x: number, z: number): number => world.heightAt(x, z);
  const squadCentre = world.squadCentre
    ? (id: number): { x: number; z: number } | null => world.squadCentre!(id)
    : undefined;

  function clear(): void {
    arrows.clear();
    dust.clear();
    sparks.clear();
  }

  function handleEvent(event: GameEvent): void {
    if (event.type === 'volley') {
      const squads = getSquads();
      let from: SquadState | null = null;
      let to: SquadState | null = null;

      for (let i = 0; i < squads.length; i++) {
        const s = squads[i];
        if (s.id === event.fromId) from = s;
        if (s.id === event.toId) to = s;
        if (from !== null && to !== null) break;
      }

      if (from === null || to === null) return;

      const fc = squadCentre ? squadCentre(from.id) : null;
      const tc = squadCentre ? squadCentre(to.id) : null;
      const fx = fc ? fc.x : from.x;
      const fz = fc ? fc.z : from.z;
      const tx = tc ? tc.x : to.x;
      const tz = tc ? tc.z : to.z;

      arrows.spawnVolley(fx, fz, tx, tz, heightAt);
      return;
    }

    if (event.type === 'hit') {
      if (event.kind !== 'archer') {
        sparks.spawnBurst(event.x, heightAt(event.x, event.z) + 1.2, event.z);
      }
      return;
    }

    if (event.type === 'sceneStart') {
      clear();
    }
  }

  function update(dt: number): void {
    if (dt <= 0) return;
    const step = dt > 0.1 ? 0.1 : dt;
    arrows.update(step);
    dust.update(step, getSquads(), heightAt, squadCentre);
    sparks.update(step);
  }

  function dispose(): void {
    clear();
    world.scene.remove(group);
    arrows.dispose();
    dust.dispose();
    sparks.dispose();
  }

  return {
    group,
    arrows,
    dust,
    sparks,
    handleEvent,
    update,
    clear,
    dispose,
  };
}
