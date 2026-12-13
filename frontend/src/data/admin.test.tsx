import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { qk } from '../api/queryKeys';
import { ORG_TEMPLATES, USERS } from '../mocks';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../test/fetchMock';
import { fixtureBody, meAs } from '../test/fixtures';
import { hookWrapper, rejection } from '../test/hookWrapper';
import type { OutputListResponse } from '../api/types';
import { BACKUP_UPLOAD_MAX_BYTES, checkBackupFile, LIBRARY_RETENTION_DEFAULT_DAYS, useBackup, useLastBackup, useLibrary, useOrgTemplates, useUsers } from './index';
import { backupMockTiming } from './backup';

let api: FetchMock;
afterEach(() => {
  api?.restore();
  vi.restoreAllMocks();
});
const ME_OFF: MockRoute = { url: '/api/me', body: { oauth_enabled: false, authenticated: true } };
const ready = async (result: { current: { status: string } }) => waitFor(() => expect(result.current.status).toBe('ready'));

/* ================================================================== users */
describe('useUsers', () => {
  const LIST: MockRoute = { url: '/api/users', body: fixtureBody('users') };

  it('mock: the mock users; the guards of the server (self role change / self delete) are enforced; no network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toHaveLength(USERS.length);
    expect(result.current.meId).toBe('u-01');
    expect(await rejection(result.current.actions.setRole('u-01', 'viewer'))).toMatchObject({ status: 400, code: 'self_role_change' });
    expect(await rejection(result.current.actions.remove('u-01'))).toMatchObject({ status: 400, code: 'self_delete' });
    expect(await rejection(result.current.actions.add({ email: 'nope', role: 'viewer' }))).toMatchObject({ code: 'user_invalid_email', field: 'email' });
    expect(await rejection(result.current.actions.add({ email: USERS[1]!.email.toUpperCase(), role: 'viewer' }))).toMatchObject({ status: 409, code: 'user_exists' });
    await act(() => result.current.actions.add({ email: ' New@Example.com ', role: 'editor' }));
    expect(result.current.data!.at(-1)).toMatchObject({ email: 'new@example.com', role: 'editor' });
    await act(() => result.current.actions.setRole('u-02', 'viewer'));
    expect(result.current.data!.find((u) => u.id === 'u-02')!.role).toBe('viewer');
    await act(() => result.current.actions.remove('u-02'));
    expect(result.current.data!.some((u) => u.id === 'u-02')).toBe(false);
    expect(api.calls).toEqual([]);
  });

  it('live: loading -> ready with id / e-mail / role / created instant; `meId` is the signed-in user (matched by e-mail), null with OAuth off', async () => {
    api = installFetchMock([LIST, meAs('admin', 'Admin@Example.com')]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await ready(result);
    expect(result.current.data).toHaveLength(4);
    expect(result.current.data![0]).toEqual({ id: '1', email: 'admin@example.com', role: 'admin', createdAt: '2026-01-01T08:00:00Z' });
    await waitFor(() => expect(result.current.meId).toBe('1'));
    api.restore();
    api = installFetchMock([LIST, ME_OFF]);
    const off = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await ready(off.result);
    expect(off.result.current.meId).toBeNull();
  });

  it('live: a non-admin gets a typed 403 (status error, kind forbidden)', async () => {
    api = installFetchMock([{ url: '/api/users', status: 403, body: { error: 'Forbidden' } }, meAs('editor')]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toMatchObject({ kind: 'forbidden', status: 403 });
  });

  it('live add: trims the e-mail, 201 has no created_at, the list re-reads; 400 / 409 / 429 are typed with the form field', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/users', status: 201, body: { id: 9, email: 'x@example.com', role: 'viewer' }, times: 1 },
      { method: 'POST', url: '/api/users', status: 400, body: { error: 'Invalid email', code: 'user_invalid_email' }, times: 1 },
      { method: 'POST', url: '/api/users', status: 409, body: { error: 'User already exists', code: 'user_exists' }, times: 1 },
      { method: 'POST', url: '/api/users', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
      LIST,
      ME_OFF,
    ]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(await act(() => result.current.actions.add({ email: '  x@example.com ', role: 'viewer' }))).toEqual({ id: '9', email: 'x@example.com', role: 'viewer' });
    expect(api.callsTo('POST', '/api/users')[0]!.body).toEqual({ email: 'x@example.com', role: 'viewer' });
    await waitFor(() => expect(api.callsTo('GET', '/api/users').length).toBeGreaterThan(1));
    expect(await rejection(result.current.actions.add({ email: 'bad', role: 'viewer' }))).toMatchObject({ status: 400, code: 'user_invalid_email', field: 'email' });
    expect(await rejection(result.current.actions.add({ email: 'a@example.com', role: 'viewer' }))).toMatchObject({ status: 409, kind: 'conflict', code: 'user_exists', field: 'email' });
    expect(await rejection(result.current.actions.add({ email: 'a@example.com', role: 'viewer' }))).toMatchObject({ status: 429, kind: 'rateLimit' });
  });

  it('live setRole / remove: PATCH {role} / DELETE; the self guards of the server are typed', async () => {
    api = installFetchMock([
      { method: 'PATCH', url: '/api/users/2', body: { id: 2, email: 'editor-a@example.com', role: 'viewer' } },
      { method: 'PATCH', url: '/api/users/1', status: 400, body: { error: 'Cannot change your own role', code: 'self_role_change' } },
      { method: 'DELETE', url: '/api/users/3', body: { ok: true } },
      { method: 'DELETE', url: '/api/users/1', status: 400, body: { error: 'Cannot delete your own account', code: 'self_delete' } },
      { method: 'DELETE', url: '/api/users/4', status: 403, body: { error: 'Forbidden' } },
      LIST,
      ME_OFF,
    ]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    await act(() => result.current.actions.setRole('2', 'viewer'));
    expect(api.callsTo('PATCH', '/api/users/2')[0]!.body).toEqual({ role: 'viewer' });
    expect(await rejection(result.current.actions.setRole('1', 'viewer'))).toMatchObject({ status: 400, code: 'self_role_change' });
    await act(() => result.current.actions.remove('3'));
    expect(api.callsTo('DELETE', '/api/users/3')).toHaveLength(1);
    expect(await rejection(result.current.actions.remove('1'))).toMatchObject({ status: 400, code: 'self_delete' });
    expect(await rejection(result.current.actions.remove('4'))).toMatchObject({ kind: 'forbidden' });
  });

  it('mock setPassword: the policy of the server (min 10, not the e-mail, not its name part) with the same codes; success = temporary + unlocked', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('mock').wrapper });
    const locked = result.current.data!.find((u) => u.locked)!;
    expect(locked).toBeDefined();
    expect(result.current.data!.some((u) => u.hasPassword === false)).toBe(true);
    expect(await rejection(result.current.actions.setPassword(locked.id, 'short-pw1'))).toMatchObject({ status: 400, code: 'password_too_short', field: 'newPassword' });
    expect(await rejection(result.current.actions.setPassword(locked.id, 'x'.repeat(129)))).toMatchObject({ code: 'password_too_long', field: 'newPassword' });
    expect(await rejection(result.current.actions.setPassword(locked.id, ` ${locked.email.toUpperCase()} `))).toMatchObject({ code: 'password_is_email' });
    expect(await rejection(result.current.actions.setPassword(locked.id, `my-${locked.email.split('@')[0]!}-2026`))).toMatchObject({ code: 'password_contains_email' });
    expect(await rejection(result.current.actions.setPassword('u-404', 'a-long-enough-pass'))).toMatchObject({ status: 404 });
    await act(() => result.current.actions.setPassword(locked.id, 'a-long-enough-pass'));
    expect(result.current.data!.find((u) => u.id === locked.id)).toMatchObject({ hasPassword: true, mustChangePassword: true, locked: false });
    expect(api.calls).toEqual([]);
  });

  it('live setPassword: POST /api/users/<id>/password {password}; the list re-reads; policy codes carry the field `newPassword`; 404 typed', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/users/2/password', body: { id: 2, has_password: true, must_change_password: true, locked: false }, times: 1 },
      { method: 'POST', url: '/api/users/2/password', status: 400, body: { error: 'too short', code: 'password_too_short', min_length: 10 }, times: 1 },
      { method: 'POST', url: '/api/users/2/password', status: 400, body: { error: 'contains', code: 'password_contains_email', min_length: 10 }, times: 1 },
      { method: 'POST', url: '/api/users/9/password', status: 404, body: { error: 'Not found' } },
      LIST,
      ME_OFF,
    ]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    const reads = api.callsTo('GET', '/api/users').length;
    await act(() => result.current.actions.setPassword('2', 'a-long-enough-pass'));
    expect(api.callsTo('POST', '/api/users/2/password')[0]!.body).toEqual({ password: 'a-long-enough-pass' });
    await waitFor(() => expect(api.callsTo('GET', '/api/users').length).toBeGreaterThan(reads));
    expect(await rejection(result.current.actions.setPassword('2', 'short'))).toMatchObject({ status: 400, kind: 'validation', code: 'password_too_short', field: 'newPassword', body: expect.objectContaining({ min_length: 10 }) });
    expect(await rejection(result.current.actions.setPassword('2', 'has-editor-a-in-it'))).toMatchObject({ code: 'password_contains_email', field: 'newPassword' });
    expect(await rejection(result.current.actions.setPassword('9', 'a-long-enough-pass'))).toMatchObject({ status: 404, kind: 'notFound' });
  });

  it('signOutEverywhere: mock resolves for a known user and 404s for an unknown one (no network); live POSTs /api/users/<id>/sign-out-everywhere and the audit log re-reads', async () => {
    api = installFetchMock([]);
    const mock = renderHook(() => useUsers(), { wrapper: hookWrapper('mock').wrapper });
    await act(() => mock.result.current.actions.signOutEverywhere('u-02'));
    expect(await rejection(mock.result.current.actions.signOutEverywhere('u-404'))).toMatchObject({ status: 404 });
    expect(api.calls).toEqual([]);
    api.restore();
    api = installFetchMock([
      { method: 'POST', url: '/api/users/2/sign-out-everywhere', body: { id: 2, ok: true }, times: 1 },
      { method: 'POST', url: '/api/users/9/sign-out-everywhere', status: 404, body: { error: 'Not found' } },
      LIST,
      ME_OFF,
    ]);
    const { result } = renderHook(() => useUsers(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    await act(() => result.current.actions.signOutEverywhere('2'));
    expect(api.callsTo('POST', '/api/users/2/sign-out-everywhere')).toHaveLength(1);
    expect(await rejection(result.current.actions.signOutEverywhere('9'))).toMatchObject({ status: 404, kind: 'notFound' });
  });
});

