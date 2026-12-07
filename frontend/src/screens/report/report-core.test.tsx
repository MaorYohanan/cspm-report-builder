import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, type MessageKey } from '../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { FINDINGS, riskScore } from '../../mocks';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { routes } from '../../router';
import { computeReadiness, resetReportStore, type ReadinessInput } from '../_lib';
import { activeFilterGroups, applyFilters, EMPTY_FILTERS, pickGolden5, toWork, whatIf } from './_parts/model';
import { completeness, initialDetails } from './_parts/detailsModel';
import { trendApplies } from './_parts/reviewModel';
import { PRIORITY_VALUES, priorityLabel } from '../../lib/priority';

const T = (key: MessageKey, params: Record<string, string | number> = {}, lang: Lang = 'he') => messages[lang][key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  // Lazy route modules compile on first use under Vitest: give async queries room.
  configure({ asyncUtilTimeout: 10000 });
  // jsdom has no layout: give the virtualised grid a viewport.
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

function setup(path: string, lang: Lang = 'he', storage: Record<string, string> = {}) {
  localStorage.clear();
  resetReportStore();
  for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

beforeEach(() => {
  resetDialogs();
});

const SCREENS = ['/mock/report/details', '/mock/report/findings', '/mock/report/findings/edit?mode=edit', '/mock/report/findings/edit?mode=add', '/mock/report/review'] as const;

describe('report-core screens: smoke render in every state and both languages', () => {
  for (const lang of ['he', 'en'] as const) {
    for (const path of SCREENS) {
      for (const state of ['default', 'empty', 'loading', 'error', 'readonly'] as const) {
        // The edit screens only differ by the slide-over; readonly/empty/loading/error are covered by the plain Findings route.
        if (path.includes('/edit') && state !== 'default') continue;
        it(`${path} ${state} ${lang}`, async () => {
          setup(`${path}${path.includes('?') ? '&' : '?'}state=${state}`, lang);
          if (path.includes('/edit')) {
            // The modal slide-over hides the rest of the page from assistive tech, so only the dialog is checked.
            expect(await screen.findByRole('dialog')).toBeInTheDocument();
            return;
          }
          expect(await screen.findByRole('navigation', { name: T('steps.label', {}, lang) })).toBeInTheDocument();
          if (state === 'loading') expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
          if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
          if (state === 'empty') expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
        });
      }
    }
  }
});

describe('Findings: filtering, selection and the bulk bar', () => {
  it('the severity bar is the quick filter: the summary follows and the chip line appears and disappears', async () => {
    const { user } = setup('/mock/report/findings');
    const summary = await screen.findByTestId('result-summary');
    expect(summary).toHaveTextContent(T('scr.report-findings.filter.summary', { shown: '49', total: '49' }));
    expect(screen.queryByTestId('active-filters')).toBeNull();
    const bar = screen.getByTestId('severity-bar');
    await user.click(within(bar).getByRole('button', { name: new RegExp(T('severity.critical')) }));
    expect(screen.getByTestId('result-summary')).toHaveTextContent(T('scr.report-findings.filter.summary', { shown: '5', total: '49' }));
    const line = screen.getByTestId('active-filters');
    expect(within(line).getByText(T('severity.critical'))).toBeInTheDocument();
    await user.click(within(line).getByRole('button', { name: T('scr.report-findings.filter.clear') }));
    expect(screen.getByTestId('result-summary')).toHaveTextContent('49');
    expect(screen.queryByTestId('active-filters')).toBeNull();
  });

  it('search narrows the list', async () => {
    const { user } = setup('/mock/report/findings');
    await user.type(await screen.findByRole('searchbox'), 'SECR');
    expect(screen.getByTestId('result-summary')).toHaveTextContent(T('scr.report-findings.filter.summary', { shown: '4', total: '49' }));
  });

  it('the bulk bar only exists while rows are selected and shows the what-if risk', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /EAPM-003/ }));
    const bar = await screen.findByTestId('bulk-bar');
    const line = within(bar).getByTestId('what-if');
    expect(line).toHaveTextContent('55');
    expect(line).toHaveTextContent('51');
    await user.click(within(bar).getByRole('button', { name: T('scr.report-findings.bulk.clear') }));
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('readonly hides every write control', async () => {
    setup('/mock/report/findings?state=readonly');
    await screen.findByRole('grid');
    expect(screen.queryByRole('button', { name: T('scr.report-findings.filter.add') })).toBeNull();
    expect(screen.queryByRole('button', { name: T('common.edit') })).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.dismiss.action') })).toBeNull();
    expect(screen.getByRole('button', { name: T('scr.report-findings.detail.copy') })).toBeInTheDocument();
  });
});

