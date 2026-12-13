import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tierForScore } from '../kit/data';
import { AUDIT_ACTIONS, AUDIT_ACTION_LABELS, AUDIT_ENTITY_BY_ACTION, AUDIT_ENTITY_TYPES, ENTITY_TYPE_LABELS, LEGACY_AUDIT_ACTIONS, LEGACY_AUDIT_ENTITY_TYPES, isKnownAuditAction } from './auditVocabulary';
import { findingHints, isFindingSaveable, validateFindingRequired } from './findingRules';
import { MEMORY_AUDIT_ACTION_BY_SOURCE, MEMORY_KINDS, MEMORY_KIND_BY_SOURCE, MEMORY_SOURCES, MEMORY_SOURCE_BY_KIND, memoryEntryKey, memoryKind } from './memoryKinds';
import {
  PRIORITY_TIERS,
  PRIORITY_VALUES,
  SEVERITY_PRIORITY_MAP,
  daysForPriority,
  defaultPriorityForSeverity,
  dueDateFor,
  followSeverityChange,
  hasPriority,
  isKnownPriority,
  priorityCode,
  priorityLabel,
  priorityRank,
  withPriorityDefault,
} from './priority';
import { PIPELINE_DUE_SOON_DAYS, PRODUCT_LIMITS, PRODUCT_REQUIRED_FIELDS, SCAN_FREQUENCIES, SCAN_FREQUENCY_MONTHS, validateProductFields } from './productRules';
import { RISK_TIER_MAX, RISK_TIER_RANGES, RISK_TIER_THRESHOLDS, riskTierOf } from './riskTier';
import { APP_TIME_ZONE } from './tz';
import { VERSION_NOTES_MAX, draftExists, lastPublished, nextVersionAfter, planNextVersion, planScanDraft } from './versioning';

const backendFile = (...parts: string[]) => readFileSync(resolve(process.cwd(), '..', ...parts), 'utf-8');
/** The old UI is gone; its last sources are frozen as text under src/test/legacy-oracle (see the README there). */
const oracle = (name: string) => readFileSync(resolve(process.cwd(), 'src', 'test', 'legacy-oracle', name), 'utf-8');

describe('time zone', () => {
  it('is the fixed organisation zone, never the viewer zone', () => {
    expect(APP_TIME_ZONE).toBe('Asia/Jerusalem');
  });
});

describe('risk tier (one constant)', () => {
  it('has the legacy bands <=15 / <=35 / <=60 / above, as inclusive bounds and as kit thresholds', () => {
    expect(RISK_TIER_MAX).toEqual([15, 35, 60]);
    expect(RISK_TIER_THRESHOLDS).toEqual([16, 36, 61]);
    expect(RISK_TIER_RANGES).toEqual([
      [1, 0, 15],
      [2, 16, 35],
      [3, 36, 60],
      [4, 61, null],
    ]);
  });

  it('agrees with the legacy pipeline badge function on every score 0..100', () => {
    const legacy = (score: number) => (score <= 15 ? 1 : score <= 35 ? 2 : score <= 60 ? 3 : 4); // static/js/src/pipeline.js _getRiskTierClass
    for (let s = 0; s <= 100; s += 1) expect(riskTierOf(s), `score ${s}`).toBe(legacy(s));
  });

  it('the kit tierForScore default is the same constant (chips, gauge, charts cannot drift)', () => {
    for (let s = 0; s <= 100; s += 1) expect(tierForScore(s), `score ${s}`).toBe(riskTierOf(s));
  });

  it('the legacy pipeline source still has these bounds', () => {
    const source = oracle('pipeline.legacy.js.txt');
    for (const bound of RISK_TIER_MAX) expect(source).toContain(`score <= ${bound}`);
  });
});

