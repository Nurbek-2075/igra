import type { AbilityName, Knowledge, SquadKind } from '../core/types';

function assetUrl(rel: string): string {
  const raw = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const base = raw.endsWith('/') ? raw : `${raw}/`;
  return `${base}${rel.replace(/^\/+/, '')}`;
}

export const SQUAD_ART: Record<SquadKind, string> = {
  archer: assetUrl('images/icons/squad-archer.jpg'),
  spear: assetUrl('images/icons/squad-spear.jpg'),
  batyr: assetUrl('images/icons/squad-batyr.jpg'),
};

export const ABILITY_ART: Record<AbilityName, string> = {
  uran: assetUrl('images/icons/ability-uran.jpg'),
  feint: assetUrl('images/icons/ability-feint.jpg'),
  kui: assetUrl('images/icons/ability-kui.jpg'),
};

export const MASTER_ART: Record<Knowledge, string> = {
  kui: assetUrl('images/icons/master-kui.jpg'),
  shezhire: assetUrl('images/icons/master-shezhire.jpg'),
  craft: assetUrl('images/icons/master-craft.jpg'),
};

export const KHAN_ART: Record<'kerey' | 'zhanibek', string> = {
  kerey: assetUrl('images/icons/khan-kerey.jpg'),
  zhanibek: assetUrl('images/icons/khan-zhanibek.jpg'),
};

export const MENU_BG_URL = assetUrl('images/menu-bg.jpg');
export const MENU_VIDEO_URL: string | null = assetUrl('video/menu-bg.mp4');
