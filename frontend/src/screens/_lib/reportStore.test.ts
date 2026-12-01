import { beforeEach, describe, expect, it } from 'vitest';
import { FINDINGS, countBySeverity, riskScore } from '../../mocks';
import { asFindings } from '../../mocks/ext-report-flow';
import { resetReportStore, seedFindings, useReportStore } from './reportStore';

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
