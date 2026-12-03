import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ExcludeRuleRaw, ExcludeRulesResponse } from '../../api/types';
import type { MockRoute, RecordedCall } from '../../test/fetchMock';
import { fixtureBody, meAs } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from '../products/_parts/live-test-utils';

/*
 * FILTER RULES in LIVE mode (route /governance/filter-rules). The list is the RECORDED answer of GET /api/wizi/exclude-rules (8 synthetic rows:
 * title x3 [one inactive regex], category, title_path, title_resource, title_namespace [regex], the legacy `path`); write answers are hand-typed from
 * the route code (`{rule}` 201 / 200, `{deleted}`, 409 `{error, rule}`, 400 `{error}`).
 */
installLiveEnv();

const PATH = '/governance/filter-rules';
const URL_LIST = '/api/wizi/exclude-rules';
const recorded = () => fixtureBody<ExcludeRulesResponse>('exclude-rules');
const rule = (id: number): ExcludeRuleRaw => recorded().rules.find((r) => r.id === id)!;
const LIST: MockRoute = { url: URL_LIST, body: recorded() };
const live = (extra: readonly MockRoute[] = [], path = PATH) => setupLive(path, [...extra, LIST]);

const table = () => screen.findByRole('table', { name: T('scr.gov-filter-rules.caption') });
const rowOf = (id: number) => document.querySelector(`[data-row-id="${id}"]`) as HTMLElement;
const rowCount = () => document.querySelectorAll('tbody tr[data-row-id]').length;
const switchOf = (id: number) => within(rowOf(id)).getByRole('switch');
const SAFE_REGEX_BODY = { error: 'ביטוי רגולרי לא תקין או לא בטוח', code: 'regex_unsafe' }; // the server's sentence (Hebrew, never displayed) + its machine code
const withRule = (id: number, patch: Partial<ExcludeRuleRaw>): ExcludeRuleRaw => ({ ...rule(id), ...patch });

