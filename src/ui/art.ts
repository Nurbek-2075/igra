import type { AbilityName, Knowledge, SquadKind } from '../core/types';

function assetUrl(rel: string): string {
  const raw = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const base = raw.endsWith('/') ? raw : `${raw}/`;
  return `${base}${rel.replace(/^\/+/, '')}`;
}

export const SQUAD_ART: Record<SquadKind, string> = {
  archer: assetUrl('images/icons/squad-archer.svg'),
  spear: assetUrl('images/icons/squad-spear.svg'),
  batyr: assetUrl('images/icons/squad-batyr.svg'),
};

export const ABILITY_ART: Record<AbilityName, string> = {
  uran: assetUrl('images/icons/ability-uran.jpg'),
  feint: assetUrl('images/icons/ability-feint.svg'),
  kui: assetUrl('images/icons/ability-kui.svg'),
};

export const MASTER_ART: Record<Knowledge, string> = {
  kui: assetUrl('images/icons/master-kui.jpg'),
  shezhire: assetUrl('images/icons/master-shezhire.svg'),
  craft: assetUrl('images/icons/master-craft.svg'),
};
