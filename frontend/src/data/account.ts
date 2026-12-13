import { useMemo } from 'react';
import { pickByMode, useDataMode } from '../api/dataMode';
import { changeMyPassword, signOutOtherDevices } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { useApiClient, useApiMutation } from '../api/queryClient';
import { invalidate } from '../api/queryKeys';
import { passwordPolicyError } from '../lib/password';
import { USERS } from '../mocks';
import { ME_ID } from '../screens/admin/_parts/users';

/**
 * The signed-in user's OWN account (profile menu). `POST /api/me/password` changes the password, or adds one to a Google-only account
 * (`current_password` is then ignored by the server). Failures: `password_current_wrong` (field `currentPassword`), `password_too_short` |
 * `password_too_long` | `password_is_email` | `password_contains_email` | `password_same` (field `newPassword`), 423 `account_locked` (5 wrong current
 * passwords: 15 minutes), `no_user` (sign-in off). Success re-reads /api/me
 * (`has_password` may have changed) and the audit log.
 */
export interface ChangePasswordInput {
  /** Ignored by the server when the user has no password yet. */
  current: string;
  next: string;
}

export interface AccountActions {
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  /** `POST /api/me/sign-out-everywhere`: ends every OTHER session of the signed-in user (this one stays). Audited (`user.sessions_revoked`). */
  signOutOtherDevices: () => Promise<void>;
}

/** MOCK only: the one current password the demo treats as wrong (any other is accepted), so the error is easy to show in a review. */
export const MOCK_WRONG_PASSWORD = 'wrong-password';

const mockReject = (code: string, field?: string): Promise<never> => Promise.reject(new ApiError({ status: 400, kind: 'validation', message: code, code, ...(field ? { field } : {}) }));

function useMockAccount(): AccountActions {
  return useMemo<AccountActions>(
    () => ({
      changePassword: ({ current, next }) => {
        // The mock signed-in admin always "has" a password (the profile menu asks for the current one).
        if (current === MOCK_WRONG_PASSWORD) return mockReject('password_current_wrong', 'currentPassword');
        const problem = passwordPolicyError(next, USERS.find((u) => u.id === ME_ID)?.email);
        if (problem) return mockReject(problem, 'newPassword');
        if (next === current) return mockReject('password_same', 'newPassword');
        return Promise.resolve();
      },
      signOutOtherDevices: () => Promise.resolve(),
    }),
    [],
  );
}

function useLiveAccount(): AccountActions {
  const qc = useApiClient();
  const { mutateAsync } = useApiMutation({
    mutationFn: (input: ChangePasswordInput) => changeMyPassword({ current_password: input.current, new_password: input.next }),
    onSuccess: () => invalidate.myPasswordChanged(qc),
  });
  const { mutateAsync: signOutOthers } = useApiMutation({ mutationFn: () => signOutOtherDevices(), onSuccess: () => invalidate.userChanged(qc) });
  return useMemo<AccountActions>(
    () => ({ changePassword: async (input) => void (await mutateAsync(input)), signOutOtherDevices: async () => void (await signOutOthers()) }),
    [mutateAsync, signOutOthers],
  );
}

/** Actions on the signed-in user's own account. */
export function useAccount(): AccountActions {
  const mode = useDataMode();
  const mock = useMockAccount();
  const live = useLiveAccount();
  return pickByMode(mode, mock, live);
}
