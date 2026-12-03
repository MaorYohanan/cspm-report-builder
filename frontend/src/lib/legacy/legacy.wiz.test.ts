import { describe, expect, it } from 'vitest';
import { SEVERITY_PRIORITY_MAP, applyPriorityDefault, fillPriorityDefaults, followSeverityChange } from '@legacy/priority-defaults.js';
import { eapmPrincipalName, isBuiltInExcluded, isUnusedGoogleDefaultSaNode } from '@legacy/builtin-exclude.js';
import { findUrls } from '@legacy/linkify.js';
import { NAMESPACE_LINE_PREFIX, findingNamespaces, itemNamespace, itemsNamespaces, namespaceTechLines, podNamespace, syncNamespaceLine, withNamespaceLine } from '@legacy/pod-namespace.js';
import { newFindingsSince, snapshotFindings } from '@legacy/new-findings.js';
import { TECH_ITEM_CAP, hasReferenceUrl, isReferenceLine, isWizPortalUrl } from '@legacy/report-technical.js';
import { RESOURCE_CAP, capResourceLine, capResourceLines, findResourceLineIndex, formatResourceValue, getFullResources, mergeSecretReference, moveReferenceToEnd, parseResourceValue } from '@legacy/resource-cap.js';
import { GOOGLE_DEFAULT_SA_RE, isGoogleDefaultSa, splitServiceAccountName, techValue } from '@legacy/template-fill.js';
import { buildWizReference, itemAccounts } from '@legacy/wiz-reference.js';
import { fixtureBody } from '../../test/fixtures';
import type { WizNode } from '../wiz/types';

/*
 * Phase 6: the pure Wiz-import modules imported through `@legacy` (typed in `legacy.d.ts`), run on the SYNTHETIC fixture nodes. Proves the alias reaches each
 * module, the ambient typings match the real exports, and the legacy behaviour the TypeScript pipeline will rely on (plan A2).
 */
const nodesOf = (type: string): WizNode[] => (fixtureBody<Record<string, { nodes: WizNode[] }>>(`wiz.issues.${type}`)[type] as { nodes: WizNode[] }).nodes;

