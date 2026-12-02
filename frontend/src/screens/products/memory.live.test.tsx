import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { MemoryResponse } from '../../api/types';
import { MEMORY_LIMITS } from '../../lib/memoryKinds';
import { fixtureBody, meAs } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The Memory tab in LIVE mode: GET /api/products/product-c/memory is the RECORDED answer (3 entries: two `deleted` of sub-006,
 * one `excepted` of sub-009; no rule keys). DELETE / POST bodies are not recorded: the answers below are hand-typed from the route
 * code (`{ok: true}` and `{ok: true, key}`), marked "hand-typed".
 */
installLiveEnv();

const PATH = '/products/product-c/memory';
const URL_MEMORY = '/api/products/product-c/memory';
const URL_ENTRY = '/api/products/product-c/memory/entry';
const recorded = () => fixtureBody<MemoryResponse>('memory');
const KEYS = Object.keys(recorded().entries);
const without = (...gone: string[]): MemoryResponse => ({ ...recorded(), entries: Object.fromEntries(Object.entries(recorded().entries).filter(([k]) => !gone.includes(k))) });
/** The memory answer is the recorded one unless a test puts its own route first. */
const live = (extra: Parameters<typeof setupLive>[1] = []) => setupLive(PATH, [...extra, { url: URL_MEMORY, body: recorded() }]);
const rows = () => screen.getAllByTestId(/^memory-row-/);
const ready = () => screen.findByTestId(`memory-row-${KEYS[0]}`);
const menu = (key: string) => within(screen.getByTestId(`memory-row-${key}`)).getByRole('button', { name: /Actions for/ });

afterEach(() => {
  (MEMORY_LIMITS as { maxEntriesPerProduct: number }).maxEntriesPerProduct = 2000;
});

describe('memory tab in live mode: reads GET /api/products/<id>/memory', () => {
  it('lists the recorded entries with the four backend kinds only (no status / last seen / created by), no demo chip, no stale panel', async () => {
    const { api } = live();
    await ready();
    expect(rows()).toHaveLength(3);
    // two `deleted` (dropped) and one `excepted` (exclude)
    expect(within(screen.getByTestId(`memory-row-${KEYS[0]}`)).getByText(T('scr.product-memory.kind.dropped'))).toBeInTheDocument();
    expect(within(screen.getByTestId('memory-row-sub-009::example finding 003')).getByText(T('scr.product-memory.source.excepted'))).toBeInTheDocument();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /status|last seen|created by/i })).toBeNull();
    expect(api.callsTo('GET', URL_MEMORY)).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('the kind chips count the stored sources', async () => {
    live();
    await ready();
    const chips = screen.getByRole('group', { name: T('scr.product-memory.filter.kindChips') });
    expect(within(chips).getByRole('button', { name: new RegExp('^' + T('scr.product-memory.kind.dropped')) })).toHaveTextContent('2');
    expect(within(chips).getByRole('button', { name: new RegExp('^' + T('scr.product-memory.kind.exclude')) })).toHaveTextContent('1');
  });

  it('loading -> skeleton, then the table', async () => {
    live([{ url: URL_MEMORY, body: recorded(), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await ready()).toBeInTheDocument();
  });

  it('empty memory: the empty state with the carry-forward explanation', async () => {
    live([{ url: URL_MEMORY, body: { version: 1, entries: {} } }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByText(T('scr.product-memory.empty.title'))).toBeInTheDocument();
  });

  it('error -> the banner of the error kind, Retry recovers', async () => {
    const { api } = live([{ url: URL_MEMORY, status: 500, body: { error: 'boom' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: URL_MEMORY, body: recorded() });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await ready()).toBeInTheDocument();
  });

  it('a 403 on read is the forbidden message', async () => {
    live([{ url: URL_MEMORY, status: 403, body: { error: 'Forbidden' }, delayMs: 150 }]);
    expect(within(await screen.findByTestId('state-error')).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });

  it('viewer: read-only (no selection column, no edit or remove)', async () => {
    const { user } = live([meAs('viewer')]);
    await ready();
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: T('common.selectAll') })).toBeNull());
    await user.click(menu(KEYS[0]!));
    expect(screen.queryByRole('menuitem', { name: T('scr.product-memory.action.remove') })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: T('scr.product-memory.action.edit') })).toBeNull();
  });
});

