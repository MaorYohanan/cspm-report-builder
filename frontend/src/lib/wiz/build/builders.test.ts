// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { BuildContext } from '../buildApi';
import type { WizItem, WizNode } from '../types';
import { createBuildApi } from './index';

/**
 * Per-family builder tests: literal expectations read off `wizi.js` (the golden test proves the whole corpus against the legacy output; these name the
 * rules, so a failure reads as a rule and not as a diff of 300 files). Synthetic nodes only.
 */
const api = createBuildApi();
const ctx = (path: BuildContext['path'] = 'bulk', resolved: BuildContext['resolved'] = null): BuildContext => ({ path, subscription: 'sub-001', resolved });
const build = (queryType: Parameters<typeof api.buildSingle>[0], node: WizNode) => api.buildSingle(queryType, node, ctx());
const acct = (n: number) => ({ id: `acct-id-${n}`, name: `sub-00${n}`, cloudProvider: 'AWS', externalId: `ext-00${n}` });

describe('issues (importIssueFinding)', () => {
  const node: WizNode = {
    id: 'i-1',
    severity: 'CRITICAL',
    description: 'Issue text',
    sourceRules: [{ id: 'r1', name: 'Rule name', description: 'First sentence. Second sentence.' }],
    projects: [{ name: 'Project A' }, { name: 'Project B' }],
    notes: [{ text: 'A note' }, { text: '' }],
    entitySnapshot: { name: 'example-resource-001', type: 'KUBERNETES_CLUSTER', nativeType: 'cluster', cloudPlatform: 'AWS', region: 'region-1', subscriptionName: 'sub-001' },
  };
  it('maps the category from the entity, the title from the rule, the owner from the projects', () => {
    const f = build('issues', node);
    expect(f).toMatchObject({ category: 'KSPM', title: 'Rule name', description: 'Issue text', severity: 'critical', owner: 'Project A, Project B', priority: '', evidence: [] });
    expect(f.impact).toBe('חשיפת משאב לסיכון ברמת קריטי — example-resource-001');
    expect(f.technical).toEqual(['Cloud: AWS', 'Subscription: sub-001', 'Region: region-1', 'Entity: example-resource-001', 'Type: cluster', 'Rule: First sentence', 'Note: A note']);
  });
  it('falls back: no rule -> the description, no projects -> the subscription, nothing at all -> "Wizi Issue <id>"', () => {
    expect(build('issues', { id: 'i-2', description: 'Only text', entitySnapshot: { subscriptionName: 'sub-009' } })).toMatchObject({ title: 'Only text', owner: 'sub-009', severity: 'medium', category: 'CSPM' });
    expect(build('issues', { id: 'i-3' }).title).toBe('Wizi Issue i-3');
  });
  it('writes the Namespace line of a pod entity right after Type, never invented', () => {
    const f = build('issues', { id: 'i-4', entitySnapshot: { name: 'pod-a', type: 'POD', nativeType: 'Pod', kubernetesNamespaceName: 'payments' } });
    expect(f.technical).toEqual(['Entity: pod-a', 'Type: Pod', 'Namespace: payments']);
    expect(build('issues', { id: 'i-5', entitySnapshot: { name: 'x', nativeType: 'Pod' } }).technical.some((l) => l.startsWith('Namespace'))).toBe(false);
  });
  it('has no exception / notes keys (legacy writes none)', () => {
    expect(Object.keys(build('issues', node))).not.toContain('exception');
  });
});

