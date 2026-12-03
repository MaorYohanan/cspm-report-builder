import { describe, expect, it } from 'vitest';
import { fixture, fixtureBody, fixtureMeta, fixtureNames } from '../test/fixtures';

/*
 * Contract between the RAW types (src/api/types.ts, written from the route code) and the RECORDED real responses: the key
 * set of every recorded shape. If the backend adds, renames or drops a field, re-record (python scripts/record-api-fixtures.py)
 * and this test says exactly which type to update. Keys are listed exactly as the API sends them.
 */
const keys = (o: unknown): string[] => Object.keys(o as object).sort();
const sorted = (k: string[]): string[] => [...k].sort();

describe('recorded responses match the raw types', () => {
  it('/api/me (three shapes)', () => {
    expect(keys(fixtureBody('me.oauth-off'))).toEqual(sorted(['oauth_enabled', 'authenticated']));
    expect(keys(fixtureBody('me.oauth-editor'))).toEqual(sorted(['oauth_enabled', 'authenticated', 'email', 'role']));
    expect(keys(fixtureBody('me.oauth-anonymous'))).toEqual(sorted(['oauth_enabled', 'authenticated']));
    expect(fixture('me.oauth-anonymous').status).toBe(401);
  });

  it('/api/health', () => {
    expect(keys(fixtureBody('health.ai-off'))).toEqual(sorted(['status', 'ai_enabled', 'wizi_enabled', 'output_retention_days']));
    expect(keys(fixtureBody('health.ai-on'))).toEqual(sorted(['status', 'ai_enabled', 'wizi_enabled', 'output_retention_days', 'ai_models', 'ai_default_model']));
  });

  it('/api/products (list rows are partial) and /api/products/<id>', () => {
    for (const row of fixtureBody<object[]>('products.list')) expect(keys(row)).toEqual(sorted(['id', 'name', 'owner', 'env', 'latestVersion', 'latestRiskScore', 'lastChecked']));
    expect(keys(fixtureBody('products.detail'))).toEqual(sorted(['id', 'name', 'owner', 'ownerEmail', 'env', 'subscriptionIds', 'scanFrequency', 'createdAt', 'latestVersion', 'latestRiskScore']));
  });

  it('/api/pipeline', () => {
    for (const row of fixtureBody<object[]>('pipeline')) {
      expect(keys(row)).toEqual(sorted(['id', 'name', 'owner', 'env', 'scanFrequency', 'subscriptionIds', 'lastPublishedAt', 'lastPublishedVersion', 'latestRiskScore', 'nextDueAt', 'status']));
    }
    const statuses = new Set(fixtureBody<Array<{ status: string }>>('pipeline').map((r) => r.status));
    expect([...statuses].sort()).toEqual(['no_scans', 'overdue', 'upcoming']);
  });

  it('/api/products/<id>/versions rows and the version detail', () => {
    const summary = sorted(['version', 'reportVersion', 'versionNotes', 'versionType', 'status', 'savedAt', 'publishedAt', 'riskScore']);
    for (const row of fixtureBody<object[]>('versions.list')) expect(keys(row)).toEqual(summary);
    const detail = fixtureBody<Record<string, unknown>>('versions.detail');
    for (const k of [...summary, 'findings', 'meta']) expect(detail, k).toHaveProperty(k);
    expect(detail).not.toHaveProperty('_scan_status'); // scan bookkeeping is stripped server-side
    expect(Array.isArray(detail.findings)).toBe(true);
  });

  it('/api/exceptions: a real row and the placeholder row of a product without a published version', () => {
    const rows = fixtureBody<Array<Record<string, unknown>>>('exceptions');
    const base = ['productId', 'productName', 'findingTitle', 'findingId', 'severity', 'category', 'exceptionReason', 'kind', 'publishedAt'];
    const real = rows.filter((r) => r.findingTitle !== null);
    const placeholder = rows.filter((r) => r.findingTitle === null);
    expect(real.length).toBeGreaterThan(0);
    expect(placeholder.length).toBeGreaterThan(0);
    for (const r of real) expect(keys(r)).toEqual(sorted([...base, 'temporary']));
    for (const r of placeholder) {
      expect(keys(r)).toEqual(sorted(base)); // no `temporary` key
      expect(r.kind).toBeNull();
    }
    expect(real.map((r) => r.kind)).toSatisfy((ks: unknown[]) => ks.every((k) => k === 'exclude' || k === 'acknowledge'));
  });

  it('/api/products/<id>/memory', () => {
    const body = fixtureBody<{ version: number; entries: Record<string, object> }>('memory');
    expect(keys(body)).toEqual(['entries', 'version']);
    expect(body.version).toBe(1);
    for (const [key, e] of Object.entries(body.entries)) {
      expect(keys(e)).toEqual(sorted(['exception', 'reason', 'source', 'subscription', 'title', 'rule_key']));
      expect(key).toBe(`${(e as { subscription: string }).subscription}::${(e as { title: string }).title}`);
    }
  });

  it('/api/admin/audit-log: page envelope and item keys (no actor_role)', () => {
    for (const name of ['audit-log', 'audit-log.filtered']) {
      const body = fixtureBody<{ items: object[] }>(name);
      expect(keys(body)).toEqual(['items', 'page', 'page_size', 'total']);
      for (const item of body.items) expect(keys(item)).toEqual(sorted(['id', 'timestamp', 'actor', 'action', 'entity_type', 'entity_id', 'product_id', 'details', 'source_ip', 'user_agent']));
    }
  });

  it('scan status: in-memory job and DB fallback share the same keys (unmatched_memory only when done)', () => {
    const common = ['status', 'done', 'total', 'findings_count', 'error', 'excluded_by_rules', 'rules_load_failed', 'skipped_rules'];
    for (const name of ['scan-status.job-fetching', 'scan-status.db-fetching', 'scan-status.db-error']) expect(keys(fixtureBody(name)), name).toEqual(sorted(common));
    for (const name of ['scan-status.job-done', 'scan-status.db-done']) expect(keys(fixtureBody(name)), name).toEqual(sorted([...common, 'unmatched_memory']));
    expect(keys(fixtureBody('scan-status.job-done'))).not.toContain('completed_at'); // internal fields are stripped
    expect(keys(fixtureBody('scan-status.job-done'))).not.toContain('product_id');
  });

  it('/api/templates/active', () => {
    for (const t of fixtureBody<object[]>('templates.active')) expect(keys(t)).toEqual(sorted(['id', 'name', 'category', 'severity', 'title', 'description', 'impact', 'recommendations', 'active', 'created_at']));
  });

  it('error shapes: `{error: <sentence>}`, 400 for a bad audit date, 404 for unknown product / version / job', () => {
    for (const name of ['errors.product-not-found', 'errors.version-not-found', 'scan-status.unknown', 'audit-log.bad-date']) {
      expect(keys(fixtureBody(name)), name).toEqual(['error']);
    }
    expect(fixture('audit-log.bad-date').status).toBe(400);
    expect(fixture('errors.product-not-found').status).toBe(404);
  });

  it('the recorder wrote what the tests expect', () => {
    expect(fixtureNames().length).toBeGreaterThanOrEqual(24);
  });
});

