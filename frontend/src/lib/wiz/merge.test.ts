// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createBuildApi } from './build';
import type { BuildContext } from './buildApi';
import type { LegacyFinding } from '../report/legacy';
import type { WizNode } from './types';

/** The title-dedupe merges (wizi.js 1301-1446 / 3783-3878 / 4195-4330) on working copies. Synthetic data only; the golden test proves the whole corpus. */
const api = createBuildApi();
const ctx: BuildContext = { path: 'query', subscription: 'sub-001', resolved: null };
const finding = (technical: string[], over: Record<string, unknown> = {}): LegacyFinding =>
  ({ id: 'CSPM-901', category: 'CSPM', title: 'Existing', severity: 'medium', description: '', impact: '', technical, policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [], ...over }) as unknown as LegacyFinding;
const cfg = (id: string, res: string, sub = 'sub-001', over: WizNode = {}): WizNode => ({ id, rule: { id: 'r', name: 'Existing' }, resource: { name: res, subscription: { name: sub, externalId: 'ext-001' } }, ...over });
const pod = (id: string, name: string, ns: string): WizNode => ({ id, rule: { id: 'r', name: 'Existing' }, resource: { name, type: 'POD', nativeType: 'Pod', providerId: `arn:aws:eks:r:1:cluster/c/pod/${ns}/${name}`, subscription: { name: 'sub-001' } } });

