# PROJECT_MEMORY — Участник 3 (сюжет, интерфейс, звук)

## Статус (22.12.2026)

- **Этап 0 (T0) — закрыт:** git привязан к `https://github.com/Nurbek-2075/igra.git`, ветка `story` создана от `origin/main` (`e9ab6ff`). `src/core/types.ts` побайтно совпадает с ТЗ §18. Настроены Vite + TypeScript + `three` + `vitest` (`@types/three` — только типы). В `vite.config.ts` импорт из `vitest/config`, в `src/main.ts` убран лишний каст `as SceneId`, дополнен `.gitignore`, добавлен `public/.gitkeep`.
- **Этапы 1–3 (И1–И9) — написаны локально на заглушках, ждут сборок С1–С3 с У1 и У2:**
  - И1: `src/story/flow.ts`, `src/story/progress.ts` (переходы между сценами, `Progress` в `localStorage`/`sessionStorage`, `?scene=`, клавиша `N`).
  - И2: `src/ui/theme.css`, `src/ui/menu.ts`, `src/ui/ornament.ts`, `src/ui/steppe.ts`, шрифты PT Serif / PT Sans в `src/ui/fonts/` (ParaType Free Font License).
  - И3: `src/ui/hud.ts`.
  - И4: `src/story/texts.ts`, `src/ui/hints.ts`, `src/ui/intro.ts`.
  - И5: `src/story/knowledge.ts`, `src/ui/knowledge.ts`.
  - И6: `src/audio/audio.ts`, `src/audio/sfx-logic.ts`, `src/audio/synth.ts`, `src/audio/SOURCES.md` (синтез Web Audio API, без внешних файлов).
  - И7: `src/story/camp.ts`, `src/ui/camp.ts`.
  - И8: `src/ui/finale.ts`.
  - И9: `src/audio/music.ts`, `src/audio/patterns.ts`.
- **Этап 4 (И10) — частично:** создан `ФАКТЫ.md` (сверка по 2 источникам); осталось прочитать тексты вслух в самой игре (носителю казахского) и сверить Козыбасы по учебнику.
- **Сборки С1–С3 и T5 — впереди:** на GitHub уже есть `origin/world` (У1) и `origin/battle` (У2), интеграция через `src/main.ts` и `WorldApi`/`BattleApi`.

## Договорённости и техдолг перед сборкой 1 (С1)

- **`src/core/events.ts`**: шина `on/emit`; тип выбирается вручную, т.к. в `types.ts` строка `sceneStart | victory | defeat` склеена в один вариант (`Extract` не сработает).
- **`src/core/loop.ts` и `src/core/save.ts`**: указаны в `CLAUDE.md`/`ТЗ.md`, но в текущей версии цикл находится в `src/main.ts`, а сохранение — в `src/story/progress.ts`. Согласовать с У1/У2 при стыковке.
- **Победа/поражение**: сюжет ловит `{type:'victory'|'defeat', scene}`. Для `1.2` при победе читает `battle.carts()` и сохраняет знания со статусом ≠ `lost`. Сцена `2.1` пока завершается напрямую через `flow.victory` без `emit('victory')`.
- **`main.ts`**: сейчас минимальная версия с `BattleStub`, `stubButtons: true`, заглушками `showBuilding`/`toScreen` и обработкой `Space` (пауза). При подключении `main.ts` и `orders.ts` У2 — убрать дублирующую обработку `Space`, сохранить подключение `Flow`, `Screens`, `sfx` (до `flow.boot()`), `music`, подписок на события и цикла `update`.
- **Мелкий долг в заглушке и HUD**: `BattleStub.useAbility()` не эмитит `ability`; `BattleStub` не учитывает `boost` (`retries`) при расчёте `alive`; `kui` в HUD пишет «Знание утрачено» до прохождения `1.2`.
- **Контракт**: предложить втроём обсудить `isPaused`/`selected`/`maxCooldown` в `BattleApi` (для `kui` сейчас взято 45 с), а также `maxHealth` для отрядов/повозок (`CART_MAX_HEALTH = 300`).
- **`retries` в `Progress`**: число поражений в текущей сцене (+20% здоровья в бою), обнуляется при переходе дальше.

## Как проверить

- `npm run build` — `tsc --noEmit && vite build` (без ошибок, `base: './'`).
- `npm test` — 7 тестовых файлов (`flow`, `camp`, `knowledge`, `hints`, `finale`, `audio`, `music`), 48 тестов.
- `npm run dev` — `?scene=1.2` открывает сцену 1.2 и показывает `Сахна 1.2`; `?scene=2.4` — 8 карточек; `N` — пропуск сцены; обновление страницы — та же сцена; новая вкладка — меню с «Жалғастыру».
