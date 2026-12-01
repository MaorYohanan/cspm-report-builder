import { create } from 'zustand';

/** The three themes. Renamed 2026-11-30 from studio / calm / command. */
export type ThemeName = 'light' | 'soft' | 'dark';
/** Old theme ids. Still ACCEPTED everywhere a theme is read (storage, URLs, test code, scripts) and normalised to a ThemeName. */
export type LegacyThemeId = 'studio' | 'calm' | 'command';
export type ThemePref = ThemeName | 'auto' | LegacyThemeId;
export type Density = 'comfortable' | 'compact';
export type Lang = 'he' | 'en';

export interface Prefs {
  theme: ThemePref;
  density: Density;
  lang: Lang;
}

/** What the UI offers (menus, galleries). Legacy ids are deliberately not listed. */
export const THEME_PREFS: readonly (ThemeName | 'auto')[] = ['light', 'soft', 'dark', 'auto'];
export const LEGACY_THEME_ALIASES: Readonly<Record<LegacyThemeId, ThemeName>> = { studio: 'light', calm: 'soft', command: 'dark' };
export const DENSITIES: readonly Density[] = ['comfortable', 'compact'];
export const LANGS: readonly Lang[] = ['he', 'en'];

export const KEYS = {
  theme: 'cspm2_theme',
  density: 'cspm2_density',
  lang: 'cspm2_lang',
} as const;

/** Legacy (static/js) keys, read once for migration and never deleted (the legacy UI runs side by side until cutover). */
export const LEGACY_KEYS = { theme: 'cspm_theme', lang: 'ui-lang' } as const;

/**
 * Every localStorage key the legacy app writes (source file in the comment). Typed registry only: this module offers
 * read-compatible helpers below; wiring them into features is a later task. Values are the legacy formats.
 */
export const LEGACY_STORAGE_KEYS = {
  /** ui.js: 'light' | 'dark'. */
  theme: 'cspm_theme',
  /** i18n.js: 'he' | 'en'. */
  lang: 'ui-lang',
  /** products.js: 'grid' | 'list' (default grid). */
  productsViewMode: 'products-view-mode',
  /** export.js AUTOSAVE_KEY: JSON of the whole report state (quota errors are possible: images). */
  reportAutosave: 'cspm_report_autosave',
  /** export.js DEFAULTS_KEY: JSON { 'report-client', 'report-cloud', ..., 'report-env-stage': 'prod,dev' }. */
  reportDefaults: 'cspm_report_defaults',
  /** export.js: the AI model id chosen in the picker (string; '' = server default). */
  aiModel: 'cspm.aiModel',
  /** export.js: report language of the PDF, 'he' | 'en' (default he). */
  exportPdfLang: 'export-pdf-lang',
  /** export.js: 'true' | 'false'; absent = true. */
  exportGolden5: 'export-golden5-enabled',
  /** export.js: 'true' | 'false'; absent = false. */
  exportSeveritySort: 'export-severity-sort-enabled',
  /** wizi.js: JSON array of saved Wiz query presets. */
  wiziPresets: 'cspm_wizi_presets',
  /** ui.js: 'true' | 'false' (sidebar collapsed). */
  sidebarCollapsed: 'cspm_sidebar_collapsed',
} as const;
export type LegacyStorageKey = keyof typeof LEGACY_STORAGE_KEYS;

const FALLBACK_THEME: ThemeName = 'light';
export const DEFAULT_PREFS: Prefs = { theme: FALLBACK_THEME, density: 'comfortable', lang: 'he' };

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

function safeGet(storage: Pick<Storage, 'getItem'>, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: StorageLike, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode / quota): preferences stay in memory only */
  }
}

/** Normalise any accepted theme value (current or legacy id, or 'auto') to the current vocabulary. Unknown values -> null. */
export function normalizeThemePref(value: unknown): ThemeName | 'auto' | null {
  if (typeof value !== 'string') return null;
  if (value === 'auto' || value === 'light' || value === 'soft' || value === 'dark') return value;
  return (LEGACY_THEME_ALIASES as Record<string, ThemeName | undefined>)[value] ?? null;
}

/** Map a legacy (static/js) cspm_theme value to a theme id (light -> light, dark -> dark). */
export function migrateLegacyTheme(legacy: string | null): ThemeName | null {
  if (legacy === 'dark') return 'dark';
  if (legacy === 'light') return 'light';
  return null;
}

/** Read preferences, migrating legacy keys when no new key exists yet. Persists what it migrated. */
export function readPrefs(storage: StorageLike): Prefs {
  const prefs: Prefs = { ...DEFAULT_PREFS };

  const stored = safeGet(storage, KEYS.theme);
  const theme = normalizeThemePref(stored);
  if (theme) {
    prefs.theme = theme;
    if (theme !== stored) safeSet(storage, KEYS.theme, theme); // an old id (studio / calm / command) is rewritten once
  } else {
    const migrated = migrateLegacyTheme(safeGet(storage, LEGACY_KEYS.theme));
    if (migrated) {
      prefs.theme = migrated;
      safeSet(storage, KEYS.theme, migrated);
    }
  }

  const lang = safeGet(storage, KEYS.lang);
  if (isOneOf(LANGS, lang)) {
    prefs.lang = lang;
  } else {
    const legacy = safeGet(storage, LEGACY_KEYS.lang);
    if (isOneOf(LANGS, legacy)) {
      prefs.lang = legacy;
      safeSet(storage, KEYS.lang, legacy);
    }
  }

  const density = safeGet(storage, KEYS.density);
  if (isOneOf(DENSITIES, density)) prefs.density = density;

  return prefs;
}

