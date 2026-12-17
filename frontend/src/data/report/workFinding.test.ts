import { describe, expect, it } from 'vitest';
import { findingFromLegacy } from '../../lib/report/convert';
import type { DocFinding } from '../../lib/report/doc';
import { normalizeFinding } from '../../lib/report/normalize';
import { applyWork, docToWork, workToDoc } from './workFinding';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';
let seq = 0;
const doc = (raw: Record<string, unknown> = {}): DocFinding => findingFromLegacy(normalizeFinding({ id: 'CSPM-001', title: 'Synthetic title', severity: 'high', category: 'CSPM', ...raw }), () => `uid-${++seq}`);
const uid = () => `new-${++seq}`;

describe('docToWork (read)', () => {
  it('maps the legacy fields and keeps its source document', () => {
    const f = doc({ owner: 'Owner A', recs: ['Step'], policies: ['Policy: p'], technical: ['Entity: x', 'free line', 'Reference: [Docs](https://example.test/a)'], _resources: ['r1', 'r2'], _matchedLoosely: true, _wasTempActioned: true });
    const w = docToWork(f);
    expect(w).toMatchObject({ id: 'CSPM-001', owner: 'Owner A', recommendations: ['Step'], standards: ['Policy: p'], looseMatch: true, wasTempActioned: true, resourceCount: 2, state: 'normal', uid: f.uid });
    expect(w.doc).toBe(f);
    expect(w.technical).toEqual([{ label: 'Entity', value: 'x' }, { label: '', value: 'free line' }, { label: 'Reference', value: 'Docs', href: 'https://example.test/a' }]);
    expect(docToWork(f)).toBe(w);
  });

  it('severity is read case-insensitively; an unknown one shows as medium but is not lost', () => {
    expect(docToWork(doc({ severity: 'HIGH' })).severity).toBe('high');
    const odd = doc({ severity: 'Urgent', category: 'XYZ' });
    expect(docToWork(odd)).toMatchObject({ severity: 'medium', category: 'CSPM' });
    const patched = applyWork(odd, { ...docToWork(odd), owner: 'Owner B' });
    expect(patched).toMatchObject({ severity: 'Urgent', category: 'XYZ', owner: 'Owner B' });
  });

  it('evidence: only valid image data URLs are shown, named evidence-N.png, with their size', () => {
    const w = docToWork(doc({ evidence: ['https://example.test/x.png', IMG, 'data:text/html;base64,QUJD', IMG] }));
    expect(w.evidence.map((e) => [e.name, e.kind, e.url])).toEqual([['evidence-1.png', 'screenshot', IMG], ['evidence-2.png', 'screenshot', IMG]]);
    expect(w.evidence[0]?.sizeKb).toBe(1);
  });

  it('exception state follows the legacy shapes', () => {
    expect(docToWork(doc({ exception: { active: true, reason: 'r' } })).state).toBe('excluded');
    expect(docToWork(doc({ exception: { active: true, reason: 'r', kind: 'acknowledge' } })).state).toBe('acknowledged');
    expect(docToWork(doc({ exception: { active: true, reason: '', source: 'temp_excepted' } })).state).toBe('temporary');
    expect(docToWork(doc({ exception: { active: false, reason: 'old' } })).state).toBe('normal');
  });

  it('notes: an ISO time is localisable, a legacy time text is carried as written', () => {
    const w = docToWork(doc({ notes: [{ text: 'a', time: '2026-12-03T10:00:00.000Z' }, { text: 'b', time: '3.12.2026 10:00' }] }));
    expect(w.notesList.map((n) => [n.text, n.at, n.label])).toEqual([['a', '2026-12-03T10:00:00.000Z', '2026-12-03T10:00:00.000Z'], ['b', '', '3.12.2026 10:00']]);
  });
});

