import type { Building, Progress } from '../core/types';
import { BUILDINGS, BUILDING_SQUAD, CampState } from '../story/camp';
import { BUILDING_NAME, CAMP, SQUAD_NAME } from '../story/texts';
import { button, h, line } from './dom';
import { SQUAD_ICON } from './icons';
import { decoratePanel } from './ornament';
import './camp.css';

export interface CampOptions {
  progress: Progress;
  /** WorldApi.showBuilding от Участника 1; пока мира нет — заглушка. */
  showBuilding(building: Building): void;
  /** Все три постройки стоят и нажато «Дальше». */
  onDone(buildings: Building[]): void;
}

/** Экран ставки 2.1: три постройки → три отряда в финальной битве. */
export function createCamp(opts: CampOptions): HTMLElement {
  const state = new CampState();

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
    const btn = button(BUILDING_NAME[b], () => {
      if (!state.build(b)) return;
      opts.showBuilding(b);
      btn.replaceChildren(
        h('span', { class: 'kk', text: CAMP.built.kk }),
        h('span', { class: 'ru', text: CAMP.built.ru }),
      );
      btn.disabled = true;
      card.classList.add('built');
      refresh();
    });
    btn.classList.add('camp-build');
    const icon = h('span', { class: 'camp-icon' });
    icon.innerHTML = SQUAD_ICON[squad];
    const card = h(
      'div',
      { class: 'camp-card', 'data-building': b },
      btn,
      h('div', { class: 'camp-gives' }, line(CAMP.gives, 'div'), h('div', { class: 'camp-squad' }, icon, line(SQUAD_NAME[squad], 'div'))),
    );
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
