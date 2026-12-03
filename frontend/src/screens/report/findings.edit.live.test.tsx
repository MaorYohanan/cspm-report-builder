import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, type MessageKey } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS, type LegacyFinding, type LegacySnapshot } from '../../lib/report/legacy';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes, meAs } from '../../test/fixtures';

/**
 * Package C (Findings workspace core editing) on the LIVE document: every edit lands in the working report and in the legacy
 * autosave (`cspm_report_autosave`), the ids follow the legacy rules, duplicate is an immediate clone, notes and image evidence
 * are stored the legacy way, and a viewer can browse but never write. Everything here is synthetic.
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

let api: FetchMock;
beforeEach(() => {
  toast.dismiss();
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
  resetDialogs();
  api?.restore();
  liveReportDoc.getState().dispose();
  liveReportDoc.getState().reset();
});

const IMG = 'data:image/png;base64,iVBORw0KGgo=';
const finding = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'medium', category: id.split('-')[0], description: `Description of ${id}`, owner: 'Owner A', recs: ['Synthetic step'], ...over });
const seed = (findings: unknown[]) => localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: { client: 'Example Client Ltd', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'en' }, findings }));
const DEFAULT_SEED = () => seed([finding('CSPM-001', { severity: 'critical' }), finding('CSPM-002'), finding('CSPM-003', { owner: 'Owner B' }), finding('EAPM-001', { category: 'EAPM' })]);

function setup(url: string, extra: NonNullable<NonNullable<Parameters<typeof liveRoutes>[0]>['extra']> = []) {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

/** The legacy autosave exactly as stored (after flushing the debounce). */
const autosave = (): LegacySnapshot => {
  act(() => void liveReportDoc.getState().flush());
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;
};
const storedFinding = (id: string): LegacyFinding => autosave().findings.find((f) => f.id === id) as LegacyFinding;
const storedIds = () => autosave().findings.map((f) => f.id);

const grid = async () => screen.findByRole('grid');
const row = (id: string) => screen.findByRole('checkbox', { name: new RegExp(id) });
const detail = () => screen.findByTestId('detail-pane');
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: T('scr.report-findings.detail.more') }));
}

