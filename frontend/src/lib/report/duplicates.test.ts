import { describe, expect, it } from 'vitest';
import { countLivePairs, indexById, matchPair, savedTitle, type DuplicatePairLike } from './duplicates';

const pair = (idA: string, idB: string, titleA = 'A title', titleB = 'B title'): DuplicatePairLike => ({ idA, idB, a: { id: idA, title: titleA }, b: { id: idB, title: titleB } });
const live = [
  { id: 'CSPM-001', title: 'A title' },
  { id: 'CSPM-002', title: 'B title' },
];

describe('matchPair (id AND title)', () => {
  const byId = indexById(live);
  it('is live only when both ids exist and both titles still equal the saved ones (whitespace aside)', () => {
    expect(matchPair(pair('CSPM-001', 'CSPM-002'), byId)).toMatchObject({ status: 'live', a: { id: 'CSPM-001' }, b: { id: 'CSPM-002' } });
    expect(matchPair(pair('CSPM-001', 'CSPM-002', '  A title ', 'B title'), byId).status).toBe('live');
  });
  it('is stale when a finding was deleted (missing) or its id now belongs to another finding (changed)', () => {
    expect(matchPair(pair('CSPM-001', 'CSPM-009'), byId)).toEqual({ status: 'stale', reason: 'missing' });
    expect(matchPair(pair('CSPM-001', 'CSPM-002', 'A title', 'Renamed since'), byId)).toEqual({ status: 'stale', reason: 'changed' });
    expect(matchPair(pair('CSPM-001', 'CSPM-002', 'Other A', 'B title'), byId)).toEqual({ status: 'stale', reason: 'changed' });
  });
  it('is stale for a finding without an id or a pair of one finding with itself', () => {
    expect(matchPair(pair('', 'CSPM-002'), byId).status).toBe('stale');
    expect(matchPair(pair('CSPM-001', 'CSPM-001'), byId).status).toBe('stale');
  });
  it('reads the saved title only from a string', () => {
    expect(savedTitle({ title: ' x ' })).toBe('x');
    expect(savedTitle({ title: 5 })).toBe('');
    expect(savedTitle({})).toBe('');
  });
});

describe('countLivePairs', () => {
  it('counts only the pairs that can still be acted on', () => {
    expect(countLivePairs([pair('CSPM-001', 'CSPM-002'), pair('CSPM-001', 'CSPM-009'), pair('CSPM-002', 'CSPM-001', 'B title', 'A title')], live)).toBe(2);
    expect(countLivePairs([], live)).toBe(0);
    expect(countLivePairs([pair('CSPM-001', 'CSPM-002')], [])).toBe(0);
  });
  it('indexById keeps the first finding of a repeated id', () => {
    expect(indexById([{ id: 'X', title: '1' }, { id: 'X', title: '2' }]).get('X')?.title).toBe('1');
  });
});