describe('configuration (importConfigFinding = CSPM)', () => {
  const node: WizNode = {
    id: 'c-1',
    name: 'Detail',
    severity: 'HIGH',
    result: 'FAIL',
    rule: { id: 'r', name: 'Rule', description: 'Line one. Line two.', remediationInstructions: '## Step\n**Step 1:** Open the console and pick the resource.\nNote: ignore this line completely.' },
    resource: { name: 'res-1', type: 'BUCKET', region: 'region-1', subscription: acct(1) },
    securitySubCategories: [
      { title: 'A', category: { name: 'Organizational controls' } },
      { title: 'B', category: { name: 'CC6.1 Logical access' } },
      { title: 'C', category: { name: 'Amazon S3' } },
      { title: 'D', category: { name: 'AC Access control' } },
      { title: 'E', category: { name: 'ID.AM-1' } },
    ],
  };
  it('builds the technical lines in the legacy order and the owner from the subscription', () => {
    const f = build('configurationFindings', node);
    expect(f).toMatchObject({ category: 'CSPM', title: 'Rule', description: 'Detail', owner: 'sub-001' });
    expect(f.technical).toEqual(['Cloud: AWS', 'Subscription: sub-001', 'Region: region-1', 'Resource: res-1', 'Type: BUCKET', 'Result: FAIL', 'Rule Detail: Line one']);
  });
  it('maps frameworks by priority and keeps at most 4', () => {
    expect(build('configurationFindings', node).policies).toEqual(['ISO 27001', 'NIST CSF', 'SOC 2', 'NIST 800-53']);
  });
  it('recommendations: the remediation steps (heading and bold step prefix stripped, note and short lines dropped)', () => {
    expect(build('configurationFindings', node).recs).toEqual(['Step 1: Open the console and pick the resource.']);
  });
  it('recommendations: the "it is recommended" sentences of the description, else the generic Hebrew line', () => {
    const d = build('configurationFindings', { id: 'c-2', rule: { name: 'R', description: 'This rule checks x. It is recommended to enable logging on every bucket. Short.' } });
    expect(d.recs).toEqual(['It is recommended to enable logging on every bucket']);
    expect(build('configurationFindings', { id: 'c-3', severity: 'LOW' }).recs).toEqual(['לטפל בממצא בהתאם לרמת החומרה (נמוך)']);
  });
  it('a pod gets the Namespace line right after Type', () => {
    const f = build('configurationFindings', { id: 'c-4', rule: { name: 'R' }, resource: { name: 'pod-a', type: 'POD', nativeType: 'Pod', providerId: 'arn:aws:eks:r:1:cluster/c/pod/payments/pod-a' } });
    expect(f.technical).toEqual(['Resource: pod-a', 'Type: Pod', 'Namespace: payments']);
  });
  it('minimal nodes: "Config Finding <id>"', () => {
    expect(build('configurationFindings', { id: 'c-9' })).toMatchObject({ title: 'Config Finding c-9', description: '', owner: '' });
  });
});

describe('excessive access (importExcessiveAccessFinding = EAPM)', () => {
  const sa = 'projects/proj-a/serviceAccounts/svc-a@example.com';
  it('writes a GCP service account as Principal + Project, a bare email without a Project line', () => {
    const f = build('excessiveAccessFindings', { id: 'e-1', name: 'Excess', severity: 'HIGH', cloudPlatform: 'GCP', remediationType: 'DETACH_POLICY', principal: { graphEntity: { name: sa, type: 'SERVICE_ACCOUNT' }, cloudAccount: { name: 'sub-001' } } });
    expect(f.technical).toEqual(['Cloud: GCP', 'Account: sub-001', 'Principal: svc-a@example.com', 'Project: proj-a', 'Principal Type: SERVICE_ACCOUNT', 'Remediation Type: DETACH_POLICY']);
    expect(f.impact).toBe('הרשאות יתר ברמת גבוה — ' + sa + ' (SERVICE_ACCOUNT)');
    expect(build('excessiveAccessFindings', { id: 'e-2', name: 'Excess', principal: { graphEntity: { name: 'svc-b@example.com' } } }).technical).toEqual(['Principal: svc-b@example.com']);
  });
  it('lists involved policies (objects and plain strings)', () => {
    const f = build('excessiveAccessFindings', { id: 'e-3', name: 'Excess', involvedPolicies: [{ name: 'P1', type: 'MANAGED' }, 'plain'] });
    expect(f.technical).toEqual(['Involved Policies:', '  • P1 (MANAGED)', '  • plain']);
  });
  it('writes the role / policy named in the description as a Role: / Policy: line (a GCP group has no other place for it)', () => {
    const group = build('excessiveAccessFindings', { id: 'e-5', name: 'GCP excessive access for group g@example.com', cloudPlatform: 'GCP', remediationType: 'REPLACE_POLICY', description: 'The group `g@example.com` is currently assigned the role `Compute Instance Admin (v1)`. Replace it.', principal: { graphEntity: { name: 'G-Group', type: 'GROUP' } } });
    expect(group.technical).toEqual(['Cloud: GCP', 'Principal: G-Group', 'Principal Type: GROUP', 'Role: Compute Instance Admin (v1)', 'Remediation Type: REPLACE_POLICY']);
    const he = build('excessiveAccessFindings', { id: 'e-6', name: 'x', description: 'לקבוצה `g@example.com` מוקצה כיום התפקיד `Storage Admin`. תפקיד זה כולל הרשאות.', principal: { graphEntity: { name: 'G-Group', type: 'GROUP' } } });
    expect(he.technical).toContain('Role: Storage Admin');
    // AWS: the sentence names the role principal first (skipped), the policy is what the finding is about
    const aws = build('excessiveAccessFindings', { id: 'e-7', name: 'x', description: 'The role `my-role` currently has the policy `SomePolicy` attached.', principal: { graphEntity: { name: 'my-role', type: 'SERVICE_ACCOUNT' } } });
    expect(aws.technical).toContain('Policy: SomePolicy');
    expect(aws.technical.some((l) => l.startsWith('Role:'))).toBe(false);
    // Wiz's real GCP wording (anonymised): the word "role" comes AFTER the name, and the unused counts are backticked too
    const gcp = build('excessiveAccessFindings', { id: 'e-9', name: 'x', description: 'The service account `sa-1@p.iam.gserviceaccount.com` is currently assigned the `Storage Object Viewer` role, but it has `1` unused service and `12` unused permissions. This role can therefore be **replaced**.', principal: { graphEntity: { name: 'sa-1', type: 'SERVICE_ACCOUNT' } } });
    expect(gcp.technical).toContain('Role: Storage Object Viewer');
    // an unused principal names no role
    expect(build('excessiveAccessFindings', { id: 'e-10', name: 'x', description: 'The service account `sa-2` is unused. It can therefore be **deleted**.', principal: { graphEntity: { name: 'sa-2' } } }).technical).toEqual(['Principal: sa-2']);
    // nothing recognisable: no line
    expect(build('excessiveAccessFindings', { id: 'e-8', name: 'x', description: 'Plain text, no quoted names.', principal: { graphEntity: { name: 'p' } } }).technical).toEqual(['Principal: p']);
  });
  it('uses the node description (or the title) and its own remediation instructions', () => {
    const f = build('excessiveAccessFindings', { id: 'e-4', name: 'Excess', remediationInstructions: 'Remove the unused permissions from the principal.' });
    expect(f.description).toBe('Excess');
    expect(f.recs).toEqual(['Remove the unused permissions from the principal.']);
  });
});