/* ================================================================== organisation templates */
describe('useOrgTemplates', () => {
  const LIST: MockRoute = { url: '/api/admin/templates', body: fixtureBody('templates.admin') };
  const form = { name: ' New one ', category: 'KSPM' as const, severity: 'medium' as const, title: ' A title ', description: 'd', impact: '', recommendations: 'a\nb', active: true };

  it('mock: the mock templates; a duplicate name (exact, after trim) is 409 `template_name_taken`; no network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useOrgTemplates(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current.data).toHaveLength(ORG_TEMPLATES.length);
    expect(await rejection(result.current.actions.create({ ...form, name: ` ${ORG_TEMPLATES[0]!.name} ` }))).toMatchObject({ status: 409, code: 'template_name_taken', field: 'name' });
    expect(await rejection(result.current.actions.create({ ...form, name: '   ' }))).toMatchObject({ code: 'template_name_empty', field: 'name' });
    expect(await rejection(result.current.actions.create({ ...form, title: '' }))).toMatchObject({ code: 'template_title_empty', field: 'title' });
    const created = await act(() => result.current.actions.create(form));
    expect(created).toMatchObject({ name: 'New one', title: 'A title', active: true });
    await act(() => result.current.actions.setActive(created.id, false));
    expect(result.current.data!.find((t) => t.id === created.id)!.active).toBe(false);
    await act(() => result.current.actions.remove(created.id));
    expect(result.current.data).toHaveLength(ORG_TEMPLATES.length);
    expect(api.calls).toEqual([]);
  });

  it('live: loading -> ready with active AND inactive templates, plain text, a day', async () => {
    api = installFetchMock([LIST]);
    const { result } = renderHook(() => useOrgTemplates(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await ready(result);
    expect(result.current.data!.map((t) => [t.id, t.active])).toEqual([['1', true], ['2', true], ['3', false]]);
    expect(result.current.data![0]).toMatchObject({ category: 'CSPM', createdAt: '2026-01-02' });
  });

  it('live: a non-admin gets 403 (error state)', async () => {
    api = installFetchMock([{ url: '/api/admin/templates', status: 403, body: { error: 'Forbidden' } }]);
    const { result } = renderHook(() => useOrgTemplates(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toMatchObject({ kind: 'forbidden' });
  });

  it('live create: trimmed body without `active`; invalidates the admin list AND the active list the findings dropdown reads', async () => {
    const stored = { ...(fixtureBody<Array<Record<string, unknown>>>('templates.admin')[0] as object), id: 7, name: 'New one' };
    api = installFetchMock([{ method: 'POST', url: '/api/admin/templates', status: 201, body: stored }, LIST]);
    const { wrapper, client } = hookWrapper('live');
    client.setQueryData(qk.templates, []); // the findings dropdown's cache
    const { result } = renderHook(() => useOrgTemplates(), { wrapper });
    await ready(result);
    const t = await act(() => result.current.actions.create(form));
    expect(t.id).toBe('7');
    expect(api.callsTo('POST', '/api/admin/templates')[0]!.body).toEqual({ name: 'New one', category: 'KSPM', severity: 'medium', title: 'A title', description: 'd', impact: '', recommendations: 'a\nb' });
    expect(client.getQueryState(qk.templates)?.isInvalidated).toBe(true);
    await waitFor(() => expect(api.callsTo('GET', '/api/admin/templates').length).toBeGreaterThan(1));
  });

  it('live errors: 409 duplicate name, 400 with a field, 403, 429 are typed', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/admin/templates', status: 409, body: { error: 'Template with this name already exists', code: 'template_name_taken' }, times: 1 },
      { method: 'POST', url: '/api/admin/templates', status: 400, body: { error: 'Title is required', code: 'template_title_empty' }, times: 1 },
      { method: 'POST', url: '/api/admin/templates', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { method: 'POST', url: '/api/admin/templates', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
      LIST,
    ]);
    const { result } = renderHook(() => useOrgTemplates(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(await rejection(result.current.actions.create(form))).toMatchObject({ status: 409, kind: 'conflict', code: 'template_name_taken', field: 'name' });
    expect(await rejection(result.current.actions.create(form))).toMatchObject({ status: 400, code: 'template_title_empty', field: 'title' });
    expect(await rejection(result.current.actions.create(form))).toMatchObject({ kind: 'forbidden' });
    expect(await rejection(result.current.actions.create(form))).toMatchObject({ kind: 'rateLimit' });
  });

  it('live update PATCHes the whole form incl. active; setActive PATCHes only {active}; remove DELETEs', async () => {
    const row = fixtureBody<Array<Record<string, unknown>>>('templates.admin')[2];
    api = installFetchMock([
      { method: 'PATCH', url: '/api/admin/templates/3', body: { ...row, active: true } },
      { method: 'DELETE', url: '/api/admin/templates/3', body: { success: true } },
      LIST,
    ]);
    const { result } = renderHook(() => useOrgTemplates(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(await act(() => result.current.actions.setActive('3', true))).toMatchObject({ id: '3', active: true });
    expect(api.callsTo('PATCH', '/api/admin/templates/3')[0]!.body).toEqual({ active: true });
    await act(() => result.current.actions.update('3', form));
    expect(api.callsTo('PATCH', '/api/admin/templates/3')[1]!.body).toMatchObject({ name: 'New one', active: true, category: 'KSPM' });
    await act(() => result.current.actions.remove('3'));
    expect(api.callsTo('DELETE', '/api/admin/templates/3')).toHaveLength(1);
  });
});

/* ================================================================== backup + restore */
describe('useBackup / useLastBackup', () => {
  const ZIP = new Uint8Array([80, 75, 3, 4]);
  const DOWNLOAD: MockRoute = { url: '/api/admin/backup', body: ZIP, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=cspm-backup-2026-12-02-110333.zip' } };

  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  it('checkBackupFile: what the browser can know before the upload', () => {
    expect(checkBackupFile({ name: 'a.zip', size: 10 })).toBeNull();
    expect(checkBackupFile({ name: 'A.ZIP', size: 10 })).toBeNull();
    expect(checkBackupFile({ name: 'a.json', size: 10 })).toBe('notZip');
    expect(checkBackupFile({ name: 'a.zip', size: 0 })).toBe('empty');
    expect(checkBackupFile({ name: 'a.zip', size: BACKUP_UPLOAD_MAX_BYTES })).toBeNull();
    expect(checkBackupFile({ name: 'a.zip', size: BACKUP_UPLOAD_MAX_BYTES + 1 })).toBe('tooLarge');
    expect(BACKUP_UPLOAD_MAX_BYTES).toBeLessThan(50 * 1024 * 1024);
  });

  it('mock: download names the file like the server; restore mirrors the review verdicts; no network', async () => {
    api = installFetchMock([]);
    Object.assign(backupMockTiming, { downloadMs: 0, restoreMs: 0 }); // the screen shows the busy state for a moment; the hook test does not wait
    const { result } = renderHook(() => useBackup(), { wrapper: hookWrapper('mock').wrapper });
    const got = await result.current.actions.download();
    expect(got.filename).toMatch(/^cspm-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
    await expect(result.current.actions.restore(new File(['x'], 'cspm-backup-ok.zip'))).resolves.toEqual({ keptAdmin: null });
    expect(await rejection(result.current.actions.restore(new File(['x'], 'cspm-backup-corrupt.zip')))).toMatchObject({ status: 400, code: 'restore_invalid' });
    expect(await rejection(result.current.actions.restore(new File(['x'], 'cspm-backup-fails.zip')))).toMatchObject({ status: 500, code: 'restore_failed' });
    expect(api.calls).toEqual([]);
  });

  it('live download: the Blob + the name from Content-Disposition, handed to the browser; `busy` while it runs; the last-backup cache goes stale', async () => {
    api = installFetchMock([{ ...DOWNLOAD, delayMs: 60 }]);
    const { wrapper, client } = hookWrapper('live');
    client.setQueryData(qk.lastBackup, null);
    const { result } = renderHook(() => useBackup(), { wrapper });
    let pending!: Promise<{ filename: string; size: number; blob: Blob }>;
    act(() => {
      pending = result.current.actions.download();
    });
    await waitFor(() => expect(result.current.downloading).toBe(true));
    const got = await act(() => pending);
    expect(got).toMatchObject({ filename: 'cspm-backup-2026-12-02-110333.zip', size: 4 });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(result.current.downloading).toBe(false);
    expect(client.getQueryState(qk.lastBackup)?.isInvalidated).toBe(true);
    await act(() => result.current.actions.download({ save: false }));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1); // save: false does not save
  });

  it('live download: a non-admin gets 403, a server failure 500; nothing is saved', async () => {
    api = installFetchMock([
      { url: '/api/admin/backup', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { url: '/api/admin/backup', status: 500, body: { error: 'server text' }, times: 1 },
    ]);
    const { result } = renderHook(() => useBackup(), { wrapper: hookWrapper('live').wrapper });
    expect(await rejection(result.current.actions.download())).toMatchObject({ kind: 'forbidden' });
    expect(await rejection(result.current.actions.download())).toMatchObject({ kind: 'server', status: 500 });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(result.current.downloading).toBe(false);
  });

  it('live restore: ONE multipart request; success invalidates EVERYTHING cached (the users table was replaced too)', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success' }, delayMs: 60 }]);
    const { wrapper, client } = hookWrapper('live');
    client.setQueryData(qk.users, []);
    client.setQueryData(qk.session, {});
    const { result } = renderHook(() => useBackup(), { wrapper });
    let pending!: Promise<{ keptAdmin: string | null }>;
    act(() => {
      pending = result.current.actions.restore(new File(['PK'], 'cspm-backup.zip'));
    });
    await waitFor(() => expect(result.current.restoring).toBe(true));
    expect(await act(() => pending)).toEqual({ keptAdmin: null });
    expect(result.current.restoring).toBe(false);
    expect(api.callsTo('POST', '/api/admin/restore')).toHaveLength(1);
    expect((api.callsTo('POST', '/api/admin/restore')[0]!.body as { backup: File }).backup.name).toBe('cspm-backup.zip');
    expect(client.getQueryState(qk.users)?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.session)?.isInvalidated).toBe(true);
  });

  it('live restore success: the server says it kept the signed-in admin', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success', kept_admin: 'inserted' } }]);
    const { result } = renderHook(() => useBackup(), { wrapper: hookWrapper('live').wrapper });
    expect(await act(() => result.current.actions.restore(new File(['PK'], 'b.zip')))).toEqual({ keptAdmin: 'inserted' });
  });

  it('live restore errors: 400 invalid (nothing changed, cache untouched), 413, 500 failed, 500 PARTIAL (data restored: cache invalidated), 403, 429', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/admin/restore', status: 400, body: { error: 'x', code: 'restore_invalid' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 413, body: '<html>413</html>', times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: 'x', code: 'restore_failed' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: 'x', code: 'restore_partial' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
    ]);
    const { wrapper, client } = hookWrapper('live');
    client.setQueryData(qk.users, []);
    const { result } = renderHook(() => useBackup(), { wrapper });
    const file = new File(['PK'], 'b.zip');
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ status: 400, code: 'restore_invalid' });
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ status: 413, kind: 'tooLarge' });
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ status: 500, code: 'restore_failed' });
    expect(client.getQueryState(qk.users)?.isInvalidated).toBe(false); // none of these changed (or may have changed) the data
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ status: 500, code: 'restore_partial' });
    expect(client.getQueryState(qk.users)?.isInvalidated).toBe(true); // the data WAS replaced
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ kind: 'forbidden' });
    expect(await rejection(result.current.actions.restore(file))).toMatchObject({ kind: 'rateLimit' });
    expect(result.current.restoring).toBe(false);
  });

  it('last backup: live = the newest system.backup audit event (filtered read, page size 1); none = null; mock = derived from the mock audit log', async () => {
    api = installFetchMock([{ url: '/api/admin/audit-log', body: fixtureBody('audit-log.backup') }]);
    const { result } = renderHook(() => useLastBackup(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(result.current.data).toMatchObject({ actor: 'app-token', filename: expect.stringMatching(/^cspm-backup-.*\.zip$/) });
    expect(api.callsTo('GET', '/api/admin/audit-log')[0]!.query.get('action')).toBe('system.backup');
    expect(api.callsTo('GET', '/api/admin/audit-log')[0]!.query.get('page_size')).toBe('1');
    api.restore();
    api = installFetchMock([{ url: '/api/admin/audit-log', body: { items: [], page: 1, page_size: 1, total: 0 } }]);
    const none = renderHook(() => useLastBackup(), { wrapper: hookWrapper('live').wrapper });
    await ready(none.result);
    expect(none.result.current.data).toBeNull();
    api.restore();
    api = installFetchMock([]);
    const mock = renderHook(() => useLastBackup(), { wrapper: hookWrapper('mock').wrapper });
    expect(mock.result.current.status).toBe('ready');
    expect(api.calls).toEqual([]);
  });
});

