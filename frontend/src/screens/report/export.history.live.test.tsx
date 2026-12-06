import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetApiClientState } from '../../api/client';
import { hrefFor } from '../../app/hrefFor';
import { resetDefaultCoverCache } from '../../data/defaultCover';
import { resetExportSession } from '../../data/exports';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { translate, type MessageKey, type Params } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { buildJsonConfig } from '../../lib/report/exportPayload';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { saveBlob } from '../../lib/saveBlob';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { resetReportStore } from '../_lib';

/*
 * Phase 7 package E on the REAL working report and the REAL routes (fetch mock): the server-save card, the live history card and the CSV import.
 * The report and every CSV are SYNTHETIC; the report carries the browser-only fields that must never be saved on the server (notes, the half-typed form,
 * a Wiz key). No file is written: `saveBlob` is mocked.
 */
vi.mock('../../lib/saveBlob', () => ({ saveBlob: vi.fn() }));

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
const P = 'scr.report-live-p7.export.';
const K = (suffix: string, params?: Params) => translate('en', `${P}${suffix}` as MessageKey, params);
const CANARY = 'LEAK-CANARY';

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

let api: FetchMock;
const saved = vi.mocked(saveBlob);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetReportStore();
  resetExportSession();
  resetDefaultCoverCache();
  resetApiClientState();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  saved.mockClear();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
  liveReportDoc.getState().reset();
});