describe('host configuration (HSPM)', () => {
  it('builds Cloud / Subscription / Region / Resource / Type / Result / File Path / Rule Detail', () => {
    const f = build('hostConfigurationRuleAssessments', { id: 'h-1', severity: 'HIGH', result: 'FAIL', filePath: '/etc/a.conf', rule: { name: 'Host rule', description: 'Rule text. More.' }, resource: { name: 'host-1', nativeType: 'virtualMachine', region: 'r', cloudPlatform: 'AWS', subscription: acct(1) } });
    expect(f).toMatchObject({ category: 'HSPM', title: 'Host rule', description: 'Host rule', owner: 'sub-001' });
    expect(f.impact).toBe('חשיפת Host לסיכון ברמת גבוה — host-1');
    expect(f.technical).toEqual(['Cloud: AWS', 'Subscription: sub-001', 'Region: r', 'Resource: host-1', 'Type: virtualMachine', 'Result: FAIL', 'File Path: /etc/a.conf', 'Rule Detail: Rule text']);
  });
});

describe('secrets (importSecretFinding = SECR)', () => {
  const node: WizNode = { id: 's-1', name: 'Example Key', severity: 'HIGH', type: 'PRIVATE_KEY', path: '/a/key.pem', resource: { name: 'repo-1', nativeType: 'repositoryFile', region: 'r', cloudPlatform: 'AWS' } };
  it('keeps the Path line and owns the resource name', () => {
    const f = build('secretInstances', node);
    expect(f).toMatchObject({ category: 'SECR', title: 'Example Key', description: 'זוהה סוד חשוף מסוג PRIVATE_KEY', owner: 'repo-1' });
    expect(f.technical).toEqual(['Cloud: AWS', 'Resource: repo-1', 'Type: repositoryFile', 'Region: r', 'Secret Type: PRIVATE_KEY', 'Path: /a/key.pem']);
  });
  it('a group lists every unique path, the instance count and an always-on Reference', () => {
    const group = [
      { ...node, id: 's-1', resource: { id: 'res-1', name: 'repo-1', cloudAccount: { name: 'sub-001', externalId: 'ext-001' } } },
      { ...node, id: 's-2', path: '/a/key2.pem', resource: { id: 'res-2', name: 'repo-2', cloudAccount: { name: 'sub-002', externalId: 'ext-002' } } },
      { ...node, id: 's-3', path: '/a/key.pem', resource: { id: 'res-3', name: 'repo-3', cloudAccount: { name: 'sub-001', externalId: 'ext-001' } } },
    ];
    const f = api.buildGroup('secretInstances', group, ctx());
    expect(f.technical.find((l) => l.startsWith('Affected Paths'))).toBe('Affected Paths (2): /a/key.pem, /a/key2.pem');
    expect(f.description).toBe('זוהה סוד חשוף מסוג PRIVATE_KEY — 3 מופעים זוהו');
    expect(f.owner).toBe('sub-001, sub-002');
    expect(f._wizRefAlways).toBe(true);
    expect(String(f._wizRef)).toContain('https://app.wiz.io/findings/secret-findings');
    expect(f.technical.find((l) => l.startsWith('Resource:'))).toBe('Resource: repo-1, repo-2, repo-3');
  });
});

