import { act, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockReportDoc } from '../../data/report';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { useAiSettings } from '../../lib/aiSettings';
import { WIZ_QUERY_TYPES, wizTypesFor } from '../../mocks';
import { WIZ_ID_EXAMPLES, bulkRowsFor, countExclusions, lookupWizId } from '../../mocks/ext-import-export';
import { WIZ_PRESETS_KEY } from '../../mocks/wiz';
import { installDom, mountScreen, translator } from './_parts-import/testHarness';

installDom();
// An import now writes into the (mock) working report, and a second import of the same rows would be "already in the report": every test starts from the seeded report.
beforeEach(() => mockReportDoc.getState().reset());
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
  useAiSettings.setState({ aiEnabled: true });
});

const PATH = '/mock/report/wiz-import';
type T = ReturnType<typeof translator>;

async function stepTime(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 150) await act(async () => void vi.advanceTimersByTime(150));
}

/** Types the subscription as free text and accepts it with Enter (the typed text is the first suggestion). */
async function typeScope(user: UserEvent, T: T, text = 'acme-prod'): Promise<void> {
  const input = await screen.findByLabelText(T('scr.report-wiz-import.scope.label'));
  await user.click(input);
  await user.type(input, `${text}{Enter}`);
}

/** Ticks every scoped type, types the subscription and starts the fetch ("Import from Wiz"): it asks nothing, the report is not touched until the second step. */
async function runBulk(url = PATH, lang: 'he' | 'en' = 'he') {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const ctx = mountScreen(url, lang, (ms) => vi.advanceTimersByTime(ms));
  const { user, T } = ctx;
  await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-import.types.all') }));
  await typeScope(user, T);
  await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') }));
  return { ...ctx, advance: stepTime };
}

/** Runs the fetch and waits for the result cards. */
async function bulkResults(url = PATH, lang: 'he' | 'en' = 'he') {
  const ctx = await runBulk(url, lang);
  await ctx.advance(9000);
  const results = await screen.findByTestId('bulk-results');
  return { ...ctx, results };
}

