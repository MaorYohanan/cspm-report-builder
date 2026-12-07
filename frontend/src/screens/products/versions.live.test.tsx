import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkingReportSource } from '../../data';
import { liveReportDoc } from '../../data/report';
import type { VersionSummaryRaw } from '../../api/types';
import { fixtureBody, meAs } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The Versions tab in LIVE mode (route /products/:productId/versions): the list is the RECORDED GET .../versions of product-b
 * (two published versions, 1.1 and 1.0). POST / DELETE / publish bodies are not recorded (the recorder is GET only): the
 * responses below are hand-typed from the route code (products.py `_version_summary`), marked "hand-typed".
 */
installLiveEnv();

const PATH = '/products/product-b/versions';
const recorded = () => fixtureBody<VersionSummaryRaw[]>('versions.list');
/** hand-typed: the open draft 1.2 on top of the recorded list (the list is newest saved first) */
const draft12: VersionSummaryRaw = { version: '1.2', reportVersion: '1.0', versionNotes: 'work in progress', versionType: 'minor', status: 'draft', savedAt: '2026-07-20T08:30:00Z', publishedAt: null, riskScore: 9 };
const withDraft = () => [draft12, ...recorded()];
const summary = (over: Partial<VersionSummaryRaw>): VersionSummaryRaw => ({ ...draft12, ...over });

const menuOf = (v: string) => screen.findByRole('button', { name: T('scr.product-versions.row.moreNamed', { name: `v${v}` }) });
const ready = () => screen.findByText(T('scr.product-versions.timeline.title'));

beforeEach(() => {
  liveReportDoc.getState().reset();
});

