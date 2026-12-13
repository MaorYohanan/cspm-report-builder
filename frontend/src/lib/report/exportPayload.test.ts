import { omitAcknowledgedFindings, stripInternalExportFields } from '@legacy/export-sanitize.js';
import { describe, expect, it } from 'vitest';
import { fromLegacy } from './convert';
import {
  EXPORT_MAX_BYTES,
  EXPORT_PDF_BODY_MAX_BYTES,
  EXPORT_WARN_BYTES,
  PDF_META_KEYS,
  buildExportMeta,
  buildInteractiveHtmlBody,
  buildJsonConfig,
  buildPdfBody,
  buildPdfMeta,
  buildXlsxBody,
  buildZipBody,
  checkCap,
  checkPdfCap,
  codePointLength,
  exportFindings,
  payloadBytes,
  utf8Length,
} from './exportPayload';
import type { LegacyFinding, LegacySnapshot } from './legacy';
import { normalizeSnapshot } from './normalize';
import { buildSnapshot } from './snapshot';

/*
 * All data is synthetic. The "dirty" report carries every browser-only field the bodies must never contain: a half-typed form (formDraft), notes, the Wiz
 * import key (_wizSourceId), the client uid, the cover image, plus the internal bookkeeping the legacy sanitiser strips and one acknowledged finding.
 */
const SECRET = 'LEAK-CANARY';
const LONE = String.fromCharCode(0xd800);
const rawDirty = {
  version: 1,
  meta: {
    client: 'Synthetic Client',
    subscriptionIds: 'sub-001',
    cloud: 'GCP',
    env: 'prod, dev ,staging',
    range: '01/11/2026 - 30/11/2026',
    consultant: 'Consultant A',
    reportDate: '3/12/2026',
    reportRisk: 'high',
    execSummary: 'Summary text',
    keyTopics: 'topic one\ntopic two',
    teamName: 'Team A',
    orgName: 'Org A',
    footerText: 'Footer A',
    coverNote: 'Cover note',
    coverImage: 'data:image/png;base64,AAAA',
    reportVersion: '1.2',
    reportLang: 'he',
    customMetaKey: 'kept in the render meta',
  },
  findings: [
    {
      id: 'F-1',
      title: 'Open bucket',
      severity: 'high',
      category: 'CSPM',
      description: 'd',
      impact: 'i',
      technical: ['Type: bucket'],
      policies: [],
      recs: ['fix'],
      priority: 'P1',
      owner: 'Team A',
      evidence: [],
      exception: { active: false, reason: '' },
      notes: [{ text: SECRET, time: 't' }],
      _ruleKey: 'rule-a',
      _sourceSubscription: 'sub-001',
      _wasTempActioned: true,
      _tempActionReason: 'x',
      _wizSourceId: SECRET,
    },
    { id: 'F-2', title: 'Acknowledged one', severity: 'low', category: 'CSPM', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: true, reason: 'noted', kind: 'acknowledge' }, notes: [] },
    { id: 'F-3', title: 'Excluded one', severity: 'medium', category: 'CSPM', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: true, reason: 'accepted', source: 'temp_excepted' }, notes: [] },
  ],
  formDraft: { editingIndex: null, id: 'F-9', title: SECRET, severity: 'high', category: 'CSPM', description: SECRET, impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [] },
};

let n = 0;
function dirtyDoc() {
  const r = normalizeSnapshot(rawDirty, { origin: 'autosave' });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return fromLegacy(r.snapshot, { uid: () => `uid-${(n += 1)}` });
}
const render = (): LegacySnapshot => buildSnapshot(dirtyDoc(), 'render');
/** A snapshot a buggy caller could hand in: every local-only field present on top. */
function dirtySnapshot(): LegacySnapshot {
  const s = render();
  return {
    ...s,
    formDraft: rawDirty.formDraft as unknown as LegacySnapshot['formDraft'],
    leaked: SECRET,
    findings: s.findings.map((f, i) => ({ ...f, uid: `uid-${i}`, notes: [{ text: SECRET, time: 't' }], _wizSourceId: SECRET })),
  };
}

const LEAKS = ['formDraft', 'notes', '_wizSourceId', 'uid', 'coverImage', SECRET, 'data:image/png'];
const expectNoLeak = (body: unknown) => {
  const json = JSON.stringify(body);
  for (const leak of LEAKS) expect(json, `body must not contain ${leak}`).not.toContain(leak);
};

