import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VersionSummaryRaw } from '../../../../api/types';
import { registerWorkingReportSource } from '../../../../data';
import { liveReportDoc } from '../../../../data/report';
import { translate, type MessageKey, type Params } from '../../../../i18n';
import { DialogHost, ToastHost, toast } from '../../../../kit/overlays';
import { resetDialogs } from '../../../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../../../lib/prefs';
import { BASELINE_KEY } from '../../../../lib/report/replaceGuard';
import { installFetchMock, type FetchMock, type MockRoute } from '../../../../test/fetchMock';
import { fixtureBody, liveRoutes } from '../../../../test/fixtures';
import { hookWrapper } from '../../../../test/hookWrapper';
import { VersionCard } from './VersionCard';

/*
 * The Save-a-version card in LIVE mode: the product is the report's target (`ctx.productId`), the versions are the RECORDED list of
 * product-b (published 1.1 and 1.0), the working report is the live document. POST / publish answers are the recorded ones
 * (`versions.post.*`, `versions.publish.*`), re-timed where a test needs another status.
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
const PRODUCT = 'product-b';
const VERSIONS = `/api/products/${PRODUCT}/versions`;

let api: FetchMock;
let unregister: () => void;

beforeEach(() => {
  localStorage.clear();
  liveReportDoc.getState().reset();
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' }));
  initPrefs();
  unregister = registerWorkingReportSource();
});
afterEach(() => {
  unregister();
  api?.restore();
  resetDialogs();
  toast.dismiss();
  liveReportDoc.getState().reset();
  vi.restoreAllMocks();
});

const recorded = () => fixtureBody<VersionSummaryRaw[]>('versions.list');
const draftRow = (version: string, over: Partial<VersionSummaryRaw> = {}): VersionSummaryRaw => ({ ...fixtureBody<VersionSummaryRaw>('versions.post.201'), version, status: 'draft', publishedAt: null, ...over });
const created = (version: string, over: Partial<VersionSummaryRaw> = {}) => draftRow(version, { versionType: 'minor', ...over });

/** A working report with the things a version must NOT carry (notes, a half-typed form) and the things it MUST (`_` fields). */
function seedReport(opts: { summary?: boolean; productId?: string | null } = {}) {
  const store = liveReportDoc.getState();
  store.loadSnapshot(
    {
      version: 1,
      meta: { client: 'Synthetic Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he', execSummary: opts.summary === false ? '' : 'Synthetic summary' },
      findings: [
        { id: 'F-1', title: 'Synthetic finding one', severity: 'high', category: 'CSPM', owner: 'Synthetic Owner', _ruleKey: 'rule-a', _sourceSubscription: 'sub-001', notes: [{ text: 'private note', time: '2026-12-01T10:00:00Z' }] },
        { id: 'F-2', title: 'Synthetic finding two', severity: 'low', category: 'CSPM' },
      ],
      formDraft: { editingIndex: null, id: '', title: 'Half typed title', severity: 'medium', category: '', description: 'half typed', impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [] },
    },
    'file',
  );
  if (opts.productId !== null) store.setCtx({ productId: opts.productId ?? PRODUCT });
  store.flush();
}

function renderCard(extra: readonly MockRoute[] = [], canWrite = true) {
  api = installFetchMock(liveRoutes({ extra }));
  const { wrapper } = hookWrapper('live');
  const user = userEvent.setup();
  const view = render(
    <>
      <VersionCard canWrite={canWrite} findings={0} />
      <DialogHost />
      <ToastHost />
    </>,
    { wrapper },
  );
  return { user, view };
}

const notesField = () => screen.findByRole('textbox');
const saveButton = (version: string) => screen.findByRole('button', { name: T('scr.report-export.ver.saveDraft', { version }) });
const posts = () => api.callsTo('POST', VERSIONS);
const publishPath = (v: string) => `${VERSIONS}/${v}/publish`;
const publishButton = (v: string) => screen.findByRole('button', { name: T('scr.report-export.ver.publish', { version: v }) });
const confirmPublish = async (user: ReturnType<typeof userEvent.setup>) => user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-export.ver.confirmYes') }));