/*
 * LEAK GUARD. The repo has a public fork: no real organisation data may be committed. This guard contains NO real string; it is an
 * ALLOW-LIST of the synthetic shapes scripts/fixture_anonymiser.py produces. A value that is not one of them fails the test.
 */
type Visit = (key: string | null, value: unknown, parent: Record<string, unknown> | null) => void;
function walk(value: unknown, visit: Visit, key: string | null = null, parent: Record<string, unknown> | null = null): void {
  visit(key, value, parent);
  if (Array.isArray(value)) for (const v of value) walk(v, visit, key, parent);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, visit, k, value as Record<string, unknown>);
}
const allBodies = (): Array<[string, RecordedBody]> => fixtureNames().map((n) => [n, fixture(n)]);
type RecordedBody = ReturnType<typeof fixture>;
const strings = (value: unknown): string[] => {
  const out: string[] = [];
  walk(value, (_k, v) => typeof v === 'string' && out.push(v));
  return out;
};

describe('leak guard: every recorded value is one of the synthetic allow-listed shapes', () => {
  const PRODUCT_ID = /^product-[a-z]$/;
  const PRODUCT_NAME = /^Product [A-Z]$/;
  const SUB = /^sub-\d{3}$/;
  const OWNER = /^Owner [A-Z]$/;
  const TITLE = /^(Example finding|ממצא לדוגמה)( \d{3}| title)$/i; // memory titles are stored lower-cased
  const SYNTHETIC_HEBREW = new Set(['בינונית', 'המלצה', 'השפעה', 'טקסט', 'ימים', 'לדוגמה', 'ממצא', 'סיבה', 'ראשונה', 'שנייה', 'תיאור']);

  it('product ids and names (also inside URLs and the _meta file)', () => {
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v) => {
        if (typeof v !== 'string') return;
        if (k === 'productId' || k === 'product_id') expect(v, `${name}.${k}`).toMatch(PRODUCT_ID);
        if (k === 'productName') expect(v, `${name}.${k}`).toMatch(PRODUCT_NAME);
      });
      for (const m of f.url.matchAll(/\/api\/(?:products|pipeline)\/([^/?]+)/g)) expect(m[1], `${name} url`).toMatch(PRODUCT_ID);
    }
    for (const row of [...fixtureBody<Array<{ id: string; name: string }>>('products.list'), ...fixtureBody<Array<{ id: string; name: string }>>('pipeline')]) {
      expect(row.id).toMatch(PRODUCT_ID);
      expect(row.name).toMatch(PRODUCT_NAME);
    }
    expect(fixtureBody<{ id: string; name: string }>('products.detail').id).toMatch(PRODUCT_ID);
    const meta = fixtureMeta() as { products: string[]; richProduct: string; memoryProduct: string };
    for (const id of [...meta.products, meta.richProduct, meta.memoryProduct]) expect(id).toMatch(PRODUCT_ID);
  });

  it('subscription ids are sub-NNN everywhere (lists, owners of findings, technical lines, memory, scan results)', () => {
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v, parent) => {
        if (typeof v !== 'string') return;
        if (k === 'subscriptionIds' && !parent?.version) expect(v === '' || SUB.test(v), `${name}.${k}`).toBe(true);
        if (k === 'subscription') expect(v, `${name}.${k}`).toMatch(SUB);
        if (k === 'owner' && parent && 'severity' in parent) expect(v, `${name} finding owner`).toMatch(SUB);
        const line = /^\s*(?:[-*]\s+)?Subscription: (.*)$/.exec(v);
        if (line) expect(line[1], `${name} technical line`).toMatch(SUB);
      });
      const memory = (f.body as { entries?: Record<string, unknown> })?.entries;
      if (memory && !Array.isArray(memory)) for (const key of Object.keys(memory)) expect(key.split('::')[0], `${name} memory key`).toMatch(SUB);
    }
  });

  it('owners are Owner X (or empty); every e-mail address is @example.com; no account id except zeros', () => {
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v, parent) => {
        if (typeof v !== 'string') return;
        if (k === 'owner' && parent && ('scanFrequency' in parent || 'latestRiskScore' in parent)) expect(v === '' || OWNER.test(v), `${name} owner`).toBe(true);
        for (const m of v.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)) expect(m[1], `${name} e-mail domain`).toBe('example.com');
        for (const m of v.matchAll(/\d{10,}/g)) expect(m[0], `${name} long digit run`).toMatch(/^0+$/);
      });
    }
  });

  it('report meta, finding titles and IPs are synthetic', () => {
    const META: Record<string, string> = { orgName: 'Example Org', client: 'Example Client - 000000000000', consultant: 'Example Consultant', teamName: 'Example Team' };
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v, parent) => {
        if (typeof v !== 'string' || !k) return;
        if (k in META && parent && 'reportLang' in parent) expect(v, `${name}.${k}`).toBe(META[k]);
        if (k === 'findingTitle' || (k === 'title' && parent && ('severity' in parent || 'subscription' in parent))) expect(v, `${name}.${k}`).toMatch(TITLE);
        if (k === 'source_ip') expect(v, `${name}.${k}`).toMatch(/^192\.0\.2\.\d+$/);
      });
    }
  });

  it('every Hebrew word is part of the small synthetic vocabulary (no Hebrew names, no real Hebrew text)', () => {
    const leftovers = new Set<number>();
    for (const [, f] of allBodies()) for (const text of strings(f.body)) for (const w of text.match(/[\u0590-\u05FF]+/g) ?? []) if (!SYNTHETIC_HEBREW.has(w)) leftovers.add(w.length);
    expect([...leftovers]).toEqual([]); // lengths only: the guard never prints a (possibly real) word
  });

  it('free-text fields are synthetic: no line is anything but generic wording, a label line or a short code', () => {
    const FREE = new Set(['description', 'impact', 'recs', 'technical', 'exceptionReason', 'keyTopics', 'execSummary']);
    const GENERIC = /^\s*(?:[-*]\s+|\d+\.\s+)?(?:Example text|טקסט לדוגמה|Example reason|סיבה לדוגמה|[א-ת]+ (?:לדוגמה|ראשונה|שנייה)|[A-Za-z ]{1,24}: .+)?\s*$/;
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v) => {
        if (!k || !FREE.has(k) || typeof v !== 'string') return;
        for (const line of v.split('\n')) expect(line, `${name}.${k}`).toMatch(GENERIC);
      });
    }
  });
});

