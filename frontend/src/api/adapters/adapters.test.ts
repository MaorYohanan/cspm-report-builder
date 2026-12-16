import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../test/fixtures';
import { ApiError } from '../errors';
import type {
  AuditLogResponse,
  DetectDuplicatesResponse,
  ExceptionRowRaw,
  ExcludeRulesResponse,
  HealthResponse,
  MeResponse,
  MemoryResponse,
  OutputListResponse,
  PipelineRowRaw,
  ProductListItemRaw,
  ProductRaw,
  ScanStatusRaw,
  StateFileRaw,
  TemplateRaw,
  UserRaw,
  VersionSummaryRaw,
} from '../types';
import {
  adaptAuditEvent,
  adaptAuditPage,
  adaptDuplicatePair,
  adaptDuplicates,
  adaptExceptions,
  adaptExcludeRule,
  adaptExcludeRules,
  adaptHealth,
  adaptLastBackup,
  adaptLibrary,
  adaptMe,
  adaptMemory,
  adaptMemoryAll,
  adaptOrgTemplate,
  adaptOrgTemplates,
  adaptUsers,
  isExtendedSeconds,
  parsePair,
  ruleInputToRaw,
  serialisePair,
  templateInputToCreate,
  templateInputToPatch,
  utcInstant,
  adaptPipelineRows,
  adaptPipelineStatus,
  adaptProductDetail,
  adaptProductSummaries,
  adaptScanStatus,
  adaptTemplates,
  adaptVersions,
  appDay,
  todayInAppZone,
} from './index';

// Every test adapts a RECORDED real response (scripts/record-api-fixtures.py). "Today" is pinned so day maths is stable.
const TODAY = '2026-12-02';
const list = () => fixtureBody<ProductListItemRaw[]>('products.list');
const pipeline = () => fixtureBody<PipelineRowRaw[]>('pipeline');

