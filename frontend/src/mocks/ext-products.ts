import { FINDINGS } from './findings';
import { PRODUCT_BY_ID, VERSION_DIFFS, versionsOf } from './products';
import { WIZ_QUERY_TYPES } from './wiz';
import type { DiffFinding, MemoryEntry, ScanQueryResult, Severity, VersionDiff, WizQueryTypeId } from './types';

/**
 * Extension fixtures of the `products` screens group (additive: nothing here edits another fixture).
 * Everything is deterministic: no Math.random, no Date.now.
 */

/* ------------------------------------------------------------------ versions */
/** Numeric compare of "major.minor" labels. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  return (pa[0] ?? 0) - (pb[0] ?? 0) || (pa[1] ?? 0) - (pb[1] ?? 0);
}

/** Next label for a Major (x+1.0) or Minor (x.y+1) save, counted from the highest existing version. */
export function nextVersionLabel(labels: readonly string[], kind: 'major' | 'minor'): string {
  const top = [...labels].sort(compareVersions).pop() ?? '0.0';
  const [maj, min] = top.split('.').map(Number);
  return kind === 'major' ? `${(maj ?? 0) + 1}.0` : `${maj ?? 0}.${(min ?? 0) + 1}`;
}

/* ------------------------------------------------------------------ diffs (any pair, field-level changes, EN narrative) */
export type ChangeField = 'severity' | 'priority' | 'exception' | 'resources' | 'note';
export interface FieldChange {
  field: ChangeField;
  from: string;
  to: string;
}
export type ChangedFinding = DiffFinding & { change: string; fields: FieldChange[] };

export interface FullDiff {
  productId: string;
  from: string;
  to: string;
  added: DiffFinding[];
  removed: DiffFinding[];
  changed: ChangedFinding[];
  riskBefore: number;
  riskAfter: number;
  narrative: { he: string; en: string };
}

const FIXTURE_FIELDS: Record<string, FieldChange[]> = {
  'EAPM-003': [{ field: 'severity', from: 'high', to: 'critical' }],
  'CSPM-014': [{ field: 'resources', from: '9', to: '14' }],
  'VULN-001': [
    { field: 'exception', from: 'none', to: 'temporary' },
    { field: 'priority', from: 'P2', to: 'P3' },
  ],
  'CSPM-021': [{ field: 'note', from: 'Compute Engine', to: 'Cloud SQL' }],
};

const NARRATIVE_EN: Record<string, string> = {
  'payments-platform|2.0|2.1':
    'Between 2.0 and 2.1 the risk score dropped, but the severity picture shifted: two high-severity findings were closed (Cloud SQL exposure and Editor permissions), while a public export bucket and a database snapshot holding card data were added. Address those two before publishing, since they expose customer data. The service-account Owner role escalated to critical and is still open.',
  'payments-platform|1.1|2.0': 'The move to GKE reduced host-level findings, but introduced one new high-severity privileged-container finding.',
};

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const toDiffFinding = (i: number): DiffFinding => {
  const f = FINDINGS[((i % FINDINGS.length) + FINDINGS.length) % FINDINGS.length]!;
  return { id: f.id, title: f.title, severity: f.severity };
};

const SEV_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

