import { describe, expect, it } from 'vitest';
import legacyExportRaw from '../../test/legacy-oracle/export.legacy.js.txt?raw';
import legacyFindingsRaw from '../../test/legacy-oracle/findings.legacy.js.txt?raw';
import { applyPriorityDefault, hasPriority } from '@legacy/priority-defaults.js';
import { buildCsv } from './csv';
import { assignCsvIds, mapCsvSeverity, parseCsvImport, parseCsvRows, unneutraliseFormula, type CsvImportedFinding } from './csvImport';

/*
 * Parity of the CSV IMPORT with the REAL legacy handler (`static/js/src/export.js:184-413`). Method of `scripts/gen-wiz-golden.mjs` and `csv.test.ts`:
 * the legacy file is one DOM closure, so the real `parseCSV` + `mapSeverity` and the real `change` handler are cut out of the source, pasted into a
 * function with minimal stubs (`state`, the DOM, FileReader, toasts) and run on SYNTHETIC CSV text. `splitLines`, `generateNextId` and `categoryMap` are cut
 * out of findings.js the same way; `applyPriorityDefault` / `hasPriority` are the real legacy module. The port must give the same findings, the same
 * ids (blank ones numbered by the legacy `generateNextId`), the same refusal and the same format.
 */

const exportSrc = legacyExportRaw.replace(/\r\n/g, '\n');
const findingsSrc = legacyFindingsRaw.replace(/\r\n/g, '\n');

/** The text of `function name(...) { ... }` by brace counting (these bodies hold no braces inside strings or regexes). */
function cutFunction(src: string, name: string): string {
  const at = src.indexOf(`function ${name}(`);
  expect(at, `${name} found`).toBeGreaterThan(0);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  throw new Error(`unbalanced ${name}`);
}

const splitLinesSrc = cutFunction(findingsSrc, 'splitLines');
const generateNextIdSrc = cutFunction(findingsSrc, 'generateNextId');
const categoryMapStart = findingsSrc.indexOf('export var categoryMap = {');
expect(categoryMapStart).toBeGreaterThan(0);
const categoryMapSrc = findingsSrc.slice(categoryMapStart + 'export '.length, findingsSrc.indexOf('};', categoryMapStart) + 2);

const helpersStart = exportSrc.indexOf('function parseCSV(text) {');
const handlerHead = "importCsvInput.addEventListener('change', function() {";
const handlerStart = exportSrc.indexOf(handlerHead);
const handlerEndMarker = "reader.readAsText(file, 'utf-8');";
expect(helpersStart).toBeGreaterThan(0);
expect(handlerStart).toBeGreaterThan(helpersStart);
const helpersSrc = exportSrc.slice(helpersStart, handlerStart); // parseCSV + mapSeverity
const handlerBody = exportSrc.slice(handlerStart + handlerHead.length, exportSrc.indexOf(handlerEndMarker, handlerStart) + handlerEndMarker.length);

/** The REAL legacy `parseCSV`. */
const legacyParseCsv = new Function(`${helpersSrc}\nreturn parseCSV;`)() as (text: string) => string[][];
/** The REAL legacy `mapSeverity`. */
const legacyMapSeverity = new Function(`${helpersSrc}\nreturn mapSeverity;`)() as (v: unknown) => string;

interface LegacyRun {
  /** The findings the handler pushed after the existing ones. */
  added: unknown[];
  alerts: string[];
  toasts: string[];
  status: string;
}

