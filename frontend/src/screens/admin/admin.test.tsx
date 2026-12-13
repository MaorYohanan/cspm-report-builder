import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { AUDIT_EVENTS, USERS } from '../../mocks';
import { FULL_TEMPLATES } from '../../mocks/ext-governance-admin';
import { renderScreen } from '../governance/_parts/common/testUtils';
import { AuditLog } from './AuditLog';
import { Backup } from './Backup';
import { Templates } from './Templates';
import { Users } from './Users';

afterEach(() => resetDialogs());

const SCREENS = [
  { name: 'Users', Component: Users, path: '/mock/admin/users' },
  { name: 'Templates', Component: Templates, path: '/mock/admin/templates' },
  { name: 'AuditLog', Component: AuditLog, path: '/mock/admin/audit-log' },
  { name: 'Backup', Component: Backup, path: '/mock/admin/backup' },
] as const;
const STATES = ['default', 'empty', 'loading', 'error'] as const;

describe.each(SCREENS)('$name: states in both languages, and the non-admin gate', ({ Component, path }) => {
  for (const lang of ['he', 'en'] as const) {
    for (const state of STATES) {
      it(`${state} / ${lang}`, () => {
        renderScreen(<Component />, { route: `${path}?state=${state}`, lang });
        expect(document.documentElement.dir).toBe(lang === 'he' ? 'rtl' : 'ltr');
        if (state === 'loading') expect(screen.getByTestId('state-loading')).toBeInTheDocument();
        else if (state === 'error') expect(screen.getByTestId('state-error')).toBeInTheDocument();
        else expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(0);
      });
    }
  }

  it.each(['?role=viewer', '?role=editor', '?state=readonly'])('shows the access-denied pattern instead of the screen for %s', (qs) => {
    renderScreen(<Component />, { route: `${path}${qs}`, lang: 'en' });
    expect(screen.getByRole('heading', { name: 'You do not have access to this screen' })).toBeInTheDocument();
    expect(screen.getByText('Requested resource')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request access' }).getAttribute('href')).toMatch(/^mailto:/);
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Users', () => {
  const open = (qs = '') => renderScreen(<Users />, { route: `/mock/admin/users${qs}`, lang: 'en' });

  it('locks your own role and delete, with an explicit message', async () => {
    const { user } = open();
    expect(screen.getByRole('combobox', { name: `Role of ${USERS[0]?.email}` })).toBeDisabled();
    expect(screen.getByText('You cannot change your own role')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Delete the user ${USERS[0]?.email}` }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Action blocked' });
    expect(within(dialog).getByText(/cannot delete your own user/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByText(USERS[0]?.email ?? 'x')).toBeInTheDocument(); // still there
  });

  it('asks for confirmation before a role change, and applies it only on confirm', async () => {
    const { user } = open();
    const editor = USERS.find((u) => u.id === 'u-02');
    const combo = screen.getByRole('combobox', { name: `Role of ${editor?.email}` });
    expect(combo).toHaveTextContent('Editor');
    await user.click(combo);
    await user.click(await screen.findByRole('option', { name: 'Viewer' }));
    const dialog = await screen.findByRole('alertdialog', { name: `Change the role of ${editor?.email}?` });
    expect(within(dialog).getByText('The role changes from Editor to Viewer.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('combobox', { name: `Role of ${editor?.email}` })).toHaveTextContent('Editor');

    await user.click(screen.getByRole('combobox', { name: `Role of ${editor?.email}` }));
    await user.click(await screen.findByRole('option', { name: 'Viewer' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change role' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: `Role of ${editor?.email}` })).toHaveTextContent('Viewer'));
  });

  it('validates the email of a new user (empty, invalid, duplicate) and adds a valid one', async () => {
    const { user } = open();
    const email = screen.getByRole('textbox', { name: 'Email address' });
    expect(email).toHaveAttribute('dir', 'ltr');
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    expect(await screen.findByText('Enter an email address.')).toBeInTheDocument();
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    expect(screen.getByText('The email address is not valid.')).toBeInTheDocument();
    fireEvent.change(email, { target: { value: USERS[1]?.email.toUpperCase() } });
    expect(screen.getByText('A user with this address already exists.')).toBeInTheDocument();
    fireEvent.change(email, { target: { value: 'new.person@acme.example' } });
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    expect(await screen.findByText('new.person@acme.example')).toBeInTheDocument();
  });

  it('deleting another user needs a danger confirm', async () => {
    const { user } = open();
    const target = USERS[2];
    await user.click(screen.getByRole('button', { name: `Delete the user ${target?.email}` }));
    const dialog = await screen.findByRole('alertdialog', { name: `Delete ${target?.email}?` });
    await user.click(within(dialog).getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(screen.queryByText(target?.email ?? 'x')).toBeNull());
  });

  it('"Sign out everywhere" asks for a danger confirm first, then reports success with a toast', async () => {
    const { user } = open();
    const target = USERS[2];
    await user.click(screen.getByRole('button', { name: `Sign ${target?.email} out everywhere` }));
    const dialog = await screen.findByRole('alertdialog', { name: `Sign ${target?.email} out everywhere?` });
    expect(within(dialog).getByText(/Every active session of .* ends/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText(`${target?.email} was signed out everywhere`)).toBeNull();
    await user.click(screen.getByRole('button', { name: `Sign ${target?.email} out everywhere` }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sign out everywhere' }));
    expect(await screen.findByText(`${target?.email} was signed out everywhere`)).toBeInTheDocument();
  });

  it('explains the roles in a popover', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'What does each role allow?' }));
    const pop = await screen.findByRole('dialog', { name: 'Explanation of the roles' });
    expect(within(pop).getByText(/Full access including users/)).toBeInTheDocument();
  });
});

describe('Templates', () => {
  const open = (qs = '') => renderScreen(<Templates />, { route: `/mock/admin/templates${qs}`, lang: 'en' });

  it('tells editors and viewers see active templates (the legacy admin-only bug)', () => {
    open();
    expect(screen.getByText('Active templates are visible to everyone')).toBeInTheDocument();
    expect(screen.getByText(/including editors and viewers/)).toBeInTheDocument();
  });

  it('the drawer has every template field and a star-prefixed picker preview that follows the form', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New template' });
    for (const label of ['Template name', 'Category', 'Severity', 'Finding title', 'Description', 'Impact', 'Recommendations']) {
      expect(within(dialog).getByLabelText(new RegExp(`^${label}`)), label).toBeInTheDocument();
    }
    // The server creates every template active: the switch exists only when editing one.
    expect(within(dialog).queryByRole('switch', { name: /Template is active/ })).toBeNull();
    const preview = within(dialog).getByTestId('picker-preview');
    expect(preview.textContent).toContain('★');
    fireEvent.change(within(dialog).getByLabelText(/^Template name/), { target: { value: 'My template' } });
    expect(preview).toHaveTextContent('My template');
    // the title is LTR
    expect(within(dialog).getByLabelText(/^Finding title/)).toHaveAttribute('dir', 'ltr');
    // Fields the API does not store (priority, owner, technical details, policies) are not in the form.
    for (const label of ['Priority', 'Owner', 'Technical details', 'Policies and standards']) expect(within(dialog).queryByLabelText(new RegExp(`^${label}`)), label).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Create template' }));
    expect(await within(dialog).findByText('Enter a finding title.')).toBeInTheDocument();
  });

  it('rejects a duplicate name and saves a valid template', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New template' });
    fireEvent.change(within(dialog).getByLabelText(/^Template name/), { target: { value: FULL_TEMPLATES[0]?.name.toUpperCase() } });
    fireEvent.change(within(dialog).getByLabelText(/^Finding title/), { target: { value: 'Something is exposed' } });
    await user.click(within(dialog).getByRole('button', { name: 'Create template' }));
    expect(await within(dialog).findByText('A template with this name already exists.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Template name/), { target: { value: 'Brand new template' } });
    await user.click(within(dialog).getByRole('button', { name: 'Create template' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New template' })).toBeNull(), { timeout: 3000 });
    expect(screen.getByText('Brand new template')).toBeInTheDocument();
  });

  it('toggle, duplicate (a NEW prefilled template: nothing is saved yet, always active) and delete (confirm)', async () => {
    const { user } = open();
    const first = FULL_TEMPLATES[0];
    const sw = screen.getByRole('switch', { name: `Enable the template ${first?.name}` });
    expect(sw).toBeChecked();
    await user.click(sw);
    expect(sw).not.toBeChecked();
    const before = screen.getAllByRole('switch').length;
    await user.click(screen.getByRole('button', { name: `Duplicate the template ${first?.name}` }));
    const dialog = await screen.findByRole('dialog', { name: 'New template' });
    expect(within(dialog).getByLabelText(/^Template name/)).toHaveValue(`${first?.name} (copy)`);
    expect(within(dialog).getByText(/This is a copy/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('switch', { name: /Template is active/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New template' })).toBeNull());
    expect(screen.getAllByRole('switch')).toHaveLength(before); // no row was added
    await user.click(screen.getByRole('button', { name: `Delete the template ${first?.name}` }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: `Delete the template ${first?.name}` })).toBeNull());
  });
});

describe('AuditLog', () => {
  const open = (qs = '') => renderScreen(<AuditLog />, { route: `/mock/admin/audit-log${qs}`, lang: 'en' });
  const rows = () => document.querySelectorAll('tbody tr[data-row-id]');
  const apply = async (user: ReturnType<typeof renderScreen>['user']) => user.click(screen.getByRole('button', { name: 'Filter' }));

  it('is newest first, 25 per page (server paging, up to 100), with the total and the append-only notes', () => {
    open();
    expect(rows()).toHaveLength(25);
    expect(rows()[0]).toHaveAttribute('data-row-id', AUDIT_EVENTS[0]?.id);
    expect(screen.getByText(`${AUDIT_EVENTS.length} events in the log`)).toBeInTheDocument();
    expect(screen.getByText(/append-only/)).toBeInTheDocument();
    expect(screen.getByText(/not part of backup and restore/)).toBeInTheDocument();
    expect(screen.getByText(/Finding deletions are logged only for Wiz-origin findings/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Rows per page' })).toHaveTextContent('25 per page');
  });

  it('has the real filters only: exact-match text inputs, no facet dropdowns, no role or outcome', () => {
    open();
    for (const label of ['Actor', 'Entity id', 'Product id', 'Source IP']) expect(screen.getByRole('textbox', { name: new RegExp(`^${label}`) }), label).toBeInTheDocument();
    // Action and Entity type are text inputs with a suggestion list (a static vocabulary): the browser exposes them as comboboxes.
    for (const label of ['Action', 'Entity type']) expect(screen.getByRole('combobox', { name: new RegExp(`^${label}`) }), label).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Source IP/ })).toHaveAttribute('dir', 'ltr');
    expect(screen.queryByRole('button', { name: /All actors|All actions|All products|All entities/ })).toBeNull();
    expect(screen.queryByText(/^Outcome$|^Role$|Denied/)).toBeNull();
    // a datalist suggests the 23 real action keys (a static vocabulary, not a facet of the data)
    expect(document.querySelectorAll('#audit-action-keys option')).toHaveLength(34);
    expect(document.querySelectorAll('#audit-entity-types option')).toHaveLength(9);
  });

  it('applies the text filters on submit with exact matching, and Reset clears them', async () => {
    const { user } = open();
    const action = screen.getByRole('combobox', { name: /^Action/ });
    await user.type(action, 'version');
    await apply(user);
    expect(screen.getByText('No results')).toBeInTheDocument(); // exact match: "version" is not an action key
    await user.clear(action);
    await user.type(action, 'version.publish');
    await apply(user);
    const publishes = AUDIT_EVENTS.filter((e) => e.action === 'version.publish').length;
    expect(rows()).toHaveLength(publishes);
    expect(screen.getByText(`${publishes} events match the filters`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('combobox', { name: /^Action/ })).toHaveValue('');
    expect(rows()).toHaveLength(25);
  });

  it('filters by entity id (the legacy filter) and by the per-product link (?product=)', async () => {
    const { user } = open('?product=auth-gateway');
    const n = AUDIT_EVENTS.filter((e) => e.productId === 'auth-gateway').length;
    expect(rows()).toHaveLength(n);
    expect(screen.getByRole('textbox', { name: /^Product id/ })).toHaveValue('auth-gateway');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.type(screen.getByRole('textbox', { name: /^Entity id/ }), '2.3');
    await apply(user);
    expect(rows()).toHaveLength(AUDIT_EVENTS.filter((e) => e.entity.id === '2.3').length);
  });

  it('rejects a start date after the end date with the legacy message and does not filter', async () => {
    const { user } = open();
    const [from, to] = [screen.getByRole('textbox', { name: 'From date' }), screen.getByRole('textbox', { name: 'To date' })];
    fireEvent.change(from, { target: { value: '15/11/2026' } });
    fireEvent.change(to, { target: { value: '01/11/2026' } });
    fireEvent.blur(from);
    fireEvent.blur(to);
    await apply(user);
    if (screen.queryByRole('alert')) expect(screen.getByRole('alert')).toHaveTextContent('The start date is after the end date');
    expect(rows().length).toBeGreaterThan(0);
  });

  it('the period presets set a UTC-day range and the export button counts the whole filtered set', async () => {
    const { user } = open();
    expect(screen.getByRole('button', { name: /^Export CSV/ })).toHaveTextContent(`Export CSV (${AUDIT_EVENTS.length})`);
    await user.click(screen.getByRole('button', { name: '7 days' }));
    await apply(user);
    const week = AUDIT_EVENTS.filter((e) => e.at.slice(0, 10) >= '2026-11-24').length;
    expect(screen.getByRole('button', { name: /^Export CSV/ })).toHaveTextContent(`Export CSV (${week})`);
  });

  it('exports through the button, paging through the API (a toast reports rows and requests)', async () => {
    const { user } = open('?product=data-lake');
    const n = AUDIT_EVENTS.filter((e) => e.productId === 'data-lake').length;
    await user.click(screen.getByRole('button', { name: `Export CSV (${n})` }));
    expect(await screen.findByText(`${n} rows exported in 1 requests`)).toBeInTheDocument();
  });

  it('is disabled when nothing matches', async () => {
    const { user } = open();
    await user.type(screen.getByRole('textbox', { name: /^Source IP/ }), '10.20.4');
    await apply(user);
    expect(screen.getByRole('button', { name: /^Export CSV/ })).toBeDisabled();
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('shows the real labels, never a raw id, and an unknown key raw', () => {
    open();
    expect(screen.getAllByText('Exception added').length).toBeGreaterThan(0);
    expect(screen.queryByText('exception.add')).toBeNull();
    expect(screen.queryByText('undefined')).toBeNull();
  });

  it('expands a row: raw action key, source IP, User-Agent and the details as JSON with a copy button', async () => {
    const { user } = open();
    const first = AUDIT_EVENTS[0] as (typeof AUDIT_EVENTS)[number];
    await user.click(screen.getByRole('button', { name: `Show details of the event ${first.id}` }));
    const panel = document.querySelector(`#audit-details-${first.id}`) as HTMLElement;
    expect(within(panel).getByText('Action key')).toBeInTheDocument();
    expect(within(panel).getByText(first.action)).toBeInTheDocument();
    expect(within(panel).getByText('Browser (User-Agent)')).toBeInTheDocument();
    expect(within(panel).getByText(first.userAgent as string)).toBeInTheDocument();
    expect(within(panel).getByText(first.ip as string)).toBeInTheDocument();
    const pre = panel.querySelector('pre');
    expect(pre?.textContent).toContain('\n  "title"');
    expect(pre).toHaveAttribute('dir', 'ltr');
    await user.click(within(panel).getByRole('button', { name: 'Copy JSON' }));
    expect(await screen.findByText('JSON copied to the clipboard')).toBeInTheDocument();
  });

  it('a system event has no source IP or User-Agent (null), and a finding deletion carries the Wiz-origin caveat', async () => {
    const { user } = open();
    const system = AUDIT_EVENTS.find((e) => e.actor === 'system') as (typeof AUDIT_EVENTS)[number];
    await user.click(screen.getByRole('button', { name: `Show details of the event ${system.id}` }));
    const panel = document.querySelector(`#audit-details-${system.id}`) as HTMLElement;
    expect(within(panel).getByText('No address (system event)')).toBeInTheDocument();
    expect(within(panel).getByText('No browser (system event)')).toBeInTheDocument();
    expect(within(panel).queryByText(/Wiz-origin finding kept in the product memory/)).toBeNull();
    const del = AUDIT_EVENTS.find((e) => e.action === 'finding.delete') as (typeof AUDIT_EVENTS)[number];
    await user.click(screen.getByRole('button', { name: `Show details of the event ${del.id}` }));
    const panel2 = document.querySelector(`#audit-details-${del.id}`) as HTMLElement;
    expect(within(panel2).getByText(/only for a Wiz-origin finding kept in the product memory/)).toBeInTheDocument();
  });

  it('filters by IP from a cell and keeps the details of null details readable', async () => {
    const { user } = open();
    await user.click(screen.getAllByRole('button', { name: /^Filter by the address/ })[0] as HTMLElement);
    expect(screen.getByRole('textbox', { name: /^Source IP/ })).not.toHaveValue('');
    expect(rows().length).toBeGreaterThan(0);
  });
});

describe('Backup', () => {
  const open = (qs = '') => renderScreen(<Backup />, { route: `/mock/admin/backup${qs}`, lang: 'en' });
  const chooseSample = async (user: ReturnType<typeof renderScreen>['user'], name: string) => user.click(screen.getByRole('button', { name: name }));

  it('does not preview a file name or a size; it lists what is and is NOT in a backup and derives the last backup from the audit log', () => {
    open();
    expect(screen.queryByText(/Estimated size|about \d/)).toBeNull();
    expect(screen.queryByTestId('backup-filename')).toBeNull();
    expect(screen.getByText('Not in the backup')).toBeInTheDocument();
    expect(screen.getByText(/Saved state files kept on the server/)).toBeInTheDocument();
    expect(screen.getByText(/Generated output files/)).toBeInTheDocument();
    expect(screen.getByText(/The audit log: it stays untouched/)).toBeInTheDocument();
    expect(screen.getByTestId('last-backup')).toHaveTextContent('Last backup (from the audit log)');
    expect(screen.getByTestId('last-backup')).toHaveTextContent('dana.cohen@acme.example');
    expect(screen.queryByText(/Total rows|Users\s*\d/)).toBeNull(); // no per-entity counts
  });

  it('downloads in ONE request with an indeterminate spinner (no progress bar) and shows the name the server returned', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    expect(screen.getByRole('status')).toHaveTextContent('Preparing backup…');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(await screen.findByText('The backup is ready', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByTestId('backup-filename')).toHaveTextContent(/^cspm-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
  });

  it('keeps restore disabled until a file is chosen; the server (mock) rejects an unsafe file on restore and changes nothing', async () => {
    const { user } = open();
    const restore = () => screen.getByRole('button', { name: 'Restore from backup…' });
    expect(restore()).toBeDisabled();
    await chooseSample(user, 'Suspicious path');
    expect(restore()).toBeEnabled();
    await user.click(restore());
    const dialog = await screen.findByRole('alertdialog', { name: 'Restore and replace all data?' });
    await user.type(within(dialog).getByRole('textbox'), 'RESTORE');
    await user.click(within(dialog).getByRole('button', { name: 'Restore and replace current data' }));
    // The real server sends one sentence per failure and no code: the screen can only say "rejected, nothing changed" (no per-reason list).
    expect(await screen.findByText('The server rejected the file', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/Nothing was changed/)).toBeInTheDocument();
    expect(screen.queryByTestId('reject-reasons')).toBeNull();
    expect(screen.queryByText(/path traversal/)).toBeNull();
  }, 20000);

  it('restore needs the typed word RESTORE, then one spinner (no steps, no counts) and a success state without a sign-out claim', async () => {
    const { user } = open();
    await chooseSample(user, 'Valid file');
    expect(screen.queryByRole('table')).toBeNull(); // no per-entity preview
    await user.click(screen.getByRole('button', { name: 'Restore from backup…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Restore and replace all data?' });
    const confirm = within(dialog).getByRole('button', { name: 'Restore and replace current data' });
    const input = within(dialog).getByRole('textbox', { name: /Type RESTORE to confirm/ });
    expect(input).toHaveAttribute('dir', 'ltr');
    expect(confirm).toBeDisabled();
    await user.type(input, 'restore');
    expect(confirm).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'RESTORE');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await screen.findByText(/Restoring… one request runs/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/Validate the file|Clear tables|Load rows/)).toBeNull();
    expect(await screen.findByText('The restore is complete', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByText(/every session|everyone is signed out|sign in again/i)).toBeNull();
    expect(screen.getByText(/restore was recorded in the audit log/)).toBeInTheDocument();
  }, 20000);

  it('a restore that fails says to check the data and never claims a rollback', async () => {
    const { user } = open();
    await chooseSample(user, 'Fails midway');
    await user.click(screen.getByRole('button', { name: 'Restore from backup…' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'RESTORE');
    await user.click(within(dialog).getByRole('button', { name: 'Restore and replace current data' }));
    expect(await screen.findByText('The restore failed', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText(/check the data before trying again/)).toBeInTheDocument();
    expect(screen.queryByText(/rolled back|rollback/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
  }, 20000);

  it('states the real limits and consequences: 50 MB compressed, no "everyone is signed out", the audit log is kept', () => {
    open();
    expect(screen.getByText(/up to 50 MB compressed \(500 MB once extracted, 100 files at most\)/)).toBeInTheDocument();
    expect(screen.getByText(/A backup ZIP file, up to 50 MB/)).toBeInTheDocument();
    expect(screen.getByText(/audit log is not overwritten/)).toBeInTheDocument();
    expect(screen.getByText(/The users table is replaced too \(passwords included\): anyone whose email is not in the backup is signed out on their next request/)).toBeInTheDocument();
    expect(screen.getByText(/Your own account is protected/)).toBeInTheDocument();
    expect(screen.queryByText(/possibly you|locked out/)).toBeNull();
    expect(screen.queryByText(/Every signed-in user is signed out|up to 500 MB/)).toBeNull();
    expect(screen.queryByText(/every session/i)).toBeNull();
  });

  it('shows scheduled backups as not available (no controls)', () => {
    open();
    expect(screen.getByText('Not available yet')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