describe('applyWork (write): only what changed is converted back', () => {
  it('returns the same object when nothing the document stores changed', () => {
    const f = doc({ owner: 'Owner A' });
    const w = docToWork(f);
    expect(applyWork(f, w)).toBe(f);
    expect(applyWork(f, { ...w, updatedAt: '2026-12-03T00:00:00Z', history: [], notes: 'ignored' })).toBe(f);
  });

  it('writes edited text fields, lowercase severity and the free-text owner / priority', () => {
    const f = doc();
    const out = applyWork(f, { ...docToWork(f), title: 'New title', severity: 'low', owner: 'A brand new owner', priority: 'custom text', description: 'd', impact: 'i' });
    expect(out).toMatchObject({ title: 'New title', severity: 'low', owner: 'A brand new owner', priority: 'custom text', description: 'd', impact: 'i' });
    expect(out.uid).toBe(f.uid);
    expect(applyWork(out, { ...docToWork(out), priority: '' }).priority).toBe('');
  });

  it('recommendations and standards go to recs / policies', () => {
    const f = doc({ recs: ['a'], policies: ['p'] });
    const out = applyWork(f, { ...docToWork(f), recommendations: ['a', 'b'], standards: [] });
    expect(out.recs).toEqual(['a', 'b']);
    expect(out.policies).toEqual([]);
  });

  it('technical: untouched lines come back BYTE-EXACT, edited ones are re-formatted', () => {
    const raw = ['  Entity:   spaced   value  ', 'free   line', 'Reference: https://example.test/ref', 'Path: C:\\temp\\x'];
    const f = doc({ technical: raw });
    const w = docToWork(f);
    const edited = applyWork(f, { ...w, technical: [...w.technical.slice(0, 3), { label: 'Path', value: 'C:\\other' }] });
    expect(edited.technical).toEqual(['  Entity:   spaced   value  ', 'free   line', 'Reference: https://example.test/ref', 'Path: C:\\other']);
    const reordered = applyWork(f, { ...w, technical: [w.technical[3] as never, w.technical[0] as never] });
    expect(reordered.technical).toEqual(['Path: C:\\temp\\x', '  Entity:   spaced   value  ']);
  });

  it('technical: a Reference with a name becomes the named markdown form, a labelless row a bare line', () => {
    const f = doc({ technical: [] });
    const out = applyWork(f, { ...docToWork(f), technical: [{ label: '', value: 'just text' }, { label: 'Reference', value: 'Vendor docs', href: 'https://example.test/d' }] });
    expect(out.technical).toEqual(['just text', 'Reference: [Vendor docs](https://example.test/d)']);
  });

  it('evidence: a removed image leaves the others alone, a new one is appended, odd stored entries survive', () => {
    const f = doc({ evidence: ['not-an-image', IMG, `${IMG.slice(0, -4)}AAA=`] });
    const w = docToWork(f);
    expect(w.evidence).toHaveLength(2);
    const removed = applyWork(f, { ...w, evidence: [w.evidence[1] as never] });
    expect(removed.evidence).toEqual(['not-an-image', f.evidence[2]]);
    const added = applyWork(f, { ...w, evidence: [...w.evidence, { id: 'new-ev-1', kind: 'screenshot', name: 'x', caption: '', sizeKb: 1, url: IMG }] });
    expect(added.evidence).toEqual([...f.evidence, IMG]);
    const junk = applyWork(f, { ...w, evidence: [...w.evidence, { id: 'new-ev-2', kind: 'screenshot', name: 'x', caption: '', sizeKb: 1, url: 'javascript:alert(1)' }] });
    expect(junk.evidence).toEqual(f.evidence);
  });

  it('notes: kept notes keep every key, new notes are {text,time}, deleted ones go', () => {
    const f = doc({ notes: [{ text: 'a', time: '1.1.2026 10:00', by: 'someone' }, { text: 'b', time: '2.1.2026 11:00' }] });
    const w = docToWork(f);
    const out = applyWork(f, { ...w, notesList: [w.notesList[0] as never, { id: 'new-n-1', author: '', at: '', label: '3.1.2026 12:00', text: 'c' }] });
    expect(out.notes).toEqual([{ text: 'a', time: '1.1.2026 10:00', by: 'someone' }, { text: 'c', time: '3.1.2026 12:00' }]);
  });

  it('loose match and the temp reminder map to the _ fields (and clear them)', () => {
    const f = doc({ _matchedLoosely: true, _wasTempActioned: true, _tempActionReason: 'was temp' });
    const w = docToWork(f);
    const a = applyWork(f, { ...w, looseMatch: false });
    expect(a._matchedLoosely).toBeUndefined();
    expect(a._wasTempActioned).toBe(true);
    const b = applyWork(f, { ...w, wasTempActioned: false });
    expect(b._wasTempActioned).toBeUndefined();
    expect(b._tempActionReason).toBeUndefined();
    expect(b._matchedLoosely).toBe(true);
  });

  it('dismissing builds the legacy exception shapes and clears the loose / reminder markers', () => {
    const f = doc({ _matchedLoosely: true, _wasTempActioned: true, _tempActionReason: 'x', _ruleKey: 'k' });
    const w = docToWork(f);
    const ex = applyWork(f, { ...w, state: 'excluded', exception: { kind: 'exclude', reason: 'accepted', by: '', date: '' } });
    expect(ex.exception).toEqual({ active: true, reason: 'accepted' });
    expect(ex._matchedLoosely).toBeUndefined();
    expect(ex._wasTempActioned).toBeUndefined();
    expect(ex._ruleKey).toBe('k');
    const ack = applyWork(f, { ...w, state: 'acknowledged', exception: { kind: 'acknowledge', reason: 'seen', by: '', date: '' } });
    expect(ack.exception).toEqual({ active: true, reason: 'seen', kind: 'acknowledge' });
    const tmp = applyWork(f, { ...w, state: 'temporary', exception: { kind: 'temporary', reason: 'ignored', by: '', date: '' } });
    expect(tmp.exception).toEqual({ active: true, reason: '', source: 'temp_excepted' });
  });

  it('restoring gives {active:false, reason:""}; a reason edit keeps source / kind / extra keys', () => {
    const f = doc({ exception: { active: true, reason: 'r', kind: 'acknowledge', custom: 1 } });
    const w = docToWork(f);
    const { exception: _x, ...rest } = w;
    void _x;
    expect(applyWork(f, { ...rest, state: 'normal' }).exception).toEqual({ active: false, reason: '' });
    const reason = applyWork(f, { ...w, exception: { ...(w.exception as NonNullable<typeof w.exception>), reason: 'new reason' } });
    expect(reason.exception).toEqual({ active: true, reason: 'new reason', kind: 'acknowledge', extra: { custom: 1 } });
  });

  it('keeps unknown keys (extra) and every other field untouched', () => {
    const f = doc({ mystery: { a: 1 }, _sourceSubscription: 'sub-1', _pipelineScan: true });
    const out = applyWork(f, { ...docToWork(f), title: 'Changed' });
    expect(out.extra).toEqual({ mystery: { a: 1 } });
    expect(out._sourceSubscription).toBe('sub-1');
    expect(out._pipelineScan).toBe(true);
  });
});

