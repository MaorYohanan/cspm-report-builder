import { useMemo } from 'react';
import { useStore } from 'zustand';
import { pickByMode, useDataMode, type DataMode } from '../../api/dataMode';
import type { MessageKey } from '../../i18n';
import type { DocCtx, DocFinding, DocMeta } from '../../lib/report/doc';
import { liveReportDoc, mockReportDoc } from './instances';
import type { PersistInfo, ReportDocActions, ReportDocState, ReportDocStore, ReportDocValues, ReportNotice, DocOrigin } from './store';
import { docToWork } from './workFinding';
import type { WorkFinding } from '../../screens/report/_parts/model';

/**
 * Hooks of the report document. THE rule (data/README.md): BOTH instances' hooks are always called and `pickByMode` chooses,
 * so hook order never depends on the mode; only the instance of the CURRENT mode is hydrated (a live render of a screen can
 * never touch the mock doc, and a mock render never reads localStorage).
 *
 * Selectors passed to `useReportDoc` must return STABLE references (a field of the state, or a `useMemo` of one): the findings
 * array, the meta object and the ctx object are replaced on change only, so they are.
 */

export function reportStoreFor(mode: DataMode): ReportDocStore {
  return pickByMode(mode, mockReportDoc, liveReportDoc);
}

/** The store instance of the current data mode (stable per mode). Call `api.getState().mutate(...)` for writes. */
export function useReportDocStore(): ReportDocStore {
  return reportStoreFor(useDataMode());
}

/** Selects from the current mode's document (hydrating it first, once). */
export function useReportDoc<T>(selector: (s: ReportDocState) => T): T {
  const mode = useDataMode();
  // Hydrate the instance in use BEFORE reading it, so the first render already shows the restored report (no blank flash).
  // Idempotent; a no-op after the first call. No subscriber exists yet on the very first call, so no cross-component update.
  reportStoreFor(mode).getState().hydrate();
  const mock = useStore(mockReportDoc, selector);
  const live = useStore(liveReportDoc, selector);
  return pickByMode(mode, mock, live);
}

/** The write side: actions are stable functions of the store, so this object is stable per mode. */
export function useReportActions(): ReportDocActions {
  const store = useReportDocStore();
  return store.getState();
}

/* ------------------------------------------------------------------ views */
export const useReportRev = (): number => useReportDoc((s) => s.rev);
export const useReportHydrated = (): boolean => useReportDoc((s) => s.hydrated);

/** Meta + sidecar + save status: what Details, the rail and the save indicator read. */
export interface ReportMetaView {
  meta: DocMeta;
  ctx: DocCtx;
  persist: PersistInfo;
  origin: DocOrigin;
  notices: ReportNotice[];
  rev: number;
  hydrated: boolean;
}
export function useReportMetaView(): ReportMetaView {
  const meta = useReportDoc((s) => s.meta);
  const ctx = useReportDoc((s) => s.ctx);
  const persist = useReportDoc((s) => s.persist);
  const origin = useReportDoc((s) => s.origin);
  const notices = useReportDoc((s) => s.notices);
  const rev = useReportDoc((s) => s.rev);
  const hydrated = useReportDoc((s) => s.hydrated);
  return useMemo(() => ({ meta, ctx, persist, origin, notices, rev, hydrated }), [meta, ctx, persist, origin, notices, rev, hydrated]);
}

/** Every finding of the working report, in report order (a new array only when the findings changed). */
export function useFindingsList(): DocFinding[] {
  return useReportDoc((s) => s.findings);
}

const indexCache = new WeakMap<readonly DocFinding[], Map<string, DocFinding>>();
/** id -> finding for one findings array (built once per array, O(1) lookups afterwards). */
export function findingIndex(findings: readonly DocFinding[]): Map<string, DocFinding> {
  let idx = indexCache.get(findings);
  if (!idx) {
    idx = new Map();
    for (const f of findings) if (!idx.has(f.id)) idx.set(f.id, f);
    indexCache.set(findings, idx);
  }
  return idx;
}

/** One finding by id (`undefined` when absent). Re-renders only when THAT finding's object changed. */
export function useFinding(id: string | null | undefined): DocFinding | undefined {
  return useReportDoc((s) => (id ? findingIndex(s.findings).get(id) : undefined));
}