describe('priority model', () => {
  it('stores the legacy Hebrew tiers, equal to the legacy select options and the severity map', () => {
    const html = oracle('index.legacy.html.txt');
    for (const v of PRIORITY_VALUES) expect(html, v).toContain(`<option value="${v}"`);
    expect(PRIORITY_TIERS.map((t) => t.value)).toEqual(['מיידי (0–7 ימים)', 'גבוהה (עד 30 ימים)', 'בינונית (30–60 ימים)', 'נמוכה (60–120 ימים)', 'למעקב']);
    const source = backendFile('static', 'js', 'src', 'priority-defaults.js');
    for (const v of Object.values(SEVERITY_PRIORITY_MAP)) expect(source).toContain(v);
  });

  it('display codes are 1:1 with the five tiers, and custom text displays as typed', () => {
    expect(PRIORITY_TIERS.map((t) => t.code)).toEqual(['P1', 'P2', 'P3', 'P4', 'FU']);
    expect(new Set(PRIORITY_TIERS.map((t) => t.code)).size).toBe(5);
    expect(priorityCode('גבוהה (עד 30 ימים)')).toBe('P2');
    expect(priorityCode('למעקב')).toBe('FU');
    expect(priorityCode('Before the audit')).toBe('Before the audit');
    expect(priorityCode('')).toBe('');
    expect(priorityLabel('למעקב', 'en')).toBe('Follow-up');
    expect(priorityLabel('למעקב', 'he')).toBe('למעקב');
    expect(priorityLabel('custom text', 'en')).toBe('custom text');
    expect(isKnownPriority('custom text')).toBe(false);
  });

  it('defaults by severity mirror priority-defaults.js: info has none', () => {
    expect(defaultPriorityForSeverity('critical')).toBe('מיידי (0–7 ימים)');
    expect(defaultPriorityForSeverity(' HIGH ')).toBe('גבוהה (עד 30 ימים)');
    expect(defaultPriorityForSeverity('medium')).toBe('בינונית (30–60 ימים)');
    expect(defaultPriorityForSeverity('low')).toBe('נמוכה (60–120 ימים)');
    expect(defaultPriorityForSeverity('info')).toBe('');
    expect(defaultPriorityForSeverity('whatever')).toBe('');
    expect(withPriorityDefault('', 'critical')).toBe('מיידי (0–7 ימים)');
    expect(withPriorityDefault('למעקב', 'critical')).toBe('למעקב'); // never overwrites
    expect(hasPriority('  ')).toBe(false);
  });

  it('a severity change moves the priority only while it is empty or still the old default', () => {
    expect(followSeverityChange('בינונית (30–60 ימים)', 'medium', 'critical')).toBe('מיידי (0–7 ימים)');
    expect(followSeverityChange('', 'medium', 'high')).toBe('גבוהה (עד 30 ימים)');
    expect(followSeverityChange('למעקב', 'medium', 'critical')).toBe('למעקב'); // chosen by hand
    expect(followSeverityChange('Before the audit', 'medium', 'critical')).toBe('Before the audit'); // custom text
    expect(followSeverityChange('נמוכה (60–120 ימים)', 'low', 'info')).toBe(''); // info has no default: the old default is cleared
  });

  it('ranks, days and due dates follow the legacy table (follow-up is 180 days)', () => {
    expect(PRIORITY_VALUES.map(priorityRank)).toEqual([0, 1, 2, 3, 4]);
    expect(priorityRank('custom')).toBe(5);
    expect(priorityRank('')).toBe(5);
    expect(PRIORITY_VALUES.map(daysForPriority)).toEqual([7, 30, 60, 120, 180]);
    expect(daysForPriority('custom')).toBeNull();
    expect(dueDateFor('2026-11-30', 'מיידי (0–7 ימים)')).toBe('2026-12-07');
    expect(dueDateFor('2026-11-30', 'בינונית (30–60 ימים)')).toBe('2027-01-29');
    expect(dueDateFor('2026-11-30', 'למעקב')).toBe('2027-05-29');
    expect(dueDateFor('2026-11-30', 'custom')).toBe('');
    expect(dueDateFor('', 'למעקב')).toBe('');
    expect(dueDateFor('30/11/2026', 'למעקב')).toBe(''); // ISO only; legacy DD/MM/YYYY is parsed by the screen
  });
});

