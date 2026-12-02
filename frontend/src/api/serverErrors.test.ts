import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../i18n';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { configureApiClient, resetApiClientState, toApiError } from './client';
import { createExcludeRule, createTemplate, createUser, deleteUser, restoreBackup, updateExcludeRule, updateTemplate, updateUser } from './endpoints';
import { errorMessageKey } from './errorMessages';
import { isApiError, type ApiError } from './errors';
import { RESTORE_ERROR_CODES, RULE_ERROR_CODES, TEMPLATE_ERROR_CODES, USER_ERROR_CODES, classifyRestoreError, classifyRuleError, classifyTemplateError, classifyUserError } from './serverErrors';

/*
 * Every sentence below is the EXACT text of the route code (wiz.py ~884-1065, auth.py 128-421, admin.py restore()). The classifier turns the
 * status + sentence into a machine `code` and a form `field`; a sentence it does not know keeps the plain status kind.
 */
let api: FetchMock;
afterEach(() => api?.restore());
beforeEach(() => {
  resetApiClientState();
  const restore = configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
  return restore;
});

const errorOf = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (e) {
    if (isApiError(e)) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
};

describe('classifyRuleError', () => {
  const rule = (status: number, message: string, code?: string) => classifyRuleError(status, message, code);

  it('maps the English validation sentences to a code and the form field', () => {
    expect(rule(400, "field must be one of ['category', 'path', 'title', 'title_namespace', 'title_path', 'title_resource']")).toEqual({ code: 'rule_bad_field', field: 'type' });
    expect(rule(400, "operator must be one of ['contains', 'regex', 'startsWith']")).toEqual({ code: 'rule_bad_operator', field: 'operator' });
    expect(rule(400, 'pattern must be non-empty')).toEqual({ code: 'pattern_empty', field: 'pattern' });
    expect(rule(400, 'pattern must be ≤500 characters')).toEqual({ code: 'pattern_too_long', field: 'pattern' });
    expect(rule(400, 'title_path pattern must be {"title": ..., "path": ...} with both non-empty')).toEqual({ code: 'pair_malformed', field: 'pattern' });
    expect(rule(400, 'title_namespace pattern must be {"title": ..., "namespace": ...} with both non-empty')).toEqual({ code: 'pair_malformed', field: 'pattern' });
  });

  it('the one other 400 is the Hebrew regex sentence: classified by elimination (no Hebrew in the SPA code)', () => {
    expect(rule(400, 'ביטוי רגולרי לא תקין או לא בטוח')).toEqual({ code: 'regex_unsafe', field: 'pattern' });
  });

  it('409 duplicate keeps the server code and points at the pattern field; other statuses are untouched', () => {
    expect(rule(409, 'duplicate', 'duplicate')).toEqual({ code: 'duplicate', field: 'pattern' });
    expect(rule(404, 'Rule not found')).toBeNull();
    expect(rule(500, 'Internal error')).toBeNull();
  });

  it('every code has a catalogue message in both languages', () => {
    for (const code of RULE_ERROR_CODES) {
      const key = errorMessageKey({ kind: 'validation', code });
      expect(key, code).toBe(`scr.api.err.code.${code}`);
      expect(messages.he[key], `he ${code}`).toBeTruthy();
      expect(messages.en[key], `en ${code}`).toBeTruthy();
    }
  });
});

describe('classifyUserError', () => {
  it('maps the sentences of auth.py', () => {
    expect(classifyUserError(400, 'Invalid email', undefined)).toEqual({ code: 'user_invalid_email', field: 'email' });
    expect(classifyUserError(400, 'Role must be one of: admin, editor, viewer', undefined)).toEqual({ code: 'user_invalid_role', field: 'role' });
    expect(classifyUserError(409, 'User already exists', undefined)).toEqual({ code: 'user_exists', field: 'email' });
    expect(classifyUserError(400, 'Cannot change your own role', undefined)).toEqual({ code: 'self_role_change' });
    expect(classifyUserError(400, 'Cannot delete your own account', undefined)).toEqual({ code: 'self_delete' });
    expect(classifyUserError(404, 'Not found', undefined)).toBeNull();
    expect(classifyUserError(400, 'something new', undefined)).toBeNull();
  });

  it('every code has a catalogue message in both languages', () => {
    for (const code of USER_ERROR_CODES) {
      const key = errorMessageKey({ kind: 'validation', code });
      expect(messages.he[key], `he ${code}`).toBeTruthy();
      expect(messages.en[key], `en ${code}`).toBeTruthy();
    }
  });
});