describe('removing entries (DELETE .../memory/entry, one request each)', () => {
  it('confirm says "up to N" and that the finding reappears; DELETE carries subscription + title only (no clear_siblings); list refetched; toast with the real number', async () => {
    const { api, user } = live([meAs('editor'), { method: 'DELETE', url: URL_ENTRY, body: { ok: true } }, { url: URL_MEMORY, body: recorded(), times: 1 }, { url: URL_MEMORY, body: without(KEYS[0]!) }]);
    await ready();
    await user.click(menu(KEYS[0]!));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.remove') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-memory.removeMany.reach', { count: '1', max: '1' }))).toBeInTheDocument();
    expect(dialog.textContent ?? '').not.toMatch(/exactly/i);
    expect(api.callsTo('DELETE', URL_ENTRY)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-memory.removeMany.confirm_one') }));
    await waitFor(() => expect(api.callsTo('DELETE', URL_ENTRY)).toHaveLength(1));
    expect(api.callsTo('DELETE', URL_ENTRY)[0]!.body).toEqual({ subscription: 'sub-006', title: 'example finding 005' });
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(await screen.findByText('1 entry removed')).toBeInTheDocument();
  });

  it('an entry with a rule key sends it, and the confirm bounds the sweep of same-rule / same-source entries ("up to 2")', async () => {
    // hand-typed: two `excepted` entries of the same rule in the same subscription (an older title of the rule)
    const base = Object.values(recorded().entries).find((e) => e.source === 'excepted')!;
    const keyed: MemoryResponse = {
      version: 1,
      entries: {
        'sub-009::new title': { ...base, title: 'new title', rule_key: 'cspm|rule-1' },
        'sub-009::old title': { ...base, title: 'old title', rule_key: 'cspm|rule-1' },
      },
    };
    const after: MemoryResponse = { version: 1, entries: {} };
    const { api, user } = live([meAs('editor'), { method: 'DELETE', url: URL_ENTRY, body: { ok: true } }, { url: URL_MEMORY, body: keyed, times: 1 }, { url: URL_MEMORY, body: after }]);
    await screen.findByTestId('memory-row-sub-009::new title');
    await user.click(menu('sub-009::new title'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.remove') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.product-memory.removeMany.reach', { count: '1', max: '2' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-memory.removeMany.confirm_one') }));
    await waitFor(() => expect(api.callsTo('DELETE', URL_ENTRY)).toHaveLength(1));
    expect(api.callsTo('DELETE', URL_ENTRY)[0]!.body).toEqual({ subscription: 'sub-009', title: 'new title', rule_key: 'cspm|rule-1' });
    expect(await screen.findByText('2 entries removed')).toBeInTheDocument(); // the server's sweep, measured from the refetched list
  });

  it('bulk removal is one DELETE per entry, sequential', async () => {
    const { api, user } = live([meAs('editor'), { method: 'DELETE', url: URL_ENTRY, body: { ok: true } }, { url: URL_MEMORY, body: recorded(), times: 1 }, { url: URL_MEMORY, body: { version: 1, entries: {} } }]);
    await ready();
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    await user.click(await screen.findByRole('button', { name: /Remove/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: /Remove/ }));
    await waitFor(() => expect(api.callsTo('DELETE', URL_ENTRY)).toHaveLength(3));
    expect(await screen.findByText('3 entries removed')).toBeInTheDocument();
  });

  it('a 429 in the middle of a bulk removal stops, says how many went, and shows the rate-limit message', async () => {
    const { api, user } = live([
      meAs('editor'),
      { method: 'DELETE', url: URL_ENTRY, body: { ok: true }, times: 1 },
      { method: 'DELETE', url: URL_ENTRY, status: 429, body: { error: 'Rate limit exceeded' } },
      { url: URL_MEMORY, body: recorded(), times: 1 },
      { url: URL_MEMORY, body: without(KEYS[0]!) },
    ]);
    await ready();
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    await user.click(await screen.findByRole('button', { name: /Remove/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Remove/ }));
    expect(await screen.findByText(new RegExp(T('scr.api.err.rateLimit')))).toBeInTheDocument();
    expect(api.callsTo('DELETE', URL_ENTRY)).toHaveLength(2); // stopped at the 429
    await waitFor(() => expect(rows()).toHaveLength(2)); // and the list is the server's truth again
  });

  it('a 403 on remove is the forbidden message', async () => {
    const { user } = live([meAs('editor'), { method: 'DELETE', url: URL_ENTRY, status: 403, body: { error: 'Forbidden' } }]);
    await ready();
    await user.click(menu(KEYS[0]!));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.remove') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.product-memory.removeMany.confirm_one') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });
});

describe('editing a reason (POST .../memory/entry) and the 2000-entry cap', () => {
  const edit = async (user: ReturnType<typeof userEvent.setup>, key: string, text: string) => {
    await user.click(menu(key));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.product-memory.action.edit') }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox');
    await user.clear(field);
    await user.type(field, text);
    await user.click(within(dialog).getByRole('button', { name: T('common.save') }));
  };

  it('upserts with the entry\'s own source and subscription and the new reason', async () => {
    const { api, user } = live([meAs('editor'), { method: 'POST', url: URL_ENTRY, body: { ok: true, key: 'sub-009::example finding 003' } }]);
    await ready();
    await edit(user, 'sub-009::example finding 003', 'accepted until Q3');
    await waitFor(() => expect(api.callsTo('POST', URL_ENTRY)).toHaveLength(1));
    expect(api.callsTo('POST', URL_ENTRY)[0]!.body).toEqual({ subscription: 'sub-009', title: 'example finding 003', reason: 'accepted until Q3', source: 'excepted' });
    expect(await screen.findByText(T('scr.product-memory.toast.edited'))).toBeInTheDocument();
  });

  it('at the cap the server answers 429 even for an edit: the message is the cap copy, not "wait a minute"', async () => {
    (MEMORY_LIMITS as { maxEntriesPerProduct: number }).maxEntriesPerProduct = 3; // the recorded list has 3 entries
    const { user } = live([meAs('editor'), { method: 'POST', url: URL_ENTRY, status: 429, body: { error: 'Memory limit reached' } }]);
    await ready();
    expect(await screen.findByText(T('scr.product-memory.cap.fullTitle'))).toBeInTheDocument();
    await edit(user, 'sub-009::example finding 003', 'x');
    expect(await screen.findByText(T('scr.product-pages.live.memory.capReached', { max: '3' }))).toBeInTheDocument();
  });

  it('below the cap a 429 is the plain rate-limit message', async () => {
    const { user } = live([meAs('editor'), { method: 'POST', url: URL_ENTRY, status: 429, body: { error: 'Rate limit exceeded' } }]);
    await ready();
    await edit(user, 'sub-009::example finding 003', 'x');
    expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
  });
});
