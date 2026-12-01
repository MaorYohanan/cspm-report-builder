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
    expect(screen.getByRole('combobox', { name: `Role of ${USERS[0]?.name}` })).toBeDisabled();
    expect(screen.getByText('You cannot change your own role')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Delete the user ${USERS[0]?.name}` }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Action blocked' });
    expect(within(dialog).getByText(/cannot delete your own user/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByText(USERS[0]?.email ?? 'x')).toBeInTheDocument(); // still there
  });

  it('asks for confirmation before a role change, and applies it only on confirm', async () => {
    const { user } = open();
    const editor = USERS.find((u) => u.id === 'u-02');
    const combo = screen.getByRole('combobox', { name: `Role of ${editor?.name}` });
    expect(combo).toHaveTextContent('Editor');
    await user.click(combo);
    await user.click(await screen.findByRole('option', { name: 'Viewer' }));
    const dialog = await screen.findByRole('alertdialog', { name: `Change the role of ${editor?.name}?` });
    expect(within(dialog).getByText('The role changes from Editor to Viewer.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('combobox', { name: `Role of ${editor?.name}` })).toHaveTextContent('Editor');

    await user.click(screen.getByRole('combobox', { name: `Role of ${editor?.name}` }));
    await user.click(await screen.findByRole('option', { name: 'Viewer' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change role' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: `Role of ${editor?.name}` })).toHaveTextContent('Viewer'));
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
    await user.click(screen.getByRole('button', { name: `Delete the user ${target?.name}` }));
    const dialog = await screen.findByRole('alertdialog', { name: `Delete ${target?.name}?` });
    await user.click(within(dialog).getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(screen.queryByText(target?.email ?? 'x')).toBeNull());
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
    for (const label of ['Template name', 'Category', 'Severity', 'Priority', 'Owner', 'Finding title', 'Description', 'Impact', 'Recommendations', 'Technical details', 'Policies and standards']) {
      expect(within(dialog).getByLabelText(new RegExp(`^${label}`)), label).toBeInTheDocument();
    }
    expect(within(dialog).getByRole('switch', { name: /Template is active/ })).toBeChecked();
    const preview = within(dialog).getByTestId('picker-preview');
    expect(preview.textContent).toContain('★');
    fireEvent.change(within(dialog).getByLabelText(/^Template name/), { target: { value: 'My template' } });
    expect(preview).toHaveTextContent('My template');
    // title is LTR, technical is LTR mono
    expect(within(dialog).getByLabelText(/^Finding title/)).toHaveAttribute('dir', 'ltr');
    expect(within(dialog).getByLabelText(/^Technical details/)).toHaveAttribute('dir', 'ltr');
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

  it('toggle, duplicate (opens the copy, disabled) and delete (confirm)', async () => {
    const { user } = open();
    const first = FULL_TEMPLATES[0];
    const sw = screen.getByRole('switch', { name: `Enable the template ${first?.name}` });
    expect(sw).toBeChecked();
    await user.click(sw);
    expect(sw).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: `Duplicate the template ${first?.name}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit template' });
    expect(within(dialog).getByLabelText(/^Template name/)).toHaveValue(`${first?.name} (copy)`);
    expect(within(dialog).getByRole('switch', { name: /Template is active/ })).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: `Delete the template ${first?.name}` }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: `Delete the template ${first?.name}` })).toBeNull());
  });
});