describe('PDF meta: exactly the seven keys pdf_service and the server file name read', () => {
  it('the list is the verified one', () => {
    expect([...PDF_META_KEYS]).toEqual(['client', 'cloud', 'env', 'reportDate', 'consultant', 'teamName', 'footerText']);
  });

  it('exactly those keys, as strings, with env and date as the legacy DOM held them', () => {
    const meta = buildPdfMeta(render().meta);
    expect(Object.keys(meta).sort()).toEqual([...PDF_META_KEYS].sort());
    expect(meta).toEqual({ client: 'Synthetic Client', cloud: 'GCP', env: 'dev,prod', reportDate: '03/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A' });
  });

  it('never carries the summary, key topics, cover image, org name, cover note, risk or any unknown meta key', () => {
    const json = JSON.stringify(buildPdfMeta(render().meta));
    for (const forbidden of ['execSummary', 'Summary text', 'keyTopics', 'coverImage', 'coverNote', 'orgName', 'reportRisk', 'customMetaKey', 'subscriptionIds', 'range', 'reportLang']) expect(json).not.toContain(forbidden);
  });

  it('missing, null and non-string values become empty strings (the server default text applies)', () => {
    expect(buildPdfMeta({})).toEqual({ client: '', cloud: '', env: '', reportDate: '', consultant: '', teamName: '', footerText: '' });
    expect(buildPdfMeta(null)).toEqual(buildPdfMeta({}));
  });

  it('the body is {html, meta} and nothing else', () => {
    const body = buildPdfBody('<html>X</html>', dirtySnapshot());
    expect(Object.keys(body).sort()).toEqual(['html', 'meta']);
    expect(body.html).toBe('<html>X</html>');
    expectNoLeak(body.meta);
  });
});

describe('findings of a customer-facing file', () => {
  it('= stripInternalExportFields(omitAcknowledgedFindings(...)) of the legacy module, then the browser-only keys scrubbed', () => {
    const snap = render();
    const legacy = stripInternalExportFields(omitAcknowledgedFindings(snap.findings));
    expect(exportFindings(snap.findings)).toEqual(legacy);
    expect(exportFindings(snap.findings).map((f) => f.id)).toEqual(['F-1', 'F-3']);
  });

  it('removes acknowledged findings, keeps excluded and temporary ones, strips the internal fields and the temp source', () => {
    const out = exportFindings(dirtySnapshot().findings);
    expect(out.map((f) => f.id)).toEqual(['F-1', 'F-3']);
    for (const f of out) for (const k of ['_ruleKey', '_sourceSubscription', '_wasTempActioned', '_tempActionReason', 'uid', 'notes', '_wizSourceId']) expect(f).not.toHaveProperty(k);
    expect((out[1] as { exception: Record<string, unknown> }).exception).toEqual({ active: true, reason: 'accepted' });
  });

  it('drops every `_`-prefixed key (the full resource list behind a capped line, unknown bookkeeping) from the customer-facing bodies, but the JSON configuration keeps them', () => {
    const base = dirtySnapshot();
    const snap = { ...base, findings: base.findings.map((f) => ({ ...f, _resources: ['res-a', 'res-b'], _customInternal: 'x' })) };
    for (const out of [exportFindings(snap.findings), buildZipBody('<html></html>', snap).findings, buildInteractiveHtmlBody(snap).findings, buildXlsxBody(snap).findings]) {
      for (const f of out) expect(Object.keys(f).filter((k) => k.startsWith('_'))).toEqual([]);
      expect(JSON.stringify(out)).not.toContain('res-a');
    }
    expect(JSON.stringify(buildJsonConfig(snap).findings)).toContain('res-a');
  });

  it('never mutates the input', () => {
    const snap = dirtySnapshot();
    const before = JSON.stringify(snap);
    exportFindings(snap.findings);
    buildZipBody('<html/>', snap);
    buildInteractiveHtmlBody(snap);
    buildXlsxBody(snap);
    buildPdfBody('<html/>', snap);
    buildJsonConfig(snap);
    expect(JSON.stringify(snap)).toBe(before);
  });

  it('tolerates null and empty input', () => {
    expect(exportFindings(null)).toEqual([]);
    expect(exportFindings(undefined)).toEqual([]);
    expect(exportFindings([])).toEqual([]);
  });
});