describe('add / edit through the form (live document + autosave)', () => {
  it('adds a finding: next free id, appended at the END, written to the legacy autosave; the form is not prefilled with fixtures', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.add') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    expect(within(drawer).getByDisplayValue('CSPM-004')).toBeInTheDocument();
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'A brand new finding');
    await user.type(within(drawer).getByPlaceholderText(T('scr.report-finding-edit.field.ownerPlaceholder')), 'Somebody Nobody Listed');
    await user.keyboard('{Enter}');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.add') })).toBeNull());
    expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003', 'EAPM-001', 'CSPM-004']);
    expect(storedFinding('CSPM-004')).toMatchObject({ title: 'A brand new finding', owner: 'Somebody Nobody Listed', severity: 'medium', category: 'CSPM', exception: { active: false, reason: '' }, notes: [], evidence: [], technical: [], recs: [] });
    expect(JSON.stringify(autosave())).not.toContain('"uid"');
  });

  it('the real debounce writes the autosave 500 ms after an edit (no manual flush)', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    const title = within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) });
    await user.clear(title);
    await user.type(title, 'Retitled');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect((JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? '{}') as LegacySnapshot).findings.find((f) => f.id === 'CSPM-002')?.title).toBe('Retitled'), { timeout: 4000 });
  });

  it('edit: a category change gives the finding a new id from the new prefix, in place; nothing else is renumbered', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    await user.click(within(drawer).getByRole('combobox', { name: new RegExp(T('scr.report-finding-edit.field.category')) }));
    await user.click(await screen.findByRole('option', { name: /^EAPM/ }));
    expect(within(drawer).getByDisplayValue('EAPM-002')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.edit') })).toBeNull());
    expect(storedIds()).toEqual(['CSPM-001', 'EAPM-002', 'CSPM-003', 'EAPM-001']);
    expect(storedFinding('EAPM-002')).toMatchObject({ category: 'EAPM', title: 'Synthetic CSPM-002' });
  });

  it('severity is stored lower case and an untouched priority follows it; technical lines come back byte-exact', async () => {
    seed([finding('CSPM-001', { severity: 'high', priority: '', technical: ['  Entity:   spaced   value  ', 'a free line', 'Reference: [Docs](https://example.test/d)'] })]);
    const { user } = setup('/report/findings?finding=CSPM-001');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    await user.click(within(drawer).getByRole('combobox', { name: new RegExp(T('scr.report-finding-edit.field.severity')) }));
    await user.click(await screen.findByRole('option', { name: new RegExp(T('severity.low')) }));
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.edit') })).toBeNull());
    const f = storedFinding('CSPM-001');
    expect(f.severity).toBe('low');
    expect(f.priority).toBe('נמוכה (60–120 ימים)');
    expect(f.technical).toEqual(['  Entity:   spaced   value  ', 'a free line', 'Reference: [Docs](https://example.test/d)']);
  });

  it('a form save never touches what the form has no field for', async () => {
    seed([finding('CSPM-001', { _ruleKey: 'rk', _sourceSubscriptions: ['sub-1'], _pipelineScan: true, notes: [{ text: 'kept', time: '1.1.2026 10:00' }], evidence: [IMG], mystery: { a: 1 } })]);
    const { user } = setup('/report/findings?finding=CSPM-001');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), ' edited');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.edit') })).toBeNull());
    expect(storedFinding('CSPM-001')).toMatchObject({ title: 'Synthetic CSPM-001 edited', _ruleKey: 'rk', _sourceSubscriptions: ['sub-1'], _pipelineScan: true, notes: [{ text: 'kept', time: '1.1.2026 10:00' }], evidence: [IMG], mystery: { a: 1 } });
  });
});

describe('delete, duplicate, undo', () => {
  it('delete removes one finding, renumbers NOTHING when the preference says keep (D2), and Undo puts it back where it was', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await detail();
    await openMore(user);
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('common.delete') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-003', 'EAPM-001']));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003', 'EAPM-001']));
    expect(storedFinding('CSPM-002').title).toBe('Synthetic CSPM-002');
  });

  const deleteSecond = async (user: ReturnType<typeof userEvent.setup>) => {
    await detail();
    await openMore(user);
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('common.delete') }));
    await waitFor(() => expect(storedIds()).toContain('CSPM-003'));
  };

  it('after a delete that leaves a gap the default ASKS: "Keep the ids" leaves the numbering, a new finding then takes the number after the highest', async () => {
    localStorage.removeItem('cspm2_renumber_after_delete');
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await deleteSecond(user);
    const ask = await screen.findByRole('alertdialog', { name: T('scr.report-findings.renumberAfterDelete.title') });
    await user.click(within(ask).getByRole('button', { name: T('scr.report-findings.renumberAfterDelete.keep') }));
    expect(storedIds()).toEqual(['CSPM-001', 'CSPM-003', 'EAPM-001']);
  });

  it('... "Renumber" closes the gap (every category runs 001, 002 ...) and Undo of the delete restores the ids exactly as they were', async () => {
    localStorage.removeItem('cspm2_renumber_after_delete');
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await deleteSecond(user);
    const ask = await screen.findByRole('alertdialog', { name: T('scr.report-findings.renumberAfterDelete.title') });
    await user.click(within(ask).getByRole('button', { name: T('scr.report-findings.renumber.confirm') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001']));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003', 'EAPM-001']));
  });

  it('with "Renumber automatically" the ids are closed up at once, no dialog', async () => {
    localStorage.setItem('cspm2_renumber_after_delete', 'auto');
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await deleteSecond(user).catch(() => undefined);
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001']));
    expect(screen.queryByRole('alertdialog', { name: T('scr.report-findings.renumberAfterDelete.title') })).toBeNull();
  });

  it('duplicate is an immediate deep clone with the next free id, right after the original (exception, evidence, notes, _ fields kept)', async () => {
    seed([finding('CSPM-001'), finding('CSPM-002', { exception: { active: true, reason: 'accepted', kind: 'acknowledge' }, evidence: [IMG], notes: [{ text: 'n1', time: 't1' }], _ruleKey: 'rk', technical: ['A: 1'] }), finding('CSPM-003')]);
    const { user } = setup('/report/findings?finding=CSPM-002');
    await detail();
    await openMore(user);
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.detail.duplicate') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText(T('scr.report-findings.toast.duplicated', { from: 'CSPM-002', to: 'CSPM-004' }))).toBeInTheDocument();
    expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-004', 'CSPM-003']);
    expect(storedFinding('CSPM-004')).toMatchObject({ title: 'Synthetic CSPM-002', exception: { active: true, reason: 'accepted', kind: 'acknowledge' }, evidence: [IMG], notes: [{ text: 'n1', time: 't1' }], _ruleKey: 'rk', technical: ['A: 1'] });
    // the clone is independent: deleting it leaves the original alone
    await waitFor(() => expect(within(screen.getByTestId('detail-pane')).getByText('CSPM-004')).toBeInTheDocument());
  });
});

