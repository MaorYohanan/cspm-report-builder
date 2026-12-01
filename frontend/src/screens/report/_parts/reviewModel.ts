import { FINDINGS, REPORT, versionsOf, type Finding, type KeyTopic } from '../../../mocks';
import { ZOMBIES } from '../../../mocks/ext-report-core';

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

/** Published versions of the current product that can serve as a baseline (the draft being edited is excluded). */
export function baselineVersions(): string[] {
  return versionsOf(REPORT.productId)
    .filter((v) => v.status === 'published')
    .map((v) => v.version);
}

/** The AI trend paragraph compares minor versions only: same major as the report being built. */
export const trendApplies = (baseline: string): boolean => majorOf(baseline) === majorOf(REPORT.version);

export const zombiesFor = (findings: readonly Finding[] = FINDINGS) => ZOMBIES.flatMap((z) => {
  const f = findings.find((x) => x.id === z.findingId);
  return f ? [{ ...z, finding: f }] : [];
});
