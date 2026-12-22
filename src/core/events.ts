import type { GameEvent } from './types';

type Kind = GameEvent['type'];
/** Событие по его типу. В договоре sceneStart | victory | defeat — один вариант, поэтому не Extract. */
type Of<K extends Kind> = GameEvent extends infer E ? (E extends { type: infer T } ? (K extends T ? E : never) : never) : never;
type Handler<K extends Kind> = (event: Of<K>) => void;
type AnyHandler = (event: GameEvent) => void;

const handlers = new Map<Kind, Set<AnyHandler>>();

/** Подписка на событие. Возвращает функцию отписки. */
export function on<K extends Kind>(type: K, fn: Handler<K>): () => void {
  let set = handlers.get(type);
  if (!set) handlers.set(type, (set = new Set()));
  set.add(fn as unknown as AnyHandler);
  return () => set!.delete(fn as unknown as AnyHandler);
}

export function emit(event: GameEvent): void {
  const set = handlers.get(event.type);
  if (!set) return;
  for (const fn of [...set]) {
    try {
      fn(event);
    } catch (err) {
      console.error('[events]', event.type, err);
    }
  }
}