afterEach(() => {
  liveReportDoc.getState().reset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('versions tab in live mode: reads GET /api/products/<id>/versions', () => {
  it('lists the recorded versions newest first with the published badge, live tab links and no demo chip', async () => {
    const { api } = setupLive(PATH);
    await ready();
    const rows = screen.getAllByTestId(/^version-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['version-1.1', 'version-1.0']);
    expect(within(rows[0]!).getByText(T('scr.product-versions.status.published'))).toBeInTheDocument();
    expect(within(rows[0]!).getByText(T('scr.product-versions.row.current'))).toBeInTheDocument();
    // the list endpoint has no findings count and no author: the row claims neither
    expect(within(rows[0]!).queryByText(/findings?$/i)).toBeNull();
    expect(screen.getByRole('link', { name: T('scr.product.tab.compare') })).toHaveAttribute('href', '/products/product-b/compare');
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(api.callsTo('GET', '/api/products/product-b/versions')).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('draws the risk trend of the published versions (recorded risks 15 then 5)', async () => {
    setupLive(PATH);
    await ready();
    expect(screen.queryByText(T('scr.product-versions.trend.needTitle'))).toBeNull();
    expect(screen.getByText(T('scr.product-versions.trend.subtitle', { count: '2' }))).toBeInTheDocument();
  });

  it('loading -> skeleton, then the timeline', async () => {
    setupLive(PATH, [{ url: '/api/products/product-b/versions', body: recorded(), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await ready()).toBeInTheDocument();
  });

  it('empty (no versions): the empty state offers the new check to an editor', async () => {
    setupLive(PATH, [{ url: '/api/products/product-b/versions', body: [] }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: T('scr.product-versions.newCheck') }).length).toBeGreaterThan(0);
  });

  it('error -> the message of the error kind (never the server text); Retry recovers', async () => {
    const { api } = setupLive(PATH, [{ url: '/api/products/product-b/versions', status: 500, body: { error: 'Internal: secret' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(banner).not.toHaveTextContent('secret');
    api.prepend({ url: '/api/products/product-b/versions', body: recorded() });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await ready()).toBeInTheDocument();
  });

  it('a product that does not exist shows the not-found state, not a versions error', async () => {
    setupLive('/products/product-h/versions');
    expect(await screen.findByTestId('product-not-found')).toBeInTheDocument();
    expect(screen.getByText(T('scr.product-pages.live.notFound.title'))).toBeInTheDocument();
  });
});

describe('roles come from the session', () => {
  it('viewer: read-only (no save card, no publish / delete) but can still compare and load', async () => {
    const { user } = setupLive(PATH, [meAs('viewer'), { url: '/api/products/product-b/versions', body: withDraft() }]);
    await ready();
    await waitFor(() => expect(screen.queryByText(T('scr.product-versions.save.title'))).toBeNull());
    await user.click(await menuOf('1.2'));
    expect(screen.queryByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-versions.row.delete') })).toBeNull();
    expect(screen.getByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.json')) })).toBeInTheDocument();
  });

  it('editor: can save and publish, cannot delete', async () => {
    const { user } = setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: withDraft() }]);
    expect(await screen.findByText(T('scr.product-versions.save.title'))).toBeInTheDocument();
    await user.click(await menuOf('1.2'));
    expect(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-versions.row.delete') })).toBeNull();
  });

  it('admin: delete is offered', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/versions', body: withDraft() }]);
    await user.click(await menuOf('1.2'));
    expect(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') })).toBeInTheDocument();
  });
});

describe('save a version = create a DRAFT (POST), publishing is a separate call', () => {
  it('without a working report the card says why and the save is disabled (nothing is sent)', async () => {
    const { api } = setupLive(PATH);
    expect(await screen.findByTestId('save-blocked')).toHaveTextContent(T('scr.product-pages.live.save.noReport'));
    expect(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '1.2' }) })).toBeDisabled();
    expect(api.callsTo('POST', '/api/products/product-b/versions')).toHaveLength(0);
  });

  it('previews the next version from the latest PUBLISHED one (rollover included), POSTs type + notes + snapshot, then refetches', async () => {
    setWorkingReportSource(() => ({ meta: { reportVersion: '1.0' }, findings: [] }));
    const { api, user } = setupLive(PATH, [meAs('editor'), { method: 'POST', url: '/api/products/product-b/versions', status: 201, body: summary({ version: '1.2', versionNotes: 'hello' }) }]);
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v1.2'); // hand-typed expectation of nextVersionAfter('1.1','minor')
    await user.click(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) }));
    expect(screen.getByTestId('next-version')).toHaveTextContent('v2.0');
    await user.click(screen.getByRole('radio', { name: new RegExp(T('scr.product-versions.save.minor')) }));
    await user.type(screen.getByLabelText(new RegExp(T('scr.product-versions.save.notes'))), 'hello');
    api.prepend({ url: '/api/products/product-b/versions', body: withDraft() }); // what the list answers after the save
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '1.2' }) }));
    await waitFor(() => expect(api.callsTo('POST', '/api/products/product-b/versions')).toHaveLength(1));
    expect(api.callsTo('POST', '/api/products/product-b/versions')[0]!.body).toEqual({ type: 'minor', notes: 'hello', snapshot: { meta: { reportVersion: '1.0' }, findings: [] } });
    expect(await screen.findByText(T('scr.product-versions.toast.saved', { version: '1.2' }))).toBeInTheDocument();
    // the card switched to "update draft" once the list showed the draft
    expect(await screen.findByText(T('scr.product-versions.save.draftOpenTitle', { version: '1.2' }))).toBeInTheDocument();
    expect(api.callsTo('GET', '/api/products/product-b/versions').length).toBeGreaterThanOrEqual(2);
  });

  it('draft_exists mode: with a draft open Major / Minor are hidden and the save is type "draft" (an in-place update)', async () => {
    setWorkingReportSource(() => ({ meta: {}, findings: [] }));
    const { api, user } = setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'POST', url: '/api/products/product-b/versions', status: 201, body: summary({ versionNotes: 'second thoughts' }) }]);
    expect(await screen.findByText(T('scr.product-versions.save.draftOpenTitle', { version: '1.2' }))).toBeInTheDocument();
    expect(screen.queryByTestId('next-version')).toBeNull();
    expect(screen.queryByRole('radio', { name: new RegExp(T('scr.product-versions.save.major')) })).toBeNull();
    const notes = screen.getByLabelText(new RegExp(T('scr.product-versions.save.notes')));
    expect(notes).toHaveValue('work in progress'); // starts with the draft's notes: updating replaces them
    await user.clear(notes);
    await user.type(notes, 'second thoughts');
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submitDraft', { version: '1.2' }) }));
    await waitFor(() => expect(api.callsTo('POST', '/api/products/product-b/versions')).toHaveLength(1));
    expect(api.callsTo('POST', '/api/products/product-b/versions')[0]!.body).toMatchObject({ type: 'draft', notes: 'second thoughts' });
    expect(await screen.findByText(T('scr.product-versions.toast.draftUpdated', { version: '1.2' }))).toBeInTheDocument();
  });

  it('a 409 "a draft exists" from the server (someone else saved one) says so, keeps the notes and re-reads the list', async () => {
    setWorkingReportSource(() => ({ meta: {}, findings: [] }));
    const hebrew409 = { error: 'יש לפרסם או למחוק את הטיוטה הקיימת לפני יצירת גרסה חדשה' }; // the recorded wording of the route
    const { api, user } = setupLive(PATH, [meAs('editor'), { method: 'POST', url: '/api/products/product-b/versions', status: 409, body: hebrew409 }]);
    await user.type(await screen.findByLabelText(new RegExp(T('scr.product-versions.save.notes'))), 'keep me');
    api.prepend({ url: '/api/products/product-b/versions', body: withDraft() });
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '1.2' }) }));
    expect(await screen.findByText(T('scr.product-versions.save.draftExists409'))).toBeInTheDocument();
    expect(await screen.findByText(T('scr.product-versions.save.draftOpenTitle', { version: '1.2' }))).toBeInTheDocument();
  });

  it('a 403 on save is the forbidden message', async () => {
    setWorkingReportSource(() => ({ meta: {}, findings: [] }));
    const { user } = setupLive(PATH, [meAs('editor'), { method: 'POST', url: '/api/products/product-b/versions', status: 403, body: { error: 'Forbidden' } }]);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.save.submit', { version: '1.2' }) }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });

  it('notes are limited to 500 characters (the server truncates at 1000)', async () => {
    setupLive(PATH, [meAs('editor')]);
    expect(await screen.findByLabelText(new RegExp(T('scr.product-versions.save.notes')))).toHaveAttribute('maxlength', '500');
  });
});