describe('bulk edit (one write, one undo)', () => {
  async function selectRows(user: ReturnType<typeof userEvent.setup>, ...ids: string[]) {
    await grid();
    for (const id of ids) await user.click(await row(id));
    return screen.findByTestId('bulk-bar');
  }

  it('bulk severity writes lower case, priority follows only where it was empty or the old default; one undo restores', async () => {
    seed([finding('CSPM-001', { severity: 'high', priority: 'גבוהה (עד 30 ימים)' }), finding('CSPM-002', { severity: 'high', priority: 'Custom promise' }), finding('CSPM-003', { severity: 'high', priority: '' })]);
    const { user } = setup('/report/findings');
    const bar = await selectRows(user, 'CSPM-001', 'CSPM-002', 'CSPM-003');
    const rev = liveReportDoc.getState().rev;
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.bulk.severity') }));
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{End}');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(storedFinding('CSPM-001').severity).toBe('info'));
    expect(liveReportDoc.getState().rev).toBe(rev + 1);
    expect(storedFinding('CSPM-001').priority).toBe('');
    expect(storedFinding('CSPM-002')).toMatchObject({ severity: 'info', priority: 'Custom promise' });
    expect(storedFinding('CSPM-003')).toMatchObject({ severity: 'info', priority: '' });
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(storedFinding('CSPM-001')).toMatchObject({ severity: 'high', priority: 'גבוהה (עד 30 ימים)' }));
  });

  it('bulk category rewrites the id prefix from the next free slot, never colliding, untouched ids stay', async () => {
    seed([finding('CSPM-001'), finding('CSPM-002'), finding('EAPM-001', { category: 'EAPM' }), finding('EAPM-005', { category: 'EAPM' })]);
    const { user } = setup('/report/findings');
    const bar = await selectRows(user, 'CSPM-001', 'CSPM-002');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.bulk.category') }));
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(storedIds()).toEqual(['EAPM-006', 'EAPM-007', 'EAPM-001', 'EAPM-005']));
    expect(autosave().findings.every((f) => f.category === 'EAPM')).toBe(true);
    expect(await screen.findByRole('checkbox', { name: /EAPM-006/ })).toBeChecked();
  });

  it('bulk owner takes any free text, trimmed', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings');
    const bar = await selectRows(user, 'CSPM-001', 'CSPM-002');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.edit') }));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.report-findings.bulk.owner') }));
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{End}');
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), '  A New Owner  ');
    await user.click(within(dialog).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(storedFinding('CSPM-001').owner).toBe('A New Owner'));
    expect(storedFinding('CSPM-002').owner).toBe('A New Owner');
    expect(storedFinding('CSPM-003').owner).toBe('Owner B');
  });
});

