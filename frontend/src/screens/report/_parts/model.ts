import { useCallback, useReducer } from 'react';
import type { MessageKey } from '../../../i18n';
import type { DocFinding } from '../../../lib/report/doc';
import type { EolRow } from '../../../lib/wiz/eolRows';
import { selectGolden5 } from '../../../lib/report/html/golden5';
import { estimateReportPages } from '../../../lib/report/pageEstimate';
import { PRIORITY_VALUES, priorityRank } from '../../../lib/priority';
import { AI_RECS_MARK, EXTRA_NOTES, WAS_TEMP_ACTIONED_IDS } from '../../../mocks/ext-report-core';
import { useReportStore } from '../../_lib/reportStore';
import {
  SEVERITY_RANK,
  riskScore,
  type Category,
  type Evidence,
  type ExceptionKind,
  type Finding,
  type FindingState,
  type Priority,
  type Severity,
} from '../../../mocks';

/** The signed-in user of the mock world (notes, exception history and edits are attributed to them). */
export const CURRENT_USER = 'דנה כהן';

export interface NoteItem {
  id: string;
  author: string;
  at: string;
  text: string;
  /** LIVE: the stored time text as written (legacy notes carry a `he-IL` string, not an instant): shown when `at` is empty. */
  label?: string;
}

export interface LocalEvidence extends Evidence {
  /** Object URL of a file added in this session (fixture evidence has none and is drawn as an illustration). */
  url?: string;
}

export interface HistoryItem {
  id: string;
  at: string;
  by: string;
  kind: ExceptionKind | 'restore';
  reason: string;
}

/** A fixture finding plus the state the workspace edits locally (notes list, evidence, exception history). */
export interface WorkFinding extends Omit<Finding, 'evidence'> {
  evidence: LocalEvidence[];
  notesList: NoteItem[];
  history: HistoryItem[];
  /** Set by "AI enrich": texts were rewritten and still need a human read. */
  aiEnriched: boolean;
  /** Legacy `_wasTempActioned`: the finding was temporarily excepted in the PREVIOUS report and is active again (reminder banner). */
  wasTempActioned?: boolean;
  /** The fixture id this finding started as. Survives an ID rewrite (category change) so the session mirror can find it again. */
  originId?: string;
  /** LIVE rows only: the document finding this row was made from (`data/report/workFinding.ts`). Survives `{...row}` copies and undo snapshots. */
  uid?: string;
  doc?: DocFinding;
  /** The rows behind the combined End-of-Life finding (hidden `_eolRows`): the appendix of the PDF lists them, the technical tab edits the target version. LIVE rows only. */
  eolRows?: EolRow[];
}

export function toWork(f: Finding): WorkFinding {
  const notesList: NoteItem[] = [];
  const seeded = EXTRA_NOTES[f.id] ?? [];
  if (f.notes) notesList.push({ id: `${f.id}-n0`, author: f.owner, at: f.updatedAt, text: f.notes });
  seeded.forEach((n, i) => notesList.push({ id: `${f.id}-n${i + 1}`, author: n.author, at: n.at, text: n.text }));
  const history: HistoryItem[] = f.exception ? [{ id: `${f.id}-h0`, at: `${f.exception.date}T09:00:00+02:00`, by: f.exception.by, kind: f.exception.kind, reason: f.exception.reason }] : [];
  return { ...f, evidence: [...f.evidence], notesList, history, aiEnriched: isEnriched(f), originId: f.id, ...(f.state === 'normal' && WAS_TEMP_ACTIONED_IDS.includes(f.id) ? { wasTempActioned: true } : {}) };
}

/**
 * The workspace's starting list: the fixtures with the state the user already gave them in this session (see `seedFindings`),
 * found again by their ORIGINAL id so a finding whose id was rewritten by a category change is not lost on a route change.
 */
export function seedWorkFindings(source: readonly Finding[]): Finding[] {
  const { findings, exceptions } = useReportStore.getState();
  const rows = new Map(findings.map((r) => [r.from ?? r.id, r]));
  return source.flatMap((f) => {
    const row = rows.get(f.id);
    if (!row) return [];
    const { exception: _fixtureException, ...rest } = f;
    void _fixtureException;
    const exception = row.state === 'normal' ? undefined : (exceptions[row.id] ?? f.exception);
    return [{ ...rest, ...(row.id !== f.id ? { id: row.id, category: row.id.slice(0, row.id.indexOf('-')) as Category } : {}), severity: row.severity, state: row.state, ...(exception ? { exception } : {}) }];
  });
}

/** Legacy enrichment marker: the first recommendation is the AI remediation summary. */
export const isEnriched = (f: { recommendations: readonly string[] }): boolean => (f.recommendations[0] ?? '').startsWith(AI_RECS_MARK);

