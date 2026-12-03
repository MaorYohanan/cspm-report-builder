// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../../test/fixtures';
import type { LegacyFinding } from '../../report/legacy';
import { runImport, type ImportRunResult } from '../pipeline';
import { WIZ_QUERY_TYPE_IDS, type ExistingFinding, type ImportPath, type WizItem, type WizNode, type WizQueryTypeId, type WizResolvedSubscription } from '../types';
import { createBuildApi } from './index';

/**
 * End to end: `runImport` with the REAL builders over the synthetic fixtures, both paths. The golden test proves parity with the legacy code case by case;
 * these tests state the properties of a whole import (counts, no duplicate titles, the cap and the Reference line, the Namespace line, re-import).
 */
const api = createBuildApi();
const RESOLVED: WizResolvedSubscription = { ids: [], externalIds: ['ext-001'], names: ['sub-001'] };

const fixtureItems = (qt: WizQueryTypeId): WizItem[] => fixtureBody<{ result: { nodes: WizNode[] } }>(`wiz.bulk-single.${qt}`).result.nodes.map((node) => ({ queryType: qt, node }));
const run = (path: ImportPath, items: WizItem[], existing: ExistingFinding[] = []): ImportRunResult => runImport({ path, items, existing, rules: [], subscription: 'sub-001', resolved: RESOLVED, complete: true }, api);
/** What `applyImport` leaves in the report. */
const apply = (existing: ExistingFinding[], r: ImportRunResult): ExistingFinding[] => {
  const removed = new Set(r.removedUids);
  const updates = new Map(r.updates.map((u) => [u.uid, u.finding]));
  const kept = existing.filter((e) => !removed.has(e.uid)).map((e) => ({ uid: e.uid, legacy: updates.get(e.uid) ?? e.legacy }));
  return [...kept, ...r.created.map((legacy, i) => ({ uid: `n${kept.length + i}`, legacy }))];
};
const titles = (list: ExistingFinding[]): string[] => list.map((e) => e.legacy.title.toLowerCase());
const cfg = (id: string, rule: string, res: string, over: WizNode = {}): WizItem => ({ queryType: 'configurationFindings', node: { id, severity: 'HIGH', rule: { id: `rule-${rule}`, name: rule }, resource: { name: res, type: 'BUCKET', subscription: { name: 'sub-001', externalId: 'ext-001' } }, ...over } });

describe('the synthetic fixtures through both paths', () => {
  for (const path of ['query', 'bulk'] as const) {
    for (const qt of WIZ_QUERY_TYPE_IDS.filter((t) => path === 'bulk' || t !== 'malwareFindings')) {
      it(`${path}: ${qt} imports, never throws, no duplicate titles, every finding is complete`, () => {
        const items = fixtureItems(qt);
        const r = run(path, items);
        expect(r.created.length).toBeGreaterThan(0);
        expect(r.counts.imported).toBe(r.created.length);
        const t = r.created.map((f) => f.title.toLowerCase());
        expect(new Set(t).size).toBe(t.length);
        for (const f of r.created) {
          expect(f.title, qt).not.toBe('');
          expect(f.technical.length, `${qt} ${f.title}`).toBeGreaterThan(0);
          expect(['critical', 'high', 'medium', 'low', 'info']).toContain(f.severity);
          expect(f.priority, 'the pipeline fills the default priority').not.toBe('');
          expect(f._sourceSubscription).toBe('sub-001');
          for (const bookkeeping of ['_wizRef', '_wizRefAlways']) expect(bookkeeping in f, `${bookkeeping} is consumed by capResourceLines`).toBe(false);
        }
      });
    }
  }

  it('all 12 types in one bulk run: one finding per rule group, a single End of Life finding, a stamped source id on each (the EOL aggregate has none, like legacy)', () => {
    const items = WIZ_QUERY_TYPE_IDS.flatMap(fixtureItems);
    const r = run('bulk', items);
    expect(r.created.filter((f) => f.title === 'רכיבים בסוף חיים (End of Life)')).toHaveLength(1);
    expect(r.created.filter((f) => f.category !== 'EOLM' || f.title !== 'רכיבים בסוף חיים (End of Life)').every((f) => typeof f._wizSourceId === 'string' && f._wizSourceId)).toBe(true);
    expect(new Set(titles(r.created.map((legacy, i) => ({ uid: String(i), legacy })))).size).toBe(r.created.length);
    expect(r.counts.skipped).toBe(0);
  });
});

describe('counts', () => {
  it('imported / consolidated / updated / skipped on a mixed run (bulk)', () => {
    const existing: ExistingFinding[] = [{ uid: 'u1', legacy: { ...api.buildSingle('configurationFindings', cfg('x', 'Existing rule', 'res-old').node, { path: 'bulk', subscription: '', resolved: null }), _wizSourceId: 'seen-1' } }];
    const items = [cfg('1', 'Rule A', 'r1'), cfg('2', 'Rule A', 'r2'), cfg('3', 'Rule A', 'r3'), cfg('4', 'Existing rule', 'res-new'), cfg('seen-1', 'Seen rule', 'r9'), cfg('5', 'Rule B', 'r5')];
    const r = run('bulk', items, existing);
    expect(r.counts).toMatchObject({ imported: 2, consolidated: 2, updated: 1, skipped: 1 });
    expect(r.updates).toHaveLength(1);
    expect(r.updates[0]?.finding.technical.find((l) => l.startsWith('Resource:'))).toBe('Resource: res-old, res-new');
  });

  it('a second bulk import of the same nodes skips everything (source ids), a second query import merges by title and creates nothing', () => {
    const items = [cfg('1', 'Rule A', 'r1'), cfg('2', 'Rule A', 'r2'), cfg('3', 'Rule B', 'r3')];
    const first = run('bulk', items);
    const report = apply([], first);
    const again = run('bulk', items, report);
    expect(again.counts).toMatchObject({ imported: 0, skipped: 3, updated: 0 });
    const queryAgain = run('query', items, report);
    expect(queryAgain.created).toHaveLength(0);
    expect(queryAgain.counts).toMatchObject({ imported: 0, updated: 2, skipped: 0 });
    const final = apply(report, queryAgain);
    expect(new Set(titles(final)).size).toBe(final.length);
  });

  it('start from an existing report with the same title: no duplicate titles after either path', () => {
    const existing: ExistingFinding[] = [{ uid: 'u1', legacy: api.buildSingle('configurationFindings', cfg('x', 'Rule A', 'res-old').node, { path: 'query', subscription: '', resolved: null }) }];
    for (const path of ['query', 'bulk'] as const) {
      const after = apply(existing, run(path, [cfg('1', 'rule a', 'r1'), cfg('2', 'Rule C', 'r2')], existing));
      expect(new Set(titles(after)).size, path).toBe(after.length);
      expect(after).toHaveLength(2);
    }
  });
});

