import { describe, expect, it } from 'vitest';
import { applyWork, docToWork, workToDoc } from '../../../data/report/workFinding';
import { findingFromLegacy } from '../../../lib/report/convert';
import { normalizeFinding } from '../../../lib/report/normalize';
import { PRIORITY_VALUES, SEVERITY_PRIORITY_MAP } from '../../../lib/priority';
import { buildFinding, emptyValues, technicalFromValues, validateForm, valuesFromFinding, withCategory, withSeverity, type FormValues } from './formModel';
import { recategorize, type WorkFinding } from './model';
import { parseTechnicalLine, serializeTechnical, technicalLineText } from './technicalLines';

/**
 * The form <-> legacy mapping, end to end: FormValues -> `buildFinding` -> WorkFinding -> `applyWork` -> the stored legacy finding
 * (and back through `valuesFromFinding`). Everything the legacy form wrote (findings.js 2376-2450) must come out the same.
 */
let seq = 0;
const stored = (raw: Record<string, unknown> = {}) => findingFromLegacy(normalizeFinding({ id: 'CSPM-001', title: 'Synthetic', severity: 'high', category: 'CSPM', ...raw }), () => `u${++seq}`);
const work = (raw: Record<string, unknown> = {}): WorkFinding => docToWork(stored(raw));
const save = (v: FormValues, base: WorkFinding | null) => workToDoc(buildFinding(v, base), () => `n${++seq}`);

describe('ids and categories', () => {
  const list = [{ id: 'CSPM-001' }, { id: 'CSPM-003' }, { id: 'EAPM-001' }] as WorkFinding[];

  it('a new finding gets the next free PREFIX-NNN of its category', () => {
    expect(emptyValues(list, 'CSPM').id).toBe('CSPM-004');
    expect(emptyValues(list, 'EAPM').id).toBe('EAPM-002');
    expect(emptyValues(list, 'VULN').id).toBe('VULN-001');
  });

  it('add mode: changing the category re-derives the id from the new prefix', () => {
    const v = emptyValues(list);
    expect(withCategory(v, 'EAPM', 'add', list, null).id).toBe('EAPM-002');
  });

  it('edit mode: a category change gives the finding a new id from the new prefix, putting it back restores the original', () => {
    const all = [work(), work({ id: 'EAPM-004', category: 'EAPM' })];
    const base = all[0] as WorkFinding;
    const v = valuesFromFinding(base);
    const moved = withCategory(v, 'EAPM', 'edit', all, base);
    expect(moved).toMatchObject({ category: 'EAPM', id: 'EAPM-005' });
    expect(withCategory(moved, 'CSPM', 'edit', all, base).id).toBe('CSPM-001');
    const out = save(moved, base);
    expect(out).toMatchObject({ id: 'EAPM-005', category: 'EAPM', uid: base.uid });
  });

  it('bulk recategorize rewrites the prefix and numbers from the next free slot, never colliding', () => {
    const all = [work(), work({ id: 'CSPM-002' }), work({ id: 'EAPM-001', category: 'EAPM' }), work({ id: 'EAPM-002', category: 'EAPM' })];
    const { list: next, idMap } = recategorize(all, new Set(['CSPM-001', 'CSPM-002']), 'EAPM');
    expect([...idMap]).toEqual([['CSPM-001', 'EAPM-003'], ['CSPM-002', 'EAPM-004']]);
    expect(next.map((f) => f.id)).toEqual(['EAPM-003', 'EAPM-004', 'EAPM-001', 'EAPM-002']);
    expect(new Set(next.map((f) => f.id)).size).toBe(4);
    const docs = next.map((f) => workToDoc(f, () => 'x'));
    expect(docs.map((d) => [d.id, d.category])).toEqual([['EAPM-003', 'EAPM'], ['EAPM-004', 'EAPM'], ['EAPM-001', 'EAPM'], ['EAPM-002', 'EAPM']]);
  });
});