describe('Findings: the calm toolbar', () => {
  const filtersName = (lang: Lang = 'he') => new RegExp(`^${T('scr.report-findings.toolbar.filters', {}, lang)}`);
  const filtersButton = () => screen.getByRole('button', { name: filtersName() });
  const filterPopover = () => screen.findByRole('dialog', { name: T('scr.report-findings.filter.label') });
  const sevName = (s: 'critical' | 'high') => new RegExp(T(`severity.${s}`));

  it('default state: one row, six controls, no chip rows, no active-filter line', async () => {
    setup('/mock/report/findings');
    await screen.findByRole('grid');
    const toolbar = screen.getByTestId('findings-toolbar');
    expect(within(toolbar).getAllByRole('button').length + within(toolbar).getAllByRole('searchbox').length).toBe(6);
    expect(toolbar.className).toContain('flex-nowrap');
    expect(toolbar.className).not.toMatch(/(^|\s)flex-wrap(\s|$)/);
    expect(screen.queryByTestId('active-filters')).toBeNull();
    // The old always-visible chip groups are gone from the toolbar until the popover opens.
    expect(screen.queryByRole('group', { name: T('scr.report-findings.filter.categoryGroup') })).toBeNull();
    expect(within(screen.getByTestId('findings-toolbar')).queryByRole('group', { name: T('scr.report-findings.filter.severityGroup') })).toBeNull();
  });

  it('the Filters popover holds severity and category with counts, owner, view and page size', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(filtersButton());
    const pop = await filterPopover();
    const sev = within(pop).getByRole('group', { name: T('scr.report-findings.filter.severityGroup') });
    expect(within(sev).getByRole('button', { name: new RegExp(`${T('severity.critical')}.*5`) })).toBeInTheDocument();
    expect(within(sev).getByRole('button', { name: new RegExp(`${T('severity.high')}.*10`) })).toBeInTheDocument();
    const cat = within(pop).getByRole('group', { name: T('scr.report-findings.filter.categoryGroup') });
    expect(within(cat).getByRole('button', { name: /CSPM.*17/ })).toBeInTheDocument();
    expect(within(pop).getByRole('combobox', { name: T('scr.report-findings.filter.owner') })).toBeInTheDocument();
    expect(within(pop).getByRole('combobox', { name: T('scr.report-findings.filter.view') })).toBeInTheDocument();
    expect(within(pop).getByRole('combobox', { name: T('scr.report-findings.filter.pageSize') })).toBeInTheDocument();
    expect(within(pop).getByRole('checkbox', { name: new RegExp(T('scr.report-findings.filter.loose')) })).toBeInTheDocument();
  });

  it('popover choices become removable chips, the button shows the count, Clear all resets', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(filtersButton());
    const pop = await filterPopover();
    await user.click(within(within(pop).getByRole('group', { name: T('scr.report-findings.filter.categoryGroup') })).getByRole('button', { name: /CSPM/ }));
    await user.click(within(within(pop).getByRole('group', { name: T('scr.report-findings.filter.severityGroup') })).getByRole('button', { name: sevName('high') }));
    const line = screen.getByTestId('active-filters');
    expect(within(line).getByText(T('scr.report-findings.toolbar.section.category'))).toBeInTheDocument();
    expect(within(line).getByText(T('scr.report-findings.toolbar.section.severity'))).toBeInTheDocument();
    expect(filtersButton()).toHaveTextContent('2');
    // Remove one chip with its x.
    await user.click(within(line).getByRole('button', { name: T('scr.report-findings.toolbar.remove', { name: T('scr.report-findings.toolbar.section.category') }) }));
    expect(within(screen.getByTestId('active-filters')).queryByText(T('scr.report-findings.toolbar.section.category'))).toBeNull();
    // Clicking outside closed the popover; reopen it: Clear all removes the rest and the whole line.
    await user.click(filtersButton());
    await user.click(within(await filterPopover()).getByRole('button', { name: T('scr.report-findings.toolbar.clearAll') }));
    expect(screen.queryByTestId('active-filters')).toBeNull();
    expect(screen.getByTestId('result-summary')).toHaveTextContent(T('scr.report-findings.filter.summary', { shown: '49', total: '49' }));
  });

  it('the view filter shows up as a chip too and changes the list', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(filtersButton());
    const pop = await filterPopover();
    await user.click(within(pop).getByRole('combobox', { name: T('scr.report-findings.filter.view') }));
    await user.click(await screen.findByRole('option', { name: new RegExp(T('scr.report-findings.view.excluded')) }));
    const line = screen.getByTestId('active-filters');
    expect(within(line).getByText(T('scr.report-findings.view.excluded'))).toBeInTheDocument();
    expect(screen.getByTestId('result-summary')).toHaveTextContent(/10/);
  });

  it('group by severity lives in the View menu (no switch above the list) and is remembered', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    const groupHeaders = () => document.querySelectorAll('[role=grid] [role=row]:not([data-row-id]):not([aria-rowindex="1"])').length;
    expect(groupHeaders()).toBe(0);
    expect(screen.queryByRole('switch')).toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toolbar.view') }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: T('findings.groupBySeverity') }));
    await waitFor(() => expect(groupHeaders()).toBeGreaterThan(0));
    expect(localStorage.getItem('cspm2_findings_group')).toBe('1');
  });

  it('the View menu hides optional columns', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(screen.getByRole('columnheader', { name: new RegExp(T('findings.col.owner')) })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toolbar.view') }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: T('findings.col.owner') }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: new RegExp(T('findings.col.owner')) })).toBeNull());
  });

  it('Add is a split button: the menu offers Add manually and Import from Wiz (a route)', async () => {
    const { user, router } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toolbar.addMore') }));
    expect(await screen.findByRole('menuitem', { name: T('scr.report-findings.toolbar.addManual') })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: T('scr.report-findings.menu.import') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/wiz-import'));
  });

  it('the main part of Add opens the add slide-over', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.add') }));
    expect(await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') })).toBeInTheDocument();
  });

  it('the overflow menu keeps AI enrich, duplicates and deletes (import moved to Add)', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    expect(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.enrichAll')) })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.duplicates')) })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: T('scr.report-findings.menu.deleteSelected') })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: T('scr.report-findings.menu.deleteAll') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.report-findings.menu.import') })).toBeNull();
  });

  it('a search with no match shows the designed filtered-empty state with a way out', async () => {
    const { user } = setup('/mock/report/findings');
    await user.type(await screen.findByRole('searchbox'), 'zzzzqq');
    const empty = await screen.findByTestId('list-empty');
    expect(within(empty).getByText(T('scr.report-findings.list.noMatch'))).toBeInTheDocument();
    expect(within(empty).getByText(T('scr.report-findings.list.noMatchWith', { filters: T('scr.report-findings.list.searchOf', { query: 'zzzzqq' }) }))).toBeInTheDocument();
    expect(screen.getByTestId('result-summary')).toHaveTextContent(T('scr.report-findings.filter.summary', { shown: '0', total: '49' }));
    await user.click(within(empty).getByRole('button', { name: T('scr.report-findings.filter.clear') }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByTestId('list-empty')).toBeNull();
  });

  it('/ focuses the search field and the list shortcuts keep working afterwards', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.keyboard('/');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('j');
    await waitFor(() => expect(screen.getByTestId('detail-pane')).toHaveTextContent('SECR-001'));
  });

  it('the loose-match notice is one slim dismissible line under the list', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    const notice = screen.getByTestId('memory-notice');
    expect(notice.className).toContain('h-9');
    await user.click(within(notice).getByRole('button', { name: T('scr.report-findings.memory.show') }));
    expect(within(screen.getByTestId('memory-notice')).getByRole('button', { name: T('scr.report-findings.memory.showAll') })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('active-filters')).getByText(T('scr.report-findings.filter.loose'))).toBeInTheDocument();
    await user.click(within(screen.getByTestId('memory-notice')).getByRole('button', { name: T('common.close') }));
    expect(screen.queryByTestId('memory-notice')).toBeNull();
  });

  it('English renders the same structure', async () => {
    setup('/mock/report/findings', 'en');
    await screen.findByRole('grid');
    const toolbar = screen.getByTestId('findings-toolbar');
    expect(within(toolbar).getByRole('button', { name: filtersName('en') })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: T('scr.report-findings.toolbar.view', {}, 'en') })).toBeInTheDocument();
    expect(toolbar.className).toContain('flex-nowrap');
  });

  it('readonly keeps Filters and View but drops Add and the overflow menu', async () => {
    setup('/mock/report/findings?state=readonly');
    await screen.findByRole('grid');
    expect(filtersButton()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-findings.toolbar.view') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.filter.add') })).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.toolbar.addMore') })).toBeNull();
    expect(screen.queryByRole('button', { name: T('scr.report-findings.filter.menu') })).toBeNull();
  });

  it('activeFilterGroups counts groups, not values, and ignores the search', () => {
    expect(activeFilterGroups(EMPTY_FILTERS)).toBe(0);
    expect(activeFilterGroups({ ...EMPTY_FILTERS, query: 'x', severities: ['critical', 'high'], categories: ['CSPM'], owner: 'a', view: 'hidden', loose: true })).toBe(5);
  });
});

