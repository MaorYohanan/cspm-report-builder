import { describe, expect, it } from 'vitest';
import { buildReportHtml } from './build';
import { escapeAttr, escapeHtml } from './escape';
import { allCases, loadCorpus } from './golden.fixtures';
import { severityEntry } from './helpers';
import { toReportInput } from './input';

/** Security audit M11 (unknown severity, cover image) and FE-2 (attribute escaping). Valid inputs stay byte-identical: the golden tests prove that. */
const PX = 'data:image/png;base64,iVBORw0KGgo=';
const input = (over: Record<string, unknown> = {}, findingOver: Record<string, unknown> = {}) => {
  const c = allCases()[0];
  if (!c) throw new Error('corpus is empty');
  const base = toReportInput(c.snapshot, { coverDefault: loadCorpus().defaultCoverDataUrl, sort: null });
  const first = base.findings[0]!;
  return { ...base, findings: [{ ...first, ...findingOver }, ...base.findings.slice(1)], ...over } as typeof base;
};
const EVIL = '"><img src=x onerror=alert(1)><script>alert(2)</script>';

describe('severity whitelist (M11)', () => {
  it('a malicious severity is escaped everywhere it is printed and styled as medium', () => {
    const html = buildReportHtml(input({}, { severity: EVIL }));
    expect(html).not.toContain(EVIL);
    expect(html).not.toContain('<img src=x onerror');
    expect(html).not.toContain('<script>alert(2)');
    expect(html).toContain(escapeHtml(EVIL));
    expect(html).toContain('severity-badge sev-medium');
  });
  it('inherited property names are not treated as severities', () => {
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const html = buildReportHtml(input({}, { severity: key }));
      expect(html).toContain(`>${key}</div>`); // the escaped raw value, not "function Object() { [native code] }"
      expect(html).not.toContain('native code');
      expect(html).not.toContain('class="severity-badge undefined');
      expect(severityEntry(key).class).toBe('sev-medium');
    }
  });
  it('the five valid severities keep their texts and classes', () => {
    expect(severityEntry('critical').class).toBe('sev-critical');
    expect(severityEntry('info').class).toBe('sev-info');
    for (const sev of ['critical', 'high', 'medium', 'low', 'info']) {
      expect(buildReportHtml(input({}, { severity: sev }))).toContain(`severity-badge sev-${sev}`);
    }
  });
});

describe('cover image (M11)', () => {
  it('a valid data URL is used', () => {
    const html = buildReportHtml(input({ coverImage: PX }));
    expect(html).toContain(`<img src="${PX}" alt="CSPM Report Cover"`);
  });
  it('an invalid cover (quote breakout, javascript:, http, svg without base64) renders no cover image', () => {
    for (const bad of [`${PX}" onerror="alert(1)`, 'javascript:alert(1)', 'http://127.0.0.1/x.png', 'data:image/svg+xml,<svg onload=alert(1)>', 'data:text/html;base64,PHNjcmlwdD4=']) {
      const html = buildReportHtml(input({ coverImage: bad }));
      expect(html).not.toContain('alt="CSPM Report Cover"');
      expect(html).not.toContain('onerror="alert(1)');
      expect(html).not.toContain(bad);
    }
  });
  it('toReportInput falls back to the default cover for an invalid custom cover', () => {
    const c = allCases()[0]!;
    const dflt = loadCorpus().defaultCoverDataUrl;
    const snap = { ...c.snapshot, meta: { ...(c.snapshot as { meta?: object }).meta, coverImage: 'javascript:alert(1)' } } as typeof c.snapshot;
    expect(toReportInput(snap, { coverDefault: dflt, sort: null }).coverImage).toBe(dflt);
    const ok = { ...c.snapshot, meta: { ...(c.snapshot as { meta?: object }).meta, coverImage: PX } } as typeof c.snapshot;
    expect(toReportInput(ok, { coverDefault: dflt, sort: null }).coverImage).toBe(PX);
  });
});

describe('escapeAttr (FE-2)', () => {
  it('escapes & < > " and the single quote', () => {
    expect(escapeAttr(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&#39;f');
    expect(escapeAttr(null)).toBe('');
    expect(escapeAttr(undefined)).toBe('');
    expect(escapeAttr(12)).toBe('12');
  });
  it('cannot be used to break out of either quote style', () => {
    const v = escapeAttr(`" onmouseover="x" '`);
    expect(v).not.toMatch(/["']/);
  });
  it('is the identity for what the builder puts in attributes (valid data URLs, anchor ids), so output bytes are unchanged', () => {
    expect(escapeAttr(PX)).toBe(PX);
    expect(escapeAttr('finding-CSPM-001_a-b')).toBe('finding-CSPM-001_a-b');
  });
  it('escapeHtml deliberately still leaves quotes alone (legacy byte contract)', () => {
    expect(escapeHtml(`"'`)).toBe(`"'`);
  });
});