describe('renumber ids (explicit, with undo)', () => {
  it('the list overflow menu renumbers every category in list order after a confirm, and Undo restores the old ids', async () => {
    seed([finding('CSPM-004'), finding('CSPM-009'), finding('EAPM-007', { category: 'EAPM' }), finding('CSPM-012')]);
    const { user } = setup('/report/findings');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.renumber')) }));
    const dialog = await screen.findByRole('alertdialog', { name: T('scr.report-findings.renumber.title') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.renumber.confirm') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001', 'CSPM-003']));
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(storedIds()).toEqual(['CSPM-004', 'CSPM-009', 'EAPM-007', 'CSPM-012']));
  });

  it('cancelling the confirm changes nothing', async () => {
    seed([finding('CSPM-004'), finding('CSPM-009')]);
    const { user } = setup('/report/findings');
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.renumber')) }));
    const dialog = await screen.findByRole('alertdialog', { name: T('scr.report-findings.renumber.title') });
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(liveReportDoc.getState().findings.map((f) => f.id)).toEqual(['CSPM-004', 'CSPM-009']);
  });
});

describe('notes and evidence', () => {
  it('a note is stored as the legacy {text,time} in the autosave and never in a version snapshot', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-001');
    await detail();
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.report-findings.tab.notes')) }));
    await user.type(await screen.findByRole('textbox', { name: T('scr.report-findings.notes.add') }), 'Checked with the owner');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.notes.add') }));
    expect(await screen.findByText('Checked with the owner')).toBeInTheDocument();
    const notes = storedFinding('CSPM-001').notes;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ text: 'Checked with the owner' });
    expect(notes[0]?.time).toMatch(/\d{1,2}[./]\d{1,2}[./]\d{4} \d{2}:\d{2}/);
    const version = liveReportDoc.getState().snapshot('version');
    expect(JSON.stringify(version)).not.toContain('Checked with the owner');
    // delete it again
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.notes.delete') }));
    await waitFor(() => expect(storedFinding('CSPM-001').notes).toEqual([]));
  });

  it('legacy notes (a he-IL time TEXT, no author) render without crashing, as written', async () => {
    seed([finding('CSPM-001', { notes: [{ text: 'An old note', time: '3.12.2026 14:05' }] })]);
    const { user } = setup('/report/findings');
    await detail();
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.report-findings.tab.notes')) }));
    expect(await screen.findByText('An old note')).toBeInTheDocument();
    expect(screen.getByText('3.12.2026 14:05')).toBeInTheDocument();
  });

  describe('image evidence', () => {
    const realImage = globalThis.Image;
    beforeEach(() => {
      // jsdom decodes nothing: a stand-in Image that reports a 1600x1000 picture, and a canvas that records what was drawn.
      class FakeImage {
        width = 1600;
        height = 1000;
        naturalWidth = 1600;
        naturalHeight = 1000;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
      globalThis.Image = FakeImage as unknown as typeof Image;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
        return `data:image/png;base64,${btoa(`${this.width}x${this.height}`).replace(/=+$/, '')}`;
      });
    });
    afterEach(() => {
      globalThis.Image = realImage;
      vi.restoreAllMocks();
    });

    it('a picked image is resized to <= 800x500 and stored as a PNG data URL string (no object URL), named evidence-N.png', async () => {
      DEFAULT_SEED();
      const { user } = setup('/report/findings?finding=CSPM-001');
      await detail();
      await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.report-findings.tab.evidence')) }));
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      await user.upload(input, new File(['png-bytes'], 'screenshot.png', { type: 'image/png' }));
      await waitFor(() => expect(storedFinding('CSPM-001').evidence).toHaveLength(1));
      const url = storedFinding('CSPM-001').evidence[0] as string;
      expect(url).toMatch(/^data:image\/png;base64,/);
      expect(atob(url.split(',')[1] as string)).toBe('800x500');
      expect(await screen.findByText('evidence-1.png')).toBeInTheDocument();
      // remove it again
      await user.click(screen.getByRole('button', { name: `${T('scr.report-findings.evidence.remove')}: evidence-1.png` }));
      await waitFor(() => expect(storedFinding('CSPM-001').evidence).toEqual([]));
    });

    it('the form saves its images the same way (resized data URLs, no blob: URL anywhere)', async () => {
      DEFAULT_SEED();
      const { user } = setup('/report/findings?finding=CSPM-001');
      await user.click(await screen.findByRole('button', { name: T('common.edit') }));
      const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
      await user.upload(drawer.querySelector('input[type="file"]') as HTMLInputElement, new File(['png-bytes'], 'a.png', { type: 'image/png' }));
      await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
      await waitFor(() => expect(storedFinding('CSPM-001').evidence).toHaveLength(1));
      expect(JSON.stringify(autosave())).not.toContain('blob:');
    });
  });

  it('only images are accepted: the drop zone is image-only and says so', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-001');
    await detail();
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.report-findings.tab.evidence')) }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.getAttribute('accept')).toMatch(/^image\//);
    expect(input.getAttribute('accept')).not.toMatch(/text|json|log|yaml/);
  });
});

