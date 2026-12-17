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
  /* The server's OWN Hebrew error / confirmation sentences (a route returns them verbatim; they carry no data, at most a category name and a count):
     matched as a WHOLE string, so a sentence with anything else in it is still flagged. */
  const SERVER_SENTENCES = [
    /^אין טיוטה לעדכון$/,
    /^יש לפרסם או למחוק את הטיוטה הקיימת לפני יצירת גרסה חדשה$/,
    /^מוצר זה כולל \d+ ממצאים בקטגוריה [A-Z]+\. הניתוח יוגבל ל-150 הממצאים הראשונים בכל קטגוריה כדי למנוע עלויות API מוגזמות וזמן עיבוד ארוך\.$/,
    // wiz.py (Phase 6): bulk-fetch-single without a subscription, and the ignore-issue answer for network exposures
    /^יש להזין שם Subscription$/,
    /^Network Exposures אינם ניתנים להחרגה דרך API\. נהל מ-Wiz Portal\.$/,
  ];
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
        if (k === 'subscriptionIds' && !parent?.version) expect(v === '' || v.split(/,\s*/).every((s) => SUB.test(s)), `${name}.${k}`).toBe(true);
        if (k === 'subscription') expect(v, `${name}.${k}`).toMatch(SUB);
        if (k === 'owner' && parent && 'severity' in parent) for (const part of v === '' ? [] : v.split(/,\s*/)) expect(part, `${name} finding owner`).toMatch(SUB); // "a, b" = a merged pipeline finding; '' = an empty form
        const line = /^\s*(?:[-*]\s+)?Subscription: (.*)$/.exec(v);
        if (line) for (const part of line[1]!.split(/,\s*/)) expect(part, `${name} technical line`).toMatch(SUB); // a merged pipeline finding lists every subscription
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
        for (const m of v.matchAll(/([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)/g)) {
          // Phase 6: the built-in Wiz import filter reads Google's default service-account NAMES, so a synthetic `example-...` one of those domains is allowed.
          const googleDefault = /^example/.test(m[1] ?? '') && ['developer.gserviceaccount.com', 'appspot.gserviceaccount.com', 'cloudservices.gserviceaccount.com', 'cloudbuild.gserviceaccount.com'].includes(m[2] ?? '');
          if (!googleDefault) expect(m[2], `${name} e-mail domain`).toBe('example.com');
        }
        for (const m of v.matchAll(/\d{10,}/g)) expect(m[0], `${name} long digit run`).toMatch(/^0+$/);
      });
    }
  });

  it('report meta, finding titles and IPs are synthetic', () => {
    const META: Record<string, string> = { orgName: 'Example Org', client: 'Example Client - 000000000000', consultant: 'Example Consultant', teamName: 'Example Team' };
    for (const [name, f] of allBodies()) {
      walk(f.body, (k, v, parent) => {
        if (typeof v !== 'string' || !k) return;
        if (k in META && parent && 'reportLang' in parent && v !== '') expect(v, `${name}.${k}`).toBe(META[k]); // '' = a blank new report
        if ((k === 'findingTitle' || (k === 'title' && parent && ('severity' in parent || 'subscription' in parent))) && v !== '') expect(v, `${name}.${k}`).toMatch(TITLE); // '' = an empty form draft
        if (k === 'source_ip') expect(v, `${name}.${k}`).toMatch(/^192\.0\.2\.\d+$/);
      });
    }
  });

  it('every Hebrew word is part of the small synthetic vocabulary (no Hebrew names, no real Hebrew text)', () => {
    const leftovers = new Set<number>();
    for (const [, f] of allBodies()) for (const text of strings(f.body)) for (const w of text.match(/[\u0590-\u05FF]+/g) ?? []) if (!SYNTHETIC_HEBREW.has(w) && !SERVER_SENTENCES.some((re) => re.test(text))) leftovers.add(w.length);
    expect([...leftovers]).toEqual([]); // lengths only: the guard never prints a (possibly real) word
  });

  it('free-text fields are synthetic: no line is anything but generic wording, a label line or a short code', () => {
    const FREE = new Set(['description', 'impact', 'recs', 'technical', 'exceptionReason', 'keyTopics', 'execSummary', 'suggestion', 'summary', 'topics']);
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

/* ------------------------------------------------------------------ Phase 5: report workspace (writes section, snapshots, autosave) */
/* A recorded fixture may carry how it was produced: `method` + `request` (a write), `headers`, `source` (a hand-built localStorage value). */
type Recorded = RecordedBody & { method?: string; request?: unknown; headers?: Record<string, string>; source?: string };
const rec = (name: string): Recorded => fixture(name) as Recorded;
const bodyOf = <T = Record<string, unknown>>(name: string): T => rec(name).body as T;
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const RULE_KEY = /^[a-z]+\|rule-\d{3}$/;
const SUB_RE = /^sub-\d{3}$/;
type Finding = Record<string, unknown> & { exception?: Record<string, unknown>; evidence?: unknown };
const findingsOf = (name: string): Finding[] => bodyOf<{ findings: Finding[] }>(name).findings;

const VERSION_KEYS = ['version', 'reportVersion', 'versionNotes', 'versionType', 'status', 'savedAt', 'publishedAt', 'riskScore'];
const META_KEYS = ['client', 'subscriptionIds', 'cloud', 'env', 'range', 'consultant', 'reportDate', 'reportRisk', 'execSummary', 'keyTopics', 'teamName', 'orgName', 'footerText', 'coverNote', 'coverImage', 'reportVersion', 'reportLang'];
const FORM_DRAFT_KEYS = ['editingIndex', 'id', 'title', 'severity', 'category', 'description', 'impact', 'technical', 'policies', 'recs', 'owner', 'prioritySelect', 'priorityCustom', 'evidence'];
const FINDING_KEYS = ['id', 'category', 'title', 'severity', 'description', 'impact', 'technical', 'policies', 'recs', 'priority', 'owner', 'evidence', 'exception'];

describe('Phase 5: version snapshots in the legacy shape (GET /api/products/<id>/versions/<ver>)', () => {
  const published = ['snapshot.legacy-old', 'snapshot.import-published', 'snapshot.exceptions', 'snapshot.evidence', 'snapshot.formdraft'];

  it('every snapshot carries the server-added version fields, meta, findings; scan bookkeeping is stripped', () => {
    for (const name of [...published, 'snapshot.pipeline-draft']) {
      const b = bodyOf<Record<string, unknown>>(name);
      for (const k of [...VERSION_KEYS, 'meta', 'findings']) expect(b, `${name}.${k}`).toHaveProperty(k);
      expect(typeof b.version, `${name}.version is the version STRING (the server overwrites the legacy numeric 1)`).toBe('string');
      expect(Object.keys(b).filter((k) => k.startsWith('_scan_') || k === '_unmatched_memory'), name).toEqual([]);
      expect(rec(name).method).toBe('GET');
    }
    for (const name of published) expect(bodyOf(name).status, name).toBe('published');
  });

  it('import-published: every finding has the full legacy field list, a rule key and a source subscription; meta has the full key set', () => {
    const b = bodyOf<{ meta: Record<string, unknown>; formDraft: Record<string, unknown> }>('snapshot.import-published');
    expect(keys(b.meta)).toEqual(sorted(META_KEYS));
    expect(keys(b.formDraft)).toEqual(sorted(FORM_DRAFT_KEYS));
    for (const f of findingsOf('snapshot.import-published')) {
      expect(keys(f)).toEqual(sorted([...FINDING_KEYS, '_ruleKey', '_sourceSubscription']));
      expect(f._ruleKey as string).toMatch(RULE_KEY);
      expect(f._sourceSubscription as string).toMatch(SUB_RE);
    }
  });

  it('legacy-old: env holds the cloud, no cloud / reportLang / formDraft, lists as newline strings, a single evidence string, missing keys', () => {
    const b = bodyOf<{ meta: Record<string, unknown> }>('snapshot.legacy-old');
    expect(b.meta.env).toBe('aws');
    for (const k of ['cloud', 'reportLang', 'teamName', 'coverImage']) expect(b.meta, k).not.toHaveProperty(k);
    expect(b).not.toHaveProperty('formDraft');
    const [arrays, strings, sparse] = findingsOf('snapshot.legacy-old') as [Finding, Finding, Finding];
    expect(Array.isArray(arrays.technical)).toBe(true);
    for (const k of ['technical', 'policies', 'recs', 'evidence']) expect(typeof strings[k], `string ${k}`).toBe('string');
    expect(strings.evidence).toBe(TINY_PNG);
    for (const k of ['policies', 'priority', 'evidence']) expect(sparse, `missing ${k}`).not.toHaveProperty(k);
  });

  it('exceptions: the four kinds (exclude, acknowledge, temporary, consumed temporary) + a loose match + a plain finding', () => {
    const fs = findingsOf('snapshot.exceptions');
    expect(fs.some((f) => f.exception?.active === true && !f.exception.kind && !f.exception.source)).toBe(true); // exclude
    expect(fs.some((f) => f.exception?.active === true && f.exception.kind === 'acknowledge')).toBe(true);
    expect(fs.some((f) => f.exception?.active === true && f.exception.source === 'temp_excepted')).toBe(true);
    expect(fs.some((f) => f._wasTempActioned === true && f._tempActionReason === 'excepted' && f.exception?.active === false)).toBe(true);
    expect(fs.some((f) => f._matchedLoosely === true)).toBe(true);
    expect(fs.some((f) => f.exception?.active === false && !('_matchedLoosely' in f) && !('_wasTempActioned' in f))).toBe(true);
    for (const f of fs) expect(Object.keys(f.exception ?? {}).every((k) => ['active', 'reason', 'kind', 'source'].includes(k))).toBe(true);
  });

  it('evidence: screenshots and the cover image are data URLs (all replaced by the one tiny synthetic PNG)', () => {
    expect(bodyOf<{ meta: { coverImage: string } }>('snapshot.evidence').meta.coverImage).toBe(TINY_PNG);
    const lists = findingsOf('snapshot.evidence').map((f) => f.evidence as string[]);
    expect(lists.map((l) => l.length)).toEqual([2, 1, 0]);
    for (const url of lists.flat()) expect(url).toBe(TINY_PNG);
  });

  it('formdraft: an edit in progress (editingIndex, pending evidence) survives the server', () => {
    const d = bodyOf<{ formDraft: Record<string, unknown> }>('snapshot.formdraft').formDraft;
    expect(keys(d)).toEqual(sorted(FORM_DRAFT_KEYS));
    expect(d.editingIndex).toBe(1);
    expect(d.evidence).toEqual([TINY_PNG]);
  });

  it('pipeline-draft: what a finished scan leaves in a draft (provenance fields, scan counters kept, bookkeeping stripped)', () => {
    const b = bodyOf<Record<string, unknown>>('snapshot.pipeline-draft');
    expect(b.status).toBe('draft');
    expect(b.publishedAt).toBeNull();
    expect(b).toHaveProperty('findings_count');
    expect(b).toHaveProperty('_excluded_by_rules');
    const fs = findingsOf('snapshot.pipeline-draft');
    const merged = fs.find((f) => Array.isArray(f._sourceSubscriptions))!;
    expect(merged._pipelineScan).toBe(true);
    expect(merged._sourceSubscription).toBe((merged._sourceSubscriptions as string[])[0]);
    expect((merged._resources as string[]).length).toBeGreaterThan(5);
    for (const r of merged._resources as string[]) expect(r).toMatch(/^example-resource-\d+$/);
    expect(fs.some((f) => f._matchedLoosely === true)).toBe(true);
    expect(fs.some((f) => f._wasTempActioned === true)).toBe(true);
    expect(fs.some((f) => f.exception?.kind === 'acknowledge')).toBe(true);
    expect(fs.some((f) => f.category === 'VULN' && !('_ruleKey' in f))).toBe(true); // the aggregate has no rule key
  });
});

describe('Phase 5: hand-built legacy autosave values (localStorage cspm_report_autosave)', () => {
  const names = ['autosave.minimal', 'autosave.full', 'autosave.formdraft', 'autosave.legacy-old', 'autosave.unknown-keys', 'autosave.future-version'];

  it('every value is `{version, meta, findings, formDraft}` (legacy-old has no formDraft) and says it is hand-built', () => {
    for (const name of names) {
      const f = rec(name);
      expect(f.source, name).toMatch(/^hand-built synthetic/);
      expect(f.url).toBe('localStorage:cspm_report_autosave');
      expect(f.method).toBeUndefined();
      const b = f.body as Record<string, unknown>;
      expect(Array.isArray(b.findings)).toBe(true);
      expect(typeof b.meta).toBe('object');
      if (name !== 'autosave.legacy-old') expect(keys(b.formDraft), name).toEqual(sorted(FORM_DRAFT_KEYS));
    }
  });

  it('minimal: a brand-new report; full: cover image, every exception kind, pipeline provenance, a form draft in progress', () => {
    const min = bodyOf<{ version: number; meta: Record<string, unknown>; findings: unknown[] }>('autosave.minimal');
    expect(min.version).toBe(1);
    expect(keys(min.meta)).toEqual(sorted(META_KEYS));
    expect(min.findings).toEqual([]);
    const full = bodyOf<{ meta: Record<string, unknown>; findings: Finding[]; formDraft: Record<string, unknown> }>('autosave.full');
    expect(full.meta.coverImage).toBe(TINY_PNG);
    expect(full.findings.some((f) => f._pipelineScan === true && Array.isArray(f._resources))).toBe(true);
    expect(full.findings.some((f) => f.exception?.kind === 'acknowledge')).toBe(true);
    expect(full.formDraft.editingIndex).toBe(1);
    for (const f of full.findings) expect('notes' in f || '_wizSourceId' in f, 'transient fields are stripped by buildSnapshot').toBe(false);
  });

  it('unknown keys (meta, finding, top level) and a future `version` are present for the round-trip / refuse-to-overwrite tests', () => {
    const u = bodyOf<Record<string, unknown> & { meta: Record<string, unknown>; findings: Finding[] }>('autosave.unknown-keys');
    expect(u.meta.syntheticExtraMeta).toBeDefined();
    expect(u.findings[0]).toHaveProperty('syntheticExtraFinding');
    expect(u.findings[1]).toHaveProperty('syntheticExtraList');
    expect(u.syntheticExtraTop).toBeDefined();
    expect(bodyOf<{ version: number }>('autosave.future-version').version).toBe(2);
  });

  it('state.file (GET /api/download-state/<id>) is the same legacy snapshot, downloaded as an attachment', () => {
    const f = rec('state.file');
    expect(f.status).toBe(200);
    expect(f.url).toMatch(/^\/api\/download-state\/[0-9a-f]{12}$/);
    expect(f.headers).toEqual({ 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename=cspm_report_state.json' });
    expect(f.body).toEqual(bodyOf('autosave.full'));
    expect(rec('state.not-found').status).toBe(404);
    expect(keys(bodyOf('state.not-found'))).toEqual(['error']);
  });
});

describe('Phase 5: product memory writes', () => {
  it('memory.all-sources: all four sources, a rule key where the entry had one, key = `subscription::title`', () => {
    const body = bodyOf<{ version: number; entries: Record<string, { source: string; rule_key: string | null; subscription: string; title: string; exception: boolean; reason: string }> }>('memory.all-sources');
    expect(keys(body)).toEqual(['entries', 'version']);
    const entries = Object.entries(body.entries);
    expect(new Set(entries.map(([, e]) => e.source))).toEqual(new Set(['excepted', 'deleted', 'temp_excepted', 'acknowledged']));
    for (const [key, e] of entries) {
      expect(keys(e)).toEqual(sorted(['exception', 'reason', 'source', 'subscription', 'title', 'rule_key']));
      expect(key).toBe(`${e.subscription}::${e.title}`);
      if (e.rule_key !== null) expect(e.rule_key).toMatch(RULE_KEY);
    }
    expect(entries.some(([, e]) => e.rule_key === null)).toBe(true);
    expect(entries.some(([, e]) => e.rule_key !== null)).toBe(true);
  });

  it('POST / DELETE memory/entry answer {ok, key} / {ok}; the key is the lower-cased `subscription::title` of the request', () => {
    const ok = rec('memory.post.ok');
    expect(ok.method).toBe('POST');
    expect(ok.status).toBe(200);
    const req = ok.request as { subscription: string; title: string; source: string; rule_key: string; reason: string };
    expect(keys(req)).toEqual(sorted(['subscription', 'title', 'reason', 'source', 'rule_key']));
    expect(keys(ok.body)).toEqual(['key', 'ok']);
    expect((ok.body as { key: string }).key).toBe(`${req.subscription}::${req.title}`.toLowerCase());
    expect(rec('memory.delete.ok')).toMatchObject({ method: 'DELETE', status: 200, body: { ok: true } });
    expect(rec('memory.delete.consumed-temp').url).toMatch(/memory\/entry\?reason=consumed$/);
    expect(rec('memory.delete.consumed-temp')).toMatchObject({ method: 'DELETE', status: 200, body: { ok: true } });
  });

  it('error answers are `{error}`: 400 for a bad source / title / marker, 429 `Memory limit reached` at the REAL cap of 2000 rows', () => {
    for (const name of ['memory.post.400-bad-source', 'memory.post.400-no-title', 'memory.delete.400-bad-marker']) {
      expect(rec(name).status, name).toBe(400);
      expect(keys(bodyOf(name)), name).toEqual(['error']);
    }
    expect(rec('memory.post.limit-429')).toMatchObject({ method: 'POST', status: 429, body: { error: 'Memory limit reached' } });
  });

  it('the rate limiter answers 429 `Rate limit exceeded` (and sends no Retry-After header)', () => {
    const f = rec('rate-limit.429');
    expect(f).toMatchObject({ method: 'POST', status: 429, body: { error: 'Rate limit exceeded' } });
    expect(f.headers).toEqual({ 'Content-Type': 'application/json' });
  });
});

describe('Phase 5: version writes (POST /api/products/<id>/versions, .../publish)', () => {
  it('201 answers the version summary of a new DRAFT; a `draft` save updates it in place (same version string)', () => {
    for (const name of ['versions.post.201', 'versions.post.201-draft-update', 'versions.post.201-after-publish']) {
      const f = rec(name);
      expect(f.method).toBe('POST');
      expect(f.status).toBe(201);
      expect(keys(f.body), name).toEqual(sorted(VERSION_KEYS));
      expect(f.body).toMatchObject({ status: 'draft', publishedAt: null });
      const req = f.request as { type: string; notes: string; snapshot: Record<string, unknown> };
      expect(keys(req)).toEqual(['notes', 'snapshot', 'type']);
      expect(req.snapshot).not.toHaveProperty('formDraft'); // the new UI omits the form draft from a version
    }
    expect((bodyOf('versions.post.201') as { version: string }).version).toBe((bodyOf('versions.post.201-draft-update') as { version: string }).version);
    expect((rec('versions.post.201-draft-update').request as { type: string }).type).toBe('draft');
    expect(bodyOf('versions.post.201-after-publish')).toMatchObject({ version: '1.1', versionType: 'minor' });
  });

  it('400 with no draft to update, 400 for a missing field, 409 while a draft exists (the server sentence is Hebrew: the UI branches on the status)', () => {
    expect(rec('versions.post.400-no-draft').status).toBe(400);
    expect((rec('versions.post.400-no-draft').request as { type: string }).type).toBe('draft');
    expect(rec('versions.post.400-missing-field')).toMatchObject({ status: 400, body: { error: 'Missing required field: notes' } });
    expect(rec('versions.post.409-draft-exists').status).toBe(409);
    expect((rec('versions.post.409-draft-exists').request as { type: string }).type).toBe('minor');
    for (const name of ['versions.post.400-no-draft', 'versions.post.409-draft-exists']) expect(keys(bodyOf(name)), name).toEqual(['error']);
  });

  it('publish: 200 answers the summary with status published and a publishedAt; a second publish is 409 `Version already published`', () => {
    const ok = rec('versions.publish.200');
    expect(ok).toMatchObject({ method: 'POST', status: 200, body: { status: 'published', version: '1.0' } });
    expect(keys(ok.body)).toEqual(sorted(VERSION_KEYS));
    expect((ok.body as { publishedAt: string }).publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(rec('versions.publish.409')).toMatchObject({ method: 'POST', status: 409, body: { error: 'Version already published' } });
  });
});

describe('Phase 5: duplicate detection (GET /api/products/<id>/findings/detect-duplicates)', () => {
  it('no snapshot / too few findings: 200 `{pairs: [], warnings: [<English sentence>]}`', () => {
    expect(bodyOf('dupes.no-snapshot')).toEqual({ pairs: [], warnings: ['No snapshot found'] });
    expect(bodyOf('dupes.too-few')).toEqual({ pairs: [], warnings: ['Product has insufficient findings for duplicate detection'] });
  });

  it('more than 150 findings in one category without ?confirmed=true: `requiresConfirmation` with the categories and the server message', () => {
    const b = bodyOf<{ requiresConfirmation: boolean; categoriesOverLimit: Array<{ category: string; count: number }>; message: string }>('dupes.requires-confirmation');
    expect(keys(b)).toEqual(sorted(['requiresConfirmation', 'categoriesOverLimit', 'message']));
    expect(b.requiresConfirmation).toBe(true);
    expect(b.categoriesOverLimit).toEqual([{ category: 'CSPM', count: 151 }]);
    expect(typeof b.message).toBe('string');
  });

  it('pairs are enriched with the FULL findings (matched by id), as the service returned them, stale ids dropped; ?confirmed=true adds the limit warning', () => {
    for (const name of ['dupes.pairs', 'dupes.pairs.confirmed']) {
      const b = bodyOf<{ pairs: Array<{ findingA: Finding; findingB: Finding; similarity: number }>; warnings: string[] }>(name);
      expect(keys(b), name).toEqual(['pairs', 'warnings']);
      expect(b.pairs, `${name}: the canned pair that pointed at a missing finding is not returned`).toHaveLength(2);
      for (const p of b.pairs) {
        expect(keys(p)).toEqual(['findingA', 'findingB', 'similarity']);
        expect(keys(p.findingA)).toEqual(sorted(FINDING_KEYS));
        expect(p.similarity).toBeGreaterThanOrEqual(0.85);
        expect(p.findingA.id).not.toBe(p.findingB.id);
      }
    }
    expect(bodyOf<{ warnings: string[] }>('dupes.pairs').warnings).toEqual([]);
    expect(bodyOf<{ warnings: string[] }>('dupes.pairs.confirmed').warnings).toEqual(['Analysis limited to first 150 findings in CSPM (151 total)']);
    expect(rec('dupes.pairs.confirmed').url).toMatch(/\?confirmed=true$/);
  });

  it('no key: 501 `Gemini API key not configured`; a failing service: 502 `{error}`', () => {
    expect(rec('dupes.501-no-key')).toMatchObject({ status: 501, body: { error: 'Gemini API key not configured' } });
    expect(rec('dupes.502-service-error')).toMatchObject({ status: 502, body: { error: 'API error 503: example upstream failure' } });
  });
});

describe('Phase 5: AI routes (501 without a key; success and 502 come from a canned stub of the Gemini service)', () => {
  const routes: Array<[string, string, string]> = [
    ['ai.suggest', '/api/suggest', 'suggestion'],
    ['ai.summarize', '/api/summarize-remediation', 'summary'],
    ['ai.exec-summary', '/api/generate-exec-summary', 'summary'],
    ['ai.key-topics', '/api/generate-key-topics', 'topics'],
  ];

  it('501: `{error}` naming the missing key; the route is the real one', () => {
    for (const [prefix, url] of routes) {
      const f = rec(`${prefix}.501`);
      expect(f).toMatchObject({ method: 'POST', url, status: 501 });
      expect(keys(f.body), prefix).toEqual(['error']);
    }
    expect(bodyOf('ai.suggest.501')).toEqual({ error: 'AI assist not configured (GEMINI_API_KEY not set)' });
    expect(bodyOf('ai.summarize.501')).toEqual({ error: 'AI not configured' });
  });

  it('200: `{<text field>, model}`; the text is a string (key topics are ONE newline-separated string, not a list)', () => {
    for (const [prefix, url, field] of routes) {
      const f = rec(`${prefix}.ok`);
      expect(f).toMatchObject({ method: 'POST', url, status: 200 });
      expect(keys(f.body), prefix).toEqual(sorted([field, 'model']));
      expect(typeof (f.body as Record<string, unknown>)[field]).toBe('string');
    }
    expect((rec('ai.suggest.ok').body as { model: string }).model).toBe('gemini-2.5-flash');
    expect((rec('ai.exec-summary.ok').body as { model: string }).model).toBe('gemini-2.5-pro');
  });

  it('400: no text / empty findings; 502: a failing service answers `{error: <message>}`', () => {
    expect(bodyOf('ai.suggest.400')).toEqual({ error: 'No text provided' });
    expect(bodyOf('ai.summarize.400')).toEqual({ error: 'No text provided' });
    expect(bodyOf('ai.exec-summary.400')).toEqual({ error: 'findings must be a non-empty list' });
    expect(bodyOf('ai.key-topics.400')).toEqual({ error: 'findings must be a non-empty list' });
    for (const name of ['ai.suggest.400', 'ai.summarize.400', 'ai.exec-summary.400', 'ai.key-topics.400']) expect(rec(name).status, name).toBe(400);
    for (const name of ['ai.suggest.502', 'ai.key-topics.502']) expect(rec(name)).toMatchObject({ status: 502, body: { error: 'API error 503: example upstream failure' } });
  });
});

describe('Phase 5: the recorder says what it wrote', () => {
  it('writesInCopy lists every write fixture, the seeded products and what was patched in the recorder process', () => {
    const meta = fixtureMeta() as { writesInCopy: { products: string[]; fixtures: string[]; seeded: string[]; patchedInProcess: string[] } };
    const withMethod = fixtureNames().filter((n) => rec(n).method !== undefined).sort();
    expect(meta.writesInCopy.fixtures).toEqual(withMethod);
    for (const id of meta.writesInCopy.products) expect(id).toMatch(/^product-[a-z]$/);
    expect(meta.writesInCopy.seeded.length).toBeGreaterThan(5);
    expect(meta.writesInCopy.patchedInProcess.some((s) => s.includes('StubGemini'))).toBe(true);
    expect(meta.writesInCopy.patchedInProcess.some((s) => s.includes('RATE_LIMIT_MAX'))).toBe(true);
    expect((fixtureMeta() as { source: string }).source).toContain('writesInCopy');
  });

  it('hand-built autosaves and the Phase 1-4 reads have no `method`; every fixture listed in writesInCopy has one (GET, POST or DELETE)', () => {
    const listed = new Set((fixtureMeta() as { writesInCopy: { fixtures: string[] } }).writesInCopy.fixtures);
    for (const n of fixtureNames()) {
      const f = rec(n);
      if (f.source) expect(f.method, n).toBeUndefined();
      expect(listed.has(n), n).toBe(f.method !== undefined);
      if (f.method !== undefined) expect(['GET', 'POST', 'DELETE'], n).toContain(f.method);
    }
  });
});

/*
 * LEAK GUARD (Phase 5). `leakProblems` is a pure function so the guard can be shown to FAIL on a real-looking value (see the last test): an
 * allow-list of the synthetic shapes, no real string. It walks a fixture's url, request and body.
 */
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The synthetic Wiz ids of `frontend/scripts/wiz_fixture_synth.py`: built from counters and marked `c0de`, so no real GUID can match. They are removed before the GUID test. */
const SYNTHETIC_GUID = /\ba[0-9a-f]{3}b[0-9a-f]{3}-0000-4000-8000-0000c0de[0-9a-f]{4}\b/g;
const GOOGLE_DEFAULT_DOMAINS = ['developer.gserviceaccount.com', 'appspot.gserviceaccount.com', 'cloudservices.gserviceaccount.com', 'cloudbuild.gserviceaccount.com'];
function leakProblems(f: Recorded): string[] {
  const out: string[] = [];
  const SERVER = [
    /^אין טיוטה לעדכון$/,
    /^יש לפרסם או למחוק את הטיוטה הקיימת לפני יצירת גרסה חדשה$/,
    /^מוצר זה כולל \d+ ממצאים בקטגוריה [A-Z]+\. הניתוח יוגבל ל-150 הממצאים הראשונים בכל קטגוריה כדי למנוע עלויות API מוגזמות וזמן עיבוד ארוך\.$/,
    /^יש להזין שם Subscription$/,
    /^Network Exposures אינם ניתנים להחרגה דרך API\. נהל מ-Wiz Portal\.$/,
  ];
  const HE = new Set(['בינונית', 'המלצה', 'השפעה', 'טקסט', 'ימים', 'לדוגמה', 'ממצא', 'סיבה', 'ראשונה', 'שנייה', 'תיאור']);
  const TITLE_RE = /^(Example finding|ממצא לדוגמה)( \d{3}| title)$/i;
  const META_FIXED: Record<string, string> = { orgName: 'Example Org', client: 'Example Client - 000000000000', consultant: 'Example Consultant', teamName: 'Example Team' };
  if (!/^(?:\/api\/(?:products|pipeline)(?:$|\?|\/product-[a-z](?:\/|\?|$))|\/api\/(?!products\/|pipeline\/)|localStorage:)/.test(f.url)) out.push('url');
  for (const part of [f.body, f.request]) {
    walk(part, (k, v, parent) => {
      if (typeof v !== 'string') return;
      if (GUID.test(v.replace(SYNTHETIC_GUID, ''))) out.push(`guid in ${k}`);
      if (/\/subscriptions\/|arn:aws|\.windows\.net|\.onmicrosoft\./i.test(v)) out.push(`cloud resource id in ${k}`);
      if (v.startsWith('data:') && v !== TINY_PNG) out.push(`data url in ${k}`);
      for (const m of v.matchAll(/([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)/g)) if (m[2] !== 'example.com' && !(/^example/.test(m[1] ?? '') && GOOGLE_DEFAULT_DOMAINS.includes(m[2] ?? ''))) out.push(`e-mail domain in ${k}`);
      for (const m of v.matchAll(/\d{10,}/g)) if (!/^0+$/.test(m[0])) out.push(`digit run in ${k}`);
      if ((k === 'subscription' || k === '_sourceSubscription' || k === '_sourceSubscriptions') && v !== '' && !SUB_RE.test(v)) out.push(`subscription in ${k}`);
      if (k === 'subscriptionIds' && v !== '' && !v.split(/,\s*/).every((s) => SUB_RE.test(s))) out.push('subscriptionIds');
      if (k === 'owner' && parent && 'severity' in parent && v !== '' && !v.split(/,\s*/).every((s) => SUB_RE.test(s))) out.push('finding owner');
      if ((k === 'rule_key' || k === '_ruleKey') && !RULE_KEY.test(v)) out.push(`rule key in ${k}`);
      if (k === '_resources' && !/^example-resource-\d+$/.test(v)) out.push('_resources');
      if (k === 'title' && parent && ('severity' in parent || 'subscription' in parent) && v !== '' && !TITLE_RE.test(v)) out.push('title');
      if (k === 'key' && parent && parent.ok === true && !/^sub-\d{3}::(example finding \d{3}|ממצא לדוגמה \d{3})$/.test(v)) out.push('memory key');
      if (k !== null && k in META_FIXED && parent && 'reportVersion' in parent && v !== '' && v !== META_FIXED[k]) out.push(`meta ${k}`);
      for (const w of v.match(/[\u0590-\u05FF]+/g) ?? []) if (!HE.has(w) && !SERVER.some((re) => re.test(v))) out.push('hebrew word');
    });
  }
  return [...new Set(out)];
}

describe('leak guard (Phase 5): url, request and body of every fixture are synthetic', () => {
  it('no recorded fixture has a GUID, a cloud resource path, a foreign e-mail, a data URL other than the tiny PNG, a real-looking id, rule id or Hebrew word', () => {
    for (const n of fixtureNames()) expect(leakProblems(rec(n)), n).toEqual([]);
  });

  it('request bodies are recorded and checked too (a write fixture records what was SENT)', () => {
    expect(fixtureNames().filter((n) => rec(n).request !== undefined).length).toBeGreaterThan(20);
  });

  it('the guard FAILS on real-looking values (it is not vacuous) and accepts the synthetic shapes', () => {
    const bad = (body: unknown, request?: unknown): string[] => leakProblems({ url: '/api/products/product-a/memory', status: 200, body, request } as Recorded);
    expect(bad({ owner: '3f6c1d9a-2b7e-4a58-9c41-d0e5a8b7c612', severity: 'high' })).not.toEqual([]);
    expect(bad({ id: 'a001b001-0000-4000-8000-0000c0de0001' })).toEqual([]); // the synthetic Wiz id shape
    expect(bad({ id: 'a001b001-0000-4000-8000-0000c0de0001-3f6c1d9a-2b7e-4a58-9c41-d0e5a8b7c612' })).not.toEqual([]); // a real GUID next to one
    expect(bad({ principal: 'example-compute@developer.gserviceaccount.com' })).toEqual([]);
    expect(bad({ principal: 'real-name@developer.gserviceaccount.com' })).not.toEqual([]);
    expect(bad({ subscription: 'real-subscription-name' })).not.toEqual([]);
    expect(bad({ _ruleKey: 'configurationfindings|b7e1d2c3-4a5f-4e6d-9c8b-1a2b3c4d5e6f' })).not.toEqual([]);
    expect(bad({ evidence: ['data:image/png;base64,AAAA'] })).not.toEqual([]);
    expect(bad({ note: 'ask someone@corp.example.org' })).not.toEqual([]);
    expect(bad({ technical: ['Resource: /subscriptions/x/resourceGroups/y'] })).not.toEqual([]);
    expect(bad({ error: 'שם אמיתי של לקוח' })).not.toEqual([]);
    expect(bad({ ok: true, key: 'sub-001::real title' })).not.toEqual([]);
    expect(bad({}, { title: 'Real finding title', severity: 'high' })).not.toEqual([]);
    expect(leakProblems({ url: '/api/products/some-real-id/versions', status: 200, body: {} } as Recorded)).not.toEqual([]);
    expect(bad({ owner: 'sub-001, sub-002', severity: 'high', title: 'Example finding 001', _ruleKey: 'configurationfindings|rule-001', evidence: [TINY_PNG] })).toEqual([]);
  });
});

/* ------------------------------------------------------------------ Phase 6: Wiz routes (HAND-BUILT synthetic fixtures; Wiz cannot be recorded) */
/*
 * `wiz.*` fixtures come from `frontend/scripts/wiz_fixture_synth.py` (`--check` says whether they are current), not from a recording: the envelopes follow
 * backend/routes/wiz.py, the node field lists follow backend/graphql/queries.py (`lib/wiz/nodes.contract.test.ts` parses that file). No real Wiz data exists
 * in the repo, so the guard below is an allow-list of the synthetic vocabulary, like the other leak guards.
 */
const WIZ_TYPES = [
  'issues',
  'configurationFindings',
  'vulnerabilityFindings',
  'hostConfigurationRuleAssessments',
  'dataFindingsV2',
  'secretInstances',
  'excessiveAccessFindings',
  'networkExposures',
  'inventoryFindings',
  'endOfLifeFindings',
  'softwareSupplyChainFindings',
  'malwareFindings',
] as const;
const wizNames = (): string[] => fixtureNames().filter((n) => n.startsWith('wiz.'));

describe('Phase 6: Wiz route envelopes match the raw types (backend/routes/wiz.py)', () => {
  it('48 hand-built fixtures: each says it is hand-built (`source`), none claims to be recorded (`method`), POSTs say `httpMethod` + `request`', () => {
    const names = wizNames();
    expect(names).toHaveLength(48);
    for (const n of names) {
      const f = rec(n) as Recorded & { httpMethod?: string };
      expect(f.source, n).toMatch(/^hand-built/);
      expect(f.method, n).toBeUndefined();
      expect(f.url, n).toMatch(/^\/api\/wizi\/(status|subscriptions|issues|bulk-fetch-single|find-by-id|ignore-issue)$/);
      if (f.url !== '/api/wizi/status' && f.url !== '/api/wizi/subscriptions') {
        expect(f.httpMethod, n).toBe('POST');
        expect(f.request, n).toBeDefined();
      } else expect(f.httpMethod, n).toBeUndefined();
    }
  });

  it('/status is ALWAYS 200: connected {enabled, totalIssues}, not configured {enabled:false}, connection failed {enabled:false, error}', () => {
    for (const n of ['wiz.status.connected', 'wiz.status.not-configured', 'wiz.status.unreachable']) expect(rec(n).status).toBe(200);
    expect(keys(bodyOf('wiz.status.connected'))).toEqual(['enabled', 'totalIssues']);
    expect(keys(bodyOf('wiz.status.not-configured'))).toEqual(['enabled']);
    expect(keys(bodyOf('wiz.status.unreachable'))).toEqual(['enabled', 'error']);
  });

  it('/subscriptions: {subscriptions: [{id, name, cloudProvider, externalId}]}; 501 / 502 carry {error}', () => {
    const rows = bodyOf<{ subscriptions: Array<Record<string, unknown>> }>('wiz.subscriptions');
    expect(keys(rows)).toEqual(['subscriptions']);
    expect(rows.subscriptions.length).toBeGreaterThanOrEqual(3);
    for (const r of rows.subscriptions) expect(keys(r)).toEqual(sorted(['id', 'name', 'cloudProvider', 'externalId']));
    expect(new Set(rows.subscriptions.map((r) => r.cloudProvider))).toEqual(new Set(['Azure', 'AWS', 'GCP']));
    expect([rec('wiz.subscriptions.501').status, rec('wiz.subscriptions.502').status]).toEqual([501, 502]);
    for (const n of ['wiz.subscriptions.501', 'wiz.subscriptions.502']) expect(keys(bodyOf(n))).toEqual(['error']);
  });

  it('/issues: {queryType, <queryType>: {nodes, totalCount, pageInfo}} for each of the 12 types (the root key IS the queryType, endOfLifeFindings included)', () => {
    for (const qt of WIZ_TYPES) {
      const b = bodyOf<Record<string, { nodes: unknown[]; totalCount: number; pageInfo: Record<string, unknown> }>>(`wiz.issues.${qt}`);
      expect(keys(b), qt).toEqual(sorted(['queryType', qt]));
      expect((b as unknown as { queryType: string }).queryType).toBe(qt);
      const page = b[qt]!;
      expect(keys(page), qt).toEqual(['nodes', 'pageInfo', 'totalCount']);
      expect(page.totalCount, qt).toBe(page.nodes.length);
      expect(page.pageInfo, qt).toEqual({ hasNextPage: false, endCursor: null }); // the route fetches ALL pages: hasNextPage is false (plan A7)
      expect(rec(`wiz.issues.${qt}`).status).toBe(200);
    }
  });

  it('/issues: `warning` appears only when the subscription text matched nothing; 501 and 502 shapes', () => {
    expect(keys(bodyOf('wiz.issues.unresolved-scope'))).toEqual(sorted(['queryType', 'issues', 'warning']));
    expect(keys(bodyOf('wiz.issues.501'))).toEqual(['error']);
    expect(keys(bodyOf('wiz.issues.502'))).toEqual(['details', 'error']);
    expect([rec('wiz.issues.501').status, rec('wiz.issues.502').status]).toEqual([501, 502]);
  });

  it('/bulk-fetch-single: {result: {nodes, totalCount}, resolvedSubscription: {ids, externalIds, names}} for each type; the error cases and their statuses', () => {
    for (const qt of [...WIZ_TYPES, 'unresolved'] as const) {
      const b = bodyOf<{ result: Record<string, unknown>; resolvedSubscription: Record<string, unknown[]> }>(`wiz.bulk-single.${qt}`);
      expect(keys(b), qt).toEqual(['resolvedSubscription', 'result']);
      expect(keys(b.result), qt).toEqual(['nodes', 'totalCount']);
      expect(keys(b.resolvedSubscription), qt).toEqual(['externalIds', 'ids', 'names']);
    }
    const unresolved = bodyOf<{ resolvedSubscription: Record<string, unknown[]> }>('wiz.bulk-single.unresolved').resolvedSubscription;
    expect([unresolved.ids, unresolved.externalIds, unresolved.names]).toEqual([[], [], []]);
    const status = (n: string): number => rec(`wiz.bulk-single.${n}`).status;
    expect([status('400-no-subscription'), status('400-bad-type'), status('501'), status('502'), status('500')]).toEqual([400, 400, 501, 502, 500]);
    for (const n of ['400-no-subscription', '400-bad-type', '501', '502', '500']) expect(keys(bodyOf(`wiz.bulk-single.${n}`)), n).toEqual(['error']);
  });

  it('/find-by-id: a page {queryType, nodes, total, page, pageSize, hasMore}, a single hit with total 1, 404 {error, id}, 400 {error}', () => {
    const shape = sorted(['queryType', 'nodes', 'total', 'page', 'pageSize', 'hasMore']);
    for (const n of ['wiz.find-by-id.paged', 'wiz.find-by-id.single']) expect(keys(bodyOf(n)), n).toEqual(shape);
    expect(bodyOf<{ hasMore: boolean; total: number }>('wiz.find-by-id.paged')).toMatchObject({ hasMore: true, total: 5 });
    expect(bodyOf<{ hasMore: boolean; total: number }>('wiz.find-by-id.single')).toMatchObject({ hasMore: false, total: 1 });
    expect(keys(bodyOf('wiz.find-by-id.404'))).toEqual(['error', 'id']);
    expect(keys(bodyOf('wiz.find-by-id.400'))).toEqual(['error']);
    expect([rec('wiz.find-by-id.404').status, rec('wiz.find-by-id.400').status]).toEqual([404, 400]);
  });

  it('/ignore-issue: {success, issueId}, {notSupported, queryType, message} (200), 400 for a bad UUID / type (malware), 502', () => {
    expect(keys(bodyOf('wiz.ignore.ok'))).toEqual(['issueId', 'success']);
    expect(keys(bodyOf('wiz.ignore.not-supported'))).toEqual(['message', 'notSupported', 'queryType']);
    expect(rec('wiz.ignore.not-supported').status).toBe(200);
    expect([rec('wiz.ignore.400-uuid').status, rec('wiz.ignore.400-type').status, rec('wiz.ignore.502').status]).toEqual([400, 400, 502]);
    expect(keys(bodyOf('wiz.ignore.400-uuid'))).toEqual(['error']);
    expect(keys(bodyOf('wiz.ignore.502'))).toEqual(['details', 'error']);
    expect((rec('wiz.ignore.400-type').request as { queryType: string }).queryType).toBe('malwareFindings'); // malware is rejected by the route (not ignorable)
  });
});

/** The vocabulary of the synthetic Wiz fixtures. A string that is none of these is a leak (or a new shape to review). */
const WIZ_ALLOWED: RegExp[] = [
  /^Example (finding|text|project|classifier|framework|category|malware|rule)( \d{3})?$/,
  /^example-[a-z0-9-]+$/, // resources, packages, provider ids, runtimes
  /^sub-\d{3}$/,
  /^ext-\d{3}$/,
  /^EX-\d{3}$/,
  /^a[0-9a-f]{3}b[0-9a-f]{3}-0000-4000-8000-0000c0de[0-9a-f]{4}$/, // synthetic ids (marked c0de)
  /^[A-Z][A-Z0-9_]*$/, // Wiz enums: CRITICAL, OPEN, FAIL, VIRTUAL_MACHINE ...
  /^(Azure|AWS|GCP)$/,
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/,
  /^CVE-2026-\d{4}$/,
  /^End of life: example-runtime$/,
  /^\d+(\.\d+)*$/,
  /^region-1$/,
  new RegExp(`^(?:${[...WIZ_TYPES, 'virtualMachine', 'bucket', 'pod', 'repositoryFile', 'payments'].join('|')})$`), // the queryType values, the nativeTypes, the pod namespace
  /^ExampleFamily$/,
  /^(?:192\.0\.2\.0\/24|0\.0\.0\.0\/0)$/,
  /^https:\/\/example\.invalid\/clusters\/example-cluster-001\/pod\/payments\/example-resource-\d{3}$/,
  /^src\/example\/key-\d{3}\.pem$/,
  /^src\/example\/package-\d{3}\.json$/, // a supply-chain package's file
  /^\/tmp\/example-\d{3}\.bin$/,
  /^[a-f]+\d?$/, // the md5 / sha256 stand-ins: letters and one digit
  /^(?:projects\/example-project-001\/serviceAccounts\/)?example-compute@developer\.gserviceaccount\.com$/,
  /^svc-001@example\.com$/,
  /^Wizi integration not configured$/,
  /^Internal error$/,
  /^Wizi? API error: \d{3}$/,
  /^Upstream Wiz API error$/,
  /^Invalid query type: nonsense$/,
  /^Subscription 'sub-\d{3}' not found in cloud accounts\. Results may be unfiltered\.$/,
  /^Finding not found$/,
  /^nothing-here$/,
  /^nonsense$/,
  /^$/, // an empty request field (no subscription)
  /^No finding ID provided$/,
  /^issueId must be a valid UUID$/,
  /^not-a-uuid$/,
  /^Unknown queryType: malwareFindings$/,
  /^Connection failed$/,
  /^EX-\d{3}$/,
];
const WIZ_HEBREW_SENTENCES = [/^יש להזין שם Subscription$/, /^Network Exposures אינם ניתנים להחרגה דרך API\. נהל מ-Wiz Portal\.$/];

function wizLeaks(f: Recorded): string[] {
  const out: string[] = [];
  for (const part of [f.body, f.request]) {
    walk(part, (k, v) => {
      if (typeof v !== 'string') return;
      if (WIZ_HEBREW_SENTENCES.some((re) => re.test(v))) return;
      if (!WIZ_ALLOWED.some((re) => re.test(v))) out.push(`${k}: ${v.length} chars`); // the guard never prints a (possibly real) value
    });
  }
  return out;
}

describe('leak guard (Phase 6): every string of every wiz.* fixture is synthetic vocabulary', () => {
  it('no string outside the allow-list (and the two whole server sentences)', () => {
    for (const n of wizNames()) expect(wizLeaks(rec(n)), n).toEqual([]);
  });

  it('the guard FAILS on real-looking Wiz values (it is not vacuous)', () => {
    const bad = (body: unknown): string[] => wizLeaks({ url: '/api/wizi/issues', status: 200, body } as Recorded);
    expect(bad({ name: 'Storage account allows public blob access' })).not.toEqual([]);
    expect(bad({ id: '3f6c1d9a-2b7e-4a58-9c41-d0e5a8b7c612' })).not.toEqual([]);
    expect(bad({ name: 'prod-payments-subscription' })).not.toEqual([]);
    expect(bad({ principal: 'svc-real@corp.example.org' })).not.toEqual([]);
    expect(bad({ principal: 'real-compute@developer.gserviceaccount.com' })).not.toEqual([]);
    expect(bad({ providerId: 'arn:aws:eks:us-east-1:123456789012:cluster/real/pod/ns/pod-1' })).not.toEqual([]);
    expect(bad({ name: 'Example finding 001', id: 'a003b001-0000-4000-8000-0000c0de0001', severity: 'HIGH' })).toEqual([]);
  });
});
