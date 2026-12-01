import { useCallback, useReducer } from 'react';
import type { MessageKey } from '../../../i18n';
import { EXTRA_NOTES } from '../../../mocks/ext-report-core';
import {
  SEVERITIES,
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
}

export function toWork(f: Finding): WorkFinding {
  const notesList: NoteItem[] = [];
  const seeded = EXTRA_NOTES[f.id] ?? [];
  if (f.notes) notesList.push({ id: `${f.id}-n0`, author: f.owner, at: f.updatedAt, text: f.notes });
  seeded.forEach((n, i) => notesList.push({ id: `${f.id}-n${i + 1}`, author: n.author, at: n.at, text: n.text }));
  const history: HistoryItem[] = f.exception ? [{ id: `${f.id}-h0`, at: `${f.exception.date}T09:00:00+02:00`, by: f.exception.by, kind: f.exception.kind, reason: f.exception.reason }] : [];
  return { ...f, evidence: [...f.evidence], notesList, history, aiEnriched: false };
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
    if (q && !`${x.id} ${x.title} ${x.owner} ${x.description}`.toLowerCase().includes(q)) return false;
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

/** Same ordering the grid applies per column (used to sort BEFORE paging so a page is a slice of the sorted list). */
export function sortRows(rows: readonly WorkFinding[], sorting: ReadonlyArray<{ id: string; desc: boolean }>): WorkFinding[] {
  const s = sorting[0];
  if (!s) return [...rows];
  const val = (f: WorkFinding): string => (s.id === 'severity' ? String(SEVERITY_RANK[f.severity]) : s.id === 'title' ? f.title.toLowerCase() : s.id === 'owner' ? f.owner : s.id === 'priority' ? f.priority : f.id);
  const dir = s.desc ? -1 : 1;
  return [...rows].sort((a, b) => dir * val(a).localeCompare(val(b), undefined, { numeric: true }));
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

const PRIORITY_RANK = (p: string): number => {
  const m = /^P(\d)$/.exec(p);
  return m ? Number(m[1]) : 9;
};

/** The auto-picked Golden 5: scoring findings by severity, then priority, then affected resources. */
export function pickGolden5(list: readonly { id: string; severity: Severity; priority: string; resourceCount: number; state: FindingState }[], count = 5): string[] {
  return list
    .filter((f) => f.state === 'normal')
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || PRIORITY_RANK(a.priority) - PRIORITY_RANK(b.priority) || b.resourceCount - a.resourceCount || a.id.localeCompare(b.id))
    .slice(0, count)
    .map((f) => f.id);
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
    case 'dismiss': {
      const set = new Set(a.ids);
      return list.map((f) =>
        set.has(f.id)
          ? {
              ...f,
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
        return { ...rest, state: 'normal' as const, history: [{ id: `${f.id}-h${f.history.length}`, at: a.at, by: CURRENT_USER, kind: 'restore' as const, reason: '' }, ...f.history] };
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
}

/** Local, client-only copy of the report findings with the edit operations the screen needs. */
export function useWorkspace(initial: readonly Finding[]): Workspace {
  const [findings, dispatch] = useReducer(reducer, initial, (src) => src.map(toWork));
  return {
    findings,
    replace: useCallback((list) => dispatch({ type: 'replace', list }), []),
    patch: useCallback((ids, patch) => dispatch({ type: 'patch', ids, patch }), []),
    dismiss: useCallback((ids, kind, reason, at) => dispatch({ type: 'dismiss', ids, kind, reason, at }), []),
    restore: useCallback((ids, at) => dispatch({ type: 'restore', ids, at }), []),
    remove: useCallback((ids) => dispatch({ type: 'remove', ids }), []),
    upsert: useCallback((finding) => dispatch({ type: 'upsert', finding }), []),
  };
}

export const PRIORITY_OPTIONS: readonly Priority[] = ['P1', 'P2', 'P3', 'P4'];

export const KIND_LABEL: Record<ExceptionKind, MessageKey> = {
  exclude: 'scr.report-findings.dismiss.exclude',
  acknowledge: 'scr.report-findings.dismiss.acknowledge',
  temporary: 'scr.report-findings.dismiss.temporary',
};

/** Estimated page count: cover, summary, risk page, then two findings per page for everything that is not dismissed. */
export function estimatePages(list: readonly { state: FindingState; severity: Severity }[]): number {
  const active = list.filter((f) => f.state === 'normal' || f.state === 'temporary');
  return 3 + SEVERITIES.reduce((sum, s) => sum + Math.ceil(active.filter((f) => f.severity === s).length / 2), 0);
}