describe('Findings: dismiss flow', () => {
  it('asks for a reason (a hint, never a blocker) and dismisses the finding', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.action') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') });
    expect(within(dialog).getByText(T('scr.report-findings.reason.hint'))).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox'), 'סיכון מקובל לפי החלטת הוועדה');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.exclude') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') })).toBeNull());
    // The detail pane now offers to restore the finding instead of dismissing it.
    expect(await screen.findByRole('button', { name: T('scr.report-findings.exception.restore') })).toBeInTheDocument();
  });

  it('the temporary kind explains the carry-forward', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.dismiss.temporary')) }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.temporary') });
    expect(within(dialog).getByText(T('scr.report-findings.reason.carry.title'))).toBeInTheDocument();
  });
});

describe('Findings: scoped shortcuts', () => {
  it('J moves to the next finding, E opens the editor, Escape closes it', async () => {
    const { user } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    const heading = () => screen.getByRole('heading', { level: 2, name: /.+/ , description: undefined });
    void heading;
    expect(screen.getByTestId('detail-pane')).toHaveTextContent('EAPM-003');
    await user.keyboard('j');
    await waitFor(() => expect(screen.getByTestId('detail-pane')).toHaveTextContent('SECR-001'));
    await user.keyboard('e');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.edit') });
    expect(within(drawer).getByDisplayValue(/Private key found/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.report-finding-edit.title.edit') })).toBeNull());
  });

  it('never fires while typing', async () => {
    const { user } = setup('/mock/report/findings');
    await user.click(await screen.findByRole('searchbox'));
    await user.keyboard('e');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('searchbox')).toHaveValue('e');
  });

  it('does nothing on the other screens', async () => {
    const { user } = setup('/mock/report/review');
    await screen.findByRole('navigation', { name: T('steps.label') });
    await user.keyboard('e');
    await user.keyboard('d');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Add / edit slide-over', () => {
  it('validates, shows the error summary and the priority lock hint', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    expect(within(drawer).getByText(T('scr.report-finding-edit.field.priorityAuto', { value: priorityLabel(PRIORITY_VALUES[2], 'he') }))).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: T('common.save') }));
    expect(await within(drawer).findByText(T('scr.report-finding-edit.err.summary_one'))).toBeInTheDocument();
    expect(within(drawer).getAllByText(T('scr.report-finding-edit.err.title')).length).toBeGreaterThan(0);
  });

  it('applies a template, shows the banner and undoes it', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    const title = within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) });
    expect(title).toHaveValue('');
    // Package F: the picker is a searchable combobox over the legacy catalogue (generic + smart + organisation templates).
    await user.click(within(drawer).getByRole('combobox', { name: T('scr.report-finding-edit.template.label') }));
    await user.click(await screen.findByRole('option', { name: /\[CSPM\] S3 Bucket/ }));
    expect(title).toHaveValue('S3 Bucket ציבורי עם נתונים רגישים');
    expect(within(drawer).getByText(T('scr.report-finding-edit.template.applied', { name: '[CSPM] S3 Bucket ציבורי עם נתונים רגישים' }))).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: T('scr.report-finding-edit.template.undo') }));
    expect(title).toHaveValue('');
  });

  it('asks before discarding unsaved changes', async () => {
    const { user } = setup('/mock/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog', { name: T('scr.report-finding-edit.title.add') });
    await user.type(within(drawer).getByRole('textbox', { name: new RegExp(T('scr.report-finding-edit.field.title')) }), 'Something new');
    await user.click(within(drawer).getByRole('button', { name: T('common.cancel') }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: T('scr.report-finding-edit.unsaved.title') });
    await user.click(within(confirmDialog).getByRole('button', { name: T('scr.report-finding-edit.unsaved.stay') }));
    expect(screen.getByRole('dialog', { name: T('scr.report-finding-edit.title.add') })).toBeInTheDocument();
  });
});

