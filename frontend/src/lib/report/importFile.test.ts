import { describe, expect, it } from 'vitest';
import { checkReport, fillPriorityDefaults, importFailureOf, parseReportFile } from './importFile';

const meta = { client: 'Synthetic Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' };
const finding = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'high', category: 'CSPM', ...over });
const file = (over: Record<string, unknown> = {}) => JSON.stringify({ version: 1, meta, findings: [finding('F-1')], ...over });

describe('parseReportFile: the legacy alerts as reasons', () => {
  it('text that is not JSON -> unreadable', () => {
    expect(parseReportFile('{nope')).toEqual({ ok: false, reason: 'unreadable' });
    expect(parseReportFile('')).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('JSON that is not an object -> invalid', () => {
    expect(parseReportFile('[1,2]')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseReportFile('"text"')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseReportFile('null')).toEqual({ ok: false, reason: 'invalid' });
  });

  it('an object without meta or without a findings list -> not-report ("not a report file")', () => {
    expect(parseReportFile(JSON.stringify({ findings: [] }))).toEqual({ ok: false, reason: 'not-report' });
    expect(parseReportFile(JSON.stringify({ meta, findings: 'x' }))).toEqual({ ok: false, reason: 'not-report' });
    expect(parseReportFile(JSON.stringify({ something: 'else' }))).toEqual({ ok: false, reason: 'not-report' });
  });

  it('a numeric version above ours -> future-version', () => {
    expect(parseReportFile(file({ version: 99 }))).toEqual({ ok: false, reason: 'future-version' });
  });

  it('a good file is accepted and normalised', () => {
    const r = parseReportFile(file());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized.snapshot.findings.map((f) => f.id)).toEqual(['F-1']);
  });
});

describe('BL-39 priority defaults on a FILE import only', () => {
  it('fills an empty priority from the severity and keeps a set or custom one', () => {
    const r = parseReportFile(JSON.stringify({ meta, findings: [finding('A', { severity: 'critical' }), finding('B', { severity: 'low', priority: 'Custom plan' }), finding('C', { severity: 'info' }), finding('D', { severity: 'high', priority: '   ' })] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byId = Object.fromEntries(r.normalized.snapshot.findings.map((f) => [f.id, f.priority]));
    expect(byId.A).not.toBe('');
    expect(byId.B).toBe('Custom plan');
    expect(byId.C).toBe('');
    expect(byId.D).not.toBe('');
  });

  it('does not touch its input, and checkReport (a version or a saved state) never fills priorities', () => {
    const original = [finding('A', { severity: 'critical' })];
    const filled = fillPriorityDefaults(original) as Array<{ priority?: string }>;
    expect(filled[0]?.priority).toBeTruthy();
    expect(original[0]).not.toHaveProperty('priority');
    const checked = checkReport({ meta, findings: [finding('A', { severity: 'critical' })] }, 'version');
    expect(checked.ok && checked.normalized.snapshot.findings[0]?.priority).toBe('');
  });
});

describe('failure mapping', () => {
  it('maps every normalise failure', () => {
    expect(importFailureOf('not-object')).toBe('invalid');
    expect(importFailureOf('no-meta')).toBe('not-report');
    expect(importFailureOf('no-findings')).toBe('not-report');
    expect(importFailureOf('future-version')).toBe('future-version');
  });
});