describe('severity and priority', () => {
  it('severity is stored lower case and drives the default priority', () => {
    const v = emptyValues([], 'CSPM');
    const doc = save({ ...v, title: 'T', severity: 'critical', priority: SEVERITY_PRIORITY_MAP.critical }, null);
    expect(doc.severity).toBe('critical');
    expect(doc.priority).toBe(PRIORITY_VALUES[0]);
  });

  it('the priority follows a severity change only while empty or still the old default', () => {
    const v = { ...emptyValues([], 'CSPM'), severity: 'high' as const, priority: SEVERITY_PRIORITY_MAP.high };
    expect(withSeverity(v, 'low').priority).toBe(SEVERITY_PRIORITY_MAP.low);
    expect(withSeverity({ ...v, priority: 'free text' }, 'low').priority).toBe('free text');
    expect(withSeverity({ ...v, priority: '' }, 'low').priority).toBe(SEVERITY_PRIORITY_MAP.low);
    expect(withSeverity({ ...v, priority: '' }, 'info').priority).toBe('');
  });

  it('stores the Hebrew tier string, custom text, or empty', () => {
    const base = work();
    const v = valuesFromFinding(base);
    expect(save({ ...v, priority: PRIORITY_VALUES[4] as string }, base).priority).toBe('למעקב');
    expect(save({ ...v, priority: 'Before the audit' }, base).priority).toBe('Before the audit');
    expect(save({ ...v, priority: '' }, work({ priority: PRIORITY_VALUES[1] })).priority).toBe('');
  });
});

describe('owner is free text', () => {
  it('any typed name is stored trimmed, empty clears it', () => {
    const base = work({ owner: 'Owner A' });
    const v = valuesFromFinding(base);
    expect(save({ ...v, owner: '  A name nobody listed  ' }, base).owner).toBe('A name nobody listed');
    expect(save({ ...v, owner: '' }, base).owner).toBe('');
  });
});

describe('technical lines', () => {
  const cases: Array<[string, string, { label: string; value: string; href?: string }]> = [
    ['Entity: sa-deploy', 'Entity: sa-deploy', { label: 'Entity', value: 'sa-deploy' }],
    ['a free line without a label', 'a free line without a label', { label: '', value: 'a free line without a label' }],
    ['https://example.test/x', 'https://example.test/x', { label: '', value: 'https://example.test/x' }],
    ['Path: C:\\temp\\file', 'Path: C:\\temp\\file', { label: 'Path', value: 'C:\\temp\\file' }],
    ['Reference: https://example.test/ref', 'Reference: https://example.test/ref', { label: 'Reference', value: 'https://example.test/ref', href: 'https://example.test/ref' }],
    ['Reference: [Vendor docs](https://example.test/d)', 'Reference: [Vendor docs](https://example.test/d)', { label: 'Reference', value: 'Vendor docs', href: 'https://example.test/d' }],
    ['Reference: plain text', 'Reference: plain text', { label: 'Reference', value: 'plain text' }],
  ];
  it.each(cases)('%s parses and formats back', (raw, text, row) => {
    expect(parseTechnicalLine(raw)).toEqual(row);
    expect(technicalLineText(row)).toBe(text);
  });

  it('serialises with the Reference line(s) last and other lines in order, dropping empty rows', () => {
    expect(serializeTechnical([{ label: 'Reference', value: 'r' }, { label: 'A', value: '1' }, { label: '', value: '' }, { label: '', value: 'free' }])).toEqual(['A: 1', 'free', 'Reference: r']);
  });

  it('a form save that leaves the technical rows alone keeps every stored line byte-exact', () => {
    const raw = ['  Entity:   spaced   value  ', 'free   line', 'Path: C:\\temp', 'Reference: [Vendor docs](https://example.test/d)'];
    const base = work({ technical: raw });
    const out = save({ ...valuesFromFinding(base), title: 'Renamed' }, base);
    expect(out.technical).toEqual(raw);
    expect(out.title).toBe('Renamed');
  });

  it('editing the pinned Reference rewrites only that line', () => {
    const base = work({ technical: ['Entity: x', 'Reference: [Old](https://example.test/old)'] });
    const out = save({ ...valuesFromFinding(base), refName: 'New name', refUrl: 'https://example.test/new' }, base);
    expect(out.technical).toEqual(['Entity: x', 'Reference: [New name](https://example.test/new)']);
  });

  it('a new row, a labelless row and a removed row', () => {
    const base = work({ technical: ['A: 1', 'B: 2'] });
    const v = valuesFromFinding(base);
    const out = save({ ...v, technical: [{ key: 'k1', label: 'B', value: '2' }, { key: 'k2', label: '', value: 'note' }, { key: 'k3', label: 'C', value: '3' }] }, base);
    expect(out.technical).toEqual(['B: 2', 'note', 'C: 3']);
  });
});

