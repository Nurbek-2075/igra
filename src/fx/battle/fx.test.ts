import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { SquadState } from '../../core/types';
import { Arrows, ARROW_POOL, ARROWS_PER_VOLLEY } from './arrows';
import { Dust, DUST_POOL } from './dust';
import { Sparks, SPARK_POOL, SPARKS_PER_HIT } from './sparks';
import { createBattleFx } from './index';

const flat = () => 0;

function makeSquad(overrides: Partial<SquadState> & Pick<SquadState, 'id' | 'kind'>): SquadState {
  return {
    side: 'khanate',
    x: 0,
    z: 0,
    facing: 0,
    alive: 10,
    health: 100,
    morale: 100,
    mode: 'idle',
    targetId: null,
    ...overrides,
  };
}

describe('Arrows', () => {
  it('configures InstancedMesh flags and fixed pool capacity', () => {
    const arrows = new Arrows();
    expect(arrows.capacity()).toBe(ARROW_POOL);
    expect(ARROW_POOL).toBe(400);
    expect(ARROWS_PER_VOLLEY).toBe(20);
    expect(arrows.activeCount()).toBe(0);
    expect(arrows.mesh.frustumCulled).toBe(false);
    expect(arrows.mesh.castShadow).toBe(false);
    expect(arrows.mesh.receiveShadow).toBe(false);
    expect(arrows.sampleActive()).toBeNull();
    arrows.dispose();
  });

  it('never exceeds pool capacity even after 50 volleys (1000 arrows)', () => {
    const arrows = new Arrows();
    for (let i = 0; i < 50; i++) {
      arrows.spawnVolley(0, 0, 40, 0, flat);
    }
    expect(arrows.activeCount()).toBeLessThanOrEqual(ARROW_POOL);
    expect(arrows.activeCount()).toBe(ARROW_POOL);
    arrows.dispose();
  });

  it('flies along a parabolic arc higher than both endpoints and expires to 0', () => {
    const arrows = new Arrows();
    const h = (x: number, z: number) => 2 + x * 0.01 + z * 0.0;
    const fromX = 0;
    const toX = 50;
    arrows.spawnVolley(fromX, 0, toX, 0, h);

    expect(arrows.activeCount()).toBe(ARROWS_PER_VOLLEY);

    // Advance into mid-flight so staggered launch delays have all elapsed
    arrows.update(0.45);
    const mid = arrows.sampleActive();
    expect(mid).not.toBeNull();
    const startMaxY = h(fromX + 4, 0) + 1.8;
    const endMaxY = h(toX + 5, 0) + 0.6;
    expect(mid!.y).toBeGreaterThan(startMaxY);
    expect(mid!.y).toBeGreaterThan(endMaxY);

    // Advance past maximum possible duration (1.1s) + max launch delay (0.14s)
    for (let i = 0; i < 20; i++) {
      arrows.update(0.1);
    }
    expect(arrows.activeCount()).toBe(0);
    expect(arrows.sampleActive()).toBeNull();
    arrows.dispose();
  });
});

describe('Dust', () => {
  it('configures InstancedMesh flags and fixed pool capacity', () => {
    const dust = new Dust();
    expect(dust.capacity()).toBe(DUST_POOL);
    expect(DUST_POOL).toBe(300);
    expect(dust.activeCount()).toBe(0);
    expect(dust.mesh.frustumCulled).toBe(false);
    expect(dust.mesh.castShadow).toBe(false);
    expect(dust.mesh.receiveShadow).toBe(false);
    dust.dispose();
  });

  it('spawns ONLY for alive moving/fleeing archer and batyr squads', () => {
    const dust = new Dust();

    // Non-qualifying squads: spear moving, archer idle, batyr dead, batyr alive=0 moving
    const nonQualifying: SquadState[] = [
      makeSquad({ id: 1, kind: 'spear', mode: 'move' }),
      makeSquad({ id: 2, kind: 'spear', mode: 'flee' }),
      makeSquad({ id: 3, kind: 'archer', mode: 'idle' }),
      makeSquad({ id: 4, kind: 'archer', mode: 'fight' }),
      makeSquad({ id: 5, kind: 'batyr', mode: 'dead', alive: 0 }),
      makeSquad({ id: 6, kind: 'batyr', mode: 'move', alive: 0 }),
    ];
    for (let i = 0; i < 20; i++) {
      dust.update(0.1, nonQualifying, flat);
    }
    expect(dust.activeCount()).toBe(0);

    // Moving archer should spawn dust
    const movingArcher = [makeSquad({ id: 10, kind: 'archer', mode: 'move' })];
    dust.update(0.1, movingArcher, flat);
    dust.update(0.1, movingArcher, flat);
    expect(dust.activeCount()).toBeGreaterThan(0);
    dust.clear();
    expect(dust.activeCount()).toBe(0);

    // Fleeing batyr should spawn dust
    const fleeingBatyr = [makeSquad({ id: 11, kind: 'batyr', mode: 'flee' })];
    dust.update(0.1, fleeingBatyr, flat);
    dust.update(0.1, fleeingBatyr, flat);
    expect(dust.activeCount()).toBeGreaterThan(0);

    // Stop moving and let all puffs expire (> 0.95s)
    for (let i = 0; i < 15; i++) {
      dust.update(0.1, [], flat);
    }
    expect(dust.activeCount()).toBe(0);
    dust.dispose();
  });

  it('never exceeds pool capacity after 60s of cavalry running', () => {
    const dust = new Dust();
    const cavalry: SquadState[] = [
      makeSquad({ id: 1, kind: 'archer', mode: 'move', x: 0, z: 0 }),
      makeSquad({ id: 2, kind: 'batyr', mode: 'move', x: 10, z: 0 }),
      makeSquad({ id: 3, kind: 'archer', mode: 'flee', x: 20, z: 0 }),
      makeSquad({ id: 4, kind: 'batyr', mode: 'flee', x: 30, z: 0 }),
    ];
    for (let i = 0; i < 600; i++) {
      dust.update(0.1, cavalry, flat);
      expect(dust.activeCount()).toBeLessThanOrEqual(DUST_POOL);
    }
    dust.dispose();
  });
});