const finding = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Finding ${id}`,
  severity: 'medium',
  category: 'CSPM',
  description: `Description ${id}`,
  impact: `Impact ${id}`,
  recs: ['Fix it'],
  owner: 'Owner A',
  priority: 'P2',
  ...over,
});

const FINDINGS = [
  finding('F-1', { title: 'Open storage bucket', severity: 'critical', notes: [{ text: CANARY, time: 't' }], _wizSourceId: CANARY }),
  finding('F-2', { title: 'Weak password policy', severity: 'high' }),
  finding('F-3', { title: 'Acknowledged finding', severity: 'low', exception: { active: true, reason: 'noted', kind: 'acknowledge' } }),
  finding('F-4', { title: 'Excluded finding', severity: 'high', exception: { active: true, reason: 'accepted' } }),
];

function seedReport(findings: unknown[] = FINDINGS) {
  liveReportDoc.getState().loadSnapshot(
    {
      version: 1,
      meta: { client: 'Client A', cloud: 'GCP', env: 'prod,dev', reportDate: '3/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A', reportVersion: '1.0', reportLang: 'en' },
      findings,
      formDraft: { editingIndex: null, id: 'F-9', title: CANARY, severity: 'high', category: 'CSPM', description: '', impact: '', technical: '', policies: '', recs: '', prioritySelect: '', priorityCustom: '', evidence: [] },
    },
    'file',
  );
}

const STATE_ID = '0123456789ab';
const SAVE_OK = (extra: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: '/api/upload-state', status: 201, body: { id: STATE_ID, filename: `state_${STATE_ID}.json` }, ...extra });
const LISTS: MockRoute[] = [
  { url: '/api/list-states', body: fixtureBody('list-states') },
  { url: '/api/list-outputs', body: fixtureBody('list-outputs') },
];
const COVER: MockRoute = { url: '/assets/cover.png', status: 404, body: 'none' };

function setup(extra: readonly MockRoute[] = [], url = '/report/export') {
  api = installFetchMock(liveRoutes({ extra: [...extra, ...LISTS, COVER] }));
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view };
}

const saveButton = () => screen.findByRole('button', { name: T('scr.report-export.srv.save') });
const csvButton = () => screen.getByRole('button', { name: T('scr.report-export.srv.importCsv') });
const tile = (name: MessageKey) => screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T(name) }) });
const readyEditor = async () => {
  const b = await saveButton();
  await waitFor(() => expect(b).toBeEnabled());
  return b;
};
const posts = () => api.callsTo('POST', '/api/upload-state');
const doc = () => liveReportDoc.getState();

describe('server save (live)', () => {
  it('posts buildJsonConfig of the report (no form draft, no notes, no Wiz key), shows the id the server returned and links to the library', async () => {
    seedReport();
    const { user } = setup([SAVE_OK()]);
    await user.click(await readyEditor());
    await waitFor(() => expect(posts()).toHaveLength(1));
    const body = posts()[0]!.body as { version: number; meta: Record<string, unknown>; findings: Array<Record<string, unknown>>; formDraft?: unknown };
    const expected = buildJsonConfig(doc().snapshot('file'));
    expect(body.findings).toEqual(expected.findings);
    expect(body.version).toBe(expected.version);
    expect(body.meta.client).toBe('Client A');
    expect(body.findings.map((f) => f.id)).toEqual(['F-1', 'F-2', 'F-3', 'F-4']);
    // acknowledged and excluded findings are part of a saved state (it is the whole report)
    expect(body.findings[2]!.exception).toMatchObject({ kind: 'acknowledge' });
    expect('formDraft' in body).toBe(false);
    expect(JSON.stringify(body)).not.toContain(CANARY);
    expect(body.findings.every((f) => !('notes' in f) && !('_wizSourceId' in f) && !('uid' in f))).toBe(true);

    const line = await screen.findByTestId('srv-saved');
    expect(line).toHaveTextContent(`state_${STATE_ID}.json`);
    expect(await screen.findAllByText(T('scr.report-export.srv.saved', { name: `state_${STATE_ID}.json` }))).not.toHaveLength(0);
    expect(within(line).getByRole('link', { name: K('hist.save.library') })).toHaveAttribute('href', hrefFor('live', 'library', { tab: 'states' }));
    // nothing is downloaded: it is a save on the server
    expect(saved).not.toHaveBeenCalled();
    expect(localStorage.getItem('cspm_has_exported')).toBeNull();
    // the same Library the page links to reloads its lists
    await waitFor(() => expect(api.callsTo('GET', '/api/list-states').length).toBeGreaterThanOrEqual(2));
  });

  it('a double click sends one request', async () => {
    seedReport();
    const { user } = setup([SAVE_OK({ delayMs: 150 })]);
    await user.dblClick(await readyEditor());
    await screen.findByTestId('srv-saved');
    expect(posts()).toHaveLength(1);
  });

  it('a viewer cannot save: the button is disabled with the note and nothing is sent', async () => {
    seedReport();
    const { user } = setup([meAs('viewer'), SAVE_OK()]);
    const button = await saveButton();
    await waitFor(() => expect(screen.getAllByText(T('scr.report-export.viewerNote')).length).toBeGreaterThan(0));
    expect(button).toBeDisabled();
    expect(csvButton()).toBeDisabled();
    await user.click(button);
    expect(posts()).toHaveLength(0);
  });

  it('a server error shows its copy and a retry; the retry saves', async () => {
    seedReport();
    const { user } = setup([SAVE_OK({ status: 500, body: { error: 'boom' }, times: 1 }), SAVE_OK()]);
    await user.click(await readyEditor());
    const alert = await screen.findByTestId('srv-error');
    expect(alert).toHaveTextContent(T('scr.report-live-p7.err.server'));
    expect(screen.queryByTestId('srv-saved')).toBeNull();
    await user.click(within(alert).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('srv-saved')).toHaveTextContent(`state_${STATE_ID}.json`);
    expect(screen.queryByTestId('srv-error')).toBeNull();
    expect(posts()).toHaveLength(2);
  });

  it('403 (the role changed under the page) shows the role copy and no retry', async () => {
    seedReport();
    const { user } = setup([SAVE_OK({ status: 403, body: { error: 'Forbidden' } })]);
    await user.click(await readyEditor());
    const alert = await screen.findByTestId('srv-error');
    expect(alert).toHaveTextContent(T('scr.report-live-p7.err.forbidden'));
    expect(within(alert).queryByRole('button')).toBeNull();
  });

  it('the network failing shows the network copy', async () => {
    seedReport();
    const { user } = setup([SAVE_OK({ networkError: true })]);
    await user.click(await readyEditor());
    expect(await screen.findByTestId('srv-error')).toHaveTextContent(T('scr.report-live-p7.err.network'));
  });
});

describe('history (live)', () => {
  it('starts empty (no fixture files), with the library link and the server totals', async () => {
    seedReport();
    setup();
    expect(await screen.findByText(K('hist.emptyTitleLive'))).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: T('scr.report-export.hist.title') })).toBeNull();
    expect(await screen.findByTestId('hist-server-total')).toHaveTextContent(K('hist.server', { states: 4, outputs: 7 }));
    // the recorded health answer says 0 days: cleanup is off
    expect(screen.getByTestId('hist-retention')).toHaveTextContent(K('hist.retention.never'));
    const card = screen.getByTestId('hist-retention').closest('section') ?? document.body;
    for (const a of within(card as HTMLElement).queryAllByRole('link')) expect(a.getAttribute('href') ?? '').not.toContain('/mock/');
    expect(within(card as HTMLElement).getByRole('link', { name: new RegExp(T('scr.report-export.hist.open')) })).toHaveAttribute('href', hrefFor('live', 'library'));
  });

  it('lists every kind of export of this session, newest first, with kind, size and time; a server save is one of them', async () => {
    seedReport();
    const { user } = setup([SAVE_OK()]);
    await readyEditor();
    await user.click(tile('scr.report-export.fmt.csv'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    await user.click(tile('scr.report-export.fmt.json'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    await user.click(await readyEditor());
    await screen.findByTestId('srv-saved');

    const list = await screen.findByRole('list', { name: T('scr.report-export.hist.title') });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-kind'))).toEqual(['serverSave', 'json', 'csv']);
    expect(items[0]).toHaveTextContent(`state_${STATE_ID}.json`);
    expect(items[0]).toHaveTextContent(K('hist.kind.serverSave'));
    expect(items[1]).toHaveTextContent(K('hist.kind.json'));
    expect(items[1]).toHaveTextContent(/\.json/);
    expect(items[2]).toHaveTextContent(K('hist.kind.csv'));
    expect(items[2]).toHaveTextContent(/\.csv/);
    for (const li of items) expect(li.textContent).toMatch(/\d+ ?(B|KB|MB)/);
    for (const li of items) expect(li.textContent).toMatch(/\d{1,2}:\d{2}/);
    expect(screen.queryByText(K('hist.emptyTitleLive'))).toBeNull();
  });

  it('shows the first 8 and counts the rest', async () => {
    seedReport();
    const { user } = setup();
    await readyEditor();
    for (let i = 1; i <= 9; i += 1) {
      await user.click(tile('scr.report-export.fmt.csv'));
      await waitFor(() => expect(saved).toHaveBeenCalledTimes(i));
    }
    const list = await screen.findByRole('list', { name: T('scr.report-export.hist.title') });
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    expect(screen.getByTestId('hist-more')).toHaveTextContent(K('hist.more', { count: 1 }));
  });
});

/* ------------------------------------------------------------------ CSV import */
const csvInput = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"][accept*="csv"]');
  if (!input) throw new Error('csv input');
  return input;
};
const csvFile = (text: string, name = 'findings.csv') => new File([text], name, { type: 'text/csv' });
const titles = () => doc().findings.map((f) => f.title);
const ids = () => doc().findings.map((f) => f.id);

async function pick(user: ReturnType<typeof userEvent.setup>, text: string, name?: string) {
  await readyEditor();
  await user.upload(csvInput(), csvFile(text, name));
}
const confirmImport = async (user: ReturnType<typeof userEvent.setup>) => {
  const dialog = await screen.findByRole('alertdialog');
  await user.click(within(dialog).getByRole('button', { name: T('scr.report-export.srv.csvYes') }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
};

describe('CSV import (live)', () => {
  it('generic CSV: confirm -> findings appended at the END with legacy ids and priority defaults; the others are untouched; nothing is sent to the server', async () => {
    seedReport();
    const { user } = setup();
    const before = doc().findings;
    await pick(user, 'title,severity,category,priority,owner\r\nNew one,high,CSPM,,Team B\r\n"Second, with comma",info,kspm,my own,\r\n,low,CSPM,,\r\nThird,critical,nope,,\r\n');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(K('csv.confirmBody', { file: 'findings.csv', count: 3, format: K('csv.format.generic') }));
    expect(dialog).toHaveTextContent(/no duplicate check, no filter rules and no product memory/);
    // nothing changes until the user confirms
    expect(doc().findings).toBe(before);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-export.srv.csvYes') }));
    expect(await screen.findByText(K('csv.done', { count: 3, file: 'findings.csv' }))).toBeInTheDocument();

    expect(doc().findings).toHaveLength(7);
    expect(doc().findings.slice(0, 4)).toEqual(before);
    expect(titles().slice(4)).toEqual(['New one', 'Second, with comma', 'Third']); // the row without a title is skipped, as legacy does
    expect(ids().slice(4)).toEqual(['CSPM-001', 'KSPM-001', 'CSPM-002']); // legacy generateNextId: per category, after earlier rows (the report holds F-n ids)
    const added = doc().findings.slice(4);
    expect(added.map((f) => f.severity)).toEqual(['high', 'info', 'critical']);
    expect(added.map((f) => f.priority)).toEqual(['גבוהה (עד 30 ימים)', 'my own', 'מיידי (0–7 ימים)']);
    expect(added[0]).toMatchObject({ owner: 'Team B', evidence: [] });
    expect(new Set(doc().findings.map((f) => f.uid)).size).toBe(7);
    // no server call at all: no duplicate check, rules or memory
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
    expect(api.calls.some((c) => /memory|exclude|rules|dupes|duplicate/i.test(c.path))).toBe(false);
  });

  it('the autosave stores the appended findings (the report is dirty at once, then saved)', async () => {
    seedReport();
    const { user } = setup();
    doc().flush();
    expect(doc().isDirty()).toBe(false);
    await pick(user, 'title\nOne\nTwo\n');
    await confirmImport(user);
    expect(doc().isDirty()).toBe(true);
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? 'null') as { findings: Array<{ title: string }> } | null;
      expect(stored?.findings.map((f) => f.title)).toEqual(['Open storage bucket', 'Weak password policy', 'Acknowledged finding', 'Excluded finding', 'One', 'Two']);
    });
  });

  it('Undo in the toast removes exactly the imported findings', async () => {
    seedReport();
    const { user } = setup();
    const before = doc().findings;
    await pick(user, 'title\nOne\nTwo\n');
    await confirmImport(user);
    expect(doc().findings).toHaveLength(6);
    await user.click(await screen.findByRole('button', { name: K('csv.undo') }));
    expect(await screen.findByText(K('csv.undone'))).toBeInTheDocument();
    expect(doc().findings).toEqual(before);
  });

  it('Wiz-format CSV: ids from rule.shortId (a duplicate of an existing id is made unique by the store), technical lines, references, KSPM', async () => {
    seedReport();
    const { user } = setup();
    const csv = [
      'rule.shortId,rule.name,rule.severity,rule.cloudProvider,rule.serviceType,rule.risks,rule.externalReferences,rule.remediationInstructions',
      'W-1,Rule one,HIGH,AWS,S3,"[""Risk A"",""Risk B""]","[{""id"":""CIS 1"",""name"":""Root""}]","Step one\nStep two"',
      'F-1,Duplicate of an existing id,low,Kubernetes,Pods,,,',
      ',No short id,medium,GCP,,,,',
    ].join('\n');
    await pick(user, csv, 'wiz.csv');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(K('csv.format.wiz'));
    await confirmImport(user);
    expect(await screen.findByText(K('csv.done', { count: 3, file: 'wiz.csv' }))).toBeInTheDocument();
    const added = doc().findings.slice(4);
    expect(added[0]).toMatchObject({ id: 'W-1', title: 'Rule one', severity: 'high', category: 'CSPM', impact: 'Risk A, Risk B', recs: ['Step one', 'Step two'] });
    expect(added[0]!.technical).toEqual(expect.arrayContaining(['Cloud Provider: AWS', 'Service: S3']));
    expect(added[0]!.policies).toEqual(['CIS 1 – Root']);
    expect(added[1]).toMatchObject({ category: 'KSPM' });
    expect(added[1]!.id).not.toBe('F-1');
    expect(added[2]!.id).toBe('CSPM-001');
    expect(new Set(ids()).size).toBe(7);
  });

  it('cancelling the confirmation changes nothing', async () => {
    seedReport();
    const { user } = setup();
    const before = doc().findings;
    await pick(user, 'title\nOne\n');
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(doc().findings).toBe(before);
    expect(screen.queryByText(K('csv.done', { count: 1, file: 'findings.csv' }))).toBeNull();
  });

  it.each([
    ['an empty file', '', 'csv.err.empty'],
    ['a header and nothing else', 'title,severity\n', 'csv.err.empty'],
    ['no title column', 'severity,category\nhigh,CSPM\n', 'csv.err.noTitle'],
    ['not a CSV at all (binary-looking)', 'PK\u0003\u0004\u0000\u0000,\u0000\n\u0001\u0002', 'csv.err.noTitle'],
    ['a title column but no row with a title', 'title,severity\n,high\n,low\n', 'csv.err.noRows'],
    ['a Wiz file with no rule names', 'rule.shortid,rule.severity\nA-1,high\n', 'csv.err.noRows'],
  ] as const)('%s: clear copy, no dialog, nothing appended', async (_name, text, copy) => {
    seedReport();
    const { user } = setup();
    const before = doc().findings;
    await pick(user, text);
    expect(await screen.findByText(K('csv.err.title'))).toBeInTheDocument();
    expect(await screen.findByText(K(copy))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(doc().findings).toBe(before);
  });

  it('a viewer cannot import: the button is disabled and a file is not read', async () => {
    seedReport();
    const { user } = setup([meAs('viewer')]);
    await saveButton();
    await waitFor(() => expect(csvButton()).toBeDisabled());
    const before = doc().findings;
    // the hidden input still exists; the guard in the handler holds even if a file arrives
    await user.upload(csvInput(), csvFile('title\nOne\n'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(doc().findings).toBe(before);
  });

  it('a report that changed while the dialog was open gets ids numbered after the findings it holds NOW', async () => {
    seedReport([finding('CSPM-001', { title: 'Existing' })]);
    const { user } = setup();
    await pick(user, 'title\nOne\n');
    await screen.findByRole('alertdialog');
    act(() => {
      doc().append([{ id: 'CSPM-002', title: 'Added meanwhile', severity: 'low', category: 'CSPM' }]);
    });
    await confirmImport(user);
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003']);
    expect(titles()).toEqual(['Existing', 'Added meanwhile', 'One']);
  });
});