describe('Details', () => {
  it('shows the one missing field (the optional branding group never warns) and the cover preview follows the input', async () => {
    const { user } = setup('/mock/report/details', 'he', { cspm2_rail_details: 'open' });
    // One empty required field: a marker beside its label, and ONE readiness line in the report card (no separate completeness card).
    // The branding group (footer, cover note) is empty-able: no marker and no warning.
    expect(await screen.findAllByTestId('missing-mark')).toHaveLength(1);
    const card = screen.getByTestId('report-card');
    expect(within(card).getByText(T('scr.report-review.check.detailsMissing', { count: 1 }))).toBeInTheDocument();
    const org = screen.getByRole('textbox', { name: new RegExp(T('scr.report-details.field.organization')) });
    await user.type(org, 'משרד בדיקה');
    expect(screen.getByTestId('cover-preview')).toHaveTextContent('משרד בדיקה');
    expect(screen.queryAllByTestId('missing-mark')).toHaveLength(0);
    expect(within(card).queryByText(T('scr.report-review.check.detailsMissing', { count: 1 }))).toBeNull();
  });

  it('new report is a danger confirm that lists what is lost', async () => {
    const { user } = setup('/mock/report/details');
    await user.click(await screen.findByRole('button', { name: T('scr.report-details.new.button') }));
    const dialog = await screen.findByRole('alertdialog', { name: T('scr.report-details.new.title') });
    expect(within(dialog).getByText(T('scr.report-details.new.loseSummary'))).toBeInTheDocument();
  });

  it('readonly makes the fields read only and hides the toolbar actions', async () => {
    setup('/mock/report/details?state=readonly');
    const client = await screen.findByRole('textbox', { name: new RegExp(T('scr.report-details.field.client')) });
    expect(client).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: T('scr.report-details.new.button') })).toBeNull();
  });
});

