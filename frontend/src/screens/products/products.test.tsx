import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { isolate } from './_parts/helpers';
import { capLevel } from './_parts/memoryModel';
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
  localStorage.setItem('products-view-mode', 'grid'); // the table is the default view; most tests are about the cards
  lang = 'he';
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' });
    useProductsStore.getState().reset();
    resetReportStore();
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

  it('new product drawer validates exactly like the backend (e-mail required, owner optional, >= 1 subscription), then creates the product', async () => {
    const { user } = setup(REGISTRY);
    await user.click(await screen.findByRole('button', { name: T('scr.products-registry.new') }));
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await within(drawer).findByText(T('scr.products-registry.form.err.nameRequired'))).toBeInTheDocument();
    // the backend requires the e-mail and at least one subscription id; the owner may stay empty
    expect(within(drawer).getByText(T('scr.products-registry.form.err.emailRequired'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subsRequired'))).toBeInTheDocument();
    expect(within(drawer).queryByText(/owner.*required|Enter an owner/i)).toBeNull();

    await user.type(within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.name'))), 'payments-platform');
    await user.type(within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.ownerEmail'))), 'not-an-email');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(within(drawer).getByText(T('scr.products-registry.form.err.nameTaken'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.emailInvalid'))).toBeInTheDocument();

    const subs = within(drawer).getByLabelText(/Wiz/);
    await user.type(subs, '../x{Enter}');
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subTraversal'))).toBeInTheDocument();
    await user.clear(subs);
    await user.type(subs, 'sub-new-1{Enter}');
    await user.type(subs, 'sub-new-1{Enter}');
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subDuplicate'))).toBeInTheDocument();

    const name = within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.name')));
    await user.clear(name);
    await user.type(name, 'brand-new');
    const email = within(drawer).getByLabelText(new RegExp(T('scr.products-registry.form.ownerEmail')));
    await user.clear(email);
    await user.type(email, 'owner@example.com');
    // the environment is a free-text combobox (max 100), not an enum
    const env = within(drawer).getByRole('combobox', { name: new RegExp(T('scr.products-registry.form.env')) });
    await user.clear(env);
    await user.type(env, 'AWS Production');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    await waitFor(() => expect(useProductsStore.getState().products.some((p) => p.id === 'brand-new')).toBe(true));
    const created = useProductsStore.getState().products.find((p) => p.id === 'brand-new');
    expect(created?.subscriptionIds).toEqual(['sub-new-1']);
    expect(created?.env).toBe('AWS Production');
    expect(created?.owner).toBe('');
  });

  it('a product without versions says "no versions" instead of v— and a green tier badge', async () => {
    act(() => {
      useProductsStore.getState().addProduct({ name: 'fresh-product', owner: '', ownerEmail: 'a@b.c', env: 'prod', scanFrequency: 'quarterly', subscriptionIds: ['s1'] });
    });
    setup(REGISTRY);
    const grid = await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') });
    const card = within(grid).getByText('fresh-product').closest('article') as HTMLElement;
    expect(within(card).getByText(T('scr.products-registry.card.noVersions'))).toBeInTheDocument();
    expect(within(card).queryByText(/v—/)).toBeNull();
    expect(within(card).queryByText(T('kit.data.tier.1'))).toBeNull();
    expect(within(card).getByText(T('scr.pipeline.status.noScans'))).toBeInTheDocument();
  });

  it('the list view shows the version, next-due date and the legacy pipeline vocabulary (Upcoming, not "OK")', async () => {
    setup(REGISTRY, 'en');
    await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') });
    await userEvent.setup().click(screen.getByRole('radio', { name: T('scr.products-registry.view.list') }));
    const table = await screen.findByRole('table', { name: T('scr.products-registry.tableLabel') });
    expect(within(table).getByRole('columnheader', { name: 'Next due' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Last published' })).toBeInTheDocument();
    expect(within(table).getAllByText('Upcoming').length).toBeGreaterThan(0);
  });
});

describe('versions', () => {
  const menuOf = (v: string) => screen.findByRole('button', { name: T('scr.product-versions.row.moreNamed', { name: `v${v}` }) });

  /** Publish = optional "report details incomplete" pre-check (reuses the readiness model), then the immutability confirm. */
  const confirmPublish = async (user: ReturnType<typeof userEvent.setup>) => {
    let dialog = await screen.findByRole('alertdialog');
    if (within(dialog).queryByText(T('scr.product-versions.publish.detailsTitle'))) {
      await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.publish.detailsConfirm') }));
      await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent(T('scr.product-versions.publish.body')));
      dialog = screen.getByRole('alertdialog');
    }
    expect(within(dialog).getByText(T('scr.product-versions.publish.body'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.publish.confirm') }));
  };

  it('with a draft open the card offers only "update draft": Major / Minor are hidden and the 409 reason is stated', async () => {
    const { user } = setup(VERSIONS);
    expect(await screen.findByText(T('scr.product-versions.save.draftOpenTitle', { version: '2.1' }))).toBeInTheDocument();
    expect(screen.queryByTestId('next-version')).toBeNull();
    expect(screen.getByText(T('scr.product-versions.save.draftOpenBody'))).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) })).toBeNull();
    expect(screen.queryByRole('radio', { name: new RegExp(T('scr.product-versions.save.minor')) })).toBeNull();
    const before = useProductsStore.getState().versions.filter((v) => v.productId === 'payments-platform').length;
    const notes = screen.getByLabelText(new RegExp(T('scr.product-versions.save.notes')));
    await user.clear(notes);
    await user.type(notes, 'updated notes');
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submitDraft', { version: '2.1' }) }));
    const after = useProductsStore.getState().versions.filter((v) => v.productId === 'payments-platform');
    expect(after).toHaveLength(before); // the draft is updated in place, no new version
    expect(after.at(-1)).toMatchObject({ version: '2.1', status: 'draft', note: 'updated notes' });
  });

  it('previews the next version from the latest one for Major and Minor and saves a DRAFT (never published)', async () => {
    const { user } = setup(`${VERSIONS}?product=customer-portal`);
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v1.5');
    await user.click(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) }));
    expect(screen.getByTestId('next-version')).toHaveTextContent('v2.0');
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '2.0' }) }));
    await waitFor(() => expect(useProductsStore.getState().versions.some((v) => v.id === 'customer-portal@2.0' && v.status === 'draft')).toBe(true));
    expect(await screen.findByTestId('version-2.0')).toBeInTheDocument();
    // the pipeline did not move: only publishing does
    const p = useProductsStore.getState().products.find((x) => x.id === 'customer-portal');
    expect(p?.lastPublishedVersion).toBe('1.4');
    expect(p?.draftExists).toBe(true);
    // and the card switched to the update-draft mode
    expect(await screen.findByText(T('scr.product-versions.save.draftOpenTitle', { version: '2.0' }))).toBeInTheDocument();
  });

  it('the minor number rolls over at x.9: 1.9 -> 2.0 (the same as a Major)', async () => {
    act(() => {
      const s = useProductsStore.getState();
      useProductsStore.setState({
        versions: [...s.versions, { id: 'customer-portal@1.9', productId: 'customer-portal', version: '1.9', status: 'published', risk: 20, tier: 2, findingsCount: 10, date: '2026-11-15', author: 'x', note: '' }],
      });
    });
    const { user } = setup(`${VERSIONS}?product=customer-portal`);
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v2.0');
    // Minor (1.9 + 1 = 2.0) and Major both read 2.0
    expect(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.minor')) })).toHaveTextContent('2.0');
    await user.click(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) }));
    expect(screen.getByTestId('next-version')).toHaveTextContent('v2.0');
  });

  it('version notes are limited to 500 characters', async () => {
    setup(`${VERSIONS}?product=customer-portal`);
    const notes = await screen.findByLabelText(new RegExp(T('scr.product-versions.save.notes')));
    expect(notes).toHaveAttribute('maxlength', '500');
  });

  it('publishing is a separate confirmed action that explains immutability, warns when report details are incomplete, then locks the version', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    await confirmPublish(user);
    await waitFor(() => expect(useProductsStore.getState().versions.find((v) => v.id === 'payments-platform@2.1')?.status).toBe('published'));
    const p = useProductsStore.getState().products.find((x) => x.id === 'payments-platform');
    expect(p).toMatchObject({ lastPublishedVersion: '2.1', draftExists: false });
  });

  it('cancelling the publish confirm leaves the draft a draft', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(useProductsStore.getState().versions.find((v) => v.id === 'payments-platform@2.1')?.status).toBe('draft');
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

  it('deleting a draft while a scan of the product runs is refused with the 409 copy', async () => {
    act(() => {
      const s = useProductsStore.getState();
      useProductsStore.setState({ scans: [{ ...s.scans[0]!, id: 'running-x', productId: 'payments-platform', status: 'running', finishedAt: null, draftVersion: '2.1' }, ...s.scans] });
    });
    const { user } = setup(VERSIONS);
    expect(await screen.findByText(T('scr.product-versions.scanRunning'))).toBeInTheDocument();
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    const dialog = await screen.findByText(T('scr.product-versions.delete.scanRunning409'));
    expect(dialog).toBeInTheDocument();
    expect(useProductsStore.getState().versions.some((v) => v.id === 'payments-platform@2.1')).toBe(true);
  });

  it('load into the report warns about unsaved data (also for viewers: it is client-side); compare opens the pair preselected', async () => {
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

  it('Export PDF of a stored version is the legacy client path: a confirm that it replaces the working report, then a toast (no server endpoint)', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.1'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.pdf')) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.pdf.body'))).toBeInTheDocument();
    // v2.1 is a draft AND a minor version
    expect(within(dialog).getByText(T('scr.product-versions.pdf.draft'))).toBeInTheDocument();
    expect(within(dialog).getByText(T('scr.product-versions.pdf.minor'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.pdf.confirm') }));
    expect(await screen.findByText(T('scr.product-versions.toast.pdfDraft', { version: '2.1' }))).toBeInTheDocument();
  });

  it('Export PDF asks first and does nothing when cancelled; a Major published version has no draft or regression lines', async () => {
    const { user } = setup(VERSIONS);
    await user.click(await menuOf('2.0'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.pdf')) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).queryByText(T('scr.product-versions.pdf.draft'))).toBeNull();
    expect(within(dialog).queryByText(T('scr.product-versions.pdf.minor'))).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText(T('scr.product-versions.toast.pdf', { version: '2.0' }))).toBeNull();
  });

  it('the risk score explanation lists the weights and the single tier bands', async () => {
    const { user } = setup(VERSIONS, 'en');
    await user.click(await screen.findByRole('button', { name: 'How the risk score of v2.0 is computed' }));
    const popover = await screen.findByRole('dialog', { name: 'How the risk score is computed' });
    expect(within(popover).getByText(/×4/)).toBeInTheDocument();
    expect(within(popover).getByText('0-15')).toBeInTheDocument();
    expect(within(popover).getByText('61+')).toBeInTheDocument();
  });

  it('shows a hint instead of the chart with fewer than two published versions; viewers get no save card or check but can still load', async () => {
    setup(`${VERSIONS}?product=internal-tools&role=viewer`);
    expect(await screen.findByText(T('scr.product-versions.trend.needTitle'))).toBeInTheDocument();
    expect(screen.queryByTestId('next-version')).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.product-versions.newCheck') })).toBeNull();
    expect(screen.getByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v1.0' }) })).toBeInTheDocument();
  });

  it('a viewer cannot export the version PDF (editor-only service) but can download the JSON', async () => {
    const { user } = setup(`${VERSIONS}?role=viewer`);
    await user.click(await menuOf('2.0'));
    expect(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.pdf')) })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.json')) })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('start new check opens Details for THIS product (forProduct: productId is dropped from live links by hrefFor)', async () => {
    const { user, router } = setup(VERSIONS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.newCheck') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/details'));
    expect(new URLSearchParams(router.state.location.search).get('forProduct')).toBe('payments-platform');
  });

  it('start new check warns when the product has no subscription ids', async () => {
    act(() => {
      const s = useProductsStore.getState();
      useProductsStore.setState({ products: s.products.map((p) => (p.id === 'payments-platform' ? { ...p, subscriptionIds: [] } : p)) });
    });
    const { user } = setup(VERSIONS);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.newCheck') }));
    expect(await screen.findByText(T('scr.product-versions.newCheckNoSubs'))).toBeInTheDocument();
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

  it('in English the AI narrative says it is generated in Hebrew (the endpoint has no language parameter); in Hebrew there is no such note', async () => {
    const en = setup(`${COMPARE}?from=2.0&to=2.1`, 'en');
    const text = await screen.findByTestId('narrative-text', {}, { timeout: 4000 });
    expect(text.textContent ?? '').toMatch(/[֐-׿]/);
    expect(await screen.findByTestId('narrative-hebrew-note')).toHaveTextContent(T('scr.product-compare.ai.hebrewNote'));
    en.view.unmount();
    setup(`${COMPARE}?from=2.0&to=2.1`, 'he');
    await screen.findByTestId('narrative-text', {}, { timeout: 4000 });
    expect(screen.queryByTestId('narrative-hebrew-note')).toBeNull();
  });

  it('explains that finding ids are per-scan counters, so added / removed pairs can be false', async () => {
    setup(`${COMPARE}?from=2.0&to=2.1`);
    expect(await screen.findByTestId('diff-identity-note')).toHaveTextContent(T('scr.product-compare.idNote'));
  });
});

describe('memory', () => {
  const rowsOf = () => screen.getAllByTestId(/^memory-row-/);

  it('filters by kind chip, source select and search (title, rule key)', async () => {
    const { user } = setup(MEMORY);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(rowsOf()).toHaveLength(9);
    const chips = screen.getByRole('group', { name: T('scr.product-memory.filter.kindChips') });
    await user.click(within(chips).getByRole('button', { name: new RegExp('^' + T('scr.product-memory.kind.exclude')) }));
    expect(rowsOf()).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: T('scr.product-memory.filter.clear') }));
    expect(rowsOf()).toHaveLength(9);
    await user.click(within(chips).getByRole('button', { name: new RegExp('^' + T('scr.product-memory.kind.temporary')) }));
    expect(rowsOf()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: T('scr.product-memory.filter.clear') }));
    await user.click(screen.getByRole('combobox', { name: T('scr.product-memory.filter.source') }));
    await user.click(await screen.findByRole('option', { name: T('scr.product-memory.source.deleted') }));
    expect(rowsOf()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: T('scr.product-memory.filter.clear') }));
    await user.type(screen.getByRole('searchbox', { name: T('scr.product-memory.search') }), 'dnssec');
    expect(rowsOf()).toHaveLength(1);
    await user.clear(screen.getByRole('searchbox', { name: T('scr.product-memory.search') }));
    await user.type(screen.getByRole('searchbox', { name: T('scr.product-memory.search') }), 'cve-2021');
    expect(rowsOf()).toHaveLength(1);
    expect(screen.getByTestId('memory-row-mem-006')).toBeInTheDocument();
  });

  it('has exactly one kind filter (the chips), with counts backed by the stored source', async () => {
    setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryByRole('combobox', { name: 'Kind' })).toBeNull();
    const chips = screen.getByRole('group', { name: 'Filter by kind' });
    expect(within(chips).getAllByRole('button').map((b) => (b.textContent ?? '').replace(/(\D)(\d+)$/, '$1 $2'))).toEqual(['All 9', 'Exclude 5', 'Acknowledge 1', 'Dropped 2', 'Temporary 1']);
  });

  it('a dropped entry gets a neutral Dropped badge; the other kinds keep their state badges', async () => {
    setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(within(screen.getByTestId('memory-row-mem-004')).getByText('Dropped')).toBeInTheDocument();
    expect(within(screen.getByTestId('memory-row-mem-002')).queryByText('Dropped')).toBeNull();
    expect(within(screen.getByTestId('memory-row-mem-006')).getByText(T('kit.data.state.temporary'))).toBeInTheDocument();
  });

  const barOf = () => screen.findByTestId('bulk-bar');
  const pick = async (user: ReturnType<typeof userEvent.setup>, ...ids: string[]) => {
    for (const id of ids) await user.click(within(screen.getByTestId(`memory-row-${id}`)).getByRole('checkbox'));
  };

  it('the header select-all is tri-state and the bulk action only ever targets what is visible under the kind chip', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    const chips = screen.getByRole('group', { name: T('scr.product-memory.filter.kindChips') });
    const header = screen.getByRole('checkbox', { name: T('common.selectAll') });
    await pick(user, 'mem-008');
    expect(header).toHaveAttribute('aria-checked', 'mixed');
    await user.click(header);
    expect(header).toBeChecked();
    expect(within(await barOf()).getByText(T('scr.memory-ui.bulk.selected_other', { count: '9' }))).toBeInTheDocument();
    await user.click(header);
    expect(header).not.toBeChecked();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    // under the Dropped chip that is the 2 dropped rows
    await user.click(within(chips).getByRole('button', { name: /^Dropped/ }));
    await user.click(header);
    expect(within(await barOf()).getByRole('button', { name: T('scr.memory-ui.bulk.remove_other', { count: '2' }) })).toBeInTheDocument();
  });

  it('the bulk action is labelled with the selection count, always danger-styled, and removes exactly the selection', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await pick(user, 'mem-001', 'mem-006');
    const bar = await barOf();
    expect(within(bar).getByRole('button', { name: 'Remove 2 selected' })).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 2 entries from memory?' });
    expect(within(dialog).getByText('In the selection: Exclude: 1, Temporary: 1.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Their findings will reappear as active in the next report/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/of them are active|Low risk/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 entries' }));
    await waitFor(() => expect(rowsOf()).toHaveLength(7));
    const left = useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform').map((m) => m.id);
    expect(left).not.toContain('mem-001');
    expect(left).not.toContain('mem-006');
    expect(left).toContain('mem-009'); // not selected, so it stays
    expect(left).toHaveLength(7);
  });

  it('selecting everything summarises the kinds in a danger confirm that focuses Cancel; cancelling removes nothing', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await barOf();
    await user.click(within(bar).getByRole('button', { name: 'Remove 9 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 9 entries from memory?' });
    expect(within(dialog).getByText('In the selection: Exclude: 5, Acknowledge: 1, Dropped: 2, Temporary: 1.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Their findings will reappear as active in the next report/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(rowsOf()).toHaveLength(9);
    expect(useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform')).toHaveLength(9);
  });

  it('has no stale clean-up banner, no status column and no "mark reviewed" action', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryByTestId('stale-cleanup-banner')).toBeNull();
    expect(screen.queryByRole('button', { name: /Review stale/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Status|Last seen/ })).toBeNull();
    await user.click(within(screen.getByTestId('memory-row-mem-002')).getByRole('button', { name: /Actions for/ }));
    expect(await screen.findByRole('menuitem', { name: 'Edit reason' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Mark reviewed/ })).toBeNull();
  });

  it('removing one entry from its menu states the finding reappears as active and says removal can clear more ("up to", never "exactly")', async () => {
    const { user } = setup(MEMORY);
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(within(screen.getByTestId('memory-row-mem-008')).getByRole('button', { name: /פעולות עבור/ }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.remove') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-memory.removeMany.warning_one'))).toBeInTheDocument();
    expect(within(dialog).getByText(T('scr.product-memory.removeMany.reach', { count: '1', max: '1' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-memory.removeMany.confirm_one') }));
    await waitFor(() => expect(screen.queryByTestId('memory-row-mem-008')).toBeNull());
  });

  it('a removal sweeps entries of the same rule, source and subscription: the confirm says "up to N" and the toast reports the real number', async () => {
    act(() => {
      const s = useProductsStore.getState();
      const base = s.memory.find((m) => m.id === 'mem-001')!;
      useProductsStore.setState({ memory: [...s.memory, { ...base, id: 'mem-sweep', title: 'service account with owner role (renamed rule title)' }] });
    });
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(rowsOf()).toHaveLength(10);
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('button', { name: /Actions for/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from memory' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Up to 2 entries are removed: the 1 you picked plus entries of the same rule and source in the same subscription.')).toBeInTheDocument();
    expect(dialog.textContent ?? '').not.toMatch(/exactly/i);
    await user.click(within(dialog).getByRole('button', { name: 'Remove entry' }));
    await waitFor(() => expect(rowsOf()).toHaveLength(8));
    expect(useProductsStore.getState().memory.some((m) => m.id === 'mem-sweep')).toBe(false);
    expect(await screen.findByText('2 entries removed')).toBeInTheDocument();
  });

  it('the bulk confirm states the reach too and the help card lists all four stored kinds', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    const help = document.getElementById('memory-help-body') as HTMLElement;
    expect(within(help).getByText(T('scr.product-memory.help.dropped'))).toBeInTheDocument();
    expect(within(help).getByText(T('scr.product-memory.help.removal'))).toBeInTheDocument();
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('checkbox'));
    await user.click(within(screen.getByTestId('memory-row-mem-002')).getByRole('checkbox'));
    await user.click(within(await screen.findByTestId('bulk-bar')).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/^Up to 2 entries are removed/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('opens the detail drawer with kind, source, reason, the optional rule key and the removal impact, without invented fields', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('button', { name: /Entry details/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Memory entry' });
    expect(within(drawer).getByText('configurationfindings|svc-owner-role')).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.product-memory.impact.exclude'))).toBeInTheDocument();
    expect(within(drawer).queryByText(/History|Last seen|Created/)).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Memory entry' })).toBeNull());
    // an entry without a BL-24 rule key shows no rule-key row; a dropped one explains the removal
    await user.click(within(screen.getByTestId('memory-row-mem-004')).getByRole('button', { name: /Entry details/ }));
    const dropped = await screen.findByRole('dialog', { name: 'Memory entry' });
    expect(within(dropped).queryByText(T('scr.product-memory.col.ruleKey'))).toBeNull();
    expect(within(dropped).getByText(T('scr.product-memory.impact.dropped'))).toBeInTheDocument();
  });

  it('is read-only for viewers: no selection, no edit or remove', async () => {
    const { user } = setup(`${MEMORY}?role=viewer`);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    await user.click(within(screen.getByTestId('memory-row-mem-001')).getByRole('button', { name: /פעולות עבור/ }));
    expect(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.details') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-memory.action.remove') })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-memory.action.edit') })).toBeNull();
  });

  it('shows the entries that matched nothing in the latest scan (the persisted replacement), removable by editors with a per-entry error and dismiss', async () => {
    const { user } = setup(`${MEMORY}?memoryError=1`);
    const panel = await screen.findByTestId('unmatched-memory');
    expect(within(panel).getByText(T('scr.unmatched-memory.title_two', { count: '2' }))).toBeInTheDocument();
    expect(within(panel).getByTestId('unmatched-mem-005')).toBeInTheDocument();
    // a failing removal keeps the entry, shows the error text and a toast
    await user.click(within(panel).getAllByRole('button', { name: /הסרה מהזיכרון: / })[0]!);
    expect(await within(panel).findByText(T('scr.unmatched-memory.removeFailed', { err: 'HTTP 500' }))).toBeInTheDocument();
    expect(useProductsStore.getState().memory.some((m) => m.id === 'mem-005')).toBe(true);
    await user.click(within(panel).getByRole('button', { name: T('scr.unmatched-memory.dismiss') }));
    expect(screen.queryByTestId('unmatched-memory')).toBeNull();
  });

  it('removing an unmatched entry deletes it from the product memory', async () => {
    const { user } = setup(MEMORY);
    const panel = await screen.findByTestId('unmatched-memory');
    await user.click(within(panel).getByTestId('unmatched-mem-005').querySelector('button') as HTMLElement);
    await waitFor(() => expect(useProductsStore.getState().memory.some((m) => m.id === 'mem-005')).toBe(false));
    expect(within(screen.getByTestId('unmatched-memory')).getByText(T('scr.unmatched-memory.title_one'))).toBeInTheDocument();
    expect(screen.queryByTestId('memory-row-mem-005')).toBeNull();
  });

  it('viewers see the unmatched entries but get no remove button', async () => {
    setup(`${MEMORY}?role=viewer`);
    const panel = await screen.findByTestId('unmatched-memory');
    expect(within(panel).queryByRole('button', { name: /הסרה מהזיכרון/ })).toBeNull();
  });

  it('the per-product cap is 2000 entries (429 beyond it): the count line and the banner thresholds', async () => {
    setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.getByText('9 of 2,000 entries')).toBeInTheDocument();
    expect(capLevel(1799)).toBe('ok');
    expect(capLevel(1800)).toBe('near');
    expect(capLevel(2000)).toBe('full');
    expect(screen.queryByText(T('scr.product-memory.cap.fullTitle'))).toBeNull();
  });
});

describe('scans', () => {
  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: T('scr.product-scans.start') }));
    return screen.findByRole('dialog');
  };
  const productState = (id: string) => useProductsStore.getState().products.find((p) => p.id === id)!;

  it('a scan creates a Major DRAFT and never moves the pipeline status or the last published date', async () => {
    const before = productState('customer-portal');
    const { user, router } = setup(`${SCANS}?product=customer-portal`);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText(T('scr.product-scans.modal.willCreate', { version: '2.0' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    expect(await within(dialog).findByTestId('scan-running')).toBeInTheDocument();
    // the draft exists as soon as the scan starts (like the server), the status is untouched
    expect(useProductsStore.getState().versions.some((v) => v.id === 'customer-portal@2.0' && v.status === 'draft')).toBe(true);
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'done');
    const after = productState('customer-portal');
    expect(after.lastPublishedAt).toBe(before.lastPublishedAt);
    expect(after.lastPublishedVersion).toBe('1.4');
    expect(after.scanStatus).toBe(before.scanStatus);
    expect(after.draftExists).toBe(true);
    expect(useProductsStore.getState().scans[0]).toMatchObject({ status: 'done', draftVersion: '2.0' });
    await user.click(within(dialog).getByRole('button', { name: new RegExp(T('scr.product-scans.modal.openDraft', { version: '2.0' })) }));
    await waitFor(() => expect(router.state.location.pathname).toBe(VERSIONS));
    expect(router.state.location.search).toContain('focus=2.0');
  }, 20000);

  it('runs a scan with live progress and ends in an explicit PARTIAL state (failed types named) with the unmatched memory', async () => {
    const { user } = setup(`${SCANS}?product=mobile-api`);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'partial');
    expect(within(result).getByText(T('scr.product-scans.result.partialTitle'))).toBeInTheDocument();
    expect(within(result).getByText(T('scr.product-scans.result.excluded'))).toBeInTheDocument();
    expect(within(result).getByTestId('type-dataFindingsV2')).toHaveTextContent(T('scr.product-scans.type.failed'));
    expect(useProductsStore.getState().scans[0]?.status).toBe('partial');
    // the partial draft stays: the pipeline did not move and a new scan is refused until it is deleted
    expect(productState('mobile-api').lastPublishedVersion).toBe('4.2');
    expect(useProductsStore.getState().versions.some((v) => v.id === 'mobile-api@5.0' && v.status === 'draft')).toBe(true);
  }, 20000);

  it('a failed scan leaves an empty draft behind and says so', async () => {
    const { user } = setup(`${SCANS}?product=legacy-billing`);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'failed');
    expect(within(result).getByText(T('scr.product-scans.result.failedBody'))).toBeInTheDocument();
    expect(useProductsStore.getState().versions.some((v) => v.id === 'legacy-billing@6.0' && v.status === 'draft')).toBe(true);
    expect(productState('legacy-billing').lastPublishedVersion).toBe('5.7');
  }, 20000);

  it('refuses a scan while a draft is open (draft_exists): the warning explains it and offers the draft', async () => {
    const { user, router } = setup(SCANS);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText(T('scr.product-scans.err.draftExists.body'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.openDraft', { version: '2.1' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe(VERSIONS));
    expect(router.state.location.search).toContain('focus=2.1');
  });

  it.each([
    ['501', 'scr.product-scans.err.notConfigured.body'],
    ['network', 'scr.product-scans.err.network.body'],
    ['generic', 'scr.product-scans.err.generic.body'],
  ] as const)('start-scan error %s shows its message and re-enables the button', async (code, key) => {
    const scansBefore = useProductsStore.getState().scans.length;
    const { user } = setup(`${SCANS}?product=customer-portal&scanError=${code}`);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    expect(await within(dialog).findByText(T(key))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') })).toBeEnabled();
    expect(useProductsStore.getState().scans).toHaveLength(scansBefore); // nothing was started
  });

  it('only the product\'s own subscriptions are offered', async () => {
    const { user } = setup(`${SCANS}?product=payments-platform&state=default`);
    act(() => {
      const s = useProductsStore.getState();
      useProductsStore.setState({ versions: s.versions.filter((v) => v.id !== 'payments-platform@2.1') });
    });
    const dialog = await openDialog(user);
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes).toHaveLength(productState('payments-platform').subscriptionIds.length);
    expect(within(dialog).queryByText('acme-sandbox')).toBeNull();
  });

  it('while running the only exit is "Close in background" (no cancel): the dialog closes, a toast says it continues and the scan finishes on its own', async () => {
    const { user } = setup(`${SCANS}?product=customer-portal`);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    await within(dialog).findByTestId('scan-running');
    expect(within(dialog).queryByRole('button', { name: /ביטול הסריקה|Cancel scan/ })).toBeNull();
    expect(within(dialog).getByText(T('scr.product-scans.modal.closeBackgroundNote'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.closeBackground') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(T('scr.product-scans.toast.background', { name: isolate('customer-portal') }))).toBeInTheDocument();
    // the scan is still running on the "server" and the draft exists
    expect(useProductsStore.getState().scans[0]?.status).toBe('running');
    expect(productState('customer-portal').draftExists).toBe(true);
    await waitFor(() => expect(useProductsStore.getState().scans[0]?.status).toBe('done'), { timeout: 9000 });
    expect(productState('customer-portal').lastPublishedVersion).toBe('1.4');
  }, 20000);

  it('Escape while running is also "close in background" (the scan is not stopped)', async () => {
    const { user } = setup(`${SCANS}?product=customer-portal`);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    await within(dialog).findByTestId('scan-running');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(useProductsStore.getState().scans[0]?.status).toBe('running');
  });

  it('a history row opens the result drawer with the unmatched memory; a draft that is no longer on the timeline is not linked', async () => {
    const { user } = setup(SCANS);
    await user.click(await screen.findByRole('button', { name: /תוצאות הסריקה מ-/ }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.product-scans.drawer.title') });
    expect(within(drawer).getByTestId('scan-result')).toHaveAttribute('data-status', 'partial');
    expect(within(drawer).getByText('rule-007')).toBeInTheDocument();
    expect(within(drawer).getByTestId('unmatched-memory')).toBeInTheDocument();
    // the payments fixture scan made Major draft 3.0, which is not on the timeline any more
    expect(within(drawer).getByText(T('scr.product-scans.drawer.draftGone', { version: '3.0' }))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /v3\.0/ })).toBeNull();
  });

  it('shows the last PUBLISHED date and says the pipeline only moves on publish while a draft is open', async () => {
    setup(SCANS);
    expect(await screen.findByText(T('scr.product-scans.due.draftOpen', { version: '2.1' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.product-scans.due.last'))).toBeInTheDocument();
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

  it('keeps a free-text environment of an existing product (it is not forced into an enum on edit)', async () => {
    act(() => {
      const s = useProductsStore.getState();
      useProductsStore.setState({ products: s.products.map((p) => (p.id === 'payments-platform' ? { ...p, env: 'AWS Production' } : p)) });
    });
    const { user } = setup(SETTINGS);
    const env = await screen.findByRole('combobox', { name: new RegExp(T('scr.products-registry.form.env')) });
    expect(env).toHaveValue('AWS Production');
    const name = screen.getByLabelText(new RegExp(T('scr.products-registry.form.name')));
    await user.type(name, '-x');
    await user.click(within(await screen.findByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(useProductsStore.getState().products.find((p) => p.id === 'payments-platform')?.name).toBe('payments-platform-x'));
    expect(useProductsStore.getState().products.find((p) => p.id === 'payments-platform')?.env).toBe('AWS Production');
  });

  it('the scan frequency is monthly / quarterly / annual (the DB CHECK), not a number of days', async () => {
    setup(SETTINGS, 'en');
    const freq = await screen.findByRole('combobox', { name: new RegExp(T('scr.products-registry.form.freq')) });
    expect(freq).toHaveTextContent('Quarterly');
    await userEvent.setup().click(freq);
    expect((await screen.findAllByRole('option')).map((o) => (o.textContent ?? '').trim())).toEqual(['Monthly', 'Quarterly', 'Annual']);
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
