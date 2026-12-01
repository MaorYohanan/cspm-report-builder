import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { routes } from '../../router';
import { isolate } from './_parts/helpers';
import { useProductsStore } from './_parts/store';

beforeAll(() => {
  // The first render of a screen lazy-loads its chunk; under a parallel full-suite run that can exceed the 1s default.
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

let lang: Lang = 'he';
const T = (key: MessageKey, params?: Params) => translate(lang, key, params);

beforeEach(() => {
  localStorage.clear();
  lang = 'he';
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' });
    useProductsStore.getState().reset();
  });
  initPrefs();
});

afterEach(() => {
  resetDialogs();
  toast.dismiss();
});

function setup(path: string, language: Lang = 'he') {
  lang = language;
  act(() => usePrefs.setState({ lang: language }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view };
}

const REGISTRY = '/mock/products/registry';
const VERSIONS = '/mock/products/versions';
const COMPARE = '/mock/products/compare';
const MEMORY = '/mock/products/memory';
const SCANS = '/mock/products/scans';
const SETTINGS = '/mock/products/settings';

/** A marker that is present once each screen has rendered its default content. */
const READY: Record<string, MessageKey> = {
  [REGISTRY]: 'scr.products-registry.description',
  [VERSIONS]: 'scr.product-versions.timeline.title',
  [COMPARE]: 'scr.product-compare.baseline',
  [MEMORY]: 'scr.product-memory.help.title',
  [SCANS]: 'scr.product-scans.due.title',
  [SETTINGS]: 'scr.product-settings.details.title',
};

describe('smoke: every screen renders every state in both languages', () => {
  const cases = Object.keys(READY).flatMap((path) =>
    (['he', 'en'] as const).flatMap((l) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [path, l, state] as const)),
  );
  it.each(cases)('%s %s ?state=%s', async (path, l, state) => {
    setup(`${path}?state=${state}`, l);
    if (state === 'loading') {
      expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    } else if (state === 'error') {
      expect(await screen.findByTestId('state-error')).toBeInTheDocument();
    } else if (state === 'empty' && (path === REGISTRY || path === VERSIONS || path === COMPARE || path === MEMORY)) {
      expect((await screen.findAllByRole('heading', { level: 2 })).length).toBeGreaterThan(0);
      expect(screen.queryByTestId('state-loading')).toBeNull();
    } else {
      expect((await screen.findAllByText(T(READY[path] as MessageKey))).length).toBeGreaterThan(0);
    }
    expect(document.documentElement.lang).toBe(l);
  });
});

