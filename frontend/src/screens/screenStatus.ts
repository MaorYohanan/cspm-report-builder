import { SCREENS, type ScreenDef } from './registry';

export type ScreenStatus = 'stub' | 'built';

/**
 * A screen is a stub while its source still renders <StubBody>. Detection reads the source text, so it needs no edit in
 * any shared file when an author finishes a screen. The glob exists in dev and tests only; production builds do not
 * bundle screen sources (status is then reported as `built`, the index page is a dev tool).
 */
const sources: Record<string, string> = import.meta.env.DEV ? import.meta.glob('./*/*.tsx', { query: '?raw', import: 'default', eager: true }) : {};

export function screenStatus(screen: Pick<ScreenDef, 'file'>): ScreenStatus {
  const source = sources[`./${screen.file}`];
  if (source === undefined) return 'built';
  return /<StubBody\b/.test(source) ? 'stub' : 'built';
}

export function statusSummary(): { built: number; total: number } {
  return { built: SCREENS.filter((s) => screenStatus(s) === 'built').length, total: SCREENS.length };
}