describe('cap, Reference line, Namespace line', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => cfg(`c${i}`, 'Many resources rule', `res-${i}`));
  const pods = ['payments', 'billing', 'payments'].map((ns, i): WizItem => ({
    queryType: 'configurationFindings',
    node: { id: `p${i}`, severity: 'MEDIUM', rule: { id: 'rule-pod', name: 'Pod rule' }, resource: { name: `pod-${i}`, type: 'POD', nativeType: 'Pod', providerId: `arn:aws:eks:r:1:cluster/c/pod/${ns}/pod-${i}`, subscription: { name: 'sub-001' } } },
  }));

  for (const path of ['query', 'bulk'] as const) {
    it(`${path}: 12 resources of one rule -> one finding, 5 names + "ועוד 7...", the full list in _resources, the Reference line last`, () => {
      const r = run(path, twelve);
      expect(r.created).toHaveLength(1);
      const f = r.created[0] as LegacyFinding;
      expect(f.technical.find((l) => l.startsWith('Resource:'))).toBe('Resource: res-0, res-1, res-2, res-3, res-4 ועוד 7...');
      expect(f._resources).toHaveLength(12);
      expect(f.technical.at(-1)).toMatch(/^Reference: https:\/\/app\.wiz\.io\/findings\/configuration-findings\/cloud#/);
      expect(r.counts).toMatchObject({ imported: 1, consolidated: 11 });
    });

    it(`${path}: 5 resources are not capped and get no Reference line`, () => {
      const f = run(path, twelve.slice(0, 5)).created[0] as LegacyFinding;
      expect(f.technical.find((l) => l.startsWith('Resource:'))).toBe('Resource: res-0, res-1, res-2, res-3, res-4');
      expect(f.technical.some((l) => l.startsWith('Reference:'))).toBe(false);
      expect(f._resources).toBeUndefined();
    });

    it(`${path}: pods of two namespaces -> one Namespace line with both, right after Type`, () => {
      const f = run(path, pods).created[0] as LegacyFinding;
      expect(f.technical).toEqual(['Subscription: sub-001', 'Resource: pod-0, pod-1, pod-2', 'Type: Pod', 'Namespace: payments, billing']);
    });
  }

  it('an aggregated vulnerability finding always carries the Reference line (also under the cap)', () => {
    const items: WizItem[] = Array.from({ length: 7 }, (_, i) => ({ queryType: 'vulnerabilityFindings', node: { id: `v${i}`, name: `CVE-${i}`, severity: 'HIGH', vulnerableAsset: { name: `res-${i}`, subscriptionName: 'sub-001', subscriptionExternalId: 'ext-001' } } }));
    for (const path of ['query', 'bulk'] as const) {
      const r = run(path, items);
      expect(r.created).toHaveLength(1);
      expect(r.created[0]?.technical.at(-1)).toMatch(/^Reference: https:\/\/app\.wiz\.io\/findings\/vulnerability-findings/);
      expect(r.counts).toMatchObject({ imported: 1, consolidated: 6 });
    }
  });
});

describe('decision D4: malware from the manual query path uses the aggregator', () => {
  it('two nodes of one malware name -> ONE aggregated finding listing both hosts (legacy built an issue-shaped finding per rule group)', () => {
    const node = (id: string, res: string, path: string): WizItem => ({ queryType: 'malwareFindings', node: { id, name: 'Bad.Trojan', severity: 'HIGH', fileDetails: { path }, resource: { name: res, cloudAccount: { name: 'sub-001' } } } });
    const r = run('query', [node('m1', 'host-a', '/a'), node('m2', 'host-b', '/b')]);
    expect(r.created).toHaveLength(1);
    // (the legacy post-import `capResourceLines` re-splits the line on commas, so the host / path list reads "host-a, /a, host-b, /b"; golden-proven quirk)
    expect(r.created[0]?.technical).toContain('Affected Resources: host-a, /a, host-b, /b');
    expect(r.created[0]?.category).toBe('HSPM');
  });
});

describe('by-id (direct builder call)', () => {
  it('no filter, no merge, no cap: one finding per node, only the priority defaults', () => {
    const items = [cfg('1', 'Rule A', 'r1'), cfg('2', 'Rule A', 'r2')];
    const r = run('by-id', items);
    expect(r.created).toHaveLength(2);
    expect(r.created.every((f) => f.priority !== '' && !('_ruleKey' in f) && !('_sourceSubscription' in f))).toBe(true);
  });
});