/** Runs the REAL legacy change handler on `csv` with `existing` findings already in the report. */
function legacyImport(csv: string, existing: Array<Record<string, unknown>> = []): LegacyRun {
  const state = { findings: existing.map((f) => ({ ...f })) };
  const alerts: string[] = [];
  const toasts: string[] = [];
  const statusMsg = { textContent: '' };
  const input = { value: 'x', files: [{ name: 'f.csv', text: csv }] };
  class StubReader {
    onload: ((ev: { target: { result: string } }) => void) | null = null;
    readAsText(file: { text: string }) {
      this.onload?.({ target: { result: file.text } });
    }
  }
  const noop = () => undefined;
  const fmt = (s: string, p: Record<string, unknown> = {}) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(p[k]));
  const source = [splitLinesSrc, generateNextIdSrc, categoryMapSrc, helpersSrc, `return function() {${handlerBody}\n};`].join('\n');
  const make = new Function(
    'state',
    'importCsvInput',
    'statusMsg',
    'FileReader',
    'alert',
    'showToast',
    't',
    'tFormat',
    'renderFindingsTable',
    'prefillId',
    'switchToTab',
    'applyPriorityDefault',
    'hasPriority',
    source,
  ) as (...a: unknown[]) => () => void;
  const handler = make(
    state,
    input,
    statusMsg,
    StubReader,
    (m: string) => alerts.push(m),
    (m: string) => toasts.push(m),
    (s: string) => s,
    fmt,
    noop,
    noop,
    noop,
    applyPriorityDefault,
    hasPriority,
  );
  handler.call(input);
  return { added: state.findings.slice(existing.length), alerts, toasts, status: statusMsg.textContent };
}

const EXISTING = [
  { id: 'CSPM-007', category: 'CSPM' },
  { id: 'KSPM-002', category: 'KSPM' },
  { id: 'free text', category: 'CSPM' },
];

/** The port's answer in the legacy shape: findings with the legacy ids, or the refusal. */
function portImport(csv: string, existing: Array<{ id: string }> = []) {
  const parsed = parseCsvImport(csv);
  if (!parsed.ok) return { ok: false as const, reason: parsed.reason };
  return { ok: true as const, format: parsed.format, added: assignCsvIds(parsed.findings, existing.map((f) => f.id)) as CsvImportedFinding[] };
}

