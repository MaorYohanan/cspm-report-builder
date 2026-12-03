// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LegacyFinding } from '../report/legacy';
import { PROFILES, runImport } from './pipeline';
import { createTestBuildApi, existingFinding, make } from './testkit';
import type { ExistingFinding, ImportInput, ImportPath, WizItem, WizRuleInput } from './types';

/** Orchestration tests: the pipeline with the TEST DOUBLE of the builders (what is grouped, skipped, merged, counted and post-processed). */

const base = (path: ImportPath, items: WizItem[], over: Partial<ImportInput> = {}): ImportInput => ({ path, items, existing: [], rules: [], subscription: 'sub-001', resolved: null, complete: true, ...over });
const ids = (f: LegacyFinding): string[] => f._testNodes as string[];
const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === 'object') {
    Object.freeze(v);
    for (const x of Object.values(v as object)) deepFreeze(x);
  }
  return v;
};
const issueWith = (id: string, ruleId: string | null, name: string): WizItem => ({ queryType: 'issues', node: { id, severity: 'HIGH', sourceRules: ruleId === null ? [] : [{ id: ruleId, name }], description: ruleId === null ? name : '', entitySnapshot: { name: `example-resource-${id}` } } });

describe('profiles (the legacy path differences, one table)', () => {
  it('query and bulk differ exactly where the legacy code did; by-id switches everything off', () => {
    expect(PROFILES.query).toMatchObject({ skipBySourceId: false, stampSourceId: false, eol: 'eol-only', eolMergesIntoExisting: false, vpcFirewall: false, malware: true, filters: true });
    expect(PROFILES.bulk).toMatchObject({ skipBySourceId: true, stampSourceId: true, eol: 'with-inventory', eolMergesIntoExisting: true, vpcFirewall: true, malware: true, filters: true });
    expect(PROFILES['by-id']).toMatchObject({ filters: false, titleMerge: false, premergeSecr: false, skipBySourceId: false, capResources: false, stampMemoryKeys: false, vulnAggregateOver: null, eol: null, malware: false });
  });
});

describe('VULN aggregation (> 5)', () => {
  const six = Array.from({ length: 6 }, (_, i) => make.vuln(`v${i + 1}`, `CVE-2026-100${i}`, `example-resource-00${i + 1}`));

  it('query: six nodes become ONE aggregate, no source id', () => {
    const api = createTestBuildApi();
    const r = runImport(base('query', six), api);
    expect(r.created).toHaveLength(1);
    expect(r.created[0]!.title).toBe('Multiple vulnerabilities with high and above severity');
    expect(r.created[0]!._wizSourceId).toBeUndefined();
    expect(r.counts).toMatchObject({ imported: 1, consolidated: 5, updated: 0, skipped: 0 });
    expect(api.callsOf('aggregateVuln')[0]!.nodeIds).toHaveLength(6);
  });

  it('bulk: the same aggregate carries the first node id; nodes already imported are skipped but the count of 6 decided the aggregation', () => {
    const existing: ExistingFinding[] = [existingFinding('u1', 'Something else', { _wizSourceId: 'v1' })];
    const api = createTestBuildApi();
    const r = runImport(base('bulk', six, { existing }), api);
    expect(r.created).toHaveLength(1);
    expect(r.created[0]!._wizSourceId).toBe('v2'); // first of the NEW nodes
    expect(r.counts).toMatchObject({ imported: 1, consolidated: 4, skipped: 1 });
    expect(api.callsOf('aggregateVuln')[0]!.nodeIds).toEqual(['v2', 'v3', 'v4', 'v5', 'v6']);
  });

  it('bulk: when every node was already imported nothing is built', () => {
    const existing: ExistingFinding[] = six.map((v, i) => existingFinding(`u${i}`, `T${i}`, { _wizSourceId: String(v.node.id) }));
    const r = runImport(base('bulk', six, { existing }), createTestBuildApi());
    expect(r.created).toEqual([]);
    expect(r.counts.skipped).toBe(6);
  });

  it('five nodes are NOT aggregated: one finding per CVE', () => {
    for (const path of ['query', 'bulk'] as const) {
      const r = runImport(base(path, six.slice(0, 5)), createTestBuildApi());
      expect(r.created).toHaveLength(5);
      expect(r.created.every((f) => f.title.startsWith('CVE-'))).toBe(true);
    }
  });

  it('by-id never aggregates', () => {
    const api = createTestBuildApi();
    const r = runImport(base('by-id', six), api);
    expect(r.created).toHaveLength(6);
    expect(api.callsOf('aggregateVuln')).toEqual([]);
  });
});

