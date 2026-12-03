// Regenerates src/lib/wiz/__fixtures__/legacy-golden.json (Phase 6, P1b, risk R1): the OUTPUT of the REAL legacy Wiz import (static/js/src/wizi.js)
// for a corpus of SYNTHETIC nodes. The Vitest golden test (src/lib/wiz/build/golden.test.ts) runs the TypeScript port (`createBuildApi` + `runImport`)
// on the same inputs and demands deep equality.
//
// Method: wizi.js is one big DOM closure, so it cannot be imported. This script cuts the REAL function bodies out of the source by brace matching
// (the 11 `import*Finding` builders, the extractors, the query-path "import selected" click handler, `importSelectedBulkFindings` of the bulk path,
// the merge helpers, ...), pastes them into a temp ES module with minimal stubs for `state` (the real state.js), the DOM, id generation and toasts,
// and imports the REAL pure legacy modules (pod-namespace, resource-cap, wiz-reference, memory-match, ...) unchanged. No browser, no server, no DB.
// The two legacy post-import steps the bulk caller runs after `importSelectedBulkFindings` (priority defaults, resource cap, `_sourceSubscription`)
// are replayed from the same real functions.
//
// Run:  node scripts/gen-wiz-golden.mjs     (from frontend/; needs only Node; the legacy files stay read-only)
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const legacyDir = resolve(here, '../../static/js/src');
const legacyUrl = (f) => pathToFileURL(join(legacyDir, f)).href;
const fixtures = resolve(here, '../src/api/__fixtures__');
const outFile = resolve(here, '../src/lib/wiz/__fixtures__/legacy-golden.json');
const wizi = readFileSync(join(legacyDir, 'wizi.js'), 'utf8');

/* ------------------------------------------------------------------ cutting functions out of wizi.js */

/** Index of the `}` that closes the `{` at `open` (skips strings, comments and regex literals; the result is syntax-checked by importing it). */
function matchBrace(src, open) {
  let depth = 0;
  let prev = ''; // last significant char (decides whether a `/` starts a regex)
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      i = src.indexOf('\n', i);
      if (i < 0) break;
      continue;
    }
    if (c === '/' && n === '*') {
      i = src.indexOf('*/', i + 2) + 1;
      continue;
    }
    if (c === '"' || c === "'") {
      for (i += 1; i < src.length && src[i] !== c; i += 1) if (src[i] === '\\') i += 1;
      prev = c;
      continue;
    }
    if (c === '/' && /[(,=:[!&|?{};+]|^$/.test(prev)) {
      let inClass = false;
      for (i += 1; i < src.length; i += 1) {
        if (src[i] === '\\') i += 1;
        else if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) break;
      }
      prev = '/';
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
    if (!/\s/.test(c)) prev = c;
  }
  throw new Error('unbalanced braces');
}

/** The full text of `function name(...) { ... }`. */
function fn(name) {
  const m = new RegExp(`^[ \\t]*function ${name}\\(`, 'm').exec(wizi);
  if (!m) throw new Error(`function ${name} not found in wizi.js`);
  const open = wizi.indexOf('{', m.index);
  return wizi.slice(m.index, matchBrace(wizi, open) + 1);
}

/** The body of the query path's "import selected" click handler (`wiziImportBtn.addEventListener('click', function() { ... })`). */
function queryImportBody() {
  const head = "wiziImportBtn.addEventListener('click', function() {";
  const at = wizi.indexOf(head);
  if (at < 0) throw new Error('query import handler not found');
  const open = at + head.length - 1;
  return wizi.slice(open + 1, matchBrace(wizi, open));
}

const FUNCTIONS = [
  '_resolveItemCategory', 'mapWiziSeverity', 'mapWiziCategory', 'extractRecommendations',
  'importIssueFinding', 'importConfigFinding', 'importVulnFinding', 'importHostConfigFinding', 'importMalwareFinding', 'importDataFinding',
  'importSecretFinding', 'importExcessiveAccessFinding', 'importNetworkExposureFinding', 'importInventoryFinding', 'importEndOfLifeFinding', 'importSscFinding',
  'getNodeSubscriptionName', 'getWiziItemTitle', 'getWiziRuleId', 'getSecrPaths', 'writeSecrPaths', 'getFindingDedupeKey', 'getItemDedupeKey',
  'extractResourceName', 'principalTechLines', 'listedResourceName', 'extractListedResourceName', 'existingListedResources', 'reconcileProjectLine',
  'attachWizRef', 'mergeSecretWizRef', 'resolveAccountIds', 'externalIdsByName', 'eolReferenceLine', 'stampAndApplyMemory', 'importSelectedBulkFindings',
];
const catMap = /var _QUERY_TYPE_TO_CAT = \{[\s\S]*?\n\};/.exec(wizi)?.[0];
if (!catMap) throw new Error('_QUERY_TYPE_TO_CAT not found');

/* ------------------------------------------------------------------ the temp module */

const work = mkdtempSync(join(tmpdir(), 'wiz-golden-'));
// exclude_rules.js without its DOM imports, plus a rules setter (same trick as tests/test_pod_namespace.py)
const rulesSrc = readFileSync(join(legacyDir, 'exclude_rules.js'), 'utf8')
  .split('\n')
  .filter((l) => !l.startsWith('import '))
  .join('\n');
writeFileSync(join(work, 'exclude_rules_pure.mjs'), `${rulesSrc}\nexport function __setRules(r) { _rules = r; }\n`);

