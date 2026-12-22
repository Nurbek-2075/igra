import type { AbilityName, SquadKind } from '../core/types';

const wrap = (inner: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const SQUAD_ICON: Record<SquadKind, string> = {
  // Лук со стрелой
  archer: wrap('<path d="M9 4 Q25 16 9 28"/><path d="M9 4 V28" stroke-width="1"/><path d="M5 16 H27"/><path d="M23 12 L27 16 L23 20"/>'),
  // Копьё с бунчуком
  spear: wrap('<path d="M16 30 V8"/><path d="M16 2 L19 8 H13 Z" fill="currentColor"/><path d="M16 10 Q11 13 12 18" stroke-width="1.4"/><path d="M16 10 Q21 13 20 18" stroke-width="1.4"/>'),
  // Изогнутая сабля
  batyr: wrap('<path d="M7 27 Q20 22 26 5"/><path d="M5 23 L11 29"/><path d="M7 27 L4 30"/>'),
};

export const ABILITY_ICON: Record<AbilityName, string> = {
  // Знамя (боевой клич)
  uran: wrap('<path d="M8 30 V3"/><path d="M8 4 H25 L21 9 L25 14 H8" fill="currentColor" fill-opacity="0.25"/>'),
  // Отход и удар
  feint: wrap('<path d="M26 10 H8"/><path d="M12 6 L8 10 L12 14"/><path d="M6 22 H24"/><path d="M20 18 L24 22 L20 26"/>'),
  // Домбыра
  kui: wrap('<ellipse cx="11" cy="22" rx="6" ry="7"/><path d="M15 17 L28 4"/><path d="M25 3 L29 7"/><circle cx="11" cy="22" r="1.4" fill="currentColor"/>'),
};
