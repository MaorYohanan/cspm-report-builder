import { ApiError, isApiError } from './errors';

/**
 * The server sends a machine `code` (additive, next to the unchanged `error` sentence) on every failure of the exclude-rule, user,
 * organisation-template and restore routes (BL-63): `toApiError` (client.ts) already puts it on the ApiError. The admin / governance
 * routes only need to know which FORM field a code belongs to, and a status-based fallback for an answer without a code (a proxy page,
 * an older server). Each endpoint function runs its failures through one of the PURE classifiers below:
 * `(status, message, code) -> {code?, field?}`. The sentence (`message`) is never parsed.
 *
 * `field` names are the FORM fields of the screen, not the API's: rules `type | operator | pattern`, users `email | role`,
 * templates `name | category | severity | title`. A code the server sends with its own `field` (`too_long`) keeps that field.
 */
export interface Refinement {
  code?: string;
  field?: string;
}

export type Classifier = (status: number, message: string, code: string | undefined) => Refinement | null;

/** Re-throws `e` as an ApiError carrying the refinement (a non-ApiError is re-thrown as is). */
export function refineError(e: unknown, classify: Classifier): never {
  if (!isApiError(e)) throw e;
  const r = classify(e.status, e.message, e.code);
  if (!r) throw e;
  const code = r.code ?? e.code;
  const field = r.field ?? e.field;
  throw new ApiError({ status: e.status, kind: e.kind, message: e.message, ...(code ? { code } : {}), ...(field ? { field } : {}), body: e.body });
}

/** Runs a request and refines its failure. */
export const refined = <T>(request: Promise<T>, classify: Classifier): Promise<T> => request.catch((e: unknown) => refineError(e, classify));

/** Builds a classifier from `code -> form field` (`null` = a code without a field). A code it does not know is left as the status kind. */
const byCode =
  (fields: Readonly<Record<string, string | null>>): Classifier =>
  (_status, _message, code) => {
    if (code === undefined || !(code in fields)) return null;
    const field = fields[code];
    return field ? { code, field } : { code };
  };

/* ------------------------------------------------------------------ exclude rules (wiz.py) */
export const RULE_ERROR_CODES = ['duplicate', 'rule_bad_field', 'rule_bad_operator', 'pattern_empty', 'pattern_too_long', 'pair_malformed', 'regex_unsafe'] as const;
export type RuleErrorCode = (typeof RULE_ERROR_CODES)[number];

export const classifyRuleError: Classifier = byCode({
  duplicate: 'pattern',
  rule_bad_field: 'type',
  rule_bad_operator: 'operator',
  pattern_empty: 'pattern',
  pattern_too_long: 'pattern',
  pair_malformed: 'pattern',
  regex_unsafe: 'pattern',
});

/* ------------------------------------------------------------------ users (auth.py) */
export const USER_ERROR_CODES = ['user_invalid_email', 'user_invalid_role', 'user_exists', 'self_role_change', 'self_delete', 'last_admin'] as const;
export type UserErrorCode = (typeof USER_ERROR_CODES)[number];

export const classifyUserError: Classifier = byCode({
  user_invalid_email: 'email',
  user_invalid_role: 'role',
  user_exists: 'email',
  self_role_change: null,
  self_delete: null,
  last_admin: null,
});

/* ------------------------------------------------------------------ passwords (auth.py: admin set + own change) */
/**
 * POST /api/users/<id>/password and POST /api/me/password. Form fields: `newPassword` (the policy and "same as now") and `currentPassword`.
 * `password_common` (400, the new password is on the common-password denylist: field `newPassword`), `throttled` (429, too many attempts: no field), `account_locked` (423 from /api/me/password after 5 wrong current passwords: locked 15 minutes), `no_user` (sign-in off) and `invalid_body`
 * belong to no field.
 */
export const PASSWORD_ERROR_CODES = [
  'password_too_short',
  'password_too_long',
  'password_is_email',
  'password_contains_email',
  'password_same',
  'password_current_wrong',
  'password_common',
  'account_locked',
  'throttled',
  'no_user',
  'invalid_body',
] as const;
export type PasswordErrorCode = (typeof PASSWORD_ERROR_CODES)[number];

export const classifyPasswordError: Classifier = byCode({
  password_too_short: 'newPassword',
  password_too_long: 'newPassword',
  password_is_email: 'newPassword',
  password_contains_email: 'newPassword',
  password_same: 'newPassword',
  password_current_wrong: 'currentPassword',
  password_common: 'newPassword',
  account_locked: null,
  throttled: null,
  no_user: null,
  invalid_body: null,
});

/* ------------------------------------------------------------------ organisation templates (auth.py) */
export const TEMPLATE_ERROR_CODES = ['template_name_empty', 'template_title_empty', 'template_invalid_category', 'template_invalid_severity', 'template_name_taken', 'too_long'] as const;
export type TemplateErrorCode = (typeof TEMPLATE_ERROR_CODES)[number];

/** `too_long` names its own field (`name` | `title`) in the response body: it is not repeated here. */
export const classifyTemplateError: Classifier = byCode({
  template_name_empty: 'name',
  template_title_empty: 'title',
  template_invalid_category: 'category',
  template_invalid_severity: 'severity',
  template_name_taken: 'name',
  too_long: null,
});