describe('data findings (DSPM)', () => {
  it('describes the classifier and the entity', () => {
    const f = build('dataFindingsV2', { id: 'd-1', name: 'Sensitive', severity: 'MEDIUM', dataClassifier: { name: 'Cls', category: 'PII' }, graphEntity: { name: 'bucket-1', type: 'BUCKET' }, cloudAccount: { name: 'sub-001', cloudProvider: 'AWS' } });
    expect(f).toMatchObject({ category: 'DSPM', description: 'זוהה מידע רגיש מסוג Cls במשאב bucket-1', impact: 'חשיפת נתונים רגישים ברמת בינוני (קטגוריה: PII)', owner: 'sub-001' });
    expect(f.technical).toEqual(['Cloud: AWS', 'Account: sub-001', 'Entity: bucket-1', 'Type: BUCKET', 'Category: PII']);
  });
});

describe('network exposure (NEXP)', () => {
  it('is high and says so when the source range contains 0.0.0.0, else medium', () => {
    const pub = build('networkExposures', { id: 'n-1', sourceIpRange: '0.0.0.0/0', portRange: '22', type: 'PUBLIC_IP', exposedEntity: { name: 'vm-1', type: 'VIRTUAL_MACHINE' } });
    expect(pub).toMatchObject({ severity: 'high', title: 'Network Exposure — vm-1', description: 'חשיפת רשת של vm-1 מ-0.0.0.0/0 בפורטים 22' });
    expect(pub.recs).toHaveLength(3);
    const priv = build('networkExposures', { id: 'n-2', sourceIpRange: '192.0.2.0/24' });
    expect(priv).toMatchObject({ severity: 'medium', title: 'Network Exposure — n-2' });
    expect(priv.recs).toHaveLength(2);
    // legacy quirk kept on purpose: the test is a substring match, so "10.0.0.0/8" (which contains "0.0.0.0") counts as public
    expect(build('networkExposures', { id: 'n-3', sourceIpRange: '10.0.0.0/8' }).severity).toBe('high');
  });
});

describe('software supply chain (SSC, category EOLM)', () => {
  it('titles by package, version and resource and carries exception / notes', () => {
    const f = build('softwareSupplyChainFindings', { id: 'sc-1', packageName: 'pkg', packageVersion: '1.0.0', severity: 'MEDIUM', resource: { name: 'repo-1', cloudAccount: { name: 'sub-001' } } });
    expect(f).toMatchObject({ category: 'EOLM', title: 'pkg 1.0.0 — repo-1', owner: 'sub-001', exception: { active: false, reason: '' }, notes: [] });
    expect(f.technical).toEqual(['Account: sub-001', 'Resource: repo-1', 'Package: pkg', 'Version: 1.0.0']);
  });
});

describe('malware', () => {
  const m = (id: string, name: string, res: string, path: string, sev = 'HIGH', sub = 'sub-001'): WizNode => ({
    id,
    name,
    severity: sev,
    classification: { familyName: 'Fam', type: 'TROJAN', platform: 'LINUX' },
    fileDetails: { path },
    resource: { name: res, cloudAccount: { name: sub, cloudProvider: 'AWS' } },
  });
  it('one node (by-id): classification, file path, owner', () => {
    const f = build('malwareFindings', m('m-1', 'Bad.Trojan', 'host-a', '/tmp/a'));
    expect(f).toMatchObject({ category: 'HSPM', title: 'Bad.Trojan', description: 'Fam / TROJAN / LINUX malware detected', owner: 'sub-001' });
    expect(f.recs[1]).toBe('לזהות ולהסיר את קובץ התוכנה הזדונית: /tmp/a');
  });
  it('aggregate: "Host-A,[/a,/b],Host-B,/c", critical wins, subscriptions listed', () => {
    const f = api.aggregateMalware([m('m-1', 'Bad.Trojan', 'host-a', '/a'), m('m-2', 'Bad.Trojan', 'host-a', '/b'), m('m-3', 'Bad.Trojan', 'host-b', '/c', 'CRITICAL', 'sub-002'), m('m-4', 'Bad.Trojan', 'host-c', '')], ctx());
    expect(f.technical).toContain('Affected Resources: host-a,[/a,/b],host-b,/c,host-c');
    expect(f.technical).toContain('Total Affected: 4 instances');
    expect(f).toMatchObject({ severity: 'critical', owner: 'sub-001, sub-002', title: 'Bad.Trojan' });
    expect(f.recs[1]).toBe('לזהות ולהסיר את קובץ התוכנה הזדונית: /a');
    expect(api.aggregateMalware([m('m-1', 'X', 'h', '/p')], ctx()).technical).toContain('Total Affected: 1 instance');
  });
});

