import { META_TEXT_KEYS, SNAPSHOT_VERSION, type LegacyException, type LegacyFinding, type LegacyFormDraft, type LegacyMeta, type LegacyNote, type LegacySnapshot } from './legacy';

/**
 * `normalizeSnapshot`: the port of the legacy `applySnapshot` (findings.js 1422-1585) minus the DOM. It turns ANY parsed JSON
 * into a snapshot with the exact legacy defaults, OR says why it cannot. Differences from legacy, all on purpose:
 *   - unknown keys are KEPT (legacy dropped them): top level, `meta`, each finding, each exception, the form draft;
 *   - an entry that is not an object is skipped with a warning (legacy would throw halfway through the list);
 *   - `origin: 'version'` ignores `formDraft` and the top-level `version` (the server overwrites it with the version string);
 *   - a numeric `version` above ours is refused (`future-version`) instead of being half-understood.
 * It never repairs ids (`ids.ts` does, explicitly): normalising must stay a pure, idempotent function.
 */

export type SnapshotOrigin = 'autosave' | 'file' | 'version';

export interface NormalizeOptions {
  /** Where the JSON came from. Default `autosave`. */
  origin?: SnapshotOrigin;
}

export type NormalizeWarning =
  | { kind: 'finding-skipped'; index: number }
  | { kind: 'empty-id'; index: number }
  | { kind: 'duplicate-id'; index: number; id: string };

export type NormalizeFailure = 'not-object' | 'no-meta' | 'no-findings' | 'future-version';

export type NormalizeResult = { ok: true; snapshot: LegacySnapshot; warnings: NormalizeWarning[] } | { ok: false; reason: NormalizeFailure };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A string field: strings as they are, numbers as text, anything else empty. */
export function asText(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}

/** Legacy `splitLines` (findings.js 831): literal `\n` and CRLF become line breaks, lines are trimmed, blanks dropped. */
export function splitLines(value: unknown): string[] {
  return asText(value)
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function textList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string | number => typeof x === 'string' || typeof x === 'number').map(String) : [];
}

/** technical / policies / recs: a line array stays one (strings only), a legacy text blob is split into lines. */
function lines(v: unknown): string[] {
  return Array.isArray(v) ? textList(v) : splitLines(v);
}

const CLOUD_NAMES = /^(aws|gcp|azure|multi-cloud)$/i;

const META_KEYS: ReadonlySet<string> = new Set<string>([...META_TEXT_KEYS, 'coverImage']);

function normalizeMeta(raw: Record<string, unknown>): LegacyMeta {
  const out = {} as Record<string, unknown>;
  for (const k of META_TEXT_KEYS) out[k] = asText(raw[k]);
  // Old snapshots stored the cloud provider name in `env`.
  if (!out.cloud && out.env && CLOUD_NAMES.test((out.env as string).trim())) {
    out.cloud = out.env;
    out.env = '';
  }
  out.reportVersion = (out.reportVersion as string) || '1.0';
  out.reportLang = (out.reportLang as string) || 'he';
  out.coverImage = typeof raw.coverImage === 'string' && raw.coverImage ? raw.coverImage : null;
  for (const [k, v] of Object.entries(raw)) if (!META_KEYS.has(k)) out[k] = v;
  return out as LegacyMeta;
}

const EXCEPTION_KEYS: ReadonlySet<string> = new Set(['active', 'reason', 'source', 'kind']);

function normalizeException(raw: unknown): LegacyException {
  if (!isRecord(raw)) return { active: false, reason: '' };
  const out: LegacyException = { active: !!raw.active, reason: asText(raw.reason) };
  if (typeof raw.source === 'string' && raw.source) out.source = raw.source;
  if (raw.active && raw.kind === 'acknowledge') out.kind = 'acknowledge';
  for (const [k, v] of Object.entries(raw)) if (!EXCEPTION_KEYS.has(k)) out[k] = v;
  return out;
}

function normalizeNotes(raw: unknown): LegacyNote[] {
  if (!Array.isArray(raw)) return [];
  const out: LegacyNote[] = [];
  for (const n of raw) {
    if (isRecord(n)) out.push({ ...n, text: asText(n.text), time: asText(n.time) });
    else if (typeof n === 'string' && n) out.push({ text: n, time: '' });
  }
  return out;
}

/** Keys the normaliser knows (everything else of a finding is "unknown" and kept). `uid` is client-only: dropped, never preserved. */
export const FINDING_KNOWN_KEYS: ReadonlySet<string> = new Set([
  'id', 'title', 'severity', 'category', 'description', 'impact', 'technical', 'policies', 'recs', 'priority', 'owner', 'evidence',
  'exception', 'notes', '_wasTempActioned', '_tempActionReason', '_sourceSubscription', '_sourceSubscriptions', '_pipelineScan',
  '_ruleKey', '_matchedLoosely', '_resources', '_wizSourceId', 'uid',
]);

