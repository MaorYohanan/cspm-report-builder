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

/** Machine codes the server sends (only `draft_exists` today); a code wins over the status kind. */
const BY_CODE: Readonly<Record<string, MessageKey>> = {
  draft_exists: 'scr.api.err.code.draft_exists',
};

export function errorMessageKey(error: Pick<ApiError, 'kind' | 'code'>): MessageKey {
  return (error.code ? BY_CODE[error.code] : undefined) ?? BY_KIND[error.kind];
}

/** Same for something caught as `unknown` (a thrown non-ApiError is a bug: shown as the generic message). */
export function messageKeyOf(e: unknown): MessageKey {
  return typeof e === 'object' && e !== null && 'kind' in e ? errorMessageKey(e as ApiError) : BY_KIND.unknown;
}