describe('Review', () => {
  it('explains the score with the weights and the continue action goes to Export', async () => {
    const { user, router } = setup('/mock/report/review');
    const risk = (await screen.findByRole('heading', { name: T('scr.report-review.risk.title', { score: 55 }) })).closest('section') as HTMLElement;
    expect(within(risk).getByText(T('scr.report-review.risk.exceptions', { count: 29 }))).toBeInTheDocument();
    // The continue action is the primary "Next" of the sticky step bar (the header no longer repeats it).
    await user.click(within(screen.getByRole('navigation', { name: T('scr.nav.bar.label') })).getByRole('link', { name: new RegExp(`^${T('scr.nav.bar.next', { step: T('steps.export') })}`) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/export'));
  });

  it('approving the summary clears the draft warning in the report card (the checklist moved there)', async () => {
    const { user } = setup('/mock/report/review');
    const card = await screen.findByTestId('report-card');
    expect(within(card).getByText(T('scr.report-review.check.drafts'))).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: T('scr.report-review.summary.approve') }));
    expect(within(card).queryByText(T('scr.report-review.check.drafts'))).toBeNull();
    expect(within(card).getByText(T('scr.report-review.check.draftsOk'))).toBeInTheDocument();
  });

  it('a major-version baseline disables the trend paragraph', async () => {
    const { user } = setup('/mock/report/review');
    expect(await screen.findByTestId('trend')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: T('scr.report-review.baseline.pick') }));
    await user.click(await screen.findByRole('option', { name: /v1\.1/ }));
    expect(await screen.findByText(T('scr.report-review.baseline.trendMajor', { baseline: 'v1.1', current: 'v2.1' }))).toBeInTheDocument();
  });
});

