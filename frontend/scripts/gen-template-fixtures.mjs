// Regenerates src/lib/report/templates/__fixtures__/legacy-outputs.json: the OUTPUT of the legacy smart-template modules
// (static/js/src/*-fill.js, apply-templates.js) run in Node on SYNTHETIC inputs (the inputs of tests/test_config_fill.py,
// tests/test_apply_templates.py and tests/test_smart_templates_v4.py, plus a few more). The Vitest parity test compares the typed
// facade (`lib/report/templates/*`, which imports the same modules through `@legacy`) with this file.
// Run:  node scripts/gen-template-fixtures.mjs     (from frontend/; needs only Node, the legacy files stay read-only)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const legacy = (f) => pathToFileURL(resolve(here, '../../static/js/src', f)).href;
const config = await import(legacy('config-fill.js'));
const secret = await import(legacy('secret-fill.js'));
const eapm = await import(legacy('template-fill.js'));
const vpc = await import(legacy('vpc-fill.js'));
const plan = await import(legacy('apply-templates.js'));

const ADV = 'https://app.wiz.io/boards/threat-center/wiz-adv-2026-191';
const IA = 'https://docs.wiz.io/wiz-docs/docs/vulnerability-findings?lng=en#initial-access';
const PSS = 'https://kubernetes.io/docs/concepts/security/pod-security-standards';
const REF = 'https://app.wiz.example/findings/configuration-findings/cloud#rule-r1';

/* ---- 1. the dropdown dispatch of findings.js, for the form (the source is the OPEN form's text) */
const dispatch = (key, category, src) => {
  const s = { title: src.title, description: src.description, impact: src.impact, technical: src.technical.join('\n'), recs: src.recs };
  if (category === 'SECR') return secret.buildSecretFinding(key, secret.extractSecretData(s), s.title);
  if (key === vpc.VPC_MULTI) return vpc.buildVpcFinding(s.description);
  if (config.CONFIG_VARIANTS.indexOf(key) > -1) return config.buildConfigFinding(key, config.extractConfigData(s), s.title);
  return eapm.buildEapmFinding(key, eapm.extractEapmData(s));
};
const empty = { title: '', description: '', impact: '', technical: [], recs: '' };
const GCP_TECH = ['Cloud: GCP', 'Subscription: sub-1', 'Region: me-west1', 'Resource: r1, r2', 'Type: x', '- Linux Ubuntu.', '- pkg:python/boto.'];
const formCases = [
  { name: 'EAPM aws-role complete', key: 'aws-role', category: 'EAPM', src: { ...empty, title: 'AWS excessive access for role r1', description: 'policy `P1` has 2 unused permissions', technical: ['Cloud: AWS', 'Principal: r1', 'Remediation Type: DETACH_POLICY'] } },
  { name: 'EAPM gcp-sa empty form', key: 'gcp-sa', category: 'EAPM', src: empty },
  { name: 'EAPM gcp-group empty form', key: 'gcp-group', category: 'EAPM', src: empty },
  { name: 'SECR git complete', key: 'secret-git', category: 'SECR', src: { ...empty, title: 'Git Credentials (https://u:---REDACTED---@github.com/o/r.git) in Scripts and Code', technical: ['Cloud: AWS', 'Resource: x', 'Type: image', 'Secret Type: GIT_CREDENTIAL', 'Path: /a.sh'] } },
  { name: 'SECR private key empty form', key: 'secret-private-key', category: 'SECR', src: empty },
  { name: 'VPC multi keeps the description', key: 'vpc-multi', category: 'CSPM', src: { ...empty, description: 'נמצאו 3 כללי VPC firewall על משאב fw-1' } },
  { name: 'VPC multi empty description', key: 'vpc-multi', category: 'CSPM', src: empty },
  { name: 'HSPM redis password', key: 'hspm-redis-password', category: 'HSPM', src: { ...empty, title: 'Ensure Redis is configured with a strong password', technical: ['Cloud: GCP', 'Resource: vm-1'] } },
  { name: 'HSPM redis password without resources', key: 'hspm-redis-password', category: 'HSPM', src: { ...empty, title: 'Ensure Redis is configured with a strong password', technical: ['Cloud: GCP'] } },
  { name: 'EOLM with reference to keep', key: 'eolm-end-of-life', category: 'EOLM', src: { ...empty, title: 'רכיבים בסוף חיים (End of Life)', technical: ['- Linux Ubuntu.', 'Subscription: s1', 'Reference: https://app.wiz.example/x'] } },
  { name: 'CSPM-001 advisory + known vulnerability', key: 'cspm-internet-container-vuln', category: 'CSPM', src: { ...empty, title: 'Internet-facing container using image affected by Broccoli2Shell and validated in runtime', description: `see ${ADV}.`, technical: ['Cloud: GCP', 'Entity: img-a, img-b', `Reference: ${REF}`] } },
  { name: 'CSPM-004 namespace + pss link', key: 'cspm-namespace-pss', category: 'CSPM', src: { ...empty, title: 'Kubernetes namespace should have pod security level assigned', description: `rule detail ${PSS}`, technical: ['Cloud: GCP', 'Namespace: payments', 'Resource: ns-payments'] } },
  { name: 'VULN-001 aggregated', key: 'vuln-aggregated', category: 'VULN', src: { ...empty, title: 'Multiple vulnerabilities with high and above severity', technical: ['Total Vulnerabilities: 12', 'Critical: 2', 'High: 10', 'Affected Resources: img-a, img-b', 'Subscription: s1'] } },
  { name: 'unknown variant', key: 'no-such-variant', category: 'EAPM', src: empty },
].map((c) => ({ ...c, built: dispatch(c.key, c.category, c.src) }));