/** One synthetic CSV per case: [name, text]. */
const WIZ_HEAD = 'rule.shortId,rule.name,rule.severity,rule.description,rule.remediationInstructions,rule.cloudProvider,rule.serviceType,rule.targetNativeType,rule.risks,rule.externalReferences,analytics.totalFindingCount,analytics.resourceCount';
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const CASES: Array<[string, string]> = [
  [
    'wiz: full rows, quoted multi-line remediation, risks and references JSON, kubernetes, skipped row, BOM',
    '﻿' +
      [
        WIZ_HEAD,
        [
          'CIS-AWS-1',
          q('Example rule, with comma'),
          'HIGH',
          q('Line one\nLine two'),
          q('Step 1: do this\r\nStep 2: then that\\nStep 3'),
          'AWS',
          'S3',
          'bucket',
          q('["Data exposure","Account takeover"]'),
          q('[{"id":"CIS 1.1","name":"Root account"},{"id":"X","name":"X"},{"name":"Only name"},{"id":"Only id"}]'),
          '12',
          '3',
        ].join(','),
        ['', q('Rule without short id'), 'פגיע', 'd', '', 'GCP', 'Compute', '', '', '', '', ''].join(','),
        ['K-1', q('Pod runs as root'), 'critical', '', 'Set runAsNonRoot', 'Kubernetes', 'Pods', 'pod', q('not json'), q('also not json'), '', '7'].join(','),
        ['S-2', q('Service is kubernetes'), 'low', '', '', 'Azure', 'KUBERNETES', '', q('[]'), q('[null,{"id":"after"}]'), '', ''].join(','),
        ['SKIP', '', 'high', 'row without a name', '', '', '', '', '', '', '', ''].join(','),
        ['I-1', 'Informational one', 'informational', '', '', '', '', '', '5', '[]', '', ''].join(','),
        ['M-1', 'Unknown severity', 'whatever', '', '', '', '', '', '', '', '', ''].join(','),
      ].join('\r\n'),
  ],
  ['wiz: headers in a different case and padded', ' Rule.Name , RULE.SHORTID ,rule.severity\nExample A,W-1,Medium\nExample B,,בינוני\n'],
  ['wiz: only a rule.shortid column (no names, nothing usable)', 'rule.shortid,rule.severity\nA-1,high\nA-2,low\n'],
  ['wiz: a short row', `${WIZ_HEAD}\nA-1,Short row`],
  ['wiz: a header and nothing else', `${WIZ_HEAD}\n`],
  [
    'generic: english headers, every column',
    [
      'id,title,severity,category,description,impact,technical,policies,recommendation,priority,owner,extra column',
      ['X-1', 'First finding', 'High', 'kspm', 'Desc', 'Impact', q('Tech 1\nTech 2'), q('Policy 1\\nPolicy 2'), q('Fix 1\nFix 2'), ' גבוהה (עד 30 ימים) ', 'Team A', 'ignored'].join(','),
      ['', 'Second, with comma', 'low', 'nope', '', '', '', '', '', 'P1 custom text', '', ''].join(','),
      ['', q('Quote "inside" title'), 'info', 'dspm', '', '', '', '', '', '', '', ''].join(','),
      ['', 'Critical hebrew', 'קריטי', 'EAPM', '', '', '', '', '', '   ', '', ''].join(','),
      ['', 'No category', 'medium', '', '', '', '', '', '', '', '', ''].join(','),
    ].join('\n'),
  ],
  [
    'generic: hebrew headers',
    'מזהה,כותרת,חומרה,קטגוריה,תיאור,השפעה,פרטים טכניים,מדיניות,המלצות,עדיפות,בעלים\nH-1,ממצא ראשון,גבוה,CSPM,תיאור,השפעה,פרט,מדיניות,המלצה,למעקב,צוות א\n,ממצא שני,נמוך,nexp,,,,,,,\n',
  ],
  ['generic: alias headers (name, risk, details, fix, team)', 'Name,Risk,Details,Fix,Team,Finding ID\nAlias title,high,Some details,Do the fix,Platform,A-9\nSecond alias,,,,,\n'],
  ['generic: issue as the title column', 'issue\nOnly an issue\n'],
  ['generic: no title column', 'severity,category\nhigh,CSPM\n'],
  ['generic: header only', 'title,severity\n'],
  ['empty text', ''],
  ['only blank lines and commas', ',,\n\n  ,  \n'],
  ['generic: blank lines between rows, a row of blanks, CRLF', 'title,severity\r\n\r\nOne,high\r\n,,\r\n  ,  \r\nTwo,low\r\n'],
  ['generic: short rows and a whitespace-only title (kept, as legacy does)', 'id,title,severity,owner\nA-1\nA-2,   ,high\nA-3,Third\n'],
  ['generic: ids continue after the highest existing and after earlier rows', 'id,title,category\n,One,CSPM\nCSPM-050,Two,CSPM\n,Three,CSPM\n,Four,KSPM\n,Five,NEXP\n'],
  ['generic: duplicate headers use the first column', 'title,title,severity,severity\nFirst,Second,high,low\n'],
  ['generic: unterminated quote swallows the rest', 'title,severity\n"Open quote,high\nNext,low\n'],
  ['generic: quoted newline and escaped quotes in several cells', `title,description,impact\n${q('A "B"\nC')},${q('d1\n\nd2')},${q('"quoted"')}\n`],
  ['a binary-looking file', 'PK\u0003\u0004\u0000\u0000\u0008\u0000,\u0000x\n\u0001\u0002,\u0003'],
];

