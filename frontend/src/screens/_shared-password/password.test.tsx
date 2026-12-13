import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors';
import { translate, type MessageKey, type Params } from '../../i18n';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { MOCK_WRONG_PASSWORD } from '../../data';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { meAs } from '../../test/fixtures';
import { hookWrapper } from '../../test/hookWrapper';
import { SetPasswordDialog } from '../admin/_parts/SetPasswordDialog';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { checkPasswordForm, passwordErrorsFromApi } from './model';

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
const LIMITS = { min: 10, max: 128 };
let api: FetchMock | undefined;

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  localStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
  });
  initPrefs();
});
afterEach(() => {
  api?.restore();
  api = undefined;
  toast.dismiss();
  vi.restoreAllMocks();
});

const validation = (code: string, field?: string, extra: Record<string, unknown> = {}) =>
  new ApiError({ status: 400, kind: 'validation', message: 'שגיאה בעברית', code, ...(field ? { field } : {}), body: { error: 'שגיאה בעברית', code, ...extra } });

describe('password form model', () => {
  it('client checks: current (when asked), the server policy with min 10, then the confirmation', () => {
    expect(checkPasswordForm({ next: 'a-long-enough-pass', confirm: 'a-long-enough-pass' })).toEqual({});
    expect(checkPasswordForm({ next: 'ninechars', confirm: 'ninechars' }).newPassword).toEqual({ key: 'scr.api.err.code.password_too_short', params: LIMITS });
    expect(checkPasswordForm({ next: 'a-long-enough-pass', confirm: 'a-long-enough-pasS' }).confirm).toEqual({ key: 'scr.password.mismatch' });
    expect(checkPasswordForm({ next: ' Bob@Example.com ', confirm: 'x', email: 'bob@example.com' }).newPassword?.key).toBe('scr.api.err.code.password_is_email');
    expect(checkPasswordForm({ next: 'roberta@example.com', confirm: 'x', email: 'roberta@example.com' }).newPassword?.key).toBe('scr.api.err.code.password_is_email');
    expect(checkPasswordForm({ next: 'xx-roberta-2026', confirm: 'xx-roberta-2026', email: 'Roberta@example.com' }).newPassword?.key).toBe('scr.api.err.code.password_contains_email');
    expect(checkPasswordForm({ current: '', next: 'a-long-enough-pass', confirm: 'a-long-enough-pass', needsCurrent: true }).currentPassword).toEqual({ key: 'scr.password.currentEmpty' });
  });

  it('server failures: the field of the code, the min length the server reported, never the server sentence', () => {
    expect(passwordErrorsFromApi(validation('password_too_short', 'newPassword', { min_length: 14 }))).toEqual({ newPassword: { key: 'scr.api.err.code.password_too_short', params: { min: 14, max: 128 } } });
    expect(passwordErrorsFromApi(validation('password_current_wrong', 'currentPassword'))).toEqual({ currentPassword: { key: 'scr.api.err.code.password_current_wrong', params: LIMITS } });
    expect(passwordErrorsFromApi(new ApiError({ status: 423, kind: 'unknown', message: 'x', code: 'account_locked' }))).toEqual({ form: { key: 'scr.api.err.code.account_locked', params: LIMITS } });
    expect(passwordErrorsFromApi(validation('password_common', 'newPassword'))).toEqual({ newPassword: { key: 'scr.api.err.code.password_common', params: LIMITS } });
    expect(passwordErrorsFromApi(new ApiError({ status: 429, kind: 'rateLimit', message: 'x', code: 'throttled' }))).toEqual({ form: { key: 'scr.api.err.code.throttled', params: LIMITS } });
    expect(passwordErrorsFromApi(new ApiError({ status: 500, kind: 'server', message: 'x' }))).toEqual({ form: { key: 'scr.api.err.server', params: LIMITS } });
    expect(passwordErrorsFromApi(new Error('boom'))).toEqual({ form: { key: 'scr.api.err.unknown' } });
  });
});