describe('standards, recommendations, texts', () => {
  it('standards -> policies, recommendations split on newlines and literal \\n, texts trimmed', () => {
    const base = work();
    const v = { ...valuesFromFinding(base), standards: ['CIS 1.1', 'NIST AC-2'], recommendations: 'first step\r\nsecond step\\nthird step\n\n', description: '  d  ', impact: ' i ', title: '  New  ' };
    const out = save(v, base);
    expect(out).toMatchObject({ policies: ['CIS 1.1', 'NIST AC-2'], recs: ['first step', 'second step', 'third step'], description: 'd', impact: 'i', title: 'New' });
  });

  it('only id and title can block a save', () => {
    expect(validateForm({ ...emptyValues([]), title: '' })).toEqual({ title: 'scr.report-finding-edit.err.title' });
    expect(validateForm({ ...emptyValues([]), title: 'x' })).toEqual({});
  });
});

describe('exception section', () => {
  it('ticking exception writes the legacy shapes per kind', () => {
    const base = work();
    const v = valuesFromFinding(base);
    expect(save({ ...v, isException: true, exceptionKind: 'exclude', exceptionReason: ' because ' }, base).exception).toEqual({ active: true, reason: 'because' });
    expect(save({ ...v, isException: true, exceptionKind: 'acknowledge', exceptionReason: 'seen' }, base).exception).toEqual({ active: true, reason: 'seen', kind: 'acknowledge' });
    expect(save({ ...v, isException: true, exceptionKind: 'temporary', exceptionReason: '' }, base).exception).toEqual({ active: true, reason: '', source: 'temp_excepted' });
  });

  it('editing other fields of an acknowledged / temporary finding keeps its exception object exactly', () => {
    for (const exception of [{ active: true, reason: 'r', kind: 'acknowledge' }, { active: true, reason: '', source: 'temp_excepted' }, { active: true, reason: 'r', source: 'memory', custom: 1 }]) {
      const f = stored({ exception });
      const base = docToWork(f);
      const out = workToDoc(buildFinding({ ...valuesFromFinding(base), title: 'Renamed' }, base), () => 'x');
      expect(out.exception).toEqual(f.exception);
    }
  });

  it('unticking restores it and clears a loose match; the temp reminder survives while not dismissed', () => {
    const base = work({ exception: { active: true, reason: 'r' }, _matchedLoosely: true, _wasTempActioned: true });
    const out = save({ ...valuesFromFinding(base), isException: false }, base);
    expect(out.exception).toEqual({ active: false, reason: '' });
    expect(out._matchedLoosely).toBeUndefined();
    const plain = work({ _wasTempActioned: true, _tempActionReason: 'was temp' });
    const kept = save({ ...valuesFromFinding(plain), title: 'Other' }, plain);
    expect(kept._wasTempActioned).toBe(true);
    expect(kept._tempActionReason).toBe('was temp');
  });
});

describe('whole-form round trip keeps everything the form has no field for', () => {
  it('_ fields, notes, evidence and unknown keys survive an edit', () => {
    const IMG = 'data:image/png;base64,iVBORw0KGgo=';
    const f = stored({ _ruleKey: 'k', _sourceSubscriptions: ['s1', 's2'], _pipelineScan: true, _resources: ['r1'], notes: [{ text: 'n', time: 't' }], evidence: [IMG], mystery: { a: 1 } });
    const base = docToWork(f);
    const out = workToDoc(buildFinding({ ...valuesFromFinding(base), title: 'Edited', owner: 'Owner A' }, base), () => 'x');
    expect(out).toMatchObject({ uid: f.uid, _ruleKey: 'k', _sourceSubscriptions: ['s1', 's2'], _pipelineScan: true, _resources: ['r1'], notes: f.notes, evidence: [IMG], extra: { mystery: { a: 1 } }, title: 'Edited', owner: 'Owner A' });
  });

  it('an untouched form save changes nothing the document stores', () => {
    const f = stored({ owner: 'Owner A', technical: ['Entity: x'], recs: ['a'], priority: PRIORITY_VALUES[2] });
    const base = docToWork(f);
    expect(applyWork(f, buildFinding(valuesFromFinding(base), base))).toBe(f);
  });
});

describe('Reference href safety (security audit FE-3)', () => {
  const row = (refName: string, refUrl: string) => technicalFromValues({ technical: [], refName, refUrl }).find((l) => l.label === 'Reference');
  it('an http(s) URL is stored as the link target', () => {
    expect(row('Docs', ' https://example.com/a ')).toEqual({ label: 'Reference', value: 'Docs', href: 'https://example.com/a' });
  });
  it('javascript: / data: / file: / relative URLs are never stored as an href (the text stays)', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,AAAA', 'file:///etc/passwd', '/relative']) {
      const r = row('Docs', bad);
      expect(r, bad).toEqual({ label: 'Reference', value: 'Docs' });
      expect(row('', bad)?.value).toBe(bad);
      expect(row('', bad)).not.toHaveProperty('href');
    }
  });
});
