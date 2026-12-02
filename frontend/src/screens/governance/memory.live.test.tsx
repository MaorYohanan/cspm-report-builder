import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryEntryRaw, MemoryResponse } from '../../api/types';
import type { MockRoute, RecordedCall } from '../../test/fetchMock';
import { fixtureBody, meAs } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from '../products/_parts/live-test-utils';

/*
 * The cross-product MEMORY manager in LIVE mode (route /governance/memory). There is no cross-product endpoint: the screen reads
 * GET /api/products (RECORDED: product-c, -a, -b, -d, -e) and then GET /api/products/<id>/memory per product. product-c's memory is the
 * RECORDED answer (3 entries); product-a's is hand-typed (two entries, one with a rule key). The others are empty. DELETE answers `{ok: true}`
 * are hand-typed from the route code; the fake server below applies them, including the server's sibling sweep (same subscription + rule key + source).
 */
installLiveEnv();

const PATH = '/governance/memory';
const recordedC = () => fixtureBody<MemoryResponse>('memory');
const KEY_C = Object.keys(recordedC().entries); // sub-006::example finding 005, sub-006::example finding 006, sub-009::example finding 003
const raw = (subscription: string, title: string, source: MemoryEntryRaw['source'], rule_key: string | null = null, reason = ''): MemoryEntryRaw => ({ exception: true, reason, rule_key, source, subscription, title });
const handTypedA = (): MemoryResponse => ({
  version: 1,
  entries: {
    'sub-001::alpha finding': raw('sub-001', 'alpha finding', 'temp_excepted', 'cspm|r-1', 'covered by ticket'),
    'sub-001::alpha finding old': raw('sub-001', 'alpha finding old', 'temp_excepted', 'cspm|r-1'),
    'sub-002::beta finding': raw('sub-002', 'beta finding', 'acknowledged'),
  },
});
const EMPTY: MemoryResponse = { version: 1, entries: {} };

/** A fake memory server: GET answers the current state, DELETE removes the entry (and its rule/source siblings, like the real one). */
function memoryServer(initial: Record<string, MemoryResponse> = { 'product-c': recordedC(), 'product-a': handTypedA() }) {
  const state: Record<string, MemoryResponse> = {};
  for (const [id, m] of Object.entries(initial)) state[id] = { version: 1, entries: { ...m.entries } };
  const pid = (req: RecordedCall) => /^\/api\/products\/([^/]+)\/memory/.exec(req.path)![1]!;
  const get: MockRoute = { url: /^\/api\/products\/[^/]+\/memory$/, body: (req: RecordedCall) => state[pid(req)] ?? EMPTY };
  const del = (extra: Partial<MockRoute> = {}): MockRoute => ({
    method: 'DELETE',
    url: /^\/api\/products\/[^/]+\/memory\/entry$/,
    body: (req: RecordedCall) => {
      const b = req.body as { subscription: string; title: string; rule_key?: string };
      const m = state[pid(req)]!;
      const hit = m.entries[`${b.subscription}::${b.title}`];
      if (hit) {
        for (const [k, e] of Object.entries(m.entries)) if (k === `${b.subscription}::${b.title}` || (hit.rule_key && e.subscription === hit.subscription && e.rule_key === hit.rule_key && e.source === hit.source)) delete m.entries[k];
      }
      return { ok: true };
    },
    ...extra,
  });
  return { state, get, del };
}

const live = (extra: readonly MockRoute[], path = PATH) => {
  const server = memoryServer();
  return { server, ...setupLive(path, [...extra, server.del(), server.get]) };
};
const table = () => screen.findByRole('table', { name: T('scr.gov-memory.caption') });
const rows = () => [...document.querySelectorAll('tbody tr[data-row-id]')] as HTMLElement[];
const rowOf = (id: string) => rows().find((r) => r.getAttribute('data-row-id') === id)!;
const pick = async (user: ReturnType<typeof setupLive>['user'], ...titles: string[]) => {
  for (const title of titles) await user.click(screen.getByRole('checkbox', { name: T('scr.gov-memory.selectLabel', { key: title }) }));
};
const bulkRemove = (count: number) => screen.getByRole('button', { name: new RegExp(`^Remove ${count} selected`) });