describe('version and draft model', () => {
  it('rolls a minor version over at x.9 and bumps a major to (X+1).0', () => {
    expect(nextVersionAfter('2.1', 'minor')).toBe('2.2');
    expect(nextVersionAfter('2.8', 'minor')).toBe('2.9');
    expect(nextVersionAfter('2.9', 'minor')).toBe('3.0');
    expect(nextVersionAfter('2.9', 'major')).toBe('3.0');
    expect(nextVersionAfter('2.1', 'major')).toBe('3.0');
    expect(nextVersionAfter('bad', 'minor')).toBe('1.0');
  });

  it('a first save is 1.0; after a published version the next one is computed; with a draft only "update the draft" works', () => {
    expect(planNextVersion(null, 'major')).toEqual({ ok: true, version: '1.0', kind: 'major' });
    expect(planNextVersion(null, 'draft')).toEqual({ ok: false, reason: 'no_draft' });
    expect(planNextVersion({ version: '2.0', status: 'published' }, 'minor')).toEqual({ ok: true, version: '2.1', kind: 'minor' });
    expect(planNextVersion({ version: '2.9', status: 'published' }, 'minor')).toEqual({ ok: true, version: '3.0', kind: 'minor' });
    expect(planNextVersion({ version: '2.0', status: 'published' }, 'draft')).toEqual({ ok: false, reason: 'no_draft' });
    expect(planNextVersion({ version: '2.1', status: 'draft' }, 'major')).toEqual({ ok: false, reason: 'draft_exists' });
    expect(planNextVersion({ version: '2.1', status: 'draft' }, 'minor')).toEqual({ ok: false, reason: 'draft_exists' });
    expect(planNextVersion({ version: '2.1', status: 'draft' }, 'draft')).toEqual({ ok: true, version: '2.1', kind: 'draft' });
    expect(draftExists({ version: '2.1', status: 'draft' })).toBe(true);
    expect(draftExists({ version: '2.0', status: 'published' })).toBe(false);
    expect(draftExists(null)).toBe(false);
  });

  it('a scan always creates a MAJOR draft and is blocked while a draft is open', () => {
    expect(planScanDraft(null)).toEqual({ ok: true, version: '1.0', kind: 'major' });
    expect(planScanDraft({ version: '2.3', status: 'published' })).toEqual({ ok: true, version: '3.0', kind: 'major' });
    expect(planScanDraft({ version: '2.1', status: 'draft' })).toEqual({ ok: false, reason: 'draft_exists' });
  });

  it('mirrors the backend next-version rules (backend/routes/products.py _next_version)', () => {
    const source = backendFile('backend', 'routes', 'products.py');
    expect(source).toContain('if minor + 1 >= 10:');
    expect(source).toContain('return f"{major + 1}.0"');
    expect(backendFile('backend', 'routes', 'pipeline.py')).toContain('return f"{major + 1}.0", "major"');
  });

  it('the pipeline status comes from the last PUBLISHED version only', () => {
    const versions = [
      { version: '1.0', status: 'published' as const },
      { version: '1.1', status: 'published' as const },
      { version: '2.0', status: 'draft' as const },
    ];
    expect(lastPublished(versions)?.version).toBe('1.1');
    expect(lastPublished([{ version: '1.0', status: 'draft' as const }])).toBeNull();
    expect(lastPublished([])).toBeNull();
    expect(VERSION_NOTES_MAX).toBe(500);
  });
});