/* ------------------------------------------------------------------ Phase 4: governance / admin / library */
describe('Phase 4 recorded responses match the raw types', () => {
  it('/api/wizi/exclude-rules: {rules} and the exact rule keys; every API field kind and operator is present', () => {
    const body = fixtureBody<{ rules: Array<Record<string, unknown>> }>('exclude-rules');
    expect(keys(body)).toEqual(['rules']);
    for (const r of body.rules) expect(keys(r)).toEqual(sorted(['id', 'field', 'operator', 'pattern', 'active', 'created_at']));
    expect(new Set(body.rules.map((r) => r.field))).toEqual(new Set(['title', 'category', 'path', 'title_resource', 'title_path', 'title_namespace']));
    expect(new Set(body.rules.map((r) => r.operator))).toEqual(new Set(['startsWith', 'contains', 'regex']));
    // created_at is `isoformat()` of a naive UTC value under SQLite: no offset (the adapter completes it)
    for (const r of body.rules) expect(r.created_at as string).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it('pair rules store BOTH patterns as one JSON text with exactly {title, <second>}', () => {
    const pairs = fixtureBody<{ rules: Array<{ field: string; pattern: string }> }>('exclude-rules').rules.filter((r) => r.field.startsWith('title_'));
    expect(pairs).toHaveLength(3);
    for (const r of pairs) {
      const parsed = JSON.parse(r.pattern) as Record<string, string>;
      expect(Object.keys(parsed).sort()).toEqual(['title', r.field.replace('title_', '')].sort());
    }
  });

  it('/api/users: exactly id, email, role, created_at', () => {
    const rows = fixtureBody<Array<Record<string, unknown>>>('users');
    for (const u of rows) expect(keys(u)).toEqual(sorted(['id', 'email', 'role', 'created_at']));
    expect(new Set(rows.map((u) => u.role))).toEqual(new Set(['admin', 'editor', 'viewer']));
  });

  it('/api/admin/templates has the same row shape as /api/templates/active and includes an inactive one', () => {
    const rows = fixtureBody<Array<Record<string, unknown>>>('templates.admin');
    for (const t of rows) expect(keys(t)).toEqual(sorted(['id', 'name', 'category', 'severity', 'title', 'description', 'impact', 'recommendations', 'active', 'created_at']));
    expect(rows.some((t) => t.active === false)).toBe(true);
  });

  it('/api/list-states and /api/list-outputs', () => {
    for (const s of fixtureBody<Array<Record<string, unknown>>>('list-states')) expect(keys(s)).toEqual(sorted(['id', 'filename', 'client', 'reportDate', 'size', 'corrupted']));
    expect(fixtureBody<Array<{ corrupted: boolean }>>('list-states').some((s) => s.corrupted)).toBe(true);
    for (const name of ['list-outputs', 'list-outputs.paged']) {
      const body = fixtureBody<{ files: object[] }>(name);
      expect(keys(body)).toEqual(sorted(['files', 'total', 'page', 'page_size']));
      for (const f of body.files) expect(keys(f)).toEqual(sorted(['filename', 'size', 'type']));
    }
  });

  it('GET /api/admin/backup: a ZIP named cspm-backup-<UTC stamp>.zip with the 7 models + backup_info.json (only names and headers are recorded)', () => {
    const f = fixture<{ headers: Record<string, string>; entries: string[]; backupInfo: { timestamp: string; row_counts: Record<string, number> } }>('backup.download');
    expect(f.status).toBe(200);
    expect(f.body.headers['Content-Type']).toBe('application/zip');
    expect(f.body.headers['Content-Disposition']).toMatch(/^attachment; filename=cspm-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
    expect(f.body.entries).toEqual(['backup_info.json', 'exclude_rules.json', 'finding_templates.json', 'findings.json', 'product_memory.json', 'products.json', 'report_snapshots.json', 'users.json']);
    expect(keys(f.body.backupInfo.row_counts)).toEqual(sorted(['users', 'products', 'finding_templates', 'exclude_rules', 'report_snapshots', 'findings', 'product_memory_entries']));
  });

  it('a backup is audited as system.backup with the file name as the entity id', () => {
    const body = fixtureBody<{ items: Array<{ action: string; entity_type: string; entity_id: string }> }>('audit-log.backup');
    expect(body.items[0]).toMatchObject({ action: 'system.backup', entity_type: 'system', entity_id: expect.stringMatching(/^cspm-backup-.*\.zip$/) });
  });
});

describe('leak guard (Phase 4): organisation tables are fully synthetic', () => {
  it('exclude rule patterns are example-* text or the JSON pair of such text', () => {
    const EXAMPLE = /^(?:\^?\(?(?:example|Example)[\w ()|$^/-]*|EXAMPLE)$/;
    for (const r of fixtureBody<{ rules: Array<{ field: string; pattern: string }> }>('exclude-rules').rules) {
      const parts = r.field.startsWith('title_') ? Object.values(JSON.parse(r.pattern) as Record<string, string>) : [r.pattern];
      for (const p of parts) expect(p, r.field).toMatch(EXAMPLE);
    }
  });

  it('users are *@example.com', () => {
    for (const u of fixtureBody<Array<{ email: string }>>('users')) expect(u.email).toMatch(/^[a-z-]+@example\.com$/);
  });

  it('template names are "Example template ..." and every Hebrew word is in the synthetic vocabulary', () => {
    for (const t of fixtureBody<Array<{ name: string; title: string }>>('templates.admin')) {
      expect(t.name).toMatch(/^Example template/);
      expect(t.title).toBe('Example finding title');
    }
  });

  it('library files are example-* (outputs) or state_<12 hex> with the synthetic client names', () => {
    for (const f of [...fixtureBody<{ files: Array<{ filename: string }> }>('list-outputs').files, ...fixtureBody<{ files: Array<{ filename: string }> }>('list-outputs.paged').files]) expect(f.filename).toMatch(/^example-/);
    for (const s of fixtureBody<Array<{ id: string; filename: string; client: string }>>('list-states')) {
      expect(s.id).toMatch(/^[0-9a-f]{12}$/);
      expect(s.filename).toBe(`state_${s.id}.json`);
      expect(s.client).toMatch(/^(Example Client( two)?)?$/);
    }
  });

  it('the recorder says which tables it replaced inside the copy', () => {
    const meta = fixtureMeta() as { replacedInCopy: Record<string, { nowRows: number }> };
    expect(Object.keys(meta.replacedInCopy).sort()).toEqual(['exclude_rules', 'finding_templates', 'users']);
  });
});