describe('mergeIntoExisting', () => {
  it('appends new resources (deduplicated) to the Resource line, keeps the old order, leaves a finding alone when nothing is new', () => {
    const f = finding(['Subscription: sub-001', 'Resource: a, b'], { owner: 'sub-001' });
    api.mergeIntoExisting(f, 'configurationFindings', [cfg('1', 'b'), cfg('2', 'c'), cfg('3', 'c')], ctx);
    expect(f.technical).toEqual(['Subscription: sub-001', 'Resource: a, b, c']);
    const same = finding(['Resource: a, b']);
    api.mergeIntoExisting(same, 'configurationFindings', [cfg('1', 'a')], ctx);
    expect(same.technical).toEqual(['Resource: a, b']);
  });

  it('caps the line at 5 with "ועוד N..." and keeps the full list in _resources (a later merge counts the hidden ones)', () => {
    const f = finding(['Resource: r1, r2, r3, r4']);
    api.mergeIntoExisting(f, 'configurationFindings', ['r5', 'r6', 'r7'].map((r, i) => cfg(String(i), r)), ctx);
    expect(f.technical).toEqual(['Resource: r1, r2, r3, r4, r5 ועוד 2...']);
    expect(f._resources).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']);
    api.mergeIntoExisting(f, 'configurationFindings', [cfg('8', 'r7'), cfg('9', 'r8')], ctx);
    expect(f._resources).toHaveLength(8);
    expect(f.technical).toEqual(['Resource: r1, r2, r3, r4, r5 ועוד 3...']);
  });

  it('an existing finding without a resource line gets "Affected Resources:" at the top', () => {
    const f = finding(['Cloud: AWS']);
    api.mergeIntoExisting(f, 'configurationFindings', [cfg('1', 'a')], ctx);
    expect(f.technical).toEqual(['Affected Resources: a', 'Cloud: AWS']);
  });

  it('unions the owner and rewrites the Subscription (or Account) line only when a subscription was added', () => {
    const f = finding(['Subscription: sub-001', 'Resource: a'], { owner: 'sub-001' });
    api.mergeIntoExisting(f, 'configurationFindings', [cfg('1', 'b', 'sub-002')], ctx);
    expect(f.owner).toBe('sub-001, sub-002');
    expect(f.technical[0]).toBe('Subscription: sub-001, sub-002');
    const g = finding(['Account: sub-001', 'Entity: a'], { owner: 'sub-001' });
    api.mergeIntoExisting(g, 'dataFindingsV2', [{ id: 'd', name: 'Existing', graphEntity: { name: 'b' }, cloudAccount: { name: 'sub-001' } }], ctx);
    expect(g.technical).toEqual(['Account: sub-001', 'Entity: a, b']);
    expect(g.owner).toBe('sub-001');
  });

  it('merges the Namespace line of pods; a finding that has resources but no Namespace line is left alone (older resources are unknown)', () => {
    const withLine = finding(['Resource: pod-a', 'Type: Pod', 'Namespace: payments']);
    api.mergeIntoExisting(withLine, 'configurationFindings', [pod('1', 'pod-b', 'billing')], ctx);
    expect(withLine.technical).toEqual(['Resource: pod-a, pod-b', 'Type: Pod', 'Namespace: payments, billing']);
    const without = finding(['Resource: pod-a', 'Type: Pod']);
    api.mergeIntoExisting(without, 'configurationFindings', [pod('1', 'pod-b', 'billing')], ctx);
    expect(without.technical).toEqual(['Resource: pod-a, pod-b', 'Type: Pod']);
  });

  it('EAPM: the full service-account path and the bare email are ONE principal; a second principal drops the single Project line', () => {
    const SA = (e: string) => 'projects/proj-a/serviceAccounts/' + e;
    const node = (name: string): WizNode => ({ id: name, name: 'Existing', principal: { graphEntity: { name }, cloudAccount: { name: 'sub-001' } } });
    const f = finding(['Principal: svc-a@example.com', 'Project: proj-a'], { owner: 'sub-001' });
    api.mergeIntoExisting(f, 'excessiveAccessFindings', [node(SA('svc-a@example.com'))], ctx);
    expect(f.technical).toEqual(['Principal: svc-a@example.com', 'Project: proj-a']);
    api.mergeIntoExisting(f, 'excessiveAccessFindings', [node('svc-z@example.com')], ctx);
    expect(f.technical).toEqual(['Principal: svc-a@example.com, svc-z@example.com']);
  });

  it('SECR: unions the paths into Affected Paths and extends the existing Wiz secret-findings Reference line with the new resource and account', () => {
    const first = api.buildGroup(
      'secretInstances',
      [
        { id: 's1', name: 'Example Key', path: '/a', resource: { id: 'res-1', name: 'repo-1', cloudAccount: { name: 'sub-001', externalId: 'ext-001' } } },
        { id: 's2', name: 'Example Key', path: '/b', resource: { id: 'res-2', name: 'repo-2', cloudAccount: { name: 'sub-001', externalId: 'ext-001' } } },
      ],
      ctx,
    );
    // the pipeline's post-processing turns _wizRef into a Reference line; do the same by hand for the existing finding
    const ref = String(first._wizRef);
    const f = finding(['Resource: repo-1, repo-2', 'Affected Paths (2): /a, /b', 'Reference: ' + ref], { title: 'Example Key', category: 'SECR', owner: 'sub-001' });
    api.mergeIntoExisting(f, 'secretInstances', [{ id: 's3', name: 'Example Key', path: '/c', resource: { id: 'res-3', name: 'repo-3', cloudAccount: { name: 'sub-002', externalId: 'ext-002' } } }], ctx);
    expect(f.technical[1]).toBe('Affected Paths (3): /a, /b, /c');
    const url = decodeURIComponent((f.technical.at(-1) ?? '').replace(/\+/g, ' '));
    expect(url).toContain('res-3');
    expect(url).toContain('ext-002');
    expect(f.owner).toBe('sub-001, sub-002');
  });
});