/* ================================================================== library */
describe('useLibrary', () => {
  const STATES: MockRoute = { url: '/api/list-states', body: fixtureBody('list-states') };
  const OUTPUTS: MockRoute = { url: '/api/list-outputs', body: fixtureBody('list-outputs') };

  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  it('the retention fact: 30 days is the DEFAULT of CLEANUP_DAYS (the mock shows it); live reads the real value from /api/health', () => {
    expect(LIBRARY_RETENTION_DEFAULT_DAYS).toBe(30);
  });

  it('live: retentionDays is the server value, null while unknown or when health fails or does not say', async () => {
    const days = async (health: MockRoute): Promise<number | null> => {
      api = installFetchMock([STATES, OUTPUTS, health]);
      const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
      await ready(result);
      if (health.status === 200 || health.status === undefined) await waitFor(() => expect(api.callsTo('GET', '/api/health').length).toBeGreaterThan(0));
      await new Promise((r) => setTimeout(r, 30));
      const value = result.current.retentionDays;
      api.restore();
      return value;
    };
    expect(await days({ url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: false, output_retention_days: 45 } })).toBe(45);
    expect(await days({ url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: false, output_retention_days: 0 } })).toBe(0);
    expect(await days({ url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: false } })).toBeNull();
    expect(await days({ url: '/api/health', status: 500, body: { error: 'x' } })).toBeNull();
  });

  it('mock: the mock files; delete, bulk delete, upload; no network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current.status).toBe('ready');
    const { states, outputs } = result.current.data!;
    expect(states.length).toBeGreaterThan(0);
    expect(outputs.length).toBeGreaterThan(0);
    await act(() => result.current.actions.remove(states[0]!));
    expect(result.current.data!.states).toHaveLength(states.length - 1);
    const out = await act(() => result.current.actions.removeMany([outputs[0]!, outputs[1]!]));
    expect(out.done).toHaveLength(2);
    await act(() => result.current.actions.upload([new File(['{}'], 'mine.json')]));
    expect(result.current.data!.states[0]).toMatchObject({ name: 'mine.json', origin: 'saved-state' });
    expect(api.calls).toEqual([]);
  });

  it('live: loading -> ready; states and outputs adapted; nothing but what the API returns', async () => {
    api = installFetchMock([STATES, OUTPUTS]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await ready(result);
    expect(result.current.data!.states).toHaveLength(4);
    expect(result.current.data!.outputs).toHaveLength(7);
    expect(result.current.data!.outputsTotal).toBe(7);
    expect(result.current.data!.states.find((s) => s.corrupted)).toBeDefined();
  });

  it('live: every page of the outputs is read (page_size 200) until the total is reached', async () => {
    const page = (n: number, count: number): OutputListResponse => ({ files: Array.from({ length: count }, (_, i) => ({ filename: `f-${n}-${i}.pdf`, size: 1, type: 'pdf' })), total: 450, page: n, page_size: 200 });
    api = installFetchMock([
      { url: '/api/list-outputs', body: (req: RecordedCall) => page(Number(req.query.get('page')), Number(req.query.get('page')) === 3 ? 50 : 200) },
      STATES,
    ]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(result.current.data!.outputs).toHaveLength(450);
    expect(api.callsTo('GET', '/api/list-outputs').map((c) => [c.query.get('page'), c.query.get('page_size')])).toEqual([['1', '200'], ['2', '200'], ['3', '200']]);
  });

  it('live: an error in either list is an error state with retry', async () => {
    api = installFetchMock([{ url: '/api/list-states', status: 500, body: { error: 'x' }, times: 1 }, STATES, OUTPUTS]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.refetch());
    await ready(result);
  });

  it('live delete: a state by id, an output by (encoded) file name; 404 and 403 are typed and the list re-reads either way', async () => {
    api = installFetchMock([
      { method: 'DELETE', url: '/api/delete-state/a1b2c3d4e5f6', body: { deleted: true } },
      { method: 'DELETE', url: '/api/delete-output/example%20report.pdf', body: { deleted: true } },
      { method: 'DELETE', url: '/api/delete-output/gone.pdf', status: 404, body: { error: 'File not found' } },
      { method: 'DELETE', url: '/api/delete-output/locked.pdf', status: 403, body: { error: 'Forbidden' } },
      ME_OFF, // a 403 makes the session layer re-read /api/me
      { url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: false } }, // the retention note reads it
      STATES,
      OUTPUTS,
    ]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    const file = (id: string, origin: 'saved-state' | 'generated') => ({ id, name: id, kind: 'pdf' as const, origin, sizeBytes: 1 });
    await act(() => result.current.actions.remove(file('a1b2c3d4e5f6', 'saved-state')));
    // the route path is matched on the raw (still encoded) URL by the mock: unmatched means the name was not encoded
    await act(() => result.current.actions.remove(file('example report.pdf', 'generated')));
    expect(api.unmatched).toEqual([]);
    expect(await rejection(result.current.actions.remove(file('gone.pdf', 'generated')))).toMatchObject({ kind: 'notFound' });
    expect(await rejection(result.current.actions.remove(file('locked.pdf', 'generated')))).toMatchObject({ kind: 'forbidden' });
    await waitFor(() => expect(api.callsTo('GET', '/api/list-states').length).toBeGreaterThan(2));
  });

  it('live bulk delete: single requests; a 429 ends the run with `remaining`; a 404 is isolated', async () => {
    const file = (n: number) => ({ id: `f${n}.pdf`, name: `f${n}.pdf`, kind: 'pdf' as const, origin: 'generated' as const, sizeBytes: 1 });
    api = installFetchMock([
      { method: 'DELETE', url: '/api/delete-output/f1.pdf', body: { deleted: true } },
      { method: 'DELETE', url: '/api/delete-output/f2.pdf', status: 404, body: { error: 'File not found' } },
      { method: 'DELETE', url: '/api/delete-output/f3.pdf', body: { deleted: true } },
      { method: 'DELETE', url: '/api/delete-output/f4.pdf', status: 429, body: { error: 'Rate limit exceeded' } },
      STATES,
      OUTPUTS,
    ]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    const progress: number[] = [];
    const out = await act(() => result.current.actions.removeMany([1, 2, 3, 4, 5, 6].map(file), { gapMs: 0, onProgress: (h) => progress.push(h) }));
    expect(out.done.map((f) => f.id)).toEqual(['f1.pdf', 'f3.pdf']);
    expect(out.failed.map((f) => [f.item.id, f.error.kind])).toEqual([['f2.pdf', 'notFound'], ['f4.pdf', 'rateLimit']]);
    expect(out.stopped).toMatchObject({ kind: 'rateLimit' });
    expect(out.remaining.map((f) => f.id)).toEqual(['f5.pdf', 'f6.pdf']);
    expect(progress).toEqual([1, 2, 3, 4]);
    expect(api.callsTo('DELETE', '/api/delete-output/f5.pdf')).toHaveLength(0);
  });

  it('live upload: one multipart POST per file under the `file` field; a non-JSON file is 400 `failed`, the rest go through', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/upload-state', status: 201, body: { id: 'a1b2c3d4e5f6', filename: 'state_a1b2c3d4e5f6.json' }, times: 1 },
      { method: 'POST', url: '/api/upload-state', status: 400, body: { error: 'Invalid JSON' }, times: 1 },
      { method: 'POST', url: '/api/upload-state', status: 201, body: { id: 'f6e5d4c3b2a1', filename: 'state_f6e5d4c3b2a1.json' }, times: 1 },
      STATES,
      OUTPUTS,
    ]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    const files = ['a.json', 'bad.json', 'c.json'].map((n) => new File(['{}'], n, { type: 'application/json' }));
    const out = await act(() => result.current.actions.upload(files, { gapMs: 0 }));
    expect(out.done.map((f) => f.name)).toEqual(['a.json', 'c.json']);
    expect(out.failed.map((f) => [f.item.name, f.error.status])).toEqual([['bad.json', 400]]);
    expect(api.callsTo('POST', '/api/upload-state').map((c) => (c.body as { file: File }).file.name)).toEqual(['a.json', 'bad.json', 'c.json']);
  });

  it('live download saves under the listed name for a state and the server name for an output; loadState returns the stored JSON', async () => {
    api = installFetchMock([
      { url: '/api/download-state/a1b2c3d4e5f6', body: { meta: { client: 'Example Client' }, findings: [] } },
      { url: '/api/download-output/example-report-he.pdf', body: new Uint8Array([37, 80, 68, 70]), headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename=example-report-he.pdf' } },
      STATES,
      OUTPUTS,
    ]);
    const { result } = renderHook(() => useLibrary(), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    const state = result.current.data!.states.find((s) => s.id === 'a1b2c3d4e5f6')!;
    const output = result.current.data!.outputs.find((o) => o.name === 'example-report-he.pdf')!;
    expect(await result.current.actions.loadState(state)).toEqual({ meta: { client: 'Example Client' }, findings: [] });
    const s = await act(() => result.current.actions.download(state, { save: false }));
    expect(s.filename).toBe('state_a1b2c3d4e5f6.json');
    const o = await act(() => result.current.actions.download(output));
    expect(o.filename).toBe('example-report-he.pdf');
    expect(o.blob.size).toBe(4);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });
});
