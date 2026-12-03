import { describe, expect, it } from 'vitest';
import { docToWork } from '../../../data/report/workFinding';
import { findingFromLegacy } from '../../../lib/report/convert';
import { normalizeFinding } from '../../../lib/report/normalize';
import { draftHasContent, draftToValues, valuesToDraft } from './formDraft';
import { emptyValues, newRow, valuesFromFinding } from './formModel';
import type { WorkFinding } from './model';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';
let seq = 0;
const work = (id: string, raw: Record<string, unknown> = {}): WorkFinding => docToWork(findingFromLegacy(normalizeFinding({ id, title: `Synthetic ${id}`, severity: 'high', category: id.split('-')[0], ...raw }), () => `u${++seq}`));

describe('valuesToDraft (the legacy formDraft shape)', () => {
  it('writes text fields, one-per-line textareas and the priority select / custom pair', () => {
    const v = { ...emptyValues([], 'EAPM'), title: 'Draft title', severity: 'low' as const, owner: 'Somebody', description: 'd', impact: 'i', recommendations: 'a\nb', standards: ['CIS 1', 'NIST 2'], technical: [newRow('Entity', 'x'), newRow('', 'free')], refName: 'Docs', refUrl: 'https://example.test/d' };
    const d = valuesToDraft({ ...v, priority: 'Before the audit' }, null);
    expect(d).toMatchObject({ editingIndex: null, id: 'EAPM-001', title: 'Draft title', severity: 'low', category: 'EAPM', owner: 'Somebody', description: 'd', impact: 'i', recs: 'a\nb', policies: 'CIS 1\nNIST 2', prioritySelect: 'custom', priorityCustom: 'Before the audit' });
    expect(d.technical).toBe('Entity: x\nfree\nReference: [Docs](https://example.test/d)');
    expect(valuesToDraft({ ...v, priority: 'למעקב' }, 3)).toMatchObject({ editingIndex: 3, prioritySelect: 'למעקב', priorityCustom: '' });
    expect(valuesToDraft({ ...v, priority: '' }, null)).toMatchObject({ prioritySelect: '', priorityCustom: '' });
  });

  it('keeps only valid image data URLs of the evidence already on the form', () => {
    const v = { ...emptyValues([]), evidence: [{ id: 'a', kind: 'screenshot' as const, name: 'a', caption: '', sizeKb: 1, url: IMG }, { id: 'b', kind: 'screenshot' as const, name: 'b', caption: '', sizeKb: 1, url: 'blob:nope' }] };
    expect(valuesToDraft(v, null).evidence).toEqual([IMG]);
  });
});

describe('draftToValues (restore)', () => {
  const list = [work('CSPM-001'), work('CSPM-002', { owner: 'Owner A' })];

  it('an add draft reopens as a new finding with every field back', () => {
    const v = { ...emptyValues(list, 'EAPM'), title: 'Half typed', owner: 'New Person', recommendations: 'one\ntwo', standards: ['S1'], technical: [newRow('A', '1')], refName: 'Docs', refUrl: 'https://example.test/d', priority: 'Custom', isException: true, exceptionKind: 'acknowledge' as const, exceptionReason: 'seen' };
    const r = draftToValues(valuesToDraft(v, null), list);
    expect(r.mode).toBe('add');
    expect(r.findingId).toBeUndefined();
    expect(r.values).toMatchObject({ category: 'EAPM', id: 'EAPM-001', title: 'Half typed', owner: 'New Person', recommendations: 'one\ntwo', standards: ['S1'], refName: 'Docs', refUrl: 'https://example.test/d', priority: 'Custom', isException: true, exceptionKind: 'acknowledge', exceptionReason: 'seen' });
    expect(r.values.technical.map((x) => [x.label, x.value])).toEqual([['A', '1']]);
  });

  it('an edit draft reopens on the finding at that position, with the draft text over its fields', () => {
    const target = list[1] as WorkFinding;
    const v = { ...valuesFromFinding(target), title: 'Edited but not saved' };
    const r = draftToValues(valuesToDraft(v, 1), list);
    expect(r).toMatchObject({ mode: 'edit', findingId: 'CSPM-002' });
    expect(r.values).toMatchObject({ id: 'CSPM-002', title: 'Edited but not saved', owner: 'Owner A' });
  });

  it('an edit draft whose finding is gone falls back to a new finding; an id taken meanwhile gets a fresh one', () => {
    const d = valuesToDraft({ ...emptyValues(list, 'CSPM'), id: 'CSPM-002', title: 'x' }, 7);
    const r = draftToValues(d, list);
    expect(r.mode).toBe('add');
    expect(r.values.id).toBe('CSPM-003');
  });

  it('a legacy draft (no extra, odd severity / category) is read safely', () => {
    const r = draftToValues({ editingIndex: null, id: '', title: 'Legacy', severity: 'BAD', category: 'ZZZ', description: '', impact: '', technical: 'Entity: x\r\nfree', policies: '', recs: 'a\\nb', owner: '', prioritySelect: '', priorityCustom: '', evidence: [IMG, 'nope'], extra: {} }, list);
    expect(r.values).toMatchObject({ severity: 'medium', category: 'CSPM', recommendations: 'a\\nb', priority: '' });
    expect(r.values.technical.map((x) => [x.label, x.value])).toEqual([['Entity', 'x'], ['', 'free']]);
    expect(r.values.evidence.map((e) => e.url)).toEqual([IMG]);
    expect(r.values.id).toBe('CSPM-003');
  });
});

describe('draftHasContent (legacy autoRestore rule)', () => {
  it('is false for nothing and for an empty add form, true for text or an open edit', () => {
    const empty = valuesToDraft(emptyValues([]), null);
    expect(draftHasContent(null)).toBe(false);
    expect(draftHasContent(empty)).toBe(false);
    expect(draftHasContent({ ...empty, title: 't' })).toBe(true);
    expect(draftHasContent({ ...empty, editingIndex: 0 })).toBe(true);
  });
});
