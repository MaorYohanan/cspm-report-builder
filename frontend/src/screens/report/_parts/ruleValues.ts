import { findResourceLineIndex, parseResourceValue } from '@legacy/resource-cap.js';
import type { WorkFinding } from './model';

/** The second value of a "title + X" filter rule. */
export type RuleSecondKey = 'path' | 'resource' | 'namespace';

const PATH_LABEL = /^(path|file path|affected paths(?: \(\d+\))?)$/i;
const NAMESPACE_LABEL = /^namespace$/i;
const OTHER = /^(reference)$/i;

const unique = (values: readonly string[]): string[] => [...new Set(values.map((v) => v.trim()).filter(Boolean))];
const split = (value: string): string[] => value.split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Every value of the finding that a "title + path / resource / namespace" rule can match, in order. The FIRST one is the default
 * the dialog fills in (legacy parity: a finding of many resources never defaults to the whole comma list).
 *  - resource: the full stored list (`_resources`, the technical line keeps only the first five), else the Entity / Resource /
 *    Principal / Affected Resources line, else the first free line that is not a path, namespace or reference (older data).
 *  - path: `Path`, `File Path`, `Affected Paths (n)`;  namespace: `Namespace`.
 */
export function ruleSecondValues(finding: WorkFinding, key: RuleSecondKey): string[] {
  if (key === 'path') return unique(finding.technical.filter((l) => PATH_LABEL.test(l.label.trim())).flatMap((l) => split(l.value)));
  if (key === 'namespace') return unique(finding.technical.filter((l) => NAMESPACE_LABEL.test(l.label.trim())).flatMap((l) => split(l.value)));
  const full = finding.doc?._resources;
  if (full?.length) return unique(full);
  const lines = finding.technical.map((l) => (l.label ? `${l.label}: ${l.value}` : l.value));
  const at = findResourceLineIndex(lines);
  if (at >= 0) return unique(parseResourceValue((lines[at] ?? '').slice((lines[at] ?? '').indexOf(':') + 1)));
  const loose = finding.technical.find((l) => l.value.trim() && !OTHER.test(l.label.trim()) && !PATH_LABEL.test(l.label.trim()) && !NAMESPACE_LABEL.test(l.label.trim()));
  return loose ? unique(parseResourceValue(loose.value)) : [];
}