describe('ZIP / interactive HTML / XLSX bodies', () => {
  it('ZIP: {html, meta, findings}; meta = render meta minus coverImage (env and date normalised); findings sanitised', () => {
    const body = buildZipBody('<html>Z</html>', dirtySnapshot());
    expect(Object.keys(body).sort()).toEqual(['findings', 'html', 'meta']);
    expect(body.html).toBe('<html>Z</html>');
    expect(body.meta).not.toHaveProperty('coverImage');
    expect(body.meta).toMatchObject({ client: 'Synthetic Client', env: 'dev,prod', reportDate: '03/12/2026', execSummary: 'Summary text', customMetaKey: 'kept in the render meta' });
    expect(body.findings.map((f) => f.id)).toEqual(['F-1', 'F-3']);
    expectNoLeak(body);
  });

  it('interactive HTML: exactly {version, meta, findings}: no formDraft, no extras, no cover image', () => {
    const body = buildInteractiveHtmlBody(dirtySnapshot());
    expect(Object.keys(body).sort()).toEqual(['findings', 'meta', 'version']);
    expect(body.version).toBe(1);
    expect(body.meta).not.toHaveProperty('coverImage');
    expect(body).not.toHaveProperty('formDraft');
    expect(body).not.toHaveProperty('leaked');
    expectNoLeak(body);
  });

  it('XLSX: exactly {meta, findings}', () => {
    const body = buildXlsxBody(dirtySnapshot());
    expect(Object.keys(body).sort()).toEqual(['findings', 'meta']);
    expect(body.findings.map((f) => f.id)).toEqual(['F-1', 'F-3']);
    expectNoLeak(body);
  });

  it('the three bodies carry the same meta and findings (the only differences are the wrapper keys)', () => {
    const snap = dirtySnapshot();
    const z = buildZipBody('<h/>', snap);
    const h = buildInteractiveHtmlBody(snap);
    const x = buildXlsxBody(snap);
    expect(h.meta).toEqual(z.meta);
    expect(x.meta).toEqual(z.meta);
    expect(h.findings).toEqual(z.findings);
    expect(x.findings).toEqual(z.findings);
  });

  it('a report with only acknowledged findings leaves an empty findings list (the exporter refuses the XLSX before sending)', () => {
    const ack: LegacyFinding = { ...(render().findings[1] as LegacyFinding) };
    expect(buildXlsxBody({ meta: render().meta, findings: [ack] }).findings).toEqual([]);
  });

  it('buildExportMeta keeps every other meta key and does not invent keys that were absent', () => {
    expect(buildExportMeta({ client: 'A', coverImage: 'data:x' })).toEqual({ client: 'A' });
    expect(buildExportMeta(undefined)).toEqual({});
  });
});

describe('interactive HTML evidence (security audit L10 / FE-4)', () => {
  it('only real image data URLs reach the viewer; javascript:, http and other data types are dropped, the input is not mutated', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const snap = dirtySnapshot();
    const evidence = [png, 'javascript:alert(1)', 'http://127.0.0.1/x.png', 'data:text/html;base64,PHNjcmlwdD4=', `${png}" onerror="alert(1)`, 42, null];
    snap.findings[0] = { ...snap.findings[0]!, evidence } as (typeof snap.findings)[number];
    const body = buildInteractiveHtmlBody(snap);
    expect(body.findings[0]!.evidence).toEqual([png]);
    expect(snap.findings[0]!.evidence).toHaveLength(7);
    // the other customer-facing bodies are not filtered here (XLSX / ZIP do not render evidence as <img>)
    expect(buildXlsxBody(snap).findings[0]!.evidence).toHaveLength(7);
  });
});

describe('JSON configuration (round trip): whole snapshot minus the browser-only parts', () => {
  it('keeps the cover image and the memory fields, drops formDraft / notes / _wizSourceId / uid', () => {
    const snap = dirtySnapshot();
    // unknown top-level keys are carried verbatim by the round trip (`extras`), so the canary key is not part of this check
    delete snap.leaked;
    snap.meta.coverImage = 'data:image/png;base64,AAAA';
    const out = buildJsonConfig(snap);
    expect(out).not.toHaveProperty('formDraft');
    expect(out.meta.coverImage).toBe('data:image/png;base64,AAAA');
    expect(JSON.stringify(out)).not.toContain(SECRET);
    for (const f of out.findings) for (const k of ['uid', 'notes', '_wizSourceId']) expect(f).not.toHaveProperty(k);
    // the `_` memory fields and the acknowledged finding stay (JSON config is internal, like CSV)
    expect(out.findings.map((f) => f.id)).toEqual(['F-1', 'F-2', 'F-3']);
    expect(out.findings[0]?._ruleKey).toBe('rule-a');
  });
});

