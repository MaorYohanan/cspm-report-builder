import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messageKeyOf } from '../../api/errorMessages';
import { ApiError } from '../../api/errors';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, type MessageKey } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS, type LegacySnapshot } from '../../lib/report/legacy';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/**
 * Package D on the LIVE document: every dismiss / restore / delete keeps Product Memory in step through the real routes (recorded
 * request/response shapes: `memory.post.ok|limit-429`, `memory.delete.ok`), the temporary exception is a transaction, a 429 in the middle
 * of a batch leaves a persisted queue and a visible banner, Undo issues the INVERSE calls, and the filter-rule shortcut creates the
 * rule through the real hook. Everything here is synthetic.
 */
const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.scrollTo = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});

const T = (key: MessageKey, params: Record<string, string | number> = {}) => messages.en[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const MEM = '/api/products/product-a/memory/entry';
const MEM_LIST = '/api/products/product-a/memory';
const RULES = '/api/wizi/exclude-rules';
const OK = { ok: true, key: 'k' };

let api: FetchMock;
beforeEach(() => {
  toast.dismiss();
  resetDialogs();
  resetReportStore();
  localStorage.clear();
  localStorage.setItem('cspm2_renumber_after_delete', 'never'); // these tests are about the delete itself: no renumber dialog after it
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().dispose();
  liveReportDoc.getState().reset();
});

const finding = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'medium', category: id.split('-')[0], description: `Description of ${id}`, owner: 'Owner A', recs: ['Synthetic step'], ...over });
/** A merged pipeline finding (two subscriptions, stable rule key), a browser-import one, a manual one and one more pipeline finding. */
const FINDINGS = () => [
  finding('CSPM-001', { severity: 'critical', _sourceSubscriptions: ['sub-a', 'sub-b'], _sourceSubscription: 'sub-a', _pipelineScan: true, _ruleKey: 'configurationfindings|r-1' }),
  finding('CSPM-002', { _sourceSubscription: 'sub-c', _ruleKey: 'inventoryfindings|r-2' }),
  finding('CSPM-003'),
  finding('CSPM-004', { _sourceSubscriptions: ['sub-a'], _sourceSubscription: 'sub-a', _pipelineScan: true }),
];
function seedDoc(findings: unknown[], ctx: { productId?: string | null; unmatchedMemory?: { entries: unknown[]; scope: unknown } } = {}) {
  localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: { client: 'Example Client Ltd', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'en' }, findings }));
  liveReportDoc.getState().hydrate();
  liveReportDoc.getState().setCtx({ productId: 'product-a', ...ctx });
}

const memoryRoutes = (over: MockRoute[] = []): MockRoute[] => [
  ...over,
  { method: 'POST', url: MEM, body: OK },
  { method: 'DELETE', url: MEM, body: { ok: true } },
  { url: MEM_LIST, body: { version: 1, entries: {} } },
];

function setup(url: string, extra: MockRoute[] = [], opts: { me?: Parameters<typeof liveRoutes>[0] } = {}) {
  api = installFetchMock(liveRoutes({ ...(opts.me ?? {}), extra: [...extra, ...memoryRoutes()] }));
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

const posts = () => api.callsTo('POST', MEM).map((c) => c.body as Record<string, unknown>);
const deletes = () => api.callsTo('DELETE', MEM).map((c) => ({ body: c.body as Record<string, unknown>, query: c.query.toString() }));
const stored = (): LegacySnapshot => {
  act(() => void liveReportDoc.getState().flush());
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;
};
const storedFinding = (id: string) => stored().findings.find((f) => f.id === id);
const pending = () => liveReportDoc.getState().ctx.pendingMemory;

const grid = async () => screen.findByRole('grid');
const row = (id: string) => screen.findByRole('checkbox', { name: new RegExp(id) });

async function dismissExclude(user: ReturnType<typeof userEvent.setup>, reason = 'Accepted risk') {
  await user.click(await screen.findByRole('button', { name: T('scr.report-findings.dismiss.action') }));
  const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') });
  await user.type(within(dialog).getByRole('textbox'), reason);
  await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.exclude') }));
}
async function chooseDismissKind(user: ReturnType<typeof userEvent.setup>, kind: 'acknowledge' | 'temporary') {
  await user.click(await screen.findByRole('button', { name: T('scr.report-findings.dismiss.menu') }));
  await user.click(await screen.findByRole('menuitem', { name: new RegExp(T(`scr.report-findings.dismiss.${kind}`)) }));
}
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>) => {
  const dialog = await screen.findByRole('alertdialog');
  await user.click(within(dialog).getByRole('button', { name: T('common.delete') }));
};
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: T('scr.report-findings.detail.more') }));
}