/** Which findings batch enrichment works on: they need recommendations, and skip ones already summarised or only holding the generic fallback (findings.js 1993-2003, wizi.js 2494). */
export function enrichable(f: { recommendations: readonly string[] }): boolean {
  if (f.recommendations.length === 0) return false;
  if (isEnriched(f)) return false;
  if (f.recommendations.length === 1 && (f.recommendations[0] ?? '').startsWith('לטפל בממצא')) return false;
  return true;
}

export const isDismissed = (f: { state: FindingState }): boolean => f.state !== 'normal';

/* ------------------------------------------------------------------ filters */
export type FindingView = 'all' | 'hidden' | 'acknowledged' | 'excluded';
export const PAGE_SIZES = [25, 50, 100, 0] as const;

export interface Filters {
  query: string;
  severities: Severity[];
  categories: Category[];
  owner: string;
  view: FindingView;
  /** Only findings that matched Product Memory loosely. */
  loose: boolean;
  /** 0 = all rows (virtualised list, no paging). */
  pageSize: number;
}

export const EMPTY_FILTERS: Filters = { query: '', severities: [], categories: [], owner: '', view: 'all', loose: false, pageSize: 0 };

const haystacks = new WeakMap<WorkFinding, string>();
/** The lower-cased text a search matches (id, title, owner, description), built once per row object. */
function haystack(f: WorkFinding): string {
  let h = haystacks.get(f);
  if (h === undefined) {
    h = `${f.id} ${f.title} ${f.owner} ${f.description}`.toLowerCase();
    haystacks.set(f, h);
  }
  return h;
}

/** `all` hides acknowledged findings (they are hidden everywhere unless asked for), like the legacy list. */
export function applyFilters(list: readonly WorkFinding[], f: Filters, opts: { ignoreChips?: boolean } = {}): WorkFinding[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((x) => {
    if (f.view === 'all' && x.state === 'acknowledged') return false;
    if (f.view === 'hidden' && x.state === 'normal') return false;
    if (f.view === 'acknowledged' && x.state !== 'acknowledged') return false;
    if (f.view === 'excluded' && x.state !== 'excluded') return false;
    if (f.loose && !x.looseMatch) return false;
    if (f.owner && x.owner !== f.owner) return false;
    if (!opts.ignoreChips) {
      if (f.severities.length && !f.severities.includes(x.severity)) return false;
      if (f.categories.length && !f.categories.includes(x.category)) return false;
    }
    if (q && !haystack(x).includes(q)) return false;
    return true;
  });
}

/** Number of non-default filters (the "clear filters" button and the active-filter summary). */
export function activeFilterCount(f: Filters): number {
  return (f.query.trim() ? 1 : 0) + f.severities.length + f.categories.length + (f.owner ? 1 : 0) + (f.view !== 'all' ? 1 : 0) + (f.loose ? 1 : 0);
}

/** Filter groups in use (severity, category, owner, view, loose): the badge on the Filters button and the chip line. Search is not a group. */
export function activeFilterGroups(f: Filters): number {
  return (f.severities.length ? 1 : 0) + (f.categories.length ? 1 : 0) + (f.owner ? 1 : 0) + (f.view !== 'all' ? 1 : 0) + (f.loose ? 1 : 0);
}

const collator = new Intl.Collator(undefined, { numeric: true });

/** Same ordering the grid applies per column (used to sort BEFORE paging so a page is a slice of the sorted list). Keys are computed once per row, not per comparison (3,000 rows: ~10 ms). */
export function sortRows(rows: readonly WorkFinding[], sorting: ReadonlyArray<{ id: string; desc: boolean }>): WorkFinding[] {
  const s = sorting[0];
  if (!s) return [...rows];
  const dir = s.desc ? -1 : 1;
  if (s.id === 'severity' || s.id === 'priority') {
    const rank = (f: WorkFinding): number => (s.id === 'severity' ? SEVERITY_RANK[f.severity] : priorityRank(f.priority));
    return rows.map((f) => ({ f, k: rank(f) })).sort((a, b) => dir * (a.k - b.k)).map((x) => x.f);
  }
  const key = (f: WorkFinding): string => (s.id === 'title' ? f.title.toLowerCase() : s.id === 'owner' ? f.owner : s.id === 'category' ? f.category : f.id);
  return rows.map((f) => ({ f, k: key(f) })).sort((a, b) => dir * collator.compare(a.k, b.k)).map((x) => x.f);
}

/* ------------------------------------------------------------------ derived values */
/** "Risk after excluding these findings": the score before and after (dismissed findings score 0). */
export function whatIf(list: readonly WorkFinding[], ids: ReadonlySet<string>): { before: number; after: number } {
  const before = riskScore(list);
  const after = riskScore(list.map((f) => (ids.has(f.id) ? { ...f, state: 'excluded' as const } : f)));
  return { before, after };
}

