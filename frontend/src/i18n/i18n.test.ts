import { describe, expect, it } from 'vitest';
import { formatDate, formatNumber, messages, translate, translatePlural, type MessageKey } from './index';

describe('i18n catalogues', () => {
  it('he and en have identical key sets', () => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.he).sort());
  });

  it('has no empty values and the same {placeholders} in both languages', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(messages.he) as MessageKey[]) {
      expect(messages.he[key].trim(), `he ${key}`).not.toBe('');
      expect(messages.en[key].trim(), `en ${key}`).not.toBe('');
      expect(ph(messages.en[key]), key).toEqual(ph(messages.he[key]));
    }
  });

  it('every plural group has an _other form', () => {
    const keys = Object.keys(messages.he);
    for (const k of keys.filter((x) => /_(one|two)$/.test(x))) {
      expect(keys).toContain(k.replace(/_(one|two)$/, '_other'));
    }
  });
});

describe('translate and plural', () => {
  it('translates and interpolates', () => {
    expect(translate('en', 'nav.overview')).toBe('Overview');
    expect(translate('he', 'nav.overview')).toBe('סקירה');
  });

  it('is type-checked: unknown keys are compile errors', () => {
    // @ts-expect-error unknown key must not compile
    expect(translate('en', 'no.such.key')).toBeUndefined();
  });

  it('selects the Hebrew plural forms (one / two / other)', () => {
    expect(translatePlural('he', 'findings.count', 1)).toBe('ממצא 1');
    expect(translatePlural('he', 'findings.count', 2)).toBe('2 ממצאים');
    expect(translatePlural('he', 'findings.count', 3000)).toContain('ממצאים');
  });

  it('selects the English plural forms', () => {
    expect(translatePlural('en', 'findings.count', 1)).toBe('1 finding');
    expect(translatePlural('en', 'findings.count', 3)).toBe('3 findings');
  });
});

describe('Intl helpers honour the locale', () => {
  it('formats numbers with grouping per locale', () => {
    expect(formatNumber('en', 3000)).toBe('3,000');
    expect(formatNumber('he', 3000)).toMatch(/^3\D?000$/);
  });

  it('formats dates per locale', () => {
    const d = new Date(Date.UTC(2026, 10, 30, 12));
    expect(formatDate('en', d, { dateStyle: 'short', timeZone: 'UTC' })).toBe('30/11/2026');
    expect(formatDate('he', d, { dateStyle: 'short', timeZone: 'UTC' })).toMatch(/30\.11\.2026|30\.11\.26/);
  });
});