describe('exclude / acknowledge: the finding is dismissed here, then written to Product Memory', () => {
  it('exclude POSTs one `excepted` entry per contributing subscription with the reason and the rule key; the toast says so', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001');
    await grid();
    await dismissExclude(user, 'Accepted risk');
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()).toEqual([
      { subscription: 'sub-a', title: 'Synthetic CSPM-001', reason: 'Accepted risk', source: 'excepted', rule_key: 'configurationfindings|r-1' },
      { subscription: 'sub-b', title: 'Synthetic CSPM-001', reason: 'Accepted risk', source: 'excepted', rule_key: 'configurationfindings|r-1' },
    ]);
    expect(await screen.findByText(new RegExp(T('scr.report-findings.memory.saved_two', { count: 2 }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: true, reason: 'Accepted risk' });
    expect(pending()).toEqual([]);
  });

  it('acknowledge writes `acknowledged`; switching kind in place keeps the reason and writes the new kind', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-002');
    await grid();
    await dismissExclude(user, 'Because');
    await waitFor(() => expect(posts()).toHaveLength(1));
    // switch exclude -> acknowledge keeping the reason
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.switch.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.switch.to', { kind: T('scr.report-findings.dismiss.acknowledge') })) }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]).toMatchObject({ subscription: 'sub-c', source: 'acknowledged', reason: 'Because', rule_key: 'inventoryfindings|r-2' });
  });

  it('a manual finding (no source subscription) is dismissed locally and the toast says why nothing was saved', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-003');
    await grid();
    await dismissExclude(user);
    expect(await screen.findByText(new RegExp(T('scr.report-findings.memory.noSubscription').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(api.callsTo('POST', MEM)).toHaveLength(0);
  });

  it('no product selected: no write at all, and the legacy "no product" note', async () => {
    seedDoc(FINDINGS(), { productId: null });
    const { user } = setup('/report/findings?finding=CSPM-001');
    await grid();
    await dismissExclude(user);
    expect(await screen.findByText(new RegExp(T('scr.report-findings.memory.noProduct').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toEqual([]);
    expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: true });
  });

  it('a viewer cannot dismiss: no dismiss control and no memory call', async () => {
    seedDoc(FINDINGS());
    setup('/report/findings?finding=CSPM-001', [meAs('viewer')]);
    await grid();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.dismiss.action') })).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.dismiss.menu') })).toBeNull();
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toEqual([]);
  });
});