const moduleText = `
import { state } from ${JSON.stringify(legacyUrl('state.js'))};
import { capResourceLines, capResourceLine, getFullResources, mergeSecretReference } from ${JSON.stringify(legacyUrl('resource-cap.js'))};
import { fillPriorityDefaults } from ${JSON.stringify(legacyUrl('priority-defaults.js'))};
import { snapshotFindings, newFindingsSince } from ${JSON.stringify(legacyUrl('new-findings.js'))};
import { buildWizReference, itemAccounts } from ${JSON.stringify(legacyUrl('wiz-reference.js'))};
import { isBuiltInExcluded } from ${JSON.stringify(legacyUrl('builtin-exclude.js'))};
import { itemNamespace, withNamespaceLine, syncNamespaceLine } from ${JSON.stringify(legacyUrl('pod-namespace.js'))};
import { splitServiceAccountName } from ${JSON.stringify(legacyUrl('template-fill.js'))};
import { buildRuleKey } from ${JSON.stringify(legacyUrl('memory-match.js'))};
import { getActiveExcludeRules, isExcludedByRules, getWiziItemPaths, __setRules } from ${JSON.stringify(pathToFileURL(join(work, 'exclude_rules_pure.mjs')).href)};

// ---- stubs (DOM, ids, toasts, the rest of the closure state) ----
const t = (s) => s;
const tFormat = (s, o) => s.replace(/\\{(\\w+)\\}/g, (m, k) => (o && k in o ? o[k] : m));
const __toasts = [];
const showToast = (m, kind) => { __toasts.push({ message: m, kind }); };
let __idc = 0;
const generateNextId = (cat) => cat + '-' + String(++__idc).padStart(3, '0');
const renderFindingsTable = () => {};
const prefillId = () => {};
const autoSave = () => {};
const switchToTab = () => {};
const offerSmartTemplates = () => {};
const applyProductMemory = () => {};
let wiziSubscriptions = [];
let selectedSubWizId = null;
let selectedSubExternalId = null;
let selectedSubName = null;
let wiziIssues = [];
let wiziQueryType = 'issues';
let wiziHasNextPage = false;
const wiziProjectInput = { value: '' };
const wiziSubInput = { value: '' };
const wiziStatusMsg = { textContent: '' };
let bulkSelectionState = {};
const bulkPageState = {};
const document = { querySelectorAll() { return wiziIssues.map((_, i) => ({ getAttribute() { return String(i); } })); } };

${catMap}

// ---- REAL legacy code, cut out of wizi.js ----
${FUNCTIONS.map(fn).join('\n\n')}

var importFnMap = {
  'issues': importIssueFinding, 'configurationFindings': importConfigFinding, 'vulnerabilityFindings': importVulnFinding,
  'hostConfigurationRuleAssessments': importHostConfigFinding, 'dataFindingsV2': importDataFinding, 'secretInstances': importSecretFinding,
  'excessiveAccessFindings': importExcessiveAccessFinding, 'networkExposures': importNetworkExposureFinding, 'inventoryFindings': importInventoryFinding,
  'endOfLifeFindings': importEndOfLifeFinding, 'softwareSupplyChainFindings': importSscFinding, 'malwareFindings': importMalwareFinding
};

function __queryImport() {${queryImportBody()}}

// ---- harness ----
export function __single(qt, node) {
  state.findings = [];
  importFnMap[qt](node);
  return state.findings[0];
}
export function __runQuery(sc) {
  state.findings = structuredClone(sc.existing);
  state.bulkImportResults = {};
  __toasts.length = 0;
  __idc = 0;
  __setRules(sc.rules.map((r) => ({ field: r.type, operator: r.operator, pattern: r.pattern, active: true })));
  wiziSubscriptions = sc.subs;
  wiziQueryType = sc.queryType;
  wiziIssues = sc.nodes;
  wiziHasNextPage = false;
  wiziSubInput.value = sc.subscription;
  __queryImport();
  return { findings: state.findings, toasts: __toasts.slice() };
}
export function __runBulk(sc) {
  state.findings = structuredClone(sc.existing);
  __toasts.length = 0;
  __idc = 0;
  __setRules(sc.rules.map((r) => ({ field: r.type, operator: r.operator, pattern: r.pattern, active: true })));
  wiziSubscriptions = sc.subs;
  state.bulkImportResults = {};
  bulkSelectionState = {};
  for (const it of sc.items) {
    (state.bulkImportResults[it.queryType] ??= []).push(it.node);
  }
  for (const qt of Object.keys(state.bulkImportResults)) bulkSelectionState[qt] = new Set(state.bulkImportResults[qt].map((_, i) => i));
  const beforeSet = snapshotFindings(state.findings);
  const result = importSelectedBulkFindings();
  // the caller of importSelectedBulkFindings (bulk "import selected" click), verbatim order
  fillPriorityDefaults(newFindingsSince(beforeSet, state.findings));
  capResourceLines(newFindingsSince(beforeSet, state.findings));
  if (sc.subscription) newFindingsSince(beforeSet, state.findings).forEach((f) => { if (!f._sourceSubscription) f._sourceSubscription = sc.subscription; });
  return { findings: state.findings, result, toasts: __toasts.slice() };
}
`;
const modPath = join(work, 'legacy-wizi.mjs');
writeFileSync(modPath, moduleText);
const L = await import(pathToFileURL(modPath).href);

/* ------------------------------------------------------------------ the SYNTHETIC corpus */

const readJson = (name) => JSON.parse(readFileSync(join(fixtures, `${name}.json`), 'utf8'));
const TYPES = ['issues', 'configurationFindings', 'vulnerabilityFindings', 'hostConfigurationRuleAssessments', 'dataFindingsV2', 'secretInstances', 'excessiveAccessFindings', 'networkExposures', 'inventoryFindings', 'endOfLifeFindings', 'softwareSupplyChainFindings', 'malwareFindings'];
const fixtureNodes = Object.fromEntries(TYPES.map((qt) => [qt, readJson(`wiz.bulk-single.${qt}`).body.result.nodes]));
const issuesNodes = Object.fromEntries(TYPES.map((qt) => [qt, readJson(`wiz.issues.${qt}`).body[qt].nodes]));

