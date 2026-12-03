import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataModeProvider } from '../../api/dataMode';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { FINDINGS } from '../../mocks';
import { findingIndex, readinessInputs, useFinding, useFindingsList, useReadinessInputs, useReportActions, useReportMetaView, useWorkFindings } from './hooks';
import { liveReportDoc, mockReportDoc } from './instances';

const wrap = (mode: 'mock' | 'live') =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <DataModeProvider mode={mode}>{children}</DataModeProvider>;
  };

beforeEach(() => {
  localStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
});
afterEach(() => {
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
});

const raw = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'high', category: 'CSPM', owner: 'Synthetic Owner', ...over });

describe('mode picking: both instances are always subscribed, only the current one is hydrated', () => {
  it('live: starts empty and hydrates only the live instance', () => {
    const { result } = renderHook(() => useFindingsList(), { wrapper: wrap('live') });
    expect(result.current).toEqual([]);
    expect(liveReportDoc.getState().hydrated).toBe(true);
    expect(mockReportDoc.getState().hydrated).toBe(false);
  });

  it('mock: the mock document holds the fixture findings (via mocks/reportDoc) and the live one is never read', () => {
    const { result } = renderHook(() => useFindingsList(), { wrapper: wrap('mock') });
    expect(result.current).toHaveLength(FINDINGS.length);
    expect(result.current.map((f) => f.id)).toEqual(FINDINGS.map((f) => f.id));
    expect(liveReportDoc.getState().hydrated).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
  });

  it('the same component keeps its hooks when the mode differs (no hook-order error across modes)', () => {
    const live = renderHook(() => ({ f: useFindingsList(), m: useReportMetaView(), w: useWorkFindings(), r: useReadinessInputs() }), { wrapper: wrap('live') });
    const mock = renderHook(() => ({ f: useFindingsList(), m: useReportMetaView(), w: useWorkFindings(), r: useReadinessInputs() }), { wrapper: wrap('mock') });
    expect(live.result.current.f).toHaveLength(0);
    expect(mock.result.current.f).toHaveLength(FINDINGS.length);
  });

  it('a live render never contains a fixture value, even after a restore', () => {
    localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: { client: 'Synthetic Client' }, findings: [raw('LIVE-001')] }));
    const { result } = renderHook(() => ({ meta: useReportMetaView(), list: useWorkFindings() }), { wrapper: wrap('live') });
    expect(result.current.list.map((f) => f.id)).toEqual(['LIVE-001']);
    expect(result.current.meta.meta.client).toBe('Synthetic Client');
    expect(result.current.meta.origin).toBe('restored');
    expect(JSON.stringify(result.current)).not.toContain(FINDINGS[0]?.title ?? 'never');
  });
});

describe('selectors', () => {
  it('useFinding re-renders only when THAT finding changed', () => {
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().append([raw('LIVE-001'), raw('LIVE-002')]);
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;
        return useFinding('LIVE-001');
      },
      { wrapper: wrap('live') },
    );
    expect(result.current?.title).toBe('Synthetic LIVE-001');
    const base = renders;
    act(() => liveReportDoc.getState().patchFindings(['LIVE-002'], { owner: 'Someone Else' }));
    expect(renders).toBe(base);
    act(() => liveReportDoc.getState().patchFindings(['LIVE-001'], { owner: 'Changed' }));
    expect(result.current?.owner).toBe('Changed');
    expect(renders).toBeGreaterThan(base);
    expect(useFindingIdMissing()).toBeUndefined();
  });

  it('findingIndex is built once per findings array and answers by id', () => {
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().append([raw('LIVE-001'), raw('LIVE-002')]);
    const list = liveReportDoc.getState().findings;
    const a = findingIndex(list);
    expect(findingIndex(list)).toBe(a);
    expect(a.get('LIVE-002')?.title).toBe('Synthetic LIVE-002');
    expect(a.get('nope')).toBeUndefined();
  });

  it('useWorkFindings keeps the identity of unchanged rows (memoised per finding object)', () => {
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().append([raw('LIVE-001'), raw('LIVE-002')]);
    const { result } = renderHook(() => useWorkFindings(), { wrapper: wrap('live') });
    const [a, b] = result.current;
    act(() => liveReportDoc.getState().patchFindings(['LIVE-001'], { title: 'Edited' }));
    expect(result.current[1]).toBe(b);
    expect(result.current[0]).not.toBe(a);
    expect(result.current[0]?.title).toBe('Edited');
  });

  it('useReportActions gives the actions of the current mode, stable across renders', () => {
    const { result, rerender } = renderHook(() => useReportActions(), { wrapper: wrap('live') });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    act(() => result.current.setMeta({ client: 'Typed In Details' }));
    expect(liveReportDoc.getState().meta.client).toBe('Typed In Details');
    expect(mockReportDoc.getState().meta.client).not.toBe('Typed In Details');
  });
});

function useFindingIdMissing() {
  return findingIndex(liveReportDoc.getState().findings).get('missing');
}

describe('readinessInputs', () => {
  it('derives the readiness facts from the document alone', () => {
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().append([
      raw('LIVE-001', { severity: 'critical', owner: '' }),
      raw('LIVE-002', { severity: 'critical', owner: 'Synthetic Owner', exception: { active: true, reason: 'Accepted' } }),
      raw('LIVE-003', { exception: { active: true, reason: '', kind: 'acknowledge' }, _matchedLoosely: true }),
      raw('LIVE-004', { exception: { active: true, reason: '', source: 'temp_excepted' } }),
    ]);
    liveReportDoc.getState().setMeta({ client: 'Synthetic Client', execSummary: 'Text', keyTopics: 'One\n\nTwo\n', range: '01/11/2026 - ' });
    const r = readinessInputs(liveReportDoc.getState());
    expect(r.findings.map((f) => f.state)).toEqual(['normal', 'excluded', 'acknowledged', 'temporary']);
    expect(r.criticalWithoutOwner).toBe(1);
    expect(r.unmatched).toBe(1);
    expect(r.summaryPresent).toBe(true);
    expect(r.topicsCount).toBe(2);
    const missing = r.detailsMissing.map((m) => m.key);
    expect(missing).not.toContain('client');
    expect(missing).toContain('scanTo');
    expect(missing).not.toContain('scanFrom');
    expect(missing).toContain('organization');
  });

  it('a blank document is missing everything but the version and the date', () => {
    liveReportDoc.getState().hydrate();
    const r = readinessInputs(liveReportDoc.getState());
    expect(r.findings).toEqual([]);
    expect(r.summaryPresent).toBe(false);
    expect(r.detailsMissing.map((m) => m.key)).toEqual(['client', 'subscriptions', 'envs', 'consultant', 'team', 'organization', 'scanFrom', 'scanTo', 'footer', 'coverNote']);
  });
});