/* ------------------------------------------------------------------ restore (admin.py restore()) */
/**
 * Every answer of POST /api/admin/restore carries a code:
 *   400  `restore_no_file` (no file / no file name), `restore_not_zip` (not a .zip / a corrupt ZIP), `restore_invalid` (too many files, missing or
 *        corrupt backup files, path traversal, symlink, over 500 MB expanded, bad metadata)      -> nothing was changed
 *   500  `restore_failed`   failed on the server (row-count check, database error, unexpected). Never claim "rolled back"
 *   500  `restore_partial`  the DATA WAS RESTORED but the sequence reset failed
 *   413  Flask's HTML page (body over 50 MB): kind `tooLarge`, no code
 * Without a code (a proxy error page, an older server) the status decides: 400 -> `restore_invalid`, 5xx -> `restore_failed`.
 */
export const RESTORE_ERROR_CODES = ['restore_no_file', 'restore_not_zip', 'restore_invalid', 'restore_failed', 'restore_partial'] as const;
export type RestoreErrorCode = (typeof RESTORE_ERROR_CODES)[number];

export const classifyRestoreError: Classifier = (status, _message, code) => {
  if (code !== undefined && (RESTORE_ERROR_CODES as readonly string[]).includes(code)) return null;
  if (status === 400) return { code: 'restore_invalid' };
  if (status >= 500) return { code: 'restore_failed' };
  return null;
};

/* ------------------------------------------------------------------ AI helpers (ai.py, detect-duplicates) */
/**
 * What went wrong with an AI call, for ONE short message per case (the server sends sentences without a machine code and the SPA never parses them):
 *   notConfigured  501: no Gemini key on the server (the AI controls should have been hidden by the health flag)
 *   rateLimit      429: the app's own limiter (30 mutating requests / 60 s / IP); retry after a pause
 *   upstream       5xx (the route answers 502 when the model fails, is blocked, or ALL models are rate limited): retry later
 *   invalid        400: empty / too long / too many findings: the input, not the server
 *   forbidden      403 (role below editor); notFound 404 (e.g. an unknown product on detect-duplicates)
 *   network        the request did not reach the server;  aborted: the caller cancelled (no message)
 */
export type AiIssue = 'notConfigured' | 'rateLimit' | 'upstream' | 'invalid' | 'forbidden' | 'notFound' | 'network' | 'aborted' | 'unknown';

export function aiIssue(e: unknown): AiIssue {
  // A DOMException is not always an `Error` instance (jsdom / older engines): test the name only.
  if (!isApiError(e)) return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError' ? 'aborted' : 'unknown';
  switch (e.kind) {
    case 'notConfigured':
      return 'notConfigured';
    case 'rateLimit':
      return 'rateLimit';
    case 'server':
      return 'upstream';
    case 'validation':
      return 'invalid';
    case 'forbidden':
      return 'forbidden';
    case 'notFound':
      return 'notFound';
    case 'network':
      return 'network';
    default:
      return 'unknown';
  }
}

/** A failure worth offering "try again" for (the legacy remediation caller retried 429 and 502 up to three times). */
export const isAiRetryable = (issue: AiIssue): boolean => issue === 'rateLimit' || issue === 'upstream' || issue === 'network';

/* ------------------------------------------------------------------ Wiz import (wiz.py) */
/**
 * What went wrong with a Wiz call, for ONE short message per case (the routes answer `{error: <sentence>}` without a machine code; the sentence is never parsed):
 *   notConfigured  501: no WIZI_CLIENT_ID / WIZI_CLIENT_SECRET on the server
 *   upstream       502: Wiz failed, was unreachable or answered a GraphQL error (the by-id and ignore routes answer 502 for anything); any other 5xx but 500 (a proxy)
 *   internal       500: bulk-fetch-single's catch-all, or a bare Flask 500 (a credentials race): the server broke, not Wiz
 *   rateLimit      429: the app's own limiter (30 mutating requests / 60 s / IP; Wiz POSTs count), NOT a Wiz limit: the server sends no Retry-After
 *   invalid        400: no subscription for the bulk stage, an unknown type, no id, a bad UUID for ignore
 *   notFound       404: find-by-id matched nothing
 *   forbidden      403 (role below editor);  network: the request did not reach the server;  aborted: the caller cancelled (no message)
 */
export type WizIssue = 'notConfigured' | 'upstream' | 'internal' | 'rateLimit' | 'invalid' | 'notFound' | 'forbidden' | 'network' | 'aborted' | 'unknown';

export function wizIssue(e: unknown): WizIssue {
  if (!isApiError(e)) return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError' ? 'aborted' : 'unknown';
  switch (e.kind) {
    case 'notConfigured':
      return 'notConfigured';
    case 'rateLimit':
      return 'rateLimit';
    case 'validation':
      return 'invalid';
    case 'notFound':
      return 'notFound';
    case 'forbidden':
      return 'forbidden';
    case 'network':
      return 'network';
    case 'server':
      return e.status === 500 ? 'internal' : 'upstream';
    default:
      return 'unknown';
  }
}

/** Worth offering "try again" for: a pause fixes a 429, Wiz may recover, the network may return. A 500 / 400 / 404 will repeat. */
export const isWizRetryable = (issue: WizIssue): boolean => issue === 'rateLimit' || issue === 'upstream' || issue === 'network';

/** A failure that will repeat for every following request of a bulk run (the run stops, completed stages are kept): see `data/throttle.ts` `STOP_KINDS`. */
export const isWizRunStopper = (issue: WizIssue): boolean => issue === 'notConfigured' || issue === 'rateLimit' || issue === 'forbidden' || issue === 'network';