const acct = (n, extra = {}) => ({ id: `acct-id-${n}`, name: `sub-00${n}`, cloudProvider: 'AWS', externalId: `ext-00${n}`, ...extra });
const EKS = (ns, pod) => `arn:aws:eks:region-1:000000000001:cluster/example-cluster/pod/${ns}/${pod}`;
const cfg = (id, rule, res, o = {}) => ({
  id, name: o.name ?? `${rule} detail`, severity: o.severity ?? 'HIGH', result: o.result ?? 'FAIL',
  rule: { id: `rule-${rule}`, name: rule, shortId: 'EX-1', description: o.ruleDescription ?? 'First sentence of the rule. Second sentence.', remediationInstructions: o.remediation ?? '' },
  resource: { name: res, type: 'BUCKET', nativeType: 'bucket', region: 'region-1', providerId: `provider-${res}`, subscription: acct(o.sub ?? 1), ...(o.resource ?? {}) },
  securitySubCategories: o.subcats ?? [],
});
const pod = (id, rule, name, ns, sub = 1) => cfg(id, rule, name, { resource: { name, type: 'POD', nativeType: 'Pod', providerId: EKS(ns, name) }, sub });
const vuln = (id, cve, res, o = {}) => ({
  id, name: cve, severity: o.severity ?? 'HIGH', score: o.score ?? 8.1, CVEDescription: 'Example CVE text', hasExploit: o.exploit ?? false, hasFix: o.fix ?? true,
  fixedVersion: o.fixed ?? '2.0.1', version: o.version ?? '1.0.0', remediation: o.remediation ?? 'Upgrade the package.', detailedName: o.detailed ?? `pkg on ${res}`,
  projects: o.projects ?? [{ name: 'Example project' }], firstDetectedAt: '2026-10-10T08:00:00Z',
  vulnerableAsset: { name: res, type: 'VIRTUAL_MACHINE', subscriptionName: `sub-00${o.sub ?? 1}`, subscriptionExternalId: `ext-00${o.sub ?? 1}`, package: o.pkg, version: o.assetVersion },
});
const secret = (id, name, path, res, o = {}) => ({
  id, name, severity: o.severity ?? 'HIGH', type: o.type ?? 'PRIVATE_KEY', path, rule: { name },
  resource: { id: `res-id-${res}`, name: res, nativeType: 'repositoryFile', region: 'region-1', cloudPlatform: 'AWS', cloudAccount: { name: `sub-00${o.sub ?? 1}`, externalId: `ext-00${o.sub ?? 1}` } },
});
const eapm = (id, principal, remediation, o = {}) => ({
  id, name: o.name ?? 'Example excess finding', severity: o.severity ?? 'HIGH', cloudPlatform: 'GCP', description: 'Example text', remediationType: remediation,
  remediationInstructions: o.instr ?? 'Remove the unused permissions from the principal.', projects: [{ name: 'Example project' }],
  involvedPolicies: o.policies, principal: { graphEntity: { name: principal, type: o.type ?? 'SERVICE_ACCOUNT' }, cloudAccount: { name: `sub-00${o.sub ?? 1}`, externalId: `ext-00${o.sub ?? 1}` } },
});
const eol = (id, name, res, o = {}) => ({
  id, severity: o.severity ?? 'HIGH', detailedName: o.noDetailed ? undefined : name, version: o.version ?? '1.0', hasFix: o.fix, fixedVersion: o.fixed,
  technology: { name, version: o.techVersion, endOfLifeDate: o.eolDate ?? '2026-01-31', vendorSupportStatus: o.vendor },
  vulnerableAsset: { name: res, type: 'VIRTUAL_MACHINE', subscriptionName: `sub-00${o.sub ?? 1}`, subscriptionExternalId: `ext-00${o.sub ?? 1}` },
});
const inv = (id, rule, res, o = {}) => ({
  id, severity: o.severity ?? 'MEDIUM', name: o.name, rule: { id: `rule-${rule}`, name: rule, description: 'Inventory rule text. More.' },
  resource: { name: res, nativeType: 'virtualMachine', region: 'region-1', cloudPlatform: 'AWS', cloudAccount: { name: `sub-00${o.sub ?? 1}`, externalId: `ext-00${o.sub ?? 1}`, cloudProvider: 'AWS' } },
});
const malware = (id, name, res, path, o = {}) => ({
  id, name, severity: o.severity ?? 'HIGH', classification: { familyName: 'ExampleFamily', type: 'TROJAN', platform: 'LINUX' }, confidenceLevel: 'HIGH', detectionType: 'SIGNATURE',
  description: 'Example text', fileDetails: { path }, sha256: 'b'.repeat(64),
  resource: { name: res, type: 'VIRTUAL_MACHINE', nativeType: 'virtualMachine', cloudAccount: { name: `sub-00${o.sub ?? 1}`, externalId: `ext-00${o.sub ?? 1}`, cloudProvider: 'AWS' } },
});
const nexp = (id, entity, o = {}) => ({ id, sourceIpRange: o.ip ?? '0.0.0.0/0', portRange: o.port ?? '22', type: o.type ?? 'PUBLIC_IP', exposedEntity: { name: entity, type: 'VIRTUAL_MACHINE', cloudAccount: { name: 'sub-001' } } });
const ssc = (id, pkg, ver, res, o = {}) => ({
  id, severity: o.severity ?? 'MEDIUM', name: o.name, packageName: pkg, packageVersion: ver,
  resource: { id: `res-id-${res}`, type: 'REPOSITORY', name: res, nativeType: 'repository', region: 'region-1', cloudPlatform: 'AWS', cloudAccount: { name: 'sub-001', externalId: 'ext-001' } },
});
const issue = (id, rule, entityType, res, o = {}) => ({
  id, severity: o.severity ?? 'HIGH', description: o.description ?? 'Issue description text', sourceRules: [{ id: `rule-${rule}`, name: rule, description: 'Issue rule text. More text.' }],
  projects: o.projects, notes: o.notes ?? [], entitySnapshot: { name: res, type: entityType, nativeType: o.nativeType, cloudPlatform: 'AWS', region: 'region-1', subscriptionName: `sub-00${o.sub ?? 1}`, ...(o.entity ?? {}) },
});
const host = (id, rule, res, o = {}) => ({
  id, severity: o.severity ?? 'HIGH', result: 'FAIL', filePath: o.filePath, rule: { id: `rule-${rule}`, name: rule, description: 'Host rule text. More.', remediationInstructions: o.instr ?? '' },
  resource: { name: res, nativeType: 'virtualMachine', region: 'region-1', cloudPlatform: 'AWS', subscription: acct(o.sub ?? 1) },
});
const dataF = (id, name, ent, o = {}) => ({
  id, name, severity: o.severity ?? 'MEDIUM', dataClassifier: { id: o.classifierId, name: o.classifier ?? 'Example classifier', category: o.category ?? 'PII' }, graphEntity: { name: ent, type: 'BUCKET' },
  cloudAccount: { name: `sub-00${o.sub ?? 1}`, externalId: `ext-00${o.sub ?? 1}`, cloudProvider: 'AWS' },
});