describe('mergeEol', () => {
  it('folds the new components into the old ones (read back from its lines), rewrites the component lines, unions the owner, touches nothing else', () => {
    const target = finding(['- Ubuntu, EOL date 2026-01-31.', 'Subscription: sub-001', 'Reference: https://example.com/x'], { owner: 'sub-001' });
    const aggregate = api.aggregateEol(
      [
        { queryType: 'endOfLifeFindings', node: { id: '1', detailedName: 'Ubuntu', technology: { name: 'Ubuntu', endOfLifeDate: '2026-01-31' }, vulnerableAsset: { name: 'vm-1', subscriptionName: 'sub-001' } } },
        { queryType: 'endOfLifeFindings', node: { id: '2', detailedName: 'Debian', technology: { name: 'Debian', endOfLifeDate: '2026-02-28' }, vulnerableAsset: { name: 'vm-2', subscriptionName: 'sub-002' } } },
      ],
      { ...ctx, path: 'bulk' },
    );
    api.mergeEol(target, aggregate, { ...ctx, path: 'bulk' });
    expect(target.technical).toEqual(['- Ubuntu, EOL date 2026-01-31.', '- Debian, EOL date 2026-02-28.', "- פירוט המשאבים של כל רכיב בנספח ב'.", 'Subscription: sub-001', 'Reference: https://example.com/x']);
    expect(target.owner).toBe('sub-001, sub-002');
  });
});

describe('premergeSecr', () => {
  const secr = (title: string, technical: string[], owner = '') => finding(technical, { category: 'SECR', title, owner });
  it('folds same-title findings (case-insensitive) into the first, unions the paths, returns the consumed indexes', () => {
    const list = [secr('Key A', ['Resource: r1', 'Path: /a']), secr('Other', ['Path: /o']), secr('key a', ['Resource: r2', 'Affected Paths (2): /b, /c']), secr('KEY A', ['Path: /a'])];
    const consumed = api.premergeSecr(list);
    expect(consumed).toEqual([2, 3]);
    expect(list[0]?.technical).toEqual(['Resource: r1', 'Affected Paths (3): /a, /b, /c']);
    expect(list[1]?.technical).toEqual(['Path: /o']);
  });
  it('nothing to fold: nothing consumed, nothing changed', () => {
    const list = [secr('A', ['Path: /a']), secr('B', ['Path: /b'])];
    expect(api.premergeSecr(list)).toEqual([]);
    expect(list.map((f) => f.technical)).toEqual([['Path: /a'], ['Path: /b']]);
  });
  it('DELIBERATE DIFFERENCE from legacy: twins are folded even when the first SECR finding is at report index 0 (legacy `!0` skips that fold)', () => {
    const list = [secr('Dup', ['Path: /a']), secr('dup', ['Path: /b'])];
    expect(api.premergeSecr(list)).toEqual([1]);
    expect(list[0]?.technical).toEqual(['Affected Paths (2): /a, /b']);
  });
});

describe('EAPM: one group holding several roles', () => {
  const roleNode = (role: string): WizNode => ({ id: role, name: 'GCP excessive access for group g@example.com', description: 'The group `g@example.com` is currently assigned the role `' + role + '`.', principal: { graphEntity: { name: 'G-Group', type: 'GROUP' } } });
  it('the role of every folded finding joins the Role line; a repeated role is not added twice; a finding without one gets the line after Principal Type', () => {
    const f = finding(['Cloud: GCP', 'Principal: G-Group', 'Principal Type: GROUP', 'Role: Viewer', 'Remediation Type: REPLACE_POLICY']);
    api.mergeIntoExisting(f, 'excessiveAccessFindings', [roleNode('Editor'), roleNode('Viewer')], ctx);
    expect(f.technical).toContain('Role: Viewer, Editor');
    const bare = finding(['Cloud: GCP', 'Principal: G-Group', 'Principal Type: GROUP', 'Remediation Type: REPLACE_POLICY']);
    api.mergeIntoExisting(bare, 'excessiveAccessFindings', [roleNode('Owner')], ctx);
    expect(bare.technical).toEqual(['Cloud: GCP', 'Principal: G-Group', 'Principal Type: GROUP', 'Role: Owner', 'Remediation Type: REPLACE_POLICY']);
  });
});
