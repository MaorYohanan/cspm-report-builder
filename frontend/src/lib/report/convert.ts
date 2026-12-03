import type { DocCore, DocException, DocFinding, DocFormDraft, DocMeta, Uid } from './doc';
import { FINDING_KNOWN_KEYS } from './normalize';
import { META_TEXT_KEYS, SNAPSHOT_VERSION, type LegacyException, type LegacyFinding, type LegacyFormDraft, type LegacyMeta, type LegacySnapshot } from './legacy';

/**
 * `fromLegacy` / `toLegacy`: the lossless pair between a NORMALISED legacy snapshot (`normalizeSnapshot`) and the in-memory
 * document. The contract (tested over `__corpus__/*.json`): `toLegacy(fromLegacy(normalize(x)))` deep-equals `normalize(x)`.
 * Unknown keys travel in the `extra` bags. `uid` exists only in memory: `toLegacy` never writes it.
 */

let uidCounter = 0;
/** A client-only unique key (not an id: ids are user-visible and editable). */
export function newUid(): Uid {
  uidCounter += 1;
  return `u${Date.now().toString(36)}${uidCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface FromLegacyOptions {
  /** Uid source (tests pass a counter; default `newUid`). */
  uid?: () => Uid;
}

const META_FIELD_SET: ReadonlySet<string> = new Set<string>([...META_TEXT_KEYS, 'coverImage']);
const DRAFT_FIELD_SET: ReadonlySet<string> = new Set(['editingIndex', 'id', 'title', 'severity', 'category', 'description', 'impact', 'technical', 'policies', 'recs', 'owner', 'prioritySelect', 'priorityCustom', 'evidence']);

function splitBag(source: Record<string, unknown>, known: ReadonlySet<string>): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source)) if (!known.has(k)) extra[k] = v;
  return extra;
}

function exceptionFrom(e: LegacyException): DocException {
  const { active, reason, source, kind, ...rest } = e;
  const out: DocException = { active, reason };
  if (source !== undefined) out.source = source;
  if (kind !== undefined) out.kind = kind;
  if (Object.keys(rest).length > 0) out.extra = rest;
  return out;
}

/** One NORMALISED legacy finding as a document finding with a fresh uid. */
export function findingFromLegacy(f: LegacyFinding, uid: () => Uid = newUid): DocFinding {
  const out: DocFinding = {
    uid: uid(),
    id: f.id,
    title: f.title,
    severity: f.severity,
    category: f.category,
    description: f.description,
    impact: f.impact,
    technical: f.technical,
    policies: f.policies,
    recs: f.recs,
    priority: f.priority,
    owner: f.owner,
    evidence: f.evidence,
    exception: exceptionFrom(f.exception),
    notes: f.notes,
    extra: splitBag(f, FINDING_KNOWN_KEYS),
  };
  if (f._wasTempActioned !== undefined) out._wasTempActioned = f._wasTempActioned;
  if (f._tempActionReason !== undefined) out._tempActionReason = f._tempActionReason;
  if (f._sourceSubscription !== undefined) out._sourceSubscription = f._sourceSubscription;
  if (f._sourceSubscriptions !== undefined) out._sourceSubscriptions = f._sourceSubscriptions;
  if (f._pipelineScan !== undefined) out._pipelineScan = f._pipelineScan;
  if (f._ruleKey !== undefined) out._ruleKey = f._ruleKey;
  if (f._matchedLoosely !== undefined) out._matchedLoosely = f._matchedLoosely;
  if (f._resources !== undefined) out._resources = f._resources;
  if (f._wizSourceId !== undefined) out._wizSourceId = f._wizSourceId;
  return out;
}

function metaFrom(m: LegacyMeta): DocMeta {
  const out = { extra: splitBag(m, META_FIELD_SET) } as Record<string, unknown>;
  for (const k of META_TEXT_KEYS) out[k] = m[k];
  out.coverImage = m.coverImage;
  return out as unknown as DocMeta;
}

function draftFrom(d: LegacyFormDraft): DocFormDraft {
  const { editingIndex, id, title, severity, category, description, impact, technical, policies, recs, owner, prioritySelect, priorityCustom, evidence } = d;
  return { editingIndex, id, title, severity, category, description, impact, technical, policies, recs, owner, prioritySelect, priorityCustom, evidence, extra: splitBag(d, DRAFT_FIELD_SET) };
}

/** The input must be NORMALISED (`normalizeSnapshot(...).snapshot`): this function does not coerce. */
export function fromLegacy(s: LegacySnapshot, opts: FromLegacyOptions = {}): DocCore {
  const uid = opts.uid ?? newUid;
  return {
    meta: metaFrom(s.meta),
    findings: s.findings.map((f) => findingFromLegacy(f, uid)),
    formDraft: s.formDraft ? draftFrom(s.formDraft) : null,
    extras: splitBag(s, new Set(['version', 'meta', 'findings', 'formDraft'])),
  };
}

/* ------------------------------------------------------------------ doc -> wire */

export function metaToLegacy(m: DocMeta): LegacyMeta {
  const out = {} as Record<string, unknown>;
  for (const k of META_TEXT_KEYS) out[k] = m[k];
  out.coverImage = m.coverImage;
  Object.assign(out, m.extra);
  return out as LegacyMeta;
}

export function exceptionToLegacy(e: DocException): LegacyException {
  const out: LegacyException = { active: e.active, reason: e.reason };
  if (e.source !== undefined) out.source = e.source;
  if (e.kind !== undefined) out.kind = e.kind;
  if (e.extra) Object.assign(out, e.extra);
  return out;
}

/** One finding on the wire. `uid` and `_wizSourceId` are only included on request (`wizSourceId`); notes likewise (`notes`). */
export function findingToLegacy(f: DocFinding, opts: { notes?: boolean; wizSourceId?: boolean } = {}): LegacyFinding {
  const out: LegacyFinding = {
    id: f.id,
    title: f.title,
    severity: f.severity,
    category: f.category,
    description: f.description,
    impact: f.impact,
    technical: f.technical,
    policies: f.policies,
    recs: f.recs,
    priority: f.priority,
    owner: f.owner,
    evidence: f.evidence,
    exception: exceptionToLegacy(f.exception),
    notes: f.notes,
  };
  if (opts.notes === false) delete (out as Partial<LegacyFinding>).notes;
  if (f._wasTempActioned !== undefined) out._wasTempActioned = f._wasTempActioned;
  if (f._tempActionReason !== undefined) out._tempActionReason = f._tempActionReason;
  if (f._sourceSubscription !== undefined) out._sourceSubscription = f._sourceSubscription;
  if (f._sourceSubscriptions !== undefined) out._sourceSubscriptions = f._sourceSubscriptions;
  if (f._pipelineScan !== undefined) out._pipelineScan = f._pipelineScan;
  if (f._ruleKey !== undefined) out._ruleKey = f._ruleKey;
  if (f._matchedLoosely !== undefined) out._matchedLoosely = f._matchedLoosely;
  if (f._resources !== undefined) out._resources = f._resources;
  if (opts.wizSourceId !== false && f._wizSourceId !== undefined) out._wizSourceId = f._wizSourceId;
  Object.assign(out, f.extra);
  return out;
}

export function draftToLegacy(d: DocFormDraft): LegacyFormDraft {
  const { extra, ...known } = d;
  return { ...known, ...extra } as LegacyFormDraft;
}

/** The complete document on the wire (everything kept: notes, `_wizSourceId`, draft, extras). Purpose filtering is `snapshot.ts`. */
export function toLegacy(core: DocCore): LegacySnapshot {
  const out: LegacySnapshot = { version: SNAPSHOT_VERSION, meta: metaToLegacy(core.meta), findings: core.findings.map((f) => findingToLegacy(f)) };
  if (core.formDraft) out.formDraft = draftToLegacy(core.formDraft);
  Object.assign(out, core.extras);
  return out;
}
