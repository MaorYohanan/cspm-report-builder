import { useCallback, useMemo } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { pickByMode, useDataMode } from '../../api/dataMode';
import { reportStoreFor, useLiveWorkFindings, useReportDoc } from '../../data/report/hooks';
import { DEFAULT_EXPORT_PREFS, readExportPrefs, writeExportPrefs } from '../../lib/report/defaults';
import type { MessageKey } from '../../i18n';
import { REPORT, type ExceptionInfo, type Finding, type KeyTopic } from '../../mocks';
import { INITIAL_DUPLICATES, INITIAL_EXCEPTIONS, INITIAL_SLIM, INITIAL_UNMATCHED, asFindings, slimOf, type SlimFinding } from '../../mocks/ext-report-flow';
import { completeness, initialDetails } from '../report/_parts/detailsModel';

/**
 * The mock "current report" store: ONLY what the report card and the readiness model need, so the four steps tell one
 * story (excluding a finding in Findings changes the risk score in the rail, on Review and on Export without a reload).
 * Screens WRITE here (Findings: dismissals; Details: completeness; Review: summary, topics, baseline); the card, the
 * strip markers, the Back/Next hint, the Overview card and Export's blockers all READ the same values through
 * `useReportReadiness`. Persisted in sessionStorage so a route change (each route is its own shell) keeps it; the mock
 * has no backend, so closing the tab starts over. `resetReportStore()` is the test and "new report" helper.
 */
export interface MissingField {
  key: string;
  label: MessageKey;
}

/**
 * THE export options, shared by Details (report language), Review and Export: they all read and write THESE values, so a
 * choice made in one step is the one the PDF / HTML / ZIP uses. Defaults are the legacy ones (export.js: Golden 5 on,
 * severity sort off, language he; the regression chapter has no toggle in legacy and is included whenever a baseline exists).
 */
export interface ExportOptions {
  /** Language of the generated report (`export-pdf-lang`). */
  language: 'he' | 'en';
  /** Sort findings by severity in the report (`export-severity-sort-enabled`, default off). */
  severitySort: boolean;
  /** Include the automatic top-5 chapter (`export-golden5-enabled`, default on). */
  golden5: boolean;
  /** Include the regression / trend chapter when a baseline version exists (legacy: always on). */
  regressionChapter: boolean;
}

// TODO(area-agent A18, C1): Details, Review and Export still keep their own copies of these controls; remove them and read useExportOptions().
export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { language: 'he', severitySort: false, golden5: true, regressionChapter: true };

export interface ReportFlowState {
  /** One slim row per finding of the report (severity and state are what the risk score reads). */
  findings: SlimFinding[];
  /** Why a finding is dismissed (so the Findings workspace can restore the reason text after a route change). */
  exceptions: Record<string, ExceptionInfo>;
  /** Findings that matched Product Memory only loosely and wait for a decision. */
  unmatched: number;
  /** Suspected duplicate pairs still waiting for a decision. */
  duplicates: number;
  /** Required Details fields that are still empty. */
  detailsMissing: MissingField[];
  /** JSON of the Details form (opaque to the store; Details owns the shape) so the form survives a route change. */
  detailsDraft: string | null;
  client: string;
  version: string;
  /** Executive summary text (null = the fixture text) and whether the user approved it. */
  summaryText: string | null;
  summaryApproved: boolean;
  topics: KeyTopic[] | null;
  baselineChosen: boolean;
  /** The single copy of the export options (see `ExportOptions`). */
  exportOptions: ExportOptions;
}

interface Actions {
  /** Mirror of the Findings workspace list. */
  syncFindings: (list: ReadonlyArray<Pick<Finding, 'id' | 'severity' | 'state' | 'exception'>>) => void;
  setUnmatched: (n: number) => void;
  setDuplicates: (n: number) => void;
  setDetails: (patch: { missing: MissingField[]; client: string; version: string; draft: string }) => void;
  setSummary: (text: string) => void;
  setSummaryApproved: (approved: boolean) => void;
  setTopics: (topics: KeyTopic[]) => void;
  setBaselineChosen: (chosen: boolean) => void;
  setExportOptions: (patch: Partial<ExportOptions>) => void;
}