describe('workToDoc', () => {
  it('a row without a document (a brand-new finding) becomes a complete finding with its own uid', () => {
    const row = { ...docToWork(doc()), id: 'EAPM-004', category: 'EAPM' as const, severity: 'low' as const, title: 'Fresh', owner: '', priority: '', doc: undefined, uid: undefined };
    const out = workToDoc(row, uid);
    expect(out).toMatchObject({ id: 'EAPM-004', category: 'EAPM', severity: 'low', title: 'Fresh', owner: '', priority: '', recs: [], technical: [], evidence: [], notes: [], exception: { active: false, reason: '' }, extra: {} });
    expect(out.uid).toMatch(/^new-/);
  });

  it('a default-valued new finding keeps the document defaults (medium / CSPM), not empty strings', () => {
    const row = { ...docToWork(doc()), id: 'CSPM-009', severity: 'medium' as const, category: 'CSPM' as const, doc: undefined, uid: undefined };
    expect(workToDoc(row, uid)).toMatchObject({ severity: 'medium', category: 'CSPM' });
  });

  it('a row copy still finds its document (spread keeps doc and uid)', () => {
    const f = doc();
    const out = workToDoc({ ...docToWork(f), owner: 'Owner Z' }, uid);
    expect(out.uid).toBe(f.uid);
    expect(out.owner).toBe('Owner Z');
  });
});

describe('eolRows (EOL appendix)', () => {
  const rows = [
    { kind: 'eol', component: 'Ubuntu', version: '18.04', target: '', eolDate: '2023-05-31', resources: ['vm-a'], note: '', severity: 'high' },
    { kind: 'package', component: 'lodash', version: '4.17.15', target: '', eolDate: '', resources: [], note: 'rule | package.json', severity: 'medium' },
  ];
  it('reads the hidden rows from the extra bag and writes an edited target back, leaving every other key alone', () => {
    const f = doc({ _eolRows: rows, _custom: 1 });
    const w = docToWork(f);
    expect(w.eolRows?.map((r) => r.component)).toEqual(['Ubuntu', 'lodash']);
    const next = applyWork(f, { ...w, eolRows: (w.eolRows ?? []).map((r, i) => (i === 0 ? { ...r, target: '20.04' } : r)) });
    expect((next.extra._eolRows as { target: string }[])[0]?.target).toBe('20.04');
    expect((next.extra._eolRows as { target: string }[])[1]?.target).toBe('');
    expect(next.extra._custom).toBe(1);
  });
  it('a finding without rows has none, and an untouched row changes nothing', () => {
    expect(docToWork(doc()).eolRows).toBeUndefined();
    const f = doc({ _eolRows: rows });
    const w = docToWork(f);
    expect(applyWork(f, { ...w, eolRows: [...(w.eolRows ?? [])] })).toBe(f);
  });
});