/**
 * The LIVE document's findings as workspace rows, for a screen that renders from the mock fixtures in mock mode and from the
 * document in live mode. Hydrates the live instance only when `enabled` (never from a mock render).
 */
export function useLiveWorkFindings(enabled: boolean): WorkFinding[] {
  if (enabled) liveReportDoc.getState().hydrate();
  const findings = useStore(liveReportDoc, (s) => s.findings);
  return useMemo(() => findings.map(docToWork), [findings]);
}

/** The workspace's row model for the current document (memoised per finding object: unchanged findings keep their identity). */
export function useWorkFindings(): WorkFinding[] {
  const findings = useFindingsList();
  return useMemo(() => findings.map(docToWork), [findings]);
}

/* ------------------------------------------------------------------ readiness */
export interface DocMissingField {
  key: string;
  label: MessageKey;
}

/** The Details fields the report needs (same keys and labels as the Details screen's completeness list). */
const REQUIRED_DETAILS: ReadonlyArray<{ key: string; label: MessageKey; ok: (m: DocMeta) => boolean }> = [
  { key: 'client', label: 'scr.report-details.field.client', ok: (m) => m.client.trim() !== '' },
  { key: 'subscriptions', label: 'scr.report-details.field.subscriptions', ok: (m) => m.subscriptionIds.trim() !== '' },
  { key: 'envs', label: 'scr.report-details.field.envs', ok: (m) => m.env.trim() !== '' },
  { key: 'consultant', label: 'scr.report-details.field.consultant', ok: (m) => m.consultant.trim() !== '' },
  { key: 'team', label: 'scr.report-details.field.team', ok: (m) => m.teamName.trim() !== '' },
  { key: 'organization', label: 'scr.report-details.field.organization', ok: (m) => m.orgName.trim() !== '' },
  { key: 'reportDate', label: 'scr.report-details.field.reportDate', ok: (m) => m.reportDate.trim() !== '' },
  { key: 'scanFrom', label: 'scr.report-details.field.scanFrom', ok: (m) => m.range.split(' - ')[0]?.trim() !== '' },
  { key: 'scanTo', label: 'scr.report-details.field.scanTo', ok: (m) => (m.range.split(' - ')[1] ?? '').trim() !== '' },
  { key: 'version', label: 'scr.report-details.field.version', ok: (m) => m.reportVersion.trim() !== '' },
  { key: 'footer', label: 'scr.report-details.field.footer', ok: (m) => m.footerText.trim() !== '' },
  { key: 'coverNote', label: 'scr.report-details.field.coverNote', ok: (m) => m.coverNote.trim() !== '' },
];

/** The inputs `computeReadiness` (screens/_lib/readiness.ts) needs, derived from a document. Pure: package A passes the rest as `extra`. */
export interface DocReadinessInputs {
  findings: ReadonlyArray<{ id: string; severity: string; state: 'normal' | 'temporary' | 'acknowledged' | 'excluded' }>;
  detailsMissing: DocMissingField[];
  unmatched: number;
  summaryPresent: boolean;
  topicsCount: number;
  criticalWithoutOwner: number;
}

export function readinessInputs(doc: Pick<ReportDocValues, 'meta' | 'findings'>): DocReadinessInputs {
  const rows = doc.findings.map((f) => ({ f, work: docToWork(f) }));
  return {
    findings: rows.map(({ f, work }) => ({ id: f.id, severity: work.severity, state: work.state })),
    detailsMissing: REQUIRED_DETAILS.filter((c) => !c.ok(doc.meta)).map(({ key, label }) => ({ key, label })),
    unmatched: doc.findings.filter((f) => f._matchedLoosely).length,
    summaryPresent: doc.meta.execSummary.trim() !== '',
    topicsCount: doc.meta.keyTopics.split('\n').filter((l) => l.trim() !== '').length,
    criticalWithoutOwner: rows.filter(({ f, work }) => work.severity === 'critical' && work.state === 'normal' && f.owner.trim() === '').length,
  };
}

/** `readinessInputs` of the current document, memoised by `rev`. */
export function useReadinessInputs(): DocReadinessInputs {
  const meta = useReportDoc((s) => s.meta);
  const findings = useReportDoc((s) => s.findings);
  return useMemo(() => readinessInputs({ meta, findings }), [meta, findings]);
}
