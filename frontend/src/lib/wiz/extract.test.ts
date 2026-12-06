// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isBuiltInExcluded } from '@legacy/builtin-exclude.js';
import { splitServiceAccountName } from '@legacy/template-fill.js';
import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../test/fixtures';
import vectors from './__fixtures__/extract-vectors.json';
import {
  dedupeKey,
  findingDedupeKey,
  isVpcFirewallItem,
  itemCategory,
  itemListedResourceName,
  itemNamespace,
  itemPaths,
  itemResourceName,
  itemRuleId,
  itemSubscriptionName,
  itemTitle,
  listedResourceName,
  mapWiziCategory,
  mapWiziSeverity,
} from './extract';
import { WIZ_QUERY_TYPE_IDS, type WizNode, type WizQueryTypeId } from './types';

interface Vector {
  source: string;
  queryType: WizQueryTypeId;
  node: WizNode;
  title: string;
  resource: string | null;
  category: string;
  paths: string[];
  namespace: string | null;
  builtIn: boolean;
  pyRuleId: string;
}
const nodes = (vectors as unknown as { nodes: Vector[] }).nodes;

describe('oracle vectors (generated from the Python twins by scripts/gen-wiz-extract-vectors.py)', () => {
  it('cover every node of every synthetic wiz.* fixture and every query type', () => {
    // key order of a fixture node can differ from the generator's sorted keys: compare canonically
    const canon = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => a.localeCompare(b))) : x));
    const have = new Set(nodes.map((v) => v.queryType + canon(v.node)));
    const missing: string[] = [];
    for (const qt of WIZ_QUERY_TYPE_IDS) {
      expect(
        nodes.some((v) => v.queryType === qt),
        qt,
      ).toBe(true);
      const lists = [
        (fixtureBody<Record<string, { nodes: WizNode[] }>>(`wiz.issues.${qt}`)[qt] as { nodes: WizNode[] }).nodes,
        fixtureBody<{ result: { nodes: WizNode[] } }>(`wiz.bulk-single.${qt}`).result.nodes,
      ];
      for (const list of lists) for (const n of list) if (!have.has(qt + canon(n))) missing.push(`${qt}:${String(n.id)}`);
    }
    expect(missing, 'regenerate: python frontend/scripts/gen-wiz-extract-vectors.py').toEqual([]);
  });

  it('has the edge nodes too (76 vectors at the time of writing; at least 70)', () => {
    expect(nodes.length).toBeGreaterThanOrEqual(70);
  });

  it('title, resource, category, paths and namespace equal the Python answers for every node', () => {
    for (const v of nodes) {
      expect(itemTitle(v.node, v.queryType), `${v.source} title`).toBe(v.title);
      expect(itemResourceName(v.node, v.queryType), `${v.source} resource`).toBe(v.resource);
      expect(itemCategory(v.node, v.queryType), `${v.source} category`).toBe(v.category);
      expect(itemPaths(v.node), `${v.source} paths`).toEqual(v.paths);
      expect(itemNamespace(v.node, v.queryType), `${v.source} namespace`).toBe(v.namespace);
    }
  });

  it('the legacy built-in filter (used unchanged) agrees with the Python built-in filter on every node', () => {
    expect(nodes.some((v) => v.builtIn)).toBe(true);
    for (const v of nodes) expect(isBuiltInExcluded(v.node, v.queryType), v.source).toBe(v.builtIn);
  });

  it('the rule id equals pipeline._extract_rule_id where the two are the same function (they differ for EOL, SSC, nodes without a rule id and the id fallback)', () => {
    const agree: WizQueryTypeId[] = ['issues', 'configurationFindings', 'hostConfigurationRuleAssessments', 'inventoryFindings', 'vulnerabilityFindings', 'dataFindingsV2', 'secretInstances', 'excessiveAccessFindings', 'networkExposures'];
    let compared = 0;
    for (const v of nodes) {
      if (!agree.includes(v.queryType)) continue;
      const py = v.queryType === 'networkExposures' ? v.pyRuleId : v.pyRuleId === v.node.id ? null : v.pyRuleId;
      if (v.queryType === 'networkExposures' && (v.node.portRange === null || v.node.portRange === undefined)) continue; // 'any' (JS) vs '' (Python)
      if (v.queryType === 'issues' && (v.node.sourceRules as Array<{ shortId?: string }>)?.[0]?.shortId) continue; // the Python twin has no shortId fallback for issues
      if (!py) continue; // Python fell back to the node id (no rule id): the JS twin has further fallbacks (secret type) or none
      expect(itemRuleId(v.node, v.queryType), `${v.source} ruleId`).toBe(py);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(30);
  });
});