/** `EAPM-024`: next free number of a category. */
export function nextId(category: Category, list: readonly { id: string }[]): string {
  let max = 0;
  for (const f of list) {
    const m = /^([A-Z]+)-(\d+)$/.exec(f.id);
    if (m && m[1] === category) max = Math.max(max, Number(m[2]));
  }
  return `${category}-${String(max + 1).padStart(3, '0')}`;
}

/**
 * Id of an EXISTING finding after its category changed (legacy findings.js 1083-1093, "edit mode: the ID follows the
 * category"): the next free number of the new category, or the original id again when the category is put back.
 */
export function idForCategory(category: Category, current: { id: string; category: Category }, list: readonly { id: string }[]): string {
  if (current.category === category) return current.id;
  return nextId(
    category,
    list.filter((f) => f.id !== current.id),
  );
}

/**
 * Bulk category change (legacy findings.js 1945-1966): every selected finding takes the new category AND the new id prefix,
 * numbered from the next free slot of that category (in list order), so ids stay unique and no other finding is renumbered.
 * Deleting never renumbers (documented drop, see the parity note: ids are referenced by duplicates, the regression table,
 * product memory and the PDF anchors).
 */
export function recategorize<T extends { id: string; category: Category }>(list: readonly T[], ids: ReadonlySet<string>, category: Category): { list: T[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>();
  // One pass: the next free number of the new category is the highest one in use (renamed findings take the following ones in list order).
  let max = 0;
  for (const f of list) {
    const m = /^([A-Z]+)-(\d+)$/.exec(f.id);
    if (m && m[1] === category) max = Math.max(max, Number(m[2]));
  }
  const next = list.map((f) => {
    if (!ids.has(f.id) || f.category === category) return f;
    max += 1;
    const id = `${category}-${String(max).padStart(3, '0')}`;
    idMap.set(f.id, id);
    return { ...f, id, category };
  });
  return { list: next, idMap };
}

/**
 * The Golden 5, EXACTLY as the report builder picks it (legacy export.js `buildGolden5Html`, decision 4: automatic, no input):
 * findings without an active exception (so neither excluded, acknowledged nor temporary), stable-sorted by severity weight
 * (critical first) in LIST order, top 5. The preview must equal the PDF, so no extra tie-breaker is applied here.
 */
export function pickGolden5(list: readonly { id: string; severity: Severity; state: FindingState }[], count = 5): string[] {
  // One selector for the rail, Review, Export and the PDF (lib/report/html/golden5.ts, golden-tested against the legacy builder):
  // only the shape is adapted here (a finding with any state other than `normal` has an active exception).
  return selectGolden5(list.map((f) => ({ id: f.id, severity: f.severity, exception: { active: f.state !== 'normal' } })))
    .slice(0, count)
    .map((f) => f.id);
}

/** Text of "copy finding" (legacy findings.js 499-530): id, title, severity, category, description, impact and recommendations, labelled in the UI language. */
export function findingCopyText(f: Pick<WorkFinding, 'id' | 'title' | 'severity' | 'category' | 'description' | 'impact' | 'recommendations'>, t: (key: MessageKey) => string): string {
  return [
    `${t('scr.report-findings.copy.id')}: ${f.id}`,
    `${t('scr.report-findings.copy.title')}: ${f.title}`,
    `${t('scr.report-findings.copy.severity')}: ${t(`severity.${f.severity}` as MessageKey)}`,
    `${t('scr.report-findings.copy.category')}: ${f.category}`,
    `${t('scr.report-findings.copy.description')}: ${f.description}`,
    `${t('scr.report-findings.copy.impact')}: ${f.impact}`,
    `${t('scr.report-findings.copy.recommendations')}: ${f.recommendations.join('; ')}`,
  ].join('\n');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p.charAt(0))
    .join('');
}

/* ------------------------------------------------------------------ workspace state */
type Action =
  | { type: 'replace'; list: WorkFinding[] }
  | { type: 'patch'; ids: readonly string[]; patch: Partial<WorkFinding> }
  | { type: 'patchEach'; ids: readonly string[]; patch: (f: WorkFinding) => Partial<WorkFinding> }
  | { type: 'dismiss'; ids: readonly string[]; kind: ExceptionKind; reason: string; at: string }
  | { type: 'restore'; ids: readonly string[]; at: string }
  | { type: 'remove'; ids: readonly string[] }
  | { type: 'upsert'; finding: WorkFinding };

const STATE_OF_KIND: Record<ExceptionKind, FindingState> = { exclude: 'excluded', acknowledge: 'acknowledged', temporary: 'temporary' };