describe('EOL aggregation', () => {
  const items = [make.eol('o1', 'example-runtime', 'example-resource-001'), make.eol('o2', 'example-runtime', 'example-resource-002'), make.inventory('n1', 'Example inventory rule', 'example-resource-003')];

  it('query: EOL is ONE aggregate, inventory stays an ordinary rule-id group', () => {
    const api = createTestBuildApi();
    const r = runImport(base('query', items), api);
    expect(r.created.map((f) => f.title)).toEqual(['רכיבים בסוף חיים (End of Life)', 'Example inventory rule']);
    expect(api.callsOf('aggregateEol')[0]!.nodeIds).toEqual(['o1', 'o2']);
    expect(r.counts).toMatchObject({ imported: 2, consolidated: 1 });
  });

  it('bulk: EOL and inventory fold into ONE finding', () => {
    const api = createTestBuildApi();
    const r = runImport(base('bulk', items), api);
    expect(r.created).toHaveLength(1);
    expect(api.callsOf('aggregateEol')[0]!.nodeIds).toEqual(['o1', 'o2', 'n1']);
    expect(r.counts).toMatchObject({ imported: 1, consolidated: 2 });
    expect(r.created[0]!._wizSourceId).toBeUndefined(); // legacy never stamped the EOL aggregate
  });

  it('bulk merges into an existing "End of Life" finding; query creates a new one beside it', () => {
    const existing = [existingFinding('u1', 'רכיבים בסוף חיים (End of Life)', { category: 'EOLM', technical: ['- old-tech.'], owner: 'sub-009' })];
    const bulk = runImport(base('bulk', items, { existing }), createTestBuildApi());
    expect(bulk.created).toEqual([]);
    expect(bulk.counts.updated).toBe(1);
    expect(bulk.updates).toHaveLength(1);
    expect(bulk.updates[0]!.uid).toBe('u1');
    expect(bulk.updates[0]!.finding.owner).toBe('sub-009, sub-001');
    expect(bulk.updates[0]!.finding.technical).toContain('- old-tech.');

    const query = runImport(base('query', items, { existing }), createTestBuildApi());
    expect(query.created.map((f) => f.title)).toContain('רכיבים בסוף חיים (End of Life)');
    expect(query.updates).toEqual([]);
  });
});

describe('VPC firewall (bulk only)', () => {
  const t = 'VPC firewall rules should restrict SSH access';
  const items = [make.cfg('f1', t, 'example-vpc-a'), make.cfg('f2', t, 'example-vpc-a'), make.cfg('f3', t, 'example-vpc-b'), make.cfg('f4', 'Example finding 001', 'example-resource-001')];

  it('bulk: 2+ on one resource become one finding, a lone one and the others go the normal way', () => {
    const api = createTestBuildApi();
    const r = runImport(base('bulk', items), api);
    expect(api.callsOf('aggregateVpcFirewall').map((c) => c.nodeIds)).toEqual([['f1', 'f2']]);
    expect(r.created.map((f) => f.title)).toEqual(['VPC firewall rules should restrict MULTIPLE accesses', 'Example finding 001', t]); // legacy order: the plain nodes first, the lone VPC node after them
    expect(r.counts).toMatchObject({ imported: 3, consolidated: 1 });
    expect(r.created[0]!._wizSourceId).toBe('f1');
  });

  it('query: the same rule is ONE rule-id group over all resources (no VPC aggregation)', () => {
    const api = createTestBuildApi();
    const r = runImport(base('query', items), api);
    expect(api.callsOf('aggregateVpcFirewall')).toEqual([]);
    expect(r.created).toHaveLength(2);
    expect(ids(r.created[0]!)).toEqual(['f1', 'f2', 'f3']);
  });

  it('bulk: an already-imported VPC group is skipped as a whole', () => {
    const existing = [existingFinding('u1', 'x', { _wizSourceId: 'f1' })];
    const r = runImport(base('bulk', items, { existing }), createTestBuildApi());
    expect(r.counts.skipped).toBe(2);
    expect(r.created.map((f) => f.title)).toEqual(['Example finding 001', t]);
  });
});