describe('memory manager in live mode: reads every product', () => {
  it('lists the entries of ALL products with the product NAME, no demo chip, no status / last seen / created by', async () => {
    const { api } = live([]);
    await table();
    expect(rows()).toHaveLength(6);
    expect(within(rowOf(`product-c::${KEY_C[0]}`)).getByRole('link', { name: 'Product C' })).toHaveAttribute('href', '/products/product-c/versions');
    expect(within(rowOf('product-a::sub-002::beta finding')).getByRole('link', { name: 'Product A' })).toBeInTheDocument();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /status|last seen|created by/i })).toBeNull();
    expect(screen.queryByText(/Loose match|Stale/i)).toBeNull();
    expect(screen.getByText(T('scr.gov-memory.card.totalHint', { count: '2' }))).toBeInTheDocument();
    for (const id of ['a', 'b', 'c', 'd', 'e']) expect(api.callsTo('GET', `/api/products/product-${id}/memory`)).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('the kind chips count the stored sources across products; the product filter lists the products that HAVE entries, by name', async () => {
    const { user } = live([]);
    await table();
    const chips = screen.getByRole('group', { name: T('scr.gov-memory.filter.kind') });
    expect(within(chips).getByRole('button', { name: /^Dropped/ })).toHaveTextContent('2');
    expect(within(chips).getByRole('button', { name: /^Temporary/ })).toHaveTextContent('2');
    await user.click(screen.getByRole('combobox', { name: T('scr.gov-memory.filter.product') }));
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => (o.textContent ?? '').trim())).toEqual([T('scr.gov-memory.filter.allProducts'), 'Product C', 'Product A']);
    await user.click(within(list).getByRole('option', { name: 'Product A' }));
    await waitFor(() => expect(rows()).toHaveLength(3));
  });

  it('loading -> skeleton, then the table', async () => {
    live([{ url: '/api/products', body: fixtureBody('products.list'), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('every product empty: the empty state', async () => {
    setupLive(PATH, [{ url: /^\/api\/products\/[^/]+\/memory$/, body: EMPTY }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByText(T('scr.gov-memory.empty.title'))).toBeInTheDocument();
  });

  it('the product list itself failing is the error state with Retry (by error kind, never the server text)', async () => {
    const { api, user } = live([{ url: '/api/products', status: 500, body: { error: 'boom' }, times: 6 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: '/api/products', body: fixtureBody('products.list') });
    await user.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('EVERY product failing is the error state (nothing to show)', async () => {
    setupLive(PATH, [{ url: /^\/api\/products\/[^/]+\/memory$/, status: 403, body: { error: 'Forbidden' } }]);
    expect(within(await screen.findByTestId('state-error')).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });

  it('ONE failing product does not blank the screen: a banner names it, the rest stays, Retry re-reads and recovers', async () => {
    const { api, user } = live([{ url: '/api/products/product-a/memory', status: 500, body: { error: 'boom' }, times: 6 }]);
    await table();
    expect(rows()).toHaveLength(3); // product-c only
    const banner = await screen.findByTestId('memory-failed-products');
    expect(banner).toHaveTextContent('Product A');
    expect(screen.getByText(T('scr.gov-memory.live.failed.title_one'))).toBeInTheDocument();
    api.prepend({ url: '/api/products/product-a/memory', body: handTypedA() });
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(screen.queryByTestId('memory-failed-products')).toBeNull();
  });

  it('?state= / ?role= are ignored in live mode', async () => {
    live([], `${PATH}?state=error&role=viewer`);
    await table();
    expect(rows()).toHaveLength(6);
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });

  it('the details drawer names the product and shows only what is stored', async () => {
    const { user } = live([]);
    await table();
    await user.click(within(rowOf('product-a::sub-001::alpha finding')).getAllByRole('button', { name: T('scr.gov-memory.openLabel', { key: 'Alpha finding' }) })[0]!);
    const drawer = await screen.findByRole('dialog', { name: T('scr.gov-memory.drawer.title') });
    expect(within(drawer).getByRole('link', { name: 'Product A' })).toBeInTheDocument();
    expect(within(drawer).getByText('sub-001')).toBeInTheDocument();
    expect(within(drawer).getByText('cspm|r-1')).toBeInTheDocument();
    expect(within(drawer).getByText('covered by ticket')).toBeInTheDocument();
    expect(within(drawer).queryByText(/Last seen|Created|History/)).toBeNull();
  });
});

describe('roles', () => {
  it('viewer: read-only (no selection column, no remove in the drawer)', async () => {
    const { user } = live([meAs('viewer')]);
    await table();
    await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(0));
    await user.click(within(rowOf(`product-c::${KEY_C[2]}`)).getAllByRole('button', { name: /Details of the entry/ })[0]!);
    const drawer = await screen.findByRole('dialog', { name: T('scr.gov-memory.drawer.title') });
    expect(within(drawer).queryByRole('button', { name: T('scr.gov-memory.drawer.remove') })).toBeNull();
  });

  it('editor can select and remove', async () => {
    live([meAs('editor')]);
    await table();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });
});

describe('removing entries (DELETE .../memory/entry, one request per entry)', () => {
  it('bulk: confirm says "up to N", then one DELETE per entry (subscription + title only), only touched products are re-read, the toast has the real number', async () => {
    const { api, user } = live([meAs('editor')]);
    await table();
    await pick(user, 'Example finding 005', 'Example finding 006');
    await user.click(bulkRemove(2));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent ?? '').not.toMatch(/exactly 2 entries removed/);
    expect(api.callsTo('DELETE', '/api/products/product-c/memory/entry')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_other', { count: '2' }) }));
    expect(await screen.findByText('2 entries removed')).toBeInTheDocument();
    const sent = api.callsTo('DELETE', '/api/products/product-c/memory/entry').map((c) => c.body);
    expect(sent).toEqual([
      { subscription: 'sub-006', title: 'example finding 005' },
      { subscription: 'sub-006', title: 'example finding 006' },
    ]);
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(api.callsTo('GET', '/api/products/product-a/memory')).toHaveLength(1); // untouched product: not re-read
    expect(screen.queryByTestId('memory-leftover')).toBeNull();
  });

  it('an entry with a rule key sends it; the confirm bounds the sweep of same-rule / same-source entries; the toast reports what really went', async () => {
    const { api, user } = live([meAs('editor')]);
    await table();
    await pick(user, 'Alpha finding');
    await user.click(bulkRemove(1));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.gov-memory.sweep.confirm', { max: '2', count: '1' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_one') }));
    expect(await screen.findByText('2 entries removed')).toBeInTheDocument(); // the sibling went with it
    expect(api.callsTo('DELETE', '/api/products/product-a/memory/entry')[0]!.body).toEqual({ subscription: 'sub-001', title: 'alpha finding', rule_key: 'cspm|r-1' });
    expect(api.callsTo('DELETE', '/api/products/product-a/memory/entry')).toHaveLength(1);
    await waitFor(() => expect(rows()).toHaveLength(4));
  });

  it('from the drawer: removes that entry and closes', async () => {
    const { user } = live([meAs('editor')]);
    await table();
    await user.click(within(rowOf(`product-c::${KEY_C[2]}`)).getAllByRole('button', { name: /Details of the entry/ })[0]!);
    const drawer = await screen.findByRole('dialog', { name: T('scr.gov-memory.drawer.title') });
    await user.click(within(drawer).getByRole('button', { name: T('scr.gov-memory.drawer.remove') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_one') }));
    expect(await screen.findByText('Entry removed')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.gov-memory.drawer.title') })).toBeNull());
  });

  it('a 429 in the middle STOPS the run: no further request, a banner says what is done / left, Continue finishes with exactly the rest', async () => {
    const server = memoryServer();
    const { api, user } = setupLive(PATH, [meAs('editor'), server.del({ times: 1 }), { method: 'DELETE', url: /\/memory\/entry$/, status: 429, body: { error: 'rate' }, times: 1 }, server.del(), server.get]);
    await table();
    await pick(user, 'Example finding 005', 'Example finding 006', 'Example finding 003');
    await user.click(bulkRemove(3));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_other', { count: '3' }) }));
    const left = await screen.findByTestId('memory-leftover');
    expect(left).toHaveTextContent(T('scr.gov-memory.live.partial.body', { removed: '1', left: '2' }));
    expect(left).toHaveTextContent(T('scr.api.err.rateLimit'));
    expect(left).toHaveTextContent(T('scr.gov-memory.live.partial.rateHint'));
    expect(api.callsTo('DELETE', '/api/products/product-c/memory/entry')).toHaveLength(2); // the third was never requested
    expect(await screen.findAllByText(T('scr.api.err.rateLimit'))).not.toHaveLength(0); // also a toast
    await waitFor(() => expect(rows()).toHaveLength(5));
    await user.click(screen.getByRole('button', { name: T('scr.gov-memory.live.partial.continue', { count: '2' }) }));
    await waitFor(() => expect(rows()).toHaveLength(3));
    await waitFor(() => expect(screen.queryByTestId('memory-leftover')).toBeNull());
    expect(api.callsTo('DELETE', '/api/products/product-c/memory/entry')).toHaveLength(4);
  });

  it('a partial failure (404: already gone): the others go, the banner counts the entry that could not be removed', async () => {
    const server = memoryServer();
    const { user } = setupLive(PATH, [meAs('editor'), { method: 'DELETE', url: /\/memory\/entry$/, status: 404, body: { error: 'not found' }, times: 1 }, server.del(), server.get]);
    await table();
    await pick(user, 'Example finding 005', 'Example finding 006');
    await user.click(bulkRemove(2));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_other', { count: '2' }) }));
    const left = await screen.findByTestId('memory-leftover');
    expect(left).toHaveTextContent(T('scr.gov-memory.live.partial.failed_one'));
    expect(screen.getByText('Entry removed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.gov-memory.live.partial.dismiss') }));
    expect(screen.queryByTestId('memory-leftover')).toBeNull();
  });

  it('403 on a delete: the forbidden message, the run stops, and once /api/me says viewer the selection controls are gone', async () => {
    const server = memoryServer();
    const { api, user } = setupLive(PATH, [meAs('editor'), { method: 'DELETE', url: /\/memory\/entry$/, status: 403, body: { error: 'Forbidden' } }, server.get]);
    await table();
    await pick(user, 'Example finding 005', 'Example finding 006');
    await user.click(bulkRemove(2));
    api.prepend(meAs('viewer'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.memory-ui.confirm.confirm_other', { count: '2' }) }));
    expect((await screen.findAllByText(T('scr.api.err.forbidden'))).length).toBeGreaterThan(0);
    expect(api.callsTo('DELETE', '/api/products/product-c/memory/entry')).toHaveLength(1);
    await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(0));
  });
});
