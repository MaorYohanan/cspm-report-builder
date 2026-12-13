import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { qk } from '../api/queryKeys';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { meAs } from '../test/fixtures';
import { hookWrapper, rejection } from '../test/hookWrapper';
import { MOCK_WRONG_PASSWORD, useAccount } from './index';

let api: FetchMock;
afterEach(() => {
  api?.restore();
  vi.restoreAllMocks();
});

describe('useAccount().changePassword', () => {
  it('mock: the codes of the server, no network (the demo treats only MOCK_WRONG_PASSWORD as a wrong current password)', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useAccount(), { wrapper: hookWrapper('mock').wrapper });
    const change = result.current.changePassword;
    expect(await rejection(change({ current: MOCK_WRONG_PASSWORD, next: 'a-long-enough-pass' }))).toMatchObject({ status: 400, code: 'password_current_wrong', field: 'currentPassword' });
    expect(await rejection(change({ current: 'old-password-1', next: 'nine-char' }))).toMatchObject({ code: 'password_too_short', field: 'newPassword' });
    expect(await rejection(change({ current: 'old-password-1', next: 'dana.cohen@acme.example' }))).toMatchObject({ code: 'password_is_email', field: 'newPassword' });
    expect(await rejection(change({ current: 'old-password-1', next: 'I-am-DANA.COHEN-ok' }))).toMatchObject({ code: 'password_contains_email' });
    expect(await rejection(change({ current: 'same-password-12', next: 'same-password-12' }))).toMatchObject({ code: 'password_same', field: 'newPassword' });
    await expect(change({ current: 'old-password-1', next: 'a-long-enough-pass' })).resolves.toBeUndefined();
    expect(api.calls).toEqual([]);
  });

  it('live: POST /api/me/password {current_password, new_password}; the codes are typed with their form field; 423 account_locked has no field', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/me/password', body: { ok: true }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 400, body: { error: 'wrong', code: 'password_current_wrong' }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 400, body: { error: 'same', code: 'password_same' }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 423, body: { error: 'locked', code: 'account_locked' }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 400, body: { error: 'none', code: 'no_user' }, times: 1 },
      meAs('viewer'),
    ]);
    const { result } = renderHook(() => useAccount(), { wrapper: hookWrapper('live').wrapper });
    await act(() => result.current.changePassword({ current: 'old-password-1', next: 'a-long-enough-pass' }));
    expect(api.callsTo('POST', '/api/me/password')[0]!.body).toEqual({ current_password: 'old-password-1', new_password: 'a-long-enough-pass' });
    expect(await rejection(result.current.changePassword({ current: 'x', next: 'a-long-enough-pass' }))).toMatchObject({ status: 400, code: 'password_current_wrong', field: 'currentPassword' });
    expect(await rejection(result.current.changePassword({ current: 'x', next: 'x' }))).toMatchObject({ code: 'password_same', field: 'newPassword' });
    const locked = await rejection(result.current.changePassword({ current: 'x', next: 'a-long-enough-pass' }));
    expect(locked).toMatchObject({ status: 423, code: 'account_locked' });
    expect((locked as { field?: string }).field).toBeUndefined();
    expect(await rejection(result.current.changePassword({ current: '', next: 'a-long-enough-pass' }))).toMatchObject({ code: 'no_user' });
  });

  it('signOutOtherDevices: mock resolves with no network; live POSTs /api/me/sign-out-everywhere with no body and a typed 400 `no_user`', async () => {
    api = installFetchMock([]);
    const mock = renderHook(() => useAccount(), { wrapper: hookWrapper('mock').wrapper });
    await expect(mock.result.current.signOutOtherDevices()).resolves.toBeUndefined();
    expect(api.calls).toEqual([]);
    api.restore();
    api = installFetchMock([
      { method: 'POST', url: '/api/me/sign-out-everywhere', body: { ok: true }, times: 1 },
      { method: 'POST', url: '/api/me/sign-out-everywhere', status: 400, body: { error: 'none', code: 'no_user' }, times: 1 },
      meAs('viewer'),
    ]);
    const live = renderHook(() => useAccount(), { wrapper: hookWrapper('live').wrapper });
    await act(() => live.result.current.signOutOtherDevices());
    expect(api.callsTo('POST', '/api/me/sign-out-everywhere')).toHaveLength(1);
    expect(await rejection(live.result.current.signOutOtherDevices())).toMatchObject({ status: 400, code: 'no_user' });
  });

  it('live success invalidates the session query (has_password may have changed)', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/me/password', body: { ok: true } }, meAs('viewer')]);
    const { wrapper, client } = hookWrapper('live');
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useAccount(), { wrapper });
    await act(() => result.current.changePassword({ current: '', next: 'a-long-enough-pass' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: qk.session }));
  });
});
