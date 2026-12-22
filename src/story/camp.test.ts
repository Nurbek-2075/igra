import { describe, expect, it } from 'vitest';
import type { Progress } from '../core/types';
import { ownSquadKinds } from './battleStub';
import { BUILDINGS, BUILDING_SQUAD, CampState } from './camp';

const base: Progress = { scene: '2.4', buildings: [], saved: [], peopleSaved: 0, skirmishesWon: 0, retries: 0 };

describe('CampState (ставка 2.1)', () => {
  it('постройки дают нужные отряды', () => {
    expect(BUILDING_SQUAD).toEqual({ yurt: 'spear', corral: 'batyr', muster: 'archer' });
  });

  it('нельзя закончить с двумя постройками', () => {
    const c = new CampState();
    expect(c.canFinish()).toBe(false);
    c.build('yurt');
    c.build('corral');
    expect(c.canFinish()).toBe(false);
    c.build('muster');
    expect(c.canFinish()).toBe(true);
    expect(c.buildings()).toEqual(['yurt', 'corral', 'muster']);
    expect(c.squads()).toEqual(['spear', 'batyr', 'archer']);
  });

  it('повторно поставить нельзя', () => {
    const c = new CampState();
    expect(c.build('yurt')).toBe(true);
    expect(c.build('yurt')).toBe(false);
    c.build('corral');
    c.build('corral');
    expect(c.buildings()).toEqual(['yurt', 'corral']);
    expect(c.canFinish()).toBe(false);
    expect(c.isBuilt('yurt')).toBe(true);
    expect(c.isBuilt('muster')).toBe(false);
  });

  it('три постройки дают три отряда в финальной битве 2.4', () => {
    const c = new CampState();
    for (const b of BUILDINGS) c.build(b);
    const without = ownSquadKinds('2.4', base);
    const withCamp = ownSquadKinds('2.4', { ...base, buildings: c.buildings() });
    expect(withCamp.length - without.length).toBe(3);
    expect(withCamp.slice(without.length)).toEqual(['spear', 'batyr', 'archer']);
  });
});
