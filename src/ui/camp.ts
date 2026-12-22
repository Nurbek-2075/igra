import type { Building, Progress } from '../core/types';
import { BUILDINGS, BUILDING_SQUAD, CampState } from '../story/camp';
import { BUILDING_NAME, CAMP, SQUAD_DESC, SQUAD_NAME } from '../story/texts';
import { button, h, line } from './dom';
import { t } from './i18n';
import { SQUAD_ICON } from './icons';
import { decoratePanel } from './ornament';
import './camp.css';

export interface CampOptions {
  progress: Progress;
  /** Уже построенные объекты (например, при смене языка на лету). */
  initialBuildings?: readonly Building[];
  /** WorldApi.showBuilding от Участника 1; пока мира нет — заглушка. */
  showBuilding(building: Building): void;
  /** Все три постройки стоят и нажато «Дальше». */
  onDone(buildings: Building[]): void;
  /** Обновление списка построенного при каждом клике. */
  onChange?(buildings: Building[]): void;
}

/** Экран ставки 2.1: три постройки → три отряда в финальной битве. */
export function createCamp(opts: CampOptions): HTMLElement {
  const state = new CampState();
  for (const b of opts.initialBuildings ?? []) state.build(b);

  const done = button(CAMP.done, () => {
    if (state.canFinish()) opts.onDone(state.buildings());
  });
  done.classList.add('camp-done');
  const need = line(CAMP.needAll, 'div');
  need.classList.add('camp-need');

  const refresh = () => {
    const ok = state.canFinish();
    done.disabled = !ok;
    need.hidden = ok;
  };

  const cards = BUILDINGS.map((b) => {
    const squad = BUILDING_SQUAD[b];
    const markBuilt = (btn: HTMLButtonElement, card: HTMLElement) => {
      btn.replaceChildren(h('span', { class: 'kk', text: t(CAMP.built) }));
      btn.disabled = true;
      card.classList.add('built');
    };
    const btn = button(BUILDING_NAME[b], () => {
      if (!state.build(b)) return;
      opts.showBuilding(b);
      opts.onChange?.(state.buildings());
      markBuilt(btn, card);
      refresh();
    });
    btn.classList.add('camp-build');
    const icon = h('span', { class: 'camp-icon' });
    icon.innerHTML = SQUAD_ICON[squad];
    const card = h(
      'div',
      { class: 'camp-card', 'data-building': b, title: `${t(SQUAD_NAME[squad])} — ${t(SQUAD_DESC[squad])}` },
      btn,
      h('div', { class: 'camp-gives' }, line(CAMP.gives, 'div'), h('div', { class: 'camp-squad' }, icon, line(SQUAD_NAME[squad], 'div'))),
    );
    if (state.buildings().includes(b)) markBuilt(btn, card);
    return card;
  });

  const panel = decoratePanel(
    h(
      'div',
      { class: 'camp-panel' },
      h('div', { class: 'camp-title' }, line(CAMP.title, 'div')),
      h('div', { class: 'camp-hint' }, line(CAMP.hint, 'div')),
      h('hr', { class: 'gold-rule' }),
      h('div', { class: 'camp-cards' }, ...cards),
      h('div', { class: 'camp-footer' }, need, done),
    ),
  );
  refresh();
  return h('div', { class: 'camp' }, panel);
}