describe('version card (live): which product, which number', () => {
  it('no product chosen: says so, the save is disabled, the versions are not even requested', async () => {
    seedReport({ productId: null });
    renderCard();
    expect(await screen.findByTestId('version-no-product')).toHaveTextContent(T('scr.report-export.ver.live.noProductTitle'));
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '1.0' }) })).toBeDisabled();
    expect(api.callsTo('GET', VERSIONS)).toHaveLength(0);
  });

  it('the report target is the product: latest = the recorded newest, Minor = next number, Major = next major, x.9 rolls over', async () => {
    seedReport();
    const { user } = renderCard();
    await waitFor(() => expect(screen.getByTestId('version-latest')).toHaveTextContent(T('scr.report-export.ver.latestPublished', { version: '1.1' })));
    expect(await saveButton('1.2')).toBeEnabled();
    await user.click(screen.getByRole('radio', { name: T('scr.report-export.ver.major', { version: '2.0' }) }));
    expect(await saveButton('2.0')).toBeEnabled();
  });

  it('a minor version after x.9 rolls over (and the card says so)', async () => {
    seedReport();
    renderCard([{ url: VERSIONS, body: [draftRow('2.9', { status: 'published', publishedAt: '2026-07-01T00:00:00Z' }), ...recorded()] }]);
    expect(await screen.findByTestId('version-rollover')).toHaveTextContent('3.0');
    expect(await saveButton('3.0')).toBeEnabled();
  });

  it('a product without versions starts at 1.0', async () => {
    seedReport();
    renderCard([{ url: VERSIONS, body: [] }]);
    expect(await screen.findByTestId('version-first')).toBeInTheDocument();
    expect(await saveButton('1.0')).toBeEnabled();
  });

  it('an unreadable version list blocks the save with a retry (the next number is unknown)', async () => {
    seedReport();
    renderCard([{ url: VERSIONS, status: 500, body: { error: 'x' }, times: 3 }]);
    const retry = await screen.findByRole('button', { name: T('scr.state.retry') }, { timeout: 8000 });
    expect(retry).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '1.0' }) })).toBeDisabled();
  });

  it('a viewer cannot save', async () => {
    seedReport();
    renderCard([], false);
    expect(await saveButton('1.2')).toBeDisabled();
  });

  it('an empty report cannot be saved', async () => {
    liveReportDoc.getState().setCtx({ productId: PRODUCT });
    renderCard();
    expect((await screen.findAllByText(T('scr.report-export.ver.blockEmpty'))).length).toBeGreaterThan(0);
    expect(await saveButton('1.2')).toBeDisabled();
    expect(posts()).toHaveLength(0);
  });
});