describe('payload size and the caps', () => {
  it('utf8Length equals TextEncoder for ASCII, Hebrew, 3-byte, astral, and lone surrogates', () => {
    for (const s of ['', 'abc', 'שלום עולם', '€ ≠ ✓', '😀 emoji 𝒳', `a${LONE}b`, LONE, 'x'.repeat(1000) + 'ש'.repeat(1000)]) expect(utf8Length(s)).toBe(new TextEncoder().encode(s).length);
  });

  it('payloadBytes is the exact byte size of the JSON body', () => {
    const body = { html: '<p>שלום</p>', meta: { client: 'A€' }, findings: [{ title: '😀' }] };
    expect(payloadBytes(body)).toBe(new TextEncoder().encode(JSON.stringify(body)).length);
    expect(payloadBytes({})).toBe(2);
    expect(payloadBytes(undefined)).toBe(0);
    expect(payloadBytes('x')).toBe(3);
  });

  it('a lone surrogate is escaped by JSON.stringify, so the measured size equals the bytes on the wire', () => {
    const body = { html: `a${LONE}b` };
    expect(payloadBytes(body)).toBe(new TextEncoder().encode(JSON.stringify(body)).length);
  });

  it('checkCap (ZIP / interactive HTML / XLSX, body bytes): ok below 75 %, near from 75 % to the cap, over above 20 MB', () => {
    expect(EXPORT_MAX_BYTES).toBe(20 * 1024 * 1024);
    expect(EXPORT_WARN_BYTES).toBe(15 * 1024 * 1024);
    expect(checkCap(0).level).toBe('ok');
    expect(checkCap(EXPORT_WARN_BYTES - 1).level).toBe('ok');
    expect(checkCap(EXPORT_WARN_BYTES).level).toBe('near');
    expect(checkCap(EXPORT_MAX_BYTES).level).toBe('near');
    expect(checkCap(EXPORT_MAX_BYTES + 1).level).toBe('over');
    expect(checkCap(1234)).toEqual({ level: 'ok', bytes: 1234, max: EXPORT_MAX_BYTES, warnAt: EXPORT_WARN_BYTES });
  });

  it('codePointLength counts code points like Python len(str)', () => {
    expect(codePointLength('')).toBe(0);
    expect(codePointLength('abc שלום')).toBe(8);
    expect(codePointLength('😀𝒳')).toBe(2);
    expect(codePointLength(`a${LONE}b`)).toBe(3);
    expect(codePointLength('😀'.repeat(5))).toBe(5);
  });

  it('checkPdfCap: html characters against 20 MB (ok / near from 75 % / over), the body only against the global 50 MB', () => {
    expect(EXPORT_PDF_BODY_MAX_BYTES).toBe(50 * 1024 * 1024);
    // 10 M Hebrew characters = about 20 MB of bytes: accepted
    expect(checkPdfCap(10 * 1024 * 1024, 21 * 1024 * 1024)).toMatchObject({ level: 'ok', reason: null });
    expect(checkPdfCap(EXPORT_WARN_BYTES - 1, 0).level).toBe('ok');
    expect(checkPdfCap(EXPORT_WARN_BYTES, 0).level).toBe('near');
    expect(checkPdfCap(EXPORT_MAX_BYTES, 0).level).toBe('near');
    expect(checkPdfCap(EXPORT_MAX_BYTES + 1, 0)).toMatchObject({ level: 'over', reason: 'chars' });
    expect(checkPdfCap(1000, EXPORT_PDF_BODY_MAX_BYTES).level).toBe('ok');
    expect(checkPdfCap(1000, EXPORT_PDF_BODY_MAX_BYTES + 1)).toMatchObject({ level: 'over', reason: 'bodyBytes', bodyMax: EXPORT_PDF_BODY_MAX_BYTES });
  });

  it('measures a real report body (default-cover scale) fast enough', () => {
    const html = `<html>${'ש'.repeat(2_000_000)}</html>`;
    const t0 = performance.now();
    const bytes = payloadBytes(buildPdfBody(html, render()));
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(bytes).toBeGreaterThan(4_000_000);
  });
});
