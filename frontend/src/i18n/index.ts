import { useMemo } from 'react';
import { usePrefs, type Lang } from '../lib/prefs';
import heCore from './he.json';
import enCore from './en.json';
// Kit components own their internal strings in per-area catalogues so parallel work never edits the same file.
import heKitForms from './kit-forms.he.json';
import enKitForms from './kit-forms.en.json';
import heKitOverlays from './kit-overlays.he.json';
import enKitOverlays from './kit-overlays.en.json';
import heKitData from './kit-data.he.json';
import enKitData from './kit-data.en.json';
import heKitLayout from './kit-layout.he.json';
import enKitLayout from './kit-layout.en.json';
// Screen catalogues (Phase 2): shared strings are owned by the screens infrastructure; every other catalogue belongs to ONE
// engineering group, so parallel screen work never edits the same JSON file. Key convention: scr.<screenId>.<name>.
import heScrShared from './screens-shared.he.json';
import enScrShared from './screens-shared.en.json';
import heScrReportCore from './screens-report-core.he.json';
import enScrReportCore from './screens-report-core.en.json';
import heScrImportExport from './screens-import-export.he.json';
import enScrImportExport from './screens-import-export.en.json';
import heScrProducts from './screens-products.he.json';
import enScrProducts from './screens-products.en.json';
import heScrGovernanceAdmin from './screens-governance-admin.he.json';
import enScrGovernanceAdmin from './screens-governance-admin.en.json';
import heScrPhase4Gov from './screens-phase4-gov.he.json';
import enScrPhase4Gov from './screens-phase4-gov.en.json';
// Report workspace live wiring (Phase 5): one catalogue pair per package so parallel work never edits the same JSON file. Key convention: scr.<screenId>.<name>.
import heScrReportLiveA from './screens-report-live-a.he.json';
import enScrReportLiveA from './screens-report-live-a.en.json';
import heScrReportLiveB from './screens-report-live-b.he.json';
import enScrReportLiveB from './screens-report-live-b.en.json';
import heScrReportLiveC from './screens-report-live-c.he.json';
import enScrReportLiveC from './screens-report-live-c.en.json';
import heScrReportLiveD from './screens-report-live-d.he.json';
import enScrReportLiveD from './screens-report-live-d.en.json';
import heScrReportLiveE from './screens-report-live-e.he.json';
import enScrReportLiveE from './screens-report-live-e.en.json';
import heScrReportLiveF from './screens-report-live-f.he.json';
import enScrReportLiveF from './screens-report-live-f.en.json';
// Phase 6 (Wiz import): ONE empty catalogue pair per work package (key prefix `scr.report-wiz-<letter>.`); a package owns its own pair, no key may exist in two files.
import heScrReportWizA from './screens-report-wiz-a.he.json';
import enScrReportWizA from './screens-report-wiz-a.en.json';
import heScrReportWizB from './screens-report-wiz-b.he.json';
import enScrReportWizB from './screens-report-wiz-b.en.json';
import heScrReportWizC from './screens-report-wiz-c.he.json';
import enScrReportWizC from './screens-report-wiz-c.en.json';
import heScrReportWizD from './screens-report-wiz-d.he.json';
import enScrReportWizD from './screens-report-wiz-d.en.json';
import heScrReportWizE from './screens-report-wiz-e.he.json';
import enScrReportWizE from './screens-report-wiz-e.en.json';
// Phase 7 (Review and Export live): errors of the server exports (`exportErrorKey`, data/exports.ts). Key prefix `scr.report-live-p7.`; more keys are added by the Phase 7 packages.
import heScrReportLiveP7 from './screens-report-live-p7.he.json';
import enScrReportLiveP7 from './screens-report-live-p7.en.json';
// Phase 7 packages: one catalogue each (no shared-file edits while packages run in parallel). Prefix `scr.report-live-p7.<area>.`
import heScrReportLiveP7Review from './screens-report-live-p7-review.he.json';
import enScrReportLiveP7Review from './screens-report-live-p7-review.en.json';
import heScrReportLiveP7Baseline from './screens-report-live-p7-baseline.he.json';
import enScrReportLiveP7Baseline from './screens-report-live-p7-baseline.en.json';
import heScrReportLiveP7Export from './screens-report-live-p7-export.he.json';
import enScrReportLiveP7Export from './screens-report-live-p7-export.en.json';
import heScrReportLiveP7VersionPdf from './screens-report-live-p7-versionpdf.he.json';
import enScrReportLiveP7VersionPdf from './screens-report-live-p7-versionpdf.en.json';
// Navigation structure (section tabs, related links, not-found, demo tools): owned by the navigation work, see .plan/ui-upgrade/navigation-map.md.
import heScrNav from './screens-nav.he.json';
import enScrNav from './screens-nav.en.json';
// Local password sign-in: the admin "temporary password" dialog, the profile menu "change password" dialog, the user-row badges. Prefix `scr.password.`
import heScrPassword from './screens-password.he.json';
import enScrPassword from './screens-password.en.json';

