import { describe, expect, it } from 'vitest';
import type { DocFinding } from './doc';
import { cloneFinding, formatNoteTime, insertAfter, needsRenumber, nextFindingId, noteInstant, renumberIds } from './findingEdit';

const ids = (...x: string[]) => x.map((id) => ({ id }));

describe('nextFindingId (legacy generateNextId)', () => {
  it('is one more than the highest number of the prefix, zero padded to 3', () => {
    expect(nextFindingId('CSPM', ids('CSPM-001', 'CSPM-007', 'EAPM-020'))).toBe('CSPM-008');
    expect(nextFindingId('EAPM', ids('CSPM-001'))).toBe('EAPM-001');
    expect(nextFindingId('', [])).toBe('CSPM-001');
  });
  it('does not reuse a gap, and does not mix prefixes that share letters', () => {
    expect(nextFindingId('CSPM', ids('CSPM-001', 'CSPM-003'))).toBe('CSPM-004');
    expect(nextFindingId('SECR', ids('SECRX-009'))).toBe('SECR-001');
  });
  it('goes past 999 without truncating', () => {
    expect(nextFindingId('CSPM', ids('CSPM-999'))).toBe('CSPM-1000');
  });
});

describe('renumberIds (legacy reorderFindingIds)', () => {
  it('numbers every category 001.. in list order and leaves odd ids alone', () => {
    const r = renumberIds(ids('CSPM-004', 'EAPM-009', 'CSPM-010', 'custom', 'EAPM-001'));
    expect(r.ids).toEqual(['CSPM-001', 'EAPM-001', 'CSPM-002', 'custom', 'EAPM-002']);
    expect(r.changed).toBe(4);
  });
  it('is idempotent and reports nothing to do for tidy ids', () => {
    const tidy = ids('CSPM-001', 'EAPM-001', 'CSPM-002');
    expect(renumberIds(tidy)).toEqual({ ids: ['CSPM-001', 'EAPM-001', 'CSPM-002'], changed: 0 });
    expect(needsRenumber(tidy)).toBe(false);
    expect(needsRenumber(ids('CSPM-002'))).toBe(true);
  });
  it('yields unique ids for unique input', () => {
    const r = renumberIds(ids('CSPM-050', 'CSPM-010', 'CSPM-030', 'VULN-003'));
    expect(new Set(r.ids).size).toBe(4);
  });
});

const finding = (over: Partial<DocFinding> = {}): DocFinding => ({
  uid: 'u1',
  id: 'CSPM-002',
  title: 'Synthetic',
  severity: 'high',
  category: 'CSPM',
  description: 'd',
  impact: 'i',
  technical: ['A: 1'],
  policies: [],
  recs: ['r'],
  priority: '',
  owner: 'Owner A',
  evidence: ['data:image/png;base64,QUJD'],
  exception: { active: true, reason: 'why', kind: 'acknowledge' },
  notes: [{ text: 'n', time: '1.1.2026 10:00' }],
  _ruleKey: 'k',
  _wizSourceId: 'src',
  extra: { custom: { deep: [1] } },
  ...over,
});

describe('cloneFinding (legacy duplicate)', () => {
  it('deep clones everything with a fresh uid and the next free id of the category', () => {
    const orig = finding();
    const copy = cloneFinding(orig, ids('CSPM-001', 'CSPM-002', 'CSPM-005', 'EAPM-001'), 'u2');
    expect(copy).toMatchObject({ uid: 'u2', id: 'CSPM-006', title: 'Synthetic', exception: { active: true, reason: 'why', kind: 'acknowledge' }, _ruleKey: 'k' });
    expect(copy.notes).toEqual(orig.notes);
    expect(copy.evidence).toEqual(orig.evidence);
    expect(copy._wizSourceId).toBeUndefined();
  });
  it('shares no mutable object with the original', () => {
    const orig = finding();
    const copy = cloneFinding(orig, ids('CSPM-002'), 'u2');
    expect(copy.technical).not.toBe(orig.technical);
    expect(copy.notes[0]).not.toBe(orig.notes[0]);
    expect(copy.exception).not.toBe(orig.exception);
    expect(copy.extra).not.toBe(orig.extra);
    (copy.extra.custom as { deep: number[] }).deep.push(2);
    expect((orig.extra.custom as { deep: number[] }).deep).toEqual([1]);
    expect(orig.id).toBe('CSPM-002');
  });
  it('uses the CATEGORY prefix, not the id prefix (legacy)', () => {
    expect(cloneFinding(finding({ id: 'LIVE-001', category: 'EAPM' }), ids('LIVE-001'), 'u2').id).toBe('EAPM-001');
  });
});

describe('insertAfter', () => {
  it('puts the copy right after the original, or at the end when it is gone', () => {
    const l = [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }];
    expect(insertAfter(l, 'b', { uid: 'x' }).map((f) => f.uid)).toEqual(['a', 'b', 'x', 'c']);
    expect(insertAfter(l, 'zzz', { uid: 'x' }).map((f) => f.uid)).toEqual(['a', 'b', 'c', 'x']);
  });
});

describe('notes time', () => {
  it('writes the legacy he-IL style text', () => {
    const t = formatNoteTime(new Date(2026, 11, 3, 14, 5));
    expect(t).toMatch(/2026/);
    expect(t).toMatch(/14:05/);
  });
  it('localises an ISO instant only; legacy text is shown as written', () => {
    expect(noteInstant('2026-12-03T14:05:00.000Z')).toBe('2026-12-03T14:05:00.000Z');
    expect(noteInstant('3.12.2026 14:05')).toBeNull();
    expect(noteInstant('')).toBeNull();
    expect(noteInstant('2026-99-99T00:00:00')).toBeNull();
  });
});