describe('product rules (backend _validate_product_fields)', () => {
  const ok = { name: 'payments', owner: '', ownerEmail: 'a@b.example', env: 'prod', subscriptionIds: ['sub-1'] };

  it('constants equal the backend validator', () => {
    const source = backendFile('backend', 'routes', 'products.py');
    expect(source).toContain('len(name) > 100');
    expect(source).toContain('len(owner) > 100');
    expect(source).toContain('len(email) > 254');
    expect(source).toContain('len(env) > 100');
    expect(source).toContain('len(subs) < 1 or len(subs) > 50');
    expect(source).toContain('len(item) > 100');
    expect(source).toContain('REQUIRED_FIELDS = ["name", "owner", "ownerEmail", "env", "subscriptionIds"]');
    expect(PRODUCT_LIMITS).toMatchObject({ nameMax: 100, ownerMax: 100, ownerEmailMax: 254, envMax: 100, subscriptionsMin: 1, subscriptionsMax: 50, subscriptionIdMax: 100 });
    expect([...PRODUCT_REQUIRED_FIELDS]).toEqual(['name', 'owner', 'ownerEmail', 'env', 'subscriptionIds']);
    expect([...SCAN_FREQUENCIES]).toEqual(['monthly', 'quarterly', 'annual']);
    expect(SCAN_FREQUENCY_MONTHS).toEqual({ monthly: 1, quarterly: 3, annual: 12 });
    expect(PIPELINE_DUE_SOON_DAYS).toBe(30);
  });

  it('owner is optional, e-mail is required, at least one subscription, caps apply', () => {
    expect(validateProductFields(ok)).toEqual({});
    expect(validateProductFields({ ...ok, name: '  ' }).name).toBe('nameRequired');
    expect(validateProductFields({ ...ok, name: 'x'.repeat(101) }).name).toBe('nameTooLong');
    expect(validateProductFields({ ...ok, owner: 'x'.repeat(101) }).owner).toBe('ownerTooLong');
    expect(validateProductFields({ ...ok, ownerEmail: '' }).ownerEmail).toBe('emailRequired');
    expect(validateProductFields({ ...ok, ownerEmail: 'nope' }).ownerEmail).toBe('emailInvalid');
    expect(validateProductFields({ ...ok, ownerEmail: `${'x'.repeat(251)}@b.c` }).ownerEmail).toBe('emailTooLong');
    expect(validateProductFields({ ...ok, env: 'x'.repeat(101) }).env).toBe('envTooLong');
    expect(validateProductFields({ ...ok, env: 'my custom env' })).toEqual({}); // free text, not an enum
    expect(validateProductFields({ ...ok, subscriptionIds: [] }).subscriptionIds).toBe('subscriptionsRequired');
    expect(validateProductFields({ ...ok, subscriptionIds: Array.from({ length: 51 }, (_, i) => `s${i}`) }).subscriptionIds).toBe('subscriptionsTooMany');
    expect(validateProductFields({ ...ok, subscriptionIds: Array.from({ length: 50 }, (_, i) => `s${i}`) })).toEqual({});
    expect(validateProductFields({ ...ok, subscriptionIds: ['x'.repeat(101)] }).subscriptionIds).toBe('subscriptionTooLong');
  });
});

describe('finding validation (legacy rules)', () => {
  it('only the id and the title are required', () => {
    expect(validateFindingRequired({ id: 'CSPM-001', title: 'x' })).toEqual({});
    expect(validateFindingRequired({ id: '', title: 'x' })).toEqual({ id: true });
    expect(validateFindingRequired({ id: 'CSPM-001', title: '   ' })).toEqual({ title: true });
    expect(validateFindingRequired({ id: ' ', title: '' })).toEqual({ id: true, title: true });
    expect(isFindingSaveable({ id: 'EAPM-9', title: 'Imported finding with nothing else' })).toBe(true);
  });

  it('the exception reason is a hint, never a blocker (and a temporary exception needs none)', () => {
    expect(findingHints({ isException: true, exceptionReason: '' })).toEqual({ exceptionReason: true });
    expect(findingHints({ isException: true, exceptionReason: 'because' })).toEqual({ exceptionReason: false });
    expect(findingHints({ isException: false, exceptionReason: '' })).toEqual({ exceptionReason: false });
    expect(isFindingSaveable({ id: 'CSPM-001', title: 'Title' })).toBe(true);
  });
});

