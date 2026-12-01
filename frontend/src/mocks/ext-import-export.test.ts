import { describe, expect, it } from 'vitest';
import {
  WIZ_ID_EXAMPLES,
  activeUserRules,
  bulkRowsFor,
  countExclusions,
  excludedByRulesFor,
  exclusionOf,
  isBuiltInExcluded,
  isGoogleDefaultSa,
  lookupWizId,
  matchesUserRule,
  pickedProject,
  queryWizRows,
  resolveScope,
  wizRowsFor,
  type WizRow,
} from './ext-import-export';
import { WIZ_FILTER_CAPS, WIZ_QUERY_TYPES, WIZ_UNSCOPED, bulkDefaultsFor, wizSeverityValue, wizTypesFor } from './wiz';
import { WIZ_QUERY_TYPE_IDS } from './types';

const row = (over: Partial<WizRow> = {}): WizRow => ({
  id: 'x-1',
  typeId: 'configurationFindings',
  title: 'Default network exists in project',
  severity: 'high',
  status: 'OPEN',
  category: 'CSPM',
  resource: 'bastion-101',
  subscription: 'acme-prod',
  shortId: '1a2b3c4d',
  uuid: '1a2b3c4d-0000-4000-a000-000000000000',
  ruleId: 'wc-cspm-1',
  createdAt: '2026-11-01',
  details: [],
  ...over,
});

describe('wiz registry: capability flags come from the backend', () => {
  it('categories follow _QUERY_TYPE_TO_CAT (issues is dynamic and only falls back to CSPM)', () => {
    const cat = Object.fromEntries(WIZ_QUERY_TYPES.map((t) => [t.id, t.category]));
    expect(cat).toMatchObject({
      configurationFindings: 'CSPM',
      vulnerabilityFindings: 'VULN',
      hostConfigurationRuleAssessments: 'HSPM',
      dataFindingsV2: 'DSPM',
      secretInstances: 'SECR',
      excessiveAccessFindings: 'EAPM',
      networkExposures: 'NEXP',
      inventoryFindings: 'EOLM',
      endOfLifeFindings: 'EOLM',
      softwareSupplyChainFindings: 'EOLM',
      malwareFindings: 'HSPM',
    });
  });

  it('ignore-in-Wiz is issues + _PATCH_IGNORE + _FLAT_IGNORE (10 types), never network exposures or malware', () => {
    expect(wizTypesFor('ignoreInWiz').map((t) => t.id).sort()).toEqual(
      ['issues', 'configurationFindings', 'vulnerabilityFindings', 'hostConfigurationRuleAssessments', 'dataFindingsV2', 'secretInstances', 'excessiveAccessFindings', 'inventoryFindings', 'endOfLifeFindings', 'softwareSupplyChainFindings'].sort(),
    );
  });

  it('only secret instances and malware carry a path; by-id searches all 12 types', () => {
    expect(wizTypesFor('path').map((t) => t.id).sort()).toEqual(['malwareFindings', 'secretInstances']);
    expect(wizTypesFor('findById')).toHaveLength(12);
  });

  it('every type has filter capabilities; CSPM filters by result, NEXP and SSC have no severity or status filter', () => {
    for (const id of WIZ_QUERY_TYPE_IDS) expect(WIZ_FILTER_CAPS[id], id).toBeDefined();
    expect(WIZ_FILTER_CAPS.configurationFindings.statusKind).toBe('result');
    expect(WIZ_FILTER_CAPS.configurationFindings.defaultStatuses).toEqual(['FAIL']);
    expect(WIZ_FILTER_CAPS.issues.defaultStatuses).toEqual(['OPEN', 'IN_PROGRESS']);
    expect(WIZ_FILTER_CAPS.endOfLifeFindings.defaultSeverities).toContain('MEDIUM');
    for (const id of ['networkExposures', 'softwareSupplyChainFindings'] as const) {
      expect(WIZ_FILTER_CAPS[id].severities, id).toEqual([]);
      expect(WIZ_FILTER_CAPS[id].statusKind, id).toBe('none');
    }
    expect(wizSeverityValue('dataFindingsV2', 'info')).toBe('INFO');
    expect(wizSeverityValue('configurationFindings', 'info')).toBe('NONE');
    expect(wizSeverityValue('softwareSupplyChainFindings', 'high')).toBeNull();
    expect(bulkDefaultsFor('configurationFindings')).toEqual({ severities: ['CRITICAL', 'HIGH'], statuses: ['FAIL'] });
    expect(WIZ_UNSCOPED.has('softwareSupplyChainFindings')).toBe(true);
  });
});