describe('wiz import: smoke per state in both languages', () => {
  const cases = (['he', 'en'] as const).flatMap((lang) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [lang, state] as const));
  it.each(cases)('%s / %s renders', async (lang, state) => {
    const { T } = mountScreen(`${PATH}?state=${state}`, lang);
    if (state === 'default' || state === 'readonly') expect(await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeInTheDocument();
    if (state === 'empty') expect(await screen.findByText(T('scr.report-wiz-import.bulk.results.emptyTitle'))).toBeInTheDocument();
    if (state === 'loading') expect(await screen.findByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
  });

  it.each(['bulk', 'by-id', 'query'])('?mode=%s shows only that mode', async (mode) => {
    mountScreen(`${PATH}?mode=${mode}`);
    await screen.findByRole('radiogroup');
    await waitFor(() => {
      const visible = [...document.querySelectorAll<HTMLElement>('[data-mode]')].filter((el) => !el.hidden).map((el) => el.dataset.mode);
      expect(visible).toEqual([mode]);
    });
  });
});

describe('wiz import: connection states', () => {
  it('rate limited (429): shows the countdown and disables starting', async () => {
    const { T } = mountScreen(`${PATH}?wiz=rate-limited`);
    expect(await screen.findByText(T('scr.report-wiz-import.conn.rate.title'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
  });

  it('not configured: explains that an admin sets the Wiz credentials, with no retry', async () => {
    const { T } = mountScreen(`${PATH}?wiz=not-configured`, 'en');
    expect(await screen.findByText(T('scr.report-wiz-import.conn.notConfigured.title'))).toBeInTheDocument();
    expect(screen.getByText(/WIZI_CLIENT_ID/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T('scr.report-wiz-import.conn.retry') })).toBeNull();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
  });

  it('unreachable: retry re-checks and restores the connection', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?wiz=unreachable`, 'he', (ms) => vi.advanceTimersByTime(ms));
    expect(await screen.findByText(T('scr.report-wiz-import.conn.down.title'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.conn.retry') }));
    await stepTime(1200);
    await waitFor(() => expect(screen.queryByText(T('scr.report-wiz-import.conn.down.title'))).toBeNull());
  });

  it('viewers cannot start an import', async () => {
    const { T } = mountScreen(`${PATH}?role=viewer`);
    expect(await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
  });
});

describe('wiz import: mode switching keeps state', () => {
  it('keeps the by-id input when switching to another mode and back', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`);
    const input = await screen.findByLabelText(T('scr.report-wiz-import.byId.label'));
    await user.type(input, 'abcd1234');
    await user.click(screen.getByRole('radio', { name: T('scr.report-wiz-import.mode.query') }));
    await user.click(screen.getByRole('radio', { name: T('scr.report-wiz-import.mode.byId') }));
    expect(screen.getByLabelText(T('scr.report-wiz-import.byId.label'))).toHaveValue('abcd1234');
  });
});

describe('wiz import: by id', () => {
  it('free text is allowed: the ID format is only a hint and the search still runs', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    const input = await screen.findByLabelText(T('scr.report-wiz-import.byId.label'));
    await user.type(input, 'not an id');
    expect(await screen.findByText(T('scr.report-wiz-import.byId.textHint'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.byId.fetch') }));
    expect(await screen.findByText(T('scr.report-wiz-import.byId.notFoundTitle'))).toBeInTheDocument();
  });

  it('states that nothing is filtered on this path (no rules, no built-in filter, no duplicate merge)', async () => {
    const { T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    expect(await screen.findByTestId('byid-no-exclusion')).toHaveTextContent(T('scr.report-wiz-import.byId.noFilterBody'));
  });

  it('a rule id gives a list of 5 per page with an import button on every row', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    const found = lookupWizId('bucket', null);
    if (found.kind !== 'found') throw new Error('fixture');
    expect(found.rows.length).toBeGreaterThan(5);
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), 'bucket{Enter}');
    const list = await screen.findByTestId('byid-results');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    for (const b of within(list).getAllByRole('button', { name: T('scr.report-wiz-import.byId.import') })) expect(b).toBeEnabled();
    await user.click(screen.getByRole('button', { name: T('kit.data.pagination.next') }));
    expect(within(await screen.findByTestId('byid-results')).getAllByRole('listitem').length).toBeLessThanOrEqual(5);
  });

  it('a rule id matches several findings of the same rule', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${WIZ_ID_EXAMPLES.rule}{Enter}`);
    const list = await screen.findByTestId('byid-results');
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(1);
  });

  it('a failed lookup shows the error state and a retry that works (?fetch=error)', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id&fetch=error`, 'en');
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${WIZ_ID_EXAMPLES.rule}{Enter}`);
    expect(await screen.findByTestId('byid-error')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('byid-error')).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('byid-results')).toBeInTheDocument();
  });

  it('importing from by-id skips the templates and the memory step', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${WIZ_ID_EXAMPLES.uuid}{Enter}`);
    const list = await screen.findByTestId('byid-results');
    await user.click(within(list).getAllByRole('button', { name: T('scr.report-wiz-import.byId.import') })[0] as HTMLElement);
    expect(await screen.findByTestId('enrich-card')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') })).toBeNull();
    expect(screen.queryByTestId('memory-panel')).toBeNull();
  });
});

