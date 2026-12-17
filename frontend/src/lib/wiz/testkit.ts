import type { LegacyFinding } from '../report/legacy';
import type { BuildApi, EolAggregate } from './buildApi';
import { itemCategory, itemListedResourceName, itemSubscriptionName, itemTitle, mapWiziSeverity } from './extract';
import type { WizItem, WizNode, WizQueryTypeId } from './types';

/**
 * TESTS ONLY. A deliberately trivial `BuildApi` so the pipeline's orchestration (grouping, profiles, skips, counters, post-processing) is verifiable without the
 * real builders of P1b. It builds a minimal legacy-shaped finding (title, category, severity, `Resource:` / `Type:` lines, owner), records every call, and
 * lists the ids of the nodes behind each finding in `_testNodes` (a test-only field the real builders never write).
 */

export interface RecordedCall {
  fn: keyof BuildApi;
  queryType?: WizQueryTypeId;
  nodeIds: string[];
}
export type TestBuildApi = BuildApi & { calls: RecordedCall[]; callsOf: (fn: keyof BuildApi) => RecordedCall[] };

const idOf = (n: WizNode): string => (typeof n.id === 'string' ? n.id : '');
const unique = (list: Array<string | null | undefined>): string[] => [...new Set(list.filter((x): x is string => !!x))];

function blank(partial: Partial<LegacyFinding> & { title: string; category: string }): LegacyFinding {
  return { id: `${partial.category}-T`, severity: 'medium', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [], ...partial } as LegacyFinding;
}
const SEV_ORDER = ['info', 'low', 'medium', 'high', 'critical'];
const highest = (nodes: readonly WizNode[]): string => nodes.map((n) => mapWiziSeverity(n.severity)).reduce((a, b) => (SEV_ORDER.indexOf(b) > SEV_ORDER.indexOf(a) ? b : a), 'info');
const testNodes = (f: LegacyFinding): string[] => (Array.isArray(f._testNodes) ? (f._testNodes as string[]) : []);

function resourceLine(technical: string[]): number {
  return technical.findIndex((l) => l.startsWith('Resource:') || l.startsWith('Entity:') || l.startsWith('Principal:') || l.startsWith('Affected Resources:'));
}

export function createTestBuildApi(): TestBuildApi {
  const calls: RecordedCall[] = [];
  const record = (fn: keyof BuildApi, nodes: readonly WizNode[], queryType?: WizQueryTypeId): void => {
    calls.push({ fn, nodeIds: nodes.map(idOf), ...(queryType ? { queryType } : {}) });
  };

  const single = (queryType: WizQueryTypeId, node: WizNode): LegacyFinding => {
    const res = itemListedResourceName(node, queryType);
    const technical: string[] = [];
    if (res) technical.push(`Resource: ${res}`);
    const nativeType = (node.resource as { nativeType?: string } | undefined)?.nativeType;
    if (nativeType) technical.push(`Type: ${nativeType}`);
    return blank({ title: itemTitle(node, queryType) || `Test ${idOf(node)}`, category: itemCategory(node, queryType), severity: mapWiziSeverity(node.severity), technical, owner: itemSubscriptionName(node, queryType), _testNodes: [idOf(node)] });
  };

  const api: TestBuildApi = {
    calls,
    callsOf: (fn) => calls.filter((c) => c.fn === fn),

    buildSingle(queryType, node) {
      record('buildSingle', [node], queryType);
      return single(queryType, node);
    },

    buildGroup(queryType, nodes) {
      record('buildGroup', nodes, queryType);
      const f = single(queryType, nodes[0]!);
      f.owner = unique(nodes.map((n) => itemSubscriptionName(n, queryType))).join(', ');
      f._testNodes = nodes.map(idOf);
      const names = unique(nodes.map((n) => itemListedResourceName(n, queryType)));
      if (nodes.length > 1 && names.length > 1) {
        const at = resourceLine(f.technical);
        const line = `Resource: ${names.join(', ')}`;
        if (at >= 0) f.technical[at] = line;
        else f.technical.unshift(line);
        f._wizRef = 'https://app.wiz.example/findings'; // so capResourceLines has a link to turn into a Reference line
      }
      return f;
    },

    aggregateVuln(nodes) {
      record('aggregateVuln', nodes, 'vulnerabilityFindings');
      return blank({ title: 'Multiple vulnerabilities with high and above severity', category: 'VULN', severity: highest(nodes), technical: [`Total Vulnerabilities: ${nodes.length}`], _testNodes: nodes.map(idOf) });
    },

    aggregateEol(items): EolAggregate {
      record('aggregateEol', items.map((i: WizItem) => i.node));
      const techLines = unique(items.map((i) => `- ${itemTitle(i.node, i.queryType)}.`));
      const subscriptions = unique(items.map((i) => itemSubscriptionName(i.node, i.queryType)));
      const finding = blank({ title: 'רכיבים בסוף חיים (End of Life)', category: 'EOLM', severity: highest(items.map((i) => i.node)), technical: [...techLines, ...(subscriptions.length ? [`Subscription: ${subscriptions.join(', ')}`] : [])], owner: subscriptions.join(', '), _testNodes: items.map((i) => idOf(i.node)) });
      return { finding, rows: [], subscriptions };
    },

    mergeEol(target, aggregate) {
      calls.push({ fn: 'mergeEol', nodeIds: testNodes(aggregate.finding) });
      for (const line of aggregate.finding.technical) if (line.startsWith('- ') && !target.technical.includes(line)) target.technical.push(line);
      target.owner = unique([...target.owner.split(',').map((s) => s.trim()), ...aggregate.subscriptions]).join(', ');
    },

    aggregateVpcFirewall(nodes) {
      record('aggregateVpcFirewall', nodes, 'configurationFindings');
      return blank({ title: 'VPC firewall rules should restrict MULTIPLE accesses', category: 'CSPM', severity: highest(nodes), technical: [`Total Rules: ${nodes.length}`], _testNodes: nodes.map(idOf) });
    },

    aggregateMalware(nodes) {
      record('aggregateMalware', nodes, 'malwareFindings');
      return blank({ title: typeof nodes[0]!.name === 'string' && nodes[0]!.name ? nodes[0]!.name : 'Unknown Malware', category: 'HSPM', severity: highest(nodes), technical: [`Total Affected: ${nodes.length}`], _testNodes: nodes.map(idOf) });
    },

    premergeSecr(findings) {
      calls.push({ fn: 'premergeSecr', nodeIds: [] });
      const firstByTitle = new Map<string, LegacyFinding>();
      const consumed: number[] = [];
      findings.forEach((f, i) => {
        const key = f.title.toLowerCase();
        const keep = firstByTitle.get(key);
        if (!keep) {
          firstByTitle.set(key, f);
          return;
        }
        for (const line of f.technical) if (!keep.technical.includes(line)) keep.technical.push(line);
        consumed.push(i);
      });
      return consumed;
    },

    mergeIntoExisting(target, queryType, nodes) {
      record('mergeIntoExisting', nodes, queryType);
      const names = unique(nodes.map((n) => itemListedResourceName(n, queryType)));
      const at = resourceLine(target.technical);
      const have = at >= 0 ? (target.technical[at] ?? '').replace(/^[^:]+:\s*/, '').split(',').map((s) => s.trim()).filter(Boolean) : [];
      const all = unique([...have, ...names]);
      if (all.length > have.length) {
        const line = `Resource: ${all.join(', ')}`;
        if (at >= 0) target.technical[at] = line;
        else target.technical.unshift(line);
      }
      target.owner = unique([...target.owner.split(',').map((s) => s.trim()), ...nodes.map((n) => itemSubscriptionName(n, queryType))]).join(', ');
      target._testNodes = [...testNodes(target), ...nodes.map(idOf)];
    },
  };
  return api;
}

