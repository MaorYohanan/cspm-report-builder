import type { LegacyException, LegacyNote } from './legacy';
import type { PendingMemory } from './memorySync';

/**
 * The in-memory working report (the pure part of `ReportDoc`: the store adds persistence status and `rev`). It is the legacy
 * snapshot, typed: every field the old app wrote is either a typed property or kept verbatim in an `extra` bag, so nothing a
 * round trip touches can be lost (R4). Findings keep the legacy `_` field names on purpose: the pure legacy matchers
 * (`memoryMatch.ts`, the smart templates) read exactly those names.
 */

/** Client-only stable key: survives an id edit, a duplicate and a re-sort. NEVER written to a version, a file or the autosave. */
export type Uid = string;

export interface DocFinding {
  uid: Uid;
  id: string;
  title: string;
  severity: string;
  category: string;
  description: string;
  impact: string;
  technical: string[];
  policies: string[];
  recs: string[];
  priority: string;
  owner: string;
  evidence: string[];
  exception: DocException;
  notes: LegacyNote[];
  _wasTempActioned?: true;
  _tempActionReason?: string;
  _sourceSubscription?: string;
  _sourceSubscriptions?: string[];
  _pipelineScan?: true;
  _ruleKey?: string;
  _matchedLoosely?: true;
  _resources?: string[];
  _wizSourceId?: string;
  /** Unknown keys of the finding as read (verbatim). */
  extra: Record<string, unknown>;
}

/** `LegacyException` plus its unknown keys in `extra`. */
export interface DocException {
  active: boolean;
  reason: string;
  source?: string;
  kind?: 'acknowledge';
  extra?: Record<string, unknown>;
}

export interface DocMeta {
  client: string;
  subscriptionIds: string;
  cloud: string;
  env: string;
  range: string;
  consultant: string;
  reportDate: string;
  reportRisk: string;
  execSummary: string;
  keyTopics: string;
  teamName: string;
  orgName: string;
  footerText: string;
  coverNote: string;
  coverImage: string | null;
  reportVersion: string;
  reportLang: string;
  /** Unknown `meta` keys as read (verbatim). */
  extra: Record<string, unknown>;
}

export interface DocFormDraft {
  editingIndex: number | null;
  id: string;
  title: string;
  severity: string;
  category: string;
  description: string;
  impact: string;
  technical: string;
  policies: string;
  recs: string;
  owner: string;
  prioritySelect: string;
  priorityCustom: string;
  evidence: string[];
  extra: Record<string, unknown>;
}

/** The report content: what `fromLegacy` produces and `toLegacy` consumes. */
export interface DocCore {
  meta: DocMeta;
  findings: DocFinding[];
  /** The Add form as left (null = none / blank). */
  formDraft: DocFormDraft | null;
  /** Unknown top-level keys of the snapshot (`status`, `savedAt`, `_scan_*`, ...), verbatim. */
  extras: Record<string, unknown>;
}

/**
 * Sidecar context: what the legacy format has no place for. Persisted in `cspm2_report_ctx`, bound to the autosave it was
 * written with (a legacy write in between makes it stale and it is ignored).
 */
export interface DocCtx {
  /** Report target product (D4): set by the picker or when a version is loaded. */
  productId: string | null;
  /** The version the working report was loaded from (null = a standalone / new report). */
  loaded: { version: string; status: 'draft' | 'published' | null } | null;
  /** D3: `meta.reportRisk` is derived from the score at build time. */
  riskAuto: boolean;
  /** Remembered exceptions / deletes that matched no finding in the last import (mirror of legacy `state.unmatchedMemory`). */
  unmatchedMemory: { entries: unknown[]; scope: unknown } | null;
  /** Package A: wall-clock ms of the last autosave write that carried this sidecar (the restore banner's "at HH:MM"). */
  savedAt: number | null;
  /** Package A: the user approved the executive summary (Review). Local review state, not part of the legacy snapshot. */
  summaryApproved: boolean;
  /** Package A: a baseline version was chosen for the comparison (Review). */
  baselineChosen: boolean;
  /** Package A: the temporary exceptions were checked against the previous version (Review). */
  tempReviewed: boolean;
  /** Package F writes it: suspected duplicate pairs of the last check (null = not checked). */
  duplicatePairs: number | null;
  /** Package D: memory writes that could not be sent yet (429 / 403 / network), replayed idempotently on the next load; survives a load / new report. */
  pendingMemory: PendingMemory[];
}

export const EMPTY_CTX: DocCtx = { productId: null, loaded: null, riskAuto: false, unmatchedMemory: null, savedAt: null, summaryApproved: false, baselineChosen: false, tempReviewed: false, duplicatePairs: null, pendingMemory: [] };

export type { LegacyException, LegacyNote };