const SUBS = [
  { label: 'sub-001', externalId: 'ext-001' },
  { label: 'sub-002', externalId: 'ext-002' },
];
const RESOLVED = { ids: [], externalIds: ['ext-001', 'ext-002'], names: ['sub-001', 'sub-002'] };
const NONE = { rules: [], subs: [], resolved: null };
const WITH_SUBS = { rules: [], subs: SUBS, resolved: RESOLVED };

/** An existing finding of a report (legacy shape, as the legacy builders write it plus a few user fields). */
const existing = (category, title, technical, o = {}) => ({
  id: `${category}-9${String(o.n ?? 1).padStart(2, '0')}`, category, title, severity: o.severity ?? 'medium', description: 'Existing description', impact: 'Existing impact', technical, policies: [], recs: ['Existing rec'],
  priority: o.priority ?? '', owner: o.owner ?? '', evidence: [], exception: { active: false, reason: '' }, notes: [], ...(o.extra ?? {}),
});

const scenarios = [];
const add = (name, path, items, o = {}) => scenarios.push({ name, path, items: items.map((n) => (Array.isArray(n) ? { queryType: n[0], node: n[1] } : n)), existing: o.existing ?? [], subscription: o.subscription ?? 'sub-001', ...(o.ctx ?? WITH_SUBS), ...(o.rules ? { rules: o.rules } : {}) });
const of = (qt, nodes) => nodes.map((node) => ({ queryType: qt, node }));

// -- every type: the fixture nodes, both paths (malware: bulk only; the manual query path routes it to the aggregator, decision D4)
for (const qt of TYPES) {
  add(`fixtures ${qt}`, 'bulk', of(qt, fixtureNodes[qt]));
  if (qt !== 'malwareFindings') {
    add(`fixtures ${qt}`, 'query', of(qt, fixtureNodes[qt]));
    add(`issues-query fixtures ${qt}`, 'query', of(qt, issuesNodes[qt]));
  }
}
add('fixtures: all 12 types together', 'bulk', TYPES.flatMap((qt) => of(qt, fixtureNodes[qt])));

// -- issues: category mapping, projects owner, notes, rule description
const issueEntities = [['KUBERNETES_CLUSTER', 'a1'], ['DATABASE', 'a2'], ['FIREWALL', 'a3'], ['IAM_ROLE', 'a4'], ['VIRTUAL_MACHINE', 'a5'], ['SECRET', 'a6'], ['BUCKET', 'a7']];
for (const path of ['query', 'bulk']) {
  add('issues: one rule per category', path, of('issues', issueEntities.map(([type, id]) => issue(`i-${id}`, `Rule ${id}`, type, `example-resource-${id}`, { projects: id === 'a2' ? [{ name: 'Project A' }, { name: 'Project B' }] : undefined, notes: id === 'a3' ? [{ text: 'A user note' }, { text: '' }] : [] }))));
  add('issues: one rule, 3 resources, 2 subscriptions', path, of('issues', [issue('i-1', 'Shared rule', 'BUCKET', 'res-a'), issue('i-2', 'Shared rule', 'BUCKET', 'res-b', { sub: 2 }), issue('i-3', 'Shared rule', 'BUCKET', 'res-c')]));
  add('issues: pod namespaces', path, of('issues', [issue('i-1', 'Pod rule', 'POD', 'pod-a', { entity: { kubernetesNamespaceName: 'payments' } }), issue('i-2', 'Pod rule', 'POD', 'pod-b', { entity: { kubernetesNamespaceName: 'billing' } })]));
  add('issues: missing optional fields', path, of('issues', [{ id: 'i-min' }, { id: 'i-desc', description: 'Only a description' }, { id: 'i-rule', sourceRules: [{ name: 'Only a rule name' }] }]));
}

// -- CSPM: policies, remediation instructions, pods, long lists, merge into existing, multi subscription
const subcats = [
  { title: 'A.5.1 Policies', category: { name: 'Organizational controls' } }, { title: 'x', category: { name: 'CC6.1 Logical access' } }, { title: 'y', category: { name: 'ID.AM-1' } },
  { title: 'z', category: { name: 'Amazon S3' } }, { title: 'w', category: { name: 'AC Access control' } }, { title: 'v' }, { title: 'u', category: null },
];
const remediation = '## Fix it\n**Step 1:** Open the console and select the resource.\nNote: this is a disclaimer line.\n```\naws s3api put-bucket-versioning --bucket b\n```\nTo remediate do the following:\nShort\n';
for (const path of ['query', 'bulk']) {
  add('cspm: policies + remediation instructions', path, of('configurationFindings', [cfg('c-1', 'Policy rule', 'res-1', { subcats, remediation })]));
  add('cspm: description-only recs (it is recommended)', path, of('configurationFindings', [{ ...cfg('c-1', 'Desc rule', 'res-1'), rule: { id: 'r', name: 'Desc rule', description: 'This rule checks x. It is recommended to enable logging on every bucket. You should rotate keys regularly. Short one' } }]));
  add('cspm: 9 resources one rule (cap + Reference)', path, of('configurationFindings', Array.from({ length: 9 }, (_, i) => cfg(`c-${i}`, 'Many resources rule', `res-${i}`, { sub: (i % 2) + 1 }))));
  add('cspm: 5 resources exactly (no cap)', path, of('configurationFindings', Array.from({ length: 5 }, (_, i) => cfg(`c-${i}`, 'Five resources rule', `res-${i}`))));
  add('cspm: pods, two namespaces, one rule', path, of('configurationFindings', [pod('p-1', 'Pod security rule', 'pod-a', 'payments'), pod('p-2', 'Pod security rule', 'pod-b', 'billing'), pod('p-3', 'Pod security rule', 'pod-c', 'payments')]));
  add('cspm: a single pod', path, of('configurationFindings', [pod('p-1', 'Pod security rule', 'pod-a', 'payments')]));
  add('cspm: merge into existing (new resources, new subscription)', path, of('configurationFindings', [cfg('c-1', 'Existing title', 'res-new-1', { sub: 2 }), cfg('c-2', 'Existing title', 'res-old', { sub: 2 })]), {
    existing: [existing('CSPM', 'Existing Title', ['Cloud: AWS', 'Subscription: sub-001', 'Region: region-1', 'Resource: res-old, res-other', 'Type: bucket', 'Result: FAIL'], { owner: 'sub-001' })],
  });
  add('cspm: merge into existing without a resource line', path, of('configurationFindings', [cfg('c-1', 'No Resource Title', 'res-new-1')]), { existing: [existing('CSPM', 'no resource title', ['Cloud: AWS', 'Subscription: sub-001'], { owner: 'sub-001' })] });
  add('cspm: merge into existing, nothing new', path, of('configurationFindings', [cfg('c-1', 'Existing title', 'res-old')]), { existing: [existing('CSPM', 'Existing title', ['Subscription: sub-001', 'Resource: res-old'], { owner: 'sub-001' })] });
  add('cspm: merge pods into an existing finding with a Namespace line', path, of('configurationFindings', [pod('p-1', 'Pod rule', 'pod-new', 'billing')]), {
    existing: [existing('CSPM', 'Pod rule', ['Resource: pod-a', 'Type: Pod', 'Namespace: payments'])],
  });
  add('cspm: merge pods into an existing finding without a Namespace line (left alone)', path, of('configurationFindings', [pod('p-1', 'Pod rule', 'pod-new', 'billing')]), {
    existing: [existing('CSPM', 'Pod rule', ['Resource: pod-a', 'Type: Pod'])],
  });
  add('cspm: merge into a capped existing finding (_resources)', path, of('configurationFindings', [cfg('c-1', 'Big one', 'res-7'), cfg('c-2', 'Big one', 'res-8')]), {
    existing: [existing('CSPM', 'Big one', ['Resource: res-0, res-1, res-2, res-3, res-4 ועוד 2...', 'Reference: https://example.com/doc'], { extra: { _resources: ['res-0', 'res-1', 'res-2', 'res-3', 'res-4', 'res-5', 'res-6'] } })],
  });
  add('cspm: missing optional fields', path, of('configurationFindings', [{ id: 'c-min' }, { id: 'c-name', name: 'Only a name' }, { id: 'c-rule', rule: { name: 'Only a rule' } }]));
  add('cspm: two rules, same title (lower case)', path, of('configurationFindings', [cfg('c-1', 'Same Title', 'res-1'), { ...cfg('c-2', 'same title', 'res-2'), rule: { id: 'rule-other', name: 'same title' } }]));
}

