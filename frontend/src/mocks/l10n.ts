import type { Lang } from '../lib/prefs';

/** Text that exists in both UI languages (chrome-like fixture text: notifications, shortcuts, labels). */
export interface L10n {
  he: string;
  en: string;
}

export const loc = (text: L10n, lang: Lang): string => text[lang];
export const l = (he: string, en: string): L10n => ({ he, en });
