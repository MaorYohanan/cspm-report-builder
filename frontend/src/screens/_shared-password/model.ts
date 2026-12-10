import { errorMessageKey, messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import type { MessageKey, Params } from '../../i18n';
import { minLengthOf, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordPolicyError } from '../../lib/password';

/** The fields of the password dialogs (`newPassword` / `currentPassword` are also the form fields `classifyPasswordError` names). */
export type PasswordField = 'currentPassword' | 'newPassword' | 'confirm';

/** One message: an i18n key plus its parameters (the length limits). */
export interface PasswordMessage {
  key: MessageKey;
  params?: Params;
}

export type PasswordErrors = Partial<Record<PasswordField | 'form', PasswordMessage>>;

const limits = (min: number): Params => ({ min, max: PASSWORD_MAX_LENGTH });

/**
 * Client-side checks before any request: the current password when one is asked for, the server policy on the new one (the same codes and
 * messages the server would answer), and the confirmation (client only). Empty object = send it.
 */
export function checkPasswordForm(input: { current?: string; next: string; confirm: string; email?: string | null; needsCurrent?: boolean }): PasswordErrors {
  const errors: PasswordErrors = {};
  if (input.needsCurrent && !input.current) errors.currentPassword = { key: 'scr.password.currentEmpty' };
  const policy = passwordPolicyError(input.next, input.email);
  if (policy) errors.newPassword = { key: `scr.api.err.code.${policy}`, params: limits(PASSWORD_MIN_LENGTH) };
  else if (input.next !== input.confirm) errors.confirm = { key: 'scr.password.mismatch' };
  return errors;
}

/** A failed request -> the field it belongs to (`newPassword` / `currentPassword`) or the whole form; always our words, never the server's sentence. */
export function passwordErrorsFromApi(e: unknown): PasswordErrors {
  if (!isApiError(e)) return { form: { key: messageKeyOf(e) } };
  const message: PasswordMessage = { key: errorMessageKey(e), params: limits(minLengthOf(e.body)) };
  if (e.field === 'newPassword' || e.field === 'currentPassword') return { [e.field]: message };
  return { form: message };
}

/** The errors after the user edited `field`: its own message and the form-level one go (the rest stay until the next submit). Same object when nothing changes. */
export function clearPasswordError(prev: PasswordErrors, field: PasswordField): PasswordErrors {
  if (!prev[field] && !prev.form) return prev;
  const next = { ...prev };
  delete next[field];
  delete next.form;
  return next;
}