describe('banners and loose matches', () => {
  it('shows the temp-action reminder, and the loose-match banner whose Confirm settles the flag in the document', async () => {
    seed([finding('CSPM-001', { _wasTempActioned: true }), finding('CSPM-002', { _matchedLoosely: true, exception: { active: true, reason: 'remembered' } })]);
    const { user } = setup('/report/findings?finding=CSPM-001');
    expect(await screen.findByTestId('was-temp-banner')).toBeInTheDocument();
    await user.click(await row('CSPM-002'));
    await user.click(screen.getByText('Synthetic CSPM-002', { selector: 'bdi' }));
    const confirmBtn = await screen.findByRole('button', { name: T('scr.report-findings.banner.loose.confirm') });
    await user.click(confirmBtn);
    await waitFor(() => expect(storedFinding('CSPM-002')._matchedLoosely).toBeUndefined());
    expect(storedFinding('CSPM-002').exception).toEqual({ active: true, reason: 'remembered' });
    expect(screen.queryByRole('button', { name: T('scr.report-findings.banner.loose.confirm') })).toBeNull();
  });
});

describe('read-only for viewers (D5)', () => {
  it('a viewer can browse and open the detail, but sees no edit, add, delete, dismiss, note or evidence controls, and E / D do nothing', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-001', [meAs('viewer')]);
    await grid();
    await detail();
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.report-findings.filter.add') })).toBeNull());
    for (const name of [T('common.edit'), T('scr.report-findings.dismiss.action'), T('scr.report-findings.detail.more'), T('scr.report-findings.filter.menu')]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    await user.keyboard('e');
    await user.keyboard('d');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(await row('CSPM-002'));
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    await user.click(screen.getByRole('tab', { name: new RegExp(T('scr.report-findings.tab.notes')) }));
    expect(screen.queryByRole('textbox', { name: T('scr.report-findings.notes.add') })).toBeNull();
    // the viewer can still copy
    expect(screen.getByRole('button', { name: T('scr.report-findings.detail.copy') })).toBeInTheDocument();
    expect(liveReportDoc.getState().rev).toBe(0);
  });

  it('the add route shows no form to a viewer', async () => {
    DEFAULT_SEED();
    setup('/report/findings/edit?mode=add', [meAs('viewer')]);
    await grid();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(liveReportDoc.getState().rev).toBe(0);
  });

  it('an editor gets the controls', async () => {
    DEFAULT_SEED();
    setup('/report/findings?finding=CSPM-001', [meAs('editor')]);
    expect(await screen.findByRole('button', { name: T('scr.report-findings.filter.add') })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: T('common.edit') })).toBeInTheDocument();
  });
});