describe('malware (decision D4: both query and bulk aggregate by name)', () => {
  const items = [make.malware('m1', 'Example malware 001', 'example-resource-001', '/tmp/a'), make.malware('m2', 'Example malware 001', 'example-resource-002', '/tmp/b'), make.malware('m3', 'Example malware 002', 'example-resource-003', '/tmp/c')];

  it('one aggregate per malware name in both paths; counts follow', () => {
    for (const path of ['query', 'bulk'] as const) {
      const api = createTestBuildApi();
      const r = runImport(base(path, items), api);
      expect(api.callsOf('aggregateMalware').map((c) => c.nodeIds), path).toEqual([['m1', 'm2'], ['m3']]);
      expect(r.counts, path).toMatchObject({ imported: 2, consolidated: 1 });
      expect(r.created.map((f) => f.title), path).toEqual(['Example malware 001', 'Example malware 002']);
    }
  });

  it('the source-id skip applies to bulk only', () => {
    const existing = [existingFinding('u1', 'x', { _wizSourceId: 'm1' })];
    const bulk = runImport(base('bulk', items, { existing }), createTestBuildApi());
    expect(bulk.counts).toMatchObject({ skipped: 2, imported: 1 });
    const query = runImport(base('query', items, { existing }), createTestBuildApi());
    expect(query.counts).toMatchObject({ skipped: 0, imported: 2 });
  });
});

describe('source-id skip and stamp (bulk only)', () => {
  const c1 = make.cfg('c1', 'Example finding 001', 'example-resource-001');

  it('bulk skips a group whose first node id is an existing _wizSourceId (before the title merge); query does not', () => {
    const existing = [existingFinding('u1', 'Example finding 001', { _wizSourceId: 'c1' })];
    const bulk = runImport(base('bulk', [c1], { existing }), createTestBuildApi());
    expect(bulk.counts).toMatchObject({ skipped: 1, updated: 0, imported: 0 });
    expect(bulk.updates).toEqual([]);
    const query = runImport(base('query', [c1], { existing }), createTestBuildApi());
    expect(query.counts).toMatchObject({ skipped: 0, updated: 1 });
  });

  it('bulk stamps _wizSourceId on new rule-id findings and dedupes a second group with the same first id inside the run; query and by-id never stamp', () => {
    expect(runImport(base('bulk', [c1]), createTestBuildApi()).created[0]!._wizSourceId).toBe('c1');
    expect(runImport(base('query', [c1]), createTestBuildApi()).created[0]!._wizSourceId).toBeUndefined();
    expect(runImport(base('by-id', [c1]), createTestBuildApi()).created[0]!._wizSourceId).toBeUndefined();
    const twin = make.cfg('c1', 'Another title', 'example-resource-002');
    const r = runImport(base('bulk', [c1, twin]), createTestBuildApi());
    expect(r.created).toHaveLength(1);
    expect(r.counts.skipped).toBe(1);
  });
});