describe('@legacy Wiz import modules (typings match the real exports)', () => {
  it('builtin-exclude: only an UNUSED Google default service account (DELETE_PRINCIPAL) is filtered, by principal name and remediation', () => {
    const [unusedDefault, attachedDefault, custom] = nodesOf('excessiveAccessFindings');
    expect(eapmPrincipalName(unusedDefault)).toBe('projects/example-project-001/serviceAccounts/example-compute@developer.gserviceaccount.com');
    expect(isBuiltInExcluded(unusedDefault, 'excessiveAccessFindings')).toBe(true);
    expect(isBuiltInExcluded(attachedDefault, 'excessiveAccessFindings')).toBe(false); // a default SA but DETACH_POLICY
    expect(isBuiltInExcluded(custom, 'excessiveAccessFindings')).toBe(false);
    expect(isBuiltInExcluded(unusedDefault, 'issues')).toBe(false); // the EAPM type only
    expect(isUnusedGoogleDefaultSaNode(unusedDefault, 'excessiveAccessFindings')).toBe(true);
  });

  it('template-fill helpers: the default-SA regex (4 shapes), the service-account name split, techValue', () => {
    for (const email of ['123-compute@developer.gserviceaccount.com', '123@cloudservices.gserviceaccount.com', '123@cloudbuild.gserviceaccount.com', 'p@appspot.gserviceaccount.com']) expect(isGoogleDefaultSa(email)).toBe(true);
    expect(GOOGLE_DEFAULT_SA_RE.test('svc@example.com')).toBe(false);
    expect(splitServiceAccountName('projects/p-1/serviceAccounts/a@b.com')).toEqual({ email: 'a@b.com', project: 'p-1' });
    expect(splitServiceAccountName('projects/-/serviceAccounts/a@b.com')).toEqual({ email: 'a@b.com', project: null });
    expect(splitServiceAccountName('not a name')).toBeNull();
    expect(techValue(['Cloud: GCP', 'Subscription: sub-001'], 'subscription')).toBe('sub-001');
  });

  it('pod-namespace: the namespace of a pod finding comes from providerId; lines are replaced in place; nothing is invented', () => {
    const nodes = nodesOf('configurationFindings');
    expect(itemNamespace(nodes[1], 'configurationFindings')).toBe('payments');
    expect(itemNamespace(nodes[0], 'configurationFindings')).toBeNull();
    expect(itemsNamespaces(nodes, 'configurationFindings')).toEqual(['payments']);
    expect(podNamespace({ type: 'POD', name: 'p', providerId: 'x/pod/ns/p' })).toBe('ns');
    expect(namespaceTechLines(['a', 'a', 'b'])).toEqual([`${NAMESPACE_LINE_PREFIX} a, b`]);
    expect(withNamespaceLine(['Cloud: GCP', 'Type: pod', 'Resource: r'], ['ns'])).toEqual(['Cloud: GCP', 'Type: pod', 'Namespace: ns', 'Resource: r']);
    const finding = { technical: ['Type: pod', 'Resource: r'] };
    syncNamespaceLine(finding, [nodes[1] as WizNode], 'configurationFindings', false);
    expect(finding.technical).toEqual(['Type: pod', 'Namespace: payments', 'Resource: r']);
    expect(findingNamespaces(finding)).toEqual(['payments']);
  });

  it('resource-cap: 5 names then the "and N more" suffix, the full list in _resources, the Reference line stays last', () => {
    const finding: { technical: string[]; _resources?: string[] } = { technical: ['Type: bucket', 'Resource: a, b, c, d, e, f, g', 'Reference: https://example.invalid/x'] };
    capResourceLine(finding);
    expect(RESOURCE_CAP).toBe(5);
    expect(finding.technical[1]).toMatch(/^Resource: a, b, c, d, e .+ 2\.\.\.$/);
    expect(finding._resources).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(finding.technical.at(-1)).toBe('Reference: https://example.invalid/x');
    expect(findResourceLineIndex(finding.technical)).toBe(1);
    expect(getFullResources(finding)).toHaveLength(7);
    expect(formatResourceValue(['a', 'b'])).toBe('a, b');
    expect(parseResourceValue(finding.technical[1]?.slice('Resource:'.length))).toEqual(['a', 'b', 'c', 'd', 'e']);
    const moved = { technical: ['Reference: https://example.invalid/x', 'Type: t'] };
    moveReferenceToEnd(moved);
    expect(moved.technical).toEqual(['Type: t', 'Reference: https://example.invalid/x']);
    const many = { technical: ['Resource: a, b, c, d, e, f'], _wizRef: 'https://app.wiz.io/issues?filters=x' };
    capResourceLines([many]);
    expect(many.technical.at(-1)).toBe('Reference: https://app.wiz.io/issues?filters=x');
    expect(many).not.toHaveProperty('_wizRef');
    expect(mergeSecretReference({ technical: ['Type: t'] }, [], [])).toBe(false);
  });

  it('wiz-reference + report-technical + linkify: the portal link of an EOL / issues import and the URL helpers', () => {
    const eol = nodesOf('endOfLifeFindings');
    expect(itemAccounts('endOfLifeFindings', eol).map((a) => a.id)).toEqual(['ext-001', 'ext-002', 'ext-003']);
    const url = buildWizReference('endOfLifeFindings', eol, {});
    expect(url).toMatch(/^https:\/\/app\.wiz\.io\/findings\/end-of-life-findings\?filters=/);
    expect(buildWizReference('issues', [], { title: 'Example finding 001' })).toMatch(/^https:\/\/app\.wiz\.io\/issues\?filters=/);
    expect(buildWizReference('vulnerabilityFindings', [], {})).toBeNull(); // never invented without an account
    expect(isWizPortalUrl(url)).toBe(true);
    expect(isWizPortalUrl('https://example.invalid/x')).toBe(false);
    expect(isReferenceLine('Reference: https://example.invalid/x')).toBe(true);
    expect(hasReferenceUrl(['Type: t', 'Reference: https://example.invalid/x'])).toBe(true);
    expect(findUrls('see https://example.invalid/a, then https://example.invalid/b.')).toEqual(['https://example.invalid/a', 'https://example.invalid/b']);
    expect(TECH_ITEM_CAP).toBe(12);
  });

  it('priority-defaults (completed typing) and new-findings (object identity, immune to splices)', () => {
    const f = { severity: 'high', priority: '' };
    expect(applyPriorityDefault(f).priority).toBe(SEVERITY_PRIORITY_MAP.high);
    expect(fillPriorityDefaults([{ severity: 'critical', priority: '' }, { severity: 'low', priority: 'custom' }, { severity: 'info', priority: '' }])).toBe(1);
    const g = { severity: 'low', priority: SEVERITY_PRIORITY_MAP.high };
    expect(followSeverityChange(g, 'high')).toBe(true);
    expect(g.priority).toBe(SEVERITY_PRIORITY_MAP.low);
    const a = { id: 'a' };
    const b = { id: 'b' };
    const before = snapshotFindings([a, b]);
    const created = { id: 'c' };
    expect(newFindingsSince(before, [b, created])).toEqual([created]); // `a` was spliced out: positional slicing would have lied
  });
});