/** One raw finding (any object) as a legacy finding with the legacy defaults. Used for `normalizeSnapshot` and for findings appended by an import. */
export function normalizeFinding(raw: Record<string, unknown>): LegacyFinding {
  const out: LegacyFinding = {
    id: asText(raw.id),
    title: asText(raw.title),
    severity: asText(raw.severity) || 'medium',
    category: asText(raw.category) || 'CSPM',
    description: asText(raw.description),
    impact: asText(raw.impact),
    technical: lines(raw.technical),
    policies: lines(raw.policies),
    recs: lines(raw.recs),
    priority: asText(raw.priority),
    owner: asText(raw.owner),
    evidence: Array.isArray(raw.evidence) ? textList(raw.evidence) : typeof raw.evidence === 'string' && raw.evidence ? [raw.evidence] : [],
    exception: normalizeException(raw.exception),
    notes: normalizeNotes(raw.notes),
  };
  // BL-12: temp-action markers (absent in older snapshots -> left unset).
  if (raw._wasTempActioned) {
    out._wasTempActioned = true;
    if (typeof raw._tempActionReason === 'string') out._tempActionReason = raw._tempActionReason;
  }
  if (typeof raw._sourceSubscription === 'string' && raw._sourceSubscription) out._sourceSubscription = raw._sourceSubscription;
  if (raw._pipelineScan === true) out._pipelineScan = true;
  if (Array.isArray(raw._sourceSubscriptions) && raw._sourceSubscriptions.length) out._sourceSubscriptions = raw._sourceSubscriptions.filter((x): x is string => typeof x === 'string' && !!x);
  if (typeof raw._ruleKey === 'string' && raw._ruleKey) out._ruleKey = raw._ruleKey;
  if (raw._matchedLoosely) out._matchedLoosely = true;
  if (Array.isArray(raw._resources) && raw._resources.length) out._resources = raw._resources.filter((r): r is string => typeof r === 'string');
  if (typeof raw._wizSourceId === 'string' && raw._wizSourceId) out._wizSourceId = raw._wizSourceId;
  for (const [k, v] of Object.entries(raw)) if (!FINDING_KNOWN_KEYS.has(k)) out[k] = v;
  return out;
}

const DRAFT_TEXT_KEYS = ['id', 'title', 'severity', 'category', 'description', 'impact', 'technical', 'policies', 'recs', 'owner', 'prioritySelect', 'priorityCustom'] as const;

function normalizeFormDraft(raw: unknown): LegacyFormDraft | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, unknown> = {};
  out.editingIndex = typeof raw.editingIndex === 'number' && Number.isInteger(raw.editingIndex) && raw.editingIndex >= 0 ? raw.editingIndex : null;
  for (const k of DRAFT_TEXT_KEYS) out[k] = asText(raw[k]);
  out.evidence = textList(raw.evidence);
  for (const [k, v] of Object.entries(raw)) if (!(k in out)) out[k] = v;
  return out as unknown as LegacyFormDraft;
}

/** Does the draft hold anything worth restoring? (legacy `autoRestore`: a title, description, a text field or an open edit). */
export function formDraftHasContent(d: { title?: string; description?: string; impact?: string; technical?: string; policies?: string; recs?: string; editingIndex?: number | null } | null | undefined): boolean {
  if (!d) return false;
  return !!(d.title || d.description || d.impact || d.technical || d.policies || d.recs || (d.editingIndex !== null && d.editingIndex !== undefined));
}

export function normalizeSnapshot(raw: unknown, opts: NormalizeOptions = {}): NormalizeResult {
  const origin = opts.origin ?? 'autosave';
  if (!isRecord(raw)) return { ok: false, reason: 'not-object' };
  if (origin !== 'version' && typeof raw.version === 'number' && raw.version > SNAPSHOT_VERSION) return { ok: false, reason: 'future-version' };
  if (!isRecord(raw.meta)) return { ok: false, reason: 'no-meta' };
  if (!Array.isArray(raw.findings)) return { ok: false, reason: 'no-findings' };

  const warnings: NormalizeWarning[] = [];
  const findings: LegacyFinding[] = [];
  const seen = new Set<string>();
  raw.findings.forEach((entry, index) => {
    if (!isRecord(entry)) {
      warnings.push({ kind: 'finding-skipped', index });
      return;
    }
    const f = normalizeFinding(entry);
    if (!f.id) warnings.push({ kind: 'empty-id', index });
    else if (seen.has(f.id)) warnings.push({ kind: 'duplicate-id', index, id: f.id });
    else seen.add(f.id);
    findings.push(f);
  });

  const snapshot: LegacySnapshot = { version: SNAPSHOT_VERSION, meta: normalizeMeta(raw.meta), findings };
  if (origin !== 'version') {
    const draft = normalizeFormDraft(raw.formDraft);
    if (draft) snapshot.formDraft = draft;
  }
  for (const [k, v] of Object.entries(raw)) if (k !== 'version' && k !== 'meta' && k !== 'findings' && k !== 'formDraft') snapshot[k] = v;
  return { ok: true, snapshot, warnings };
}