describe('registry', () => {
  it('remembers the grid / list choice (legacy storage key) across mounts', async () => {
    const first = setup(REGISTRY);
    expect(await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') })).toBeInTheDocument();
    await first.user.click(screen.getByRole('radio', { name: T('scr.products-registry.view.list') }));
    expect(await screen.findByRole('table', { name: T('scr.products-registry.tableLabel') })).toBeInTheDocument();
    expect(localStorage.getItem('products-view-mode')).toBe('list');
    first.view.unmount();
    setup(REGISTRY);
    expect(await screen.findByRole('table', { name: T('scr.products-registry.tableLabel') })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: T('scr.products-registry.view.list') })).toBeChecked();
  });

  it('filters by search and by "scan overdue" and can clear the filters', async () => {
    const { user } = setup(REGISTRY);
    const grid = await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(8);
    await user.click(screen.getByRole('button', { name: new RegExp(T('scr.products-registry.filter.overdue')) }));
    expect(within(grid).getAllByRole('listitem').length).toBeLessThan(8);
    await user.click(screen.getByRole('button', { name: T('scr.products-registry.filter.clear') }));
    expect(within(grid).getAllByRole('listitem')).toHaveLength(8);
    await user.type(screen.getByRole('searchbox', { name: T('scr.products-registry.search') }), 'portal');
    expect(within(grid).getAllByRole('listitem')).toHaveLength(1);
    await user.clear(screen.getByRole('searchbox', { name: T('scr.products-registry.search') }));
    await user.type(screen.getByRole('searchbox', { name: T('scr.products-registry.search') }), 'zzz-nothing');
    expect(await screen.findByText(T('scr.products-registry.noResults.title'))).toBeInTheDocument();
  });

  it('delete is admin-only and asks for a danger confirmation', async () => {
    const editor = setup(`${REGISTRY}?role=editor`);
    await editor.user.click(await screen.findByRole('button', { name: T('scr.products-registry.action.menuFor', { name: 'data-lake' }) }));
    expect(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.edit') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.products-registry.action.delete') })).toBeNull();
    editor.view.unmount();

    const admin = setup(REGISTRY);
    await admin.user.click(await screen.findByRole('button', { name: T('scr.products-registry.action.menuFor', { name: 'data-lake' }) }));
    await admin.user.click(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.products-registry.delete.title', { name: isolate('data-lake') }))).toBeInTheDocument();
    await admin.user.click(within(dialog).getByRole('button', { name: T('scr.products-registry.delete.confirm') }));
    await waitFor(() => expect(useProductsStore.getState().products.some((p) => p.id === 'data-lake')).toBe(false));
  });

  it('viewers get no "new product" action and no edit item', async () => {
    const { user } = setup(`${REGISTRY}?role=viewer`);
    await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') });
    expect(screen.queryByRole('button', { name: T('scr.products-registry.new') })).toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.products-registry.action.menuFor', { name: 'data-lake' }) }));
    expect(screen.queryByRole('menuitem', { name: T('scr.products-registry.action.edit') })).toBeNull();
  });

  it('new product drawer validates the form and each subscription id, then creates the product', async () => {
    const { user } = setup(REGISTRY);
    await user.click(await screen.findByRole('button', { name: T('scr.products-registry.new') }));
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await within(drawer).findByText(T('scr.products-registry.form.err.nameRequired'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.ownerRequired'))).toBeInTheDocument();

    await user.type(within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.name'))), 'payments-platform');
    await user.type(within(drawer).getByLabelText(new RegExp('^' + T('scr.products-registry.form.owner'))), 'דנה');
    await user.type(within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.ownerEmail'))), 'not-an-email');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(within(drawer).getByText(T('scr.products-registry.form.err.nameTaken'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.emailInvalid'))).toBeInTheDocument();

    const subs = within(drawer).getByLabelText(T('scr.products-registry.form.subs'));
    await user.type(subs, 'bad id!{Enter}');
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subFormat'))).toBeInTheDocument();
    await user.clear(subs);
    await user.type(subs, 'sub-new-1{Enter}');
    await user.type(subs, 'sub-new-1{Enter}');
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subDuplicate'))).toBeInTheDocument();

    const name = within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.name')));
    await user.clear(name);
    await user.type(name, 'brand-new');
    const email = within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.ownerEmail')));
    await user.clear(email);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    await waitFor(() => expect(useProductsStore.getState().products.some((p) => p.id === 'brand-new')).toBe(true));
    expect(useProductsStore.getState().products.find((p) => p.id === 'brand-new')?.subscriptionIds).toEqual(['sub-new-1']);
  });
});

describe('versions', () => {
  const menuOf = (v: string) => screen.findByRole('button', { name: T('scr.product-versions.row.moreNamed', { name: `v${v}` }) });

  it('previews the next version number for Major and Minor', async () => {
    const { user } = setup(VERSIONS);
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v2.2');
    await user.click(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) }));
    expect(screen.getByTestId('next-version')).toHaveTextContent('v3.0');
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '3.0' }) }));
    await waitFor(() => expect(useProductsStore.getState().versions.some((v) => v.id === 'payments-platform@3.0' && v.status === 'draft')).toBe(true));
    expect(await screen.findByTestId('version-3.0')).toBeInTheDocument();
  });

  it('publishing asks for a confirmation that explains immutability, then locks the version', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.publish.body'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.publish.confirm') }));
    await waitFor(() => expect(useProductsStore.getState().versions.find((v) => v.id === 'payments-platform@2.1')?.status).toBe('published'));
  });

  it('a published version cannot be deleted: the 409 message is shown and nothing changes', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.0'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.delete.blocked409'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.delete.ok') }));
    expect(useProductsStore.getState().versions.some((v) => v.id === 'payments-platform@2.0')).toBe(true);
  });

  it('a draft can be deleted after a danger confirmation', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    await waitFor(() => expect(useProductsStore.getState().versions.some((v) => v.id === 'payments-platform@2.1')).toBe(false));
  });

  it('load into the report warns about unsaved data; compare opens the compare screen with the pair preselected', async () => {
    const { user, router } = setup(VERSIONS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v2.0' }) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.load.body'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(router.state.location.pathname).toBe(VERSIONS);
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.row.compareNamed', { name: 'v2.0' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe(COMPARE));
    expect(router.state.location.search).toContain('from=1.1');
    expect(router.state.location.search).toContain('to=2.0');
  });

  it('shows a hint instead of the chart with fewer than two published versions, and hides write controls for viewers', async () => {
    setup(`${VERSIONS}?product=internal-tools&role=viewer`);
    expect(await screen.findByText(T('scr.product-versions.trend.needTitle'))).toBeInTheDocument();
    expect(screen.queryByTestId('next-version')).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.product-versions.newCheck') })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(T('scr.product-versions.row.load') + ' ') })).toBeNull();
  });

  it('start new check prefills the Wiz import', async () => {
    const { user, router } = setup(VERSIONS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.newCheck') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/wiz-import'));
    expect(router.state.location.search).toContain('prefill=1');
  });
});