describe('Sparks', () => {
  it('configures InstancedMesh flags and fixed pool capacity', () => {
    const sparks = new Sparks();
    expect(sparks.capacity()).toBe(SPARK_POOL);
    expect(SPARK_POOL).toBe(240);
    expect(SPARKS_PER_HIT).toBe(10);
    expect(sparks.activeCount()).toBe(0);
    expect(sparks.mesh.frustumCulled).toBe(false);
    expect(sparks.mesh.castShadow).toBe(false);
    expect(sparks.mesh.receiveShadow).toBe(false);
    sparks.dispose();
  });

  it('never exceeds pool capacity after 50 melee hits (500 sparks) and expires to 0', () => {
    const sparks = new Sparks();
    for (let i = 0; i < 50; i++) {
      sparks.spawnBurst(i, 1, 0);
    }
    expect(sparks.activeCount()).toBeLessThanOrEqual(SPARK_POOL);
    expect(sparks.activeCount()).toBe(SPARK_POOL);

    for (let i = 0; i < 10; i++) {
      sparks.update(0.1);
    }
    expect(sparks.activeCount()).toBe(0);
    sparks.dispose();
  });
});

describe('createBattleFx', () => {
  it('handles volley, melee vs archer hit, sceneStart clear, update(0), and dispose()', () => {
    const scene = new THREE.Scene();
    const squads: SquadState[] = [
      makeSquad({ id: 1, kind: 'archer', side: 'khanate', x: 0, z: 0, mode: 'move' }),
      makeSquad({ id: 2, kind: 'spear', side: 'enemy', x: 35, z: 10, mode: 'fight' }),
    ];

    const fx = createBattleFx(
      { scene, heightAt: flat },
      () => squads,
    );

    expect(scene.children).toContain(fx.group);
    expect(fx.group.children).toContain(fx.arrows.mesh);
    expect(fx.group.children).toContain(fx.dust.mesh);
    expect(fx.group.children).toContain(fx.sparks.mesh);

    // Volley spawns arrows
    fx.handleEvent({ type: 'volley', fromId: 1, toId: 2 });
    expect(fx.arrows.activeCount()).toBe(ARROWS_PER_VOLLEY);

    // Archer hit does NOT spawn sparks
    fx.handleEvent({ type: 'hit', x: 10, z: 5, kind: 'archer' });
    expect(fx.sparks.activeCount()).toBe(0);

    // Melee hits DO spawn sparks
    fx.handleEvent({ type: 'hit', x: 10, z: 5, kind: 'spear' });
    expect(fx.sparks.activeCount()).toBe(SPARKS_PER_HIT);
    fx.handleEvent({ type: 'hit', x: 12, z: 6, kind: 'batyr' });
    expect(fx.sparks.activeCount()).toBe(SPARKS_PER_HIT * 2);

    // update(0) is a no-op (does not spawn dust or advance particles)
    fx.update(0);
    expect(fx.dust.activeCount()).toBe(0);
    expect(fx.arrows.activeCount()).toBe(ARROWS_PER_VOLLEY);
    expect(fx.sparks.activeCount()).toBe(SPARKS_PER_HIT * 2);

    // Positive update spawns dust for moving archer
    fx.update(0.1);
    expect(fx.dust.activeCount()).toBeGreaterThan(0);

    // sceneStart clears all 3 pools
    fx.handleEvent({ type: 'sceneStart', scene: '1.1' });
    expect(fx.arrows.activeCount()).toBe(0);
    expect(fx.dust.activeCount()).toBe(0);
    expect(fx.sparks.activeCount()).toBe(0);

    // dispose removes group from scene
    fx.dispose();
    expect(scene.children).not.toContain(fx.group);
  });

  it('uses squadCentre when provided for volley endpoints', () => {
    const scene = new THREE.Scene();
    const squads: SquadState[] = [
      makeSquad({ id: 1, kind: 'archer', x: 0, z: 0 }),
      makeSquad({ id: 2, kind: 'spear', x: 100, z: 100 }),
    ];
    const centres: Record<number, { x: number; z: number }> = {
      1: { x: 20, z: 0 },
      2: { x: 50, z: 0 },
    };

    const fx = createBattleFx(
      {
        scene,
        heightAt: flat,
        squadCentre: (id) => centres[id] ?? null,
      },
      () => squads,
    );

    fx.handleEvent({ type: 'volley', fromId: 1, toId: 2 });
    expect(fx.arrows.activeCount()).toBe(ARROWS_PER_VOLLEY);
    fx.update(0.2);
    const pos = fx.arrows.sampleActive();
    expect(pos).not.toBeNull();
    // Should be near x in [15, 55], not flying toward 100
    expect(pos!.x).toBeGreaterThan(15);
    expect(pos!.x).toBeLessThan(60);
    expect(Math.abs(pos!.z)).toBeLessThan(10);
    fx.dispose();
  });
});