/* ------------------------------------------------------------------ legacy parity: the REAL wizi.js function bodies */
const WIZI = readFileSync(resolve(process.cwd(), 'src', 'test', 'legacy-oracle', 'wizi.legacy.js.txt'), 'utf-8');

/** The source text of `function name(...) { ... }` (brace matching; the functions used here hold no brace inside a string). */
function fnSource(name: string): string {
  const start = WIZI.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`wizi.js has no function ${name}`);
  let i = WIZI.indexOf('{', start);
  let depth = 0;
  do {
    if (WIZI[i] === '{') depth += 1;
    if (WIZI[i] === '}') depth -= 1;
    i += 1;
  } while (depth > 0);
  return WIZI.slice(start, i);
}

interface Legacy {
  title(item: WizNode, qt: string): string | undefined;
  ruleId(item: WizNode, qt: string): string | null;
  resource(item: WizNode, qt: string): string | null;
  subscription(item: WizNode, qt: string): string;
  dedupeKey(item: WizNode, qt: string): string | null;
  category(item: WizNode, qt: string): string;
  severity(sev: unknown): string;
  listed(name: string | null, qt: string): string | null;
}
const legacy: Legacy = (() => {
  const catMap = /var _QUERY_TYPE_TO_CAT = \{[\s\S]*?\};/.exec(WIZI)?.[0];
  if (!catMap) throw new Error('no _QUERY_TYPE_TO_CAT');
  const body = [catMap, ...['mapWiziSeverity', 'mapWiziCategory', '_resolveItemCategory', 'getWiziItemTitle', 'getWiziRuleId', 'extractResourceName', 'getNodeSubscriptionName', 'getItemDedupeKey', 'listedResourceName'].map(fnSource)].join('\n');
  const factory = new Function('splitServiceAccountName', `${body}\nreturn { title: getWiziItemTitle, ruleId: getWiziRuleId, resource: extractResourceName, subscription: getNodeSubscriptionName, dedupeKey: getItemDedupeKey, category: _resolveItemCategory, severity: mapWiziSeverity, listed: listedResourceName };`);
  return factory(splitServiceAccountName) as Legacy;
})();

describe('legacy parity: the real wizi.js functions, run on every vector node', () => {
  it('itemTitle, itemRuleId, itemResourceName, itemSubscriptionName, dedupeKey, itemCategory and listedResourceName equal the legacy answers', () => {
    for (const v of nodes) {
      const qt = v.queryType;
      expect(itemTitle(v.node, qt), `${v.source} title`).toBe(legacy.title(v.node, qt) ?? '');
      expect(itemRuleId(v.node, qt), `${v.source} ruleId`).toBe(legacy.ruleId(v.node, qt) ?? null);
      expect(itemResourceName(v.node, qt), `${v.source} resource`).toBe(legacy.resource(v.node, qt) || null);
      expect(itemSubscriptionName(v.node, qt), `${v.source} subscription`).toBe(legacy.subscription(v.node, qt));
      expect(dedupeKey(v.node, qt), `${v.source} dedupeKey`).toBe(legacy.dedupeKey(v.node, qt));
      expect(itemCategory(v.node, qt), `${v.source} category`).toBe(legacy.category(v.node, qt));
      const name = legacy.resource(v.node, qt) || null;
      expect(listedResourceName(name, qt) ?? null, `${v.source} listed`).toBe(legacy.listed(name, qt) || null);
    }
  });

  it('mapWiziSeverity and mapWiziCategory equal the legacy ones on a spread of inputs', () => {
    for (const s of ['CRITICAL', 'high', 'Medium', 'LOW', 'INFORMATIONAL', 'INFO', 'NONE', '', null, undefined, 'weird']) expect(mapWiziSeverity(s)).toBe(legacy.severity(s));
    const entities = [null, {}, { type: 'KUBERNETES_CLUSTER' }, { nativeType: 'k8s_pod' }, { type: 'DATABASE' }, { nativeType: 'rds' }, { type: 'FIREWALL' }, { type: 'IAM_ROLE' }, { type: 'VIRTUAL_MACHINE' }, { nativeType: 'ec2' }, { type: 'SECRET' }, { type: 'x' }];
    for (const e of entities) expect(mapWiziCategory(e), JSON.stringify(e)).toBe(legacy.category({ entitySnapshot: e }, 'issues'));
  });
});

