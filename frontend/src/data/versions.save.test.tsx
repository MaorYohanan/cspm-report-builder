import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixtureBody, liveRoutes } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import type { VersionSummaryRaw } from '../api/types';
import { liveReportDoc, registerWorkingReportSource } from './report';
import { isNoWorkingReport, useVersions } from './versions';

/*
 * The live save through the registered working report: the snapshot is `buildSnapshot(doc, 'version')`, an empty report is refused
 * before any request, and a second call while the first is on the wire joins it (one POST, one answer).
 */
let api: FetchMock;
let unregister: () => void;
const PATH = '/api/products/product-b/versions';

beforeEach(() => {
  localStorage.clear();
  liveReportDoc.getState().reset();
  unregister = registerWorkingReportSource();
});
afterEach(() => {
  unregister();
  api?.restore();
  liveReportDoc.getState().reset();
});

const created = (version: string): VersionSummaryRaw => ({ ...fixtureBody<VersionSummaryRaw>('versions.post.201'), version });
function setup(extra: readonly MockRoute[] = []) {
  api = installFetchMock(liveRoutes({ extra }));
  const { wrapper } = hookWrapper('live');
  return renderHook(() => useVersions('product-b'), { wrapper });
}
const seed = () =>
  liveReportDoc.getState().loadSnapshot({ version: 1, meta: { client: 'Synthetic Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' }, findings: [{ id: 'F-1', title: 'Synthetic', severity: 'high', category: 'CSPM', _ruleKey: 'rule-a' }] }, 'file');

describe('useVersions live save with the registered working report', () => {
  it('an empty report is refused before any request (NoWorkingReportError)', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await expect(result.current.actions.save('minor', '')).rejects.toSatisfy(isNoWorkingReport);
    expect(api.callsTo('POST', PATH)).toHaveLength(0);
  });

  it('two saves while the first is on the wire send ONE request and share the answer', async () => {
    seed();
    const { result } = setup([{ method: 'POST', url: PATH, status: 201, body: created('1.2'), delayMs: 60 }]);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const [a, b] = await Promise.all([result.current.actions.save('minor', 'n'), result.current.actions.save('minor', 'n')]);
    expect(a).toEqual({ version: '1.2' });
    expect(b).toEqual({ version: '1.2' });
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
    // afterwards a new save is a new request
    await result.current.actions.save('minor', 'n');
    expect(api.callsTo('POST', PATH)).toHaveLength(2);
  });

  it('two publishes of one version send ONE request', async () => {
    seed();
    const { result } = setup([{ method: 'POST', url: `${PATH}/1.2/publish`, body: created('1.2'), delayMs: 60 }]);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await Promise.all([result.current.actions.publish('1.2'), result.current.actions.publish('1.2')]);
    expect(api.callsTo('POST', `${PATH}/1.2/publish`)).toHaveLength(1);
  });
});