describe('version card (live): create a draft, then a confirmed publish', () => {
  it('create 201 -> publish 200: the body is the version snapshot, the report becomes the version, nothing is dirty', async () => {
    seedReport({ summary: true });
    const { user } = renderCard([
      { method: 'POST', url: VERSIONS, status: 201, body: created('1.2', { versionNotes: 'Synthetic note' }) },
      { method: 'POST', url: publishPath('1.2'), body: created('1.2', { status: 'published', publishedAt: '2026-12-03T00:00:00Z' }) },
    ]);
    await user.type(await notesField(), '  Synthetic note ');
    await user.click(await saveButton('1.2'));
    await screen.findByTestId('version-saved');

    // ONE create, with the version contract: type + trimmed notes + the snapshot
    expect(posts()).toHaveLength(1);
    const body = posts()[0]!.body as { type: string; notes: string; snapshot: Record<string, unknown> };
    expect(body.type).toBe('minor');
    expect(body.notes).toBe('Synthetic note');
    const snap = body.snapshot as { version: number; findings: Array<Record<string, unknown>>; meta: Record<string, unknown> };
    expect(snap.version).toBe(1);
    expect(snap).not.toHaveProperty('formDraft');
    expect(snap.findings.map((f) => f.id)).toEqual(['F-1', 'F-2']);
    for (const f of snap.findings) {
      expect(f).not.toHaveProperty('uid');
      expect(f).not.toHaveProperty('notes');
    }
    expect(snap.findings[0]).toMatchObject({ _ruleKey: 'rule-a', _sourceSubscription: 'sub-001' });
    const text = JSON.stringify(body);
    expect(text).not.toContain('private note');
    expect(text).not.toContain('Half typed title');
    expect(snap.meta.execSummary).toBe('Synthetic summary');

    // the report IS the draft now
    const doc = liveReportDoc.getState();
    expect(doc.ctx).toMatchObject({ productId: PRODUCT, loaded: { version: '1.2', status: 'draft' } });
    expect(doc.isDirty()).toBe(false);
    expect(localStorage.getItem(BASELINE_KEY)).toContain(doc.hash());
    expect(posts()).toHaveLength(1);
    expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(0);

    // the second call, behind a confirmation
    await user.click(await publishButton('1.2'));
    expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(0);
    await confirmPublish(user);
    await waitFor(() => expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(1));
    expect(await screen.findByText(T('scr.report-export.ver.savedLinePublished', { product: 'Product B', version: '1.2' }))).toBeInTheDocument();
    await waitFor(() => expect(liveReportDoc.getState().ctx.loaded).toEqual({ version: '1.2', status: 'published' }));
    expect(liveReportDoc.getState().isDirty()).toBe(false);
    expect(posts()).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('cancelling the publish confirmation sends nothing', async () => {
    seedReport();
    const { user } = renderCard([{ method: 'POST', url: VERSIONS, status: 201, body: created('1.2') }]);
    await user.click(await saveButton('1.2'));
    await user.click(await publishButton('1.2'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.cancel') }));
    expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(0);
  });

  it('publish stays blocked while a readiness blocker exists (no executive summary)', async () => {
    seedReport({ summary: false });
    const { user } = renderCard([{ method: 'POST', url: VERSIONS, status: 201, body: created('1.2') }]);
    await user.click(await saveButton('1.2'));
    expect(await publishButton('1.2')).toBeDisabled();
    expect(screen.getByText(T('scr.report-export.ver.blocked'))).toBeInTheDocument();
  });

  it('PARTIAL FAILURE: saved as a draft, publish fails -> says so, the retry only publishes (never a second create)', async () => {
    seedReport();
    const { user } = renderCard([
      { method: 'POST', url: VERSIONS, status: 201, body: created('1.2') },
      { method: 'POST', url: publishPath('1.2'), status: 500, body: { error: 'Internal: secret' }, times: 1 },
      { method: 'POST', url: publishPath('1.2'), body: created('1.2', { status: 'published', publishedAt: '2026-12-03T00:00:00Z' }) },
    ]);
    await user.click(await saveButton('1.2'));
    await user.click(await publishButton('1.2'));
    await confirmPublish(user);

    const failed = await screen.findByTestId('version-publish-failed');
    expect(failed).toHaveTextContent(T('scr.report-export.ver.live.partialTitle', { version: '1.2' }));
    expect(failed).not.toHaveTextContent('secret');
    expect(liveReportDoc.getState().ctx.loaded).toEqual({ version: '1.2', status: 'draft' });

    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.live.retryPublish', { version: '1.2' }) }));
    await confirmPublish(user);
    await waitFor(() => expect(screen.queryByTestId('version-publish-failed')).toBeNull());
    expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(2);
    expect(posts()).toHaveLength(1);
    await waitFor(() => expect(liveReportDoc.getState().ctx.loaded).toEqual({ version: '1.2', status: 'published' }));
  });

  it('publish answers 409 (already published by someone else): the card shows it published and says so, no partial failure', async () => {
    seedReport();
    const { user } = renderCard([
      { method: 'POST', url: VERSIONS, status: 201, body: created('1.2') },
      { method: 'POST', url: publishPath('1.2'), status: 409, body: { error: 'Version already published' } },
    ]);
    await user.click(await saveButton('1.2'));
    await user.click(await publishButton('1.2'));
    await confirmPublish(user);
    expect(await screen.findByText(T('scr.report-export.ver.live.alreadyPublished', { version: '1.2' }))).toBeInTheDocument();
    expect(screen.queryByTestId('version-publish-failed')).toBeNull();
    expect(screen.getByText(T('scr.report-export.ver.statusPublished'))).toBeInTheDocument();
  });

  it('the report changed after the draft was saved: the card warns that publishing publishes the draft as saved', async () => {
    seedReport();
    const { user } = renderCard([{ method: 'POST', url: VERSIONS, status: 201, body: created('1.2') }]);
    await user.click(await saveButton('1.2'));
    await screen.findByTestId('version-saved');
    expect(screen.queryByTestId('version-changed-since')).toBeNull();
    act(() => liveReportDoc.getState().patchFindings(['F-2'], { title: 'Edited after the draft' }));
    expect(await screen.findByTestId('version-changed-since')).toBeInTheDocument();
  });
});

describe('version card (live): the list changed under the form', () => {
  it('create 409 draft_exists: offers "update draft vX", hides Major / Minor, and the update is an in-place type "draft"', async () => {
    seedReport();
    const { user } = renderCard([
      { url: VERSIONS, body: recorded(), times: 1 }, // the first read: no draft yet
      { url: VERSIONS, body: [draftRow('1.2'), ...recorded()] }, // what the re-read after the 409 sees
      { method: 'POST', url: VERSIONS, status: 409, body: fixtureBody('versions.post.409-draft-exists'), times: 1 },
      { method: 'POST', url: VERSIONS, status: 201, body: created('1.2', { versionType: 'draft' }) },
    ]);
    await user.click(await saveButton('1.2'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '1.2' }) }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect((posts()[0]!.body as { type: string }).type).toBe('minor');
    expect((posts()[1]!.body as { type: string }).type).toBe('draft');
    expect(screen.queryByRole('radio', { name: /Minor|Major/ })).toBeNull();
    expect(await screen.findByText(T('scr.report-export.ver.savedLineUpdated', { product: 'Product B', version: '1.2' }))).toBeInTheDocument();
  });

  it('a 409 from the server while the list said "no draft" shows the notice and flips the card to the draft mode', async () => {
    seedReport();
    const { user } = renderCard([
      { url: VERSIONS, body: recorded(), times: 1 },
      { url: VERSIONS, body: [draftRow('1.2'), ...recorded()] },
      { method: 'POST', url: VERSIONS, status: 409, body: fixtureBody('versions.post.409-draft-exists') },
    ]);
    await user.click(await saveButton('1.2'));
    await waitFor(() => expect(screen.getByTestId('version-notice')).toHaveTextContent(T('scr.report-export.ver.live.draftExistsNow', { version: '1.2' })));
    expect(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '1.2' }) })).toBeEnabled();
    expect(screen.queryByRole('radio', { name: /Minor|Major/ })).toBeNull();
  });

  it('create 400 (update a draft that is gone): the notice says the draft is gone and Major / Minor come back', async () => {
    seedReport();
    const { user } = renderCard([
      { url: VERSIONS, body: [draftRow('1.2'), ...recorded()], times: 1 },
      { method: 'POST', url: VERSIONS, status: 400, body: fixtureBody('versions.post.400-no-draft') },
    ]);
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '1.2' }) }));
    expect(await screen.findByTestId('version-notice')).toHaveTextContent(T('scr.report-export.ver.live.noDraftNow'));
    expect(await screen.findByRole('radio', { name: T('scr.report-export.ver.minor', { version: '1.2' }) })).toBeInTheDocument();
  });

  it('a failed create shows the message of the error kind and keeps the typed notes; nothing is marked saved', async () => {
    seedReport();
    const { user } = renderCard([{ method: 'POST', url: VERSIONS, status: 500, body: { error: 'Internal: secret' } }]);
    const notes = await notesField();
    await user.type(notes, 'keep me');
    await user.click(await saveButton('1.2'));
    expect(await screen.findByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(notes).toHaveValue('keep me');
    expect(screen.queryByTestId('version-saved')).toBeNull();
    expect(localStorage.getItem(BASELINE_KEY)).toBeNull();
  });
});

