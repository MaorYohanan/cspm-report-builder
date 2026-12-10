import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, AUDIT_ACTION_LABELS, ENTITY_TYPE_LABELS, LEGACY_AUDIT_ACTIONS, LEGACY_AUDIT_ENTITY_TYPES } from '../../../lib/auditVocabulary';
import { messages } from '../../../i18n';
import { AUDIT_EVENTS, USERS, type AuditEvent, type UserRecord } from '../../../mocks';
import { RESTORE_LIMITS } from '../../../mocks/ext-governance-admin';
import { CSV_HEADER, NO_FILTERS, activePreset, collectAllPages, csvCell, detailsView, hasFindingDeleteCaveat, hasRangeError, isFiltered, isKnownEntityType, matchesFilters, presetRange, queryAudit, toCsv } from './audit';
import { BACKUP_EXCLUDED, CONFIRM_WORD, backupFileName, confirmMatches, lastBackupEvent, restoreOutcome, serverVerdict } from './backup';
import { validateTemplate, EMPTY_TEMPLATE } from './templates';
import { ME_ID, emailProblem, guardUserChange } from './users';

describe('user guards', () => {
  it('never lets you change or delete yourself', () => {
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'viewer')).toBe('self');
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'delete')).toBe('self');
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'admin')).toBe('ok'); // an unchanged role is not a change
  });

  it('refuses to demote or delete the LAST admin (the server answers 400 last_admin), and only then', () => {
    const admins = USERS.filter((u) => u.role === 'admin');
    expect(admins.length).toBeGreaterThan(1);
    expect(guardUserChange(USERS, 'u-02', admins[0]!.id, 'editor')).toBe('ok'); // another admin remains
    const onlyAdmin: UserRecord[] = USERS.map((u) => (u.role === 'admin' && u.id !== 'u-01' ? { ...u, role: 'editor' as const } : u));
    expect(onlyAdmin.filter((u) => u.role === 'admin')).toHaveLength(1);
    expect(guardUserChange(onlyAdmin, 'u-02', 'u-01', 'editor')).toBe('lastAdmin');
    expect(guardUserChange(onlyAdmin, 'u-02', 'u-01', 'delete')).toBe('lastAdmin');
    expect(guardUserChange(onlyAdmin, null, 'u-01', 'viewer')).toBe('lastAdmin'); // OAuth off: nobody is "you"
    expect(guardUserChange(onlyAdmin, 'u-02', 'u-01', 'admin')).toBe('ok'); // keeping the role is not a demotion
    expect(guardUserChange(onlyAdmin, 'u-01', 'u-01', 'editor')).toBe('self'); // the self rule wins when it is you
    const viewer = onlyAdmin.find((u) => u.role === 'viewer')!;
    expect(guardUserChange(onlyAdmin, 'u-01', viewer.id, 'delete')).toBe('ok'); // a non-admin is never the last admin
  });

  it('validates new emails', () => {
    expect(emailProblem(USERS, '')).toBe('empty');
    expect(emailProblem(USERS, 'nope')).toBe('invalid');
    expect(emailProblem(USERS, '  DANA.COHEN@acme.example ')).toBe('duplicate');
    expect(emailProblem(USERS, 'new.person@acme.example')).toBeNull();
  });
});

describe('templates', () => {
  it('the name must be unique by exact match (the server does not fold case) and the lengths are bounded', () => {
    const base = { ...EMPTY_TEMPLATE, name: 'Name A', title: 'T' };
    const all = [{ ...base, id: 'x', createdAt: '2026-01-01' }];
    expect(validateTemplate({ ...base, name: ' Name A ' }, all, null).name).toBe('duplicate');
    expect(validateTemplate({ ...base, name: 'name a' }, all, null).name).toBeNull();
    expect(validateTemplate({ ...base, name: 'Name A' }, all, 'x').name).toBeNull(); // the template being edited
    expect(validateTemplate({ ...base, name: 'n'.repeat(201) }, all, null).name).toBe('tooLong');
    expect(validateTemplate({ ...base, title: '' }, all, null).title).toBe('empty');
  });
});