describe('classifyTemplateError', () => {
  it('maps the sentences of auth.py', () => {
    expect(classifyTemplateError(400, 'Name is required', undefined)).toEqual({ code: 'template_name_empty', field: 'name' });
    expect(classifyTemplateError(400, 'Name cannot be empty', undefined)).toEqual({ code: 'template_name_empty', field: 'name' });
    expect(classifyTemplateError(400, 'Title is required', undefined)).toEqual({ code: 'template_title_empty', field: 'title' });
    expect(classifyTemplateError(400, 'Title cannot be empty', undefined)).toEqual({ code: 'template_title_empty', field: 'title' });
    expect(classifyTemplateError(400, 'Category must be one of: CSPM, DSPM', undefined)).toEqual({ code: 'template_invalid_category', field: 'category' });
    expect(classifyTemplateError(400, 'Severity must be one of: critical, high', undefined)).toEqual({ code: 'template_invalid_severity', field: 'severity' });
    expect(classifyTemplateError(409, 'Template with this name already exists', undefined)).toEqual({ code: 'template_name_taken', field: 'name' });
    expect(classifyTemplateError(404, 'Not found', undefined)).toBeNull();
  });

  it('every code has a catalogue message in both languages', () => {
    for (const code of TEMPLATE_ERROR_CODES) {
      const key = errorMessageKey({ kind: 'validation', code });
      expect(messages.he[key], `he ${code}`).toBeTruthy();
      expect(messages.en[key], `en ${code}`).toBeTruthy();
    }
  });
});

describe('classifyRestoreError: every answer of POST /api/admin/restore', () => {
  // The Hebrew sentences of admin.py, as the server sends them (they are only ever INPUT of the classifier).
  const SENTENCES_400 = [
    'לא הועלה קובץ גיבוי',
    'שם קובץ חסר',
    'פורמט קובץ לא חוקי - נדרש קובץ ZIP',
    'קובץ ZIP מכיל יותר מדי קבצים (מקסימום: 100)',
    'חסרים קבצים נדרשים בגיבוי: findings.json',
    'שם קובץ לא חוקי בגיבוי: ../x',
    'גיבוי מכיל קישור סימבולי (לא נתמך): x',
    'גודל גיבוי גדול מדי (612.4 MB, מקסימום: 500 MB)',
    'מטא-דאטה של הגיבוי פגום או חסר',
    'מטא-דאטה של הגיבוי לא שלם',
    'קובץ users.json פגום או חסר',
    'קובץ ZIP פגום',
  ];
  const SENTENCES_500 = ['שחזור נכשל - אימות מספר שורות נכשל', 'שחזור נכשל - שגיאה במסד הנתונים', 'שחזור נכשל - שגיאה לא צפויה'];
  const PARTIAL = 'שחזור הושלם אך איפוס מספרים סידוריים נכשל';

  it('every 400 is restore_invalid (nothing was changed)', () => {
    for (const s of SENTENCES_400) expect(classifyRestoreError(400, s, undefined), s).toEqual({ code: 'restore_invalid' });
  });

  it('a 500 is restore_failed, except the one where the data WAS restored', () => {
    for (const s of SENTENCES_500) expect(classifyRestoreError(500, s, undefined), s).toEqual({ code: 'restore_failed' });
    expect(classifyRestoreError(500, PARTIAL, undefined)).toEqual({ code: 'restore_partial' });
    expect(classifyRestoreError(502, 'Bad gateway', undefined)).toEqual({ code: 'restore_failed' });
  });

  it('413 / 403 / 429 stay plain status kinds (no code)', () => {
    for (const status of [401, 403, 413, 429]) expect(classifyRestoreError(status, 'x', undefined)).toBeNull();
  });

  it('every code has a catalogue message in both languages', () => {
    for (const code of RESTORE_ERROR_CODES) {
      const key = errorMessageKey({ kind: 'server', code });
      expect(messages.he[key], `he ${code}`).toBeTruthy();
      expect(messages.en[key], `en ${code}`).toBeTruthy();
    }
  });

  it('through the endpoint: a 400 body, the HTML 413 page and the partial 500 reach the caller typed', async () => {
    const file = new File(['zip'], 'backup.zip', { type: 'application/zip' });
    api = installFetchMock([
      { method: 'POST', url: '/api/admin/restore', status: 400, body: { error: SENTENCES_400[8] }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 413, body: '<!doctype html><title>413 Request Entity Too Large</title>', times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: PARTIAL }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: SENTENCES_500[2] }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
    ]);
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 400, kind: 'validation', code: 'restore_invalid' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 413, kind: 'tooLarge', code: undefined });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 500, kind: 'server', code: 'restore_partial' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 500, kind: 'server', code: 'restore_failed' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 403, kind: 'forbidden' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 429, kind: 'rateLimit' });
  });
});