describe('built-in filter: unused Google default service accounts', () => {
  it('drops only DELETE_PRINCIPAL on a Google default account', () => {
    const base = { typeId: 'excessiveAccessFindings' as const, category: 'EAPM' as const };
    expect(isBuiltInExcluded(row({ ...base, remediation: 'DELETE_PRINCIPAL', principal: '123456-compute@developer.gserviceaccount.com' }))).toBe(true);
    expect(isBuiltInExcluded(row({ ...base, remediation: 'DELETE_PRINCIPAL', principal: 'acme-1@appspot.gserviceaccount.com' }))).toBe(true);
    expect(isBuiltInExcluded(row({ ...base, remediation: 'DETACH_POLICY', principal: '123456-compute@developer.gserviceaccount.com' }))).toBe(false);
    expect(isBuiltInExcluded(row({ ...base, remediation: 'DELETE_PRINCIPAL', principal: 'svc-etl@acme-prod.iam.gserviceaccount.com' }))).toBe(false);
    expect(isBuiltInExcluded(row({ typeId: 'issues', remediation: 'DELETE_PRINCIPAL', principal: '1-compute@developer.gserviceaccount.com' }))).toBe(false);
    expect(isGoogleDefaultSa('svc@acme.iam.gserviceaccount.com')).toBe(false);
  });

  it('the fixtures contain unused default accounts, so the summary count is real (not a fixed share)', () => {
    const eapm = wizRowsFor('excessiveAccessFindings');
    const dropped = eapm.filter(isBuiltInExcluded);
    expect(dropped.length).toBeGreaterThan(0);
    expect(dropped.length).toBeLessThan(eapm.length);
    expect(countExclusions(eapm).builtin).toBe(dropped.length);
    expect(exclusionOf(dropped[0] as WizRow, [])).toBe('builtin');
  });
});

describe('user filter rules applied to raw rows', () => {
  const rule = (over: Partial<Parameters<typeof matchesUserRule>[1]>): Parameters<typeof matchesUserRule>[1] => ({ type: 'title', operator: 'startsWith', pattern: 'x', ...over });

  it('matches title, category and the pair rules case-insensitively; an empty second value never matches', () => {
    const r = row({ title: 'Example credentials found in docs', category: 'SECR', path: 'docs/readme.md', resource: 'repo-file-100', namespace: 'kube-system' });
    expect(matchesUserRule(r, rule({ pattern: 'example credentials', operator: 'startsWith' }))).toBe(true);
    expect(matchesUserRule(r, rule({ pattern: 'CREDENTIALS FOUND', operator: 'contains' }))).toBe(true);
    expect(matchesUserRule(r, rule({ pattern: '^example.*docs$', operator: 'regex' }))).toBe(true);
    expect(matchesUserRule(r, rule({ type: 'category', pattern: 'secr', operator: 'startsWith' }))).toBe(true);
    expect(matchesUserRule(r, rule({ type: 'title+path', pattern: 'Example', path: 'docs/' }))).toBe(true);
    expect(matchesUserRule(r, rule({ type: 'title+path', pattern: 'Example', path: 'src/' }))).toBe(false);
    expect(matchesUserRule(r, rule({ type: 'title+resource', pattern: 'Example', resource: 'repo-' }))).toBe(true);
    expect(matchesUserRule(r, rule({ type: 'title+namespace', pattern: 'Example', namespace: 'kube-' }))).toBe(true);
    expect(matchesUserRule(row({ title: 'Example', path: undefined }), rule({ type: 'title+path', pattern: 'Example', path: 'docs/' }))).toBe(false);
    expect(matchesUserRule(r, rule({ type: 'title+path', pattern: 'Example', path: '' }))).toBe(false);
    expect(matchesUserRule(r, rule({ type: 'path', pattern: 'docs/' }))).toBe(true);
  });

  it('an invalid regex is skipped instead of throwing', () => {
    expect(matchesUserRule(row(), rule({ pattern: '^Default(', operator: 'regex' }))).toBe(false);
  });

  it('exclusionOf reports the rule; the screens count real matches over the fixtures', () => {
    expect(exclusionOf(row(), [{ id: 'r', type: 'title', operator: 'contains', pattern: 'default network', active: true, createdAt: '2026-01-01' }])).toBe('rule');
    expect(exclusionOf(row(), [])).toBeNull();
    const all = WIZ_QUERY_TYPES.flatMap((t) => wizRowsFor(t.id));
    const counts = countExclusions(all);
    const expected = all.filter((r) => exclusionOf(r) === 'rule').length;
    expect(counts.rule).toBe(expected);
    expect(activeUserRules().every((r) => r.active)).toBe(true);
  });

  it('excludedByRulesFor is computed from the bulk defaults of the fixtures', () => {
    for (const t of WIZ_QUERY_TYPES) {
      const rows = bulkRowsFor(t.id, null);
      expect(excludedByRulesFor(t.id), t.id).toBe(rows.filter((r) => exclusionOf(r) === 'rule').length);
      expect(excludedByRulesFor(t.id), t.id).toBeLessThanOrEqual(rows.length);
    }
  });
});

