import { describe, expect, it } from 'vitest';
import { applyToDocument, DEFAULT_PREFS, dirFor, KEYS, LEGACY_KEYS, LEGACY_THEME_ALIASES, migrateLegacyTheme, normalizeThemePref, readPrefs, resolveTheme, THEME_PREFS, usePrefs } from './prefs';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? (data[k] as string) : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('prefs migration', () => {
  it('defaults to light / comfortable / he', () => {
    expect(readPrefs(memoryStorage())).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS.theme).toBe('light');
  });

  it('maps legacy cspm_theme dark -> dark and light -> light', () => {
    expect(migrateLegacyTheme('dark')).toBe('dark');
    expect(migrateLegacyTheme('light')).toBe('light');
    expect(migrateLegacyTheme('weird')).toBeNull();
    const s = memoryStorage({ [LEGACY_KEYS.theme]: 'dark' });
    expect(readPrefs(s).theme).toBe('dark');
    expect(s.data[KEYS.theme]).toBe('dark'); // persisted under the new key
    expect(s.data[LEGACY_KEYS.theme]).toBe('dark'); // legacy key left intact (side-by-side period)
  });

  it('migrates legacy ui-lang', () => {
    const s = memoryStorage({ [LEGACY_KEYS.lang]: 'en' });
    expect(readPrefs(s).lang).toBe('en');
    expect(s.data[KEYS.lang]).toBe('en');
  });

  it('new keys win over legacy keys, and invalid values fall back', () => {
    const s = memoryStorage({ [KEYS.theme]: 'soft', [LEGACY_KEYS.theme]: 'dark', [KEYS.lang]: 'zz', [KEYS.density]: 'compact' });
    expect(readPrefs(s)).toEqual({ theme: 'soft', density: 'compact', lang: 'he' });
  });

  it('offers exactly light / soft / dark / auto', () => {
    expect([...THEME_PREFS]).toEqual(['light', 'soft', 'dark', 'auto']);
  });

  it('accepts the old theme ids (studio / calm / command) from storage and normalises them', () => {
    expect(LEGACY_THEME_ALIASES).toEqual({ studio: 'light', calm: 'soft', command: 'dark' });
    for (const [old, now] of Object.entries(LEGACY_THEME_ALIASES)) {
      expect(normalizeThemePref(old)).toBe(now);
      const s = memoryStorage({ [KEYS.theme]: old });
      expect(readPrefs(s).theme).toBe(now);
      expect(s.data[KEYS.theme]).toBe(now); // rewritten once under the new id
    }
    expect(normalizeThemePref('auto')).toBe('auto');
    expect(normalizeThemePref('neon')).toBeNull();
    expect(normalizeThemePref(undefined)).toBeNull();
    // an unknown stored value falls back to the legacy key, then to the default
    expect(readPrefs(memoryStorage({ [KEYS.theme]: 'neon' })).theme).toBe('light');
  });

  it('setTheme and direct setState accept old ids too', () => {
    usePrefs.getState().setTheme('command');
    expect(usePrefs.getState().theme).toBe('dark');
    expect(localStorage.getItem(KEYS.theme)).toBe('dark');
    usePrefs.setState({ theme: 'calm' }); // legacy test code writes the store directly
    const el = document.createElement('html');
    applyToDocument(usePrefs.getState(), false, el);
    expect(el.dataset.theme).toBe('soft');
    usePrefs.setState({ theme: 'light' });
  });

  it('survives a throwing storage', () => {
    const bad = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readPrefs(bad)).toEqual(DEFAULT_PREFS);
  });
});

describe('theme resolution and document attributes', () => {
  it('auto follows the OS', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('soft', true)).toBe('soft');
    expect(resolveTheme('calm', true)).toBe('soft'); // legacy id
  });

  it('sets data-theme, data-density, lang and dir', () => {
    const el = document.createElement('html');
    applyToDocument({ theme: 'auto', density: 'compact', lang: 'en' }, true, el);
    expect(el.dataset.theme).toBe('dark');
    expect(el.dataset.density).toBe('compact');
    expect(el.lang).toBe('en');
    expect(el.dir).toBe('ltr');
    applyToDocument({ theme: 'light', density: 'comfortable', lang: 'he' }, false, el);
    expect(el.dir).toBe(dirFor('he'));
    expect(el.dir).toBe('rtl');
  });
});
