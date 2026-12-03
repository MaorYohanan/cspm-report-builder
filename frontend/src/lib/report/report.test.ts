import { describe, expect, it } from 'vitest';
import { fromLegacy, toLegacy } from './convert';
import type { DocCore } from './doc';
import { repairIds } from './ids';
import type { LegacySnapshot } from './legacy';
import { PRIORITY_VALUES } from '../priority';
import { normalizeSnapshot, splitLines } from './normalize';
import { buildSnapshot, docHash } from './snapshot';

/** Every file in `__corpus__` is SYNTHETIC. `garbage-<reason>.json` must be refused with that reason; the rest must normalise. */
const corpus = import.meta.glob<unknown>('./__corpus__/*.json', { eager: true, import: 'default' });
const entries = Object.entries(corpus).map(([path, raw]) => ({ name: path.replace('./__corpus__/', '').replace('.json', ''), raw }));
const good = entries.filter((e) => !e.name.startsWith('garbage-'));
const bad = entries.filter((e) => e.name.startsWith('garbage-'));

let counter = 0;
const uid = () => `t${(counter += 1)}`;

function norm(raw: unknown, origin: 'autosave' | 'file' | 'version' = 'autosave'): LegacySnapshot {
  const r = normalizeSnapshot(raw, { origin });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.snapshot;
}
const docOf = (name: string): DocCore => fromLegacy(norm(good.find((e) => e.name === name)!.raw), { uid });
const rawOf = (name: string) => good.find((e) => e.name === name)!.raw as LegacySnapshot;

describe('corpus', () => {
  it('has the cases the plan lists', () => {
    for (const n of ['pipeline-draft', 'browser-import-version', 'old-env-cloud', 'string-fields', 'exception-kinds', 'cover-image', 'form-draft-filled', 'evidence-data-urls', 'custom-priority', 'duplicate-empty-ids']) {
      expect(good.map((e) => e.name)).toContain(n);
    }
    expect(bad.length).toBeGreaterThanOrEqual(4);
  });

  it('contains nothing that looks like real data (no e-mail addresses, no government domains)', () => {
    const text = JSON.stringify(entries.map((e) => e.raw));
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    expect(text).not.toMatch(/gov\.il/i);
  });
});

describe.each(good)('round trip: $name', ({ raw }) => {
  it('toLegacy(fromLegacy(x)) equals normalize(x)', () => {
    const n = norm(raw);
    expect(toLegacy(fromLegacy(n, { uid }))).toEqual(n);
  });

  it('normalising is idempotent and survives JSON', () => {
    const n = norm(raw);
    expect(norm(JSON.parse(JSON.stringify(n)))).toEqual(n);
  });

  it('the doc never writes a uid to the wire', () => {
    const wire = JSON.stringify(toLegacy(fromLegacy(norm(raw), { uid })));
    expect(wire).not.toContain('"uid"');
  });

  it('every purpose builds a snapshot the normaliser accepts back', () => {
    const doc = fromLegacy(norm(raw), { uid });
    for (const purpose of ['autosave', 'version', 'file', 'render'] as const) {
      const wire = JSON.parse(JSON.stringify(buildSnapshot(doc, purpose)));
      expect(normalizeSnapshot(wire, { origin: purpose === 'autosave' ? 'autosave' : 'version' }).ok).toBe(true);
    }
  });
});

describe.each(bad)('garbage input: $name', ({ name, raw }) => {
  it('is refused with a reason and never throws', () => {
    const reason = name.replace('garbage-', '');
    const r = normalizeSnapshot(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason === 'meta-not-object' ? 'no-meta' : reason);
  });
});

describe('garbage of any JSON type', () => {
  it.each([null, undefined, 0, 1, 'text', true, [], [{}], () => 1])('refuses %s', (value) => {
    expect(normalizeSnapshot(value).ok).toBe(false);
  });
});