describe('by-id (a direct builder call)', () => {
  it('builds one finding per node, fills the priority, and does nothing else', () => {
    const items = [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 001', 'example-resource-002')];
    const api = createTestBuildApi();
    const r = runImport(base('by-id', items, { existing: [existingFinding('u1', 'Example finding 001')], subscription: 'sub-001' }), api);
    expect(r.created).toHaveLength(2); // no dedupe, no merge, no grouping
    expect(r.updates).toEqual([]);
    expect(r.created.every((f) => f.priority !== '')).toBe(true); // fillPriorityDefaults
    expect(r.created.every((f) => f._ruleKey === undefined && f._sourceSubscription === undefined && f._wizSourceId === undefined)).toBe(true);
    expect(api.calls.map((c) => c.fn)).toEqual(['buildSingle', 'buildSingle']);
    expect(r.seenNodes).toEqual([]);
    expect(r.counts).toMatchObject({ imported: 2, consolidated: 0, skipped: 0 });
  });

  it('does not cap the resource line', () => {
    const api = createTestBuildApi();
    api.buildSingle = (qt, node) => ({ ...createTestBuildApi().buildSingle(qt, node, { path: 'by-id', subscription: '', resolved: null }), technical: ['Resource: a, b, c, d, e, f, g'], _wizRef: 'https://app.wiz.example/x' });
    const r = runImport(base('by-id', [make.cfg('c1', 'Example finding 001', 'example-resource-001')]), api);
    expect(r.created[0]!.technical).toEqual(['Resource: a, b, c, d, e, f, g']);
  });
});

describe('grouping, merging and post-processing', () => {
  it('groups by rule id in first-seen order; a node without a rule id is a group of its own', () => {
    const items = [issueWith('a', 'r1', 'Example finding 001'), issueWith('b', null, 'Example finding 002'), issueWith('c', 'r1', 'Example finding 001'), issueWith('d', null, 'Example finding 003')];
    const api = createTestBuildApi();
    const r = runImport(base('query', items), api);
    expect(api.callsOf('buildGroup').map((c) => c.nodeIds)).toEqual([['a', 'c'], ['b'], ['d']]);
    expect(r.counts).toMatchObject({ imported: 3, consolidated: 1 });
  });

  it('a second group with the title of a finding created in the SAME run merges into it (counted as updated, no update entry)', () => {
    const items = [issueWith('a', 'r1', 'Same title'), issueWith('b', 'r2', 'SAME TITLE')];
    const api = createTestBuildApi();
    const r = runImport(base('query', items), api);
    expect(r.created).toHaveLength(1);
    expect(r.updates).toEqual([]);
    expect(r.counts).toMatchObject({ imported: 1, updated: 1 });
    expect(ids(r.created[0]!)).toEqual(['a', 'b']);
  });

  it('merging into an EXISTING finding returns the complete merged copy under its uid and never touches the original', () => {
    const existing = [existingFinding('u1', 'Example finding 001'), existingFinding('u2', 'Untouched')];
    deepFreeze(existing);
    const r = runImport(base('query', [make.cfg('c1', 'Example finding 001', 'example-resource-001')], { existing }), createTestBuildApi());
    expect(r.updates.map((u) => u.uid)).toEqual(['u1']);
    expect((r.updates[0]!.finding.technical as string[])[0]).toBe('Resource: example-resource-900, example-resource-001');
    expect(existing[0]!.legacy.technical).toEqual(['Resource: example-resource-900']);
    expect(r.removedUids).toEqual([]);
  });

  it('the last of several existing findings with one title is the merge target (legacy index overwrite)', () => {
    const existing = [existingFinding('u1', 'Example finding 001'), existingFinding('u2', 'example finding 001')];
    const r = runImport(base('query', [make.cfg('c1', 'Example finding 001', 'example-resource-001')], { existing }), createTestBuildApi());
    expect(r.updates.map((u) => u.uid)).toEqual(['u2']);
  });

  it('SECR pre-merge: duplicate existing SECR findings fold into the first and the rest is removed; nothing happens without a secret node', () => {
    const existing = [
      existingFinding('u1', 'Example secret 1', { category: 'SECR', technical: ['Path: a.pem'] }),
      existingFinding('u2', 'EXAMPLE SECRET 1', { category: 'SECR', technical: ['Path: b.pem'] }),
      existingFinding('u3', 'Other', { category: 'CSPM' }),
    ];
    deepFreeze(existing);
    const withSecret = runImport(base('query', [make.secret('s1', 'Brand new secret', 'c.pem')], { existing }), createTestBuildApi());
    expect(withSecret.removedUids).toEqual(['u2']);
    expect(withSecret.updates.map((u) => u.uid)).toEqual(['u1']);
    expect(withSecret.updates[0]!.finding.technical).toEqual(['Path: a.pem', 'Path: b.pem']);

    const api = createTestBuildApi();
    const without = runImport(base('query', [make.cfg('c1', 'Brand new', 'example-resource-001')], { existing }), api);
    expect(without.removedUids).toEqual([]);
    expect(api.callsOf('premergeSecr')).toEqual([]);
    expect(runImport(base('by-id', [make.secret('s1', 'x', 'c.pem')], { existing }), createTestBuildApi()).removedUids).toEqual([]);
  });

  it('a SECR finding consumed by the pre-merge is not a merge target any more', () => {
    const existing = [
      existingFinding('u1', 'Example secret 1', { category: 'SECR', technical: ['Path: a.pem'] }),
      existingFinding('u2', 'example secret 1', { category: 'SECR', technical: ['Path: b.pem'] }),
    ];
    const r = runImport(base('query', [make.secret('s1', 'Example secret 1', 'c.pem')], { existing }), createTestBuildApi());
    expect(r.removedUids).toEqual(['u2']);
    expect(r.updates.map((u) => u.uid)).toEqual(['u1']); // the node merges into u1 (the survivor), not into u2
    expect(r.counts.updated).toBe(1);
  });

  it('stamps _ruleKey on rule-id groups only (not on aggregates), and _sourceSubscription on every created finding without overriding one', () => {
    const items = [make.cfg('c1', 'Example finding 001', 'example-resource-001'), ...Array.from({ length: 6 }, (_, i) => make.vuln(`v${i}`, `CVE-2026-100${i}`, `example-resource-00${i}`))];
    const r = runImport(base('query', items, { subscription: ' sub-009 ' }), createTestBuildApi());
    const cfg = r.created.find((f) => f.category === 'CSPM')!;
    const agg = r.created.find((f) => f.category === 'VULN')!;
    expect(cfg._ruleKey).toBe('configurationfindings|rule:example finding 001');
    expect(agg._ruleKey).toBeUndefined();
    expect(r.created.every((f) => f._sourceSubscription === 'sub-009')).toBe(true);

    const none = runImport(base('query', [items[0]!], { subscription: '' }), createTestBuildApi());
    expect(none.created[0]!._sourceSubscription).toBeUndefined();
  });

  it('post-processes CREATED findings only: priority defaults filled, merged existing findings keep theirs', () => {
    const existing = [existingFinding('u1', 'Example finding 001', { priority: '' })];
    const r = runImport(base('query', [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')], { existing }), createTestBuildApi());
    expect(r.created[0]!.priority).not.toBe('');
    expect(r.updates[0]!.finding.priority).toBe('');
  });

  it('syncNamespaceLine runs for a consolidated group: the namespaces of ALL nodes end up in one Namespace line', () => {
    const items = [make.pod('p1', 'Example pod rule', 'example-pod-001', 'alpha'), make.pod('p2', 'Example pod rule', 'example-pod-002', 'beta')];
    const r = runImport(base('query', items), createTestBuildApi());
    expect(r.created).toHaveLength(1);
    expect(r.created[0]!.technical).toContain('Namespace: alpha, beta');
    const single = runImport(base('query', [items[0]!]), createTestBuildApi());
    expect(single.created[0]!.technical.some((l) => l.startsWith('Namespace:'))).toBe(false); // a single node: the builder's job (the double writes none)
  });

  it('caps a consolidated resource line and writes the Reference line from the builder link', () => {
    const items = Array.from({ length: 7 }, (_, i) => make.cfg(`c${i}`, 'Example finding 001', `example-resource-00${i}`));
    const r = runImport(base('bulk', items), createTestBuildApi());
    const t = r.created[0]!.technical;
    expect(t[0]).toContain('ועוד 2...');
    expect(t[t.length - 1]).toBe('Reference: https://app.wiz.example/findings');
    expect(r.created[0]!._wizRef).toBeUndefined();
  });
});

describe('counts, seen nodes and inputs', () => {
  it('seenNodes is every fetched node (input.seen), else the items; excluded nodes are listed with their reason', () => {
    const chosen = [make.cfg('c1', 'Example finding 001', 'example-resource-001')];
    const fetched = [...chosen, make.cfg('c2', 'Example finding 002', 'example-resource-002')];
    const rules: WizRuleInput[] = [{ id: '5', type: 'title', operator: 'contains', pattern: '001', active: true }];
    const r = runImport(base('query', chosen, { seen: fetched, rules }), createTestBuildApi());
    expect(r.seenNodes).toEqual(fetched);
    expect(r.excluded).toEqual([{ item: chosen[0], reason: 'rule', ruleId: '5' }]);
    expect(r.created).toEqual([]);
    expect(r.keptCount).toBe(0);
    expect(runImport(base('query', chosen), createTestBuildApi()).seenNodes).toEqual(chosen);
  });

  it('is pure: frozen input is accepted, nothing is mutated, a rerun gives the same plan', () => {
    const items = [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 001', 'example-resource-002'), make.eapm('e1', 'example@cloudbuild.gserviceaccount.com', 'DELETE_PRINCIPAL')];
    const input = deepFreeze(base('bulk', items, { existing: [existingFinding('u1', 'Other')], rules: [{ id: '1', type: 'title', operator: 'contains', pattern: 'zzz', active: true }] }));
    const a = runImport(input, createTestBuildApi());
    const b = runImport(input, createTestBuildApi());
    expect(a).toEqual(b);
    expect(a).toMatchObject({ path: 'bulk', replaceAll: false });
  });

  it('an empty input gives an empty plan', () => {
    const r = runImport(base('query', []), createTestBuildApi());
    expect(r).toMatchObject({ created: [], updates: [], removedUids: [], seenNodes: [], excluded: [], keptCount: 0 });
    expect(r.counts).toEqual({ imported: 0, consolidated: 0, updated: 0, skipped: 0, filteredBuiltin: 0, filteredRule: 0 });
  });

  it('counts filtered nodes by reason', () => {
    const items = [make.eapm('e1', 'example@cloudbuild.gserviceaccount.com', 'DELETE_PRINCIPAL'), make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')];
    const rules: WizRuleInput[] = [{ id: '1', type: 'title', operator: 'contains', pattern: '001', active: true }];
    const r = runImport(base('query', items, { rules }), createTestBuildApi());
    expect(r.counts).toMatchObject({ filteredBuiltin: 1, filteredRule: 1, imported: 1 });
  });
});