describe('pure helpers', () => {
  const list = FINDINGS.map(toWork);

  it('what-if: excluding an active critical finding removes its 4 points, a dismissed one changes nothing', () => {
    expect(riskScore(FINDINGS)).toBe(55);
    expect(whatIf(list, new Set(['EAPM-003']))).toEqual({ before: 55, after: 51 });
    expect(whatIf(list, new Set(['SECR-004']))).toEqual({ before: 55, after: 55 });
    expect(whatIf(list, new Set(['EAPM-003', 'SECR-001', 'CSPM-002'])).after).toBe(43);
  });

  it('filters hide acknowledged findings by default and combine with AND across groups', () => {
    expect(applyFilters(list, EMPTY_FILTERS)).toHaveLength(49);
    expect(applyFilters(list, { ...EMPTY_FILTERS, view: 'acknowledged' })).toHaveLength(11);
    expect(applyFilters(list, { ...EMPTY_FILTERS, severities: ['critical'], categories: ['SECR'] }).map((f) => f.id).sort()).toEqual(['SECR-001', 'SECR-004']);
    expect(applyFilters(list, { ...EMPTY_FILTERS, loose: true }).every((f) => f.looseMatch)).toBe(true);
  });

  it('Golden 5 is the builder rule: top 5 without an exception, by severity, in report order (legacy export.js)', () => {
    const ids = pickGolden5(FINDINGS);
    expect(ids).toHaveLength(5);
    // Only findings without an exception qualify (excluded, acknowledged and temporary never do) ...
    const byId = new Map(FINDINGS.map((f) => [f.id, f]));
    expect(ids.every((id) => byId.get(id)?.state === 'normal')).toBe(true);
    // ... ranked by severity weight only, ties keep the report order (a stable sort, no extra tie-breaker).
    const normal = FINDINGS.filter((f) => f.state === 'normal');
    expect(ids).toEqual(normal.map((f, i) => ({ f, i })).sort((a, b) => ['critical', 'high', 'medium', 'low', 'info'].indexOf(a.f.severity) - ['critical', 'high', 'medium', 'low', 'info'].indexOf(b.f.severity) || a.i - b.i).slice(0, 5).map((x) => x.f.id));
  });

  it('completeness counts the two missing details and the checklist reacts to approval', () => {
    expect(completeness(initialDetails()).missing.map((m) => m.key)).toEqual(['organization']);
    const input: ReadinessInput = { findings: FINDINGS, detailsMissing: [], unmatched: 0, duplicates: 0, summaryPresent: true, summaryApproved: false, topicsCount: 3, baselineChosen: true, criticalWithoutOwner: 0, staleMemory: 0, tempReviewed: true };
    expect(computeReadiness(input).items.find((c) => c.id === 'drafts')?.severity).toBe('warning');
    expect(computeReadiness({ ...input, summaryApproved: true }).items.find((c) => c.id === 'drafts')?.severity).toBe('ok');
    expect(trendApplies('2.0', '2.1')).toBe(true);
    expect(trendApplies('1.1', '2.1')).toBe(false);
  });
});