describe('dates (fixed Asia/Jerusalem zone)', () => {
  it('converts an instant to the Jerusalem calendar day, not the UTC day', () => {
    expect(appDay('2026-07-20T08:03:54Z')).toBe('2026-07-20');
    expect(appDay('2026-07-19T22:30:00Z')).toBe('2026-07-20'); // 01:30 in Jerusalem (summer, UTC+3)
    expect(appDay('2026-01-31T22:30:00Z')).toBe('2026-02-01'); // winter, UTC+2
    expect(appDay(null)).toBeNull();
    expect(appDay('not a date')).toBeNull();
  });

  it('today in the app zone is injectable', () => {
    expect(todayInAppZone(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-02');
  });
});

describe('session and capabilities (/api/me, /api/health)', () => {
  it('OAuth off: open mode, admin, nothing gated', () => {
    const s = adaptMe(200, fixtureBody<MeResponse>('me.oauth-off'));
    expect(s).toEqual({ status: 'open', oauthEnabled: false, email: null, role: 'admin' });
  });

  it('OAuth on and signed in: email + role', () => {
    expect(adaptMe(200, fixtureBody<MeResponse>('me.oauth-editor'))).toEqual({ status: 'signedIn', oauthEnabled: true, email: 'owner@example.com', role: 'editor' }); // the recorder scrubs every e-mail address
  });

  it('OAuth on, no session (401): anonymous', () => {
    expect(adaptMe(401, fixtureBody<MeResponse>('me.oauth-anonymous'))).toEqual({ status: 'anonymous', oauthEnabled: true, email: null, role: null });
  });

  it('local password sign-in: `has_password` becomes hasPassword (signed in only); absent on an older server = left out', () => {
    const base = { oauth_enabled: true, authenticated: true, email: 'x@example.com', role: 'viewer' } as const;
    expect(adaptMe(200, { ...base, auth: { password: true, google: false }, has_password: false })).toEqual({ status: 'signedIn', oauthEnabled: true, email: 'x@example.com', role: 'viewer', hasPassword: false });
    expect(adaptMe(200, { ...base, has_password: true }).hasPassword).toBe(true);
    expect('hasPassword' in adaptMe(200, base)).toBe(false);
    expect(adaptMe(401, { oauth_enabled: true, authenticated: false, auth: { password: true, google: true } })).toEqual({ status: 'anonymous', oauthEnabled: true, email: null, role: null });
  });

  it('local password sign-in: `has_password` becomes hasPassword (signed in only); absent on an older server = left out', () => {
    const base = { oauth_enabled: true, authenticated: true, email: 'x@example.com', role: 'viewer' } as const;
    expect(adaptMe(200, { ...base, auth: { password: true, google: false }, has_password: false })).toEqual({ status: 'signedIn', oauthEnabled: true, email: 'x@example.com', role: 'viewer', hasPassword: false });
    expect(adaptMe(200, { ...base, has_password: true }).hasPassword).toBe(true);
    expect('hasPassword' in adaptMe(200, base)).toBe(false);
    expect(adaptMe(401, { oauth_enabled: true, authenticated: false, auth: { password: true, google: true } })).toEqual({ status: 'anonymous', oauthEnabled: true, email: null, role: null });
  });

  it('an unknown role degrades to viewer (never to admin); an empty body is an error session', () => {
    expect(adaptMe(200, { oauth_enabled: true, authenticated: true, email: 'x@y.z', role: 'root' as never }).role).toBe('viewer');
    expect(adaptMe(200, null).status).toBe('error');
  });

  it('health: AI flags and model list only when enabled', () => {
    expect(adaptHealth(fixtureBody<HealthResponse>('health.ai-off'))).toMatchObject({ aiEnabled: false, wizEnabled: false, aiModels: [], aiDefaultModel: null });
    expect(adaptHealth(fixtureBody<HealthResponse>('health.ai-on'))).toMatchObject({ aiEnabled: true, wizEnabled: true, aiModels: ['gemini-2.5-flash', 'gemini-2.5-pro'], aiDefaultModel: 'gemini-2.5-flash' });
  });

  it('health: the output retention is the server number, null when it is absent or not a number (an older server)', () => {
    const base = { status: 'ok', ai_enabled: false, wizi_enabled: false } as const;
    expect(adaptHealth({ ...base, output_retention_days: 30 }).outputRetentionDays).toBe(30);
    expect(adaptHealth({ ...base, output_retention_days: 0 }).outputRetentionDays).toBe(0);
    expect(adaptHealth(base).outputRetentionDays).toBeNull();
    expect(adaptHealth({ ...base, output_retention_days: -1 }).outputRetentionDays).toBeNull();
    expect(adaptHealth({ ...base, output_retention_days: 'x' as never }).outputRetentionDays).toBeNull();
  });
});

describe('products + pipeline -> ProductSummary', () => {
  const summaries = () => adaptProductSummaries(list(), pipeline(), TODAY);
  const byId = (id: string) => summaries().find((p) => p.id === id)!;

  it('joins both answers: one row per product, pipeline order first', () => {
    const s = summaries();
    expect(s.map((p) => p.id)).toEqual(pipeline().map((p) => p.id));
    expect(s).toHaveLength(list().length);
  });

  it('an overdue, published product: status from the API, days overdue from the dates, tier from the risk', () => {
    const p = byId('product-a');
    expect(p).toMatchObject({ scanStatus: 'overdue', lastPublishedAt: '2026-07-20', nextDue: '2026-10-20', daysOverdue: 43, latestVersion: '1.0', latestStatus: 'published', draftExists: false, risk: 28, tier: 2, scanFrequency: 'quarterly' });
    expect(p.subscriptionIds).toHaveLength(2);
  });

  it('an upcoming product has negative days overdue (days until due)', () => {
    expect(byId('product-c')).toMatchObject({ scanStatus: 'ok', daysOverdue: -55, risk: 198, tier: 4 });
  });

  it('a version that was never published is a DRAFT and never moves the pipeline status (no_scans)', () => {
    expect(byId('product-d')).toMatchObject({ latestVersion: '1.0', latestStatus: 'draft', draftExists: true, scanStatus: 'noScans', lastPublishedAt: null, nextDue: null, daysOverdue: null, risk: 45 });
  });

  it('a product with no snapshot: no version, risk 0, no status claim', () => {
    expect(byId('product-e')).toMatchObject({ latestVersion: null, latestStatus: null, draftExists: false, risk: 0, lastChecked: null, scanStatus: 'noScans', scanFrequency: 'monthly' });
  });

  it('keeps the unbacked fields OUT of the live summary (nothing invented)', () => {
    const p = byId('product-a');
    expect(p).not.toHaveProperty('cloud');
    expect(p).not.toHaveProperty('severity');
    expect(p).not.toHaveProperty('openFindings');
    expect(p).not.toHaveProperty('trend');
    expect(p).not.toHaveProperty('ownerEmail'); // only the detail has it
  });

  it('a product present in only one answer keeps the other half', () => {
    const onlyList = adaptProductSummaries(list(), [], TODAY);
    expect(onlyList).toHaveLength(list().length);
    expect(onlyList.find((p) => p.id === 'product-a')).toMatchObject({ scanStatus: 'noScans', draftExists: true });
    const onlyPipeline = adaptProductSummaries([], pipeline(), TODAY);
    expect(onlyPipeline.find((p) => p.id === 'product-a')).toMatchObject({ latestVersion: null, scanStatus: 'overdue' });
  });

  it('product detail: the form values incl. the e-mail the list does not carry', () => {
    const d = adaptProductDetail(fixtureBody<ProductRaw>('products.detail'));
    expect(d).toMatchObject({ id: 'product-b', ownerEmail: 'owner@example.com', scanFrequency: 'quarterly', subscriptionIds: ['sub-003'], latestVersion: '1.1', latestRisk: 5 });
  });

  it('unknown pipeline status degrades to noScans, never crashes', () => {
    expect(adaptPipelineStatus('overdue')).toBe('overdue');
    expect(adaptPipelineStatus('due_this_month')).toBe('dueThisMonth');
    expect(adaptPipelineStatus('upcoming')).toBe('ok');
    expect(adaptPipelineStatus('something_new')).toBe('noScans');
  });
});

describe('pipeline rows (Overview, bell, sidebar badge)', () => {
  it('maps every recorded row; the trend is empty (the endpoint has no history)', () => {
    const rows = adaptPipelineRows(pipeline(), TODAY);
    expect(rows).toHaveLength(pipeline().length);
    expect(rows.map((r) => r.status)).toEqual(['overdue', 'overdue', 'ok', 'noScans', 'noScans']);
    expect(rows[0]).toMatchObject({ productId: 'product-a', daysOverdue: 43, lastPublishedVersion: '1.0', risk: 28, frequency: 'quarterly', trend: [], subscriptionIds: ['sub-001', 'sub-002'] });
    expect(rows[3]).toMatchObject({ lastPublishedAt: null, daysOverdue: null, nextDue: null, risk: 0, lastPublishedVersion: null });
  });
});

describe('versions', () => {
  it('lists oldest first (save order) with the API summary fields only', () => {
    const v = adaptVersions('product-b', fixtureBody<VersionSummaryRaw[]>('versions.list'));
    expect(v.map((x) => x.version)).toEqual(['1.0', '1.1']);
    expect(v[1]).toMatchObject({ productId: 'product-b', status: 'published', risk: 5, tier: 1, type: 'draft', reportVersion: '1.0', note: '' });
    expect(v[1]).not.toHaveProperty('findingsCount');
    expect(v[1]).not.toHaveProperty('author');
  });
});

describe('scan status', () => {
  const adapt = (name: string) => adaptScanStatus(fixtureBody<ScanStatusRaw>(name));

  it('in-memory job, running', () => {
    expect(adapt('scan-status.job-fetching')).toMatchObject({ phase: 'running', done: 4, total: 12, findingsCount: 0, unmatchedMemory: [], rulesLoadFailed: false });
  });

  it('in-memory job, done: unmatched memory entries are normalised', () => {
    const s = adapt('scan-status.job-done');
    expect(s).toMatchObject({ phase: 'done', done: 12, findingsCount: 7, excludedByRules: 3 });
    const raw = fixtureBody<ScanStatusRaw>('scan-status.job-done').unmatched_memory![0]!;
    expect(s.unmatchedMemory).toEqual([{ subscription: raw.subscription, title: raw.title, source: 'excepted', reason: '', ruleKey: null, subscriptions: [raw.subscription], entries: [{ subscription: raw.subscription, title: raw.title }] }]);
  });

  it('DB fallback (other worker): fetching has done 0, error carries the raw text', () => {
    expect(adapt('scan-status.db-fetching')).toMatchObject({ phase: 'running', done: 0, total: 12 });
    expect(adapt('scan-status.db-error')).toMatchObject({ phase: 'failed', error: 'Wiz request failed' });
    expect(adapt('scan-status.db-done')).toMatchObject({ phase: 'done', findingsCount: 7 });
  });
});

describe('exceptions', () => {
  const result = () => adaptExceptions(fixtureBody<ExceptionRowRaw[]>('exceptions'));

  it('splits the placeholder row of a product without a published version from the real exceptions', () => {
    const { records, withoutPublished } = result();
    expect(withoutPublished).toEqual([{ productId: 'product-d', productName: 'Product D' }]);
    expect(records).toHaveLength(4);
  });

  it('a record: client key, publish DAY, kind and the temporary flag are independent', () => {
    const { records } = result();
    expect(records[0]).toMatchObject({ id: 'product-f::VULN-001', kind: 'exclude', temporary: true, severity: 'critical', category: 'VULN', publishedAt: '2026-11-29' });
    expect(records[1]).toMatchObject({ kind: 'exclude', temporary: false, publishedAt: '2026-07-09', productId: 'product-b' });
    expect(records[1]!.reason).not.toBe('');
  });

  it('acknowledge kind and missing reason', () => {
    const { records } = adaptExceptions([{ productId: 'p', productName: 'P', findingTitle: 't', findingId: 'X-1', severity: 'low', category: 'CSPM', exceptionReason: null, kind: 'acknowledge', publishedAt: '2026-01-01T00:00:00Z', temporary: false }]);
    expect(records[0]).toMatchObject({ kind: 'acknowledge', reason: '', temporary: false });
  });
});

describe('memory', () => {
  it('turns the key map into a list; source maps to the entry, the key is the id', () => {
    const entries = adaptMemory('product-c', fixtureBody<MemoryResponse>('memory'));
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.source).sort()).toEqual(['deleted', 'deleted', 'excepted']);
    expect(entries[0]).toMatchObject({ productId: 'product-c', ruleKey: null, reason: '' });
    expect(entries[0]!.id).toBe(`${entries[0]!.subscription}::${entries[0]!.title}`);
  });
});