/* ================================================================== admin: temporary password */
describe('SetPasswordDialog (admin)', () => {
  const USER = { id: '2', email: 'editor-a@example.com' };
  const box = (name: MessageKey) => screen.getByLabelText(T(name));
  const open = (onSubmit = vi.fn<(id: string, password: string) => Promise<void>>(() => Promise.resolve()), onClose = vi.fn()) => {
    const user = userEvent.setup();
    render(<SetPasswordDialog user={USER} onClose={onClose} onSubmit={onSubmit} />);
    return { user, onSubmit, onClose, dialog: screen.getByRole('dialog', { name: T('scr.password.set.title', { name: USER.email }) }) };
  };

  it('closed when there is no user', () => {
    render(<SetPasswordDialog user={null} onClose={() => undefined} onSubmit={() => Promise.resolve()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('password boxes: type=password, ltr, autocomplete new-password; the hint says at least 10; "Show passwords" reveals both', async () => {
    const { user, dialog } = open();
    for (const key of ['scr.password.set.new', 'scr.password.set.confirm'] as const) {
      expect(box(key)).toHaveAttribute('type', 'password');
      expect(box(key)).toHaveAttribute('dir', 'ltr');
      expect(box(key)).toHaveAttribute('autocomplete', 'new-password');
    }
    expect(within(dialog).getByText(T('scr.password.hint', { min: 10 }))).toBeInTheDocument();
    expect(within(dialog).getByText(T('scr.password.set.body'))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: T('scr.password.show') }));
    expect(box('scr.password.set.new')).toHaveAttribute('type', 'text');
    expect(box('scr.password.set.confirm')).toHaveAttribute('type', 'text');
  });

  it('client validation: too short, then the confirmation mismatch; nothing is sent', async () => {
    const { user, onSubmit, dialog } = open();
    await user.type(box('scr.password.set.new'), 'short');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    expect(await within(dialog).findByText(T('scr.api.err.code.password_too_short', LIMITS))).toBeInTheDocument();
    await user.type(box('scr.password.set.new'), '-but-longer-now');
    await user.type(box('scr.password.set.confirm'), 'something-else-entirely');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    expect(await within(dialog).findByText(T('scr.password.mismatch'))).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('success: sends the password, closes, and the toast says the user must choose their own at the next sign-in', async () => {
    const success = vi.spyOn(toast, 'success');
    const { user, onSubmit, onClose, dialog } = open();
    await user.type(box('scr.password.set.new'), 'temp-password-2026');
    await user.type(box('scr.password.set.confirm'), 'temp-password-2026');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith('2', 'temp-password-2026');
    expect(success).toHaveBeenCalledWith(T('scr.password.set.toast', { name: USER.email }), { description: T('scr.password.set.toastHint') });
  });

  it('server codes: the policy under the password field (min from the server), anything else in a banner; the dialog stays open', async () => {
    const onSubmit = vi
      .fn<(id: string, password: string) => Promise<void>>()
      .mockRejectedValueOnce(validation('password_contains_email', 'newPassword', { min_length: 10 }))
      .mockRejectedValueOnce(new ApiError({ status: 404, kind: 'notFound', message: 'Not found' }));
    const { user, onClose, dialog } = open(onSubmit);
    await user.type(box('scr.password.set.new'), 'temp-password-2026');
    await user.type(box('scr.password.set.confirm'), 'temp-password-2026');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    expect(await within(dialog).findByText(T('scr.api.err.code.password_contains_email'))).toBeInTheDocument();
    expect(box('scr.password.set.new')).toHaveAttribute('aria-invalid', 'true');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(T('scr.api.err.notFound'));
    expect(screen.queryByText('שגיאה בעברית')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* ================================================================== profile menu: own password */
describe('ChangePasswordDialog (profile menu)', () => {
  const box = (name: MessageKey) => screen.getByLabelText(T(name));
  const show = (props: { hasPassword: boolean; email?: string | null }, mode: 'live' | 'mock' = 'live') => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<ChangePasswordDialog open hasPassword={props.hasPassword} email={props.email ?? 'me@example.com'} onClose={onClose} />, { wrapper: hookWrapper(mode).wrapper });
    return { user, onClose, dialog: screen.getByRole('dialog') };
  };
  const fill = async (user: ReturnType<typeof userEvent.setup>, values: { current?: string; next: string; confirm?: string }) => {
    if (values.current !== undefined) await user.type(box('scr.password.change.current'), values.current);
    await user.type(box('scr.password.change.new'), values.next);
    await user.type(box('scr.password.change.confirm'), values.confirm ?? values.next);
  };

  it('closed when not open', () => {
    render(<ChangePasswordDialog open={false} hasPassword email={null} onClose={() => undefined} />, { wrapper: hookWrapper('live').wrapper });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('with a password: current (autocomplete current-password) + new + repeat; an empty current is caught before any request', async () => {
    api = installFetchMock([meAs('viewer', 'me@example.com')]);
    const { user, dialog } = show({ hasPassword: true });
    expect(dialog).toHaveAccessibleName(T('scr.password.change.title'));
    expect(box('scr.password.change.current')).toHaveAttribute('autocomplete', 'current-password');
    expect(box('scr.password.change.new')).toHaveAttribute('autocomplete', 'new-password');
    expect(box('scr.password.change.confirm')).toHaveAttribute('type', 'password');
    await fill(user, { next: 'a-long-enough-pass' });
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    expect(await within(dialog).findByText(T('scr.password.currentEmpty'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/me/password')).toHaveLength(0);
  });

  it('Google-only (no password yet): no current field, "Set a password", the server gets an empty current_password; success toast + close', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/me/password', body: { ok: true } }, meAs('viewer', 'me@example.com')]);
    const success = vi.spyOn(toast, 'success');
    const { user, onClose, dialog } = show({ hasPassword: false });
    expect(dialog).toHaveAccessibleName(T('scr.password.change.titleAdd'));
    expect(screen.queryByLabelText(T('scr.password.change.current'))).toBeNull();
    await fill(user, { next: 'a-long-enough-pass' });
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submitAdd') }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.callsTo('POST', '/api/me/password')[0]!.body).toEqual({ current_password: '', new_password: 'a-long-enough-pass' });
    expect(success).toHaveBeenCalledWith(T('scr.password.change.toastAdd'));
  });

  it('client checks: the e-mail and its name part are refused, the repeat must match', async () => {
    api = installFetchMock([meAs('viewer', 'me@example.com')]);
    const { user, dialog } = show({ hasPassword: true, email: 'roberta@example.com' });
    await fill(user, { current: 'old-password-1', next: 'my-roberta-pass' });
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    expect(await within(dialog).findByText(T('scr.api.err.code.password_contains_email'))).toBeInTheDocument();
    await user.clear(box('scr.password.change.new'));
    await user.type(box('scr.password.change.new'), 'a-long-enough-pass');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    expect(await within(dialog).findByText(T('scr.password.mismatch'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/me/password')).toHaveLength(0);
  });

  it('server codes: wrong current under the current field, "same" under the new one, 423 locked as a banner; then success', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/me/password', status: 400, body: { error: 'שגיאה בעברית', code: 'password_current_wrong' }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 400, body: { error: 'שגיאה בעברית', code: 'password_same' }, times: 1 },
      { method: 'POST', url: '/api/me/password', status: 423, body: { error: 'שגיאה בעברית', code: 'account_locked' }, times: 1 },
      { method: 'POST', url: '/api/me/password', body: { ok: true } },
      meAs('viewer', 'me@example.com'),
    ]);
    const success = vi.spyOn(toast, 'success');
    const { user, onClose, dialog } = show({ hasPassword: true });
    await fill(user, { current: 'old-password-1', next: 'a-long-enough-pass' });
    const submit = () => user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    await submit();
    expect(await within(dialog).findByText(T('scr.api.err.code.password_current_wrong'))).toBeInTheDocument();
    expect(box('scr.password.change.current')).toHaveAttribute('aria-invalid', 'true');
    await submit();
    expect(await within(dialog).findByText(T('scr.api.err.code.password_same'))).toBeInTheDocument();
    await submit();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(T('scr.api.err.code.account_locked'));
    expect(screen.queryByText('שגיאה בעברית')).toBeNull();
    await submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(success).toHaveBeenCalledWith(T('scr.password.change.toast'));
    expect(api.callsTo('POST', '/api/me/password').at(-1)!.body).toEqual({ current_password: 'old-password-1', new_password: 'a-long-enough-pass' });
  });

  it('mock mode: a demo with the same messages and no network (the hint names the one wrong current password)', async () => {
    api = installFetchMock([]);
    const { user, onClose, dialog } = show({ hasPassword: true, email: null }, 'mock');
    expect(within(dialog).getByText(T('scr.password.change.demoHint', { wrong: MOCK_WRONG_PASSWORD }))).toBeInTheDocument();
    await fill(user, { current: MOCK_WRONG_PASSWORD, next: 'a-long-enough-pass' });
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    expect(await within(dialog).findByText(T('scr.api.err.code.password_current_wrong'))).toBeInTheDocument();
    await user.clear(box('scr.password.change.current'));
    await user.type(box('scr.password.change.current'), 'old-password-1');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.calls).toEqual([]);
  });
});