/* ------------------------------------------------------------------ synthetic node and finding builders for the pipeline tests */
const item = (queryType: WizQueryTypeId, node: WizNode): WizItem => ({ queryType, node });
const EKS = 'arn:aws:eks:region-1:000000000001:cluster/example-cluster/pod/{ns}/{pod}';

export const make = {
  cfg: (id: string, title: string, resource: string, extra: WizNode = {}, sub = 'sub-001'): WizItem =>
    item('configurationFindings', { id, severity: 'HIGH', rule: { id: `rule:${title}`, name: title }, resource: { name: resource, nativeType: 'virtualMachine', subscription: { name: sub } }, ...extra }),
  pod: (id: string, title: string, name: string, ns: string): WizItem =>
    item('configurationFindings', { id, severity: 'MEDIUM', rule: { id: `rule:${title}`, name: title }, resource: { name, type: 'POD', nativeType: 'Pod', providerId: EKS.replace('{ns}', ns).replace('{pod}', name), subscription: { name: 'sub-001' } } }),
  issue: (id: string, title: string, entityType: string, resource = 'example-resource-001'): WizItem =>
    item('issues', { id, severity: 'HIGH', sourceRules: [{ id: `rule:${title}`, name: title }], entitySnapshot: { name: resource, type: entityType, subscriptionName: 'sub-001' } }),
  secret: (id: string, title: string, path: string, resource = 'example-resource-001'): WizItem =>
    item('secretInstances', { id, severity: 'HIGH', name: title, path, rule: { name: title }, resource: { name: resource, nativeType: 'repositoryFile', cloudAccount: { name: 'sub-001' } } }),
  eapm: (id: string, principal: string, remediation: string | null, title = 'Example finding 001'): WizItem =>
    item('excessiveAccessFindings', { id, severity: 'HIGH', name: title, remediationType: remediation, principal: { graphEntity: { name: principal }, cloudAccount: { name: 'sub-001' } } }),
  vuln: (id: string, cve: string, resource: string, severity = 'HIGH'): WizItem =>
    item('vulnerabilityFindings', { id, severity, name: cve, version: '1.0', vulnerableAsset: { name: resource, subscriptionName: 'sub-001' } }),
  eol: (id: string, name: string, resource: string): WizItem =>
    item('endOfLifeFindings', { id, severity: 'HIGH', detailedName: name, version: '1', vulnerableAsset: { name: resource, subscriptionName: 'sub-001' } }),
  inventory: (id: string, title: string, resource: string): WizItem =>
    item('inventoryFindings', { id, severity: 'MEDIUM', rule: { id: `rule:${title}`, name: title }, resource: { name: resource, cloudAccount: { name: 'sub-001' } } }),
  malware: (id: string, name: string, resource: string, path: string): WizItem =>
    item('malwareFindings', { id, severity: 'CRITICAL', name, fileDetails: { path }, resource: { name: resource, cloudAccount: { name: 'sub-001' } } }),
};

/** An existing finding of the working report as the pipeline sees it. */
export function existingFinding(uid: string, title: string, over: Partial<LegacyFinding> = {}): { uid: string; legacy: LegacyFinding } {
  return { uid, legacy: blank({ title, category: 'CSPM', technical: ['Resource: example-resource-900'], owner: 'sub-001', ...over }) };
}