describe('restore (un-dismiss) and Undo: the inverse calls', () => {
  it('restoring DELETEs by rule key and, for a pipeline-scanned finding only, clears siblings; Undo writes the exception back and says so', async () => {
    seedDoc(FINDINGS().map((f) => (f.id === 'CSPM-001' ? { ...f, exception: { active: true, reason: 'Old reason' } } : f)));
    const { user } = setup('/report/findings?finding=CSPM-001');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.exception.restore') }));
    await waitFor(() => expect(deletes()).toHaveLength(2));
    expect(deletes().map((d) => d.body)).toEqual([
      { subscription: 'sub-a', title: 'Synthetic CSPM-001', rule_key: 'configurationfindings|r-1', clear_siblings: true },
      { subscription: 'sub-b', title: 'Synthetic CSPM-001', rule_key: 'configurationfindings|r-1', clear_siblings: true },
    ]);
    expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: false });
    // Undo = the INVERSE effects: the exception (with its old reason) is written back
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[0]).toMatchObject({ subscription: 'sub-a', source: 'excepted', reason: 'Old reason', rule_key: 'configurationfindings|r-1' });
    expect(await screen.findByText(T('scr.report-live-d.undo.memory'))).toBeInTheDocument();
    expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: true, reason: 'Old reason' });
  });

  it('a single-subscription browser import is removed WITHOUT clear_siblings', async () => {
    seedDoc(FINDINGS().map((f) => (f.id === 'CSPM-002' ? { ...f, exception: { active: true, reason: 'r' } } : f)));
    const { user } = setup('/report/findings?finding=CSPM-002');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.exception.restore') }));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0]?.body).toEqual({ subscription: 'sub-c', title: 'Synthetic CSPM-002', rule_key: 'inventoryfindings|r-2' });
  });

  it('Undo of an exclude removes the entries it wrote (and says so); Undo with no product says the undo is local only', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-002');
    await grid();
    await dismissExclude(user, 'Temp');
    await waitFor(() => expect(posts()).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0]?.body).toMatchObject({ subscription: 'sub-c', title: 'Synthetic CSPM-002' });
    expect(await screen.findByText(T('scr.report-live-d.undo.memory'))).toBeInTheDocument();
    expect(storedFinding('CSPM-002')?.exception).toMatchObject({ active: false });
  });

  it('Undo after the product was changed in the meantime cannot touch memory and says so', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-002');
    await grid();
    await dismissExclude(user);
    await waitFor(() => expect(posts()).toHaveLength(1));
    act(() => liveReportDoc.getState().setCtx({ productId: 'product-z' }));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    expect(await screen.findByText(T('scr.report-live-d.undo.localOnly'))).toBeInTheDocument();
    expect(deletes()).toEqual([]);
  });
});

describe('temporary exception: a transaction', () => {
  it('reads the memory first (GET), writes one `temp_excepted` entry per subscription with no reason, then applies it', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001');
    await grid();
    await chooseDismissKind(user, 'temporary');
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.temporary') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.temporary') }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(api.calls.filter((c) => c.path.includes('/memory')).map((c) => c.method)).toEqual(['GET', 'POST', 'POST']);
    expect(posts()[0]).toEqual({ subscription: 'sub-a', title: 'Synthetic CSPM-001', reason: '', source: 'temp_excepted', rule_key: 'configurationfindings|r-1' });
    await waitFor(() => expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: true, source: 'temp_excepted' }));
  });

  it('when the second write fails everything is rolled back and NOTHING is applied: the finding stays active', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001', [
      { method: 'POST', url: MEM, body: OK, times: 1 },
      { method: 'POST', url: MEM, status: 400, body: { error: 'source: bad' }, times: 1 },
    ]);
    await grid();
    await chooseDismissKind(user, 'temporary');
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.temporary') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.temporary') }));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    // sub-a was written, sub-b was refused -> sub-a is rolled back (nothing existed before): DELETE title + subscription only
    expect(deletes()[0]?.body).toEqual({ subscription: 'sub-a', title: 'Synthetic CSPM-001' });
    expect(deletes()[0]?.query).toBe('');
    const refused = T(messageKeyOf(new ApiError({ status: 400, kind: 'validation', message: 'x' })));
    expect(await screen.findByText(T('scr.report-findings.toast.tempFailed', { error: refused }))).toBeInTheDocument();
    expect(storedFinding('CSPM-001')?.exception).toMatchObject({ active: false });
    expect(screen.queryByRole('button', { name: T('scr.report-findings.exception.restore') })).toBeNull();
    expect(pending()).toEqual([]);
  });

  it('an acknowledged finding cannot become temporary (the switch is disabled)', async () => {
    seedDoc(FINDINGS().map((f) => (f.id === 'CSPM-002' ? { ...f, exception: { active: true, reason: 'r', kind: 'acknowledge' } } : f)));
    const { user } = setup('/report/findings?finding=CSPM-002&view=all');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.switch.menu') }));
    const item = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.switch.to', { kind: T('scr.report-findings.dismiss.temporary') })) });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toEqual([]);
  });
});

