// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildRowView, buildRowViews, canIgnoreInWiz, countExcluded, detailsOf, itemsOf } from './rowView';
import { make } from './testkit';
import type { WizItem, WizRuleInput } from './types';

const rule = (over: Partial<WizRuleInput> & Pick<WizRuleInput, 'type' | 'operator' | 'pattern'>): WizRuleInput => ({ id: 'r1', active: true, ...over });

describe('buildRowView: everything is read from the raw node, nothing is invented', () => {
  it('a configuration finding: title, resource, subscription, category, severity, rule id, status', () => {
    const view = buildRowView(make.cfg('n-1', 'Bucket is public', 'bucket-1', { result: 'FAIL', status: 'OPEN', analyzedAt: '2026-11-05T10:00:00Z' }, 'sub-9'));
    expect(view).toMatchObject({
      id: 'n-1',
      typeId: 'configurationFindings',
      title: 'Bucket is public',
      severity: 'high',
      status: 'OPEN',
      result: 'FAIL',
      category: 'CSPM',
      resource: 'bucket-1',
      subscription: 'sub-9',
      ruleId: 'rule:Bucket is public',
      createdAt: '2026-11-05T10:00:00.000Z',
      exclusion: null,
    });
    expect(view.item.node.id).toBe('n-1');
  });

  it('a field the node lacks is empty or absent, never made up', () => {
    const view = buildRowView({ queryType: 'configurationFindings', node: { id: 'n-2' } });
    expect(view).toMatchObject({ title: '', resource: '', subscription: '', ruleId: '', createdAt: '', status: '', severity: 'medium' });
    for (const key of ['result', 'path', 'namespace', 'principal', 'remediation'] as const) expect(view).not.toHaveProperty(key);
    expect(view.details).toEqual([]);
  });

  it('a node without an id gets a position-based id (Wiz nodes always have one)', () => {
    expect(buildRowView({ queryType: 'issues', node: {} }, { index: 3 }).id).toBe('issues#3');
    expect(buildRowViews([make.cfg('a', 't', 'r'), make.cfg('b', 't', 'r')]).map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('`issues` resolves its category per node from the entity', () => {
    expect(buildRowView(make.issue('i-1', 'Pod runs as root', 'KUBERNETES_CLUSTER')).category).toBe('KSPM');
    expect(buildRowView(make.issue('i-2', 'Bucket is public', 'BUCKET')).category).toBe('CSPM');
    expect(buildRowView(make.issue('i-3', 'Role is wide', 'IAM_ROLE')).category).toBe('EAPM');
  });

  it('network exposures have no severity on the node: the row shows what the builder will give (0.0.0.0 = high, else medium)', () => {
    const pub = buildRowView({ queryType: 'networkExposures', node: { id: 'x-1', sourceIpRange: '0.0.0.0/0', portRange: '22', exposedEntity: { name: 'vm-1' } } });
    const priv = buildRowView({ queryType: 'networkExposures', node: { id: 'x-2', sourceIpRange: '192.0.2.0/24', exposedEntity: { name: 'vm-2' } } });
    expect(pub).toMatchObject({ severity: 'high', title: 'Network Exposure — vm-1', resource: 'vm-1' });
    expect(priv.severity).toBe('medium');
  });

  it('secrets and malware carry their path, an excessive-access row its principal and remediation', () => {
    expect(buildRowView(make.secret('s-1', 'Private key', 'src/app/key.pem'))).toMatchObject({ path: 'src/app/key.pem', details: [{ key: 'path', value: 'src/app/key.pem' }] });
    expect(buildRowView(make.malware('m-1', 'Miner', 'vm-1', '/tmp/x'))).toMatchObject({ path: '/tmp/x' });
    const eapm = buildRowView(make.eapm('e-1', 'svc@proj.iam.gserviceaccount.com', 'DETACH_POLICY'));
    expect(eapm).toMatchObject({ principal: 'svc@proj.iam.gserviceaccount.com', remediation: 'DETACH_POLICY', resource: 'svc@proj.iam.gserviceaccount.com' });
    expect(eapm.details).toEqual([
      { key: 'principal', value: 'svc@proj.iam.gserviceaccount.com' },
      { key: 'remediation', value: 'DETACH_POLICY' },
    ]);
  });

  it('a pod finding carries its namespace (parsed from the provider id, as the rules read it)', () => {
    expect(buildRowView(make.pod('p-1', 'Pod uses the default namespace', 'web-1', 'payments')).namespace).toBe('payments');
    expect(buildRowView(make.cfg('c-1', 't', 'r'))).not.toHaveProperty('namespace');
  });
});

describe('detailsOf: per-type facts', () => {
  it('vulnerabilities: score, exploit, fix, fixed version, package; yes / no always present', () => {
    const d = detailsOf({ score: 9.8, hasExploit: true, hasFix: false, fixedVersion: '2.0.1', detailedName: 'openssl', version: '3.0.2' }, 'vulnerabilityFindings');
    expect(d).toEqual([
      { key: 'cvss', value: '9.8' },
      { key: 'exploit', value: 'yes' },
      { key: 'fix', value: 'no' },
      { key: 'fixedVersion', value: '2.0.1' },
      { key: 'package', value: 'openssl 3.0.2' },
    ]);
  });

  it('only a known remediation is shown (the screen has a word for exactly three); the other types read their own fields', () => {
    expect(detailsOf({ remediationType: 'SOMETHING_NEW', principal: { graphEntity: { name: 'p' } } }, 'excessiveAccessFindings')).toEqual([{ key: 'principal', value: 'p' }]);
    expect(detailsOf({ portRange: '22' }, 'networkExposures')).toEqual([{ key: 'portRange', value: '22' }]);
    expect(detailsOf({ dataClassifier: { name: 'PII' } }, 'dataFindingsV2')).toEqual([{ key: 'classifier', value: 'PII' }]);
    expect(detailsOf({ packageName: 'lodash', packageVersion: '4.17.15' }, 'softwareSupplyChainFindings')).toEqual([{ key: 'package', value: 'lodash 4.17.15' }]);
    expect(detailsOf({ resource: { region: 'r1', cloudPlatform: 'GCP' } }, 'inventoryFindings')).toEqual([
      { key: 'region', value: 'r1' },
      { key: 'cloud', value: 'GCP' },
    ]);
  });
});

describe('exclusion (decision D2): flagged with the REAL category in every path, never on by-id', () => {
  const unusedDefaultSa = make.eapm('e-del', 'projects/p/serviceAccounts/123-compute@developer.gserviceaccount.com', 'DELETE_PRINCIPAL');
  const customSa = make.eapm('e-keep', 'svc-etl@acme.iam.gserviceaccount.com', 'DELETE_PRINCIPAL');

  it('the built-in filter flags an unused Google default service account, without any rule', () => {
    expect(buildRowView(unusedDefaultSa).exclusion).toBe('builtin');
    expect(buildRowView(customSa).exclusion).toBeNull();
    expect(buildRowView(make.eapm('e-detach', 'x-compute@developer.gserviceaccount.com', 'DETACH_POLICY')).exclusion).toBeNull();
  });

  it('a title rule, a category rule (real category of an `issues` node), a pair rule and the namespace rule flag their rows', () => {
    const k8s = make.issue('i-k', 'Anything', 'KUBERNETES_CLUSTER');
    const bucket = make.issue('i-b', 'Anything', 'BUCKET');
    const rules = [rule({ type: 'category', operator: 'startsWith', pattern: 'KSPM' })];
    expect(buildRowView(k8s, { rules }).exclusion).toBe('rule');
    expect(buildRowView(bucket, { rules }).exclusion).toBeNull();
    expect(buildRowView(make.cfg('c-1', 'Default network exists', 'net-1'), { rules: [rule({ type: 'title', operator: 'startsWith', pattern: 'default network' })] }).exclusion).toBe('rule');
    expect(buildRowView(make.cfg('c-2', 'External IP', 'bastion-1'), { rules: [rule({ type: 'title_resource', operator: 'contains', pattern: 'external ip', resource: 'bastion-' })] }).exclusion).toBe('rule');
    expect(buildRowView(make.pod('p-1', 'Default namespace', 'web-1', 'kube-system'), { rules: [rule({ type: 'title_namespace', operator: 'contains', pattern: 'default', namespace: 'kube-system' })] }).exclusion).toBe('rule');
  });

  it('an inactive rule flags nothing; an empty second pattern never matches; an invalid regex is skipped', () => {
    const item = make.cfg('c-1', 'Default network exists', 'net-1');
    expect(buildRowView(item, { rules: [rule({ type: 'title', operator: 'contains', pattern: 'default', active: false })] }).exclusion).toBeNull();
    expect(buildRowView(item, { rules: [rule({ type: 'title_resource', operator: 'contains', pattern: 'default', resource: '' })] }).exclusion).toBeNull();
    expect(buildRowView(item, { rules: [rule({ type: 'title', operator: 'regex', pattern: '(' })] }).exclusion).toBeNull();
  });

  it('by-id rows are never flagged, whatever the rules and the built-in filter say', () => {
    const rules = [rule({ type: 'title', operator: 'contains', pattern: 'anything' })];
    expect(buildRowView(unusedDefaultSa, { rules, byId: true }).exclusion).toBeNull();
    expect(buildRowView(make.cfg('c-1', 'Anything goes', 'r'), { rules, byId: true }).exclusion).toBeNull();
  });

  it('countExcluded counts by reason', () => {
    const items: WizItem[] = [unusedDefaultSa, customSa, make.cfg('c-1', 'Default network exists', 'n')];
    const views = buildRowViews(items, { rules: [rule({ type: 'title', operator: 'startsWith', pattern: 'default network' })] });
    expect(countExcluded(views)).toEqual({ rule: 1, builtin: 1 });
  });
});

describe('registry-driven capabilities', () => {
  it('ignore in Wiz exists for the types the registry allows: never network exposures or malware', () => {
    expect(canIgnoreInWiz('issues')).toBe(true);
    expect(canIgnoreInWiz('configurationFindings')).toBe(true);
    expect(canIgnoreInWiz('networkExposures')).toBe(false);
    expect(canIgnoreInWiz('malwareFindings')).toBe(false);
  });

  it('itemsOf pairs nodes with their type', () => {
    expect(itemsOf('issues', [{ id: 'a' }])).toEqual([{ queryType: 'issues', node: { id: 'a' } }]);
  });
});