describe('compare', () => {
  it('a drop in risk is good, swapping makes it bad', async () => {
    const { user } = setup(`${COMPARE}?from=2.0&to=2.1`);
    const risk = await screen.findByTestId('risk-pair');
    const card = risk.closest('div.relative') as HTMLElement;
    expect(within(card).getByText(`(${T('kit.data.delta.good')})`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.product-compare.swap') }));
    await waitFor(() => expect(within(screen.getByTestId('risk-pair').closest('div.relative') as HTMLElement).getByText(`(${T('kit.data.delta.bad')})`)).toBeInTheDocument());
    // added and removed swap places as well
    expect(screen.getByTestId('diff-added-CSPM-010')).toBeInTheDocument();
  });

  it('shows the AI narrative after a shimmer, and hides the card silently when the request fails', async () => {
    const first = setup(`${COMPARE}?from=2.0&to=2.1`);
    expect(await screen.findByTestId('narrative-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('narrative-text', {}, { timeout: 4000 })).toBeInTheDocument();
    first.view.unmount();
    setup(`${COMPARE}?from=2.0&to=2.1&narrative=failed`);
    await screen.findByTestId('risk-pair');
    expect(screen.queryByText(T('scr.product-compare.ai.title'))).toBeNull();
    expect(screen.queryByTestId('state-error')).toBeNull();
  });

  it('lists added, removed and changed findings with field-level changes and filters by severity', async () => {
    const { user } = setup(`${COMPARE}?from=2.0&to=2.1`);
    expect(await screen.findByTestId('diff-added-CSPM-002')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: new RegExp(T('scr.product-compare.tab.changed')) }));
    const row = await screen.findByTestId('diff-changed-EAPM-003');
    expect(within(row).getByText(T('scr.product-compare.field.severity'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: new RegExp(T('severity.high')) }));
    expect(screen.queryByTestId('diff-changed-EAPM-003')).toBeNull();
    expect(screen.getByTestId('diff-changed-CSPM-014')).toBeInTheDocument();
  });

  it('comparing a version with itself shows the "no differences" state', async () => {
    setup(`${COMPARE}?from=2.1&to=2.1`);
    expect(await screen.findByText(T('scr.product-compare.none.title'))).toBeInTheDocument();
  });
});

describe('memory', () => {
  const rowsOf = () => screen.getAllByTestId(/^memory-row-/);

  it('filters by status chip, kind select and search', async () => {
    const { user } = setup(MEMORY);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(rowsOf()).toHaveLength(9);
    await user.click(screen.getByRole('button', { name: new RegExp('^' + T('scr.product-memory.status.stale')) }));
    expect(rowsOf()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: T('scr.product-memory.filter.clear') }));
    await user.click(screen.getByRole('button', { name: new RegExp(T('scr.product-memory.status.loose')) }));
    expect(rowsOf()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: T('scr.product-memory.filter.clear') }));
    await user.type(screen.getByRole('searchbox', { name: T('scr.product-memory.search') }), 'dnssec');
    expect(rowsOf()).toHaveLength(1);
    await user.clear(screen.getByRole('searchbox', { name: T('scr.product-memory.search') }));
    await user.click(screen.getByRole('combobox', { name: T('scr.product-memory.filter.kind') }));
    await user.click(await screen.findByRole('option', { name: T('scr.product-memory.kind.temporary') }));
    expect(rowsOf()).toHaveLength(1);
  });

  const barOf = () => screen.findByTestId('bulk-bar');
  const pick = async (user: ReturnType<typeof userEvent.setup>, ...ids: string[]) => {
    for (const id of ids) await user.click(within(screen.getByTestId(`memory-row-${id}`)).getByRole('checkbox'));
  };

  it('has no hidden "select only the not-active" control; the status filter has counts and the header select-all is tri-state', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryByText(/select all stale/i)).toBeNull();
    const chips = screen.getByRole('group', { name: T('scr.product-memory.filter.status') });
    expect(within(chips).getAllByRole('button').map((b) => (b.textContent ?? '').replace(/(\D)(\d+)$/, '$1 $2'))).toEqual(['All 9', 'Active 6', 'Stale 2', 'Temporary consumed 1', 'Loosely matched 4']);
    const header = screen.getByRole('checkbox', { name: T('common.selectAll') });
    await pick(user, 'mem-008');
    expect(header).toHaveAttribute('aria-checked', 'mixed');
    await user.click(header);
    expect(header).toBeChecked();
    expect(within(await barOf()).getByText(T('scr.memory-ui.bulk.selected_other', { count: '9' }))).toBeInTheDocument();
    await user.click(header);
    expect(header).not.toBeChecked();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    // the bulk action only ever targets what is visible: under the Stale chip that is the 2 stale rows
    await user.click(within(chips).getByRole('button', { name: /^Stale/ }));
    await user.click(header);
    expect(within(await barOf()).getByRole('button', { name: T('scr.memory-ui.bulk.remove_other', { count: '2' }) })).toBeInTheDocument();
  });

  it('the bulk action is labelled with the selection count and removes exactly the selection', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await pick(user, 'mem-001', 'mem-006');
    const bar = await barOf();
    expect(within(bar).getByRole('button', { name: 'Remove 2 selected' })).toBeInTheDocument();
    expect(within(bar).queryByText(/not-active|only stale/i)).toBeNull();
    await user.click(within(bar).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 2 entries from memory?' });
    expect(within(dialog).getByText('In the selection: 1 stale, 1 temporary-consumed.')).toBeInTheDocument();
    // stale and consumed only: the softer wording and no "reappear as active" warning
    expect(within(dialog).getByText(T('scr.memory-ui.confirm.lowRisk'))).toBeInTheDocument();
    expect(within(dialog).queryByText(/will reappear as active/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 entries' }));
    await waitFor(() => expect(rowsOf()).toHaveLength(7));
    const left = useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform').map((m) => m.id);
    expect(left).not.toContain('mem-001');
    expect(left).not.toContain('mem-006');
    expect(left).toContain('mem-009'); // the other stale entry was not selected, so it stays
    expect(left).toHaveLength(7);
  });

  it('selecting everything summarises the statuses and warns, in a danger confirm that focuses Cancel, that active findings come back', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await barOf();
    await user.click(within(bar).getByRole('button', { name: 'Remove 9 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 9 entries from memory?' });
    expect(within(dialog).getByText('In the selection: 2 stale, 6 active, 1 temporary-consumed.')).toBeInTheDocument();
    expect(within(dialog).getByText(/6 of them are active: their findings will reappear as active in the next report/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(rowsOf()).toHaveLength(9);
    expect(useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform')).toHaveLength(9);
  });

  it('the clean-up banner shows the stale count, applies the Stale filter, selects them and focuses the bulk bar; nothing is removed', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.getByText('2 entries were not seen in the last scan (stale).')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review stale entries' }));
    expect(rowsOf()).toHaveLength(2);
    const bar = await barOf();
    expect(within(bar).getByRole('button', { name: 'Remove 2 selected' })).toBeInTheDocument();
    await waitFor(() => expect(bar).toHaveFocus());
    expect(useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform')).toHaveLength(9);
    // deselecting one narrows the bulk action to the rest
    await pick(user, 'mem-001');
    expect(within(bar).getByRole('button', { name: 'Remove 1 selected' })).toBeInTheDocument();
  });

  it('the clean-up banner is dismissible', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(screen.getByRole('button', { name: 'Dismiss the suggestion' }));
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
  });

  it('shows no clean-up banner at all when there are no stale entries', async () => {
    act(() => useProductsStore.getState().removeMemory(['mem-001', 'mem-009']));
    setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(rowsOf()).toHaveLength(7);
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review stale entries' })).toBeNull();
  });

  it('mark reviewed turns a loose match into a confirmed one; removal states the finding reappears as active', async () => {
    const { user } = setup(MEMORY);
    await screen.findByText(T('scr.product-memory.help.title'));
    const row = screen.getByTestId('memory-row-mem-002');
    expect(within(row).getByText(T('scr.product-memory.status.loose'))).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /פעולות עבור/ }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.review') }));
    await waitFor(() => expect(within(screen.getByTestId('memory-row-mem-002')).queryByText(T('scr.product-memory.status.loose'))).toBeNull());

    await user.click(within(screen.getByTestId('memory-row-mem-008')).getByRole('button', { name: /פעולות עבור/ }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.remove') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-memory.remove.body'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-memory.remove.confirm') }));
    await waitFor(() => expect(screen.queryByTestId('memory-row-mem-008')).toBeNull());
  });

  it('opens the detail drawer with the history', async () => {
    const { user } = setup(MEMORY);
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('button', { name: /פרטי הרשומה/ }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.product-memory.drawer.title') });
    expect(within(drawer).getByText(T('scr.product-memory.drawer.history'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.product-memory.event.created'))).toBeInTheDocument();
  });

  it('is read-only for viewers: no selection, no clean-up banner, no edit or remove', async () => {
    const { user } = setup(`${MEMORY}?role=viewer`);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: T('scr.memory-ui.cleanup.review') })).toBeNull();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('button', { name: /פעולות עבור/ }));
    expect(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.details') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-memory.action.remove') })).toBeNull();
  });
});