describe('filter rules in live mode: reads GET /api/wizi/exclude-rules', () => {
  it('lists the recorded rules (not the mock fixtures), pair rules as two patterns, the legacy path type; no demo chip', async () => {
    const { api } = live();
    await table();
    expect(rowCount()).toBe(8);
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(screen.getByText(T('scr.gov-filter-rules.meta.active', { active: '6', total: '8' }))).toBeInTheDocument();
    const pair = rowOf(4);
    expect(within(pair).getByText('Example title')).toBeInTheDocument();
    expect(within(pair).getByText('example/')).toBeInTheDocument();
    expect(within(rowOf(7)).getByText(T('scr.gov-filter-rules.type.path'))).toBeInTheDocument();
    expect(screen.queryByText('Default network exists')).toBeNull(); // a mock fixture
    expect(api.callsTo('GET', URL_LIST)).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('loading -> skeleton, then the table', async () => {
    live([{ url: URL_LIST, body: recorded(), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('no rules at all: the empty state (with the create button for an editor)', async () => {
    live([{ url: URL_LIST, body: { rules: [] } }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByText(T('scr.gov-filter-rules.empty.title'))).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: T('scr.gov-filter-rules.new') }).length).toBeGreaterThan(0);
  });

  it('error -> the banner of the error kind (never the server text), Retry recovers', async () => {
    const { api, user } = live([{ url: URL_LIST, status: 500, body: { error: 'boom' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend(LIST);
    await user.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('403 on read: the forbidden message, and the session is re-read', async () => {
    const { api } = live([{ url: URL_LIST, status: 403, body: { error: 'Forbidden' }, delayMs: 100 }]);
    expect(within(await screen.findByTestId('state-error')).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThanOrEqual(2));
  });

  it('?state= / ?role= / ?open= of the review phase are ignored in live mode', async () => {
    live([], `${PATH}?state=error&role=viewer&open=new`);
    await table();
    expect(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a pair rule whose stored text is not {title, <second>} JSON is shown as malformed, counted as needing attention, and still editable / deletable', async () => {
    const bad = { ...rule(4), pattern: 'not json at all' };
    const { user } = live([{ url: URL_LIST, body: { rules: [...recorded().rules.filter((r) => r.id !== 4), bad] } }]);
    await table();
    const row = rowOf(4);
    expect(within(row).getByTestId('rule-malformed')).toHaveTextContent(T('scr.gov-filter-rules.live.malformed'));
    expect(within(row).getByText('not json at all')).toBeInTheDocument();
    expect(screen.getByText(T('scr.gov-filter-rules.meta.attention', { count: '1' }))).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: T('scr.gov-filter-rules.editLabel', { pattern: 'not json at all' }) }));
    expect(await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.editTitle') })).toBeInTheDocument();
  });
});

describe('roles', () => {
  it('viewer: read-only (no new rule, no selection, disabled switches, no edit / delete) and a note', async () => {
    live([meAs('viewer')]);
    await table();
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.gov-filter-rules.new') })).toBeNull());
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    for (const sw of screen.getAllByRole('switch')) expect(sw).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Edit the rule/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete the rule/ })).toBeNull();
    expect(screen.getByText(T('scr.ga.readonly.note'))).toBeInTheDocument();
  });

  for (const role of ['editor', 'admin'] as const) {
    it(`${role} can create, edit, toggle and delete`, async () => {
      live([meAs(role)]);
      await table();
      expect(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') })).toBeInTheDocument();
      expect(within(rowOf(1)).getByRole('button', { name: /^Edit the rule/ })).toBeInTheDocument();
      expect(switchOf(1)).toBeEnabled();
    });
  }
});

describe('create / edit through the drawer', () => {
  it('create: POST with the trimmed fields, the list is re-read, a toast, the drawer closes; no preview over demo findings', async () => {
    const created = { id: 20, field: 'title', operator: 'contains', pattern: 'brand new', active: true, created_at: '2026-12-02T10:00:00' } satisfies ExcludeRuleRaw;
    const after = { rules: [...recorded().rules, created] };
    const { api, user } = live([{ method: 'POST', url: URL_LIST, status: 201, body: { rule: created } }, { url: URL_LIST, body: recorded(), times: 1 }, { url: URL_LIST, body: after }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    expect(within(dialog).queryByText(T('scr.gov-filter-rules.preview.title'))).toBeNull();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: '  brand new ' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.created'))).toBeInTheDocument();
    expect(api.callsTo('POST', URL_LIST)[0]!.body).toEqual({ field: 'title', operator: 'contains', pattern: 'brand new', active: true });
    await waitFor(() => expect(rowCount()).toBe(9));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') })).toBeNull());
  });

  it('edit of a pair rule: both patterns prefilled, PUT carries every field (the pair as ONE JSON text)', async () => {
    const { api, user } = live([{ method: 'PUT', url: `${URL_LIST}/4`, body: { rule: rule(4) } }]);
    await table();
    await user.click(within(rowOf(4)).getByRole('button', { name: /^Edit the rule/ }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.editTitle') });
    expect(within(dialog).getByRole('textbox', { name: /Title pattern/ })).toHaveValue('Example title');
    expect(within(dialog).getByRole('textbox', { name: /Path pattern/ })).toHaveValue('example/');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Path pattern/ }), { target: { value: 'docs/' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.ga.save') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.updated'))).toBeInTheDocument();
    expect(api.callsTo('PUT', `${URL_LIST}/4`)[0]!.body).toEqual({ field: 'title_path', operator: 'startsWith', pattern: '{"title":"Example title","path":"docs/"}', active: true });
  });

  it('400 from the server: the message of the code sits under the pattern field (server validator is authoritative), the drawer stays open', async () => {
    const { user } = live([{ method: 'POST', url: URL_LIST, status: 400, body: SAFE_REGEX_BODY }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    await user.click(within(dialog).getByRole('radio', { name: 'Regex' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'abc' } }); // fine for the client pre-check
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await within(dialog).findByText(T('scr.api.err.code.regex_unsafe'))).toBeInTheDocument();
    expect(within(dialog).queryByText(SAFE_REGEX_BODY.error)).toBeNull();
    // typing clears the server's verdict
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'abcd' } });
    await waitFor(() => expect(within(dialog).queryByText(T('scr.api.err.code.regex_unsafe'))).toBeNull());
  });

  it('400 on a PAIR rule: the server cannot say which pattern is wrong, so both fields show it', async () => {
    const { user } = live([{ method: 'POST', url: URL_LIST, status: 400, body: SAFE_REGEX_BODY }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    await user.click(within(dialog).getByRole('combobox', { name: /Field type/ }));
    await user.click(await screen.findByRole('option', { name: T('scr.gov-filter-rules.type.title+path') }));
    await user.click(within(dialog).getByRole('radio', { name: 'Regex' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'abc' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Path pattern/ }), { target: { value: 'def' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    await waitFor(() => expect(within(dialog).getAllByText(T('scr.api.err.code.regex_unsafe'))).toHaveLength(2));
  });

  it('409 with a DISABLED identical rule: the banner offers "enable the existing rule", which PUTs {active: true}, closes the drawer and confirms', async () => {
    const { api, user } = live([
      { method: 'POST', url: URL_LIST, status: 409, body: { error: 'duplicate', rule: rule(2) } },
      { method: 'PUT', url: `${URL_LIST}/2`, body: { rule: withRule(2, { active: true }) } },
    ]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    await user.click(within(dialog).getByRole('radio', { name: 'Contains' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'Example Fragment' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await within(dialog).findByText(T('scr.gov-filter-rules.dup.title'))).toBeInTheDocument();
    expect(within(dialog).getByText(T('scr.gov-filter-rules.dup.disabledBody'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.dup.enable') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.enabledExisting'))).toBeInTheDocument();
    expect(api.callsTo('PUT', `${URL_LIST}/2`)[0]!.body).toEqual({ active: true });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') })).toBeNull());
  });

  it('409 with an ACTIVE identical rule: a warning only, no enable action', async () => {
    const { user } = live([{ method: 'POST', url: URL_LIST, status: 409, body: { error: 'duplicate', rule: rule(1) } }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'whatever' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await within(dialog).findByText(T('scr.gov-filter-rules.dup.activeBody'))).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: T('scr.gov-filter-rules.dup.enable') })).toBeNull();
  });

  it('403 on a write: the forbidden toast, and after /api/me answers viewer the controls (and the open drawer) are gone', async () => {
    const { api, user } = live([meAs('editor'), { method: 'POST', url: URL_LIST, status: 403, body: { error: 'Forbidden' } }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'x' } });
    api.prepend(meAs('viewer')); // the user was demoted meanwhile
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.gov-filter-rules.new') })).toBeNull());
    expect(screen.queryByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') })).toBeNull();
  });

  it('429 on save: the rate-limit message as a toast, the drawer stays open with the text intact', async () => {
    const { user } = live([{ method: 'POST', url: URL_LIST, status: 429, body: { error: 'rate' } }]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.gov-filter-rules.new') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.gov-filter-rules.drawer.newTitle') });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'keep me' } });
    await user.click(within(dialog).getByRole('button', { name: T('scr.gov-filter-rules.drawer.create') }));
    expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: /Title pattern/ })).toHaveValue('keep me');
  });
});

describe('toggle, delete and bulk', () => {
  it('toggle flips the switch at once (optimistic), PUTs only {active}, then confirms', async () => {
    const { api, user } = live([{ method: 'PUT', url: `${URL_LIST}/2`, delayMs: 150, body: { rule: withRule(2, { active: true }) } }]);
    await table();
    expect(switchOf(2)).not.toBeChecked();
    await user.click(switchOf(2));
    expect(switchOf(2)).toBeChecked(); // before the server answered
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.enabled', { count: '1' }))).toBeInTheDocument();
    expect(api.callsTo('PUT', `${URL_LIST}/2`)[0]!.body).toEqual({ active: true });
  });

  it('an unsafe regex rule cannot be switched on: the server answers 400, the switch rolls back and the refusal is explained', async () => {
    const { user } = live([{ method: 'PUT', url: `${URL_LIST}/8`, status: 400, delayMs: 100, body: SAFE_REGEX_BODY }]);
    await table();
    expect(switchOf(8)).not.toBeChecked();
    await user.click(switchOf(8));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.refused', { count: '1' }))).toBeInTheDocument();
    await waitFor(() => expect(switchOf(8)).not.toBeChecked());
  });

  it('delete asks for a danger confirm; cancel sends nothing, confirm DELETEs and re-reads', async () => {
    const after = { rules: recorded().rules.filter((r) => r.id !== 2) };
    const { api, user } = live([{ method: 'DELETE', url: `${URL_LIST}/2`, body: { deleted: 2 } }, { url: URL_LIST, body: recorded(), times: 1 }, { url: URL_LIST, body: after }]);
    await table();
    const del = () => within(rowOf(2)).getByRole('button', { name: /^Delete the rule/ });
    await user.click(del());
    await user.click(within(await screen.findByRole('alertdialog', { name: T('scr.gov-filter-rules.delete.title') })).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.callsTo('DELETE', `${URL_LIST}/2`)).toHaveLength(0);
    await user.click(del());
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.ga.delete') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.deleted'))).toBeInTheDocument();
    await waitFor(() => expect(rowCount()).toBe(7));
  });

  it('delete of a rule that is already gone (404): the error toast and the list is re-read', async () => {
    const { api, user } = live([{ method: 'DELETE', url: `${URL_LIST}/2`, status: 404, body: { error: 'Rule not found' } }]);
    await table();
    await user.click(within(rowOf(2)).getByRole('button', { name: /^Delete the rule/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.ga.delete') }));
    expect(await screen.findByText(T('scr.api.err.notFound'))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', URL_LIST).length).toBeGreaterThanOrEqual(2));
  });

  const select = async (user: ReturnType<typeof setupLive>['user'], ids: number[]) => {
    for (const id of ids) await user.click(within(rowOf(id)).getByRole('checkbox'));
  };
  const bar = () => screen.getByRole('region', { name: T('scr.gov-filter-rules.bulk.label') });

  it('bulk disable: one PUT per rule (single requests, not a batch), a summary toast, the selection clears', async () => {
    const { api, user } = live([
      { method: 'PUT', url: `${URL_LIST}/1`, body: { rule: withRule(1, { active: false }) } },
      { method: 'PUT', url: `${URL_LIST}/3`, body: { rule: withRule(3, { active: false }) } },
    ]);
    await table();
    await select(user, [1, 3]);
    await user.click(within(bar()).getByRole('button', { name: T('scr.gov-filter-rules.bulk.disable') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.disabled', { count: '2' }))).toBeInTheDocument();
    expect(api.callsTo('PUT', `${URL_LIST}/1`)[0]!.body).toEqual({ active: false });
    expect(api.callsTo('PUT', `${URL_LIST}/3`)[0]!.body).toEqual({ active: false });
    await waitFor(() => expect(screen.queryByRole('region', { name: T('scr.gov-filter-rules.bulk.label') })).toBeNull());
  });

  it('bulk skips the rules already in the wanted state (no request wasted on the shared rate limit)', async () => {
    const { api, user } = live([{ method: 'PUT', url: `${URL_LIST}/2`, body: { rule: withRule(2, { active: true }) } }]);
    await table();
    await select(user, [1, 2]); // 1 is already active
    await user.click(within(bar()).getByRole('button', { name: T('scr.gov-filter-rules.bulk.enable') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.toast.enabled', { count: '1' }))).toBeInTheDocument();
    expect(api.callsTo('PUT', `${URL_LIST}/1`)).toHaveLength(0);
  });

  it('bulk with a partial failure: the accepted rule is enabled, the refused one is named in a toast and stays selected', async () => {
    const { user } = live([
      { method: 'PUT', url: `${URL_LIST}/8`, status: 400, body: SAFE_REGEX_BODY },
      { method: 'PUT', url: `${URL_LIST}/2`, body: { rule: withRule(2, { active: true }) } },
    ]);
    await table();
    await select(user, [8, 2]);
    await user.click(within(bar()).getByRole('button', { name: T('scr.gov-filter-rules.bulk.enable') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.live.bulk.failed', { count: '1' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.gov-filter-rules.toast.enabled', { count: '1' }))).toBeInTheDocument();
    await waitFor(() => expect(within(bar()).getByText(T('scr.gov-filter-rules.bulk.selected', { count: '1' }))).toBeInTheDocument());
    expect(within(rowOf(8)).getByRole('checkbox')).toBeChecked();
  });

  it('a 429 in the middle of a bulk run STOPS it: no further request, what was reached is reported, the rest stays selected', async () => {
    const calls: number[] = [];
    const ok = (id: number) => (req: RecordedCall) => (calls.push(id), req, { rule: withRule(id, { active: false }) });
    const { api, user } = live([
      { method: 'PUT', url: `${URL_LIST}/1`, body: ok(1) },
      { method: 'PUT', url: `${URL_LIST}/3`, status: 429, body: { error: 'rate' } },
      { method: 'PUT', url: `${URL_LIST}/4`, body: ok(4) },
    ]);
    await table();
    await select(user, [1, 3, 4]);
    await user.click(within(bar()).getByRole('button', { name: T('scr.gov-filter-rules.bulk.disable') }));
    expect(await screen.findByText(T('scr.gov-filter-rules.live.bulk.stopped', { done: '1', total: '3' }))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(T('scr.gov-filter-rules.live.bulk.stoppedHint')))).toBeInTheDocument();
    expect(calls).toEqual([1]); // rule 4 was never requested
    expect(api.callsTo('PUT', `${URL_LIST}/4`)).toHaveLength(0);
    await waitFor(() => expect(within(bar()).getByText(T('scr.gov-filter-rules.bulk.selected', { count: '2' }))).toBeInTheDocument());
    expect(within(rowOf(3)).getByRole('checkbox')).toBeChecked();
    expect(within(rowOf(4)).getByRole('checkbox')).toBeChecked();
    expect(within(rowOf(1)).getByRole('checkbox')).not.toBeChecked();
  });
});