describe('audit vocabulary', () => {
  it('labels every one of the 28 real actions and 7 entity types in both languages (no raw ids on real data); the legacy ones match the legacy labels', () => {
    expect(AUDIT_ACTIONS).toHaveLength(28);
    expect(AUDIT_ENTITY_TYPES).toHaveLength(7);
    for (const lang of ['he', 'en'] as const) {
      for (const a of AUDIT_ACTIONS) {
        const text = messages[lang][`scr.admin-audit.action.${a}` as keyof (typeof messages)['he']];
        expect(text, `${lang} ${a}`).toBeTruthy();
      }
      for (const e of AUDIT_ENTITY_TYPES) {
        const text = messages[lang][`scr.admin-audit.entity.${e}` as keyof (typeof messages)['he']];
        expect(text, `${lang} ${e}`).toBeTruthy();
      }
      for (const a of LEGACY_AUDIT_ACTIONS) expect(messages[lang][`scr.admin-audit.action.${a}` as keyof (typeof messages)['he']], `${lang} ${a}`).toBe(AUDIT_ACTION_LABELS[a][lang]);
      for (const e of LEGACY_AUDIT_ENTITY_TYPES) expect(messages[lang][`scr.admin-audit.entity.${e}` as keyof (typeof messages)['he']], `${lang} ${e}`).toBe(ENTITY_TYPE_LABELS[e][lang]);
    }
  });

  it('an entity type the UI does not know renders raw instead of undefined', () => {
    expect(isKnownEntityType('finding')).toBe(true);
    expect(isKnownEntityType('template')).toBe(true);
    expect(isKnownEntityType('scan')).toBe(false);
  });

  it('events that the backend never writes (logins) are not in the help text; user and template changes are', () => {
    for (const lang of ['he', 'en'] as const) {
      const hint = messages[lang]['scr.admin-audit.empty.hint'];
      expect(hint).not.toMatch(/login|sign-in|כניסה/i);
    }
    expect(messages.en['scr.admin-audit.empty.hint']).toMatch(/users added, deleted/);
    expect(messages.en['scr.admin-audit.empty.hint']).toMatch(/template/);
  });
});

describe('audit filters (the API: exact match, one action, UTC days, server paging)', () => {
  const at = (n: number): AuditEvent => AUDIT_EVENTS[n] as AuditEvent;

  it('starts unfiltered and filters by every dimension with EXACT, trimmed values', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(AUDIT_EVENTS.every((e) => matchesFilters(e, NO_FILTERS))).toBe(true);
    const dana = 'dana.cohen@acme.example';
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, actor: ` ${dana} ` }, 1, 100).items.every((e) => e.actor === dana)).toBe(true);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, actor: 'dana' }, 1, 100).total).toBe(0); // no partial match
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, action: 'version.publish' }, 1, 100).items.every((e) => e.action === 'version.publish')).toBe(true);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, action: 'version' }, 1, 100).total).toBe(0);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, entityType: 'user' }, 1, 100).items.every((e) => e.entity.type === 'user')).toBe(true);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, productId: 'data-lake' }, 1, 100).items.every((e) => e.productId === 'data-lake')).toBe(true);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, ip: '10.20.4.17' }, 1, 100).total).toBeGreaterThan(0);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, ip: '10.20.4' }, 1, 100).total).toBe(0);
  });

  it('has the legacy entity_id filter (exact)', () => {
    const withId = AUDIT_EVENTS.find((e) => e.entity.id !== null) as AuditEvent;
    const res = queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, entityId: withId.entity.id as string }, 1, 100);
    expect(res.total).toBeGreaterThan(0);
    expect(res.items.every((e) => e.entity.id === withId.entity.id)).toBe(true);
    expect(queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, entityId: (withId.entity.id as string).slice(0, 3) }, 1, 100).total).toBe(0);
  });

  it('validates from > to (legacy message) and buckets days in UTC', () => {
    expect(hasRangeError({ from: '2026-11-10', to: '2026-11-01' })).toBe(true);
    expect(hasRangeError({ from: '2026-11-01', to: '2026-11-01' })).toBe(false);
    expect(hasRangeError({ from: null, to: '2026-11-01' })).toBe(false);
    // 2026-11-30T10:02:11Z is the 30th in UTC, whatever the display zone is
    expect(matchesFilters(at(0), { ...NO_FILTERS, from: '2026-11-30', to: '2026-11-30' })).toBe(true);
    expect(matchesFilters(at(0), { ...NO_FILTERS, to: '2026-11-29' })).toBe(false);
  });

  it('applies presets relative to the mock today', () => {
    const r = presetRange('7d');
    expect(r).toEqual({ from: '2026-11-24', to: '2026-11-30' });
    expect(activePreset(r)).toBe('7d');
    const week = queryAudit(AUDIT_EVENTS, { ...NO_FILTERS, ...r }, 1, 100).total;
    expect(week).toBeGreaterThan(0);
    expect(week).toBeLessThan(AUDIT_EVENTS.length);
  });

  it('pages like the server: newest first, size clamped to 1..100', () => {
    const p1 = queryAudit(AUDIT_EVENTS, NO_FILTERS, 1, 25);
    expect(p1.items).toHaveLength(25);
    expect(p1.total).toBe(AUDIT_EVENTS.length);
    expect(p1.items[0]?.id).toBe(at(0).id);
    expect(queryAudit(AUDIT_EVENTS, NO_FILTERS, 1, 5000).pageSize).toBe(100);
    expect(queryAudit(AUDIT_EVENTS, NO_FILTERS, 1, 0).pageSize).toBe(1);
    expect(queryAudit(AUDIT_EVENTS, NO_FILTERS, 0, 25).page).toBe(1);
    const page2 = queryAudit(AUDIT_EVENTS, NO_FILTERS, 2, 25);
    expect(page2.items[0]?.id).not.toBe(p1.items[0]?.id);
    expect(new Set([...p1.items, ...page2.items].map((e) => e.id)).size).toBe(Math.min(50, AUDIT_EVENTS.length));
  });

  it('the CSV of the filtered set is gathered page by page, 100 rows per request', () => {
    const many: AuditEvent[] = Array.from({ length: 250 }, (_, i) => ({ ...at(0), id: `bulk-${String(i).padStart(4, '0')}`, at: `2026-11-30T10:${String(i % 60).padStart(2, '0')}:00Z` }));
    const { rows, requests } = collectAllPages(many, NO_FILTERS);
    expect(rows).toHaveLength(250);
    expect(requests).toBe(3);
    expect(collectAllPages(AUDIT_EVENTS, { ...NO_FILTERS, ip: 'nope' }).rows).toHaveLength(0);
  });

  it('shows details as JSON, plain text or nothing, and the finding.delete caveat only for that action', () => {
    expect(detailsView(null)).toEqual({ kind: 'none', text: '' });
    expect(detailsView('plain note')).toEqual({ kind: 'text', text: 'plain note' });
    expect(detailsView({ a: 1 }).kind).toBe('json');
    expect(detailsView({ a: 1 }).text).toContain('\n  "a": 1');
    expect(hasFindingDeleteCaveat('finding.delete')).toBe(true);
    expect(hasFindingDeleteCaveat('exception.remove')).toBe(false);
  });

  it('exports CSV with a header, escaping, formula neutralisation and the raw details text', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    const lines = toCsv(AUDIT_EVENTS.slice(0, 3)).split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines).toHaveLength(4);
    expect(toCsv([{ ...at(0), details: null, ip: null, userAgent: null }]).split('\r\n')[1]).toMatch(/,,,$/); // null source ip, user agent and details are empty cells
  });
});