describe('vulnerabilities', () => {
  const v = (id: string, cve: string, res: string, over: WizNode = {}): WizNode => ({ id, name: cve, severity: 'HIGH', score: 8.1, hasFix: true, fixedVersion: '2.0', version: '1.0', projects: [{ name: 'Proj' }], vulnerableAsset: { name: res, subscriptionName: 'sub-001', subscriptionExternalId: 'ext-001' }, ...over });
  it('one node: CVSS, exploit, fix, projects, first detected', () => {
    const f = build('vulnerabilityFindings', v('vu-1', 'CVE-1', 'res-1', { hasExploit: true, firstDetectedAt: '2026-10-10T08:00:00Z', CVEDescription: 'Desc' }));
    expect(f).toMatchObject({ category: 'VULN', title: 'CVE-1', description: 'Desc', owner: 'Proj', impact: 'פגיעות ברמת גבוה (CVSS: 8.1) — קיים Exploit ידוע' });
    expect(f.technical).toEqual(['CVSS Score: 8.1', 'Affected Version: 1.0', 'Exploit Available: כן', 'Fix Available: כן', 'Fixed Version: 2.0', 'Projects: Proj', 'First Detected: 2026-10-10']);
    expect(f.recs).toEqual(['עדכון לגרסה: 2.0']);
  });
  it('a CVSS score of 0 is still printed (legacy tests `!= null`)', () => {
    expect(build('vulnerabilityFindings', { id: 'vu-2', name: 'CVE-2', score: 0 }).technical).toEqual(['CVSS Score: 0']);
  });
  it('aggregate: counts, resources, subscriptions, always-on Reference, highest severity', () => {
    const nodes = [v('1', 'CVE-1', 'r1', { severity: 'CRITICAL' }), v('2', 'CVE-2', 'r1'), v('3', 'CVE-3', 'r2'), v('4', 'CVE-4', 'r3'), v('5', 'CVE-5', 'r4'), v('6', 'CVE-6', 'r5', { severity: 'MEDIUM' })];
    const f = api.aggregateVuln(nodes, ctx());
    expect(f).toMatchObject({ title: 'Multiple vulnerabilities with high and above severity', severity: 'critical', owner: 'sub-001', description: 'נמצאו 6 פגיעויות ברמת חומרה גבוהה ומעלה', _wizRefAlways: true });
    expect(f.technical).toEqual(['Total Vulnerabilities: 6', 'Critical: 1', 'High: 4', 'Affected Resources: r1, r2, r3, r4, r5', 'Subscriptions: sub-001']);
    expect(String(f._wizRef)).toContain('https://app.wiz.io/findings/vulnerability-findings');
  });
  it('aggregate: no account id anywhere -> no link; the id of the server resolution is used by NAME', () => {
    const bare = [1, 2, 3, 4, 5, 6].map((i) => v(String(i), `CVE-${i}`, `r${i}`, { vulnerableAsset: { name: `r${i}`, subscriptionName: 'sub-001' } }));
    expect('_wizRef' in api.aggregateVuln(bare, ctx())).toBe(false);
    const resolved = api.aggregateVuln(bare, ctx('bulk', { ids: [], externalIds: ['ext-001'], names: ['sub-001'] }));
    expect(String(resolved._wizRef)).toContain('ext-001');
  });
  it('group (query path): affected packages and versions and the instance count; bulk path: none of them', () => {
    const nodes = [v('1', 'CVE-1', 'r1', { vulnerableAsset: { name: 'r1', package: 'pkg-a', subscriptionName: 'sub-001' }, version: '1.0' }), v('2', 'CVE-1', 'r2', { vulnerableAsset: { name: 'r2', package: 'pkg-b', subscriptionName: 'sub-001' }, version: '1.1' })];
    const q = api.buildGroup('vulnerabilityFindings', nodes, ctx('query'));
    expect(q.technical).toContain('Affected Packages (2): pkg-a, pkg-b');
    expect(q.technical).toContain('Affected Versions (2): 1.0, 1.1');
    expect(q.impact.endsWith(' — 2 מופעים זוהו')).toBe(true);
    const b = api.buildGroup('vulnerabilityFindings', nodes, ctx('bulk'));
    expect(b.technical.some((l) => l.startsWith('Affected Packages'))).toBe(false);
    expect(b.impact.endsWith('מופעים זוהו')).toBe(false);
    expect(b.technical).toContain('Affected Resources: r1, r2');
  });
});

