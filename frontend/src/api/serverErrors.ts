import { ApiError, isApiError } from './errors';

/**
 * The server sends a machine code only for `draft_exists` and `duplicate` (exclude rules); every other error is a sentence (English,
 * or ONE Hebrew sentence in a few places). The admin / governance routes need typed errors, so each endpoint function runs its failures
 * through one of the PURE classifiers below: `(status, message, code) -> {code?, field?}`. Classification is by the English sentence
 * prefixes read from the route code; where the only other possibility on a status is a Hebrew sentence, it is classified by
 * ELIMINATION (no Hebrew in the SPA code). An unrecognised sentence keeps the plain status-based `kind` and the generic message.
 *
 * `field` names are the FORM fields of the screen, not the API's: rules `type | operator | pattern`, users `email | role`,
 * templates `name | category | severity | title`.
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

/* ------------------------------------------------------------------ exclude rules (wiz.py ~884-1065) */
export const RULE_ERROR_CODES = ['duplicate', 'rule_bad_field', 'rule_bad_operator', 'pattern_empty', 'pattern_too_long', 'pair_malformed', 'regex_unsafe'] as const;
export type RuleErrorCode = (typeof RULE_ERROR_CODES)[number];

export const classifyRuleError: Classifier = (status, message, code) => {
  if (status === 409 && code === 'duplicate') return { code: 'duplicate', field: 'pattern' };
  if (status !== 400) return null;
  if (/^field must be one of/.test(message)) return { code: 'rule_bad_field', field: 'type' };
  if (/^operator must be one of/.test(message)) return { code: 'rule_bad_operator', field: 'operator' };
  if (message === 'pattern must be non-empty') return { code: 'pattern_empty', field: 'pattern' };
  if (/^pattern must be \W*500 characters/.test(message)) return { code: 'pattern_too_long', field: 'pattern' };
  if (/^\w+ pattern must be \{/.test(message)) return { code: 'pair_malformed', field: 'pattern' };
  // The only other 400 of these routes is the Hebrew "invalid or unsafe regular expression" sentence.
  return { code: 'regex_unsafe', field: 'pattern' };
};

/* ------------------------------------------------------------------ users (auth.py 128-200) */
export const USER_ERROR_CODES = ['user_invalid_email', 'user_invalid_role', 'user_exists', 'self_role_change', 'self_delete'] as const;
export type UserErrorCode = (typeof USER_ERROR_CODES)[number];

export const classifyUserError: Classifier = (status, message) => {
  if (status === 409 && message === 'User already exists') return { code: 'user_exists', field: 'email' };
  if (status !== 400) return null;
  if (message === 'Invalid email') return { code: 'user_invalid_email', field: 'email' };
  if (/^Role must be one of/.test(message)) return { code: 'user_invalid_role', field: 'role' };
  if (message === 'Cannot change your own role') return { code: 'self_role_change' };
  if (message === 'Cannot delete your own account') return { code: 'self_delete' };
  return null;
};

/* ------------------------------------------------------------------ organisation templates (auth.py 280-421) */
export const TEMPLATE_ERROR_CODES = ['template_name_empty', 'template_title_empty', 'template_invalid_category', 'template_invalid_severity', 'template_name_taken'] as const;
export type TemplateErrorCode = (typeof TEMPLATE_ERROR_CODES)[number];

export const classifyTemplateError: Classifier = (status, message) => {
  if (status === 409 && message === 'Template with this name already exists') return { code: 'template_name_taken', field: 'name' };
  if (status !== 400) return null;
  if (message === 'Name is required' || message === 'Name cannot be empty') return { code: 'template_name_empty', field: 'name' };
  if (message === 'Title is required' || message === 'Title cannot be empty') return { code: 'template_title_empty', field: 'title' };
  if (/^Category must be one of/.test(message)) return { code: 'template_invalid_category', field: 'category' };
  if (/^Severity must be one of/.test(message)) return { code: 'template_invalid_severity', field: 'severity' };
  return null;
};

/* ------------------------------------------------------------------ restore (admin.py restore()) */
/**
 * Every answer of POST /api/admin/restore, all Hebrew sentences without a code:
 *   400  no file / no file name / not a .zip / bad ZIP / missing or corrupt backup files / too many files / path traversal / symlink /
 *        uncompressed size over 500 MB / bad metadata                                  -> `restore_invalid` (nothing was changed)
 *   500  anything else                                                                  -> `restore_failed`
 *   500  "restore completed but the sequence reset failed": the DATA WAS RESTORED       -> `restore_partial`
 *   413  Flask's HTML page (body over 50 MB)                                            -> kind `tooLarge`, no code
 * `restore_failed` must never claim "rolled back": the unexpected-exception branch is not rolled back explicitly, and the sentence cannot
 * be told apart from the DB-error branch. Only `restore_partial` needs the Hebrew marker, written as escapes (no Hebrew in the SPA code).
 */
export const RESTORE_ERROR_CODES = ['restore_invalid', 'restore_failed', 'restore_partial'] as const;
export type RestoreErrorCode = (typeof RESTORE_ERROR_CODES)[number];

/** "completed, but" (the first words of the Hebrew sentence the server sends when only the sequence reset failed). */
const RESTORE_PARTIAL_MARKER = '\u05d4\u05d5\u05e9\u05dc\u05dd \u05d0\u05da';

export const classifyRestoreError: Classifier = (status, message) => {
  if (status === 400) return { code: 'restore_invalid' };
  if (status >= 500) return { code: message.includes(RESTORE_PARTIAL_MARKER) ? 'restore_partial' : 'restore_failed' };
  return null;
};