// -- CSPM VPC firewall (bulk aggregates, query does not)
const vpc = (id, title, res, o = {}) => cfg(id, title, res, { severity: o.severity, ruleDescription: 'Firewall rule text. More.', ...o });
for (const path of ['query', 'bulk']) {
  add('vpc: 3 rules on one resource, 1 on another, 1 plain', path, of('configurationFindings', [
    vpc('v-1', 'VPC firewall rule should restrict RDP access', 'fw-1'), vpc('v-2', 'VPC firewall rules should restrict SSH access', 'fw-1', { severity: 'CRITICAL' }), vpc('v-3', 'VPC firewall rule should restrict SSH access', 'fw-1'),
    vpc('v-4', 'VPC firewall rule should restrict DNS access', 'fw-2'), cfg('c-1', 'Plain rule', 'res-1'),
  ]));
  add('vpc: two resources with two rules each', path, of('configurationFindings', [
    vpc('v-1', 'VPC firewall rule should restrict RDP access', 'fw-1', { sub: 2 }), vpc('v-2', 'VPC firewall rule should restrict SSH access', 'fw-1', { sub: 2 }),
    vpc('v-3', 'VPC firewall rule should restrict RDP access', 'fw-2'), vpc('v-4', 'VPC firewall rule should restrict SSH access', 'fw-2'),
  ]));
}

// -- HSPM / DSPM / NEXP / SSC / inventory
for (const path of ['query', 'bulk']) {
  add('hspm: file path, 3 hosts', path, of('hostConfigurationRuleAssessments', [host('h-1', 'Host rule', 'host-1', { filePath: '/etc/a.conf', instr: 'Edit the file and restart the service.' }), host('h-2', 'Host rule', 'host-2', { sub: 2 }), host('h-3', 'Host rule', 'host-3')]));
  add('hspm: missing fields', path, of('hostConfigurationRuleAssessments', [{ id: 'h-min' }]));
  add('dspm: 3 entities, 2 classifiers', path, of('dataFindingsV2', [dataF('d-1', 'Sensitive data', 'bucket-1', { classifierId: 'cl-1' }), dataF('d-2', 'Sensitive data', 'bucket-2', { classifierId: 'cl-1', sub: 2 }), dataF('d-3', 'Other data', 'bucket-3', { classifier: 'Other classifier', category: undefined })]));
  add('dspm: missing fields', path, of('dataFindingsV2', [{ id: 'd-min' }, { id: 'd-cl', dataClassifier: { name: 'Only classifier' } }]));
  add('nexp: public and private, same type and port', path, of('networkExposures', [nexp('n-1', 'vm-1'), nexp('n-2', 'vm-2'), nexp('n-3', 'vm-3', { ip: '10.0.0.0/8', port: '443' }), nexp('n-4', 'vm-4', { ip: undefined, port: undefined })]));
  add('nexp: missing fields', path, of('networkExposures', [{ id: 'n-min' }]));
  add('ssc: same package, three resources', path, of('softwareSupplyChainFindings', [ssc('s-1', 'example-pkg', '1.0.0', 'repo-1'), ssc('s-2', 'example-pkg', '1.0.0', 'repo-2'), ssc('s-3', 'other-pkg', undefined, 'repo-3'), { id: 's-min' }]));
  add('inventory (query: own findings)', path, of('inventoryFindings', [inv('iv-1', 'Inventory rule', 'vm-1', { name: 'Inventory detail' }), inv('iv-2', 'Inventory rule', 'vm-2', { sub: 2 }), { id: 'iv-min' }]));
}