describe('EOL and inventory', () => {
  const eol = (id: string, name: string, res: string, over: WizNode = {}): WizItem => ({ queryType: 'endOfLifeFindings', node: { id, severity: 'HIGH', detailedName: name, version: '1', technology: { name, endOfLifeDate: '2026-01-31' }, vulnerableAsset: { name: res, subscriptionName: 'sub-001', subscriptionExternalId: 'ext-001' }, ...over } });
  const inv = (id: string, rule: string, res: string): WizItem => ({ queryType: 'inventoryFindings', node: { id, severity: 'MEDIUM', rule: { name: rule }, resource: { name: res, cloudAccount: { name: 'sub-001', externalId: 'ext-001' } } } });

  it('one EOL node (by-id): title, description with date and vendor status, Fix Available', () => {
    const f = build('endOfLifeFindings', { id: 'e-1', severity: 'HIGH', technology: { name: 'Ubuntu', version: '18.04', endOfLifeDate: '2026-01-31', vendorSupportStatus: 'EOL' }, hasFix: true, fixedVersion: '20.04', vulnerableAsset: { name: 'vm-1', type: 'VIRTUAL_MACHINE', subscriptionName: 'sub-001' } });
    expect(f).toMatchObject({ category: 'EOLM', title: 'Ubuntu 18.04 — vm-1', description: 'Ubuntu 18.04 הגיע לסוף תמיכה (EOL) בתאריך 2026-01-31. סטטוס תמיכת ספק: EOL', owner: 'sub-001', exception: { active: false, reason: '' } });
    expect(f.technical).toEqual(['Subscription: sub-001', 'Resource: vm-1', 'Type: VIRTUAL_MACHINE', 'Version: 18.04', 'EOL Date: 2026-01-31', 'Vendor Support Status: EOL', 'Fix Available: Yes (20.04)']);
    expect(Object.keys(f)).not.toContain('notes');
  });
  it('one inventory node', () => {
    expect(build('inventoryFindings', inv('iv-1', 'Inv rule', 'vm-1').node)).toMatchObject({ category: 'EOLM', title: 'Inv rule', owner: 'sub-001' });
  });
  it('aggregate: one finding, title, rows per component and version, subscription line, Reference, highest severity', () => {
    const a = api.aggregateEol([eol('1', 'Ubuntu', 'vm-1'), eol('2', 'Ubuntu', 'vm-2', { severity: 'CRITICAL' }), eol('3', 'Node.js', 'vm-3')], ctx('query'));
    expect(a.finding).toMatchObject({ title: 'רכיבים בסוף חיים (End of Life)', category: 'EOLM', severity: 'critical', description: 'זוהו 3 רכיבים שהגיעו לסוף תמיכה (EOL)', impact: 'רכיבים בסוף חיים — 3 ממצאים', owner: 'sub-001' });
    // one row per component + version (the two Ubuntu nodes share one, with both resources); critical first
    expect(a.rows.map((r) => [r.component, r.version, r.resources, r.severity])).toEqual([
      ['Ubuntu', '1', ['vm-1', 'vm-2'], 'critical'],
      ['Node.js', '1', ['vm-3'], 'high'],
    ]);
    expect(a.subscriptions).toEqual(['sub-001']);
    expect(a.finding.technical.slice(0, 3)).toEqual(['- Ubuntu 1, EOL date 2026-01-31.', '- Node.js 1, EOL date 2026-01-31.', "- פירוט המשאבים של כל רכיב בנספח ב'."]);
    expect(a.finding.technical[3]).toBe('Subscription: sub-001');
    expect(a.finding.technical.at(-1)).toMatch(/^Reference: https:\/\/app\.wiz\.io\/findings\/end-of-life-findings/);
    expect(a.finding._eolRows).toEqual(a.rows);
  });
  it('aggregate (bulk): inventory nodes are rows listing the resources; a component without a name has no row', () => {
    const bulk = api.aggregateEol([eol('1', 'Ubuntu', 'vm-1'), inv('iv-1', 'Inv rule', 'vm-9')], ctx('bulk'));
    expect(bulk.rows.map((r) => [r.kind, r.component, r.resources])).toEqual([
      ['eol', 'Ubuntu', ['vm-1']],
      ['inventory', 'Inv rule', ['vm-9']],
    ]);
    expect(bulk.finding.technical.slice(0, 2)).toEqual(['- Ubuntu 1, EOL date 2026-01-31.', '- Inv rule (vm-9).']);
    const nameless: WizItem = { queryType: 'endOfLifeFindings', node: { id: 'x' } };
    for (const path of ['query', 'bulk'] as const) expect(api.aggregateEol([nameless], ctx(path)).rows).toEqual([]);
  });
  it('aggregate: no account id -> no Reference line', () => {
    const a = api.aggregateEol([{ queryType: 'endOfLifeFindings', node: { id: 'x', technology: { name: 'X' }, vulnerableAsset: { name: 'vm', subscriptionName: 'sub-009' } } }], ctx('bulk'));
    expect(a.finding.technical.some((l) => l.startsWith('Reference:'))).toBe(false);
  });

  describe('EOL appendix: rows, summary and merge', () => {
    const ssc = (id: string, pkg: string, ver: string, res = 'repo-1', over: WizNode = {}): WizItem => ({ queryType: 'softwareSupplyChainFindings', node: { id, severity: 'HIGH', packageName: pkg, packageVersion: ver, detectedByFilePath: 'src/a/package.json', rule: { name: 'Unmaintained package' }, resource: { name: res, cloudAccount: { name: 'sub-001', externalId: 'ext-001' } }, ...over } });
    const many = (n: number): WizItem[] => Array.from({ length: n }, (_v, i) => eol(`e-${i}`, `Tech ${String(i).padStart(2, '0')}`, `vm-${i}`));

    it('an EOL node carries version, target version (recommended, else fixed, else vendor fixed), EOL date and the resource', () => {
      const node = { id: '1', severity: 'HIGH', detailedName: 'Ubuntu 18.04', version: '18.04', fixedVersion: '20.04', technologyEndOfLifeAt: '2023-05-31T00:00:00Z', vulnerableAsset: { name: 'vm-1', subscriptionName: 'sub-001' } };
      const row = (n: object) => api.aggregateEol([{ queryType: 'endOfLifeFindings', node: n as WizNode }], ctx('bulk')).rows[0];
      expect(row(node)).toMatchObject({ kind: 'eol', component: 'Ubuntu', version: '18.04', target: '20.04', eolDate: '2023-05-31', resources: ['vm-1'] });
      expect(row({ ...node, recommendedVersion: '22.04' })?.target).toBe('22.04');
      expect(row({ ...node, fixedVersion: null, vendorFixedVersion: '19.10' })?.target).toBe('19.10');
      expect(row({ ...node, fixedVersion: null })?.target).toBe('');
    });
    it('a package row: no target, no date, the reason and the file in the note; the same package on many resources is one row', () => {
      const a = api.aggregateEol([ssc('1', 'lodash', '4.0.0', 'r1'), ssc('2', 'lodash', '4.0.0', 'r2'), ssc('3', 'axios', '0.1.0')], ctx('bulk'));
      expect(a.rows).toMatchObject([
        { kind: 'package', component: 'axios', version: '0.1.0', resources: ['repo-1'] }, // same severity, no date: by name
        { kind: 'package', component: 'lodash', version: '4.0.0', target: '', eolDate: '', resources: ['r1', 'r2'], note: 'Unmaintained package · src/a/package.json' },
      ]);
      expect(a.finding.description).toBe('זוהו 3 רכיבים שהגיעו לסוף תמיכה (EOL)');
      expect(a.finding.technical.some((l) => l.startsWith('Reference:'))).toBe(false); // no Wiz link for packages alone
    });
    it('EOL and packages together: the Wiz link stays (built from the EOL nodes)', () => {
      const a = api.aggregateEol([eol('1', 'Ubuntu', 'vm-1'), ssc('2', 'lodash', '4.0.0')], ctx('bulk'));
      expect(a.rows).toHaveLength(2);
      expect(a.finding.technical.at(-1)).toMatch(/^Reference: https:\/\/app\.wiz\.io\/findings\/end-of-life-findings/);
    });
    it('rows are in report order: severity, then the oldest EOL date, the unknown date last', () => {
      const a = api.aggregateEol(
        [eol('1', 'Newer', 'a', { technology: { name: 'Newer', endOfLifeDate: '2027-01-01' } }), eol('2', 'Older', 'b', { technology: { name: 'Older', endOfLifeDate: '2024-01-01' } }), eol('3', 'NoDate', 'c', { technology: { name: 'NoDate' } }), eol('4', 'Crit', 'd', { severity: 'CRITICAL', technology: { name: 'Crit', endOfLifeDate: '2030-01-01' } })],
        ctx('bulk'),
      );
      expect(a.rows.map((r) => r.component)).toEqual(['Crit', 'Older', 'Newer', 'NoDate']);
    });
    it('up to 5 rows are all in the body, with the line that points at the appendix', () => {
      const t = api.aggregateEol(many(5), ctx('bulk')).finding.technical;
      expect(t.filter((l) => l.startsWith('- '))).toHaveLength(6);
      expect(t[5]).toBe("- פירוט המשאבים של כל רכיב בנספח ב'.");
    });
    it('more than 5: the body has the first 5 and "and N more, the full list is in the appendix"; every row is kept', () => {
      const a = api.aggregateEol(many(29), ctx('bulk'));
      const t = a.finding.technical;
      expect(t.slice(0, 5)).toEqual(a.rows.slice(0, 5).map((r) => `- ${r.component} ${r.version}, EOL date 2026-01-31.`));
      expect(t[5]).toBe("- ועוד 24 רכיבים — הרשימה המלאה בנספח ב'.");
      expect(t[6]).toBe('Subscription: sub-001');
      expect(t.at(-1)).toMatch(/^Reference: /);
      expect(a.rows).toHaveLength(29);
      expect(a.finding.description).toBe('זוהו 29 רכיבים שהגיעו לסוף תמיכה (EOL)');
    });
    it('mergeEol: rows of the same component and version are folded, new ones added, the body is rewritten where it was, other lines stay', () => {
      const target = api.aggregateEol(many(8), ctx('bulk')).finding;
      const more = api.aggregateEol([eol('n-1', 'Brand New', 'vm-x'), eol('e-3', 'Tech 03', 'vm-3b')], ctx('bulk'));
      api.mergeEol(target, more, ctx('bulk'));
      const rows = target._eolRows as Array<{ component: string; resources: string[] }>;
      expect(rows).toHaveLength(9);
      expect(rows.find((r) => r.component === 'Tech 03')?.resources).toEqual(['vm-3', 'vm-3b']);
      expect(target.technical.filter((l) => l.startsWith('- ועוד'))).toEqual(["- ועוד 4 רכיבים — הרשימה המלאה בנספח ב'."]);
      expect(target.technical.at(-1)).toMatch(/^Reference: /);
      expect(target.technical.at(-2)).toBe('Subscription: sub-001');
      expect(target.technical.findIndex((l) => l.startsWith('- ועוד'))).toBe(5);
    });
    it('mergeEol into a finding from before the appendix (no rows): its lines are read back as rows, nothing is lost', () => {
      const old = { ...api.aggregateEol(many(2), ctx('bulk')).finding, technical: ['- Old tech, EOL date 2024-01-01.', '- Other.', 'Subscription: sub-001'] } as never as Parameters<typeof api.mergeEol>[0];
      delete (old as Record<string, unknown>)._eolRows;
      api.mergeEol(old, api.aggregateEol([eol('9', 'Fresh', 'vm-9')], ctx('bulk')), ctx('bulk'));
      expect((old._eolRows as Array<{ component: string }>).map((r) => r.component).sort()).toEqual(['Fresh', 'Old tech', 'Other']);
      expect(old.technical.at(-1)).toBe('Subscription: sub-001');
    });
  });
});

