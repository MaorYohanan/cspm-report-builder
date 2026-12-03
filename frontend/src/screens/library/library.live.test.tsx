import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputFileRaw, StateFileRaw } from '../../api/types';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { liveReportDoc } from '../../data/report';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/*
 * The LIBRARY in LIVE mode (route /library/files). The lists are the RECORDED responses of the Flask API (`list-states.json`: 4 states, one
 * damaged; `list-outputs.json`: 7 files, two of them with no known type), served by a tiny stateful fake that also applies deletes and uploads,
 * so "the list is read again after a write" is observable. Per-file failures (404, 429, 500 ...) are routes placed in front.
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
  liveReportDoc.getState().reset();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
  });
  initPrefs();
});

afterEach(() => {
  liveReportDoc.getState().reset();
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
});

const lastSegment = (req: RecordedCall) => decodeURIComponent(req.path.split('/').pop() ?? '');

interface Lib {
  states: StateFileRaw[];
  outputs: OutputFileRaw[];
}

/** A fake library directory: list (paged like the server), delete and upload act on it. `extra` routes win. */
function libraryServer(init?: Partial<Lib>): { lib: Lib; routes: MockRoute[] } {
  const lib: Lib = {
    states: init?.states ?? fixtureBody<StateFileRaw[]>('list-states').map((s) => ({ ...s })),
    outputs: init?.outputs ?? fixtureBody<{ files: OutputFileRaw[] }>('list-outputs').files.map((f) => ({ ...f })),
  };
  let uploaded = 0;
  return {
    lib,
    routes: [
      { url: '/api/list-states', body: () => lib.states },
      {
        url: '/api/list-outputs',
        body: (req: RecordedCall) => {
          const page = Number(req.query.get('page') ?? 1);
          const size = Number(req.query.get('page_size') ?? 100);
          return { files: lib.outputs.slice((page - 1) * size, page * size), total: lib.outputs.length, page, page_size: size };
        },
      },
      {
        method: 'DELETE',
        url: /^\/api\/delete-state\//,
        body: (req: RecordedCall) => {
          lib.states = lib.states.filter((s) => s.id !== lastSegment(req));
          return { deleted: true };
        },
      },
      {
        method: 'DELETE',
        url: /^\/api\/delete-output\//,
        body: (req: RecordedCall) => {
          lib.outputs = lib.outputs.filter((o) => o.filename !== lastSegment(req));
          return { deleted: true };
        },
      },
      {
        method: 'POST',
        url: '/api/upload-state',
        status: 201,
        body: () => {
          uploaded += 1;
          const id = String(uploaded).padStart(12, '0');
          lib.states = [...lib.states, { id, filename: `state_${id}.json`, client: '', reportDate: '', size: 10, corrupted: false }];
          return { id, filename: `state_${id}.json` };
        },
      },
    ],
  };
}

