import { describe, expect, it } from 'vitest';
import { adaptVersionDetail } from '../api/adapters';
import type { VersionDetailRaw } from '../api/types';
import { fixtureBody } from '../test/fixtures';
import { diffFindings, displaySeverity, riskDelta } from './versionDiff';

const f = (id: string, severity: string, title = `title ${id}`) => ({ id, title, severity });

describe('diffFindings (legacy computeDiff)', () => {
  it('added = target only, removed = baseline only, changed = same id with another severity, the rest unchanged', () => {
    const d = diffFindings([f('A', 'high'), f('B', 'low'), f('C', 'medium')], [f('A', 'critical'), f('C', 'medium'), f('D', 'low')]);
    expect(d.added.map((x) => x.id)).toEqual(['D']);
    expect(d.removed.map((x) => x.id)).toEqual(['B']);
    expect(d.changed.map((x) => x.id)).toEqual(['A']);
    expect(d.changed[0]!.fields).toEqual([{ field: 'severity', from: 'high', to: 'critical' }]);
    expect(d.unchanged).toBe(1);
  });

  it('compares severity case-insensitively and compares nothing else (a changed title is NOT a change)', () => {
    const d = diffFindings([f('A', 'High', 'old title')], [f('A', 'high', 'new title')]);
    expect(d.changed).toEqual([]);
    expect(d.unchanged).toBe(1);
  });

  it('ignores findings without an id; a repeated id keeps the last one', () => {
    const d = diffFindings([f('', 'low'), f('A', 'low'), f('A', 'high')], [f('', 'high'), f('A', 'high')]);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.changed).toEqual([]);
    expect(d.unchanged).toBe(1);
  });

  it('the id-counter caveat: the same finding renumbered between two scans is one resolved plus one added', () => {
    const d = diffFindings([f('CSPM-004', 'high', 'Open port')], [f('CSPM-007', 'high', 'Open port')]);
    expect(d.removed.map((x) => x.id)).toEqual(['CSPM-004']);
    expect(d.added.map((x) => x.id)).toEqual(['CSPM-007']);
  });

  it('identical lists have no differences; empty sides work', () => {
    const same = [f('A', 'low'), f('B', 'high')];
    expect(diffFindings(same, same)).toMatchObject({ added: [], removed: [], changed: [], unchanged: 2 });
    expect(diffFindings([], same).added).toHaveLength(2);
    expect(diffFindings(same, []).removed).toHaveLength(2);
  });

  it('a severity the UI cannot draw is shown as info, but still counts as a change against a real one', () => {
    expect(displaySeverity('')).toBe('info');
    expect(displaySeverity('critical')).toBe('critical');
    const d = diffFindings([f('A', '')], [f('A', 'low')]);
    expect(d.changed).toHaveLength(1);
  });
});

describe('riskDelta', () => {
  it('is target minus baseline, null when a score is missing', () => {
    expect(riskDelta(10, 4)).toBe(-6);
    expect(riskDelta(null, 4)).toBeNull();
    expect(riskDelta(10, undefined)).toBeNull();
  });
});

describe('on a recorded stored version (api/__fixtures__/versions.detail)', () => {
  it('reduces the real findings and a copy of the version diffs against it as a no-op', () => {
    const raw = fixtureBody<VersionDetailRaw>('versions.detail');
    const v = adaptVersionDetail('product-b', raw);
    expect(v.findings.length).toBe(raw.findings.length);
    expect(v.findings[0]).toEqual({ id: 'CSPM-001', title: 'Example finding 002', severity: 'high' });
    const same = diffFindings(v.findings, v.findings);
    expect(same.added).toEqual([]);
    expect(same.unchanged).toBe(new Set(v.findings.map((x) => x.id)).size);
  });
});