describe('publish (immutable) and delete', () => {
  it('publish is a separate confirmed call: confirm explains immutability, POST .../publish, list refetched', async () => {
    const { api, user } = setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'POST', url: '/api/products/product-b/versions/1.2/publish', body: summary({ status: 'published', publishedAt: '2026-07-20T09:00:00Z' }) }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.publish.body'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/products/product-b/versions/1.2/publish')).toHaveLength(0); // nothing before the confirmation
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.publish.confirm') }));
    await waitFor(() => expect(api.callsTo('POST', '/api/products/product-b/versions/1.2/publish')).toHaveLength(1));
    expect(await screen.findByText(T('scr.product-versions.toast.published', { version: '1.2' }))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/products/product-b/versions').length).toBeGreaterThanOrEqual(2));
  });

  it('cancelling the publish confirm sends nothing', async () => {
    const { api, user } = setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: withDraft() }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('a 409 "already published" on publish is told as such', async () => {
    const { user } = setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'POST', url: '/api/products/product-b/versions/1.2/publish', status: 409, body: { error: 'Version already published' } }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.publish')) }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-versions.publish.confirm') }));
    expect(await screen.findByText(T('scr.product-pages.live.publish.already', { version: '1.2' }))).toBeInTheDocument();
  });

  it('a draft is deleted after a danger confirmation (DELETE), admin only', async () => {
    const { api, user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'DELETE', url: '/api/products/product-b/versions/1.2', body: draft12 }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    await waitFor(() => expect(api.callsTo('DELETE', '/api/products/product-b/versions/1.2')).toHaveLength(1));
    expect(await screen.findByText(T('scr.product-versions.toast.deleted', { version: '1.2' }))).toBeInTheDocument();
  });

  it('a published version is refused client-side with the 409 copy: no request is sent', async () => {
    const { api, user } = setupLive(PATH, [meAs('admin')]);
    await user.click(await menuOf('1.1'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-versions.delete.blocked409'))).toBeInTheDocument();
    expect(api.callsTo('DELETE', '/api/products/product-b/versions/1.1')).toHaveLength(0);
  });

  it('the server 409 "published" (published in the meantime) maps to the same hint, not the server text', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'DELETE', url: '/api/products/product-b/versions/1.2', status: 409, body: { error: 'Cannot delete a published version' } }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    const dialog = await screen.findByText(T('scr.product-versions.delete.blocked409'));
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByText(/Cannot delete a published version/)).toBeNull();
  });

  it('the server 409 "scan running" is the scan-running hint', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'DELETE', url: '/api/products/product-b/versions/1.2', status: 409, body: { error: 'סריקה פעילה — המתן לסיומה לפני מחיקה' } }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    expect(await screen.findByText(T('scr.product-versions.delete.scanRunning409'))).toBeInTheDocument();
  });

  it('a 403 on delete is the forbidden message', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/versions', body: withDraft() }, { method: 'DELETE', url: '/api/products/product-b/versions/1.2', status: 403, body: { error: 'Forbidden' } }]);
    await user.click(await menuOf('1.2'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-versions.row.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-versions.delete.confirm') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });
});

describe('hand-offs that need the report workspace', () => {
  it('JSON download fetches the stored version (GET .../versions/<v>) and saves it as v<version>.json', async () => {
    const create = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const { api, user } = setupLive(PATH, [{ url: '/api/products/product-b/versions/1.1', body: fixtureBody('versions.detail') }]);
    await user.click(await menuOf('1.1'));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.json')) }));
    await waitFor(() => expect(api.callsTo('GET', '/api/products/product-b/versions/1.1')).toHaveLength(1));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(downloads).toEqual(['v1.1.json']);
    expect(await screen.findByText(T('scr.product-versions.toast.json', { name: 'v1.1.json' }))).toBeInTheDocument();
  });

  // The live PDF of a stored version is covered by versionPdf.live.test.tsx (it used to end in a "not connected yet" note).

  it('Load into the report (empty working report): no question, GET versions/<v>, the report becomes the version (product + loaded), then the Findings step', async () => {
    const { api, user, router } = setupLive(PATH, [{ url: '/api/products/product-b/versions/1.1', body: fixtureBody('versions.detail') }]);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v1.1' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/findings'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const doc = liveReportDoc.getState();
    // the recorded detail has 3 findings; its top-level `version` is the string "1.1" (the server overwrites it), formDraft is ignored
    expect(doc.findings).toHaveLength(3);
    expect(doc.formDraft).toBeNull();
    expect(doc.ctx).toMatchObject({ productId: 'product-b', loaded: { version: '1.1', status: 'published' } });
    expect(doc.origin).toBe('loaded-version');
    expect(doc.isDirty()).toBe(false);
    expect(api.callsTo('GET', '/api/products/product-b/versions/1.1')).toHaveLength(1);
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('Load with unsaved work: the guard asks; cancel replaces nothing, confirm replaces', async () => {
    liveReportDoc.getState().loadSnapshot({ version: 1, meta: { client: 'Synthetic Work', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' }, findings: [{ id: 'MINE-1', title: 'Synthetic own finding', severity: 'high', category: 'CSPM' }] }, 'file');
    const { user, router } = setupLive(PATH, [{ url: '/api/products/product-b/versions/1.1', body: fixtureBody('versions.detail') }]);
    const button = await screen.findByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v1.1' }) });
    await user.click(button);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(T('scr.report-load.guard.nonEmpty', { name: 'v1.1' }));
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(liveReportDoc.getState().findings.map((f) => f.id)).toEqual(['MINE-1']);
    expect(router.state.location.pathname).toBe(PATH);
    await user.click(button);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-load.guard.confirm') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/findings'));
    expect(liveReportDoc.getState().findings).toHaveLength(3);
  });

  it('a version that is gone (404): the error is shown and the report is untouched', async () => {
    liveReportDoc.getState().loadSnapshot({ version: 1, meta: { client: 'Synthetic Work', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' }, findings: [{ id: 'MINE-1', title: 'Synthetic own finding', severity: 'high', category: 'CSPM' }] }, 'file');
    const { user, router } = setupLive(PATH, [{ url: '/api/products/product-b/versions/1.1', status: 404, body: fixtureBody('errors.version-not-found') }]);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v1.1' }) }));
    expect(await screen.findByText(T('scr.api.err.notFound'))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(liveReportDoc.getState().findings.map((f) => f.id)).toEqual(['MINE-1']);
    expect(router.state.location.pathname).toBe(PATH);
  });

  it('a viewer may load a version', async () => {
    const { user } = setupLive(PATH, [meAs('viewer'), { url: '/api/products/product-b/versions/1.1', body: fixtureBody('versions.detail') }]);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.row.loadNamed', { name: 'v1.1' }) }));
    await waitFor(() => expect(liveReportDoc.getState().findings).toHaveLength(3));
  });

  it('Compare opens the live compare tab with the pair preselected (predecessor -> version)', async () => {
    const { router, user } = setupLive(PATH);
    await user.click(await screen.findByRole('button', { name: T('scr.product-versions.row.compareNamed', { name: 'v1.1' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-b/compare'));
    expect(router.state.location.search).toBe('?from=1.0&to=1.1');
  });
});

/* ------------------------------------------------------------------ item h: versions are numbered per (product, environment) */
describe('versions per environment (prod 1.0 and dev 1.0 coexist)', () => {
  /** hand-typed: the list answers newest saved first */
  const row = (version: string, environment: string, over: Partial<VersionSummaryRaw> = {}): VersionSummaryRaw => ({ ...draft12, version, environment, status: 'published', publishedAt: '2026-07-21T08:30:00Z', versionNotes: '', ...over });
  const lines = () => [row('1.1', 'dev', { savedAt: '2026-07-22T08:30:00Z' }), row('1.0', 'dev', { savedAt: '2026-07-21T08:30:00Z' }), row('1.0', 'prod', { savedAt: '2026-07-20T08:30:00Z' })];
  const LIST = { url: '/api/products/product-b/versions', body: lines() };

  it('two versions with the same number are two rows, each with its environment', async () => {
    setupLive(PATH, [LIST]);
    await ready();
    const rows = screen.getAllByTestId(/^version-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['version-dev@1.1', 'version-dev@1.0', 'version-prod@1.0']);
    expect(within(rows[2]!).getByText('prod')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('dev')).toBeInTheDocument();
  });

  it('the save card joins the environment of the newest version: its next number is that line\'s, and the POST names the environment', async () => {
    setWorkingReportSource(() => ({ meta: { reportVersion: '1.0' }, findings: [] }));
    const { api, user } = setupLive(PATH, [meAs('editor'), LIST, { method: 'POST', url: '/api/products/product-b/versions', status: 201, body: row('1.2', 'dev', { status: 'draft', publishedAt: null }) }]);
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v1.2'); // dev has 1.0 and 1.1; prod's 1.0 is another line
    await user.click(screen.getByRole('button', { name: T('scr.product-versions.save.submit', { version: '1.2' }) }));
    await waitFor(() => expect(api.callsTo('POST', '/api/products/product-b/versions')).toHaveLength(1));
    expect(api.callsTo('POST', '/api/products/product-b/versions')[0]!.body).toMatchObject({ type: 'minor', environment: 'dev' });
  });

  it('an open draft blocks only its own environment: the report loaded from prod saves a new version there while dev has a draft', async () => {
    setWorkingReportSource(() => ({ meta: { reportVersion: '1.0' }, findings: [] }));
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().setCtx({ productId: 'product-b', loaded: { version: 'prod@1.0', status: 'published' } });
    const list = [row('1.2', 'dev', { status: 'draft', publishedAt: null, savedAt: '2026-07-23T08:30:00Z' }), ...lines()];
    setupLive(PATH, [meAs('editor'), { url: '/api/products/product-b/versions', body: list }]);
    // prod has no draft: the next number is prod's (1.0 -> 1.1), not dev's
    expect(await screen.findByTestId('next-version')).toHaveTextContent('v1.1');
    expect(screen.queryByText(T('scr.product-versions.save.draftOpenTitle', { version: '1.2' }))).toBeNull();
  });
});

describe('new check from a product asks what it covers', () => {
  const A = '/products/product-a/versions'; // recorded: subscriptions sub-001 and sub-002, no stage in its env

  it('with several subscriptions it asks which ones (all ticked) and the environment, then opens Details with the answer', async () => {
    const { router, user } = setupLive(A, [meAs('editor')]);
    await user.click((await screen.findAllByRole('button', { name: T('scr.product-versions.newCheck') }))[0]!);
    const dialog = await screen.findByRole('dialog');
    const first = within(dialog).getByRole('checkbox', { name: 'sub-001' });
    const second = within(dialog).getByRole('checkbox', { name: 'sub-002' });
    expect(first).toBeChecked();
    expect(second).toBeChecked();
    await user.click(second);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-versions.newCheckDlg.start') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/details'));
    const q = new URLSearchParams(router.state.location.search);
    expect(q.get('forProduct')).toBe('product-a');
    expect(q.get('subs')).toBe('sub-001');
    expect(q.get('env')).toBe('none');
  });

  it('unticking every subscription blocks the start; cancel goes nowhere', async () => {
    const { router, user } = setupLive(A, [meAs('editor')]);
    await user.click((await screen.findAllByRole('button', { name: T('scr.product-versions.newCheck') }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'sub-001' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'sub-002' }));
    expect(within(dialog).getByRole('button', { name: T('scr.product-versions.newCheckDlg.start') })).toBeDisabled();
    expect(within(dialog).getByText(T('scr.product-versions.newCheckDlg.pickOne'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.pathname).toBe(A);
  });
});
