import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../i18n';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { configureApiClient, resetApiClientState, toApiError } from './client';
import { createExcludeRule, createTemplate, createUser, deleteUser, restoreBackup, updateExcludeRule, updateTemplate, updateUser } from './endpoints';
import { errorMessageKey } from './errorMessages';
import { isApiError, type ApiError } from './errors';
import { RESTORE_ERROR_CODES, aiIssue, isAiRetryable, RULE_ERROR_CODES, TEMPLATE_ERROR_CODES, USER_ERROR_CODES, classifyRestoreError, classifyRuleError, classifyTemplateError, classifyUserError } from './serverErrors';

/*
 * The server sends `{error: "<sentence>", code: "<machine code>"}` on every failure of the exclude-rule, user, template and restore routes (BL-63):
 * `toApiError` puts the code on the ApiError, the classifier adds the FORM field of the screen. The sentence is never parsed.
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

describe('toApiError reads the machine code', () => {
  it('the `code` key wins; `error` stays the message; the old code-in-`error` form (draft_exists, duplicate) still works', () => {
    expect(toApiError(409, { error: 'User already exists', code: 'user_exists' })).toMatchObject({ code: 'user_exists', message: 'User already exists' });
    expect(toApiError(409, { error: 'draft_exists', message: 'sentence' })).toMatchObject({ code: 'draft_exists', message: 'sentence' });
    expect(toApiError(400, { error: 'A sentence with spaces' }).code).toBeUndefined();
    expect(toApiError(400, { error: 'A sentence', code: 'Not A Code' }).code).toBeUndefined();
  });

  it('a 400 that names its own field (too_long) carries it', () => {
    expect(toApiError(400, { error: 'Name must be at most 200 characters', code: 'too_long', field: 'name', limit: 200 })).toMatchObject({ code: 'too_long', field: 'name' });
    expect(toApiError(409, { error: 'x', code: 'duplicate', field: 'name' }).field).toBeUndefined();
  });
});

describe('classifyRuleError', () => {
  const rule = (status: number, code?: string) => classifyRuleError(status, 'sentence', code);

  it('maps every server code to the form field of the rule drawer', () => {
    expect(rule(400, 'rule_bad_field')).toEqual({ code: 'rule_bad_field', field: 'type' });
    expect(rule(400, 'rule_bad_operator')).toEqual({ code: 'rule_bad_operator', field: 'operator' });
    for (const code of ['pattern_empty', 'pattern_too_long', 'pair_malformed', 'regex_unsafe']) expect(rule(400, code)).toEqual({ code, field: 'pattern' });
    expect(rule(409, 'duplicate')).toEqual({ code: 'duplicate', field: 'pattern' });
  });

  it('an answer without a known code keeps the plain status kind (no sentence is parsed)', () => {
    expect(rule(400)).toBeNull();
    expect(rule(400, 'something_new')).toBeNull();
    expect(rule(404)).toBeNull();
    expect(rule(500)).toBeNull();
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
  it('maps the codes of auth.py', () => {
    expect(classifyUserError(400, 's', 'user_invalid_email')).toEqual({ code: 'user_invalid_email', field: 'email' });
    expect(classifyUserError(400, 's', 'user_invalid_role')).toEqual({ code: 'user_invalid_role', field: 'role' });
    expect(classifyUserError(409, 's', 'user_exists')).toEqual({ code: 'user_exists', field: 'email' });
    expect(classifyUserError(400, 's', 'self_role_change')).toEqual({ code: 'self_role_change' });
    expect(classifyUserError(400, 's', 'self_delete')).toEqual({ code: 'self_delete' });
    expect(classifyUserError(400, 's', 'last_admin')).toEqual({ code: 'last_admin' });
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
  it('maps the codes of auth.py', () => {
    expect(classifyTemplateError(400, 's', 'template_name_empty')).toEqual({ code: 'template_name_empty', field: 'name' });
    expect(classifyTemplateError(400, 's', 'template_title_empty')).toEqual({ code: 'template_title_empty', field: 'title' });
    expect(classifyTemplateError(400, 's', 'template_invalid_category')).toEqual({ code: 'template_invalid_category', field: 'category' });
    expect(classifyTemplateError(400, 's', 'template_invalid_severity')).toEqual({ code: 'template_invalid_severity', field: 'severity' });
    expect(classifyTemplateError(409, 's', 'template_name_taken')).toEqual({ code: 'template_name_taken', field: 'name' });
    expect(classifyTemplateError(400, 's', 'too_long')).toEqual({ code: 'too_long' }); // the field comes from the body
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
  it('the server codes are kept as they are', () => {
    for (const code of RESTORE_ERROR_CODES) expect(classifyRestoreError(code === 'restore_failed' || code === 'restore_partial' ? 500 : 400, 'x', code), code).toBeNull();
  });

  it('without a code the status decides: 400 -> restore_invalid, 5xx -> restore_failed (never "partial": it cannot be known)', () => {
    expect(classifyRestoreError(400, 'x', undefined)).toEqual({ code: 'restore_invalid' });
    expect(classifyRestoreError(500, 'x', undefined)).toEqual({ code: 'restore_failed' });
    expect(classifyRestoreError(502, 'Bad gateway', undefined)).toEqual({ code: 'restore_failed' });
  });

  it('401 / 403 / 413 / 429 stay plain status kinds (no code)', () => {
    for (const status of [401, 403, 413, 429]) expect(classifyRestoreError(status, 'x', undefined)).toBeNull();
  });

  it('every code has a catalogue message in both languages', () => {
    for (const code of RESTORE_ERROR_CODES) {
      const key = errorMessageKey({ kind: 'server', code });
      expect(key, code).toBe(`scr.api.err.code.${code}`);
      expect(messages.he[key], `he ${code}`).toBeTruthy();
      expect(messages.en[key], `en ${code}`).toBeTruthy();
    }
  });

  it('through the endpoint: coded bodies, the HTML 413 page and a codeless 5xx reach the caller typed', async () => {
    const file = new File(['zip'], 'backup.zip', { type: 'application/zip' });
    api = installFetchMock([
      { method: 'POST', url: '/api/admin/restore', status: 400, body: { error: 'sentence', code: 'restore_not_zip' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 400, body: { error: 'sentence', code: 'restore_invalid' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 413, body: '<!doctype html><title>413 Request Entity Too Large</title>', times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: 'sentence', code: 'restore_partial' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: 'sentence', code: 'restore_failed' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 500, body: { error: 'a sentence from an older server' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { method: 'POST', url: '/api/admin/restore', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
    ]);
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 400, kind: 'validation', code: 'restore_not_zip' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 400, kind: 'validation', code: 'restore_invalid' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 413, kind: 'tooLarge', code: undefined });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 500, kind: 'server', code: 'restore_partial' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 500, kind: 'server', code: 'restore_failed' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 500, kind: 'server', code: 'restore_failed' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 403, kind: 'forbidden' });
    expect(await errorOf(restoreBackup(file))).toMatchObject({ status: 429, kind: 'rateLimit' });
  });
});

describe('the endpoint functions refine real failures', () => {
  it('exclude rules: 400 pattern errors carry code + field, 409 duplicate keeps the existing rule in `body`', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 400, body: { error: 'pattern must be non-empty', code: 'pattern_empty' }, times: 1 },
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 409, body: { error: 'duplicate', code: 'duplicate', rule: { id: 4, field: 'title', operator: 'contains', pattern: 'x', active: true, created_at: null } }, times: 1 },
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

  it('users and templates: the server codes get their form field', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/users', status: 409, body: { error: 'User already exists', code: 'user_exists' } },
      { method: 'PATCH', url: '/api/users/1', status: 400, body: { error: 'Cannot change your own role', code: 'self_role_change' } },
      { method: 'PATCH', url: '/api/users/2', status: 400, body: { error: 'Cannot demote the last admin', code: 'last_admin' } },
      { method: 'DELETE', url: '/api/users/1', status: 400, body: { error: 'Cannot delete your own account', code: 'self_delete' } },
      { method: 'DELETE', url: '/api/users/2', status: 400, body: { error: 'Cannot delete the last admin', code: 'last_admin' } },
      { method: 'POST', url: '/api/admin/templates', status: 409, body: { error: 'Template with this name already exists', code: 'template_name_taken' } },
      { method: 'PATCH', url: '/api/admin/templates/3', status: 400, body: { error: 'Title cannot be empty', code: 'template_title_empty' } },
      { method: 'PATCH', url: '/api/admin/templates/4', status: 400, body: { error: 'Title must be at most 500 characters', code: 'too_long', field: 'title', limit: 500 } },
    ]);
    expect(await errorOf(createUser({ email: 'a@example.com', role: 'viewer' }))).toMatchObject({ kind: 'conflict', code: 'user_exists', field: 'email' });
    expect(await errorOf(updateUser(1, { role: 'viewer' }))).toMatchObject({ kind: 'validation', code: 'self_role_change' });
    expect(await errorOf(updateUser(2, { role: 'viewer' }))).toMatchObject({ kind: 'validation', code: 'last_admin' });
    expect(await errorOf(deleteUser(1))).toMatchObject({ kind: 'validation', code: 'self_delete' });
    const last = await errorOf(deleteUser(2));
    expect(last).toMatchObject({ kind: 'validation', code: 'last_admin' });
    expect(errorMessageKey(last)).toBe('scr.api.err.code.last_admin');
    expect(await errorOf(createTemplate({ name: 'n', category: 'CSPM', severity: 'low', title: 't' }))).toMatchObject({ kind: 'conflict', code: 'template_name_taken', field: 'name' });
    expect(await errorOf(updateTemplate(3, { title: '' }))).toMatchObject({ kind: 'validation', code: 'template_title_empty', field: 'title' });
    expect(await errorOf(updateTemplate(4, { title: 'x' }))).toMatchObject({ kind: 'validation', code: 'too_long', field: 'title' });
  });

  it('an old server (no code) leaves users and templates with the plain status kind', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/users', status: 409, body: { error: 'User already exists' } }]);
    expect(await errorOf(createUser({ email: 'a@example.com', role: 'viewer' }))).toMatchObject({ kind: 'conflict', code: undefined });
  });
});

describe('aiIssue (AI helper failures)', () => {
  const err = (status: number, body: unknown = { error: 'x' }) => toApiError(status, body);

  it('classifies by status; the server sentence is never parsed', () => {
    expect(aiIssue(err(501))).toBe('notConfigured');
    expect(aiIssue(err(429))).toBe('rateLimit');
    expect(aiIssue(err(502))).toBe('upstream');
    expect(aiIssue(err(500))).toBe('upstream');
    expect(aiIssue(err(400))).toBe('invalid');
    expect(aiIssue(err(403))).toBe('forbidden');
    expect(aiIssue(err(404))).toBe('notFound');
    expect(aiIssue(err(0))).toBe('network');
    expect(aiIssue(err(502, { error: 'All models rate limited. Last error: 429' }))).toBe('upstream');
  });

  it('an abort and an unrelated error', () => {
    expect(aiIssue(new DOMException('aborted', 'AbortError'))).toBe('aborted');
    expect(aiIssue(new Error('boom'))).toBe('unknown');
    expect(aiIssue('text')).toBe('unknown');
    expect(aiIssue(err(409))).toBe('unknown');
  });

  it('only transient issues are retryable', () => {
    expect(['rateLimit', 'upstream', 'network'].every((i) => isAiRetryable(i as never))).toBe(true);
    expect(['notConfigured', 'invalid', 'forbidden', 'aborted', 'unknown'].some((i) => isAiRetryable(i as never))).toBe(false);
  });
});
