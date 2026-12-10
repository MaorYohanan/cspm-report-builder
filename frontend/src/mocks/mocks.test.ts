import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_ENTITY_BY_ACTION, AUDIT_ENTITY_TYPES } from '../lib/auditVocabulary';
import { MEMORY_SOURCES } from '../lib/memoryKinds';
import { PRIORITY_VALUES } from '../lib/priority';
import { SCAN_FREQUENCIES } from '../lib/productRules';
import { RISK_TIER_MAX } from '../lib/riskTier';
import { lastPublished } from '../lib/versioning';
import {
  ACTIVITY,
  AUDIT_EVENTS,
  AUDIT_FIXTURE_ACTIONS,
  CATEGORIES,
  CLOUDS,
  ENVS,
  EXCEPTIONS,
  FILTER_RULES,
  FINDINGS,
  FINDING_BY_ID,
  FINDING_STATES,
  LEGACY_RULE_TYPE,
  LIBRARY_FILES,
  MEMORY_ENTRIES,
  NOTIFICATIONS,
  ORG_TEMPLATES,
  PALETTE_ENTRIES,
  PIPELINE,
  PRIORITIES,
  PRODUCTS,
  PRODUCTS_WITHOUT_PUBLISHED,
  PRODUCT_BY_ID,
  PRODUCT_VERSIONS,
  REPORT,
  REPORT_SUMMARY,
  ROLES,
  ROLE_INFO,
  RULE_OPERATORS,
  RULE_TYPES,
  SCAN_RESULTS,
  SCAN_STATUSES,
  SEVERITIES,
  SHORTCUTS,
  USERS,
  VERSION_DIFFS,
  WIZ_QUERY_TYPES,
  WIZ_QUERY_TYPE_IDS,
  WIZ_SUBSCRIPTIONS,
  addDays,
  countByCategory,
  countByOwner,
  countByScanStatus,
  countBySeverity,
  countByState,
  daysBetween,
  filterFindings,
  groupBySeverity,
  riskBreakdown,
  riskScore,
  riskTier,
  scanDue,
  sortBySeverity,
  summarize,
  wizTypesFor,
  type Finding,
} from './index';

const unique = (ids: readonly string[]) => new Set(ids).size === ids.length;
const dupes = (ids: readonly string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);

