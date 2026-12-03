import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../../data/report';
import { mockMemoryPort } from '../../../mocks/reportPorts';
import type { DuplicatePair } from '../../../api/domain';
import { messages } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import { toastSnapshot } from '../../../kit/overlays/toastStore';
import { FINDINGS } from '../../../mocks';
import { installFetchMock, type FetchMock } from '../../../test/fetchMock';
import { liveRoutes, replay } from '../../../test/fixtures';
import { hookWrapper } from '../../../test/hookWrapper';
import { mergedReason, scenarioDetect, useDuplicateActions } from './useDuplicateActions';
import type { MockFlags } from './mockFlags';
import { toWork, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

const t = (key: keyof typeof messages.he, params: Record<string, string | number> = {}) => messages.he[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));
const FLAGS: MockFlags = { hasProduct: true, hasSnapshot: true, memoryFails: false, dups: 'normal' };

const wf = (id: string, title: string, extra: Partial<WorkFinding> = {}): WorkFinding => ({ ...toWork(FINDINGS[0]!), id, title, ...extra });

function makeCtx(list: WorkFinding[], over: Partial<WorkspaceCtx> = {}) {
  const ws = { findings: list, replace: vi.fn(), patch: vi.fn(), dismiss: vi.fn(), restore: vi.fn(), remove: vi.fn(), upsert: vi.fn() };
  const ctx = {
    list,
    ws,
    byId: (id: string) => list.find((f) => f.id === id),
    active: null,
    activeId: null,
    setActiveId: vi.fn(),
    selected: new Set<string>(),
    selectedIds: [],
    setSelected: vi.fn(),
    neighbourOf: () => null,
    withUndo: vi.fn(),
    memoryLine: (m: string) => m,
    memoryCtx: { hasProduct: true },
    flags: FLAGS,
    canWrite: true,
    aiEnabled: false,
    aiModel: '',
    t: (k: never, p?: never) => t(k, p),
    tp: (k: never, c: number) => `${String(k)}:${c}`,
    n: (v: number) => String(v),
    ...over,
  } as unknown as WorkspaceCtx;
  return { ctx, ws };
}

beforeEach(() => {
  localStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  toast.dismiss();
});
afterEach(() => {
  vi.restoreAllMocks();
  toast.dismiss();
});

const lastToast = () => toastSnapshot().at(-1);

describe('availability (reason copy per case)', () => {
  const three = [wf('CSPM-001', 'a'), wf('CSPM-002', 'b'), wf('CSPM-003', 'c')];

  it('MOCK: the ?product= / ?snapshot= switches and the finding count decide', () => {
    const { wrapper } = hookWrapper('mock');
    const blocked = (flags: Partial<MockFlags>, list = three) => renderHook(() => useDuplicateActions(makeCtx(list, { flags: { ...FLAGS, ...flags } }).ctx), { wrapper }).result.current.dupBlocked;
    expect(blocked({})).toBeNull();
    expect(blocked({ hasProduct: false })).toBe('noProduct');
    expect(blocked({ hasSnapshot: false })).toBe('noSnapshot');
    expect(blocked({}, three.slice(0, 1))).toBe('tooFew');
  });

  describe('LIVE: the report product, a saved version of it and >= 2 findings', () => {
    let api: FetchMock;
    afterEach(() => api?.restore());

    it('no product -> noProduct; a product without any saved version -> noSnapshot; with versions and 1 finding -> tooFew; else available', async () => {
      api = installFetchMock([{ url: /\/api\/products\/product-empty\/versions$/, body: [] }, ...liveRoutes()]);
      const { wrapper } = hookWrapper('live');
      const view = (list: WorkFinding[]) => renderHook(() => useDuplicateActions(makeCtx(list).ctx), { wrapper });

      const none = view(three);
      expect(none.result.current.dupBlocked).toBe('noProduct');

      act(() => liveReportDoc.getState().setCtx({ productId: 'product-empty' }));
      const empty = view(three);
      await waitFor(() => expect(api.callsTo('GET', '/api/products/product-empty/versions')).toHaveLength(1));
      expect(empty.result.current.dupBlocked).toBe('noSnapshot');

      act(() => liveReportDoc.getState().setCtx({ productId: 'product-b' }));
      const saved = view(three);
      await waitFor(() => expect(saved.result.current.dupBlocked).toBeNull());
      const single = view(three.slice(0, 1));
      await waitFor(() => expect(single.result.current.dupBlocked).toBe('tooFew'));
    });

    it('the live hint says nothing about a count before the first detection', () => {
      api = installFetchMock(liveRoutes());
      const { wrapper } = hookWrapper('live');
      const { result } = renderHook(() => useDuplicateActions(makeCtx(three).ctx), { wrapper });
      expect(result.current.pairCount).toBeNull();
      expect(result.current.dupHint).toBe(t('scr.report-live-f.dup.hint.idle'));
    });
  });
});