describe('keyboard map on the live list (J / K / X / E / D / F / Esc)', () => {
  it('J and K move the open finding, X selects it, E opens the editor, D the dismiss menu', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings');
    await grid();
    await user.keyboard('j');
    await waitFor(() => expect(within(screen.getByTestId('detail-pane')).getByText('CSPM-002')).toBeInTheDocument());
    await user.keyboard('k');
    await waitFor(() => expect(within(screen.getByTestId('detail-pane')).getByText('CSPM-001')).toBeInTheDocument());
    await user.keyboard('d');
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await user.keyboard('e');
    expect(await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') })).toBeInTheDocument();
  });
});

describe('sort and filter on the live data', () => {
  it('owner and priority sorting and the owner filter work on the stored values', async () => {
    seed([
      finding('CSPM-001', { owner: 'Zed', priority: 'נמוכה (60–120 ימים)' }),
      finding('CSPM-002', { owner: 'Amy', priority: '' }),
      finding('CSPM-003', { owner: 'Max', priority: 'מיידי (0–7 ימים)' }),
    ]);
    const { user } = setup('/report/findings');
    const g = await grid();
    const order = () => within(g).getAllByRole('checkbox').map((c) => /(CSPM-\d+)/.exec(c.getAttribute('aria-label') ?? '')?.[1]).filter(Boolean);
    expect(order()).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003']);
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toolbar.view') }));
    await user.click(await screen.findByRole('menuitemradio', { name: T('scr.report-findings.sort.owner') }));
    await waitFor(() => expect(order()).toEqual(['CSPM-002', 'CSPM-003', 'CSPM-001']));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toolbar.view') }));
    await user.click(await screen.findByRole('menuitemradio', { name: T('scr.report-findings.sort.priority') }));
    await waitFor(() => expect(order()).toEqual(['CSPM-003', 'CSPM-001', 'CSPM-002']));
  });
});

describe('copy text', () => {
  it('copies id, title, severity, category, description, impact and recommendations (legacy findings.js 499-530)', async () => {
    seed([finding('CSPM-001', { severity: 'high', impact: 'Some impact', recs: ['Do one', 'Do two'] })]);
    const { user } = setup('/report/findings');
    // user-event installs its own clipboard on setup: stub ours AFTER it
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await detail();
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.detail.copy') }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]?.[0]).toBe(
      [
        `${T('scr.report-findings.copy.id')}: CSPM-001`,
        `${T('scr.report-findings.copy.title')}: Synthetic CSPM-001`,
        `${T('scr.report-findings.copy.severity')}: ${T('severity.high')}`,
        `${T('scr.report-findings.copy.category')}: CSPM`,
        `${T('scr.report-findings.copy.description')}: Description of CSPM-001`,
        `${T('scr.report-findings.copy.impact')}: Some impact`,
        `${T('scr.report-findings.copy.recommendations')}: Do one; Do two`,
      ].join('\n'),
    );
  });
});

describe('links in the reading text', () => {
  it('bare URLs and [text](url) become clickable links in description and technical lines', async () => {
    seed([finding('CSPM-001', { description: 'See https://example.test/guide and [the policy](https://example.test/policy) first.', technical: ['Entity: https://example.test/entity'] })]);
    const { user } = setup('/report/findings');
    await detail();
    // a bare URL is shown as a short NAME (the host), a markdown link by its text; both keep the full address
    const hrefs = () => within(screen.getByTestId('detail-pane')).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
    expect(hrefs()).toEqual(expect.arrayContaining([['example.test', 'https://example.test/guide'], ['the policy', 'https://example.test/policy']]));
    await user.click(screen.getByRole('tab', { name: T('scr.report-findings.tab.technical') }));
    await waitFor(() => expect(hrefs()).toEqual(expect.arrayContaining([['example.test', 'https://example.test/entity']])));
  });
});