describe('parseCsvRows is the legacy parseCSV', () => {
  it('on the corpus', () => {
    for (const [name, csv] of CASES) expect(parseCsvRows(csv), name).toEqual(legacyParseCsv(csv));
  });

  it('on 400 random strings built from the characters that matter (quote, comma, CR, LF, space, letters)', () => {
    let seed = 20261206;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const alphabet = ['"', '"', ',', ',', '\n', '\r', '\r\n', ' ', 'a', 'b', '1', '﻿'];
    for (let n = 0; n < 400; n += 1) {
      const len = Math.floor(next() * 40);
      let s = '';
      for (let i = 0; i < len; i += 1) s += alphabet[Math.floor(next() * alphabet.length)];
      expect(parseCsvRows(s), JSON.stringify(s)).toEqual(legacyParseCsv(s));
    }
  });

  it('quoted fields keep commas, line breaks and escaped quotes; CR is dropped; blank rows are skipped', () => {
    expect(parseCsvRows('a,"b,c","d\ne","f""g"\r\n\r\n,\r\nh,i')).toEqual([
      ['a', 'b,c', 'd\ne', 'f"g'],
      ['h', 'i'],
    ]);
  });
});

describe('mapCsvSeverity is the legacy mapSeverity', () => {
  it.each(['critical', 'CRITICAL', ' High ', 'medium', 'low', 'info', 'informational', 'קריטי', 'גבוה', 'בינוני', 'נמוך', 'מידע', '', 'urgent', undefined, null])('%s', (v) => {
    expect(mapCsvSeverity(v)).toBe(legacyMapSeverity(v));
  });
});

describe('parseCsvImport + assignCsvIds equal the real legacy change handler', () => {
  for (const withExisting of [false, true]) {
    for (const [name, csv] of CASES) {
      it(`${name}${withExisting ? ' (report already holds findings)' : ''}`, () => {
        const existing = withExisting ? EXISTING : [];
        const legacy = legacyImport(csv, existing);
        const port = portImport(csv, existing);
        if (legacy.alerts.length > 0) {
          // The legacy refusals: an empty file, or a generic file without a title column.
          expect(port.ok).toBe(false);
          expect(legacy.added).toEqual([]);
          if (!port.ok) expect(legacy.alerts[0]).toContain(port.reason === 'empty' ? 'ריק' : 'עמודת כותרת');
          return;
        }
        expect(port.ok).toBe(true);
        if (!port.ok) return;
        expect(port.added).toEqual(legacy.added);
        expect(legacy.toasts[0]).toBe(`יובאו ${port.added.length} ממצאים מ-CSV`);
        expect(legacy.status.includes('(Wiz format)')).toBe(port.format === 'wiz');
      });
    }
  }
});

describe('the corpus is not vacuous', () => {
  it('the legacy handler really imports from it (findings of both formats, and the two refusals)', () => {
    const runs = CASES.map(([, csv]) => legacyImport(csv));
    expect(runs.reduce((n, r) => n + r.added.length, 0)).toBeGreaterThan(20);
    expect(runs.filter((r) => r.alerts.length > 0).length).toBeGreaterThanOrEqual(5);
    expect(runs.some((r) => r.status.includes('(Wiz format)'))).toBe(true);
  });
});