describe('the endpoint functions refine real failures', () => {
  it('exclude rules: 400 pattern errors carry code + field, 409 duplicate keeps the existing rule in `body`', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 400, body: { error: 'pattern must be non-empty' }, times: 1 },
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 409, body: { error: 'duplicate', rule: { id: 4, field: 'title', operator: 'contains', pattern: 'x', active: true, created_at: null } }, times: 1 },
      { method: 'PUT', url: '/api/wizi/exclude-rules/4', status: 404, body: { error: 'Rule not found' } },
    ]);
    const body = { field: 'title' as const, operator: 'contains' as const, pattern: '' };
    const empty = await errorOf(createExcludeRule(body));
    expect(empty).toMatchObject({ kind: 'validation', code: 'pattern_empty', field: 'pattern' });
    expect(errorMessageKey(empty)).toBe('scr.api.err.code.pattern_empty');
    const dup = await errorOf(createExcludeRule({ ...body, pattern: 'x' }));
    expect(dup).toMatchObject({ kind: 'conflict', code: 'duplicate', field: 'pattern', body: { rule: { id: 4 } } });
    expect(await errorOf(updateExcludeRule(4, { active: true }))).toMatchObject({ kind: 'notFound' });
  });

  it('users and templates: the sentences become codes', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/users', status: 409, body: { error: 'User already exists' } },
      { method: 'PATCH', url: '/api/users/1', status: 400, body: { error: 'Cannot change your own role' } },
      { method: 'DELETE', url: '/api/users/1', status: 400, body: { error: 'Cannot delete your own account' } },
      { method: 'POST', url: '/api/admin/templates', status: 409, body: { error: 'Template with this name already exists' } },
      { method: 'PATCH', url: '/api/admin/templates/3', status: 400, body: { error: 'Title cannot be empty' } },
    ]);
    expect(await errorOf(createUser({ email: 'a@example.com', role: 'viewer' }))).toMatchObject({ kind: 'conflict', code: 'user_exists', field: 'email' });
    expect(await errorOf(updateUser(1, { role: 'viewer' }))).toMatchObject({ kind: 'validation', code: 'self_role_change' });
    expect(await errorOf(deleteUser(1))).toMatchObject({ kind: 'validation', code: 'self_delete' });
    expect(await errorOf(createTemplate({ name: 'n', category: 'CSPM', severity: 'low', title: 't' }))).toMatchObject({ kind: 'conflict', code: 'template_name_taken', field: 'name' });
    expect(await errorOf(updateTemplate(3, { title: '' }))).toMatchObject({ kind: 'validation', code: 'template_title_empty', field: 'title' });
  });

  it('toApiError alone does not know these sentences (the refinement is the endpoint functions\' job)', () => {
    expect(toApiError(409, { error: 'User already exists' }).code).toBeUndefined();
  });
});