/* ------------------------------------------------------------------ direct behaviour */
describe('extract.ts behaviour', () => {
  it('dedupeKey lower-cases the title and is null for a node without one; findingDedupeKey keys an existing finding', () => {
    expect(dedupeKey({ name: 'Example Finding 001' }, 'excessiveAccessFindings')).toBe('example finding 001');
    expect(dedupeKey({ name: null }, 'excessiveAccessFindings')).toBeNull();
    expect(findingDedupeKey({ title: 'Example Finding 001' })).toBe('example finding 001');
    expect(findingDedupeKey({})).toBe('');
  });

  it('a service account is listed by its email (full path and bare form merge), other types and names are untouched', () => {
    const full = { principal: { graphEntity: { name: 'projects/example-project-001/serviceAccounts/svc-001@example.com' } } };
    expect(itemResourceName(full, 'excessiveAccessFindings')).toBe('projects/example-project-001/serviceAccounts/svc-001@example.com');
    expect(itemListedResourceName(full, 'excessiveAccessFindings')).toBe('svc-001@example.com');
    expect(listedResourceName('projects/p/serviceAccounts/svc-001@example.com', 'configurationFindings')).toBe('projects/p/serviceAccounts/svc-001@example.com');
    expect(listedResourceName('example-role', 'excessiveAccessFindings')).toBe('example-role');
    expect(listedResourceName(null, 'excessiveAccessFindings')).toBeNull();
  });

  it('itemPaths reads path, filePath and fileDetails.path, ignores empty and non-string values, and is [] for a missing node', () => {
    expect(itemPaths({ path: '/a', filePath: '/b', fileDetails: { path: '/c' } })).toEqual(['/a', '/b', '/c']);
    expect(itemPaths({ path: '', filePath: 5, fileDetails: null })).toEqual([]);
    expect(itemPaths(null)).toEqual([]);
    expect(itemPaths(undefined)).toEqual([]);
  });

  it('EOL and supply-chain rule ids carry the version; a node without a rule id is null; network exposure is type_port', () => {
    expect(itemRuleId({ detailedName: 'example-runtime', version: '3.1' }, 'endOfLifeFindings')).toBe('example-runtime@3.1');
    expect(itemRuleId({ packageName: 'example-package-001', packageVersion: '1.0.0' }, 'softwareSupplyChainFindings')).toBe('example-package-001@1.0.0');
    expect(itemRuleId({ sourceRules: [] }, 'issues')).toBeNull();
    expect(itemRuleId({ rule: null }, 'configurationFindings')).toBeNull();
    expect(itemRuleId({ type: 'PUBLIC', portRange: '22-22' }, 'networkExposures')).toBe('PUBLIC_22-22');
    expect(itemRuleId({ type: 'PUBLIC' }, 'networkExposures')).toBe('PUBLIC_any');
  });

  it('a vulnerability node without an asset name falls back to the "on <resource>" of its detailed name, then to its first project', () => {
    expect(itemResourceName({ vulnerableAsset: null, detailedName: 'example-package on example-host' }, 'vulnerabilityFindings')).toBe('example-host');
    expect(itemResourceName({ detailedName: 'example-package', projects: [{ name: null }, { name: 'Example project' }] }, 'vulnerabilityFindings')).toBe('Example project');
    expect(itemResourceName({}, 'vulnerabilityFindings')).toBeNull();
  });

  it('the registry supplies the fixed category and issues resolves per node', () => {
    expect(itemCategory({}, 'malwareFindings')).toBe('HSPM');
    expect(itemCategory({}, 'softwareSupplyChainFindings')).toBe('EOLM');
    expect(itemCategory({ entitySnapshot: { type: 'IAM_ROLE' } }, 'issues')).toBe('EAPM');
    expect(itemCategory({}, 'issues')).toBe('CSPM');
  });

  it('isVpcFirewallItem matches the legacy title shape on configuration findings only', () => {
    const vpc = { rule: { name: 'VPC firewall rules should restrict SSH access from the internet' } };
    expect(isVpcFirewallItem(vpc, 'configurationFindings')).toBe(true);
    expect(isVpcFirewallItem({ rule: { name: 'VPC firewall rule should restrict RDP access' } }, 'configurationFindings')).toBe(true);
    expect(isVpcFirewallItem({ rule: { name: 'VPC firewall rules should restrict access' } }, 'configurationFindings')).toBe(false);
    expect(isVpcFirewallItem(vpc, 'hostConfigurationRuleAssessments')).toBe(false);
  });

  it('never throws on null / odd fields', () => {
    for (const qt of WIZ_QUERY_TYPE_IDS) {
      for (const node of [{}, { id: null }, { rule: 5, resource: 'x', principal: [], entitySnapshot: 'x', sourceRules: 'x', projects: 5 }] as WizNode[]) {
        expect(() => {
          itemTitle(node, qt);
          itemRuleId(node, qt);
          itemResourceName(node, qt);
          itemSubscriptionName(node, qt);
          itemPaths(node);
          itemCategory(node, qt);
          itemNamespace(node, qt);
        }, qt).not.toThrow();
      }
    }
  });
});