describe('queries honour what Wiz accepts per type', () => {
  it('CSPM filters on the result, not on the status', () => {
    const fail = queryWizRows({ typeId: 'configurationFindings', severities: [], statuses: ['FAIL'], scope: null });
    const pass = queryWizRows({ typeId: 'configurationFindings', severities: [], statuses: ['PASS'], scope: null });
    expect(fail.length).toBeGreaterThan(0);
    expect(pass.length).toBeGreaterThan(0);
    expect(fail.every((r) => r.result === 'FAIL')).toBe(true);
  });

  it('types without a severity or status filter ignore both; a type that cannot be scoped ignores the subscription', () => {
    const all = wizRowsFor('networkExposures');
    expect(queryWizRows({ typeId: 'networkExposures', severities: ['CRITICAL'], statuses: ['RESOLVED'], scope: null })).toHaveLength(all.length);
    const ssc = wizRowsFor('softwareSupplyChainFindings');
    expect(queryWizRows({ typeId: 'softwareSupplyChainFindings', severities: [], statuses: [], scope: { name: 'acme-data', pick: null } })).toHaveLength(ssc.length);
  });

  it('a subscription narrows scoped types', () => {
    const rows = queryWizRows({ typeId: 'issues', severities: [], statuses: [], scope: { name: 'acme-prod', pick: null } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.subscription === 'acme-prod' || r.subscription.includes('acme-prod'))).toBe(true);
  });
});

describe('subscription scope: free text, picks and the unresolved warning', () => {
  it('ids are only used while the pick equals the typed text', () => {
    const project = { id: 'sub-acme-prod', name: 'acme-prod', detail: 'projects/acme-prod · GCP' };
    expect(pickedProject({ name: 'acme-prod', pick: project })).toBe(project);
    expect(pickedProject({ name: 'acme-prod-2', pick: project })).toBeNull();
    expect(pickedProject({ name: 'acme-prod', pick: null })).toBeNull();
    expect(pickedProject(null)).toBeNull();
  });

  it('distinguishes none, picked, resolved free text and unresolved text (results unfiltered + warning)', () => {
    const project = { id: 'sub-acme-prod', name: 'acme-prod', detail: 'x' };
    expect(resolveScope(null).state).toBe('none');
    expect(resolveScope({ name: '  ', pick: null }).state).toBe('none');
    expect(resolveScope({ name: 'acme-prod', pick: project }).state).toBe('picked');
    expect(resolveScope({ name: 'acme-pre', pick: null })).toMatchObject({ state: 'resolved' });
    const un = resolveScope({ name: 'no-such-subscription', pick: null });
    expect(un.state).toBe('unresolved');
    expect(un.subscriptions).toBeNull();
    // unresolved = no filter: every row comes back
    expect(queryWizRows({ typeId: 'issues', severities: [], statuses: [], scope: { name: 'no-such-subscription', pick: null } })).toHaveLength(wizRowsFor('issues').length);
  });
});

describe('by id: free text, many matches, no exclusion', () => {
  it('a rule id matches several findings; free text is searched; empty input finds nothing', () => {
    const rule = lookupWizId(WIZ_ID_EXAMPLES.rule, null);
    expect(rule.kind).toBe('found');
    if (rule.kind === 'found') {
      expect(rule.strategy).toBe('id');
      expect(rule.rows.length).toBeGreaterThan(1);
    }
    const text = lookupWizId('public', null);
    expect(text.kind === 'found' ? text.strategy : 'none').toBe('text');
    expect(lookupWizId('   ', null).kind).toBe('not-found');
    expect(lookupWizId('zzzz-no-such-finding', null).kind).toBe('not-found');
  });

  it('returns rows that a rule or the built-in filter would exclude (the legacy path applies neither)', () => {
    const dropped = wizRowsFor('excessiveAccessFindings').find(isBuiltInExcluded);
    expect(dropped).toBeDefined();
    const hit = lookupWizId((dropped as WizRow).uuid, null);
    expect(hit.kind).toBe('found');
    if (hit.kind === 'found') expect(hit.rows.map((r) => r.id)).toContain((dropped as WizRow).id);
  });
});