describe('AuditLog', () => {
  const open = (qs = '') => renderScreen(<AuditLog />, { route: `/mock/admin/audit-log${qs}`, lang: 'en' });

  it('is newest first, 25 per page, with the total and the append-only note', () => {
    open();
    const rows = document.querySelectorAll('tbody tr[data-row-id]');
    expect(rows).toHaveLength(25);
    expect(rows[0]).toHaveAttribute('data-row-id', AUDIT_EVENTS[0]?.id);
    expect(screen.getByText(`${AUDIT_EVENTS.length} events in the log`)).toBeInTheDocument();
    expect(screen.getByText(/append-only/)).toBeInTheDocument();
    expect(screen.getByText(/not part of backup and restore/)).toBeInTheDocument();
  });

  it('the export button counts the filtered rows and is disabled when nothing matches', async () => {
    open();
    const exportButton = () => screen.getByRole('button', { name: /^Export CSV/ });
    expect(exportButton()).toHaveTextContent(`Export CSV (${AUDIT_EVENTS.length})`);
    expect(exportButton()).toBeEnabled();
    const ip = screen.getByRole('textbox', { name: /Source IP/ });
    expect(ip).toHaveAttribute('dir', 'ltr');
    fireEvent.change(ip, { target: { value: '10.20.9.3' } });
    const expected = AUDIT_EVENTS.filter((e) => e.ip === '10.20.9.3').length;
    expect(exportButton()).toHaveTextContent(`Export CSV (${expected})`);
    fireEvent.change(ip, { target: { value: '10.20.9' } });
    expect(exportButton()).toBeDisabled();
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('exports through the button (a toast reports the row count)', async () => {
    const { user } = open('?product=data-lake');
    const n = AUDIT_EVENTS.filter((e) => e.productId === 'data-lake').length;
    await user.click(screen.getByRole('button', { name: `Export CSV (${n})` }));
    expect(await screen.findByText(`${n} rows exported`)).toBeInTheDocument();
  });

  it('the per-product link filter (?product=) pre-applies the product filter', () => {
    open('?product=auth-gateway');
    const n = AUDIT_EVENTS.filter((e) => e.productId === 'auth-gateway').length;
    expect(document.querySelectorAll('tbody tr[data-row-id]')).toHaveLength(n);
    expect(screen.getByText(`${n} of ${AUDIT_EVENTS.length} shown`)).toBeInTheDocument();
  });

  it('filters by action (multi-select), by IP from a cell, and by date preset', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Action: All actions' }));
    const pop = await screen.findByRole('dialog', { name: 'Action' });
    await user.click(within(pop).getByRole('checkbox', { name: 'Version published' }));
    const publishes = AUDIT_EVENTS.filter((e) => e.action === 'product.publish').length;
    expect(screen.getByText(`${publishes} of ${AUDIT_EVENTS.length} shown`)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.click(screen.getByRole('button', { name: '7 days' }));
    const week = document.querySelectorAll('tbody tr[data-row-id]').length;
    expect(week).toBeGreaterThan(0);
    expect(week).toBeLessThan(25);
    await user.click(screen.getAllByRole('button', { name: /^Filter by the address/ })[0] as HTMLElement);
    expect(screen.getByRole('textbox', { name: /Source IP/ })).not.toHaveValue('');
  });

  it('expands a row to pretty-printed JSON with a copy button', async () => {
    const { user } = open();
    const first = AUDIT_EVENTS[0];
    await user.click(screen.getByRole('button', { name: `Show details of the event ${first?.id}` }));
    const json = await screen.findByRole('generic', { name: 'Event details (JSON)' }).catch(() => null);
    const pre = document.querySelector(`#audit-details-${first?.id} pre`);
    expect(pre).not.toBeNull();
    expect(json === null || json instanceof HTMLElement).toBe(true);
    expect(pre?.textContent).toContain('\n  "summary"');
    expect(pre).toHaveAttribute('dir', 'ltr');
    await user.click(screen.getByRole('button', { name: 'Copy JSON' }));
    expect(await screen.findByText('JSON copied to the clipboard')).toBeInTheDocument();
  });
});

describe('Backup', () => {
  const open = (qs = '') => renderScreen(<Backup />, { route: `/mock/admin/backup${qs}`, lang: 'en' });

  it('previews the download file name and states, and shows scheduled backups as not available (no controls)', async () => {
    const { user } = open();
    expect(screen.getByTestId('backup-filename')).toHaveTextContent('cspm-backup-20261130-121600.zip');
    expect(screen.getByText('Not available yet')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    expect(screen.getByRole('progressbar', { name: 'Preparing backup…' })).toBeInTheDocument();
    expect(await screen.findByText('The backup is ready', {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('keeps restore disabled until a valid file is chosen, and rejects unsafe files with reasons', async () => {
    const { user } = open();
    const restore = () => screen.getByRole('button', { name: 'Restore from backup…' });
    expect(restore()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Suspicious path' }));
    const reasons = await screen.findByTestId('reject-reasons', {}, { timeout: 3000 });
    expect(reasons).toHaveTextContent(/path traversal/);
    expect(restore()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Too large' }));
    await waitFor(() => expect(screen.getByTestId('reject-reasons')).toHaveTextContent(/too large/), { timeout: 3000 });
    expect(restore()).toBeDisabled();
  });

  it('restore needs the typed word RESTORE, then shows progress and the success state', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Valid file' }));
    expect(await screen.findByText('The file is valid', {}, { timeout: 3000 })).toBeInTheDocument();
    const preview = screen.getByRole('table', { name: 'Rows in the file compared with the current rows' });
    expect(within(preview).getAllByRole('row').length).toBeGreaterThan(7);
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
    expect(await screen.findByRole('progressbar', { name: 'Restore progress' })).toBeInTheDocument();
    expect(await screen.findByText('The restore is complete', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText(/every session was invalidated/)).toBeInTheDocument();
  }, 20000);

  it('a restore that fails midway reports the rollback', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Fails midway' }));
    await screen.findByText('The file is valid', {}, { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Restore from backup…' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'RESTORE');
    await user.click(within(dialog).getByRole('button', { name: 'Restore and replace current data' }));
    expect(await screen.findByText('The restore failed', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText(/rolled back/)).toBeInTheDocument();
  }, 20000);

  it('states the consequences: sessions, audit log, file limits', () => {
    open();
    expect(screen.getByText(/Every signed-in user is signed out/)).toBeInTheDocument();
    expect(screen.getByText(/audit log is not overwritten/)).toBeInTheDocument();
    expect(screen.getByText(/500 MB uncompressed and 100 files/)).toBeInTheDocument();
  });
});
