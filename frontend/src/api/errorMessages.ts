import type { MessageKey } from '../i18n';
import type { ApiError, ApiErrorKind } from './errors';

/**
 * ApiError -> i18n key. The server's own text (Hebrew sentences) is NEVER shown: a screen shows
 * `t(errorMessageKey(error))` and, for validation errors, the field-level keys of its own form.
 */
const BY_KIND: Readonly<Record<ApiErrorKind, MessageKey>> = {
  unauthorized: 'scr.api.err.unauthorized',
  forbidden: 'scr.api.err.forbidden',
  notFound: 'scr.api.err.notFound',
  conflict: 'scr.api.err.conflict',
  validation: 'scr.api.err.validation',
  rateLimit: 'scr.api.err.rateLimit',
  tooLarge: 'scr.api.err.tooLarge',
  notConfigured: 'scr.api.err.notConfigured',
  network: 'scr.api.err.network',
  server: 'scr.api.err.server',
  unknown: 'scr.api.err.unknown',
};

/**
 * Machine codes: the two the server sends (`draft_exists`, and `duplicate` for exclude rules) plus the ones `api/serverErrors.ts` derives from
 * the server's sentences for the governance / admin routes. A code wins over the status kind.
 */
const BY_CODE: Readonly<Record<string, MessageKey>> = {
  draft_exists: 'scr.api.err.code.draft_exists',
  duplicate: 'scr.api.err.code.duplicate',
  rule_bad_field: 'scr.api.err.code.rule_bad_field',
  rule_bad_operator: 'scr.api.err.code.rule_bad_operator',
  pattern_empty: 'scr.api.err.code.pattern_empty',
  pattern_too_long: 'scr.api.err.code.pattern_too_long',
  pair_malformed: 'scr.api.err.code.pair_malformed',
  regex_unsafe: 'scr.api.err.code.regex_unsafe',
  user_invalid_email: 'scr.api.err.code.user_invalid_email',
  user_invalid_role: 'scr.api.err.code.user_invalid_role',
  user_exists: 'scr.api.err.code.user_exists',
  self_role_change: 'scr.api.err.code.self_role_change',
  self_delete: 'scr.api.err.code.self_delete',
  template_name_empty: 'scr.api.err.code.template_name_empty',
  template_title_empty: 'scr.api.err.code.template_title_empty',
  template_invalid_category: 'scr.api.err.code.template_invalid_category',
  template_invalid_severity: 'scr.api.err.code.template_invalid_severity',
  template_name_taken: 'scr.api.err.code.template_name_taken',
  restore_invalid: 'scr.api.err.code.restore_invalid',
  restore_failed: 'scr.api.err.code.restore_failed',
  restore_partial: 'scr.api.err.code.restore_partial',
};

export function errorMessageKey(error: Pick<ApiError, 'kind' | 'code'>): MessageKey {
  return (error.code ? BY_CODE[error.code] : undefined) ?? BY_KIND[error.kind];
}

/** Same for something caught as `unknown` (a thrown non-ApiError is a bug: shown as the generic message). */
export function messageKeyOf(e: unknown): MessageKey {
  return typeof e === 'object' && e !== null && 'kind' in e ? errorMessageKey(e as ApiError) : BY_KIND.unknown;
}
