import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/*
 * The EXCEPTIONS list in LIVE mode (route /governance/exceptions): every answer is a RECORDED response of the Flask API
 * (`exceptions.json`: 4 real rows, product-b x3 + product-f x1 temporary, and the placeholder row of product-d, which has no
 * published version), replayed through the local fetch mock.
 */

beforeAll(() => {
  configure({ asyncUtilTimeout: 8000 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
let api: FetchMock;

beforeEach(() => {
  localStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
});

function setup(extra: readonly MockRoute[] = [], path = '/governance/exceptions') {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

const rows = () => [...document.querySelectorAll('tbody tr')] as HTMLElement[];
const table = () => screen.findByRole('table', { name: T('scr.gov-exceptions.caption') });
const kinds = () => screen.getByRole('group', { name: T('scr.gov-exceptions.filter.kind') });

describe('exceptions in live mode: data comes from /api/exceptions', () => {
  it('lists the recorded exceptions (not the mock fixtures), links to the LIVE product pages, no demo chip', async () => {
    setup();
    await table();
    expect(rows()).toHaveLength(4);
    expect(screen.queryByText('payments-platform')).toBeNull(); // a mock fixture product
    const link = within(rows()[1]!).getByRole('link', { name: 'Product B' });
    expect(link).toHaveAttribute('href', '/products/product-b/versions');
    expect(screen.queryByTestId('demo-data-chip')).toBeNull(); // the screen is wired
    expect(api.callsTo('GET', '/api/exceptions')).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('shows what the API sends: kind, the independent temporary flag, severity, category, reason, publish day; nothing it lacks', async () => {
    setup();
    await table();
    const headers = screen.getAllByRole('columnheader').map((h) => (h.textContent ?? '').trim());
    expect(headers).toEqual(expect.arrayContaining(['Kind', 'Finding', 'Severity', 'Category', 'Product', 'Reason', 'Published']));
    expect(headers.join('|')).not.toMatch(/Set by|Author|Report version/);
    // default sort: newest publish day first, so product-f (2026-11-29) is the first row
    const first = rows()[0]!;
    expect(within(first).getByText('VULN-001')).toBeInTheDocument();
    expect(within(first).getByText('Temporary')).toBeInTheDocument();
    expect(within(first).getByText('Excluded')).toBeInTheDocument();
    expect(within(first).getByText('Critical')).toBeInTheDocument();
    expect(within(first).getByText('VULN')).toBeInTheDocument();
    expect(first).toHaveTextContent('Product F');
    expect(within(rows()[1]!).queryByText('Temporary')).toBeNull();
  });

  it('a product with no published version is not a row: it is named in the footnote (the legacy placeholder row)', async () => {
    setup();
    await table();
    expect(screen.getByTestId('no-published')).toHaveTextContent('Product D');
    expect(rows().some((r) => r.textContent?.includes('Product D'))).toBe(false);
  });

  it('loading -> skeleton, then the table', async () => {
    setup([{ url: '/api/exceptions', body: fixtureBody('exceptions'), delayMs: 60 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('empty: the empty state (and still the footnote for products without a published version)', async () => {
    setup([{ url: '/api/exceptions', body: [{ productId: 'product-d', productName: 'Product D', findingTitle: null, findingId: null, severity: null, category: null, exceptionReason: null, kind: null, publishedAt: null }] }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByText(T('scr.gov-exceptions.empty.title'))).toBeInTheDocument();
    expect(screen.getByTestId('no-published')).toHaveTextContent('Product D');
    expect(screen.getByRole('link', { name: T('scr.gov-exceptions.empty.action') })).toHaveAttribute('href', expect.stringContaining('/mock/report/findings'));
  });

  it('no products at all: the plain empty state', async () => {
    setup([{ url: '/api/exceptions', body: [] }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('no-published')).toBeNull();
  });

  it('error -> banner with the message of the error KIND (never the server text); Retry refetches and recovers', async () => {
    setup([{ url: '/api/exceptions', status: 500, body: { error: 'internal error' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: '/api/exceptions', body: fixtureBody('exceptions') });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('403 on read: the forbidden message and the session is re-read', async () => {
    setup([{ url: '/api/exceptions', status: 403, body: { error: 'Forbidden' }, delayMs: 150 }]);
    const banner = await screen.findByTestId('state-error');
    expect(within(banner).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThanOrEqual(2));
  });

  it('?state= and ?role= of the review phase are ignored', async () => {
    setup([], '/governance/exceptions?state=error&role=viewer');
    expect(await table()).toBeInTheDocument();
  });
});

describe('roles: the list is viewer-level and read-only for everyone', () => {
  for (const role of ['viewer', 'editor', 'admin'] as const) {
    it(`${role} sees the table and has no write control`, async () => {
      setup([meAs(role)]);
      await table();
      expect(rows()).toHaveLength(4);
      expect(screen.queryByRole('button', { name: /^(delete|remove|add|create)/i })).toBeNull();
    });
  }
});

describe('filters, search and sort run client-side over the one response', () => {
  it('kind chips (with counts) and the temporary flag', async () => {
    const { user } = setup();
    await table();
    expect(within(kinds()).getByRole('button', { name: /Temporary\s*1/ })).toBeInTheDocument();
    expect(within(kinds()).getByRole('button', { name: /Excluded\s*4/ })).toBeInTheDocument();
    await user.click(within(kinds()).getByRole('button', { name: /Temporary\s*1/ }));
    expect(rows()).toHaveLength(1);
    expect(screen.getByText(T('scr.ga.results.filtered', { count: '1', total: '4' }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.ga.results.clear') }));
    expect(rows()).toHaveLength(4);
    expect(api.callsTo('GET', '/api/exceptions')).toHaveLength(1); // no new request
  });

  it('search matches the product name, the finding id and the reason', async () => {
    const { user } = setup();
    await table();
    const box = screen.getByRole('searchbox', { name: T('scr.gov-exceptions.filter.search') });
    await user.type(box, 'product f');
    expect(rows()).toHaveLength(1);
    await user.clear(box);
    await user.type(box, 'CSPM-002');
    expect(rows()).toHaveLength(1);
    await user.clear(box);
    await user.type(box, 'zzz-nothing');
    expect(await screen.findByText(T('scr.ga.noResults.title'))).toBeInTheDocument();
  });

  it('the product filter lists the products that HAVE exceptions, by name', async () => {
    const { user } = setup();
    await table();
    await user.click(screen.getByRole('combobox', { name: T('scr.gov-exceptions.filter.product') }));
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => (o.textContent ?? '').trim())).toEqual([T('scr.gov-exceptions.filter.allProducts'), 'Product F', 'Product B']);
    await user.click(within(list).getByRole('option', { name: 'Product B' }));
    await waitFor(() => expect(rows()).toHaveLength(3));
  });

  it('sorting by severity puts the critical one first, and a second click reverses it', async () => {
    const { user } = setup();
    await table();
    const header = screen.getByRole('columnheader', { name: T('scr.gov-exceptions.col.severity') });
    await user.click(within(header).getByRole('button'));
    await user.click(within(header).getByRole('button'));
    expect(within(rows()[0]!).getByText('Critical')).toBeInTheDocument();
  });

  it('a severity or kind this client does not know is shown raw, not as a crash', async () => {
    const body = fixtureBody<Array<Record<string, unknown>>>('exceptions').map((r, i) => (i === 0 ? { ...r, severity: 'catastrophic' } : r));
    setup([{ url: '/api/exceptions', body }]);
    await table();
    expect(screen.getByText('catastrophic')).toBeInTheDocument();
  });
});

describe('refresh re-reads the list', () => {
  it('shows a busy state, GETs again, confirms with a toast', async () => {
    const { user } = setup();
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-exceptions.refresh') }));
    expect(await screen.findByText(T('scr.gov-exceptions.refreshed'))).toBeInTheDocument();
    expect(api.callsTo('GET', '/api/exceptions')).toHaveLength(2);
  });

  it('a failed refresh keeps the rows and says why (error toast)', async () => {
    const { user } = setup();
    await table();
    api.prepend({ url: '/api/exceptions', status: 429, body: { error: 'rate' } });
    await user.click(screen.getByRole('button', { name: T('scr.gov-exceptions.refresh') }));
    expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
    expect(rows()).toHaveLength(4);
  });
});
