import type { Finding, KeyTopic } from '../../../mocks';
import { ZOMBIES } from '../../../mocks/ext-report-core';
import { isMinorVersion } from '../../../lib/report/html/regression';

/* ------------------------------------------------------------------ key topics (lines) */
/**
 * Key topics are plain lines (legacy `#report-key-topics`, one topic per line). The store keeps `KeyTopic[]` (title only
 * for a typed line); an existing {title, body} topic reads as `title: body`.
 */
export const topicsToLines = (topics: readonly KeyTopic[]): string => topics.map((k) => (k.body.trim() ? `${k.title}: ${k.body}` : k.title)).join('\n');

export const linesToTopics = (text: string): KeyTopic[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((title, i) => ({ id: `kt-line-${i + 1}`, title, body: '' }));

/* ------------------------------------------------------------------ baseline */
export const majorOf = (version: string): string => version.split('.')[0] ?? version;

/** What the baseline picker needs of a stored version (both modes: a mock product version, a live version record). */
export interface BaselineRow {
  version: string;
  status: string;
  risk: number;
  /** Shown under the option (the mock has a date; the live record has only instants and none is shown). */
  date?: string;
}

/** Published versions of the report's product that can serve as a baseline (the draft being edited is excluded). */
export const baselineVersions = (rows: readonly BaselineRow[]): string[] => rows.filter((v) => v.status === 'published').map((v) => v.version);

/** `current` is a minor version (y > 0, legacy `_isMinorVersion`) and the baseline is a strictly older one (legacy `pickPriorVersion` never picks anything else). */
const isOlderVersion = (baseline: string, current: string): boolean => {
  const parse = (v: string): [number, number] => {
    const parts = v.split('.');
    return [parseInt(parts[0] ?? '', 10) || 0, parseInt(parts[1] ?? '', 10) || 0];
  };
  const [bMaj, bMin] = parse(baseline);
  const [cMaj, cMin] = parse(current);
  return bMaj < cMaj || (bMaj === cMaj && bMin < cMin);
};

/**
 * Does the AI trend paragraph apply?
 *  - MOCK (`live` false, the default): the fixture rule, same major as the report being built.
 *  - LIVE: the legacy rule of the version PDF (products.js `_isMinorVersion` + `pickPriorVersion`): the report's version is a MINOR one (1.1, 2.3 ...)
 *    and the baseline is strictly older. A major version (1.0, 2.0) never gets the chapter, whatever the baseline.
 */
export const trendApplies = (baseline: string, current: string, live = false): boolean => (live ? isMinorVersion(current) && isOlderVersion(baseline, current) : majorOf(baseline) === majorOf(current));

/** Findings that were closed in an earlier version and are open again (fixture-backed: mock mode only, live has no endpoint yet). */
export const zombiesFor = (findings: readonly Finding[]) =>
  ZOMBIES.flatMap((z) => {
    const f = findings.find((x) => x.id === z.findingId);
    return f ? [{ ...z, finding: f }] : [];
  });