describe('audit log', () => {
  const page = () => adaptAuditPage(fixtureBody<AuditLogResponse>('audit-log'));

  it('page metadata and item mapping (id as string, ip / userAgent / productId)', () => {
    const p = page();
    expect(p).toMatchObject({ page: 1, pageSize: 5, total: 17, pageCount: 4 });
    expect(p.items).toHaveLength(5);
    expect(p.items[0]).toMatchObject({ action: 'system.backup', actor: 'anonymous', entity: { type: 'system', id: null }, ip: null, productId: null });
    expect(p.items[0]!.userAgent).toContain('Mozilla');
    expect(p.items[1]).toMatchObject({ action: 'user.role_change', entity: { type: 'user', id: '2' }, details: { from: 'viewer', to: 'editor' } });
  });

  it('a filtered page keeps its own totals', () => {
    const p = adaptAuditPage(fixtureBody<AuditLogResponse>('audit-log.filtered'));
    expect(p.items.every((i) => i.action === 'version.publish')).toBe(true);
    expect(p.pageSize).toBe(3);
  });

  it('an action this client does not know passes through RAW, with plain-text and null details', () => {
    const e = adaptAuditEvent({ id: 99, timestamp: '2026-12-01T10:00:00.000000Z', actor: 'a@b.c', action: 'template.create', entity_type: 'template', entity_id: '4', product_id: null, details: 'plain text', source_ip: '10.0.0.1', user_agent: null });
    expect(e).toMatchObject({ id: '99', action: 'template.create', entity: { type: 'template', id: '4' }, details: 'plain text', userAgent: null });
    expect(adaptAuditEvent({ id: 1, timestamp: null, actor: 'system', action: 'x', entity_type: 'y', entity_id: null, product_id: null, details: null, source_ip: null, user_agent: null })).toMatchObject({ at: '', details: null });
  });

  it('an empty log still has one page', () => {
    expect(adaptAuditPage({ items: [], page: 1, page_size: 25, total: 0 }).pageCount).toBe(1);
  });
});

