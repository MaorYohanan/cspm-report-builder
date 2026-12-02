import { beforeEach, describe, expect, it } from 'vitest';
import { effectiveRole, useViewAs, viewAsOptions, VIEW_AS_KEY } from './viewAs';

beforeEach(() => {
  sessionStorage.clear();
  useViewAs.getState().set(null);
});

describe('view as: what the user may switch to', () => {
  it('an admin may view as admin, editor and viewer (highest first)', () => expect(viewAsOptions('admin')).toEqual(['admin', 'editor', 'viewer']));
  it('an editor may view as editor and viewer', () => expect(viewAsOptions('editor')).toEqual(['editor', 'viewer']));
  it('a viewer has only their own permission: nothing to switch to', () => expect(viewAsOptions('viewer')).toEqual(['viewer']));
  it('an unknown session offers nothing', () => expect(viewAsOptions(null)).toEqual([]));
});

describe('view as: the effective role never exceeds the real one', () => {
  it('no preview = the real role', () => expect(effectiveRole('admin', null)).toBe('admin'));
  it('a weaker preview applies', () => {
    expect(effectiveRole('admin', 'viewer')).toBe('viewer');
    expect(effectiveRole('admin', 'editor')).toBe('editor');
    expect(effectiveRole('editor', 'viewer')).toBe('viewer');
  });
  it('a stronger or equal preview is ignored (a demoted user cannot keep a stale admin view)', () => {
    expect(effectiveRole('editor', 'admin')).toBe('editor');
    expect(effectiveRole('viewer', 'admin')).toBe('viewer');
    expect(effectiveRole('admin', 'admin')).toBe('admin');
  });
  it('no session = no role', () => expect(effectiveRole(null, 'viewer')).toBeNull());
});

describe('view as: remembered for the tab only', () => {
  it('is stored in sessionStorage and cleared by null', () => {
    useViewAs.getState().set('viewer');
    expect(sessionStorage.getItem(VIEW_AS_KEY)).toBe('viewer');
    expect(localStorage.getItem(VIEW_AS_KEY)).toBeNull();
    useViewAs.getState().set(null);
    expect(sessionStorage.getItem(VIEW_AS_KEY)).toBeNull();
  });
});