describe('normalize = legacy applySnapshot defaults', () => {
  it('splits legacy text blobs into trimmed lines (literal \\n and CRLF count)', () => {
    const [a, b] = docOf('string-fields').findings;
    expect(a?.technical).toEqual(['Resource: res-1', 'Project: proj-a', 'Region: region-a']);
    expect(a?.policies).toEqual(['Policy: p-1', 'Policy: p-2']);
    expect(a?.recs).toEqual(['Step one', 'Step two']);
    expect(b?.technical).toEqual([]);
    expect(b?.policies).toEqual([]);
    expect(b?.recs).toEqual(['12']);
    expect(splitLines('  a \r\n\r\n b  ')).toEqual(['a', 'b']);
  });

  it('migrates an env that holds the cloud provider (old snapshots)', () => {
    expect(docOf('old-env-cloud').meta).toMatchObject({ cloud: 'AWS', env: '' });
    expect(docOf('old-env-cloud-multi').meta).toMatchObject({ env: '' });
    // a real stage list is left alone
    expect(docOf('pipeline-draft').meta).toMatchObject({ cloud: 'GCP', env: 'prod,dev' });
  });

  it('fills legacy defaults for missing fields', () => {
    const [f1, f2, f3] = docOf('severity-and-defaults').findings;
    expect(f1).toMatchObject({ severity: 'medium', category: 'CSPM', title: '', technical: [], evidence: [], notes: [], exception: { active: false, reason: '' }, priority: '', owner: '' });
    expect(f2).toMatchObject({ severity: 'INFO', category: 'CSPM' });
    expect(f3).toMatchObject({ severity: 'medium', title: '4' });
  });

  it('keeps the four exception kinds distinct, incl. the memory-restored one with an empty reason', () => {
    const f = docOf('exception-kinds').findings;
    expect(f[0]?.exception).toEqual({ active: true, reason: 'Accepted risk, reviewed.' });
    expect(f[1]?.exception).toEqual({ active: true, reason: 'Acknowledged by owner.', kind: 'acknowledge' });
    expect(f[2]?.exception).toEqual({ active: true, reason: '', source: 'temp_excepted' });
    expect(f[3]?.exception).toEqual({ active: true, reason: '' });
    expect(f[3]?._matchedLoosely).toBe(true);
    // an inactive exception never keeps the acknowledge kind; an empty source is dropped; unknown keys are kept
    expect(f[4]?.exception).toEqual({ active: true, reason: 'x', extra: { by: 'Reviewer A' } });
    expect(f[5]?.exception).toEqual({ active: false, reason: 'left over' });
    expect(f[5]).toMatchObject({ _wasTempActioned: true, _tempActionReason: 'Temporary last cycle' });
    expect(f[6]?.exception).toEqual({ active: false, reason: '' });
  });

  it('keeps pipeline markers and the extra top-level keys of a scan draft', () => {
    const d = docOf('pipeline-draft');
    expect(d.findings[0]).toMatchObject({ _pipelineScan: true, _sourceSubscription: 'sub-aaaa-0001', _sourceSubscriptions: ['sub-aaaa-0001', 'sub-aaaa-0002'], _ruleKey: 'cloud-config|rule-0001', _resources: ['res-a', 'res-b', 'res-c'] });
    expect(d.extras).toMatchObject({ status: 'draft', _scan_status: 'done' });
  });

  it('keeps unknown keys everywhere and drops only the client-only uid', () => {
    const d = docOf('unknown-keys');
    expect(d.findings[0]?.extra).toEqual({ futureField: { a: [1, 2, 3] }, _futureUnderscore: 7 });
    expect(d.meta.extra).toEqual({ newMetaKey: 'kept', numericThing: 3 });
    expect(d.formDraft?.extra).toEqual({ futureDraftKey: true });
    expect(d.extras).toEqual({ topLevelUnknown: { x: 1 }, savedAt: '2026-12-02T08:00:00Z' });
    const wire = toLegacy(d);
    expect((wire.findings[0] as Record<string, unknown>).futureField).toEqual({ a: [1, 2, 3] });
    expect(wire.findings[0]).not.toHaveProperty('uid');
  });

  it('skips non-object entries with a warning instead of throwing', () => {
    const r = normalizeSnapshot(rawOf('entries-not-objects'));
    expect(r.ok && r.snapshot.findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002']);
    expect(r.ok && r.warnings.filter((w) => w.kind === 'finding-skipped').map((w) => w.index)).toEqual([1, 2, 3, 4]);
  });

  it('origin version ignores formDraft and the (string) top-level version; autosave and file keep the draft', () => {
    const raw = rawOf('form-draft-filled');
    expect(norm(raw, 'version').formDraft).toBeUndefined();
    expect(norm(raw, 'file').formDraft).toMatchObject({ editingIndex: 1, title: 'Edited title in progress' });
    expect(norm({ ...raw, version: '2.4' }, 'version').version).toBe(1);
    expect(normalizeSnapshot({ ...raw, version: 2 }, { origin: 'version' }).ok).toBe(true);
    expect(normalizeSnapshot({ ...raw, version: 2 }, { origin: 'file' })).toEqual({ ok: false, reason: 'future-version' });
  });

  it('keeps a custom priority text and image evidence untouched', () => {
    const [custom, tier] = docOf('custom-priority').findings;
    expect(custom?.priority).toBe('Before the quarterly review');
    expect(PRIORITY_VALUES).toContain(tier?.priority);
    const ev = docOf('evidence-data-urls').findings;
    expect(ev[0]?.evidence).toHaveLength(2);
    expect(ev[1]?.evidence).toEqual([expect.stringMatching(/^data:image\/png;base64,/)]);
    expect(ev[2]?.evidence).toEqual([expect.stringMatching(/^data:image/), "5"]); // 5 -> "5"; null and object dropped
  });

  it('restores the cover image data URL', () => {
    expect(docOf('cover-image').meta.coverImage).toMatch(/^data:image\/png;base64,/);
    expect(docOf('pipeline-draft').meta.coverImage).toBeNull();
  });
});

describe('ids', () => {
  it('normalize warns about empty and duplicate ids but does not change them', () => {
    const r = normalizeSnapshot(rawOf('duplicate-empty-ids'));
    if (!r.ok) throw new Error('refused');
    expect(r.warnings.map((w) => `${w.kind}@${w.index}`)).toEqual(['duplicate-id@1', 'empty-id@2', 'empty-id@3', 'duplicate-id@5']);
    expect(r.snapshot.findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-001', '', '', 'EAPM-002', 'EAPM-002', 'free text id']);
  });

  it('repairIds fixes only the offenders, deterministically, and reports each repair', () => {
    const { findings } = docOf('duplicate-empty-ids');
    const out = repairIds(findings);
    expect(out.findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003', 'CSPM-004', 'EAPM-002', 'EAPM-003', 'free text id']);
    expect(out.repairs).toEqual([
      { index: 1, from: 'CSPM-001', to: 'CSPM-002', reason: 'duplicate' },
      { index: 2, from: '', to: 'CSPM-003', reason: 'empty' },
      { index: 3, from: '', to: 'CSPM-004', reason: 'empty' },
      { index: 5, from: 'EAPM-002', to: 'EAPM-003', reason: 'duplicate' },
    ]);
    // uid and everything else are untouched, the input is not mutated
    expect(out.findings.map((f) => f.uid)).toEqual(findings.map((f) => f.uid));
    expect(findings[1]?.id).toBe('CSPM-001');
    // idempotent
    expect(repairIds(out.findings).repairs).toEqual([]);
  });

  it('never renumbers a clean list (decision D2: ids stay stable)', () => {
    const list = [{ id: 'CSPM-001', category: 'CSPM' }, { id: 'CSPM-007', category: 'CSPM' }];
    const out = repairIds(list);
    expect(out.repairs).toEqual([]);
    expect(out.findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-007']);
  });

  it('gives an empty id the next free number of its category, never one already in use', () => {
    const out = repairIds([{ id: 'VULN-003', category: 'VULN' }, { id: '', category: 'VULN' }, { id: 'VULN-004', category: 'VULN' }, { id: '', category: 'weird category' }]);
    expect(out.findings.map((f) => f.id)).toEqual(['VULN-003', 'VULN-005', 'VULN-004', 'CSPM-001']);
  });
});

describe('buildSnapshot per purpose', () => {
  const doc = (): DocCore => {
    const d = fromLegacy(norm(rawOf('pipeline-draft')), { uid });
    const f0 = d.findings[0]!;
    f0.notes = [{ text: 'local note', time: 'now' }];
    f0._wizSourceId = 'wiz-issue-9';
    d.formDraft = { editingIndex: null, id: '', title: 'half typed', severity: 'low', category: 'CSPM', description: '', impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [], extra: {} };
    return d;
  };

  it('autosave keeps notes, the form draft, extras and the `_` fields, and drops `_wizSourceId` and uid', () => {
    const s = buildSnapshot(doc(), 'autosave');
    const f = s.findings[0]!;
    expect(f.notes).toEqual([{ text: 'local note', time: 'now' }]);
    expect(f._wizSourceId).toBeUndefined();
    expect(f).toMatchObject({ _pipelineScan: true, _ruleKey: 'cloud-config|rule-0001', _sourceSubscriptions: ['sub-aaaa-0001', 'sub-aaaa-0002'] });
    expect(s.formDraft).toMatchObject({ title: 'half typed' });
    expect(s.status).toBe('draft');
    expect(s.version).toBe(1);
    expect(JSON.stringify(s)).not.toContain('"uid"');
  });

  it.each(['version', 'file', 'render'] as const)('%s drops notes, the form draft, extras, uid and `_wizSourceId`, and keeps the `_` fields', (purpose) => {
    const s = buildSnapshot(doc(), purpose);
    const f = s.findings[0]!;
    expect('notes' in f).toBe(false);
    expect(f._wizSourceId).toBeUndefined();
    expect(f).toMatchObject({ _pipelineScan: true, _ruleKey: 'cloud-config|rule-0001', _resources: ['res-a', 'res-b', 'res-c'] });
    expect(s.formDraft).toBeUndefined();
    expect('status' in s).toBe(false);
    expect('savedAt' in s).toBe(false);
    expect(JSON.stringify(s)).not.toContain('"uid"');
    expect(s.meta.client).toBe('Example Client Ltd');
  });

  it('resolves an auto report risk for versions / files / render, never for the autosave (decision D3)', () => {
    const d = doc();
    const src = { ...d, ctx: { riskAuto: true } };
    expect(buildSnapshot(src, 'version', { riskLabel: 'TIER' }).meta.reportRisk).toBe('TIER');
    expect(buildSnapshot(src, 'autosave', { riskLabel: 'TIER' }).meta.reportRisk).toBe(d.meta.reportRisk);
    expect(buildSnapshot({ ...d, ctx: { riskAuto: false } }, 'version', { riskLabel: 'TIER' }).meta.reportRisk).toBe(d.meta.reportRisk);
  });

  it('does not mutate the document', () => {
    const d = doc();
    const before = JSON.stringify(d);
    for (const p of ['autosave', 'version', 'file', 'render'] as const) buildSnapshot(d, p);
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('docHash', () => {
  it('changes with a meta edit (the legacy hash ignored meta)', () => {
    const d = docOf('pipeline-draft');
    const a = docHash(d);
    d.meta.client = 'Other Client Ltd';
    expect(docHash(d)).not.toBe(a);
  });

  it('changes with a same-length edit of a finding (the legacy hash only compared lengths)', () => {
    const d = docOf('pipeline-draft');
    const a = docHash(d);
    d.findings[0]!.title = d.findings[0]!.title.replace('1', '2');
    expect(d.findings[0]!.title).not.toBe(rawOf('pipeline-draft').findings[0]!.title);
    expect(docHash(d)).not.toBe(a);
  });

  it('is stable for equal content and ignores what a version would not contain (notes, uid)', () => {
    const a = docOf('pipeline-draft');
    const b = docOf('pipeline-draft');
    expect(docHash(a)).toBe(docHash(b));
    b.findings[0]!.notes = [{ text: 'x', time: 'y' }];
    expect(docHash(a)).toBe(docHash(b));
    expect(docHash(a, 'autosave')).not.toBe(docHash(b, 'autosave'));
  });
});