const he = { ...heCore, ...heKitForms, ...heKitOverlays, ...heKitData, ...heKitLayout, ...heScrShared, ...heScrReportCore, ...heScrImportExport, ...heScrProducts, ...heScrGovernanceAdmin, ...heScrPhase4Gov, ...heScrReportLiveA, ...heScrReportLiveB, ...heScrReportLiveC, ...heScrReportLiveD, ...heScrReportLiveE, ...heScrReportLiveF, ...heScrReportWizA, ...heScrReportWizB, ...heScrReportWizC, ...heScrReportWizD, ...heScrReportWizE, ...heScrReportLiveP7, ...heScrReportLiveP7Review, ...heScrReportLiveP7Baseline, ...heScrReportLiveP7Export, ...heScrReportLiveP7VersionPdf, ...heScrNav, ...heScrPassword };
const en = { ...enCore, ...enKitForms, ...enKitOverlays, ...enKitData, ...enKitLayout, ...enScrShared, ...enScrReportCore, ...enScrImportExport, ...enScrProducts, ...enScrGovernanceAdmin, ...enScrPhase4Gov, ...enScrReportLiveA, ...enScrReportLiveB, ...enScrReportLiveC, ...enScrReportLiveD, ...enScrReportLiveE, ...enScrReportLiveF, ...enScrReportWizA, ...enScrReportWizB, ...enScrReportWizC, ...enScrReportWizD, ...enScrReportWizE, ...enScrReportLiveP7, ...enScrReportLiveP7Review, ...enScrReportLiveP7Baseline, ...enScrReportLiveP7Export, ...enScrReportLiveP7VersionPdf, ...enScrNav, ...enScrPassword };

/*
 * Typed custom i18n (~70 lines) instead of react-i18next. Reasons: he.json is the key source, so `t('typo')` is a
 * compile error with autocompletion, plurals use Intl.PluralRules (no ICU plugin), and there is no runtime
 * dependency to bundle. Revisit if we ever need lazy-loaded namespaces or message extraction tooling.
 */
export type MessageKey = keyof typeof he;
type PluralBase<K extends string> = K extends `${infer B}_other` ? B : never;
export type PluralKey = PluralBase<MessageKey>;
export type Params = Record<string, string | number>;

// Compile-time guards: en must contain every he key and nothing else.
type MissingInEn = Exclude<MessageKey, keyof typeof en>;
type ExtraInEn = Exclude<keyof typeof en, MessageKey>;
const _noMissing: MissingInEn extends never ? true : false = true;
const _noExtra: ExtraInEn extends never ? true : false = true;
void _noMissing;
void _noExtra;

export const messages: Record<Lang, Record<MessageKey, string>> = { he, en };

export const LOCALES: Record<Lang, string> = { he: 'he-IL', en: 'en-GB' };

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  return interpolate(messages[lang][key], params);
}

/** Plural lookup: `base_one` / `base_two` / `base_other` chosen by Intl.PluralRules; `{count}` is interpolated. */
export function translatePlural(lang: Lang, base: PluralKey, count: number, params?: Params): string {
  const category = new Intl.PluralRules(LOCALES[lang]).select(count);
  const table = messages[lang] as Record<string, string>;
  const template = table[`${base}_${category}`] ?? table[`${base}_other`] ?? base;
  return interpolate(template, { count: formatNumber(lang, count), ...params });
}

export function formatNumber(lang: Lang, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(LOCALES[lang], options).format(value);
}

export function formatDate(lang: Lang, value: Date | number | string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const d = new Date(value);
  // An empty or unparsable value (an exception of a live report carries no date) is shown as written, never thrown: a render error blanks the whole screen.
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  return new Intl.DateTimeFormat(LOCALES[lang], options).format(d);
}

export function formatRelative(lang: Lang, value: number, unit: Intl.RelativeTimeFormatUnit): string {
  return new Intl.RelativeTimeFormat(LOCALES[lang], { numeric: 'auto' }).format(value, unit);
}

export function useI18n() {
  const lang = usePrefs((s) => s.lang);
  return useMemo(
    () => ({
      lang,
      dir: lang === 'he' ? ('rtl' as const) : ('ltr' as const),
      t: (key: MessageKey, params?: Params) => translate(lang, key, params),
      tp: (base: PluralKey, count: number, params?: Params) => translatePlural(lang, base, count, params),
      n: (value: number, options?: Intl.NumberFormatOptions) => formatNumber(lang, value, options),
      date: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => formatDate(lang, value, options),
      rel: (value: number, unit: Intl.RelativeTimeFormatUnit) => formatRelative(lang, value, unit),
    }),
    [lang],
  );
}
