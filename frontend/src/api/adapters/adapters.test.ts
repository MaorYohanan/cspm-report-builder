import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../test/fixtures';
import type { AuditLogResponse, ExceptionRowRaw, HealthResponse, MeResponse, MemoryResponse, PipelineRowRaw, ProductListItemRaw, ProductRaw, ScanStatusRaw, TemplateRaw, VersionSummaryRaw } from '../types';
import {
  adaptAuditEvent,
  adaptAuditPage,
  adaptExceptions,
  adaptHealth,
  adaptMe,
  adaptMemory,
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

  it('an unknown role degrades to viewer (never to admin); an empty body is an error session', () => {
    expect(adaptMe(200, { oauth_enabled: true, authenticated: true, email: 'x@y.z', role: 'root' as never }).role).toBe('viewer');
    expect(adaptMe(200, null).status).toBe('error');
  });

  it('health: AI flags and model list only when enabled', () => {
    expect(adaptHealth(fixtureBody<HealthResponse>('health.ai-off'))).toEqual({ aiEnabled: false, wizEnabled: false, aiModels: [], aiDefaultModel: null });
    expect(adaptHealth(fixtureBody<HealthResponse>('health.ai-on'))).toEqual({ aiEnabled: true, wizEnabled: true, aiModels: ['gemini-2.5-flash', 'gemini-2.5-pro'], aiDefaultModel: 'gemini-2.5-flash' });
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
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ category: 'CSPM', severity: 'high', recommendations: 'המלצה ראשונה\nהמלצה שנייה' });
    expect(t[0]).not.toHaveProperty('active');
  });
});