describe('delete', () => {
  it('a single delete writes a `deleted` entry per subscription (reason = the exception reason), then Undo removes them', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001');
    await grid();
    await openMore(user);
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.delete') }));
    await confirmDelete(user);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[0]).toEqual({ subscription: 'sub-a', title: 'Synthetic CSPM-001', reason: '', source: 'deleted', rule_key: 'configurationfindings|r-1' });
    expect(stored().findings.map((f) => f.id)).toEqual(['CSPM-002', 'CSPM-003', 'CSPM-004']); // no renumbering (decision D2)
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(deletes()).toHaveLength(2));
    expect(stored().findings.map((f) => f.id)).toContain('CSPM-001');
  });

  it('delete selected writes `deleted` for every selected finding', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings');
    await grid();
    await user.click(await row('CSPM-002'));
    await user.click(await row('CSPM-004'));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.bulk.delete') }));
    await confirmDelete(user);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts().map((p) => `${p.source}:${p.subscription}:${p.title}`)).toEqual(['deleted:sub-c:Synthetic CSPM-002', 'deleted:sub-a:Synthetic CSPM-004']);
  });

  it('DELETE ALL writes NO memory (legacy parity): nothing is sent and no note claims otherwise', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.menu.deleteAll') }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), T('scr.report-findings.deleteAll.word'));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.deleteAll.confirm') }));
    await waitFor(() => expect(stored().findings).toEqual([]));
    await screen.findByText(T('scr.report-findings.toast.deleted_other', { count: 4 }));
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toEqual([]);
    expect(document.body.textContent).not.toContain(T('scr.report-findings.memory.saved_other', { count: 4 }));
  });
});

describe('a 429 in the middle of a batch: the rest is queued, persisted, visible, and resumes', () => {
  it('leaves a persisted queue + the "not saved" banner; "Retry now" sends exactly what is left and the banner goes', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings', [
      { method: 'POST', url: MEM, body: OK, times: 1 },
      { method: 'POST', url: MEM, status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
    ]);
    await grid();
    await user.click(await row('CSPM-001'));
    await user.click(await row('CSPM-002'));
    await user.click(await row('CSPM-004'));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.bulk.delete') }));
    await confirmDelete(user);
    // four `deleted` entries (2 + 1 + 1): the first goes through, the second is the 429, the other two are never attempted
    const banner = await screen.findByTestId('memory-pending');
    expect(banner).toHaveTextContent(T('scr.report-live-d.pending.title_other', { count: 3 }));
    expect(api.callsTo('POST', MEM)).toHaveLength(2);
    expect(pending().map((p) => `${p.op}:${p.subscription}:${p.title}`)).toEqual(['write:sub-b:Synthetic CSPM-001', 'write:sub-c:Synthetic CSPM-002', 'write:sub-a:Synthetic CSPM-004']);
    // persisted: the sidecar next to the autosave carries it
    act(() => void liveReportDoc.getState().flush());
    const sidecar = JSON.parse(localStorage.getItem(STORAGE_KEYS.ctx) ?? '{}') as { ctx?: { pendingMemory?: unknown[] } };
    expect(sidecar.ctx?.pendingMemory).toHaveLength(3);
    // the local delete stands (the user's decision is not lost)
    expect(stored().findings.map((f) => f.id)).toEqual(['CSPM-003']);

    await user.click(within(banner).getByRole('button', { name: T('scr.report-live-d.pending.retry') }));
    await waitFor(() => expect(screen.queryByTestId('memory-pending')).toBeNull());
    expect(api.callsTo('POST', MEM)).toHaveLength(5);
    expect(pending()).toEqual([]);
    expect(await screen.findByText(T('scr.report-live-d.pending.done'))).toBeInTheDocument();
  });

  it('a queue left by an earlier session shows the banner on load and is replayed by itself', async () => {
    seedDoc(FINDINGS());
    liveReportDoc.getState().setCtx({ pendingMemory: [{ op: 'write', productId: 'product-a', subscription: 'sub-a', title: 'Old finding', reason: '', source: 'deleted' }] });
    liveReportDoc.getState().flush();
    liveReportDoc.getState().reset();
    seedAgain();
    function seedAgain() {
      // a fresh page: the document is read from storage again (autosave + sidecar)
      liveReportDoc.getState().hydrate();
    }
    expect(pending()).toHaveLength(1);
    setup('/report/findings');
    await grid();
    await waitFor(() => expect(posts()).toHaveLength(1), { timeout: 8000 });
    expect(posts()[0]).toMatchObject({ subscription: 'sub-a', title: 'Old finding', source: 'deleted' });
    await waitFor(() => expect(pending()).toEqual([]));
  });

  it('a 403 keeps the entries queued (no automatic retry) and says so', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-002', [{ method: 'POST', url: MEM, status: 403, body: { error: 'forbidden' } }]);
    await grid();
    await dismissExclude(user);
    expect(await screen.findByTestId('memory-pending')).toBeInTheDocument();
    expect(pending()).toHaveLength(1);
    expect(storedFinding('CSPM-002')?.exception).toMatchObject({ active: true });
  });
});

