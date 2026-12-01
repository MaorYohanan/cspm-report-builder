import { describe, expect, it } from 'vitest';
import { AUDIT_EVENTS, USERS, type UserRecord } from '../../../mocks';
import { CSV_HEADER, NO_FILTERS, activePreset, csvCell, filterEvents, isFiltered, presetRange, toCsv } from './audit';
import { CONFIRM_WORD, backupFileName, checkBackupFile, confirmMatches, restorePreview } from './backup';
import { ME_ID, emailProblem, guardUserChange, nameFromEmail } from './users';

describe('user guards', () => {
  it('never lets you change or delete yourself', () => {
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'viewer')).toBe('self');
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'delete')).toBe('self');
    expect(guardUserChange(USERS, ME_ID, ME_ID, 'admin')).toBe('ok'); // an unchanged role is not a change
  });

  it('protects the last admin', () => {
    const onlyAdmin: UserRecord[] = USERS.map((u) => (u.id === 'u-10' ? { ...u, role: 'editor' as const } : u));
    expect(guardUserChange(onlyAdmin, 'u-02', 'u-01', 'editor')).toBe('lastAdmin');
    expect(guardUserChange(onlyAdmin, 'u-02', 'u-01', 'delete')).toBe('lastAdmin');
    expect(guardUserChange(USERS, 'u-02', 'u-10', 'viewer')).toBe('ok'); // two admins: fine
  });

  it('validates new emails', () => {
    expect(emailProblem(USERS, '')).toBe('empty');
    expect(emailProblem(USERS, 'nope')).toBe('invalid');
    expect(emailProblem(USERS, '  DANA.COHEN@acme.example ')).toBe('duplicate');
    expect(emailProblem(USERS, 'new.person@acme.example')).toBeNull();
    expect(nameFromEmail('new.person@acme.example')).toBe('New Person');
  });
});

describe('audit filters and CSV', () => {
  it('starts unfiltered and filters by every dimension', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(filterEvents(AUDIT_EVENTS, NO_FILTERS)).toHaveLength(AUDIT_EVENTS.length);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, actor: 'שירה אלון' }).every((e) => e.actor === 'שירה אלון')).toBe(true);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, actions: ['product.publish', 'scan.start'] }).every((e) => ['product.publish', 'scan.start'].includes(e.action))).toBe(true);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, entity: 'user' }).every((e) => e.entity.type === 'user')).toBe(true);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, product: 'data-lake' }).every((e) => e.productId === 'data-lake')).toBe(true);
    const byIp = filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, ip: '10.20.9.3' });
    expect(byIp.length).toBeGreaterThan(0);
    expect(byIp.every((e) => e.ip === '10.20.9.3')).toBe(true);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, ip: '10.20.9' })).toHaveLength(0); // exact match only
  });

  it('applies date bounds and presets relative to the mock today', () => {
    const r = presetRange('7d');
    expect(r).toEqual({ from: '2026-11-24', to: '2026-11-30' });
    expect(activePreset(r)).toBe('7d');
    const week = filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, ...r });
    expect(week.length).toBeGreaterThan(0);
    expect(week.length).toBeLessThan(AUDIT_EVENTS.length);
    expect(filterEvents(AUDIT_EVENTS, { ...NO_FILTERS, from: '2026-12-01' })).toHaveLength(0);
  });

  it('exports CSV with a header, escaping and formula neutralisation', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    const lines = toCsv(AUDIT_EVENTS.slice(0, 3)).split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines).toHaveLength(4);
  });
});

describe('backup and restore logic', () => {
  it('names the download like the server does', () => {
    expect(backupFileName('2026-11-30T12:16:00+02:00')).toBe('cspm-backup-20261130-121600.zip');
  });

  it('accepts a good archive and rejects every unsafe one with its reason', () => {
    expect(checkBackupFile('cspm-backup-20261102-110000.zip', 46_000_000).ok).toBe(true);
    const reasons = (name: string, size = 1000) => {
      const c = checkBackupFile(name, size);
      return c.ok ? [] : c.reasons.map((r) => r.reason);
    };
    expect(reasons('notes.txt')).toContain('notZip');
    expect(reasons('cspm-backup-traversal.zip')).toContain('traversal');
    expect(reasons('cspm-backup-partial.zip')).toContain('missing');
    expect(reasons('cspm-backup-symlink.zip')).toContain('symlink');
    expect(reasons('cspm-backup-huge.zip')).toContain('size');
    expect(reasons('x.zip', 600 * 1024 * 1024)).toContain('size');
  });

  it('gates the confirmation on the exact word', () => {
    expect(CONFIRM_WORD).toBe('RESTORE');
    expect(confirmMatches('RESTORE')).toBe(true);
    expect(confirmMatches(' RESTORE ')).toBe(true);
    expect(confirmMatches('restore')).toBe(false);
    expect(confirmMatches('REST')).toBe(false);
    expect(confirmMatches('')).toBe(false);
  });

  it('previews row counts against the current database', () => {
    const rows = restorePreview({ 'users.json': 5, 'products.json': 8 }, [
      { file: 'users.json', count: 10 },
      { file: 'products.json', count: 8 },
    ]);
    expect(rows).toEqual([
      { file: 'users.json', inBackup: 5, current: 10, delta: -5 },
      { file: 'products.json', inBackup: 8, current: 8, delta: 0 },
    ]);
  });
});