// -- VULN
const v7 = [
  vuln('vu-1', 'CVE-2026-0001', 'res-1', { severity: 'CRITICAL' }), vuln('vu-2', 'CVE-2026-0002', 'res-1'), vuln('vu-3', 'CVE-2026-0003', 'res-2', { sub: 2 }), vuln('vu-4', 'CVE-2026-0004', 'res-3'),
  vuln('vu-5', 'CVE-2026-0005', 'res-3', { severity: 'CRITICAL' }), vuln('vu-6', 'CVE-2026-0006', 'res-4'), vuln('vu-7', 'CVE-2026-0007', 'res-5', { severity: 'MEDIUM' }),
];
for (const path of ['query', 'bulk']) {
  add('vuln: 7 nodes become one aggregate', path, of('vulnerabilityFindings', v7));
  add('vuln: 7 nodes, no account ids anywhere (no Reference)', path, of('vulnerabilityFindings', v7.map((n) => ({ ...n, vulnerableAsset: { ...n.vulnerableAsset, subscriptionExternalId: undefined } }))), { ctx: NONE });
  add('vuln: 3 nodes, one CVE, three packages and versions', path, of('vulnerabilityFindings', [vuln('vu-1', 'CVE-2026-0100', 'res-1', { pkg: 'pkg-a', version: '1.0', exploit: true }), vuln('vu-2', 'CVE-2026-0100', 'res-2', { pkg: 'pkg-b', version: '1.1' }), vuln('vu-3', 'CVE-2026-0100', 'res-3', { pkg: 'pkg-a', version: '1.0' })]));
  add('vuln: 2 nodes, one version (no versions line)', path, of('vulnerabilityFindings', [vuln('vu-1', 'CVE-2026-0101', 'res-1'), vuln('vu-2', 'CVE-2026-0101', 'res-2')]));
  add('vuln: merge into an existing finding', path, of('vulnerabilityFindings', [vuln('vu-1', 'CVE-2026-0102', 'res-9', { sub: 2 })]), { existing: [existing('VULN', 'CVE-2026-0102', ['CVSS Score: 8.1', 'Affected Version: 1.0.0'], { owner: 'Example project' })] });
  add('vuln: 6 nodes + an existing aggregate (a query never merges, a bulk run skips nothing without source ids)', path, of('vulnerabilityFindings', v7.slice(0, 6)), { existing: [existing('VULN', 'Multiple vulnerabilities with high and above severity', ['Total Vulnerabilities: 3'])] });
  add('vuln: missing optional fields', path, of('vulnerabilityFindings', [{ id: 'vu-min' }, { id: 'vu-dn', detailedName: 'detailed on host-1', score: 0 }]));
}
add('vuln bulk: 7 nodes, the first already imported (source-id skip)', 'bulk', of('vulnerabilityFindings', v7), { existing: [existing('VULN', 'Some other', ['x'], { extra: { _wizSourceId: 'vu-1' } })] });
add('vuln bulk: 3 nodes, rule group already imported (source-id skip)', 'bulk', of('vulnerabilityFindings', [vuln('vu-1', 'CVE-2026-0100', 'res-1'), vuln('vu-2', 'CVE-2026-0100', 'res-2')]), { existing: [existing('VULN', 'Some other', ['x'], { extra: { _wizSourceId: 'vu-1' } })] });

// -- EOL + inventory
const eolNodes = [
  eol('e-1', 'Ubuntu', 'vm-1', { severity: 'CRITICAL', techVersion: '18.04', noDetailed: true, vendor: 'EOL', fix: true, fixed: '20.04' }), eol('e-2', 'Ubuntu', 'vm-2', { sub: 2, noDetailed: true, techVersion: '18.04' }),
  eol('e-3', 'Node.js', 'vm-3', { eolDate: undefined }), { id: 'e-min' }, eol('e-4', 'Debian', 'vm-4', { sub: 2, severity: 'LOW' }),
];
add('eol: five nodes one finding (query: EOL only)', 'query', of('endOfLifeFindings', eolNodes));
add('eol: five nodes one finding (bulk)', 'bulk', of('endOfLifeFindings', eolNodes));
add('eol + inventory, bulk: one combined finding', 'bulk', [...of('endOfLifeFindings', eolNodes.slice(0, 3)), ...of('inventoryFindings', [inv('iv-1', 'Old runtime rule', 'vm-9', { name: 'x' }), inv('iv-2', 'Old runtime rule', 'vm-9', { sub: 2 }), { id: 'iv-min' }])]);
add('eol: no account ids (no Reference)', 'bulk', of('endOfLifeFindings', [{ id: 'e-1', technology: { name: 'X', version: '1' }, vulnerableAsset: { name: 'vm-1', subscriptionName: 'sub-009' } }]), { ctx: NONE });
add('eol, bulk: merges into an existing End of Life finding', 'bulk', [...of('endOfLifeFindings', eolNodes.slice(2, 5)), ...of('inventoryFindings', [inv('iv-1', 'Inv', 'vm-9')])], {
  existing: [existing('EOLM', 'רכיבים בסוף חיים (End of Life)', ['- Ubuntu 18.04, EOL date 2026-01-31.', 'Subscription: sub-001', 'Reference: https://example.com/x'], { owner: 'sub-001' })],
});
add('eol, query: an existing End of Life finding is NOT merged into', 'query', of('endOfLifeFindings', eolNodes.slice(0, 2)), { existing: [existing('EOLM', 'רכיבים בסוף חיים (End of Life)', ['- Old.'], { owner: 'sub-001' })] });
add('eol, query: names resolved only through the picked subscription', 'query', of('endOfLifeFindings', [{ id: 'e-1', technology: { name: 'X', version: '1' }, vulnerableAsset: { name: 'vm-1', subscriptionName: 'sub-001' } }]), { ctx: { rules: [], subs: SUBS, resolved: RESOLVED } });

// -- malware (bulk only)
add('malware: 2 hosts, one with 2 paths, plus a second family', 'bulk', of('malwareFindings', [
  malware('m-1', 'Example.Trojan', 'host-a', '/tmp/a.bin'), malware('m-2', 'Example.Trojan', 'host-a', '/tmp/b.bin'), malware('m-3', 'Example.Trojan', 'host-b', '/var/c.bin', { severity: 'CRITICAL', sub: 2 }),
  malware('m-4', 'Other.Worm', 'host-c', '/opt/d.bin'), { id: 'm-min' }, { id: 'm-min-2' },
]));
add('malware: one node', 'bulk', of('malwareFindings', [malware('m-1', 'Example.Trojan', 'host-a', '/tmp/a.bin')]));
add('malware: source-id skip', 'bulk', of('malwareFindings', [malware('m-1', 'Example.Trojan', 'host-a', '/tmp/a.bin')]), { existing: [existing('HSPM', 'Other', ['x'], { extra: { _wizSourceId: 'm-1' } })] });