describe('product memory model (backend mapping)', () => {
  it('maps the four backend sources to UI kinds', () => {
    expect(MEMORY_KIND_BY_SOURCE).toEqual({ excepted: 'exclude', acknowledged: 'acknowledge', deleted: 'dropped', temp_excepted: 'temporary' });
    expect(MEMORY_SOURCE_BY_KIND).toEqual({ exclude: 'excepted', acknowledge: 'acknowledged', dropped: 'deleted', temporary: 'temp_excepted' });
    for (const s of MEMORY_SOURCES) expect(MEMORY_SOURCE_BY_KIND[memoryKind(s)]).toBe(s);
    expect(MEMORY_KINDS).toHaveLength(4);
  });

  it('the sources equal the backend CHECK constraint and its audit actions', () => {
    const models = backendFile('backend', 'models.py');
    const match = /source IN \(([^)]*)\)/.exec(models);
    const backend = (match?.[1] ?? '').split(',').map((x) => x.replace(/['\s]/g, '')).filter(Boolean);
    expect([...MEMORY_SOURCES].sort()).toEqual([...backend].sort());
    const products = backendFile('backend', 'routes', 'products.py');
    for (const [source, action] of Object.entries(MEMORY_AUDIT_ACTION_BY_SOURCE)) expect(products).toContain(`"${source}": "${action}"`);
  });

  it('the entry key is subscription::title, lower-cased and stripped', () => {
    expect(memoryEntryKey(' Acme-Prod ', ' Bucket Is PUBLIC ')).toBe('acme-prod::bucket is public');
  });
});

describe('audit vocabulary', () => {
  it('is the 16 legacy actions (the legacy screen labels exactly these) plus the 7 user / template actions of BL-64 / BL-65, the password / sign-in events, the sessions-revoked event and the 5 security-audit events (login flood, sign-out, refused Google sign-in, Wiz proxy, Wiz ignore), with their entity types', () => {
    expect(LEGACY_AUDIT_ACTIONS).toHaveLength(16);
    expect(AUDIT_ACTIONS).toHaveLength(34);
    expect(LEGACY_AUDIT_ENTITY_TYPES).toHaveLength(6);
    const legacy = oracle('audit-log.legacy.js.txt');
    for (const a of LEGACY_AUDIT_ACTIONS) expect(legacy, a).toContain(`'${a}':`);
    const labels = [...legacy.matchAll(/^\s+'([a-z_.]+)': '/gm)].map((m) => m[1]);
    expect(labels.sort()).toEqual([...LEGACY_AUDIT_ACTIONS].sort());
    for (const a of AUDIT_ACTIONS) expect(AUDIT_ENTITY_TYPES).toContain(AUDIT_ENTITY_BY_ACTION[a]);
    for (const a of LEGACY_AUDIT_ACTIONS) {
      expect(AUDIT_ACTION_LABELS[a].he.length).toBeGreaterThan(0);
      expect(AUDIT_ACTION_LABELS[a].en.length).toBeGreaterThan(0);
    }
    for (const t of LEGACY_AUDIT_ENTITY_TYPES) expect(ENTITY_TYPE_LABELS[t].en.length).toBeGreaterThan(0);
    expect(isKnownAuditAction('version.publish')).toBe(true);
    expect(isKnownAuditAction('scan.start')).toBe(false); // an invented action: not part of the vocabulary
  });

  it('every record_event call in the backend uses a known action and entity type', () => {
    const files = ['admin.py', 'auth.py', 'pipeline.py', 'products.py', 'wiz.py'].map((f) => backendFile('backend', 'routes', f)).join('\n');
    const literal = [...files.matchAll(/record_event\(\s*["']([a-z_.]+)["'],\s*["']([a-z_]+)["']/g)].map((m) => [m[1], m[2]] as const);
    expect(literal.length).toBeGreaterThanOrEqual(8);
    for (const [action, entity] of literal) {
      expect(AUDIT_ACTIONS, action).toContain(action);
      expect(AUDIT_ENTITY_BY_ACTION[action as (typeof AUDIT_ACTIONS)[number]], action).toBe(entity);
    }
  });
});