function synthDiff(productId: string, from: string, to: string): FullDiff {
  const vs = versionsOf(productId);
  const a = vs.find((v) => v.version === from);
  const b = vs.find((v) => v.version === to);
  const riskBefore = a?.risk ?? 0;
  const riskAfter = b?.risk ?? 0;
  const seed = hash(`${productId}|${from}|${to}`);
  const take = (offset: number, count: number): DiffFinding[] => Array.from({ length: count }, (_, k) => toDiffFinding(seed + offset * 7 + k * 11));
  const dedupe = (rows: DiffFinding[]): DiffFinding[] => rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) === i);
  const dir = riskAfter < riskBefore ? 'down' : riskAfter > riskBefore ? 'up' : 'flat';
  const addedN = 1 + (seed % 3);
  const removedN = dir === 'down' ? 2 + (seed % 3) : 1;
  const added = dedupe(take(1, addedN));
  const removed = dedupe(take(2, removedN)).filter((r) => !added.some((x) => x.id === r.id));
  const changed: ChangedFinding[] = dedupe(take(3, 2))
    .filter((r) => !added.some((x) => x.id === r.id) && !removed.some((x) => x.id === r.id))
    .map((r, k) => {
      const idx = SEV_ORDER.indexOf(r.severity);
      const lower = SEV_ORDER[Math.min(idx + 1, SEV_ORDER.length - 1)]!;
      const fields: FieldChange[] = k % 2 === 0 ? [{ field: 'severity', from: lower, to: r.severity }] : [{ field: 'priority', from: 'P3', to: 'P2' }];
      return { ...r, change: k % 2 === 0 ? 'החומרה עודכנה בסריקה החדשה' : 'העדיפות עודכנה', fields };
    });
  const heDir = dir === 'down' ? 'ירד' : dir === 'up' ? 'עלה' : 'לא השתנה';
  const enDir = dir === 'down' ? 'dropped' : dir === 'up' ? 'rose' : 'did not change';
  return {
    productId,
    from,
    to,
    added,
    removed,
    changed,
    riskBefore,
    riskAfter,
    narrative: {
      he: `בין גרסה ${from} ל-${to} ציון הסיכון ${heDir} (${riskBefore} ל-${riskAfter}). נוספו ${added.length} ממצאים, הוסרו ${removed.length} ו-${changed.length} השתנו. מומלץ לעבור קודם על הממצאים החדשים בחומרה הגבוהה ביותר.`,
      en: `Between ${from} and ${to} the risk score ${enDir} (${riskBefore} to ${riskAfter}). ${added.length} findings were added, ${removed.length} removed and ${changed.length} changed. Review the new findings with the highest severity first.`,
    },
  };
}

function fromFixture(d: VersionDiff): FullDiff {
  const key = `${d.productId}|${d.from}|${d.to}`;
  return {
    productId: d.productId,
    from: d.from,
    to: d.to,
    added: d.added,
    removed: d.removed,
    changed: d.changed.map((c) => ({ ...c, fields: FIXTURE_FIELDS[c.id] ?? [{ field: 'note', from: '-', to: c.change }] })),
    riskBefore: d.riskBefore,
    riskAfter: d.riskAfter,
    narrative: { he: d.narrative, en: NARRATIVE_EN[key] ?? d.narrative },
  };
}

function reverse(d: FullDiff): FullDiff {
  return {
    ...d,
    from: d.to,
    to: d.from,
    added: d.removed,
    removed: d.added,
    changed: d.changed.map((c) => ({ ...c, fields: c.fields.map((f) => ({ ...f, from: f.to, to: f.from })) })),
    riskBefore: d.riskAfter,
    riskAfter: d.riskBefore,
    narrative: d.narrative,
  };
}

/** Diff of any two versions: the fixture when it exists (either direction), otherwise a deterministic synthetic one. */
export function fullDiff(productId: string, from: string, to: string): FullDiff {
  if (from === to) {
    const v = versionsOf(productId).find((x) => x.version === from);
    return { productId, from, to, added: [], removed: [], changed: [], riskBefore: v?.risk ?? 0, riskAfter: v?.risk ?? 0, narrative: { he: '', en: '' } };
  }
  const direct = VERSION_DIFFS.find((d) => d.productId === productId && d.from === from && d.to === to);
  if (direct) return fromFixture(direct);
  const inverse = VERSION_DIFFS.find((d) => d.productId === productId && d.from === to && d.to === from);
  if (inverse) return reverse(fromFixture(inverse));
  if (compareVersions(from, to) > 0) return reverse(synthDiff(productId, to, from));
  return synthDiff(productId, from, to);
}

/** Findings that are in both versions and did not change (derived from the version sizes). */
export function unchangedCount(productId: string, from: string, diff: Pick<FullDiff, 'removed' | 'changed'>): number {
  const base = versionsOf(productId).find((v) => v.version === from);
  return Math.max(0, (base?.findingsCount ?? 0) - diff.removed.length - diff.changed.length);
}