describe('what the import produces (readable checks beside the parity)', () => {
  it('Wiz rows: id, technical lines, impact, references, recommendations, KSPM', () => {
    const csv = [
      'rule.shortId,rule.name,rule.severity,rule.remediationInstructions,rule.cloudProvider,rule.serviceType,rule.risks,rule.externalReferences,analytics.totalFindingCount',
      `W-1,Example rule,High,${q('Step one\nStep two')},AWS,S3,${q('["Risk A","Risk B"]')},${q('[{"id":"CIS 1","name":"Root"}]')},4`,
      'W-2,Cluster rule,low,,Kubernetes,,,,',
    ].join('\n');
    const r = parseCsvImport(csv);
    expect(r.ok && r.format).toBe('wiz');
    if (!r.ok) return;
    expect(r.findings).toHaveLength(2);
    expect(r.findings[0]).toMatchObject({
      id: 'W-1',
      title: 'Example rule',
      severity: 'high',
      category: 'CSPM',
      technical: ['Cloud Provider: AWS', 'Service: S3', 'Total Findings: 4'],
      impact: 'Risk A, Risk B',
      policies: ['CIS 1 – Root'],
      recs: ['Step one', 'Step two'],
      priority: 'גבוהה (עד 30 ימים)',
      owner: '',
      evidence: [],
    });
    expect(r.findings[1]).toMatchObject({ category: 'KSPM', severity: 'low', priority: 'נמוכה (60–120 ימים)' });
  });

  it('generic rows: a blank priority gets the severity default, info has none, an explicit one is kept trimmed', () => {
    const r = parseCsvImport('title,severity,priority\nA,critical,\nB,info,\nC,high,  my own  \n');
    expect(r.ok && r.findings.map((f) => f.priority)).toEqual(['מיידי (0–7 ימים)', '', 'my own']);
  });

  it('blank ids are numbered after the report and the earlier rows; an explicit id is kept', () => {
    const r = parseCsvImport('id,title\n,One\nCSPM-050,Two\n,Three\n');
    if (!r.ok) throw new Error('parse');
    expect(assignCsvIds(r.findings, ['CSPM-007']).map((f) => f.id)).toEqual(['CSPM-008', 'CSPM-050', 'CSPM-051']);
    expect(assignCsvIds(r.findings, []).map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-050', 'CSPM-051']);
  });

  it('the two refusals', () => {
    expect(parseCsvImport('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseCsvImport('title,severity\n')).toEqual({ ok: false, reason: 'empty' });
    expect(parseCsvImport('severity,category\nhigh,CSPM\n')).toEqual({ ok: false, reason: 'no-title-column' });
  });

  it('a file with the right columns but no usable row is a success with nothing in it (the caller says so)', () => {
    expect(parseCsvImport('title,severity\n,high\n  ,low\n')).toMatchObject({ ok: true, findings: [expect.objectContaining({ title: '  ' })] });
    expect(parseCsvImport('rule.shortid,rule.severity\nA,high\n')).toEqual({ ok: true, format: 'wiz', findings: [] });
  });
});

describe('N5: the importer undoes the formula neutralisation of the exporter', () => {
  it("strips exactly one leading ' when it is followed by = + - @ TAB or CR", () => {
    expect(unneutraliseFormula("'=1+1")).toBe('=1+1');
    expect(unneutraliseFormula("'+cmd")).toBe('+cmd');
    expect(unneutraliseFormula("'-2")).toBe('-2');
    expect(unneutraliseFormula("'@SUM(A1)")).toBe('@SUM(A1)');
    expect(unneutraliseFormula("'\tx")).toBe('\tx');
    expect(unneutraliseFormula("'\rx")).toBe('\rx');
    expect(unneutraliseFormula("''=1")).toBe("''=1"); // the quote is followed by a quote, not a formula character: the user's own text
  });
  it("leaves every other cell alone (a ' before anything else is the user's text)", () => {
    for (const v of ["'hello", "it's", "'", "''", "'1", "x'=1", '=1', '', "' =1"]) expect(unneutraliseFormula(v)).toBe(v);
  });
  it('export then import is the identity for formula-looking cells (generic format)', () => {
    const findings = [
      { title: '=HYPERLINK("http://e","x")', severity: 'high', category: 'CSPM', description: '+1,2', impact: '-3\n@x', owner: '\tTAB', priority: 'P1' },
      { title: "'kept", severity: 'low', category: 'CSPM', description: "it's", impact: '', owner: '' },
    ];
    const csv = buildCsv(findings);
    expect(csv).toContain("'=HYPERLINK"); // really neutralised in the file
    const res = parseCsvImport(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const byTitle = new Map(res.findings.map((f) => [f.title, f]));
    const a = byTitle.get('=HYPERLINK("http://e","x")');
    expect(a).toMatchObject({ description: '+1,2', impact: '-3\n@x', owner: '\tTAB' });
    expect(byTitle.get("'kept")).toMatchObject({ description: "it's" });
  });
  it('the Wiz format is untouched in the header and unquoted in the data', () => {
    const res = parseCsvImport("rule.shortid,rule.name\nA,'=boom\n");
    expect(res).toMatchObject({ ok: true, format: 'wiz', findings: [expect.objectContaining({ title: '=boom' })] });
  });
});
