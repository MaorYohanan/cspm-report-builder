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