describe('templates', () => {
  it('keeps the plain-text fields; recommendations stay one string with line breaks', () => {
    const t = adaptTemplates(fixtureBody<TemplateRaw[]>('templates.active'));
    expect(t).toHaveLength(2); // the recorder seeds two ACTIVE templates (and one inactive: see templates.admin)
    expect(t[0]).toMatchObject({ category: 'CSPM', severity: 'high', recommendations: 'המלצה ראשונה\nהמלצה שנייה' });
    expect(t[0]).not.toHaveProperty('active');
  });
});

/* ------------------------------------------------------------------ Phase 4: governance / admin / library */
const rulesRaw = () => fixtureBody<ExcludeRulesResponse>('exclude-rules').rules;

describe('utcInstant (created_at of the admin tables is naive UTC under SQLite)', () => {
  it('completes a missing offset with Z and leaves an explicit one alone', () => {
    expect(utcInstant('2026-01-02T09:00:00')).toBe('2026-01-02T09:00:00Z');
    expect(utcInstant('2026-01-02T09:00:00.123456')).toBe('2026-01-02T09:00:00.123456Z');
    expect(utcInstant('2026-01-02T09:00:00+00:00')).toBe('2026-01-02T09:00:00+00:00');
    expect(utcInstant('2026-01-02T09:00:00Z')).toBe('2026-01-02T09:00:00Z');
    expect(utcInstant(null)).toBeNull();
  });
});

