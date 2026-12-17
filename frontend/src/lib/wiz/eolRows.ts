/**
 * The rows of the combined "End of Life" finding (EOL appendix, user-approved 2026-12-17). One row per component AND version, not per Wiz node: 130 nodes
 * of 28 components are 28 rows, each carrying every resource it was found on. The rows are stored on the finding as `_eolRows` (a hidden field, kept by
 * every snapshot layer as an unknown key), and are what the PDF appendix and the editor table print. Python twin: `_eol_row` / `_group_eol_rows` in
 * backend/routes/pipeline.py (the same fixtures run through both, see eolRows.test.ts and tests/test_bl74_eol_aggregation.py).
 *
 * Data limits (verified on the live Wiz schema): end-of-life nodes carry version, fixed version and the technology's EOL date; software-supply-chain
 * packages carry only the component, its version, the file it was found in and a rule / description (no fixed version, no EOL date): those cells stay
 * empty (the appendix prints a dash) until the analyst fills the target version. Nothing is ever invented.
 */
import type { WizItem } from './types';
import { mapWiziSeverity } from './extract';
import { first, firstSentence, obj, txt } from './build/common';

export const EOL_ROWS_KEY = '_eolRows';
/** More rows than this is not a report any more: the list is cut (the finding says how many were left out). Far above any real tenant (28 for 130 nodes). */
export const MAX_EOL_ROWS = 500;
/** Resource names kept per row (a component on hundreds of assets); the count of the rest is kept in `moreResources`. */
export const MAX_ROW_RESOURCES = 200;
/** Shown in the finding body (editor technical lines and the PDF summary) before "and N more, see the appendix". */
export const SUMMARY_ROWS = 5;

export type EolRowKind = 'eol' | 'inventory' | 'package';

export interface EolRow {
  kind: EolRowKind;
  /** "Ubuntu" / "lodash" / an inventory rule name (the version is NOT repeated in it). */
  component: string;
  /** The version found ('' = unknown). */
  version: string;
  /** The version to move to ('' = Wiz gave none; the analyst can fill it in). */
  target: string;
  /** `YYYY-MM-DD` ('' = unknown). */
  eolDate: string;
  /** Distinct resource names, in the order found. */
  resources: string[];
  /** Why / where (packages: the rule and the file path; inventory: ''). */
  note: string;
  /** `critical | high | medium | low | info`. */
  severity: string;
}

const SEV_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const sevRank = (s: string): number => SEV_RANK[s] ?? 5;

/** `2026-01-31T00:00:00Z` -> `2026-01-31`; anything that is not an ISO date prefix is kept trimmed (Wiz sometimes sends a plain date already). */
export function eolDateOnly(value: unknown): string {
  const s = txt(value).trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1]! : s;
}

/** "Ubuntu 18.04" + version "18.04" -> "Ubuntu": the version has its own column. */
function stripVersion(component: string, version: string): string {
  if (version && component.length > version.length && component.endsWith(' ' + version)) return component.slice(0, component.length - version.length - 1).trim();
  return component;
}

/** One Wiz node as a row of one resource (`kind` follows the query type). */
export function eolRowFromItem(item: WizItem): EolRow {
  const node = obj(item.node);
  const severity = mapWiziSeverity(node.severity);
  if (item.queryType === 'inventoryFindings') {
    const rule = obj(node.rule);
    return { kind: 'inventory', component: first(rule.name, node.name), version: '', target: '', eolDate: '', resources: [txt(obj(node.resource).name)].filter(Boolean), note: '', severity };
  }
  if (item.queryType === 'softwareSupplyChainFindings') {
    const res = obj(node.resource);
    const why = first(obj(node.rule).name) || firstSentence(node.description);
    const note = [why, txt(node.detectedByFilePath)].filter(Boolean).join(' · ');
    return { kind: 'package', component: first(node.packageName, node.name), version: txt(node.packageVersion), target: '', eolDate: '', resources: [txt(res.name)].filter(Boolean), note, severity };
  }
  const tech = obj(node.technology);
  const asset = obj(node.vulnerableAsset);
  const version = first(node.version, tech.version);
  const name = first(node.detailedName, tech.name, node.name);
  return {
    kind: 'eol',
    component: stripVersion(name, version),
    version,
    target: first(node.recommendedVersion, node.fixedVersion, node.vendorFixedVersion),
    eolDate: eolDateOnly(first(node.technologyEndOfLifeAt, tech.endOfLifeDate)),
    resources: [first(asset.name, obj(node.resource).name)].filter(Boolean),
    note: '',
    severity,
  };
}

const rowKey = (r: EolRow): string => `${r.kind}|${r.component.toLowerCase()}|${r.version.toLowerCase()}`;

/** Folds `from` into `into` (same component and version): resources and notes are joined, the first target / date wins, the highest severity wins. */
function fold(into: EolRow, from: EolRow): void {
  for (const r of from.resources) if (!into.resources.includes(r) && into.resources.length < MAX_ROW_RESOURCES) into.resources.push(r);
  if (!into.target) into.target = from.target;
  if (!into.eolDate) into.eolDate = from.eolDate;
  if (from.note && !into.note.split(' | ').includes(from.note) && into.note.split(' | ').length < 3) into.note = into.note ? into.note + ' | ' + from.note : from.note;
  if (sevRank(from.severity) < sevRank(into.severity)) into.severity = from.severity;
}