describe('wiz import: prefill from a product', () => {
  it('?sub= preselects the subscription (a known id keeps its project, other text stays free text)', async () => {
    const { T } = mountScreen(`${PATH}?product=payments-platform&prefill=1&sub=sub-acme-prod`, 'en');
    expect(await screen.findByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('acme-prod');
    expect(screen.getByText(T('scr.report-wiz-import.scope.hintPicked'))).toBeInTheDocument();
  });

  it('an unknown ?sub= becomes a typed name with the unresolved warning', async () => {
    const { T } = mountScreen(`${PATH}?sub=some-other-subscription`, 'en');
    expect(await screen.findByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('some-other-subscription');
    expect(screen.getByTestId('scope-unresolved')).toBeInTheDocument();
  });
});

describe('wiz import: bulk', () => {
  it('nothing is selected by default and the subscription is required', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const start = await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') });
    expect(screen.getByTestId('bulk-selected-count')).toHaveTextContent('0');
    expect(start).toBeDisabled();
    expect(screen.getByText(T('scr.report-wiz-import.bulk.run.noTypes'))).toBeInTheDocument();
    // a type alone is not enough: the server answers 400 without a subscription
    await user.click(screen.getByRole('checkbox', { name: new RegExp(wizTypesFor('bulk')[0]?.label.en ?? '') }));
    expect(screen.getByTestId('bulk-selected-count')).toHaveTextContent('1');
    expect(start).toBeDisabled();
    expect(screen.getByTestId('bulk-needs-scope')).toHaveTextContent(T('scr.report-wiz-import.bulk.run.needScope'));
    await typeScope(user, T);
    expect(start).toBeEnabled();
  });

  it('"All" selects every bulk type, including the one Wiz cannot scope to a subscription, which stays labelled', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-import.types.all') }));
    expect(screen.getByTestId('bulk-selected-count')).toHaveTextContent(String(wizTypesFor('bulk').length));
    expect(screen.getByText(T('scr.report-wiz-import.cap.unscoped'))).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Software supply chain findings/ })).toBeChecked();
  });

  it('shows the built-in filter as an always-on row, even before a run', async () => {
    const { T } = mountScreen(PATH, 'en');
    const row = await screen.findByTestId('builtin-filter-row');
    expect(row).toHaveTextContent(T('scr.report-wiz-import.bulk.builtin.title'));
    expect(row).toHaveTextContent(T('scr.report-wiz-import.bulk.builtin.always'));
  });

  it('start fresh is asked at the SECOND step (import to the report), behind a second danger confirm; cancelling it imports nothing and keeps the report', async () => {
    const { user, T, results } = await bulkResults();
    const before = mockReportDoc.getState().findings.length;
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: /^ייבא ממצאים לדוח \(\d+\)$/ }));
    const dialog = await screen.findByRole('dialog', { name: /^לייבא \d+ ממצאים שנבחרו\?$/ });
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-wiz-import.bulk.mode.fresh')) }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueFresh') }));
    const alertDialog = await screen.findByRole('alertdialog');
    expect(within(alertDialog).getByText(T('scr.report-wiz-import.bulk.fresh.confirmTitle'))).toBeInTheDocument();
    await user.click(within(alertDialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByTestId('enrich-card')).toBeNull();
    expect(mockReportDoc.getState().findings.length).toBe(before);
  });

  it('the fetch ("Import from Wiz") starts straight away and asks nothing about the existing findings, with progress per type', async () => {
    const { advance } = await runBulk();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await advance(600);
    const running = await screen.findByTestId('bulk-running');
    expect(within(running).getAllByRole('progressbar').length).toBeGreaterThanOrEqual(wizTypesFor('bulk').length - 1);
  });

  it('after the run nothing is selected, the summary counts rule and built-in exclusions from the fixtures, and ignore exists only where the registry allows', async () => {
    const { user, T, results } = await bulkResults();
    expect(within(results).getByRole('button', { name: T('scr.report-wiz-import.results.importNone') })).toBeDisabled();
    // the counts are real: recompute them from the same rows
    const chosen = wizTypesFor('bulk').filter((x) => x.id !== 'softwareSupplyChainFindings');
    const rows = chosen.flatMap((x) => bulkRowsFor(x.id, { name: 'acme-prod', pick: null }));
    const counts = countExclusions(rows);
    const summary = screen.getByTestId('bulk-exclusion-summary');
    expect(summary).toHaveTextContent(T('scr.report-wiz-import.bulk.results.excluded', { count: counts.rule }));
    expect(summary).toHaveTextContent(T('scr.report-wiz-import.bulk.results.excludedBuiltin', { count: counts.builtin }));
    expect(counts.builtin).toBeGreaterThan(0);
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    for (const type of WIZ_QUERY_TYPES) {
      const panel = document.getElementById(`bulk-panel-${type.id}`);
      if (!panel) continue;
      const ignoreButtons = within(panel).queryAllByRole('button', { name: /התעלמות ב-Wiz מהממצא/ });
      if (!type.ignoreInWiz) expect(ignoreButtons, type.id).toHaveLength(0);
    }
    expect(wizTypesFor('ignoreInWiz').map((x) => x.id)).not.toContain('networkExposures');
    expect(wizTypesFor('ignoreInWiz').map((x) => x.id)).not.toContain('malwareFindings');
  });

  it('rows excluded by a rule or by the built-in filter are flagged and cannot be selected', async () => {
    const { user, T, results } = await bulkResults();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    const flagged = [...results.querySelectorAll<HTMLElement>('tr[data-excluded]')];
    expect(flagged.length).toBeGreaterThan(0);
    for (const tr of flagged) expect(within(tr).getByRole('checkbox')).toBeDisabled();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    const rowsChecked = [...results.querySelectorAll<HTMLElement>('tr[data-row-id]')].filter((tr) => within(tr).queryByRole('checkbox', { checked: true }));
    expect(rowsChecked.length).toBeGreaterThan(0);
    for (const tr of rowsChecked) expect(tr.getAttribute('data-excluded')).toBeNull();
  });

  it('importing asks "N selected" first; cancelling imports nothing', async () => {
    const { user, T, results } = await bulkResults('/mock/report/wiz-import', 'en');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: /^Import findings to the report \(\d+\)$/ }));
    const confirmDialog = await screen.findByRole('dialog', { name: /^Import the \d+ selected findings\?$/ });
    // the keep / erase question is part of this step
    expect(within(confirmDialog).getByRole('radio', { name: new RegExp(T('scr.report-wiz-import.bulk.mode.keep')) })).toBeChecked();
    await user.click(within(confirmDialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /selected findings/ })).toBeNull());
    expect(screen.queryByTestId('enrich-card')).toBeNull();
  });

  it('a partial run names the failed types, retries only those and the banner goes away', async () => {
    const { user, T, results, advance } = await bulkResults(`${PATH}?bulk=partial`, 'en');
    const banner = within(results).getByTestId('bulk-failed-types');
    expect(banner.textContent).toMatch(/Vulnerability findings/);
    await user.click(within(results).getByRole('button', { name: /^Retry the \d+ failed types?$/ }));
    await advance(3000);
    await waitFor(() => expect(screen.queryByTestId('bulk-failed-types')).toBeNull());
    expect(T('scr.report-wiz-import.bulk.failed.body')).toMatch(/guard/);
  });

  it('after a partial run the memory step says it did not mark entries stale', async () => {
    const { user, T, results, advance } = await bulkResults(`${PATH}?bulk=partial`, 'en');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: /^Import findings to the report \(\d+\)$/ }));
    await user.click(within(await screen.findByRole('dialog', { name: /^Import the \d+ selected findings\?$/ })).getByRole('button', { name: /^Import findings to the report \(\d+\)$/ }));
    const offer = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') }).catch(() => null);
    if (offer) await user.click(within(offer).getByRole('button', { name: /^Import with \d+ templates?$|^Import without templates$/ }));
    await advance(500);
    expect(await screen.findByTestId('memory-stale-guard')).toBeInTheDocument();
  });

  it('import selected runs the pipeline: the memory summary at once, and AI enrichment only when the user starts it', async () => {
    const { user, T, results, advance } = await bulkResults('/mock/report/wiz-import', 'en');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: /^Import findings to the report \(\d+\)$/ }));
    await user.click(within(await screen.findByRole('dialog', { name: /^Import the \d+ selected findings\?$/ })).getByRole('button', { name: /^Import findings to the report \(\d+\)$/ }));
    // a smart-template offer may come first
    const offer = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') }).catch(() => null);
    if (offer) await user.click(within(offer).getByRole('button', { name: /^Import with \d+ templates?$|^Import without templates$/ }));
    const card = await screen.findByTestId('enrich-card');
    expect(await screen.findByTestId('memory-panel')).toBeInTheDocument();
    // opt-in: the consent copy names Gemini and nothing runs yet
    expect(within(card).getByTestId('enrich-consent')).toHaveTextContent(/Gemini/);
    expect(within(card).queryByRole('progressbar')).toBeNull();
    await advance(2000);
    expect(within(card).queryByRole('progressbar')).toBeNull();
    await user.click(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') }));
    expect(within(card).getByRole('progressbar')).toBeInTheDocument();
    await advance(4000);
    expect(within(card).getByText(/Enriched \d+ findings/)).toBeInTheDocument();
  });

  it('enrichment is disabled with a reason when AI is off', async () => {
    useAiSettings.setState({ aiEnabled: false });
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${WIZ_ID_EXAMPLES.uuid}{Enter}`);
    await user.click(within(await screen.findByTestId('byid-results')).getAllByRole('button', { name: T('scr.report-wiz-import.byId.import') })[0] as HTMLElement);
    const card = await screen.findByTestId('enrich-card');
    expect(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') })).toBeDisabled();
    expect(within(card).getByTestId('enrich-consent')).toHaveTextContent(T('scr.report-wiz-import.enrich.off'));
  });
});

describe('wiz import: filtered query', () => {
  it('CSPM filters by "Result" (default FAIL); the other types by status', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await screen.findByRole('group', { name: T('scr.report-wiz-import.query.status') });
    await user.click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.type') }));
    await user.click(await screen.findByRole('option', { name: /Configuration findings/ }));
    const group = await screen.findByRole('group', { name: T('scr.report-wiz-import.query.result') });
    expect(within(group).getByRole('button', { name: T('scr.report-wiz-import.result.FAIL') })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: T('scr.report-wiz-import.result.PASS') })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('group', { name: T('scr.report-wiz-import.query.status') })).toBeNull();
  });

  it('software supply chain has no severity or status filter: the reason is shown instead of chips', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await user.click(await screen.findByRole('combobox', { name: T('scr.report-wiz-import.query.type') }));
    await user.click(await screen.findByRole('option', { name: /Software supply chain findings/ }));
    expect(await screen.findByTestId('query-no-filter')).toHaveTextContent(/400/);
    expect(screen.queryByRole('group', { name: T('scr.report-wiz-import.query.severity') })).toBeNull();
  });

  it('every result is held in the browser ("show more" reveals the rest, never a request); rules and the built-in filter FLAG their rows instead of hiding them (D2, D6)', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-import.query.fetch') }));
    const summary = await screen.findByTestId('query-exclusion-summary', undefined, { timeout: 4000 });
    expect(summary).toHaveTextContent(/Flagged by your filter rules \(will not be imported\): \d+/);
    expect(screen.queryByRole('button', { name: /Load \d+ more/ })).toBeNull();
    const rowsNow = () => document.querySelectorAll<HTMLElement>('[data-mode="query"] tr[data-row-id]');
    const firstPage = rowsNow().length;
    expect(firstPage).toBeGreaterThan(0);
    // reveal everything (client side), then check the flags
    for (let i = 0; i < 20; i += 1) {
      const more = screen.queryByRole('button', { name: /^Show \d+ more/ });
      if (!more) break;
      await user.click(more);
    }
    const flaggedByRule = [...rowsNow()].filter((tr) => tr.getAttribute('data-excluded') === 'rule');
    expect(summary.textContent).toContain(`filter rules (will not be imported): ${flaggedByRule.length}.`);
    expect(flaggedByRule.length).toBeGreaterThan(0);
    for (const tr of document.querySelectorAll<HTMLElement>('[data-mode="query"] tr[data-excluded]')) expect(within(tr).getByRole('checkbox')).toBeDisabled();
  });

  it('a failed query shows the error state with a retry (?fetch=error)', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query&fetch=error`, 'en');
    await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-import.query.fetch') }));
    const error = await screen.findByTestId('query-error', undefined, { timeout: 4000 });
    await user.click(within(error).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('query-exclusion-summary', undefined, { timeout: 4000 })).toBeInTheDocument();
  });

  it('presets are saved in the legacy shape (cspm_wizi_presets) with scope and limit', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await typeScope(user, T, 'acme-data');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent') }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'My query');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.query.preset.save') }));
    await waitFor(() => expect(localStorage.getItem(WIZ_PRESETS_KEY)).not.toBeNull());
    const saved = JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]') as Array<Record<string, unknown>>;
    const mine = saved.find((p) => p.name === 'My query');
    expect(mine).toMatchObject({ queryType: 'issues', subscription: 'acme-data', severity: ['CRITICAL', 'HIGH'], status: ['OPEN', 'IN_PROGRESS'], limit: '10', project: '', projectId: '' });
  });

  it('loading a preset restores the type, the filters, the subscription and the limit', async () => {
    localStorage.setItem(
      WIZ_PRESETS_KEY,
      JSON.stringify([{ name: 'Legacy', queryType: 'configurationFindings', project: '', projectId: '', subscription: 'acme-data', severity: ['LOW'], status: ['PASS'], limit: '200' }]),
    );
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await user.click(await screen.findByRole('combobox', { name: T('scr.report-wiz-import.query.preset.label') }));
    await user.click(await screen.findByRole('option', { name: /Legacy/ }));
    const group = await screen.findByRole('group', { name: T('scr.report-wiz-import.query.result') });
    expect(within(group).getByRole('button', { name: T('scr.report-wiz-import.result.PASS') })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('acme-data');
    expect(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.limit') })).toHaveTextContent('200');
  });

  it('an unresolved free-text subscription warns that results may be unfiltered', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=query`, 'en');
    await typeScope(user, T, 'no-such-subscription');
    expect(await screen.findByTestId('scope-unresolved')).toHaveTextContent(/may be unfiltered/);
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.query.fetch') }));
    await screen.findByTestId('query-exclusion-summary', undefined, { timeout: 4000 });
    expect(screen.getAllByText(/may be unfiltered/).length).toBeGreaterThan(1);
  });
});

describe('wiz import: ignore in Wiz', () => {
  it('asks for an optional reason; cancelling aborts and nothing is ignored', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`, 'en');
    await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${WIZ_ID_EXAMPLES.uuid}{Enter}`);
    const list = await screen.findByTestId('byid-results');
    await user.click(within(list).getAllByRole('button', { name: /Ignore the finding/ })[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(T('scr.report-wiz-import.ignore.reasonLabel'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(list).queryByText(T('scr.report-wiz-import.rows.ignored'))).toBeNull();
  });
});