// -- SECR
const secrNodes = [
  secret('sc-1', 'Example Private Key', '/a/key1.pem', 'repo-1'), secret('sc-2', 'Example Private Key', '/a/key2.pem', 'repo-1'), secret('sc-3', 'Example Private Key', '/b/key3.pem', 'repo-2', { sub: 2 }),
  secret('sc-4', 'Example Private Key', '/a/key1.pem', 'repo-3'), secret('sc-5', 'Example Token', '/c/token', 'repo-1', { type: 'API_TOKEN' }),
];
for (const path of ['query', 'bulk']) {
  add('secr: 4 nodes one rule (paths, instance count, Reference), 1 other', path, of('secretInstances', secrNodes));
  add('secr: single node', path, of('secretInstances', [secrNodes[0]]));
  add('secr: pre-merge of existing same-title findings, then merge into the survivor', path, of('secretInstances', [secrNodes[1], secrNodes[2]]), {
    subscription: 'sub-001',
    existing: [
      existing('CSPM', 'Unrelated', ['Resource: r'], { n: 2 }),
      existing('SECR', 'Example Private Key', ['Resource: repo-0', 'Path: /z/old1.pem', 'Reference: https://app.wiz.io/findings/secret-findings?filters=%7B%22name%22%3A%7B%22equals%22%3A%5B%22Example%20Private%20Key%22%5D%7D%2C%22cloudAccount%22%3A%7B%22equals%22%3A%5B%22ext-001%22%5D%7D%7D'], { n: 1, owner: 'sub-001' }),
      existing('SECR', 'example private key', ['Resource: repo-5', 'Affected Paths (2): /z/old2.pem, /z/old3.pem'], { n: 3, owner: 'sub-002' }),
      existing('SECR', 'Another title', ['Resource: repo-6', 'Path: /q'], { n: 4 }),
    ],
  });
  // LEGACY QUIRK (deliberately NOT ported): when the first SECR finding of the report sits at index 0, `if (!secrByTitle[key])` is true for index 0, so the
  // second same-title finding replaces it in the map instead of folding into it (the duplicates survive). The port folds them (the intended behaviour).
  add('secr: LEGACY QUIRK first SECR finding at report index 0 (duplicates survive in legacy)', path, of('secretInstances', [secrNodes[4]]), {
    existing: [existing('SECR', 'Dup A', ['Path: /a'], { n: 1 }), existing('SECR', 'dup a', ['Path: /b'], { n: 2 })],
  });
  add('secr: existing SECR findings but a different title (pre-merge runs, nothing merges)', path, of('secretInstances', [secrNodes[4]]), {
    existing: [existing('CSPM', 'Unrelated', ['Resource: r'], { n: 9 }), existing('SECR', 'Dup A', ['Path: /a'], { n: 1 }), existing('SECR', 'dup a', ['Path: /b'], { n: 2 })],
  });
  add('secr: missing fields', path, of('secretInstances', [{ id: 'sc-min' }, { id: 'sc-type', type: 'PASSWORD', resource: { name: 'r' } }]));
}

// -- EAPM
const SA = (p, e) => `projects/${p}/serviceAccounts/${e}`;
const eapmNodes = [
  eapm('ea-1', SA('proj-a', 'svc-a@example.com'), 'DETACH_POLICY', { policies: [{ name: 'Policy One', type: 'MANAGED' }, 'plain-policy'] }),
  eapm('ea-2', 'svc-b@example.com', 'DETACH_POLICY'),
  eapm('ea-3', SA('proj-a', 'svc-c@example.com'), 'DETACH_POLICY'),
  eapm('ea-4', 'arn:aws:iam::000000000001:role/example-role', 'DETACH_POLICY', { type: 'IAM_ROLE' }),
  eapm('ea-5', SA('proj-a', 'unused-compute@developer.gserviceaccount.com'), 'DELETE_PRINCIPAL'),
  eapm('ea-6', SA('proj-a', 'x@cloudbuild.gserviceaccount.com'), 'DETACH_POLICY'),
  eapm('ea-7', SA('proj-b', 'svc-d@example.com'), 'DETACH_POLICY'),
  eapm('ea-8', 'svc-e@example.com', 'DETACH_POLICY', { sub: 2 }),
];
for (const path of ['query', 'bulk']) {
  add('eapm: 8 principals (built-in filter, project line, cap)', path, of('excessiveAccessFindings', eapmNodes));
  add('eapm: a single service account with a project', path, of('excessiveAccessFindings', [eapmNodes[0]]));
  add('eapm: a bare email principal alone', path, of('excessiveAccessFindings', [eapmNodes[1]]));
  add('eapm: merge a second principal into an existing finding (project line dropped)', path, of('excessiveAccessFindings', [eapm('ea-9', 'svc-z@example.com', 'DETACH_POLICY')]), {
    existing: [existing('EAPM', 'Example excess finding', ['Cloud: GCP', 'Account: sub-001', 'Principal: svc-a@example.com', 'Project: proj-a', 'Principal Type: SERVICE_ACCOUNT'], { owner: 'sub-001' })],
  });
  add('eapm: merge the same account again (full path vs bare email)', path, of('excessiveAccessFindings', [eapm('ea-9', SA('proj-a', 'svc-a@example.com'), 'DETACH_POLICY')]), {
    existing: [existing('EAPM', 'Example excess finding', ['Principal: svc-a@example.com', 'Project: proj-a'])],
  });
  add('eapm: missing fields', path, of('excessiveAccessFindings', [{ id: 'ea-min' }, { id: 'ea-p', principal: { graphEntity: { name: 'only-a-name' } } }]));
}