describe('fixture integrity: ids and enums', () => {
  const collections: Record<string, readonly string[]> = {
    findings: FINDINGS.map((f) => f.id),
    products: PRODUCTS.map((p) => p.id),
    versions: PRODUCT_VERSIONS.map((v) => v.id),
    scans: SCAN_RESULTS.map((s) => s.id),
    exceptions: EXCEPTIONS.map((e) => e.id),
    rules: FILTER_RULES.map((r) => r.id),
    memory: MEMORY_ENTRIES.map((m) => m.id),
    users: USERS.map((u) => u.id),
    templates: ORG_TEMPLATES.map((t) => t.id),
    audit: AUDIT_EVENTS.map((a) => a.id),
    library: LIBRARY_FILES.map((f) => f.id),
    subscriptions: WIZ_SUBSCRIPTIONS.map((s) => s.id),
    notifications: NOTIFICATIONS.map((n) => n.id),
    activity: ACTIVITY.map((a) => a.id),
    shortcuts: SHORTCUTS.map((s) => s.id),
    palette: PALETTE_ENTRIES.map((p) => p.id),
    wizTypes: WIZ_QUERY_TYPES.map((t) => t.id),
  };
  for (const [name, ids] of Object.entries(collections)) {
    it(`${name}: ids are unique and non-empty`, () => {
      expect(ids.length).toBeGreaterThan(0);
      expect(dupes(ids), `duplicates in ${name}`).toEqual([]);
      expect(ids.every((id) => id.length > 0)).toBe(true);
    });
  }

  it('findings use valid enums and carry rich content', () => {
    for (const f of FINDINGS) {
      expect(SEVERITIES, f.id).toContain(f.severity);
      expect(CATEGORIES, f.id).toContain(f.category);
      expect(FINDING_STATES, f.id).toContain(f.state);
      expect(f.priority === '' || PRIORITIES.includes(f.priority), `${f.id} priority is a legacy tier or empty`).toBe(true);
      expect(ENVS, f.id).toContain(f.env);
      expect(f.id.startsWith(f.category), `${f.id} prefix matches category`).toBe(true);
      expect(f.title.length, f.id).toBeGreaterThan(10);
      expect(f.recommendations.length, f.id).toBeGreaterThan(0);
      expect(f.technical.length, f.id).toBeGreaterThan(0);
      expect(PRODUCT_BY_ID.has(f.productId), f.id).toBe(true);
      expect(f.source === 'manual' || WIZ_QUERY_TYPE_IDS.includes(f.source), f.id).toBe(true);
    }
  });

  it('has roughly 60 findings spread over states, severities and categories', () => {
    expect(FINDINGS.length).toBe(60);
    const states = countByState(FINDINGS);
    expect(states).toEqual({ normal: 31, temporary: 8, acknowledged: 11, excluded: 10, looseMatch: 4 });
    for (const s of SEVERITIES) expect(countBySeverity(FINDINGS)[s], s).toBeGreaterThan(0);
    expect(countByCategory(FINDINGS).length).toBe(CATEGORIES.length);
    expect(FINDINGS.some((f) => f.title.length > 100), 'a long title exists').toBe(true);
    expect(FINDINGS.some((f) => f.evidence.length > 0), 'evidence stubs exist').toBe(true);
  });

  it('every dismissed finding has an exception with the matching kind; normal ones have none', () => {
    const kindOf = { excluded: 'exclude', acknowledged: 'acknowledge', temporary: 'temporary' } as const;
    for (const f of FINDINGS) {
      if (f.state === 'normal') expect(f.exception, f.id).toBeUndefined();
      else expect(f.exception?.kind, f.id).toBe(kindOf[f.state]);
    }
  });

  it('products, versions and cloud enums are valid and consistent', () => {
    for (const p of PRODUCTS) {
      expect(CLOUDS).toContain(p.cloud);
      expect(ENVS).toContain(p.env);
      expect(SCAN_STATUSES).toContain(p.scanStatus);
      expect(p.openFindings).toBe(Object.values(p.severity).reduce((a, b) => a + b, 0));
      expect(p.subscriptionIds.every((id) => WIZ_SUBSCRIPTIONS.some((s) => s.id === id)), p.id).toBe(true);
      const versions = PRODUCT_VERSIONS.filter((v) => v.productId === p.id);
      expect(versions.length, p.id).toBeGreaterThan(0);
      const latest = versions[versions.length - 1]!;
      expect(latest.version, `${p.id} latest version`).toBe(p.version);
      expect(latest.risk, `${p.id} latest risk`).toBe(p.risk);
      expect(latest.findingsCount, `${p.id} latest findings`).toBe(p.openFindings);
    }
    expect(PRODUCTS.length).toBeGreaterThanOrEqual(6);
    expect(PRODUCTS.length).toBeLessThanOrEqual(8);
  });

  it('the current product matches the current report findings exactly', () => {
    const p = PRODUCT_BY_ID.get('payments-platform')!;
    expect(p.openFindings).toBe(FINDINGS.length);
    expect(p.severity).toEqual(countBySeverity(FINDINGS));
    expect(p.risk).toBe(riskScore(FINDINGS));
    expect(REPORT.productId).toBe(p.id);
    expect(REPORT.version).toBe(p.version);
    expect(PRODUCT_VERSIONS.filter((v) => v.productId === p.id && v.status === 'draft')).toHaveLength(1);
  });

  it('product versions: each product has at most one draft and it is the latest', () => {
    for (const p of PRODUCTS) {
      const vs = PRODUCT_VERSIONS.filter((v) => v.productId === p.id);
      const drafts = vs.filter((v) => v.status === 'draft');
      expect(drafts.length).toBeLessThanOrEqual(1);
      if (drafts[0]) expect(vs[vs.length - 1]).toBe(drafts[0]);
      expect(vs.every((v) => v.tier === riskTier(v.risk))).toBe(true);
    }
  });

  it('covers all four scan states and all four risk tiers in the pipeline', () => {
    expect(new Set(PIPELINE.map((r) => r.status))).toEqual(new Set(SCAN_STATUSES));
    expect(new Set(PIPELINE.map((r) => r.tier))).toEqual(new Set([1, 2, 3, 4]));
    for (const row of PIPELINE) {
      const due = scanDue(row.lastPublishedAt, row.frequency);
      expect(row.status, row.name).toBe(due.status);
      expect(row.daysOverdue, row.name).toBe(due.daysOverdue);
    }
  });

  it('version diffs reference real findings for added/changed and use valid severities', () => {
    expect(VERSION_DIFFS.length).toBeGreaterThan(0);
    for (const d of VERSION_DIFFS) {
      expect(PRODUCT_BY_ID.has(d.productId)).toBe(true);
      const versions = PRODUCT_VERSIONS.filter((v) => v.productId === d.productId).map((v) => v.version);
      expect(versions).toContain(d.from);
      expect(versions).toContain(d.to);
      if (d.productId === 'payments-platform' && d.to === '2.1') {
        for (const x of [...d.added, ...d.changed]) expect(FINDING_BY_ID.has(x.id), x.id).toBe(true);
        expect(d.riskAfter).toBe(riskScore(FINDINGS));
      }
      for (const x of [...d.added, ...d.removed, ...d.changed]) expect(SEVERITIES).toContain(x.severity);
    }
  });

  it('scan results are internally consistent (partial has failed types, counts add up)', () => {
    expect(new Set(SCAN_RESULTS.map((s) => s.status))).toEqual(new Set(['done', 'partial', 'running', 'failed']));
    for (const s of SCAN_RESULTS) {
      expect(PRODUCT_BY_ID.has(s.productId)).toBe(true);
      expect(s.queryTypes.reduce((n, q) => n + q.count, 0), s.id).toBe(s.fetched);
      expect(s.imported + s.excludedByRules, s.id).toBeLessThanOrEqual(s.fetched);
      for (const q of s.queryTypes) expect(WIZ_QUERY_TYPE_IDS).toContain(q.type);
      if (s.status === 'partial') expect(s.queryTypes.some((q) => q.status === 'failed')).toBe(true);
      if (s.status === 'running') expect(s.finishedAt).toBeNull();
      for (const r of s.skippedRules) expect(FILTER_RULES.some((x) => x.id === r.ruleId), r.ruleId).toBe(true);
    }
    expect(SCAN_RESULTS.some((s) => s.excludedByRules > 0 && s.skippedRules.length > 0)).toBe(true);
  });

  it('exceptions: shaped like /api/exceptions (published versions only, temporary is a flag, no author or date of its own)', () => {
    const dismissed = FINDINGS.filter((f) => f.state !== 'normal');
    const cur = EXCEPTIONS.filter((e) => e.productId === 'payments-platform');
    expect(cur.map((e) => e.findingId).sort()).toEqual(dismissed.map((f) => f.id).sort());
    expect(new Set(EXCEPTIONS.map((e) => e.kind))).toEqual(new Set(['exclude', 'acknowledge']));
    expect(EXCEPTIONS.some((e) => e.temporary && e.kind === 'exclude') && EXCEPTIONS.some((e) => e.temporary && e.kind === 'acknowledge')).toBe(true);
    for (const e of EXCEPTIONS) {
      expect(Object.keys(e).sort(), e.id).toEqual(['category', 'findingId', 'id', 'kind', 'productId', 'publishedAt', 'reason', 'severity', 'temporary', 'title']);
      expect(PRODUCT_BY_ID.has(e.productId)).toBe(true);
      expect(CATEGORIES, e.id).toContain(e.category);
      expect(e.reason.length, e.id).toBeGreaterThan(0);
      // read from the latest PUBLISHED version: a product without one never has a row
      expect(PRODUCT_BY_ID.get(e.productId)?.lastPublishedAt, e.id).toBe(e.publishedAt);
    }
    expect(PRODUCTS_WITHOUT_PUBLISHED.length).toBeGreaterThan(0);
    for (const id of PRODUCTS_WITHOUT_PUBLISHED) expect(EXCEPTIONS.some((e) => e.productId === id), id).toBe(false);
  });

  it('filter rules: only the stored fields, valid enums, every type present (plus the legacy path rule), regex rules compile (except the deliberately broken one)', () => {
    expect(new Set(FILTER_RULES.map((r) => r.type))).toEqual(new Set([...RULE_TYPES, LEGACY_RULE_TYPE]));
    expect(new Set(FILTER_RULES.map((r) => r.operator))).toEqual(new Set(RULE_OPERATORS));
    expect(FILTER_RULES.some((r) => !r.active)).toBe(true);
    for (const r of FILTER_RULES) {
      // No scope / note / createdBy / hits: the API stores field, operator, pattern, active and created_at only.
      for (const key of Object.keys(r)) expect(['id', 'type', 'operator', 'pattern', 'path', 'resource', 'namespace', 'active', 'createdAt'], `${r.id}.${key}`).toContain(key);
      if (r.type === 'title+path') expect(r.path, r.id).toBeTruthy();
      if (r.type === 'title+resource') expect(r.resource, r.id).toBeTruthy();
      if (r.type === 'title+namespace') expect(r.namespace, r.id).toBeTruthy();
      if (r.operator === 'regex') {
        const compiles = () => new RegExp(r.pattern);
        if (r.id === 'rule-007') expect(compiles).toThrow();
        else expect(compiles, r.id).not.toThrow();
      }
    }
  });

  it('product memory: only the backend fields and the four backend sources, products exist, keys are unique', () => {
    for (const m of MEMORY_ENTRIES) {
      expect(MEMORY_SOURCES).toContain(m.source);
      expect(PRODUCT_BY_ID.has(m.productId)).toBe(true);
      expect(Object.keys(m).sort(), m.id).toEqual(['id', 'productId', 'reason', 'ruleKey', 'source', 'subscription', 'title']);
      expect(m.title, m.id).toBe(m.title.toLowerCase().trim()); // stored lower-cased and stripped
      expect(m.reason.length, m.id).toBeLessThanOrEqual(1000);
    }
    expect(new Set(MEMORY_ENTRIES.map((m) => m.source))).toEqual(new Set(MEMORY_SOURCES));
    const keys = MEMORY_ENTRIES.map((m) => `${m.productId}|${m.subscription}|${m.title}`);
    expect(dupes(keys)).toEqual([]);
    expect(MEMORY_ENTRIES.some((m) => m.ruleKey !== null && /^[a-z]+\|.+$/.test(m.ruleKey))).toBe(true);
  });

  it('users carry only what the API returns, and audit events use the 28 real actions', () => {
    expect(new Set(USERS.map((u) => u.role))).toEqual(new Set(ROLES));
    expect(ROLE_INFO.map((r) => r.id)).toEqual([...ROLES]);
    for (const u of USERS) expect(Object.keys(u).sort(), u.id).toEqual(['createdAt', 'email', 'id', 'role']);
    expect(AUDIT_ACTIONS).toHaveLength(28);
    const emails = new Set(USERS.map((u) => u.email));
    for (const e of AUDIT_EVENTS) {
      expect(AUDIT_ACTIONS, e.id).toContain(e.action);
      expect(AUDIT_ENTITY_TYPES, e.id).toContain(e.entity.type);
      expect(e.entity.type, e.id).toBe(AUDIT_ENTITY_BY_ACTION[e.action]);
      expect(Object.keys(e).sort(), e.id).toEqual(['action', 'actor', 'at', 'details', 'entity', 'id', 'ip', 'productId', 'userAgent']);
      // The actor is an e-mail of a known user, or a non-person actor; system events have no IP or user agent.
      if (e.actor === 'system') expect([e.ip, e.userAgent], e.id).toEqual([null, null]);
      else if (e.actor !== 'app-token' && e.actor !== 'anonymous') expect(emails.has(e.actor), `${e.id} actor ${e.actor}`).toBe(true); // anonymous = failed sign-in
      // a deleted product (product.delete) is no longer in the registry
      if (e.productId && e.action !== 'product.delete') expect(PRODUCT_BY_ID.has(e.productId)).toBe(true);
    }
    const times = AUDIT_EVENTS.map((e) => Date.parse(e.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    // The fixtures exercise every action and every entity type.
    expect(new Set(AUDIT_FIXTURE_ACTIONS)).toEqual(new Set(AUDIT_ACTIONS));
    expect(new Set(AUDIT_EVENTS.map((e) => e.entity.type))).toEqual(new Set(AUDIT_ENTITY_TYPES));
    // details: parsed JSON (object), plain text or null.
    expect(AUDIT_EVENTS.some((e) => e.entity.id === null)).toBe(true);
  });

  it('templates and library entries are valid and carry only API fields', () => {
    expect(ORG_TEMPLATES.some((t) => t.active) && ORG_TEMPLATES.some((t) => !t.active)).toBe(true);
    for (const t of ORG_TEMPLATES) {
      expect(CATEGORIES).toContain(t.category);
      expect(SEVERITIES).toContain(t.severity);
      expect(Object.keys(t).sort(), t.id).toEqual(['active', 'category', 'createdAt', 'description', 'id', 'impact', 'name', 'recommendations', 'severity', 'title']);
      expect(t.description, t.id).not.toMatch(/\{[a-zA-Z]+\}/); // templates fill nothing: no placeholder syntax
    }
    expect(new Set(ORG_TEMPLATES.map((t) => t.category)).has('NEXP')).toBe(true);
    for (const f of LIBRARY_FILES) {
      expect(Object.keys(f).every((k) => ['id', 'name', 'kind', 'origin', 'sizeBytes', 'client', 'reportDate', 'corrupted'].includes(k)), f.id).toBe(true);
      if (f.origin === 'generated') expect([f.client, f.reportDate, f.corrupted], f.id).toEqual([undefined, undefined, undefined]);
    }
    expect(LIBRARY_FILES.some((f) => f.origin === 'saved-state') && LIBRARY_FILES.some((f) => f.origin === 'generated')).toBe(true);
    expect(LIBRARY_FILES.some((f) => f.corrupted)).toBe(true);
  });

  it('report details are consistent with the findings', () => {
    expect(REPORT.envStages.length).toBeGreaterThan(1);
    expect(REPORT.keyTopics.length).toBeGreaterThan(2);
    expect(REPORT.execSummary).toContain(`${REPORT_SUMMARY.total} ממצאים`);
    expect(REPORT.execSummary).toContain(`${REPORT_SUMMARY.states.normal} פעילים`);
    expect(REPORT.execSummary).toContain(`ציון הסיכון הנוכחי הוא ${REPORT_SUMMARY.risk} (דרגה ${REPORT_SUMMARY.tier})`);
    expect(REPORT.execSummary).toContain(`${REPORT_SUMMARY.total - REPORT_SUMMARY.states.normal} ממצאים בהתאם`);
    expect(REPORT_SUMMARY.scoringSeverity.critical).toBe(3);
    expect(REPORT.checklist.find((c) => c.id === 'ck-4')?.warning).toContain(String(REPORT_SUMMARY.states.looseMatch));
  });

  it('Wiz registry: 12 types, shared flags, G5 parity (EOL, malware and SSC are everywhere)', () => {
    expect(WIZ_QUERY_TYPES.map((t) => t.id)).toEqual([...WIZ_QUERY_TYPE_IDS]);
    expect(WIZ_QUERY_TYPES).toHaveLength(12);
    for (const t of WIZ_QUERY_TYPES) {
      expect(t.label.he.length).toBeGreaterThan(0);
      expect(t.label.en.length).toBeGreaterThan(0);
      expect(CATEGORIES).toContain(t.category);
    }
    for (const id of ['endOfLifeFindings', 'malwareFindings', 'softwareSupplyChainFindings'] as const) {
      const t = WIZ_QUERY_TYPES.find((x) => x.id === id)!;
      expect([t.availableInManual, t.availableInBulk, t.pipeline]).toEqual([true, true, true]);
    }
    expect(wizTypesFor('manual')).toHaveLength(12);
    expect(wizTypesFor('ignoreInWiz').length).toBeLessThan(12);
    expect(wizTypesFor('ignoreInWiz').every((t) => t.ignoreInWiz)).toBe(true);
    expect(wizTypesFor('path').map((t) => t.id)).toContain('secretInstances');
    expect(unique(WIZ_QUERY_TYPES.map((t) => t.label.en))).toBe(true);
  });

  it('shell fixtures: notifications, shortcuts and palette routes are well-formed', () => {
    // The bell shows overdue scans only, derived from the pipeline.
    expect(NOTIFICATIONS.every((n) => n.kind === 'scan-overdue')).toBe(true);
    expect(NOTIFICATIONS.map((n) => n.id).sort()).toEqual(PIPELINE.filter((r) => r.status === 'overdue').map((r) => `n-overdue-${r.productId}`).sort());
    for (const n of NOTIFICATIONS) expect(n.href.startsWith('/mock/')).toBe(true);
    for (const a of ACTIVITY) expect(a.href.startsWith('/mock/')).toBe(true);
    expect(new Set(SHORTCUTS.map((s) => s.scope))).toEqual(new Set(['global', 'findings', 'dialogs']));
    for (const p of PALETTE_ENTRIES) if (p.to) expect(p.to.startsWith('/mock/'), p.id).toBe(true);
    for (const p of PALETTE_ENTRIES.filter((e) => e.group === 'findings')) expect(FINDING_BY_ID.has(p.code ?? ''), p.id).toBe(true);
  });
});

describe('selectors', () => {
  const mk = (id: string, severity: Finding['severity'], state: Finding['state'], category: Finding['category'] = 'CSPM', owner = 'x'): Finding => ({
    ...FINDINGS[0]!,
    id,
    severity,
    state,
    category,
    owner,
    title: `Title ${id}`,
  });
  const sample = [mk('A-1', 'critical', 'normal'), mk('A-2', 'high', 'normal', 'VULN'), mk('A-3', 'medium', 'excluded'), mk('A-4', 'low', 'temporary', 'VULN'), mk('A-5', 'info', 'acknowledged'), mk('A-6', 'high', 'normal', 'CSPM', 'y')];

  it('riskScore: weights 4/3/2/1, info scores 0, dismissed findings score 0', () => {
    expect(riskScore(sample)).toBe(4 + 3 + 3);
    expect(riskScore([])).toBe(0);
    expect(riskScore(FINDINGS)).toBe(55);
  });

  it('riskBreakdown sums to the score and counts dismissed ones', () => {
    const b = riskBreakdown(sample);
    expect(b.total).toBe(riskScore(sample));
    expect(b.dismissed).toBe(3);
    expect(b.rows.map((r) => r.severity)).toEqual([...SEVERITIES]);
    expect(riskBreakdown(FINDINGS).total).toBe(55);
  });

  it('riskTier uses the legacy 15 / 35 / 60 bands (lib/riskTier.ts)', () => {
    expect([0, 15, 16, 35, 36, 60, 61, 120].map((n) => riskTier(n))).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(riskTier(10, [5, 6, 7])).toBe(4);
  });

  it('countBySeverity supports all / scoring scope', () => {
    expect(countBySeverity(sample)).toEqual({ critical: 1, high: 2, medium: 1, low: 1, info: 1 });
    expect(countBySeverity(sample, 'scoring')).toEqual({ critical: 1, high: 2, medium: 0, low: 0, info: 0 });
  });

  it('countByCategory is sorted by count and drops empty categories', () => {
    const c = countByCategory(sample);
    expect(c.map((x) => [x.category, x.count])).toEqual([['CSPM', 4], ['VULN', 2]]);
    expect(countByCategory(FINDINGS).reduce((n, x) => n + x.count, 0)).toBe(60);
  });

  it('countByState / countByOwner', () => {
    expect(countByState(sample)).toEqual({ normal: 3, temporary: 1, acknowledged: 1, excluded: 1, looseMatch: 0 });
    expect(countByOwner(sample)).toEqual([{ owner: 'x', count: 5 }, { owner: 'y', count: 1 }]);
  });

  it('groupBySeverity orders critical to info, sorts ids inside, drops empties unless asked', () => {
    const g = groupBySeverity(sample);
    expect(g.map((x) => x.severity)).toEqual(['critical', 'high', 'medium', 'low', 'info']);
    expect(g[1]!.items.map((f) => f.id)).toEqual(['A-2', 'A-6']);
    expect(groupBySeverity([mk('B-1', 'low', 'normal')]).map((x) => x.severity)).toEqual(['low']);
    expect(groupBySeverity([mk('B-1', 'low', 'normal')], true)).toHaveLength(5);
    expect(sortBySeverity(sample).map((f) => f.id)).toEqual(['A-1', 'A-2', 'A-6', 'A-3', 'A-4', 'A-5']);
  });

  it('filterFindings hides acknowledged findings unless requested and combines filters', () => {
    expect(filterFindings(sample).map((f) => f.id)).not.toContain('A-5');
    expect(filterFindings(sample, { includeAcknowledged: true }).map((f) => f.id)).toContain('A-5');
    expect(filterFindings(sample, { states: ['acknowledged'] }).map((f) => f.id)).toEqual(['A-5']);
    expect(filterFindings(sample, { severities: ['high'], categories: ['VULN'] }).map((f) => f.id)).toEqual(['A-2']);
    expect(filterFindings(sample, { query: 'a-6' }).map((f) => f.id)).toEqual(['A-6']);
    expect(filterFindings(sample, { owner: 'y' }).map((f) => f.id)).toEqual(['A-6']);
    expect(filterFindings(FINDINGS, { query: 'allUsers' }).length).toBeGreaterThan(0);
  });

  it('summarize bundles counts, risk and tier', () => {
    const s = summarize(FINDINGS);
    expect(s.total).toBe(60);
    expect(s.risk).toBe(55);
    expect(s.tier).toBe(3);
    expect(s.severity.critical).toBe(6);
  });

  it('scanDue: calendar-month frequency from the last PUBLISHED version, 30-day due-soon window', () => {
    expect(scanDue(null, 'quarterly')).toEqual({ status: 'noScans', daysOverdue: null, nextDue: null });
    expect(scanDue('2026-08-14', 'quarterly', '2026-11-30')).toEqual({ status: 'overdue', daysOverdue: 16, nextDue: '2026-11-14' });
    expect(scanDue('2026-11-14', 'monthly', '2026-11-30').status).toBe('dueThisMonth'); // due 12-14, 14 days away
    expect(scanDue('2026-11-24', 'quarterly', '2026-11-30').status).toBe('ok');
    expect(scanDue('2026-11-01', 'monthly', '2026-12-01')).toMatchObject({ daysOverdue: 0, status: 'dueThisMonth' });
    expect(scanDue('2026-01-31', 'monthly', '2026-02-27').nextDue).toBe('2026-02-28'); // day clamped like the backend `_add_months`
    expect(scanDue('2026-01-01', 'annual', '2026-12-31').status).toBe('dueThisMonth');
    // exactly 30 days before the due date is still "due this month", 31 is ok
    expect(scanDue('2026-11-01', 'monthly', '2026-11-01').status).toBe('dueThisMonth');
    expect(scanDue('2026-11-01', 'quarterly', '2026-11-01').status).toBe('ok');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(daysBetween('2026-11-01', '2026-11-30')).toBe(29);
  });

  it('every product derives its pipeline status from the last PUBLISHED version only (a draft never moves it)', () => {
    for (const p of PRODUCTS) {
      const versions = PRODUCT_VERSIONS.filter((v) => v.productId === p.id);
      const published = lastPublished(versions);
      expect(p.lastPublishedAt, p.id).toBe(published?.date ?? null);
      expect(p.lastPublishedVersion, p.id).toBe(published?.version ?? null);
      expect(p.draftExists, p.id).toBe(versions.at(-1)?.status === 'draft');
      expect(SCAN_FREQUENCIES).toContain(p.scanFrequency);
    }
    const payments = PRODUCT_BY_ID.get('payments-platform')!;
    expect(payments.version).toBe('2.1'); // the draft
    expect(payments.lastPublishedVersion).toBe('2.0'); // what the pipeline is based on
    expect(PRODUCT_BY_ID.get('internal-tools')!.scanStatus).toBe('noScans'); // only a draft exists
  });

  it('categories equal the backend list (backend/routes/auth.py _VALID_CATEGORIES)', () => {
    const source = readFileSync(resolve(process.cwd(), '..', 'backend', 'routes', 'auth.py'), 'utf-8');
    const match = /_VALID_CATEGORIES\s*=\s*\{([^}]*)\}/.exec(source);
    const backend = (match?.[1] ?? '').split(',').map((x) => x.replace(/["'\s]/g, '')).filter(Boolean);
    expect(backend).toHaveLength(9);
    expect([...CATEGORIES].sort()).toEqual([...backend].sort());
  });

  it('priorities stored in fixtures are the legacy Hebrew tiers (display codes are not stored)', () => {
    for (const f of FINDINGS) expect(f.priority === '' || PRIORITY_VALUES.includes(f.priority), f.id).toBe(true);
    expect(FINDINGS.some((f) => f.priority === 'למעקב') || PRIORITY_VALUES.includes('למעקב')).toBe(true);
  });

  it('the single risk tier constant drives every tier of the fixtures (legacy <=15 / <=35 / <=60 / above)', () => {
    expect(RISK_TIER_MAX).toEqual([15, 35, 60]);
    expect([0, 15, 16, 35, 36, 60, 61].map((n) => riskTier(n))).toEqual([1, 1, 2, 2, 3, 3, 4]);
    for (const p of PRODUCTS) expect(p.tier, p.id).toBe(riskTier(p.risk));
    for (const r of PIPELINE) expect(r.tier, r.name).toBe(riskTier(r.risk));
  });

  it('countByScanStatus counts the pipeline', () => {
    expect(countByScanStatus(PIPELINE)).toEqual({ overdue: 2, dueThisMonth: 2, ok: 3, noScans: 1 });
  });
});