describe('scans', () => {
  it('runs a scan with live progress, ends in an explicit PARTIAL state and opens the draft', async () => {
    const { user, router } = setup(SCANS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-scans.start') }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    expect(await within(dialog).findByTestId('scan-running')).toBeInTheDocument();
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'partial');
    expect(within(result).getByText(T('scr.product-scans.result.partialTitle'))).toBeInTheDocument();
    expect(within(result).getByText(T('scr.product-scans.result.excluded'))).toBeInTheDocument();
    expect(within(result).getByTestId('type-dataFindingsV2')).toHaveTextContent(T('scr.product-scans.type.failed'));
    await user.click(within(dialog).getByRole('button', { name: /פתיחת טיוטה/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(VERSIONS));
    expect(useProductsStore.getState().scans[0]?.status).toBe('partial');
  }, 20000);

  it('a history row opens the result drawer', async () => {
    const { user } = setup(SCANS);
    await user.click(await screen.findByRole('button', { name: /תוצאות הסריקה מ-/ }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.product-scans.drawer.title') });
    expect(within(drawer).getByTestId('scan-result')).toHaveAttribute('data-status', 'partial');
    expect(within(drawer).getByText('rule-007')).toBeInTheDocument();
  });

  it('viewers cannot start a scan', async () => {
    setup(`${SCANS}?role=viewer`);
    await screen.findByText(T('scr.product-scans.due.title'));
    expect(screen.queryByRole('button', { name: T('scr.product-scans.start') })).toBeNull();
  });
});

describe('settings', () => {
  it('shows the dirty save bar only while there are unsaved changes, and validates on save', async () => {
    const { user } = setup(SETTINGS);
    const name = await screen.findByLabelText(new RegExp(T('scr.products-registry.form.name')));
    expect(screen.queryByTestId('save-bar')).toBeNull();
    await user.clear(name);
    expect(await screen.findByTestId('save-bar')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    expect(await screen.findByText(T('scr.products-registry.form.err.nameRequired'))).toBeInTheDocument();
    await user.click(within(screen.getByTestId('save-bar')).getByRole('button', { name: T('scr.product-settings.bar.discard') }));
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
    expect(name).toHaveValue('payments-platform');
  });

  it('marks notifications "coming soon" with an info banner and no fake toggles', async () => {
    setup(SETTINGS);
    expect(await screen.findByText(T('scr.product-settings.notif.soon'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.product-settings.notif.bannerTitle'))).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('deleting the product requires typing its exact name', async () => {
    const { user, router } = setup(SETTINGS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-settings.danger.button') }));
    const dialog = await screen.findByRole('alertdialog');
    const confirmBtn = within(dialog).getByRole('button', { name: T('scr.product-settings.delete.confirm') });
    expect(confirmBtn).toBeDisabled();
    const input = within(dialog).getByLabelText(T('scr.product-settings.delete.typeLabel', { name: 'payments-platform' }));
    await user.type(input, 'payments-platfor');
    expect(confirmBtn).toBeDisabled();
    await user.type(input, 'm');
    expect(confirmBtn).toBeEnabled();
    await user.click(confirmBtn);
    await waitFor(() => expect(router.state.location.pathname).toBe(REGISTRY));
    expect(useProductsStore.getState().products.some((p) => p.id === 'payments-platform')).toBe(false);
    expect(useProductsStore.getState().versions.some((v) => v.productId === 'payments-platform')).toBe(false);
  });

  it('is admin-only for delete and read-only for viewers', async () => {
    const editor = setup(`${SETTINGS}?role=editor`);
    await screen.findByText(T('scr.product-settings.danger.title'));
    expect(screen.queryByRole('button', { name: T('scr.product-settings.danger.button') })).toBeNull();
    expect(screen.getByText(T('scr.product-settings.danger.adminOnly'))).toBeInTheDocument();
    editor.view.unmount();
    setup(`${SETTINGS}?role=viewer`);
    const name = await screen.findByLabelText(new RegExp(T('scr.products-registry.form.name')));
    expect(name).toBeDisabled();
    expect(screen.queryByTestId('save-bar')).toBeNull();
  });
});