function reducer(list: WorkFinding[], a: Action): WorkFinding[] {
  switch (a.type) {
    case 'replace':
      return a.list;
    case 'patch': {
      const set = new Set(a.ids);
      return list.map((f) => (set.has(f.id) ? { ...f, ...a.patch } : f));
    }
    case 'patchEach': {
      const set = new Set(a.ids);
      return list.map((f) => (set.has(f.id) ? { ...f, ...a.patch(f) } : f));
    }
    case 'dismiss': {
      const set = new Set(a.ids);
      return list.map((f) =>
        set.has(f.id)
          ? {
              ...f,
              // An explicit user action settles the loose match and makes the "was temporary last time" reminder stale (findings.js 595-610).
              looseMatch: false,
              wasTempActioned: false,
              state: STATE_OF_KIND[a.kind],
              exception: { kind: a.kind, reason: a.reason, by: CURRENT_USER, date: a.at.slice(0, 10) },
              history: [{ id: `${f.id}-h${f.history.length}`, at: a.at, by: CURRENT_USER, kind: a.kind, reason: a.reason }, ...f.history],
            }
          : f,
      );
    }
    case 'restore': {
      const set = new Set(a.ids);
      return list.map((f) => {
        if (!set.has(f.id)) return f;
        const { exception: _removed, ...rest } = f;
        void _removed;
        return { ...rest, looseMatch: false, state: 'normal' as const, history: [{ id: `${f.id}-h${f.history.length}`, at: a.at, by: CURRENT_USER, kind: 'restore' as const, reason: '' }, ...f.history] };
      });
    }
    case 'remove': {
      const set = new Set(a.ids);
      return list.filter((f) => !set.has(f.id));
    }
    case 'upsert': {
      const i = list.findIndex((f) => f.id === a.finding.id);
      if (i < 0) return [a.finding, ...list];
      const next = [...list];
      next[i] = a.finding;
      return next;
    }
  }
}

export interface Workspace {
  findings: WorkFinding[];
  replace: (list: WorkFinding[]) => void;
  patch: (ids: readonly string[], patch: Partial<WorkFinding>) => void;
  dismiss: (ids: readonly string[], kind: ExceptionKind, reason: string, at: string) => void;
  restore: (ids: readonly string[], at: string) => void;
  remove: (ids: readonly string[]) => void;
  upsert: (finding: WorkFinding) => void;
  /** Patch every id with its OWN patch in ONE write (bulk edits over thousands of rows). */
  patchEach: (ids: readonly string[], patch: (f: WorkFinding) => Partial<WorkFinding>) => void;
  /** LIVE only: immediate deep clone inserted after the original (legacy duplicate); returns the clone's id. */
  duplicate?: (id: string) => string | null;
  /** LIVE only: explicit "Renumber ids" (legacy `reorderFindingIds`); returns old id -> new id for the ids that changed. */
  renumber?: () => Map<string, string>;
}

/** Rows that are already `WorkFinding`s (the live document's view): no fixture-derived additions (`toWork` adds mock notes by id). */
export const asWork = (f: Finding): WorkFinding => f as WorkFinding;

/** Local, client-only copy of the report findings with the edit operations the screen needs. `convert` defaults to the mock `toWork`. */
export function useWorkspace(initial: readonly Finding[], convert: (f: Finding) => WorkFinding = toWork): Workspace {
  const [findings, dispatch] = useReducer(reducer, initial, (src) => src.map(convert));
  return {
    findings,
    replace: useCallback((list) => dispatch({ type: 'replace', list }), []),
    patch: useCallback((ids, patch) => dispatch({ type: 'patch', ids, patch }), []),
    patchEach: useCallback((ids, patch) => dispatch({ type: 'patchEach', ids, patch }), []),
    dismiss: useCallback((ids, kind, reason, at) => dispatch({ type: 'dismiss', ids, kind, reason, at }), []),
    restore: useCallback((ids, at) => dispatch({ type: 'restore', ids, at }), []),
    remove: useCallback((ids) => dispatch({ type: 'remove', ids }), []),
    upsert: useCallback((finding) => dispatch({ type: 'upsert', finding }), []),
  };
}

/** The five stored priority tiers (legacy Hebrew strings); display via `priorityCode` / `priorityLabel` (src/lib/priority.ts). */
export const PRIORITY_OPTIONS: readonly Priority[] = PRIORITY_VALUES;

export const KIND_LABEL: Record<ExceptionKind, MessageKey> = {
  exclude: 'scr.report-findings.dismiss.exclude',
  acknowledge: 'scr.report-findings.dismiss.acknowledge',
  temporary: 'scr.report-findings.dismiss.temporary',
};

/** Estimated page count of the PDF (the calibrated formula shared with the Export page; acknowledged findings are not printed). */
export function estimatePages(list: readonly { state: FindingState; severity: Severity }[], golden5 = true): number {
  return estimateReportPages(list.filter((f) => f.state !== 'acknowledged').length, golden5);
}