const STORAGE_KEY = 'cspm2_report_flow';

export function initialReportState(): ReportFlowState {
  return {
    findings: INITIAL_SLIM.map((f) => ({ ...f })),
    exceptions: { ...INITIAL_EXCEPTIONS },
    unmatched: INITIAL_UNMATCHED,
    duplicates: INITIAL_DUPLICATES,
    detailsMissing: completeness(initialDetails()).missing.map(({ key, label }) => ({ key, label })),
    detailsDraft: null,
    client: REPORT.client,
    version: REPORT.version,
    summaryText: null,
    summaryApproved: false,
    topics: null,
    baselineChosen: true,
    exportOptions: { ...DEFAULT_EXPORT_OPTIONS },
  };
}

export const useReportStore = create<ReportFlowState & Actions>()(
  persist(
    (set) => ({
      ...initialReportState(),
      syncFindings: (list) =>
        set((s) => {
          const findings = list.map(slimOf);
          const exceptions: Record<string, ExceptionInfo> = {};
          for (const f of list) if (f.exception && f.state !== 'normal') exceptions[f.id] = f.exception;
          // Skip the write when nothing changed (the workspace calls this after every render of its list).
          const same = findings.length === s.findings.length && findings.every((f, i) => f.id === s.findings[i]?.id && f.severity === s.findings[i]?.severity && f.state === s.findings[i]?.state);
          return same && JSON.stringify(exceptions) === JSON.stringify(s.exceptions) ? s : { findings, exceptions };
        }),
      setUnmatched: (unmatched) => set((s) => (s.unmatched === unmatched ? s : { unmatched })),
      setDuplicates: (duplicates) => set((s) => (s.duplicates === duplicates ? s : { duplicates })),
      setDetails: ({ missing, client, version, draft }) =>
        set((s) => (JSON.stringify(s.detailsMissing) === JSON.stringify(missing) && s.client === client && s.version === version && s.detailsDraft === draft ? s : { detailsMissing: missing, client, version, detailsDraft: draft })),
      setSummary: (summaryText) => set((s) => (s.summaryText === summaryText ? s : { summaryText })),
      setSummaryApproved: (summaryApproved) => set((s) => (s.summaryApproved === summaryApproved ? s : { summaryApproved })),
      setTopics: (topics) => set({ topics }),
      setBaselineChosen: (baselineChosen) => set((s) => (s.baselineChosen === baselineChosen ? s : { baselineChosen })),
      setExportOptions: (patch) => set((s) => ((Object.keys(patch) as Array<keyof ExportOptions>).every((k) => s.exportOptions[k] === patch[k]) ? s : { exportOptions: { ...s.exportOptions, ...patch } })),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        findings: s.findings,
        exceptions: s.exceptions,
        unmatched: s.unmatched,
        duplicates: s.duplicates,
        detailsMissing: s.detailsMissing,
        detailsDraft: s.detailsDraft,
        client: s.client,
        version: s.version,
        summaryText: s.summaryText,
        summaryApproved: s.summaryApproved,
        topics: s.topics,
        baselineChosen: s.baselineChosen,
        exportOptions: s.exportOptions,
      }),
      // A state persisted before the slice existed has no exportOptions: merge so the defaults stay.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ReportFlowState>;
        return { ...current, ...saved, exportOptions: { ...current.exportOptions, ...(saved.exportOptions ?? {}) } };
      },
    },
  ),
);

/**
 * LIVE export preferences: Golden 5 and severity sort are the legacy `export-*` localStorage keys (byte-compatible, so the legacy
 * app reads them), the language IS `meta.reportLang` of the working report (also remembered under `export-pdf-lang`, as legacy
 * does), the regression chapter has no legacy key and lives in memory only.
 */
