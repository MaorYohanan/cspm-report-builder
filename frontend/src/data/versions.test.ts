import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { toApiError } from '../api/client';
import { classifyVersionError } from './versions';

const err = (status: number, error: string) => toApiError(status, { error });

describe('classifyVersionError: the server sends sentences, so the 409s are told apart by route + text', () => {
  it('save 409: the Hebrew "publish or delete the draft" sentence is draftExists; the English race is a conflict', () => {
    expect(classifyVersionError('save', err(409, 'יש לפרסם או למחוק את הטיוטה הקיימת לפני יצירת גרסה חדשה'))).toBe('draftExists');
    expect(classifyVersionError('save', err(409, 'Version conflict — please retry'))).toBe('conflict');
  });
  it('save with the machine code draft_exists (the scan start sends it) is draftExists', () => {
    expect(classifyVersionError('save', toApiError(409, { error: 'draft_exists', message: 'x' }))).toBe('draftExists');
  });
  it('save 400 is "no draft to update"', () => {
    expect(classifyVersionError('save', err(400, 'אין טיוטה לעדכון'))).toBe('noDraft');
  });
  it('delete 409: "published" vs (any other 409) scan running', () => {
    expect(classifyVersionError('delete', err(409, 'Cannot delete a published version'))).toBe('published');
    expect(classifyVersionError('delete', err(409, 'סריקה פעילה — המתן לסיומה לפני מחיקה'))).toBe('scanRunning');
  });
  it('publish 409 is alreadyPublished', () => {
    expect(classifyVersionError('publish', err(409, 'Version already published'))).toBe('alreadyPublished');
  });
  it('everything else (403, 404, 500, a non-ApiError) is "other": the generic message of its kind', () => {
    expect(classifyVersionError('delete', err(403, 'Forbidden'))).toBe('other');
    expect(classifyVersionError('save', err(500, 'x'))).toBe('other');
    expect(classifyVersionError('save', new Error('x'))).toBe('other');
    expect(classifyVersionError('save', new ApiError({ status: 0, kind: 'network', message: 'x' }))).toBe('other');
  });
});