/* ------------------------------------------------------------------ owners and environments */
export const PRODUCT_OWNERS: readonly string[] = [...new Set([...PRODUCT_BY_ID.values()].map((p) => p.owner))];
export const SCAN_FREQUENCY_OPTIONS: readonly number[] = [7, 14, 21, 30, 60, 90];

/* ------------------------------------------------------------------ product memory */
export type MemoryKind = 'exclude' | 'acknowledge' | 'temporary';
/** `delete` -> exclude, `exception` and `manual` -> acknowledge, `temp_excepted` -> temporary (ASSUMPTION: fixtures carry only the source). */
export function memoryKind(source: MemoryEntry['source']): MemoryKind {
  return source === 'delete' ? 'exclude' : source === 'temp_excepted' ? 'temporary' : 'acknowledge';
}

export interface MemoryEvent {
  id: string;
  at: string;
  kind: 'created' | 'seen' | 'stale' | 'consumed' | 'loose' | 'reviewed' | 'edited';
  by?: string;
}

/** Deterministic history of an entry (used by the detail drawer). */
export function memoryHistory(e: MemoryEntry): MemoryEvent[] {
  const out: MemoryEvent[] = [{ id: `${e.id}-c`, at: e.createdAt, kind: 'created', by: e.createdBy }];
  if (e.lastSeen && e.lastSeen !== e.createdAt) out.push({ id: `${e.id}-s`, at: e.lastSeen, kind: 'seen' });
  if (e.looseMatch) out.push({ id: `${e.id}-l`, at: e.lastSeen ?? e.createdAt, kind: 'loose' });
  if (e.status === 'stale') out.push({ id: `${e.id}-t`, at: e.lastSeen ?? e.createdAt, kind: 'stale' });
  if (e.status === 'tempConsumed') out.push({ id: `${e.id}-k`, at: e.lastSeen ?? e.createdAt, kind: 'consumed' });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/* ------------------------------------------------------------------ scan simulation */
export interface ScanStep {
  type: WizQueryTypeId;
  /** Simulated duration in ms. */
  durationMs: number;
  outcome: ScanQueryResult['status'];
  count: number;
  error?: string;
}

/** Plan of a simulated scan: payments-platform loses two query types (partial), legacy-billing fails on auth, the rest succeed. */
export function scanPlan(productId: string, types: readonly WizQueryTypeId[]): { steps: ScanStep[]; excludedByRules: number; skippedRules: number; rulesLoadFailed: boolean } {
  const steps = types.map<ScanStep>((type, i) => {
    const seed = hash(`${productId}|${type}`);
    const base: ScanStep = { type, durationMs: 700 + (seed % 9) * 160 + i * 40, outcome: 'ok', count: 4 + (seed % 70) };
    if (productId === 'legacy-billing') return { ...base, outcome: 'failed', count: 0, error: 'Authentication failed: Wiz service account secret expired' };
    if (productId === 'payments-platform' && type === 'dataFindingsV2') return { ...base, outcome: 'failed', count: 0, error: 'Wiz API returned 429 (rate limited) after 3 retries' };
    if (productId === 'payments-platform' && type === 'networkExposures') return { ...base, outcome: 'skipped', count: 0 };
    return base;
  });
  return {
    steps,
    excludedByRules: productId === 'legacy-billing' ? 0 : 40 + (hash(productId) % 120),
    skippedRules: productId === 'payments-platform' ? 2 : 0,
    rulesLoadFailed: productId === 'legacy-billing',
  };
}

export const ALL_PIPELINE_TYPES: readonly WizQueryTypeId[] = WIZ_QUERY_TYPES.filter((t) => t.pipeline).map((t) => t.id);


/* ------------------------------------------------------------------ memory entry display title */
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Display title of an entry: the title of a finding whose normalised title matches the rule key, else the rule key capitalised. */
export function memoryTitle(e: Pick<MemoryEntry, 'ruleKey'>): string {
  const key = norm(e.ruleKey);
  const hit = FINDINGS.find((f) => norm(f.title) === key) ?? FINDINGS.find((f) => norm(f.title).startsWith(key) || key.startsWith(norm(f.title)));
  if (hit) return hit.title;
  return e.ruleKey.charAt(0).toUpperCase() + e.ruleKey.slice(1);
}