describe('version card (live): double click', () => {
  it('two clicks on Save while the request is on the wire send ONE create', async () => {
    seedReport();
    renderCard([{ method: 'POST', url: VERSIONS, status: 201, body: created('1.2'), delayMs: 120 }]);
    const button = await saveButton('1.2');
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByTestId('version-saved');
    expect(posts()).toHaveLength(1);
  });

  it('two clicks on the publish confirmation send ONE publish', async () => {
    seedReport();
    const { user } = renderCard([
      { method: 'POST', url: VERSIONS, status: 201, body: created('1.2') },
      { method: 'POST', url: publishPath('1.2'), body: created('1.2', { status: 'published' }), delayMs: 120 },
    ]);
    await user.click(await saveButton('1.2'));
    await user.click(await publishButton('1.2'));
    const yes = within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-export.ver.confirmYes') });
    fireEvent.click(yes);
    fireEvent.click(yes);
    await waitFor(() => expect(screen.queryByTestId('version-publish-failed')).toBeNull());
    await waitFor(() => expect(liveReportDoc.getState().ctx.loaded?.status).toBe('published'));
    expect(api.callsTo('POST', publishPath('1.2'))).toHaveLength(1);
  });
});

describe('version card (live): choose the product', () => {
  it('the picker lists the real products; choosing one sets the report target (and forgets the loaded version of the other)', async () => {
    seedReport({ productId: null });
    liveReportDoc.getState().setCtx({ loaded: { version: '3.0', status: 'published' } });
    const { user } = renderCard();
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.live.pick') }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Product B/ }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-export.ver.pickerUse') }));
    await waitFor(() => expect(liveReportDoc.getState().ctx.productId).toBe(PRODUCT));
    expect(liveReportDoc.getState().ctx.loaded).toBeNull();
    expect(await screen.findByTestId('version-latest')).toHaveTextContent('1.1');
  });
});