describe('exclude rules', () => {
  it('adapts every recorded rule: ids as strings, the type names of the screens, a Jerusalem DAY, pair patterns split into title + second', () => {
    const rules = adaptExcludeRules(rulesRaw());
    expect(rules).toHaveLength(8);
    expect(rules.map((r) => r.type)).toEqual(['title', 'title', 'category', 'title+path', 'title+resource', 'title+namespace', 'path', 'title']);
    expect(rules[0]).toEqual({ id: '1', type: 'title', operator: 'startsWith', pattern: 'Example title prefix', active: true, createdAt: '2026-01-02' });
    expect(rules[1]).toMatchObject({ id: '2', active: false });
    expect(rules[3]).toMatchObject({ type: 'title+path', pattern: 'Example title', path: 'example/' });
    expect(rules[4]).toMatchObject({ type: 'title+resource', pattern: 'Example title', resource: 'example-resource-' });
    expect(rules[5]).toMatchObject({ type: 'title+namespace', operator: 'regex', pattern: '^Example title$', namespace: '^(example-a|example-b)$' });
    expect(rules[6]).toMatchObject({ type: 'path', pattern: 'example/legacy/' }); // legacy: the pattern IS the path pattern
    expect(rules.some((r) => r.malformed)).toBe(false);
    for (const r of rules) expect(r.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a naive UTC created_at close to midnight lands on the Jerusalem day', () => {
    expect(adaptExcludeRule({ id: 9, field: 'title', operator: 'contains', pattern: 'x', active: true, created_at: '2026-07-19T22:30:00' }).createdAt).toBe('2026-07-20');
    expect(adaptExcludeRule({ id: 9, field: 'title', operator: 'contains', pattern: 'x', active: true, created_at: null }).createdAt).toBe('');
  });

  it('a pair rule whose JSON is not {title, <second>} is KEPT and flagged malformed (the server skips it at scan time)', () => {
    const base = { id: 7, field: 'title_resource', operator: 'contains', active: true, created_at: null };
    expect(adaptExcludeRule({ ...base, pattern: 'plain text' })).toMatchObject({ type: 'title+resource', pattern: 'plain text', resource: '', malformed: true });
    expect(adaptExcludeRule({ ...base, pattern: '{"title":"a","path":"b"}' })).toMatchObject({ malformed: true }); // wrong second key
    expect(adaptExcludeRule({ ...base, pattern: '{"title":"a","resource":" "}' })).toMatchObject({ malformed: true }); // blank part
    expect(adaptExcludeRule({ ...base, pattern: '{"title":"a","resource":"b","extra":"c"}' })).toMatchObject({ malformed: true });
    expect(adaptExcludeRule({ ...base, pattern: '["a","b"]' })).toMatchObject({ malformed: true });
    expect(adaptExcludeRule({ ...base, field: 'bogus', pattern: 'x' })).toMatchObject({ type: 'title', malformed: true });
    expect(adaptExcludeRule({ ...base, field: 'title', operator: 'bogus', pattern: 'x' })).toMatchObject({ operator: 'contains', malformed: true });
  });

  it('parsePair / serialisePair round-trip (also Hebrew and quotes) and accept any key order like the server', () => {
    const text = serialisePair('namespace', 'כותרת "מצוטטת"', [{ operator: 'contains', value: 'ns-1' }], 'contains');
    expect(text).toBe('{"title":"כותרת \\"מצוטטת\\"","namespace":"ns-1"}'); // one value on the rule's own method keeps the legacy string shape
    expect(parsePair('namespace', text, 'contains')).toEqual({ title: 'כותרת "מצוטטת"', seconds: [{ operator: 'contains', value: 'ns-1' }] });
    expect(parsePair('namespace', '{"namespace":"b","title":"a"}', 'regex')).toEqual({ title: 'a', seconds: [{ operator: 'regex', value: 'b' }] });
    expect(parsePair('path', '{"title":"a"}', 'contains')).toBeNull();
  });

  it('several values, or one on another method, are written as a list and read back (each value keeps its own method)', () => {
    const seconds = [
      { operator: 'contains' as const, value: ' /var/lib/kubelet/pki/kubelet-server- ' },
      { operator: 'regex' as const, value: '\\.pem$' },
    ];
    const text = serialisePair('path', 'Private Key', seconds, 'contains');
    expect(text).toBe('{"title":"Private Key","path":[{"operator":"contains","value":"/var/lib/kubelet/pki/kubelet-server-"},{"operator":"regex","value":"\\\\.pem$"}]}');
    expect(parsePair('path', text, 'contains')?.seconds).toEqual([
      { operator: 'contains', value: '/var/lib/kubelet/pki/kubelet-server-' },
      { operator: 'regex', value: '\\.pem$' },
    ]);
    expect(serialisePair('path', 'T', [{ operator: 'regex', value: 'x' }], 'contains')).toBe('{"title":"T","path":[{"operator":"regex","value":"x"}]}');
    expect(isExtendedSeconds([{ operator: 'contains', value: 'x' }], 'contains')).toBe(false);
    expect(isExtendedSeconds([{ operator: 'contains', value: 'x' }], 'regex')).toBe(true);
    expect(isExtendedSeconds(seconds, 'contains')).toBe(true);
  });

  it('a malformed value list makes the pair rule malformed (the server skips it at scan time)', () => {
    const bad = (second: string) => parsePair('path', `{"title":"a","path":${second}}`, 'contains');
    expect(bad('[]')).toBeNull();
    expect(bad('[{"operator":"contains"}]')).toBeNull();
    expect(bad('[{"operator":"nope","value":"x"}]')).toBeNull();
    expect(bad('[{"operator":"contains","value":" "}]')).toBeNull();
    expect(bad('[{"operator":"contains","value":"x","extra":1}]')).toBeNull();
    expect(bad('["x"]')).toBeNull();
    expect(bad(`[${Array.from({ length: 21 }, () => '{"operator":"contains","value":"x"}').join(',')}]`)).toBeNull();
    expect(bad('5')).toBeNull();
  });

  it('adapts a multi-value rule: path is the first value, seconds the whole list; a legacy rule has no seconds', () => {
    const base = { id: 9, field: 'title_path', operator: 'startsWith', active: true, created_at: '2026-12-02T10:00:00' };
    const multi = adaptExcludeRule({ ...base, pattern: '{"title":"T","path":[{"operator":"contains","value":"/a"},{"operator":"regex","value":"b$"}]}' });
    expect(multi).toMatchObject({ type: 'title+path', operator: 'startsWith', pattern: 'T', path: '/a', seconds: [{ operator: 'contains', value: '/a' }, { operator: 'regex', value: 'b$' }] });
    const legacy = adaptExcludeRule({ ...base, pattern: '{"title":"T","path":"/a"}' });
    expect(legacy).toMatchObject({ path: '/a' });
    expect(legacy).not.toHaveProperty('seconds');
    expect(adaptExcludeRule({ ...base, pattern: '{"title":"T","path":[{"operator":"regex","value":"/a"}]}' })).toMatchObject({ path: '/a', seconds: [{ operator: 'regex', value: '/a' }] });
  });

  it('every recorded rule survives adapt -> request body -> adapt (the drawer round trip)', () => {
    for (const raw of rulesRaw()) {
      const rule = adaptExcludeRule(raw);
      const second = rule.type === 'title+path' ? rule.path : rule.type === 'title+resource' ? rule.resource : rule.type === 'title+namespace' ? rule.namespace : '';
      const seconds = rule.seconds ?? (second ? [{ operator: rule.operator, value: second }] : []);
      const body = ruleInputToRaw({ type: rule.type, operator: rule.operator, pattern: rule.pattern, seconds, active: rule.active });
      expect(body.field).toBe(raw.field);
      expect(adaptExcludeRule({ ...raw, ...body, id: raw.id, created_at: raw.created_at })).toEqual(rule);
    }
  });

  it('the request body trims, maps the type to the API field and serialises a pair into one JSON text', () => {
    expect(ruleInputToRaw({ type: 'title', operator: 'contains', pattern: '  abc  ', seconds: [{ operator: 'contains', value: 'ignored' }], active: true })).toEqual({ field: 'title', operator: 'contains', pattern: 'abc', active: true });
    expect(ruleInputToRaw({ type: 'title+path', operator: 'startsWith', pattern: ' T ', seconds: [{ operator: 'startsWith', value: ' p/ ' }], active: false })).toEqual({ field: 'title_path', operator: 'startsWith', pattern: '{"title":"T","path":"p/"}', active: false });
    expect(ruleInputToRaw({ type: 'path', operator: 'regex', pattern: '^x$', seconds: [], active: true }).field).toBe('path');
  });
});

describe('users', () => {
  it('keeps id (string), e-mail, role and the creation INSTANT (naive UTC read as UTC)', () => {
    const users = adaptUsers(fixtureBody<UserRaw[]>('users'));
    expect(users).toEqual([
      { id: '1', email: 'admin@example.com', role: 'admin', createdAt: '2026-01-01T08:00:00Z' },
      { id: '2', email: 'editor-a@example.com', role: 'editor', createdAt: '2026-01-02T08:00:00Z' },
      { id: '3', email: 'editor-b@example.com', role: 'editor', createdAt: '2026-01-03T08:00:00Z' },
      { id: '4', email: 'viewer@example.com', role: 'viewer', createdAt: '2026-01-04T08:00:00Z' },
    ]);
    expect(Object.keys(users[0]!).sort()).toEqual(['createdAt', 'email', 'id', 'role']); // nothing else exists in the API
  });

  it('the local password flags (has_password / must_change_password / locked) are kept when the server sends them, never invented', () => {
    const row = { id: 7, email: 'p@example.com', role: 'editor' as const, created_at: '2026-01-01T08:00:00' };
    expect(adaptUsers([{ ...row, has_password: true, must_change_password: true, locked: false }])[0]).toEqual({
      id: '7',
      email: 'p@example.com',
      role: 'editor',
      createdAt: '2026-01-01T08:00:00Z',
      hasPassword: true,
      mustChangePassword: true,
      locked: false,
    });
    expect(adaptUsers([{ ...row, has_password: false, must_change_password: false, locked: true }])[0]).toMatchObject({ hasPassword: false, mustChangePassword: false, locked: true });
    expect(Object.keys(adaptUsers([row])[0]!).sort()).toEqual(['createdAt', 'email', 'id', 'role']);
  });

  it('the local password flags (has_password / must_change_password / locked) are kept when the server sends them, never invented', () => {
    const row = { id: 7, email: 'p@example.com', role: 'editor' as const, created_at: '2026-01-01T08:00:00' };
    expect(adaptUsers([{ ...row, has_password: true, must_change_password: true, locked: false }])[0]).toEqual({
      id: '7',
      email: 'p@example.com',
      role: 'editor',
      createdAt: '2026-01-01T08:00:00Z',
      hasPassword: true,
      mustChangePassword: true,
      locked: false,
    });
    expect(adaptUsers([{ ...row, has_password: false, must_change_password: false, locked: true }])[0]).toMatchObject({ hasPassword: false, mustChangePassword: false, locked: true });
    expect(Object.keys(adaptUsers([row])[0]!).sort()).toEqual(['createdAt', 'email', 'id', 'role']);
  });

  it('an unknown role degrades to viewer (the least privilege) and a missing created_at to ""', () => {
    expect(adaptUsers([{ id: 5, email: 'x@example.com', role: 'owner' as never, created_at: null }])[0]).toMatchObject({ role: 'viewer', createdAt: '' });
  });
});

describe('organisation templates (admin list)', () => {
  it('keeps the plain-text fields, the active flag and a creation DAY; blank optional fields are empty strings', () => {
    const rows = adaptOrgTemplates(fixtureBody<TemplateRaw[]>('templates.admin'));
    expect(rows.map((t) => [t.id, t.name, t.category, t.severity, t.active])).toEqual([
      ['1', 'Example template', 'CSPM', 'high', true],
      ['2', 'Example template two', 'EAPM', 'critical', true],
      ['3', 'Example template inactive', 'VULN', 'low', false],
    ]);
    expect(rows[0]).toMatchObject({ recommendations: 'המלצה ראשונה\nהמלצה שנייה', createdAt: '2026-01-02' });
    expect(rows[1]).toMatchObject({ impact: '', recommendations: '' });
  });

  it('the active list is the active subset of the admin list', () => {
    const active = fixtureBody<TemplateRaw[]>('templates.active').map((t) => t.name);
    const admin = fixtureBody<TemplateRaw[]>('templates.admin').filter((t) => t.active).map((t) => t.name);
    expect(active).toEqual(admin);
  });

  it('request bodies: create trims and never sends `active`; update sends the whole form', () => {
    const input = { name: ' N ', category: 'CSPM' as const, severity: 'high' as const, title: ' T ', description: ' d ', impact: '', recommendations: 'a\nb ', active: false };
    expect(templateInputToCreate(input)).toEqual({ name: 'N', category: 'CSPM', severity: 'high', title: 'T', description: 'd', impact: '', recommendations: 'a\nb' });
    expect(templateInputToPatch(input)).toMatchObject({ name: 'N', active: false });
    expect(adaptOrgTemplate({ id: 3, name: 'n', category: 'XXXX', severity: 'weird', title: 't', description: '', impact: '', recommendations: '', active: true, created_at: null })).toMatchObject({ category: 'CSPM', severity: 'info', createdAt: '' });
  });
});

describe('memory of all products', () => {
  const products = [
    { id: 'product-a', name: 'Product A' },
    { id: 'product-b', name: 'Product B' },
    { id: 'product-c', name: 'Product C' },
  ];
  const memory = () => fixtureBody<MemoryResponse>('memory');

  it('groups entries by product in list order; ids are product-scoped because the server key is only unique inside a product', () => {
    const res = adaptMemoryAll({ products, loaded: { 'product-a': memory(), 'product-c': memory() }, failed: {} });
    const n = Object.keys(memory().entries).length;
    expect(res.entries).toHaveLength(2 * n);
    expect(res.entries.slice(0, n).every((e) => e.productId === 'product-a')).toBe(true);
    expect(res.entries.slice(n).every((e) => e.productId === 'product-c')).toBe(true);
    expect(new Set(res.entries.map((e) => e.id)).size).toBe(2 * n); // the SAME server key in two products does not collide
    expect(res.entries[0]!.id).toBe(`product-a::${Object.keys(memory().entries)[0]}`);
    expect(res.products.map((p) => p.id)).toEqual(['product-a', 'product-b', 'product-c']); // also the product with no entries
    expect(res.failures).toEqual([]);
  });

  it('a product whose read failed is listed in failures with its name and contributes nothing', () => {
    const error = new ApiError({ status: 500, kind: 'server', message: 'x' });
    const res = adaptMemoryAll({ products, loaded: { 'product-a': memory() }, failed: { 'product-b': error } });
    expect(res.failures).toEqual([{ productId: 'product-b', productName: 'Product B', error }]);
    expect(res.entries.every((e) => e.productId === 'product-a')).toBe(true);
  });
});

describe('library', () => {
  it('saved states: the listed name, the meta of the file, corrupted; empty meta is left out', () => {
    const lib = adaptLibrary(fixtureBody<StateFileRaw[]>('list-states'), []);
    expect(lib.states).toHaveLength(4);
    expect(lib.states[0]).toEqual({ id: 'a1b2c3d4e5f6', name: 'state_a1b2c3d4e5f6.json', kind: 'state', origin: 'saved-state', sizeBytes: expect.any(Number), client: 'Example Client', reportDate: '2026-01-15' });
    const corrupted = lib.states.find((s) => s.corrupted);
    expect(corrupted).toMatchObject({ id: 'aaaaaaaaaaaa', origin: 'saved-state' });
    expect(corrupted).not.toHaveProperty('client');
    const noMeta = lib.states.find((s) => s.id === 'cccccccccccc')!;
    expect(noMeta).not.toHaveProperty('client');
    expect(noMeta).not.toHaveProperty('reportDate');
    expect(noMeta).not.toHaveProperty('corrupted');
  });

  it('outputs: id = the file name, kind from the extension, unknown extensions are `other`', () => {
    const page = fixtureBody<OutputListResponse>('list-outputs');
    const lib = adaptLibrary([], page.files, page.total);
    expect(lib.outputs.map((o) => [o.name, o.kind])).toEqual([
      ['example-bundle.zip', 'zip'],
      ['example-findings.csv', 'csv'],
      ['example-findings.xlsx', 'xlsx'],
      ['example-interactive.html', 'html'],
      ['example-no-extension', 'other'],
      ['example-notes.txt', 'other'],
      ['example-report-he.pdf', 'pdf'],
    ]);
    expect(lib.outputs.every((o) => o.id === o.name && o.origin === 'generated')).toBe(true);
    expect(lib.outputsTotal).toBe(7);
    expect(Object.keys(lib.outputs[0]!).sort()).toEqual(['id', 'kind', 'name', 'origin', 'sizeBytes']); // no date, owner, product or version exists
  });

  it('the paged recording is page 2 of 3 files out of 7', () => {
    const page = fixtureBody<OutputListResponse>('list-outputs.paged');
    expect([page.page, page.page_size, page.total, page.files.length]).toEqual([2, 3, 7, 3]);
  });
});

describe('last backup (from the audit log)', () => {
  it('is the newest system.backup event: when, who and the file name (the audit entity id)', () => {
    const last = adaptLastBackup(fixtureBody<AuditLogResponse>('audit-log.backup'));
    expect(last).toMatchObject({ actor: 'app-token', filename: expect.stringMatching(/^cspm-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/) });
    expect(last!.at).toMatch(/Z$/);
  });

  it('null when the log has no backup event', () => {
    expect(adaptLastBackup({ items: [], page: 1, page_size: 1, total: 0 })).toBeNull();
  });
});

describe('duplicate findings (detect-duplicates, SYNTHETIC bodies)', () => {
  const fa = { id: 'f-1', title: 'Finding one', severity: 'high' };
  const fb = { id: 'f-2', title: 'Finding two', severity: 'high' };

  it('a pair keeps both findings, their ids and the similarity clamped to 0..1', () => {
    expect(adaptDuplicatePair({ findingA: fa, findingB: fb, similarity: 0.93 })).toEqual({ a: fa, b: fb, idA: 'f-1', idB: 'f-2', similarity: 0.93 });
    expect(adaptDuplicatePair({ findingA: fa, findingB: fb, similarity: 7 })?.similarity).toBe(1);
    expect(adaptDuplicatePair({ findingA: fa, findingB: fb, similarity: null })?.similarity).toBe(0);
    expect(adaptDuplicatePair({ findingA: { title: 'no id' }, findingB: fb, similarity: 0.5 })?.idA).toBe('');
  });

  it('a malformed pair is dropped', () => {
    expect(adaptDuplicatePair({ findingA: null, findingB: fb, similarity: 0.5 } as never)).toBeNull();
  });

  it('the analysis result: pairs in server order + the server warnings kept as is', () => {
    const d = adaptDuplicates({ pairs: [{ findingA: fa, findingB: fb, similarity: 0.9 }], warnings: ['partial: one category failed'] });
    expect(d).toMatchObject({ kind: 'result', reason: null, warnings: ['partial: one category failed'] });
    expect(d.kind === 'result' && d.pairs).toHaveLength(1);
  });

  it('the two "nothing to analyse" sentences become a reason and leave no warning', () => {
    expect(adaptDuplicates({ pairs: [], warnings: ['No snapshot found'] })).toEqual({ kind: 'result', pairs: [], warnings: [], reason: 'noSnapshot' });
    expect(adaptDuplicates({ pairs: [], warnings: ['Product has insufficient findings for duplicate detection'] })).toEqual({ kind: 'result', pairs: [], warnings: [], reason: 'tooFewFindings' });
  });

  it('no pairs and an unknown warning: no reason, the warning stays', () => {
    expect(adaptDuplicates({ pairs: [], warnings: ['something else'] })).toEqual({ kind: 'result', pairs: [], warnings: ['something else'], reason: null });
  });

  it('a large product asks for confirmation: counts per category, the Hebrew sentence is dropped', () => {
    const raw: DetectDuplicatesResponse = { requiresConfirmation: true, categoriesOverLimit: [{ category: 'CSPM', count: 200 }, { category: 'HSPM', count: 151 }], message: 'sentence' };
    expect(adaptDuplicates(raw)).toEqual({ kind: 'confirm', categoriesOverLimit: [{ category: 'CSPM', count: 200 }, { category: 'HSPM', count: 151 }] });
  });

  it('tolerates a body without pairs / warnings arrays', () => {
    expect(adaptDuplicates({} as DetectDuplicatesResponse)).toEqual({ kind: 'result', pairs: [], warnings: [], reason: null });
  });
});