/** auto follows the OS: dark -> dark, light -> light. Legacy ids are mapped (studio -> light, calm -> soft, command -> dark). */
export function resolveTheme(pref: ThemePref, prefersDark: boolean): ThemeName {
  const p = normalizeThemePref(pref) ?? FALLBACK_THEME;
  if (p === 'auto') return prefersDark ? 'dark' : 'light';
  return p;
}

/* ------------------------------------------------------------------ legacy key read helpers (read-only, never throw) */
const readLegacy = (storage: Pick<Storage, 'getItem'>, key: LegacyStorageKey): string | null => safeGet(storage, LEGACY_STORAGE_KEYS[key]);

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

const parseBool = (raw: string | null, fallback: boolean): boolean => (raw === 'true' ? true : raw === 'false' ? false : fallback);

export interface LegacyPrefs {
  productsViewMode: 'grid' | 'list';
  /** Raw model id; '' = server default. */
  aiModel: string;
  exportPdfLang: Lang;
  /** Absent in storage = on (legacy default). */
  exportGolden5: boolean;
  /** Absent in storage = off (legacy default). */
  exportSeveritySort: boolean;
  sidebarCollapsed: boolean;
  /** Parsed JSON of the autosave / defaults / presets keys; null when absent or unparseable. */
  reportAutosave: Record<string, unknown> | null;
  reportDefaults: Record<string, unknown> | null;
  wiziPresets: unknown[];
}

const asRecord = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Read every legacy key once (a one-time migration read; nothing is written or deleted). Invalid values fall back to the legacy defaults. */
export function readLegacyPrefs(storage: Pick<Storage, 'getItem'>): LegacyPrefs {
  const view = readLegacy(storage, 'productsViewMode');
  const lang = readLegacy(storage, 'exportPdfLang');
  const presets = parseJson(readLegacy(storage, 'wiziPresets'));
  return {
    productsViewMode: view === 'list' ? 'list' : 'grid',
    aiModel: readLegacy(storage, 'aiModel') ?? '',
    exportPdfLang: isOneOf(LANGS, lang) ? lang : 'he',
    exportGolden5: parseBool(readLegacy(storage, 'exportGolden5'), true),
    exportSeveritySort: parseBool(readLegacy(storage, 'exportSeveritySort'), false),
    sidebarCollapsed: parseBool(readLegacy(storage, 'sidebarCollapsed'), false),
    reportAutosave: asRecord(parseJson(readLegacy(storage, 'reportAutosave'))),
    reportDefaults: asRecord(parseJson(readLegacy(storage, 'reportDefaults'))),
    wiziPresets: Array.isArray(presets) ? presets : [],
  };
}

export function dirFor(lang: Lang): 'rtl' | 'ltr' {
  return lang === 'he' ? 'rtl' : 'ltr';
}

/** Sets <html data-theme data-density lang dir>. Called before the first render (no flash, no inline script). */
export function applyToDocument(prefs: Prefs, prefersDark: boolean, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = resolveTheme(prefs.theme, prefersDark);
  root.dataset.density = prefs.density;
  root.lang = prefs.lang;
  root.dir = dirFor(prefs.lang);
}

interface PrefsState extends Prefs {
  setTheme: (t: ThemePref) => void;
  setDensity: (d: Density) => void;
  setLang: (l: Lang) => void;
}

const browserStorage = (): StorageLike => (typeof localStorage === 'undefined' ? { getItem: () => null, setItem: () => undefined } : localStorage);
const osPrefersDark = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export const usePrefs = create<PrefsState>((set) => ({
  ...readPrefs(browserStorage()),
  setTheme: (value) => {
    const theme = normalizeThemePref(value) ?? FALLBACK_THEME;
    safeSet(browserStorage(), KEYS.theme, theme);
    set({ theme });
  },
  setDensity: (density) => {
    safeSet(browserStorage(), KEYS.density, density);
    set({ density });
  },
  setLang: (lang) => {
    safeSet(browserStorage(), KEYS.lang, lang);
    set({ lang });
  },
}));

/**
 * Apply preferences to <html> immediately and keep it in sync (store changes + OS colour scheme for "auto").
 * Call from main.tsx BEFORE the first render. Returns an unsubscribe function.
 */
export function initPrefs(): () => void {
  const apply = () => {
    const { theme, density, lang } = usePrefs.getState();
    applyToDocument({ theme, density, lang }, osPrefersDark());
  };
  apply();
  const unsub = usePrefs.subscribe(apply);
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  mq?.addEventListener('change', apply);
  return () => {
    unsub();
    mq?.removeEventListener('change', apply);
  };
}