function setup(extra: readonly MockRoute[] = [], init?: Partial<Lib>, path = '/library/files') {
  const server = libraryServer(init);
  api = installFetchMock(liveRoutes({ extra: [...extra, ...server.routes] }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view, lib: server.lib };
}

const table = () => screen.findByRole('table');
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-file-id="${id}"]`);
const statesTab = () => screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.states')) });
const deleteBtn = (name: string) => screen.getByRole('button', { name: T('scr.library.deleteAria', { name }) });
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>, label: string | RegExp = T('common.delete')) =>
  user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: label }));
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const calls = (method: string, prefix: string) => api.calls.filter((c) => c.method === method && c.path.startsWith(prefix));
const jsonFile = (name = 'saved-state.json', content = '{"meta":{}}') => new File([content], name, { type: 'application/json' });

const manyOutputs = (count: number): OutputFileRaw[] => Array.from({ length: count }, (_v, i) => ({ filename: `report-${String(i).padStart(4, '0')}.pdf`, size: 1000 + i, type: 'pdf' }));

describe('library in live mode: data comes from /api/list-states and /api/list-outputs', () => {
  it('lists the recorded outputs and states (not the mock fixtures), counts them, no demo chip', async () => {
    setup();
    await table();
    expect(screen.getByText(T('scr.library.meta.outputs', { count: '7' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.library.meta.states', { count: '4' }))).toBeInTheDocument();
    expect(rowOf('example-report-he.pdf')).not.toBeNull();
    expect(screen.queryByText('payments-platform-2.0-report-he.pdf')).toBeNull(); // a mock fixture file
    expect(screen.queryByTestId('demo-data-chip')).toBeNull(); // the screen is wired
    expect(api.callsTo('GET', '/api/list-states')).toHaveLength(1);
    expect(api.callsTo('GET', '/api/list-outputs')).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('output rows show the name, the type and the size only; a type the client does not know is "Other"', async () => {
    setup();
    await table();
    const headers = screen.getAllByRole('columnheader').map((h) => (h.textContent ?? '').trim());
    expect(headers.join('|')).not.toMatch(/product|version|owner|created|days/i);
    const pdf = rowOf('example-report-he.pdf')!;
    expect(within(pdf).getByText(T('scr.library.type.pdf'))).toBeInTheDocument();
    expect(pdf).toHaveTextContent(/1 KB/);
    expect(within(rowOf('example-notes.txt')!).getByText(T('scr.library.type.other'))).toBeInTheDocument();
    expect(within(rowOf('example-no-extension')!).getByText(T('scr.library.type.other'))).toBeInTheDocument();
  });

  it('the type filter offers the types that exist in the list', async () => {
    const { user } = setup();
    await table();
    await user.click(screen.getByRole('combobox', { name: T('scr.library.typeFilter') }));
    const options = (await screen.findAllByRole('option')).map((o) => (o.textContent ?? '').trim());
    expect(options).toEqual([T('scr.library.type.all'), T('scr.library.type.pdf'), T('scr.library.type.zip'), T('scr.library.type.html'), T('scr.library.type.csv'), T('scr.library.type.xlsx'), T('scr.library.type.other')]);
  });

  it('saved states show the client and the report date from the file, flag a damaged file, and have no type filter (one type)', async () => {
    const { user } = setup();
    await user.click(await statesTab());
    const row = rowOf('a1b2c3d4e5f6')!;
    expect(row).toHaveTextContent('Example Client');
    expect(row).toHaveTextContent(/15 Jan 2026/);
    expect(within(rowOf('aaaaaaaaaaaa')!).getByText(T('scr.library.corrupted'))).toBeInTheDocument();
    expect(within(rowOf('aaaaaaaaaaaa')!).getByRole('button', { name: new RegExp(T('scr.library.load')) })).toBeDisabled();
    expect(screen.queryByRole('combobox', { name: T('scr.library.typeFilter') })).toBeNull();
  });

  it('a report date that is not a date is shown as written (no crash)', async () => {
    const states: StateFileRaw[] = [{ id: 'bbbbbbbbbbbb', filename: 'state_bbbbbbbbbbbb.json', client: 'Odd', reportDate: 'Q3 2026', size: 10, corrupted: false }];
    const { user } = setup([], { states });
    await user.click(await statesTab());
    expect(rowOf('bbbbbbbbbbbb')).toHaveTextContent('Q3 2026');
  });

  const health = (days?: number): MockRoute => ({ url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: false, ...(days === undefined ? {} : { output_retention_days: days }) } });

  it('retention copy without the number (an older server does not send it): generic, no days, no CLEANUP_DAYS', async () => {
    setup([health()], { states: [], outputs: [] });
    const banner = await screen.findByText(T('scr.library.retention.generic'));
    await waitFor(() => expect(api.callsTo('GET', '/api/health').length).toBeGreaterThan(0));
    expect(banner.textContent ?? '').not.toMatch(/\d|CLEANUP_DAYS/);
  });

  it('the "what is kept" card without the number stays generic', async () => {
    setup([health()]);
    await table();
    await waitFor(() => expect(api.callsTo('GET', '/api/health').length).toBeGreaterThan(0));
    const text = screen.getByText(T('scr.library.keep.outputs')).textContent ?? '';
    expect(text).toMatch(/server starts/);
    expect(text).not.toMatch(/\d|CLEANUP_DAYS/);
  });

  it('a failed health call keeps the generic copy and the library works', async () => {
    setup([{ url: '/api/health', status: 500, body: { error: 'x' } }]);
    await table();
    expect(screen.getByText(T('scr.library.keep.outputs'))).toBeInTheDocument();
  });

  it('the real retention (output_retention_days) is printed: "older than 45 days", in the card and in the empty-library note', async () => {
    setup([health(45)]);
    await table();
    const li = await screen.findByText(T('scr.library.keep.outputsDays_other', { count: '45' }));
    expect(li.textContent).toMatch(/older than 45 days/);
    expect(screen.queryByText(T('scr.library.keep.outputs'))).toBeNull();
    api.restore();
    document.body.innerHTML = '';
    setup([health(45)], { states: [], outputs: [] });
    expect(await screen.findByText(T('scr.library.retention.days_other', { count: '45' }))).toHaveTextContent(/older than 45 days/);
  });

  it('1 day is singular, and 0 means the cleanup is off (kept until deleted, no "older than")', async () => {
    setup([health(1)]);
    await table();
    expect((await screen.findByText(T('scr.library.keep.outputsDays_one', { count: '1' }))).textContent).toMatch(/older than 1 day\.$/);
    api.restore();
    document.body.innerHTML = '';
    setup([health(0)]);
    await table();
    const li = await screen.findByText(T('scr.library.keep.outputsNever'));
    expect(li.textContent).not.toMatch(/older than/);
  });

  it('loading -> skeleton, then the table', async () => {
    setup([{ url: '/api/list-states', body: fixtureBody('list-states'), delayMs: 60 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('empty: the empty library with the retention note and the upload card', async () => {
    setup([], { states: [], outputs: [] });
    expect(await screen.findByText(T('scr.library.emptyAll'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.library.upload.title'))).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('error -> banner with the message of the error KIND (never the server text); Retry refetches and recovers', async () => {
    setup([{ url: '/api/list-states', status: 500, body: { error: 'internal error' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(banner).toHaveTextContent(T('scr.api.err.server'));
    expect(banner).not.toHaveTextContent('internal error');
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('outputs are read page by page (200 each) until the total is reached', async () => {
    setup([], { outputs: manyOutputs(450) });
    await table();
    expect(api.callsTo('GET', '/api/list-outputs').map((c) => c.query.get('page'))).toEqual(['1', '2', '3']);
    expect(api.callsTo('GET', '/api/list-outputs').every((c) => c.query.get('page_size') === '200')).toBe(true);
    expect(screen.getByText(T('scr.library.meta.outputs', { count: '450' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.library.count', { shown: '450', total: '450' }))).toBeInTheDocument();
    expect(screen.queryByText(/The server holds/)).toBeNull();
  });

  it('a directory bigger than the page cap is cut and the screen says so', async () => {
    setup([], { outputs: manyOutputs(5100) });
    await table();
    expect(api.callsTo('GET', '/api/list-outputs')).toHaveLength(25);
    expect(screen.getByText(T('scr.library.truncated', { total: '5,100', shown: '5,000' }))).toBeInTheDocument();
  });
});

describe('library in live mode: roles', () => {
  it('a viewer can read, download and load, but not delete or upload', async () => {
    const { user } = setup([meAs('viewer')]);
    await table();
    for (const b of screen.getAllByRole('button', { name: /^Delete / })) expect(b).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /^Download / })[0]).toBeEnabled();
    expect(fileInput()).toBeDisabled();
    expect(screen.getByText(T('scr.library.viewerNote'))).toBeInTheDocument();
    await user.click(await statesTab());
    expect(within(rowOf('a1b2c3d4e5f6')!).getByRole('button', { name: new RegExp(T('scr.library.load')) })).toBeEnabled();
  });

  it('an editor can delete and upload', async () => {
    setup([meAs('editor')]);
    await table();
    await waitFor(() => expect(deleteBtn('example-notes.txt')).toBeEnabled());
    expect(screen.queryByText(T('scr.library.viewerNote'))).toBeNull();
  });
});

describe('library in live mode: download and load', () => {
  function stubDownload() {
    const create = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    return { create, downloads };
  }

  it('downloading an output fetches /api/download-output/<name> and saves it under the server file name', async () => {
    const { create, downloads } = stubDownload();
    const { user } = setup([{ url: '/api/download-output/example-report-he.pdf', body: new Blob(['%PDF-1.7']), headers: { 'Content-Disposition': 'attachment; filename="example-report-he.pdf"' } }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.library.downloadAria', { name: 'example-report-he.pdf' }) }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(downloads).toEqual(['example-report-he.pdf']);
    expect(await screen.findByText(T('scr.library.downloaded', { name: 'example-report-he.pdf' }))).toBeInTheDocument();
    expect(api.callsTo('GET', '/api/download-output/example-report-he.pdf')).toHaveLength(1);
  });

  it('downloading a saved state saves it under its LISTED name (the server always says cspm_report_state.json)', async () => {
    const { downloads } = stubDownload();
    const { user } = setup([{ url: '/api/download-state/a1b2c3d4e5f6', body: new Blob(['{}']), headers: { 'Content-Disposition': 'attachment; filename="cspm_report_state.json"' } }]);
    await user.click(await statesTab());
    await user.click(screen.getByRole('button', { name: T('scr.library.downloadAria', { name: 'state_a1b2c3d4e5f6.json' }) }));
    await waitFor(() => expect(downloads).toEqual(['state_a1b2c3d4e5f6.json']));
  });

  it('a failed download shows the message of the error kind and saves nothing', async () => {
    const { create } = stubDownload();
    const { user } = setup([{ url: '/api/download-output/example-notes.txt', status: 404, body: { error: 'File not found' } }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.library.downloadAria', { name: 'example-notes.txt' }) }));
    expect(await screen.findByText(T('scr.api.err.notFound'))).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

});

describe('library in live mode: Load replaces the working report (replace guard)', () => {
  const STATE_PATH = '/api/download-state/a1b2c3d4e5f6';
  const loadButton = () => within(rowOf('a1b2c3d4e5f6')!).getByRole('button', { name: new RegExp(T('scr.library.load')) });
  const stateBody = () => fixtureBody<{ findings: Array<{ id: string }> }>('state.file');
  const seedWork = () => {
    liveReportDoc.getState().loadSnapshot({ version: 1, meta: { client: 'Synthetic Work', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' }, findings: [{ id: 'MINE-1', title: 'Synthetic own finding', severity: 'high', category: 'CSPM' }] }, 'file');
  };
  const ids = () => liveReportDoc.getState().findings.map((f) => f.id);

  it('an empty working report: loads at once (no question), the report holds the state, no product, no loaded version, the Findings step opens', async () => {
    const { user, router } = setup([{ url: STATE_PATH, body: stateBody() }, meAs('viewer')]);
    await user.click(await statesTab());
    await user.click(loadButton());
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/findings'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ids()).toEqual(stateBody().findings.map((f) => f.id));
    expect(liveReportDoc.getState().ctx).toMatchObject({ productId: null, loaded: null });
    expect(liveReportDoc.getState().origin).toBe('loaded-file');
    expect(liveReportDoc.getState().isDirty()).toBe(false);
    expect(api.callsTo('GET', STATE_PATH)).toHaveLength(1);
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('a viewer may load (it only replaces the report held in this browser)', async () => {
    const { user } = setup([{ url: STATE_PATH, body: stateBody() }, meAs('viewer')]);
    await user.click(await statesTab());
    await waitFor(() => expect(loadButton()).toBeEnabled());
    await user.click(loadButton());
    await waitFor(() => expect(ids().length).toBeGreaterThan(0));
  });

  it('unsaved work: asks first; CANCEL replaces nothing and stays on the page', async () => {
    seedWork();
    const { user, router } = setup([{ url: STATE_PATH, body: stateBody() }]);
    await user.click(await statesTab());
    await user.click(loadButton());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(T('scr.report-load.guard.nonEmpty', { name: 'state_a1b2c3d4e5f6.json' }));
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(ids()).toEqual(['MINE-1']);
    expect(router.state.location.pathname).toBe('/library/files');
    expect(screen.queryByText(T('scr.report-load.loaded.file', { name: 'state_a1b2c3d4e5f6.json' }))).toBeNull();
  });

  it('unsaved work: confirming replaces it with the state', async () => {
    seedWork();
    const { user, router } = setup([{ url: STATE_PATH, body: stateBody() }]);
    await user.click(await statesTab());
    await user.click(loadButton());
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-load.guard.confirm') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/findings'));
    expect(ids()).not.toContain('MINE-1');
    expect(ids()).toEqual(stateBody().findings.map((f) => f.id));
  });

  it('a state that is gone (404): the error kind is shown, nothing is replaced, no question', async () => {
    seedWork();
    const { user } = setup([{ url: STATE_PATH, status: 404, body: fixtureBody('state.not-found') }]);
    await user.click(await statesTab());
    await user.click(loadButton());
    expect(await screen.findByText(T('scr.api.err.notFound'))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ids()).toEqual(['MINE-1']);
  });

  it('a file that is not a report: says so, nothing is replaced, no question', async () => {
    seedWork();
    const { user } = setup([{ url: STATE_PATH, body: { hello: 'world' } }]);
    await user.click(await statesTab());
    await user.click(loadButton());
    expect(await screen.findByText(T('scr.report-load.fail.notReport'))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ids()).toEqual(['MINE-1']);
  });
});

describe('library in live mode: delete one', () => {
  it('asks first (cancel sends nothing), then DELETEs the file and reads the lists again', async () => {
    const { user } = setup();
    await table();
    await user.click(deleteBtn('example-notes.txt'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.cancel') }));
    expect(calls('DELETE', '/api/delete-output')).toHaveLength(0);
    await user.click(deleteBtn('example-notes.txt'));
    await confirmDelete(user);
    expect(await screen.findByText(T('scr.library.deleted', { name: 'example-notes.txt' }))).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output').map((c) => c.path)).toEqual(['/api/delete-output/example-notes.txt']);
    await waitFor(() => expect(rowOf('example-notes.txt')).toBeNull());
    expect(api.callsTo('GET', '/api/list-outputs').length).toBeGreaterThanOrEqual(2);
  });

  it('a saved state is deleted by its id', async () => {
    const { user } = setup();
    await user.click(await statesTab());
    await user.click(deleteBtn('state_cccccccccccc.json'));
    await confirmDelete(user);
    await waitFor(() => expect(calls('DELETE', '/api/delete-state').map((c) => c.path)).toEqual(['/api/delete-state/cccccccccccc']));
    await waitFor(() => expect(rowOf('cccccccccccc')).toBeNull());
  });

  it('404 (somebody deleted it already): says so, and the row goes after the refresh', async () => {
    const { user, lib } = setup([{ method: 'DELETE', url: '/api/delete-output/example-notes.txt', status: 404, body: { error: 'File not found' } }]);
    await table();
    lib.outputs = lib.outputs.filter((o) => o.filename !== 'example-notes.txt'); // gone on the server
    await user.click(deleteBtn('example-notes.txt'));
    await confirmDelete(user);
    expect(await screen.findByText(T('scr.library.alreadyGone', { name: 'example-notes.txt' }))).toBeInTheDocument();
    await waitFor(() => expect(rowOf('example-notes.txt')).toBeNull());
  });

  it('a server error shows the message of its kind and keeps the row', async () => {
    const { user } = setup([{ method: 'DELETE', url: '/api/delete-output/example-notes.txt', status: 500, body: { error: 'boom' } }]);
    await table();
    await user.click(deleteBtn('example-notes.txt'));
    await confirmDelete(user);
    expect(await screen.findByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(rowOf('example-notes.txt')).not.toBeNull();
  });
});

describe('library in live mode: delete many (throttled, one request at a time)', () => {
  const NAMES = ['example-bundle.zip', 'example-findings.csv', 'example-findings.xlsx', 'example-interactive.html', 'example-no-extension', 'example-notes.txt', 'example-report-he.pdf'];
  const selectAllAndDelete = async (user: ReturnType<typeof userEvent.setup>, count = NAMES.length) => {
    await table();
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await screen.findByRole('region', { name: T('scr.library.bulk.label') });
    expect(bar).toHaveTextContent(`${count} selected`);
    await user.click(within(bar).getByRole('button', { name: T('scr.library.bulk.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.library.bulkDeleteRate'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: new RegExp(`Delete ${count} files`) }));
  };

  it('deletes every selected file with its own request, in order, shows progress, then the list is empty', async () => {
    const { user } = setup([], undefined);
    await selectAllAndDelete(user);
    expect(await screen.findByText(/Deleting \d+ of 7/)).toBeInTheDocument();
    expect(await screen.findByText(T('scr.library.bulkDeleted', { count: '7' }), undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output').map((c) => c.path)).toEqual(NAMES.map((n) => `/api/delete-output/${n}`));
    await waitFor(() => expect(screen.queryByRole('region', { name: T('scr.library.bulk.label') })).toBeNull());
  }, 15000);

  it('a 429 in the middle stops the run: nothing after it is sent, the rest stays selected', async () => {
    const { user } = setup([{ method: 'DELETE', url: '/api/delete-output/example-no-extension', status: 429, body: { error: 'Too many requests' } }]);
    await selectAllAndDelete(user);
    expect(await screen.findByText(T('scr.library.bulkRateLimited', { done: '4', left: '3' }), undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output')).toHaveLength(5); // 4 deleted + the one that was refused; the last two were never sent
    expect(screen.getByRole('region', { name: T('scr.library.bulk.label') })).toHaveTextContent('3 selected');
    expect(rowOf('example-no-extension')).not.toBeNull();
    expect(rowOf('example-report-he.pdf')).not.toBeNull();
    expect(rowOf('example-bundle.zip')).toBeNull();
  }, 15000);

  it('a file that is already gone (404) does not stop the run and counts as removed', async () => {
    const { user, lib } = setup([{ method: 'DELETE', url: '/api/delete-output/example-findings.csv', status: 404, body: { error: 'File not found' } }]);
    await selectAllAndDelete(user);
    lib.outputs = [];
    expect(await screen.findByText(T('scr.library.bulkDeletedGone', { count: '7', gone: '1' }), undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output')).toHaveLength(7);
  }, 15000);

  it('a partial failure (409) is reported, goes on with the others and leaves the failed file selected', async () => {
    const { user } = setup([{ method: 'DELETE', url: '/api/delete-output/example-findings.xlsx', status: 409, body: { error: 'busy' } }]);
    await selectAllAndDelete(user);
    expect(await screen.findByText(T('scr.library.bulkFailed', { done: '6', failed: '1', reason: T('scr.api.err.conflict') }), undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output')).toHaveLength(7);
    expect(screen.getByRole('region', { name: T('scr.library.bulk.label') })).toHaveTextContent('1 selected');
    expect(rowOf('example-findings.xlsx')).not.toBeNull();
  }, 15000);

  it('a 403 (demoted mid-run) stops the run with the message of its kind', async () => {
    const { user } = setup([{ method: 'DELETE', url: '/api/delete-output/example-findings.csv', status: 403, body: { error: 'Forbidden' } }]);
    await selectAllAndDelete(user);
    expect(await screen.findByText(T('scr.library.bulkStopped', { done: '1', reason: T('scr.api.err.forbidden'), left: '6' }), undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(calls('DELETE', '/api/delete-output')).toHaveLength(2);
  }, 15000);
});

describe('library in live mode: upload a saved state', () => {
  it('sends the file as multipart `file`, says how many were saved and shows the new state', async () => {
    const { user } = setup([meAs('editor')]);
    await table();
    await waitFor(() => expect(fileInput()).not.toBeDisabled());
    await user.upload(fileInput(), [jsonFile('one.json'), jsonFile('two.json')]);
    expect(await screen.findByText(T('scr.library.uploaded', { count: '2' }))).toBeInTheDocument();
    const posts = calls('POST', '/api/upload-state');
    expect(posts).toHaveLength(2);
    expect((posts[0]!.body as { file: File }).file.name).toBe('one.json');
    await user.click(await statesTab());
    await waitFor(() => expect(rowOf('000000000001')).not.toBeNull());
    expect(rowOf('000000000002')).not.toBeNull();
  });

  it('a file that is not .json is refused in the browser: no request', async () => {
    const free = userEvent.setup({ applyAccept: false });
    setup([meAs('editor')]);
    await table();
    await free.upload(fileInput(), new File(['a,b'], 'findings.csv', { type: 'text/csv' }));
    expect(await screen.findByText(T('scr.library.upload.rejected'))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(0);
  });

  it('a file over the 50 MB cap is refused in the browser: no request', async () => {
    setup([meAs('editor')]);
    await table();
    const big = jsonFile('big.json');
    Object.defineProperty(big, 'size', { value: 50_000_001 });
    fireEvent.change(fileInput(), { target: { files: [big] } });
    expect(await screen.findByText(T('scr.library.upload.rejected'))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(0);
  });

  it('a file that is not UTF-8 text never leaves the browser (the server would answer 500), the others still go', async () => {
    const { user } = setup([meAs('editor')]);
    await table();
    await waitFor(() => expect(fileInput()).not.toBeDisabled());
    const latin1 = new File([new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])], 'latin.json', { type: 'application/json' });
    await user.upload(fileInput(), [latin1, jsonFile('ok.json')]);
    expect(await screen.findByText(T('scr.library.upload.notUtf8', { names: 'latin.json' }))).toBeInTheDocument();
    expect(await screen.findByText(T('scr.library.uploaded', { count: '1' }))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(1);
  });

  it('400 "Invalid JSON": the file is named as not valid JSON, the other files are still uploaded', async () => {
    const { user } = setup([meAs('editor')]);
    api.prepend({ method: 'POST', url: '/api/upload-state', status: 400, body: { error: 'Invalid JSON' }, times: 1 });
    await table();
    await waitFor(() => expect(fileInput()).not.toBeDisabled());
    await user.upload(fileInput(), [jsonFile('bad.json', 'not json'), jsonFile('ok.json')]);
    expect(await screen.findByText(T('scr.library.upload.invalidJson', { names: 'bad.json' }))).toBeInTheDocument();
    expect(await screen.findByText(T('scr.library.uploaded', { count: '1' }))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(2);
  });

  it('a server 500 stops the run with a clear message (and says how many files were not sent)', async () => {
    const { user } = setup([meAs('editor')]);
    api.prepend({ method: 'POST', url: '/api/upload-state', status: 500, body: '<html>Internal Server Error</html>', times: 1 });
    await table();
    await waitFor(() => expect(fileInput()).not.toBeDisabled());
    await user.upload(fileInput(), [jsonFile('first.json'), jsonFile('second.json'), jsonFile('third.json')]);
    expect(await screen.findByText(T('scr.library.upload.server500', { name: 'first.json', left: '2' }))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(1);
  });

  it('a 429 stops the run and says how many were uploaded and how many were not sent', async () => {
    const { user } = setup([meAs('editor')]);
    api.prepend({ method: 'POST', url: '/api/upload-state', status: 429, body: { error: 'Too many requests' }, times: 1 });
    await table();
    await waitFor(() => expect(fileInput()).not.toBeDisabled());
    // the first request is refused: nothing is uploaded, the 3 files are "not sent"
    await user.upload(fileInput(), [jsonFile('a.json'), jsonFile('b.json'), jsonFile('c.json')]);
    expect(await screen.findByText(T('scr.library.upload.rateLimited', { done: '0', left: '3' }))).toBeInTheDocument();
    expect(calls('POST', '/api/upload-state')).toHaveLength(1);
  });

  it('a viewer cannot upload: the drop zone is disabled', async () => {
    setup([meAs('viewer')]);
    await table();
    expect(fileInput()).toBeDisabled();
  });
});