describe('merging (mock ports)', () => {
  it('Keep removes the dropped finding, writes `deleted` "merged with X" to product memory per subscription, and says so', async () => {
    const write = vi.spyOn(mockMemoryPort, 'write');
    const dropped = wf('CSPM-002', 'Dup title', { source: 'wiz' as WorkFinding['source'], env: 'prod' });
    const list = [wf('CSPM-001', 'Dup title'), dropped];
    const { ctx, ws } = makeCtx(list);
    const { wrapper } = hookWrapper('mock');
    const { result } = renderHook(() => useDuplicateActions(ctx), { wrapper });
    act(() => result.current.keepOne('CSPM-001', 'CSPM-002'));
    expect(ws.remove).toHaveBeenCalledWith(['CSPM-002']);
    await waitFor(() => expect(lastToast()?.message).toContain(t('scr.report-findings.toast.dupRemoved', { id: 'CSPM-002' })));
    expect(write.mock.calls.length).toBeGreaterThan(0);
    for (const [productId, input] of write.mock.calls) {
      expect(productId).toBe('mock-product');
      expect(input).toMatchObject({ title: 'Dup title', reason: 'מוזג עם CSPM-001', source: 'deleted' });
    }
  });

  it('a viewer cannot merge: nothing is removed or written', () => {
    const write = vi.spyOn(mockMemoryPort, 'write');
    const { ctx, ws } = makeCtx([wf('A-1', 'x'), wf('A-2', 'x')], { canWrite: false });
    const { result } = renderHook(() => useDuplicateActions(ctx), { wrapper: hookWrapper('mock').wrapper });
    act(() => result.current.keepOne('A-1', 'A-2'));
    expect(ws.remove).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('without a product the merge still happens and the toast says nothing was remembered', async () => {
    const write = vi.spyOn(mockMemoryPort, 'write');
    const { ctx, ws } = makeCtx([wf('A-1', 'x'), wf('A-2', 'x')], { flags: { ...FLAGS, hasProduct: false }, memoryCtx: { hasProduct: false }, memoryLine: (m, notes) => `${m}|${notes.map((n) => n?.kind).join(',')}` });
    const { result } = renderHook(() => useDuplicateActions(ctx), { wrapper: hookWrapper('mock').wrapper });
    act(() => result.current.keepOne('A-1', 'A-2'));
    expect(ws.remove).toHaveBeenCalledWith(['A-2']);
    await waitFor(() => expect(lastToast()?.message).toContain('noProduct'));
    expect(write).not.toHaveBeenCalled();
  });
});

describe('merging (LIVE ports: product memory over the API)', () => {
  let api: FetchMock;
  afterEach(() => api?.restore());

  const seed = () => {
    const raw = {
      version: 1,
      meta: {},
      findings: [
        { id: 'CSPM-001', title: 'Keep me', category: 'CSPM', severity: 'high', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [] },
        { id: 'CSPM-002', title: 'Dup of 001', category: 'CSPM', severity: 'high', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [], _sourceSubscriptions: ['sub-a', 'sub-b'], _ruleKey: 'configurationfindings|rule-9' },
      ],
    };
    act(() => {
      liveReportDoc.getState().loadSnapshot(raw, 'file', { productId: 'product-b' });
    });
  };
  const POST = (call: { body: unknown }) => call.body as Record<string, unknown>;

  it('writes one `deleted` entry per contributing subscription (reason "merged with X", rule key), and Undo restores AND removes them', async () => {
    api = installFetchMock([replay('memory.post.ok', { url: /\/memory\/entry$/, method: 'POST' }), replay('memory.delete.ok', { url: /\/memory\/entry$/, method: 'DELETE' }), ...liveRoutes()]);
    seed();
    const list = [wf('CSPM-001', 'Keep me'), wf('CSPM-002', 'Dup of 001')];
    const { ctx, ws } = makeCtx(list);
    const { result } = renderHook(() => useDuplicateActions(ctx), { wrapper: hookWrapper('live').wrapper });
    act(() => result.current.keepOne('CSPM-001', 'CSPM-002'));
    expect(ws.remove).toHaveBeenCalledWith(['CSPM-002']);
    await waitFor(() => expect(api.callsTo('POST', '/api/products/product-b/memory/entry')).toHaveLength(2));
    const bodies = api.callsTo('POST', '/api/products/product-b/memory/entry').map(POST);
    expect(bodies.map((b) => b.subscription).sort()).toEqual(['sub-a', 'sub-b']);
    for (const b of bodies) expect(b).toMatchObject({ title: 'Dup of 001', reason: 'מוזג עם CSPM-001', source: 'deleted', rule_key: 'configurationfindings|rule-9' });

    await waitFor(() => expect(lastToast()?.action).toBeDefined());
    act(() => lastToast()!.action!.onClick());
    expect(ws.replace).toHaveBeenCalledWith(list);
    await waitFor(() => expect(api.callsTo('DELETE', '/api/products/product-b/memory/entry')).toHaveLength(2));
    expect(api.callsTo('DELETE', '/api/products/product-b/memory/entry').map(POST).map((b) => b.subscription).sort()).toEqual(['sub-a', 'sub-b']);
  });

  it('a failed memory write does not block the merge: the finding is gone and the user is told the memory was not updated', async () => {
    api = installFetchMock([replay('memory.post.limit-429', { url: /\/memory\/entry$/, method: 'POST' }), ...liveRoutes()]);
    seed();
    const { ctx, ws } = makeCtx([wf('CSPM-001', 'Keep me'), wf('CSPM-002', 'Dup of 001')]);
    const { result } = renderHook(() => useDuplicateActions(ctx), { wrapper: hookWrapper('live').wrapper });
    act(() => result.current.keepOne('CSPM-001', 'CSPM-002'));
    expect(ws.remove).toHaveBeenCalled();
    await waitFor(() => expect(lastToast()?.message).toBe(t('scr.report-live-f.dup.memoryFailed', { id: 'CSPM-002' })));
    expect(lastToast()?.kind).toBe('warning');
  });

  it('writes the number of actionable pairs to the document (ctx.duplicatePairs) for readiness', async () => {
    api = installFetchMock(liveRoutes());
    seed();
    const list = [wf('CSPM-001', 'Keep me'), wf('CSPM-002', 'Dup of 001')];
    const { ctx } = makeCtx(list);
    const { result, rerender } = renderHook(({ c }) => useDuplicateActions(c), { wrapper: hookWrapper('live').wrapper, initialProps: { c: ctx } });
    expect(liveReportDoc.getState().ctx.duplicatePairs ?? null).toBeNull();
    const pair = (a: string, b: string, ta: string, tb: string): DuplicatePair => ({ a: { id: a, title: ta }, b: { id: b, title: tb }, idA: a, idB: b, similarity: 0.9 });
    // one live pair + one stale pair (title changed) = 1
    act(() => result.current.onDetected([pair('CSPM-001', 'CSPM-002', 'Keep me', 'Dup of 001'), pair('CSPM-001', 'CSPM-002', 'Keep me', 'Old title')]));
    await waitFor(() => expect(liveReportDoc.getState().ctx.duplicatePairs).toBe(1));
    // after a merge removed CSPM-002 the pair is no longer actionable
    rerender({ c: makeCtx([list[0]!]).ctx });
    await waitFor(() => expect(liveReportDoc.getState().ctx.duplicatePairs).toBe(0));
    expect(result.current.pairCount).toBe(0);
  });
});

describe('mock scenarios', () => {
  const base = vi.fn(() => Promise.resolve({ kind: 'result' as const, pairs: [], warnings: ['server'], reason: null }));
  it('normal passes through; large asks first; error fails with a 502; warn prepends a warning', async () => {
    expect(scenarioDetect('normal', base, 'W')).toBe(base);
    const large = scenarioDetect('large', base, 'W');
    expect(await large({})).toMatchObject({ kind: 'confirm' });
    expect(await large({ confirmed: true })).toMatchObject({ kind: 'result' });
    await expect(scenarioDetect('error', base, 'W')({})).rejects.toMatchObject({ status: 502, kind: 'server' });
    expect(await scenarioDetect('warn', base, 'W')({})).toMatchObject({ warnings: ['W', 'server'] });
  });
  it('the stored merge reason is Hebrew like the legacy app, whatever the UI language', () => {
    expect(mergedReason('CSPM-001')).toBe('מוזג עם CSPM-001');
  });
});
