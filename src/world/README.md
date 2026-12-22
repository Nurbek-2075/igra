# Мир: как пользоваться

```ts
import { createWorld } from './world/world';
const world = createWorld(canvas); // реализует WorldApi из src/core/types.ts
await world.ready;                 // модели загружены; до этого войско видно столбиками
```

Раз в кадр: `world.sync(battle.squads(), battle.carts())`, затем `world.update(dt)`. `update` сам рисует картинку, второй раз вызывать `render` не нужно.

## Участнику 2

Как заменить временное поле на мир (проверено с вашей веткой `battle`):

```ts
app.innerHTML = '<canvas style="position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none"></canvas>'
const canvas = app.querySelector('canvas')!
const world = createWorld(canvas)
const controls = bindControls(canvas, battle, world)
onGameEvent(e => world.handleEvent(e))
// в кадре:
battle.update(dt)
controls.update(dt)
world.sync(battle.squads(), battle.carts())
world.update(dt)
```

- Метры и оси: поле от −200 до 200 по x и z, центр открыт до 145 м. Ставка на западе вокруг (−112, −58), река за x = 180.
- `facing` и `yaw`: 0 смотрит на +z, растёт к +x. Вперёд = `(sin(facing), cos(facing))`. Камера с `yaw` 0 стоит на юге и смотрит на север.
- `setCamera` ограничивает расстояние 14–170 м. Текущий вид лежит в `world.view`, начальный вид сцены в `START_VIEW` (`cameraPaths.ts`).
- Пока `world.flying === true`, камерой управляет пролёт.
- Круг под отрядом рисуйте в `world.squadCentre(id) ?? unit`: соседние строи раздвинуты на картинке, чтобы не сливались.
- Повтор боя: просто пришлите отряды с новыми местами и `alive: 20`, фигуры встанут заново.
- Отряд с `mode: 'dead'` или исчезнувший с `alive: 0` падает, лежит 4 секунды и пропадает.
- События: `onGameEvent((e) => world.handleEvent(e))`. Событие `charge` слегка трясёт камеру.
- Дорога каравана идёт вдоль z ≈ 0, повозка едет от x = −165 до 165.

## Участнику 3

- `await world.flyCamera('2.3')` готовит сцену и ведёт камеру. Вызывайте для каждой сцены: он же ставит народ и ханов на холм в 2.3 и учеников в 2.5. Клик, пробел, Enter и Escape пропускают пролёт.
- `setMood(1 | 2)` вызывайте до `flyCamera`.
- `world.setMasters(progress.saved)` перед `flyCamera('2.5')`: место потерянного мастера останется пустым.
- `showBuilding` можно звать повторно. `world.setBuildings(progress.buildings)` приводит ставку к сохранению: лишнее убирает, нужное ставит. Вызывайте в начале сцены, тогда «Сыграть ещё» начинается с пустой ставки.
- `world.holdFlight(true)` держит камеру в начале пролёта, пока открыто вступление, `holdFlight(false)` отпускает её. `world.skipFlight()` заканчивает пролёт сразу, например при повторе боя.
- `toScreen` возвращает пиксели окна: подходит для значков над повозками.
- Текст для экрана авторов лежит в `public/models/LICENSE.txt`.

## Замер скорости и Safari

`npm run dev`, затем `/tools/speed.html`. Идёт бой 300 воинов в 1920×1080, через 20 секунд на экране крупно стоит число кадров/с и ошибки, если были. Норма по ТЗ: не меньше 50 на Mac M4. Проверьте в Chrome и в Safari, снимок экрана пришлите Участнику 1.

## Проверка без боя

`npm run dev`, затем `/tools/world.html?act=1` или `?act=2`. Пролёт сцены: `?act=2&fly=2.3`. Число отрядов: `&squads=15`. Камера: стрелки, Q, E, колесо.