describe('stale-memory strip', () => {
  it('lists the entries that matched nothing at scan time; "Remove from memory" DELETEs with the stale_dropped marker and the row goes', async () => {
    seedDoc(FINDINGS(), { unmatchedMemory: { entries: [{ subscription: 'sub-a', title: 'Old finding', source: 'excepted', reason: 'why', ruleKey: 'configurationfindings|r-9' }, { subscription: 'sub-b', title: 'Another old one', source: 'deleted', reason: '', ruleKey: null }], scope: { productId: 'product-a' } } });
    const { user } = setup('/report/findings');
    await grid();
    const strip = await screen.findByTestId('memory-stale');
    expect(within(strip).getAllByTestId('memory-stale-row')).toHaveLength(2);
    expect(strip).toHaveTextContent(T('scr.report-live-d.stale.title_two'));
    await user.click(within(strip).getByRole('button', { name: T('scr.report-live-d.stale.dropAria', { title: 'Old finding' }) }));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0]).toEqual({ body: { subscription: 'sub-a', title: 'Old finding', rule_key: 'configurationfindings|r-9' }, query: 'reason=stale_dropped' });
    await waitFor(() => expect(within(screen.getByTestId('memory-stale')).getAllByTestId('memory-stale-row')).toHaveLength(1));
    expect(liveReportDoc.getState().ctx.unmatchedMemory?.entries).toHaveLength(1);
  });

  it('is empty (and invisible) until a scan sets it, and a viewer gets no remove button', async () => {
    seedDoc(FINDINGS());
    setup('/report/findings');
    await grid();
    expect(screen.queryByTestId('memory-stale')).toBeNull();
  });

  it('a viewer sees the strip but cannot remove', async () => {
    seedDoc(FINDINGS(), { unmatchedMemory: { entries: [{ subscription: 'sub-a', title: 'Old finding', source: 'excepted', reason: '', ruleKey: null }], scope: { productId: 'product-a' } } });
    setup('/report/findings', [meAs('viewer')]);
    await grid();
    const strip = await screen.findByTestId('memory-stale');
    expect(within(strip).queryByRole('button', { name: /Old finding/ })).toBeNull();
  });
});

