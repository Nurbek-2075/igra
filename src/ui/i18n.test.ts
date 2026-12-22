import { describe, expect, it, vi } from 'vitest';
import * as TEXTS from '../story/texts';
import { _setLangStoreForTest, getLang, onLangChange, setLang, t } from './i18n';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

function assertNoEmptyLines(obj: unknown, path: string): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, i) => assertNoEmptyLines(item, `${path}[${i}]`));
    return;
  }
  const rec = obj as Record<string, unknown>;
  if (typeof rec.kk === 'string' && typeof rec.ru === 'string' && Object.keys(rec).length === 2) {
    expect(rec.kk.trim().length, `${path}.kk не должен быть пустым`).toBeGreaterThan(0);
    expect(rec.ru.trim().length, `${path}.ru не должен быть пустым`).toBeGreaterThan(0);
    return;
  }
  for (const [k, v] of Object.entries(rec)) {
    assertNoEmptyLines(v, `${path}.${k}`);
  }
}

describe('i18n: чистые языковые режимы kk / ru', () => {
  it('переключает язык, сохраняет в store и уведомляет подписчиков', () => {
    const store = memoryStore();
    _setLangStoreForTest(store, 'kk');
    const listener = vi.fn();
    const off = onLangChange(listener);

    expect(getLang()).toBe('kk');
    expect(t({ kk: 'Қазақша', ru: 'Русский' })).toBe('Қазақша');

    setLang('ru');
    expect(getLang()).toBe('ru');
    expect(store.getItem('kh1465.lang')).toBe('ru');
    expect(t({ kk: 'Қазақша', ru: 'Русский' })).toBe('Русский');
    expect(listener).toHaveBeenCalledWith('ru');

    setLang('ru');
    expect(listener).toHaveBeenCalledTimes(1);

    off();
    setLang('kk');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getItem('kh1465.lang')).toBe('kk');
  });

  it('содержит непустые переводы kk и ru для всех строк в texts.ts', () => {
    assertNoEmptyLines(TEXTS, 'TEXTS');
    expect(TEXTS.CREDITS.linesByLang.kk.length).toBe(TEXTS.CREDITS.linesByLang.ru.length);
  });

  it('содержит короткие названия приёмов на русском', () => {
    expect(TEXTS.ABILITY_NAME.uran.ru).toBe('Уран');
    expect(TEXTS.ABILITY_NAME.kui.ru).toBe('Кюй');
    expect(TEXTS.ABILITY_DESC.uran.ru).toContain('+25%');
  });
});