// -- rules (title + category), bulk and query
const RULE_TITLE = [{ type: 'title', operator: 'contains', pattern: 'drop me', active: true }];
for (const path of ['query', 'bulk']) {
  add('rules: a title rule hides one rule group, the rest imports', path, of('configurationFindings', [cfg('c-1', 'Drop me please', 'r1'), cfg('c-2', 'Keep me', 'r2'), cfg('c-3', 'Keep me', 'r3')]), { rules: RULE_TITLE });
  add('rules: everything filtered', path, of('configurationFindings', [cfg('c-1', 'Drop me please', 'r1')]), { rules: RULE_TITLE });
  add('rules: a category rule (VULN) on issues-free vuln nodes', path, of('vulnerabilityFindings', [vuln('vu-1', 'CVE-1', 'r1')]), { rules: [{ type: 'category', operator: 'regex', pattern: '^VULN$', active: true }] });
}
// -- bulk: dedupe
add('dedupe bulk: source-id skip, title merge and a fresh group', 'bulk', of('configurationFindings', [cfg('c-1', 'Skipped rule', 'r1'), cfg('c-2', 'Merged rule', 'r2'), cfg('c-3', 'Fresh rule', 'r3')]), {
  existing: [existing('CSPM', 'Other title', ['Resource: x'], { n: 1, extra: { _wizSourceId: 'c-1' } }), existing('CSPM', 'Merged rule', ['Subscription: sub-001', 'Resource: x'], { n: 2, owner: 'sub-001' })],
});

// -- EVERYTHING in one bulk run with an existing report
add('bulk: every edge case at once', 'bulk', [
  ...of('configurationFindings', [...Array.from({ length: 7 }, (_, i) => cfg(`c-${i}`, 'Many resources rule', `res-${i}`)), pod('p-1', 'Pod security rule', 'pod-a', 'payments'), vpc('v-1', 'VPC firewall rule should restrict RDP access', 'fw-1'), vpc('v-2', 'VPC firewall rule should restrict SSH access', 'fw-1')]),
  ...of('vulnerabilityFindings', v7), ...of('endOfLifeFindings', eolNodes.slice(0, 3)), ...of('inventoryFindings', [inv('iv-1', 'Inv rule', 'vm-1')]), ...of('secretInstances', secrNodes), ...of('excessiveAccessFindings', eapmNodes),
  ...of('malwareFindings', [malware('m-1', 'Example.Trojan', 'host-a', '/tmp/a.bin'), malware('m-2', 'Example.Trojan', 'host-b', '/tmp/b.bin')]), ...of('networkExposures', [nexp('n-1', 'vm-1')]), ...of('issues', [issue('i-1', 'Rule 1', 'BUCKET', 'res-1')]),
], {
  existing: [existing('CSPM', 'Pod security rule', ['Resource: pod-0', 'Type: Pod', 'Namespace: billing'], { n: 1, owner: 'sub-001' }), existing('EOLM', 'רכיבים בסוף חיים (End of Life)', ['- Old.'], { n: 2 }), existing('SECR', 'Example Private Key', ['Path: /old'], { n: 3 })],
});

/* ------------------------------------------------------------------ run the REAL legacy code */

const clone = (v) => JSON.parse(JSON.stringify(v));

/** Counts of a query-path run, read back from the toast the legacy handler shows (the counters are locals of the handler). */
function queryCounts(toasts, found) {
  const out = { imported: 0, consolidated: 0, updated: 0, skipped: 0, filtered: 0 };
  for (const { message } of toasts) {
    let m;
    if ((m = /^סוננו (\d+) ממצאים/.exec(message))) out.filtered = Number(m[1]);
    else if ((m = /^יובאו (\d+) ממצאים מ-Wizi/.exec(message))) {
      out.imported = Number(m[1]);
      out.consolidated = Number(/\((\d+) משאבים נוספים אוחדו\)/.exec(message)?.[1] ?? 0);
      out.updated = Number(/\((\d+) ממצאים עודכנו\)/.exec(message)?.[1] ?? 0);
      out.skipped = Number(/\((\d+) כפולים דולגו\)/.exec(message)?.[1] ?? 0);
    } else if ((m = /^יובאו (\d+) (?:פגיעויות|ממצאות EOL) כממצא מאוחד/.exec(message))) {
      out.imported = 1;
      out.consolidated = Number(m[1]) - 1;
    }
  }
  return { ...out, countsFromToast: found };
}

const runs = [];
for (const sc of scenarios) {
  const base = { name: sc.name, path: sc.path, items: sc.items, existing: sc.existing, subscription: sc.subscription, resolved: sc.resolved, rules: sc.rules };
  if (sc.path === 'query') {
    const types = [...new Set(sc.items.map((i) => i.queryType))];
    if (types.length !== 1) throw new Error(`query scenario "${sc.name}" must have one type`);
    const r = L.__runQuery({ ...sc, queryType: types[0], nodes: sc.items.map((i) => i.node) });
    const c = queryCounts(r.toasts, true);
    delete c.countsFromToast;
    runs.push({ ...base, expected: { findings: clone(r.findings), counts: c } });
  } else {
    const r = L.__runBulk(sc);
    const filtered = Number(/^סוננו (\d+)/.exec(r.toasts.find((t) => /^סוננו/.test(t.message))?.message ?? '')?.[1] ?? 0);
    runs.push({ ...base, expected: { findings: clone(r.findings), counts: { imported: r.result.imported, consolidated: r.result.consolidated, updated: r.result.updated, skipped: r.result.skipped, filtered } } });
  }
}

// the single-node builders (by-id path): every fixture node of every type, plus the edge nodes of the scenarios
const singles = [];
const seen = new Set();
const pushSingle = (queryType, node) => {
  const key = queryType + JSON.stringify(node);
  if (seen.has(key)) return;
  seen.add(key);
  singles.push({ queryType, node, expected: clone(L.__single(queryType, node)) });
};
for (const qt of TYPES) for (const n of [...fixtureNodes[qt], ...issuesNodes[qt]]) pushSingle(qt, n);
for (const sc of scenarios) for (const it of sc.items) pushSingle(it.queryType, it.node);

const golden = {
  generatedBy: 'frontend/scripts/gen-wiz-golden.mjs',
  note: 'SYNTHETIC nodes only. `expected` is what the real legacy code (static/js/src/wizi.js, cut out by brace matching) produced. Regenerate: node scripts/gen-wiz-golden.mjs',
  singles,
  runs,
};
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(golden, null, 1)}\n`);
console.log(`wrote ${outFile}: ${singles.length} single-node builds, ${runs.length} import runs (${runs.filter((r) => r.path === 'query').length} query, ${runs.filter((r) => r.path === 'bulk').length} bulk)`);
