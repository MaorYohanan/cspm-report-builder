import { beforeEach, describe, expect, it } from 'vitest';
import { FINDINGS, countBySeverity, riskScore } from '../../mocks';
import { asFindings } from '../../mocks/ext-report-flow';
import { DEFAULT_EXPORT_OPTIONS, resetReportStore, seedFindings, useExportOptions, useReportStore } from './reportStore';
import { act, renderHook } from '@testing-library/react';

const STORAGE_KEY = 'cspm2_report_flow';
const state = () => useReportStore.getState();

beforeEach(() => resetReportStore());

describe('report store', () => {
  it('starts from the fixtures: score 55, 31 findings count, no dismissal changed', () => {
    expect(riskScore(asFindings(state().findings))).toBe(55);
    expect(state().findings).toHaveLength(FINDINGS.length);
    expect(seedFindings(FINDINGS).map((f) => f.state)).toEqual(FINDINGS.map((f) => f.state));
  });

  it('syncFindings mirrors a dismissal: the risk score and severity counts derive from it, the reason is kept', () => {
    const list = FINDINGS.map((f) => (f.id === 'EAPM-003' ? { ...f, state: 'excluded' as const, exception: { kind: 'exclude' as const, reason: 'accepted', by: 'x', date: '2026-11-30' } } : f));
    state().syncFindings(list);
    const rows = asFindings(state().findings);
    expect(riskScore(rows)).toBe(51); // a critical finding is worth 4 points
    expect(countBySeverity(rows, 'scoring').critical).toBe(2);
    expect(state().exceptions['EAPM-003']?.reason).toBe('accepted');
  });

  it('seedFindings gives the Findings workspace its starting list back: dismissed stay dismissed, restored come back, deleted are gone', () => {
    const list = FINDINGS.filter((f) => f.id !== 'SECR-001').map((f) => (f.id === 'EAPM-003' ? { ...f, state: 'excluded' as const } : f.id === 'SECR-004' ? { ...f, state: 'normal' as const } : f));
    state().syncFindings(list);
    const seed = seedFindings(FINDINGS);
    expect(seed.find((f) => f.id === 'EAPM-003')?.state).toBe('excluded');
    expect(seed.find((f) => f.id === 'SECR-004')?.state).toBe('normal');
    expect(seed.some((f) => f.id === 'SECR-001')).toBe(false);
    expect(seed).toHaveLength(FINDINGS.length - 1);
  });

  it('persists in sessionStorage (a route change remounts the whole shell) and the reset helper clears memory and storage', () => {
    state().setSummaryApproved(true);
    state().setUnmatched(1);
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as { state?: { summaryApproved?: boolean; unmatched?: number } };
    expect(saved.state).toMatchObject({ summaryApproved: true, unmatched: 1 });
    resetReportStore();
    expect(state().summaryApproved).toBe(false);
    expect(state().unmatched).toBe(4);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('writes that change nothing do not notify subscribers', () => {
    let calls = 0;
    const off = useReportStore.subscribe(() => (calls += 1));
    state().setUnmatched(state().unmatched);
    state().setSummaryApproved(state().summaryApproved);
    state().syncFindings(FINDINGS);
    off();
    expect(calls).toBe(0);
  });
});

describe('export options slice (one copy for Details, Review and Export)', () => {
  it('starts from the legacy defaults: he, severity sort off, Golden 5 on, regression chapter on', () => {
    expect(state().exportOptions).toEqual({ language: 'he', severitySort: false, golden5: true, regressionChapter: true });
    expect(state().exportOptions).toEqual(DEFAULT_EXPORT_OPTIONS);
  });

  it('two readers see the SAME values: a write made through one is visible in the other without a reload', () => {
    const details = renderHook(() => useExportOptions());
    const review = renderHook(() => useExportOptions());
    const exporter = renderHook(() => useExportOptions());
    act(() => details.result.current[1]({ language: 'en' }));
    act(() => review.result.current[1]({ golden5: false }));
    act(() => exporter.result.current[1]({ severitySort: true }));
    for (const r of [details, review, exporter]) expect(r.result.current[0]).toEqual({ language: 'en', severitySort: true, golden5: false, regressionChapter: true });
  });

  it('a patch only changes the keys it names, and an identical write does not notify', () => {
    state().setExportOptions({ regressionChapter: false });
    expect(state().exportOptions).toEqual({ ...DEFAULT_EXPORT_OPTIONS, regressionChapter: false });
    let calls = 0;
    const off = useReportStore.subscribe(() => (calls += 1));
    state().setExportOptions({ regressionChapter: false, language: 'he' });
    off();
    expect(calls).toBe(0);
  });

  it('is persisted with the rest of the store, resets with it, and a state saved before the slice existed keeps the defaults', async () => {
    state().setExportOptions({ language: 'en' });
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as { state?: { exportOptions?: unknown } };
    expect(saved.state?.exportOptions).toMatchObject({ language: 'en' });
    resetReportStore();
    expect(state().exportOptions.language).toBe('he');

    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { summaryApproved: true }, version: 1 }));
    await useReportStore.persist.rehydrate();
    expect(state().summaryApproved).toBe(true);
    expect(state().exportOptions).toEqual(DEFAULT_EXPORT_OPTIONS);
  });
});