describe('backup and restore logic', () => {
  it('names the download like the server: UTC, with dashes in the date', () => {
    expect(backupFileName('2026-11-30T10:16:00Z')).toBe('cspm-backup-2026-11-30-101600.zip');
    expect(backupFileName('2026-11-30T12:16:00+02:00')).toBe('cspm-backup-2026-11-30-101600.zip');
  });

  it('derives "last backup" from the audit log (system.backup) or has none', () => {
    const last = lastBackupEvent(AUDIT_EVENTS);
    expect(last?.action).toBe('system.backup');
    expect(last?.entity.id).toMatch(/^cspm-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
    expect(lastBackupEvent([])).toBeNull();
  });

  it('uses the 50 MB upload cap (compressed), not the 500 MB extracted cap, as the file limit', () => {
    expect(RESTORE_LIMITS.maxUploadBytes).toBe(50 * 1024 * 1024);
  });

  it('classifies a failed restore by what the API can say: rejected / refused (nothing changed), failed / unknown (not known), partial (data restored)', () => {
    expect(restoreOutcome({ kind: 'validation', code: 'restore_invalid' })).toBe('rejected');
    expect(restoreOutcome({ kind: 'server', code: 'restore_failed' })).toBe('failed');
    expect(restoreOutcome({ kind: 'server', code: 'restore_partial' })).toBe('partial');
    for (const kind of ['tooLarge', 'forbidden', 'unauthorized', 'rateLimit']) expect(restoreOutcome({ kind })).toBe('refused');
    expect(restoreOutcome({ kind: 'network' })).toBe('unknown');
    expect(restoreOutcome(new Error('x'))).toBe('unknown');
    expect(restoreOutcome(null)).toBe('unknown');
  });

  it('the server verdict (mock) accepts a good archive and rejects every unsafe one with its reason', () => {
    expect(serverVerdict('cspm-backup-2026-11-02-090000.zip')).toEqual({ ok: true, willFail: false });
    expect(serverVerdict('x-fails.zip')).toEqual({ ok: true, willFail: true });
    const reasons = (name: string) => {
      const v = serverVerdict(name);
      return v.ok ? [] : v.reasons.map((r) => r.reason);
    };
    expect(reasons('cspm-backup-traversal.zip')).toContain('traversal');
    expect(reasons('cspm-backup-partial.zip')).toContain('missing');
    expect(reasons('cspm-backup-symlink.zip')).toContain('symlink');
    expect(reasons('cspm-backup-huge.zip')).toContain('size');
  });

  it('lists what a backup does NOT contain: state files, output files and the audit table', () => {
    expect(BACKUP_EXCLUDED).toEqual(['states', 'outputs', 'audit']);
    for (const lang of ['he', 'en'] as const) for (const k of BACKUP_EXCLUDED) expect(messages[lang][`scr.admin-backup.excluded.${k}` as keyof (typeof messages)['he']].length).toBeGreaterThan(5);
  });

  it('gates the confirmation on the exact word', () => {
    expect(CONFIRM_WORD).toBe('RESTORE');
    expect(confirmMatches('RESTORE')).toBe(true);
    expect(confirmMatches(' RESTORE ')).toBe(true);
    expect(confirmMatches('restore')).toBe(false);
    expect(confirmMatches('REST')).toBe(false);
    expect(confirmMatches('')).toBe(false);
  });
});