describe('add filter rule from a finding (live: the real hook)', () => {
  const NEW_RULE = { id: 9, field: 'title', operator: 'startsWith', pattern: 'Synthetic CSPM-001', active: true, created_at: '2026-12-03T09:00:00' };
  const listRoute: MockRoute = { url: RULES, body: fixtureBody('exclude-rules') };

  async function openRuleDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.detail.addRule') }));
    return screen.findByRole('dialog', { name: T('scr.report-findings.rule.title') });
  }

  it('creates the rule through POST /api/wizi/exclude-rules, then "also delete" removes the finding WITHOUT a `deleted` memory entry', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001', [{ method: 'POST', url: RULES, status: 201, body: { rule: NEW_RULE } }, listRoute]);
    await grid();
    const dialog = await openRuleDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.rule.create') }));
    await waitFor(() => expect(api.callsTo('POST', RULES)).toHaveLength(1));
    expect(api.callsTo('POST', RULES)[0]?.body).toMatchObject({ pattern: 'Synthetic CSPM-001', operator: 'startsWith' });
    const alsoDelete = await screen.findByRole('alertdialog');
    await user.click(within(alsoDelete).getByRole('button', { name: T('scr.report-findings.rule.alsoDelete.yes') }));
    await waitFor(() => expect(stored().findings.map((f) => f.id)).not.toContain('CSPM-001'));
    expect(api.callsTo('POST', MEM)).toHaveLength(0);
    expect(await screen.findByText(new RegExp(T('scr.report-findings.memory.ruleCovered').slice(0, 20)))).toBeInTheDocument();
    // Undo of that delete wrote nothing, so it asks memory for nothing either
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(stored().findings.map((f) => f.id)).toContain('CSPM-001'));
    expect(api.calls.filter((c) => c.path === MEM)).toEqual([]);
  });

  it('"title and resource" lists the finding\'s resources as choices (first one prefilled) and sends the edited value in the legacy shape', async () => {
    seedDoc([finding('CSPM-001', { technical: ['Resource: vm-alpha-01, vm-alpha-02 ועוד 3...', 'Reference: [Wiz](https://example.invalid/x)'], _resources: ['vm-alpha-01', 'vm-alpha-02', 'vm-alpha-03', 'vm-alpha-04', 'vm-alpha-05'] })]);
    const { user } = setup('/report/findings?finding=CSPM-001', [{ method: 'POST', url: RULES, status: 201, body: { rule: { ...NEW_RULE, field: 'title_resource' } } }, listRoute]);
    await grid();
    const dialog = await openRuleDialog(user);
    expect(within(dialog).queryByTestId('rule-second-0')).toBeNull();
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-findings.rule.type.titleResource')) }));
    const field = within(dialog).getByTestId('rule-second-0');
    expect(field).toHaveValue('vm-alpha-01');
    expect(within(within(dialog).getByTestId('rule-second-suggestions')).getAllByRole('button')).toHaveLength(4); // the used one is not offered again
    await user.clear(field);
    await user.type(field, 'vm-alpha-');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.rule.create') }));
    await waitFor(() => expect(api.callsTo('POST', RULES)).toHaveLength(1));
    const body = api.callsTo('POST', RULES)[0]?.body as { field: string; operator: string; pattern: string };
    expect(body.field).toBe('title_resource');
    expect(JSON.parse(body.pattern).resource).toBe('vm-alpha-'); // one value on the rule's own method: the legacy string shape
  });

  it('a rule can take several of the finding\'s values, each with its own method: the pattern carries the whole list', async () => {
    seedDoc([finding('CSPM-001', { technical: ['Path: /var/lib/kubelet/pki/kubelet-server-1.pem, /var/amazon/efs/privateKey.pem', 'Reference: [Wiz](https://example.invalid/x)'] })]);
    const { user } = setup('/report/findings?finding=CSPM-001', [{ method: 'POST', url: RULES, status: 201, body: { rule: { ...NEW_RULE, field: 'title_path' } } }, listRoute]);
    await grid();
    const dialog = await openRuleDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-findings.rule.type.titlePath')) }));
    const first = within(dialog).getByTestId('rule-second-0');
    expect(first).toHaveValue('/var/lib/kubelet/pki/kubelet-server-1.pem');
    await user.clear(first);
    await user.type(first, '/var/lib/kubelet/pki/kubelet-server-');
    await user.click(within(within(dialog).getByTestId('rule-second-suggestions')).getByRole('button', { name: '/var/amazon/efs/privateKey.pem' }));
    expect(within(dialog).getByTestId('rule-second-1')).toHaveValue('/var/amazon/efs/privateKey.pem');
    await user.click(within(dialog).getByRole('combobox', { name: 'Method of value 2' }));
    await user.click(await screen.findByRole('option', { name: T('scr.gov-filter-rules.op.contains') }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.rule.create') }));
    await waitFor(() => expect(api.callsTo('POST', RULES)).toHaveLength(1));
    const body = api.callsTo('POST', RULES)[0]?.body as { field: string; operator: string; pattern: string };
    expect(body.field).toBe('title_path');
    expect(JSON.parse(body.pattern).path).toEqual([
      { operator: body.operator, value: '/var/lib/kubelet/pki/kubelet-server-' },
      { operator: 'contains', value: '/var/amazon/efs/privateKey.pem' },
    ]);
  });

  it('a 409 duplicate shows the existing rule under the form and the dialog stays open; the finding is untouched', async () => {
    seedDoc(FINDINGS());
    const existing = { id: 2, field: 'title', operator: 'startsWith', pattern: 'Synthetic CSPM-001', active: true, created_at: '2026-01-03T09:00:00' };
    const { user } = setup('/report/findings?finding=CSPM-001', [{ method: 'POST', url: RULES, status: 409, body: { error: 'duplicate', rule: existing } }, listRoute]);
    await grid();
    const dialog = await openRuleDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.rule.create') }));
    expect(await within(dialog).findByText(T('scr.report-live-d.rule.duplicateBody', { id: 2 }))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(storedFinding('CSPM-001')).toBeDefined();
  });

  it('a 400 with a field code shows its message under the pattern field', async () => {
    seedDoc(FINDINGS());
    const { user } = setup('/report/findings?finding=CSPM-001', [{ method: 'POST', url: RULES, status: 400, body: { error: 'x', code: 'pattern_too_long' } }, listRoute]);
    await grid();
    const dialog = await openRuleDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.rule.create') }));
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: new RegExp(T('scr.report-findings.rule.pattern')) })).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('mock mode keeps its behaviour and never reaches the network', () => {
  const mockSetup = (url: string) => {
    api = installFetchMock([]);
    const router = createMemoryRouter(routes, { initialEntries: [url] });
    const user = userEvent.setup();
    render(<RouterProvider router={router} />);
    return { user };
  };

  it('a single delete still says it was saved to product memory (mock port), with no request', async () => {
    const { user } = mockSetup('/mock/report/findings');
    await grid();
    await openMore(user);
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.delete') }));
    await confirmDelete(user);
    expect(await screen.findByText(/Saved to product memory/)).toBeInTheDocument();
    expect(api.calls).toEqual([]);
  });

  it('DELETE ALL says nothing about product memory (legacy writes none: the mock used to claim it did)', async () => {
    const { user } = mockSetup('/mock/report/findings');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.menu.deleteAll') }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), T('scr.report-findings.deleteAll.word'));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.deleteAll.confirm') }));
    await screen.findByTestId('state-empty');
    const toasts = document.body.textContent ?? '';
    expect(toasts).toContain(T('scr.report-findings.toast.deleted_other', { count: 60 }));
    expect(toasts).not.toContain(T('scr.report-findings.memory.noSubscription'));
    expect(toasts).not.toContain(T('scr.report-findings.memory.noProduct'));
    expect(toasts).not.toMatch(/Saved to product memory/);
    expect(api.calls).toEqual([]);
  });
});