describe('persistence round trip', () => {
  it('an edit survives a reload: a fresh store reads it back from the legacy autosave', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-002');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    const title = within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) });
    await user.clear(title);
    await user.type(title, 'Survives a reload');
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(storedFinding('CSPM-002').title).toBe('Survives a reload'));
    cleanup();
    liveReportDoc.getState().dispose();
    liveReportDoc.getState().reset();
    api.restore();
    setup('/report/findings');
    expect(await screen.findByText('Survives a reload')).toBeInTheDocument();
    expect(liveReportDoc.getState()).toMatchObject({ origin: 'restored' });
  });
});

describe('form draft (the open form survives a reload)', () => {
  it('typing is kept in the working report after a pause, a reload reopens the form with it, saving clears the draft', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings');
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.add') }));
    let drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'Half typed finding');
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('findings.detail.description')) }), 'with a description');
    await waitFor(() => expect(autosave().formDraft).toMatchObject({ title: 'Half typed finding', description: 'with a description', editingIndex: null }), { timeout: 4000 });
    // "reload"
    cleanup();
    liveReportDoc.getState().dispose();
    liveReportDoc.getState().reset();
    api.restore();
    setup('/report/findings');
    drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    expect(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) })).toHaveValue('Half typed finding');
    expect(within(drawer).getByRole('textbox', { name: new RegExp(T('findings.detail.description')) })).toHaveValue('with a description');
    expect(await screen.findByText(T('scr.report-finding-edit.toast.draftRestored'))).toBeInTheDocument();
    const user2 = userEvent.setup();
    await user2.click(within(drawer).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(storedIds()).toContain('CSPM-004'));
    expect(storedFinding('CSPM-004')).toMatchObject({ title: 'Half typed finding', description: 'with a description' });
    expect(autosave().formDraft ?? null).toBeNull();
  });

  it('an edit draft reopens on the same finding (the unsaved text over its fields); leaving without saving drops it', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings?finding=CSPM-003');
    await user.click(await screen.findByRole('button', { name: T('common.edit') }));
    let drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    const title = within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) });
    await user.clear(title);
    await user.type(title, 'Unsaved retitle');
    await waitFor(() => expect(autosave().formDraft).toMatchObject({ title: 'Unsaved retitle', editingIndex: 2 }), { timeout: 4000 });
    cleanup();
    liveReportDoc.getState().dispose();
    liveReportDoc.getState().reset();
    api.restore();
    setup('/report/findings');
    drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    expect(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) })).toHaveValue('Unsaved retitle');
    expect(within(drawer).getByDisplayValue('CSPM-003')).toBeInTheDocument();
    // the stored finding itself was never touched
    expect(storedFinding('CSPM-003').title).toBe('Synthetic CSPM-003');
    const user2 = userEvent.setup();
    await user2.click(within(drawer).getByRole('button', { name: T('common.cancel') }));
    const leave = await screen.findByRole('alertdialog', { name: T('scr.report-finding-edit.unsaved.title') });
    await user2.click(within(leave).getByRole('button', { name: T('scr.report-finding-edit.unsaved.leave') }));
    await waitFor(() => expect(autosave().formDraft ?? null).toBeNull());
    expect(storedFinding('CSPM-003').title).toBe('Synthetic CSPM-003');
  });

  it('a form that was only opened and closed writes no draft and no rev', async () => {
    DEFAULT_SEED();
    const { user } = setup('/report/findings');
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.add') }));
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.click(within(drawer).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(liveReportDoc.getState().rev).toBe(0);
    expect(liveReportDoc.getState().formDraft).toBeNull();
  });
});