/** Plain code-unit comparison (NOT `localeCompare`): the Python twin sorts the same way, so scan and import print the same order. */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Rows in report order: highest severity first, then the oldest EOL date (unknown last), then by name. */
export function sortEolRows(rows: EolRow[]): EolRow[] {
  return rows.sort((a, b) => sevRank(a.severity) - sevRank(b.severity) || cmp(a.eolDate || '9999', b.eolDate || '9999') || cmp(a.component, b.component) || cmp(a.version, b.version));
}

/** Rows of nodes (each node a row of its own), grouped by component and version, in report order. Rows without a component name are dropped. */
export function groupEolRows(rows: readonly EolRow[], existing: readonly EolRow[] = []): EolRow[] {
  const byKey = new Map<string, EolRow>();
  for (const r of [...existing, ...rows]) {
    if (!r.component) continue;
    const k = rowKey(r);
    const have = byKey.get(k);
    if (have) fold(have, r);
    else byKey.set(k, { ...r, resources: r.resources.slice() });
  }
  return sortEolRows([...byKey.values()]).slice(0, MAX_EOL_ROWS);
}

/** What `groupEolRows` returns for these items. */
export const eolRowsOf = (items: readonly WizItem[]): EolRow[] => groupEolRows(items.map(eolRowFromItem));

/** Reads `_eolRows` of a finding, tolerantly (it is stored JSON): bad entries are dropped, never thrown on. */
export function readEolRows(value: unknown): EolRow[] {
  if (!Array.isArray(value)) return [];
  const out: EolRow[] = [];
  for (const raw of value) {
    const r = obj(raw);
    const kind = r.kind === 'inventory' || r.kind === 'package' ? r.kind : 'eol';
    const component = txt(r.component);
    if (!component) continue;
    out.push({
      kind,
      component,
      version: txt(r.version),
      target: txt(r.target),
      eolDate: txt(r.eolDate),
      resources: Array.isArray(r.resources) ? r.resources.filter((x): x is string => typeof x === 'string' && x !== '') : [],
      note: txt(r.note),
      severity: txt(r.severity) || 'medium',
    });
  }
  return out;
}

/** The component name with its version: `Ubuntu 18.04`. */
export const rowLabel = (r: EolRow): string => (r.version ? `${r.component} ${r.version}` : r.component);

/**
 * The one-line text of a row (editor technical lines, the PDF summary): `- Ubuntu 18.04 → 20.04, EOL date 2023-05-31.`; inventory rows list the resources
 * (`- Rule (res-a, res-b).`); a package row is `- lodash 4.17.15.`. Same text in backend/routes/pipeline.py.
 */
export function rowLine(r: EolRow): string {
  let line = '- ' + rowLabel(r);
  if (r.kind === 'inventory' && r.resources.length) line += ' (' + r.resources.slice(0, 3).join(', ') + (r.resources.length > 3 ? ` +${r.resources.length - 3}` : '') + ')';
  if (r.target) line += ' → ' + r.target;
  if (r.eolDate) line += ', EOL date ' + r.eolDate;
  return line + '.';
}

/** Where the full list is printed (the policies appendix of the report is "נספח א'"). */
export const EOL_APPENDIX_LABEL = "נספח ב'";

/**
 * The component lines of the finding: the first `SUMMARY_ROWS` rows, then ONE line that points at the appendix (with how many are not shown, or, when
 * all are shown, that the resources are listed there). The finding body stays short; the appendix has everything. Same text in backend/routes/pipeline.py.
 */
export function eolBodyLines(rows: readonly EolRow[]): string[] {
  const lines = rows.slice(0, SUMMARY_ROWS).map(rowLine);
  const more = rows.length - SUMMARY_ROWS;
  lines.push(more > 0 ? `- ועוד ${more} רכיבים — הרשימה המלאה ב${EOL_APPENDIX_LABEL}.` : `- פירוט המשאבים של כל רכיב ב${EOL_APPENDIX_LABEL}.`);
  return lines;
}

/** A component line of the finding body (`eolBodyLines` output), as opposed to Subscription / Reference lines. */
export const isEolBodyLine = (line: string): boolean => line.startsWith('- ');

/**
 * Rows read back from the component lines of a finding that has no `_eolRows` (made before the appendix): `- <name>, EOL date <d>.` / `- <name>.`. Lines of
 * the "and N more" kind, and the old cut marker, are skipped. Name and date only: that is all the old lines held.
 */
export function rowsFromBodyLines(technical: readonly string[]): EolRow[] {
  const rows: EolRow[] = [];
  for (const line of technical) {
    if (!isEolBodyLine(line) || /^- ועוד \d+ רכיבים/.test(line) || line.startsWith('- פירוט המשאבים')) continue;
    const m = /^- (.+?)(?:, EOL date (\S+?))?\.$/.exec(line);
    if (m && m[1]) rows.push({ kind: 'eol', component: m[1], version: '', target: '', eolDate: m[2] ?? '', resources: [], note: '', severity: 'medium' });
  }
  return rows;
}