/* ---- 2. config-fill: variant pick + build for every Wiz title (tests/test_config_fill.py) */
const CASES = [
  ['CSPM', 'VPC firewall rule should not allow access from any IP'],
  ['CSPM', 'VPC firewall rule should allow access to specific private networks only'],
  ['CSPM', 'VPC firewall rule should allow access over specific ports only'],
  ['CSPM', 'VPC firewall rule should restrict access over uncommon ports'],
  ['CSPM', 'VPC firewall rule should restrict VNC access (TCP - ports 5500, 5800 and 5900)'],
  ['CSPM', 'VPC subnet should have Private Google Access enabled'],
  ['CSPM', 'Compute instance should not use the default Compute Engine service account with full API access'],
  ['HSPM', 'Ensure CopyFail2 and DirtyFrag vulnerable kernel modules are disabled'],
  ['HSPM', 'Check if CUPS browsed was installed and was active at least once'],
  ['HSPM', "Ensure Redis is in 'protected-mode'"],
  ['HSPM', 'Ensure Redis is configured with a strong password'],
  ['EOLM', 'רכיבים בסוף חיים (End of Life)'],
  ['SECR', 'VPC firewall rule should not allow access from any IP'],
  ['CSPM', 'Some other rule'],
];
const build = (category, title, technical) => {
  const variant = config.pickConfigVariant(category, title);
  const built = variant ? config.buildConfigFinding(variant, config.extractConfigData({ title, technical }), title) : null;
  return { category, title, technical, variant, built };
};
const configCases = [
  ...CASES.map(([c, t]) => build(c, t, GCP_TECH)),
  build('CSPM', CASES[0][1], ['Resource: a, b, c ועוד 3...']),
  build('HSPM', CASES[8][1], ['Cloud: GCP']),
  build('CSPM', CASES[5][1], ['Region: me-west1', 'Resource: sub-a']),
  build('CSPM', CASES[5][1], ['Region: me-west1', 'Resource: sub-a, sub-b']),
  build('EOLM', CASES[11][1], ['- OpenSSL, EOL date 2025-01-31.', '- pkg:python/boto.', '- OpenSSL.', 'Subscription: s1, s2']),
  build('EOLM', CASES[11][1], Array.from({ length: 11 }, (_, i) => `- comp${i}.`).concat(['Subscription: s1'])),
];

/* ---- 3. import-time plan + apply (tests/test_apply_templates.py), on copies */
const F = (o) => ({ description: 'old', impact: 'old', recs: ['old'], technical: [], ...o });
const importInputs = [
  F({ category: 'SECR', title: 'Git Credentials (https://u:---REDACTED---@github.com/o/r.git) in Scripts and Code', technical: ['Cloud: AWS', 'Resource: x', 'Type: image', 'Secret Type: GIT_CREDENTIAL', 'Path: /a.sh'] }),
  F({ category: 'EAPM', title: 'AWS excessive access for role r1', description: 'policy `P1` has 2 unused permissions', technical: ['Cloud: AWS', 'Principal: r1', 'Remediation Type: DETACH_POLICY'] }),
  F({ category: 'EAPM', title: 'AWS excessive access', description: '', technical: ['Cloud: AWS'] }),
  F({ category: 'CSPM', title: 'x', description: 'd', impact: 'i', recs: ['r'] }),
  F({ category: 'CSPM', title: 'VPC firewall rules should restrict MULTIPLE accesses', description: 'נמצאו 3 כללי VPC firewall על משאב fw-1', technical: ['Resource: fw-1'] }),
  F({ category: 'CSPM', title: 'VPC firewall rule should restrict SSH access', description: 'd' }),
  F({ category: 'HSPM', title: 'Ensure Redis is configured with a strong password', description: 'd', technical: ['Cloud: GCP', 'Resource: vm-1'] }),
  F({ category: 'EOLM', title: 'רכיבים בסוף חיים (End of Life)', description: 'זוהו 1 רכיבים', technical: ['- Linux Ubuntu.', 'Subscription: s1'] }),
  F({ category: 'HSPM', title: 'Ensure Redis is configured with a strong password', description: 'd', technical: ['Cloud: GCP'] }),
  F({ category: 'CSPM', title: 'Internet-facing container using image affected by Broccoli2Shell and validated in runtime', description: `see ${ADV}.`, technical: ['Cloud: GCP', 'Entity: img-a', 'Type: container image', `Reference: ${REF}`] }),
  F({ category: 'CSPM', title: 'Internet-facing container using an image with initial access vulnerabilities and data access to sensitive data', description: `x ${IA}`, technical: ['Cloud: GCP', 'Entity: img-a', 'Subscription: s1', `Reference: ${REF}`] }),
];
const copies = importInputs.map((f) => ({ ...f, recs: [...f.recs], technical: [...f.technical] }));
const planned = plan.planTemplates(copies);
const plannedIdx = planned.map((p) => copies.indexOf(p.finding));
const changed = plan.applyPlan(planned);

const out = {
  note: 'GENERATED by scripts/gen-template-fixtures.mjs from the legacy modules in static/js/src. Synthetic inputs only. Do not edit by hand.',
  dropdown: config.configDropdownEntries(),
  formCases,
  configCases,
  importPlan: { inputs: importInputs, plannedIndexes: plannedIdx, changed, outputs: copies },
};
const target = resolve(here, '../src/lib/report/templates/__fixtures__/legacy-outputs.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('wrote', target, 'formCases', formCases.length, 'configCases', configCases.length, 'planned', plannedIdx.length);