interface LivePrefs {
  golden5: boolean;
  severitySort: boolean;
  regressionChapter: boolean;
}
const readLivePrefs = (): LivePrefs => {
  try {
    const p = readExportPrefs(window.localStorage);
    return { golden5: p.golden5, severitySort: p.severitySort, regressionChapter: true };
  } catch {
    return { golden5: DEFAULT_EXPORT_PREFS.golden5, severitySort: DEFAULT_EXPORT_PREFS.severitySort, regressionChapter: true };
  }
};
const useLivePrefs = create<LivePrefs>(() => readLivePrefs());

/** The export options (language, severity sort, Golden 5, regression chapter) and their setter: use this in Details, Review and Export. */
export function useExportOptions(): [ExportOptions, (patch: Partial<ExportOptions>) => void] {
  const mode = useDataMode();
  const mockOptions = useReportStore((s) => s.exportOptions);
  const setMock = useReportStore((s) => s.setExportOptions);
  const livePrefs = useLivePrefs();
  const reportLang = useReportDoc((s) => s.meta.reportLang);
  const live = useMemo<ExportOptions>(() => ({ ...livePrefs, language: reportLang === 'en' ? 'en' : 'he' }), [livePrefs, reportLang]);
  const setLive = useCallback((patch: Partial<ExportOptions>) => {
    const { language, ...prefs } = patch;
    if (Object.keys(prefs).length > 0) {
      useLivePrefs.setState(prefs);
      try {
        writeExportPrefs(window.localStorage, { ...(prefs.golden5 !== undefined ? { golden5: prefs.golden5 } : {}), ...(prefs.severitySort !== undefined ? { severitySort: prefs.severitySort } : {}) });
      } catch {
        /* storage unavailable: the choice stays for this session */
      }
    }
    if (language) {
      reportStoreFor('live').getState().setMeta({ reportLang: language });
      try {
        writeExportPrefs(window.localStorage, { pdfLang: language });
      } catch {
        /* storage unavailable */
      }
    }
  }, []);
  return pickByMode(mode, [mockOptions, setMock], [live, setLive]);
}

/** Back to the fixture state, in memory and in sessionStorage (tests, "New report"). */
export function resetReportStore(): void {
  useReportStore.setState(initialReportState());
  useLivePrefs.setState(readLivePrefs());
  // setState re-wrote the key through persist; remove it so a fresh load starts from the fixtures.
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/**
 * The report's findings as the Findings workspace should START from: the fixtures with the state the user already gave
 * them in this session (dismissed, restored, severity changed), minus deleted ones.
 */
export function seedFindings(source: readonly Finding[]): Finding[] {
  const { findings, exceptions } = useReportStore.getState();
  const rows = new Map(findings.map((r) => [r.id, r]));
  return source.flatMap((f) => {
    const row = rows.get(f.id);
    if (!row) return [];
    const { exception: _fixtureException, ...rest } = f;
    void _fixtureException;
    const exception = row.state === 'normal' ? undefined : (exceptions[f.id] ?? f.exception);
    return [{ ...rest, severity: row.severity, state: row.state, ...(exception ? { exception } : {}) }];
  });
}

/**
 * The findings the card and the readiness model look at (the Wiz import and the screens in `?state=empty` see none).
 * MOCK: the slim rows of the mock flow store. LIVE: the working report document (`data/report`), which starts EMPTY: a live page
 * never shows fixture findings. Both hooks always run (hook order never depends on the mode).
 */
export function useReportFindings(empty = false): Finding[] {
  const mode = useDataMode();
  const rows = useReportStore((s) => s.findings);
  const liveRows = useLiveWorkFindings(mode === 'live');
  const mock = useMemo(() => (empty ? [] : asFindings(rows)), [rows, empty]);
  const live = useMemo<Finding[]>(() => (empty ? [] : liveRows), [liveRows, empty]);
  return pickByMode(mode, mock, live);
}
