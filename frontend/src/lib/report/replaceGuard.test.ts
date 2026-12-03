import { describe, expect, it } from 'vitest';
import { blankMeta } from './defaults';
import type { DocFormDraft } from './doc';
import { BASELINE_KEY, clearBaseline, metaHasWork, readBaseline, replaceReason, writeBaseline } from './replaceGuard';
import type { StorageLike } from './persistence';

const input = (over: Partial<Parameters<typeof replaceReason>[0]> = {}): Parameters<typeof replaceReason>[0] => ({
  meta: blankMeta('03/12/2026'),
  findings: [],
  formDraft: null,
  hash: 'h-now',
  baseline: null,
  defaults: null,
  ...over,
});
const draft = (over: Partial<DocFormDraft> = {}): DocFormDraft => ({ editingIndex: null, id: '', title: '', severity: 'medium', category: '', description: '', impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [], extra: {}, ...over });

describe('replace guard: when does replacing the working report ask?', () => {
  it('never asks for a blank report (date, version and language are automatic)', () => {
    expect(replaceReason(input())).toBeNull();
  });

  it('a report holding only the profile defaults is blank; an edit beyond them is work', () => {
    const defaults = { consultant: 'Synthetic Consultant', orgName: 'Synthetic Org' };
    const withProfile = { ...blankMeta(), ...defaults };
    expect(replaceReason(input({ meta: withProfile, defaults }))).toBeNull();
    expect(replaceReason(input({ meta: { ...withProfile, client: 'Synthetic Client' }, defaults }))).toBe('nonEmpty');
    expect(replaceReason(input({ meta: { ...withProfile, orgName: 'Changed' }, defaults }))).toBe('nonEmpty');
  });

  it('findings never saved or loaded here: nonEmpty; the same findings after a save: no question; edited since: unsaved', () => {
    const findings = [{}];
    expect(replaceReason(input({ findings }))).toBe('nonEmpty');
    expect(replaceReason(input({ findings, baseline: 'h-now' }))).toBeNull();
    expect(replaceReason(input({ findings, baseline: 'h-old' }))).toBe('unsaved');
  });

  it('a half-typed finding form is work even when the report equals its baseline', () => {
    expect(replaceReason(input({ formDraft: draft({ title: 'Typing' }), baseline: 'h-now' }))).toBe('unsaved');
    expect(replaceReason(input({ formDraft: draft() }))).toBeNull();
  });

  it('a cover image counts as work', () => {
    expect(metaHasWork({ ...blankMeta(), coverImage: 'data:image/png;base64,AAAA' }, null)).toBe(true);
  });
});

describe('baseline storage', () => {
  const memory = (): StorageLike & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };

  it('round trips, ignores garbage, clears', () => {
    const s = memory();
    expect(readBaseline(s)).toBeNull();
    expect(writeBaseline(s, 'abc')).toBe(true);
    expect(readBaseline(s)).toBe('abc');
    s.data.set(BASELINE_KEY, '{nope');
    expect(readBaseline(s)).toBeNull();
    s.data.set(BASELINE_KEY, JSON.stringify({ v: 2, hash: 'x' }));
    expect(readBaseline(s)).toBeNull();
    writeBaseline(s, 'abc');
    clearBaseline(s);
    expect(readBaseline(s)).toBeNull();
  });

  it('a throwing storage never throws: the baseline is just absent (the guard then asks more, never less)', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readBaseline(broken)).toBeNull();
    expect(writeBaseline(broken, 'abc')).toBe(false);
    expect(() => clearBaseline(broken)).not.toThrow();
  });
});