describe('VPC firewall aggregate', () => {
  const vpc = (id: string, title: string, sev = 'HIGH'): WizNode => ({ id, severity: sev, rule: { id: `r-${id}`, name: title, description: 'Firewall text. More.' }, resource: { name: 'fw-1', type: 'FIREWALL', region: 'r', subscription: acct(1) } });
  it('lists the rule names once, critical wins, anything else is high', () => {
    const f = api.aggregateVpcFirewall([vpc('1', 'VPC firewall rule should restrict RDP access', 'LOW'), vpc('2', 'VPC firewall rule should restrict SSH access'), vpc('3', 'VPC firewall rule should restrict SSH access')], ctx());
    expect(f).toMatchObject({ title: 'VPC firewall rules should restrict MULTIPLE accesses', severity: 'high', description: 'נמצאו 3 כללי VPC firewall על משאב fw-1', owner: 'sub-001', policies: [] });
    expect(f.technical).toEqual(['Cloud: AWS', 'Subscription: sub-001', 'Region: r', 'Resource: fw-1', 'Type: FIREWALL', 'Total Rules: 3', '• VPC firewall rule should restrict RDP access', '• VPC firewall rule should restrict SSH access']);
    expect(api.aggregateVpcFirewall([vpc('1', 'VPC firewall rule should restrict RDP access', 'CRITICAL'), vpc('2', 'VPC firewall rule should restrict SSH access')], ctx()).severity).toBe('critical');
  });
});

describe('provisional ids and bookkeeping fields', () => {
  it('builders set a category-prefixed placeholder id and never the pipeline stamps', () => {
    for (const [qt, cat] of [['configurationFindings', 'CSPM'], ['vulnerabilityFindings', 'VULN'], ['secretInstances', 'SECR']] as const) {
      const f = build(qt, { id: 'x' });
      expect(f.id.startsWith(cat)).toBe(true);
      for (const key of ['_ruleKey', '_wizSourceId', '_sourceSubscription']) expect(key in f).toBe(false);
    }
  });
  it('never mutates its input nodes', () => {
    const node: WizNode = { id: 'c', rule: { name: 'R' }, resource: { name: 'a', subscription: acct(1) } };
    const before = JSON.stringify(node);
    api.buildGroup('configurationFindings', [node, { ...node, id: 'd', resource: { name: 'b' } }], ctx());
    expect(JSON.stringify(node)).toBe(before);
  });
});
