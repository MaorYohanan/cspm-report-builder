import { describe, expect, it } from 'vitest';
import legacyExportRaw from '../../test/legacy-oracle/export.legacy.js.txt?raw';
import { CSV_BOM, CSV_HEADERS, buildCsv, csvEscape, csvRow, neutraliseFormula, type CsvFinding } from './csv';

/** The checkout may have CRLF line endings (git autocrlf); the cut markers use LF. */
const legacyExport = legacyExportRaw.replace(/\r\n/g, '\n');

/*
 * Derived from `static/js/src/export.js:22-82` (the `btn-export-csv` click handler). All findings are synthetic.
 */

/**
 * The REAL legacy handler, cut out of export.js by its markers (the file is one DOM closure) and run with stubs: `state.findings` is the input and the
 * `Blob` stub captures the text the legacy code wrote. Its output is the oracle for byte equality.
 */
function legacyCsv(findings: unknown[]): { text: string; type: string } {
  const head = "document.getElementById('btn-export-csv').addEventListener('click', function() {";
  const start = legacyExport.indexOf(head);
  expect(start, 'legacy CSV handler found').toBeGreaterThan(0);
  const closing = '\n      });\n';
  const end = legacyExport.indexOf(closing, start);
  expect(end).toBeGreaterThan(start);
  const body = legacyExport.slice(start + head.length, end);
  let captured: { text: string; type: string } | null = null;
  class StubBlob {
    constructor(parts: string[], options: { type: string }) {
      captured = { text: parts.join(''), type: options.type };
    }
  }
  const noop = () => undefined;
  const el = { click: noop, href: '', download: '' };
  const run = new Function('state', 'showToast', 't', 'tFormat', 'buildFilename', 'statusMsg', 'document', 'URL', 'Blob', body) as (...a: unknown[]) => void;
  run(
    { findings },
    noop,
    (s: string) => s,
    (s: string) => s,
    () => 'file.csv',
    { textContent: '' },
    { getElementById: () => ({}), createElement: () => el, body: { appendChild: noop, removeChild: noop } },
    { createObjectURL: () => 'blob:x', revokeObjectURL: noop },
    StubBlob,
  );
  if (!captured) throw new Error('the legacy handler produced no file');
  return captured;
}

const base = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'F-1',
  title: 'Synthetic finding',
  severity: 'high',
  category: 'CSPM',
  description: 'Description',
  impact: 'Impact',
  technical: ['Type: bucket', 'Name: example-1'],
  policies: ['Policy A', 'Policy B'],
  recs: ['Do this', 'Then that'],
  priority: 'P2',
  owner: 'Team A',
  exception: { active: false, reason: '' },
  ...over,
});

describe('structure (export.js:22-82)', () => {
  it('13 Hebrew columns', () => {
    expect(CSV_HEADERS).toHaveLength(13);
    expect(CSV_HEADERS.join(',')).toBe('כותרת,חומרה,קטגוריה,תיאור,השפעה,פרטים טכניים,מדיניות,המלצות,עדיפות,בעלים,מוחרג,סיבת חריג,סוג החרגה');
  });

  it('BOM first, CRLF between lines, no trailing newline', () => {
    const text = buildCsv([base()]);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(CSV_BOM).toBe(String.fromCharCode(0xfeff));
    const lines = text.slice(1).split('\r\n');
    expect(lines).toHaveLength(2);
    expect(text.endsWith('\n')).toBe(false);
    expect(lines[0]).toBe(CSV_HEADERS.join(','));
    expect(lines[1]).toBe('Synthetic finding,high,CSPM,Description,Impact,Type: bucket; Name: example-1,Policy A; Policy B,Do this; Then that,P2,Team A,לא,,');
  });

  it('an empty list is just the header line', () => {
    expect(buildCsv([])).toBe(CSV_BOM + CSV_HEADERS.join(','));
  });

  it('arrays are joined with "; ", a plain string is kept, anything missing is empty', () => {
    expect(csvRow({ technical: 'a single line', policies: undefined, recs: null })).toEqual(['', '', '', '', '', 'a single line', '', '', '', '', 'לא', '', '']);
    expect(csvRow({ technical: ['x', '', 'y'] })[5]).toBe('x; ; y');
  });

  it('sorts by severity weight (critical first, unknown last), stable inside a severity, without mutating the input', () => {
    const input: CsvFinding[] = [
      { title: 'u1', severity: '' },
      { title: 'i1', severity: 'info' },
      { title: 'c1', severity: 'CRITICAL' },
      { title: 'm1', severity: 'medium' },
      { title: 'c2', severity: 'critical' },
      { title: 'x1', severity: 'banana' },
      { title: 'h1', severity: 'high' },
      { title: 'l1', severity: 'low' },
      { title: 'm2', severity: 'medium' },
    ];
    const before = input.map((f) => f.title).join();
    const titles = buildCsv(input)
      .split('\r\n')
      .slice(1)
      .map((line) => line.split(',')[0]);
    expect(titles).toEqual(['c1', 'c2', 'h1', 'm1', 'm2', 'l1', 'i1', 'u1', 'x1']);
    expect(input.map((f) => f.title).join()).toBe(before);
  });

  it('includes acknowledged findings, with the kind column: exclude / acknowledge / empty', () => {
    const rows = buildCsv([
      base({ title: 'normal' }),
      base({ title: 'excl', exception: { active: true, reason: 'accepted risk' } }),
      base({ title: 'ack', exception: { active: true, reason: 'noted', kind: 'acknowledge' } }),
      base({ title: 'inactive', exception: { active: false, reason: 'stale text', kind: 'acknowledge' } }),
    ] as CsvFinding[])
      .split('\r\n')
      .slice(1);
    const cols = rows.map((r) => r.split(','));
    expect(cols.map((c) => [c[0], c[10], c[11], c[12]])).toEqual([
      ['normal', 'לא', '', ''],
      ['excl', 'כן', 'accepted risk', 'exclude'],
      ['ack', 'כן', 'noted', 'acknowledge'],
      // an inactive exception keeps its reason text (legacy), but is not flagged and has no kind
      ['inactive', 'לא', 'stale text', ''],
    ]);
  });
});

describe('quoting and escaping (csvEscape, export.js:30-35)', () => {
  it.each([
    ['plain', 'plain'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line1\nline2', '"line1\nline2"'],
    ['line1\r\nline2', '"line1\r\nline2"'],
    ['cr\ronly', '"cr\ronly"'],
    ['"', '""""'],
    ['', ''],
    ['שלום, עולם', '"שלום, עולם"'],
    [' leading and trailing ', ' leading and trailing '],
    ['semi;colon', 'semi;colon'],
  ])('%j', (raw, quoted) => {
    expect(csvEscape(raw)).toBe(quoted);
  });

  it('null and undefined are empty, other values are their text', () => {
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape(0)).toBe('0');
    expect(csvEscape(false)).toBe('false');
  });

  it('a finding with commas, quotes and newlines in every field stays ONE record per finding when parsed back', () => {
    const f = base({ title: 'a, "b"', description: 'x\ny', technical: ['k: v,w', 'k2: "q"'], recs: ['r1', 'r2\nr3'] });
    const text = buildCsv([f as CsvFinding]).slice(1);
    expect(parseCsv(text)).toEqual([[...CSV_HEADERS], ['a, "b"', 'high', 'CSPM', 'x\ny', 'Impact', 'k: v,w; k2: "q"', 'Policy A; Policy B', 'r1; r2\nr3', 'P2', 'Team A', 'לא', '', '']]);
  });
});

/** A small RFC 4180 reader, to prove the writer's quoting round-trips. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

describe('byte equality with the REAL legacy handler (cut out of export.js)', () => {
  const corpus: Array<[string, unknown[]]> = [
    ['one plain finding', [base()]],
    ['mixed severities incl. unknown and blank', [base({ title: 'a', severity: 'low' }), base({ title: 'b', severity: '' }), base({ title: 'c', severity: 'Critical' }), base({ title: 'd', severity: 'weird' }), base({ title: 'e', severity: 'info' }), base({ title: 'f', severity: 'high' }), base({ title: 'g', severity: 'critical' })]],
    ['quoting: commas, quotes, CR, LF, Hebrew', [base({ title: 'a, "b"', description: 'x\ny\r\nz', impact: 'שלום, "עולם"', technical: ['k: v,w', 'k2: "q"'], recs: ['r1', 'r2\nr3'], owner: 'O"w,n' })]],
    ['technical / policies / recs as plain strings, missing fields', [base({ technical: 'one string', policies: 'p', recs: '' }), { title: 'bare' }, { id: 'no title', severity: 'medium' }]],
    ['exceptions: exclude, acknowledge, temp, inactive', [
      base({ title: 'excl', exception: { active: true, reason: 'accepted' } }),
      base({ title: 'ack', exception: { active: true, reason: 'noted', kind: 'acknowledge' } }),
      base({ title: 'temp', exception: { active: true, reason: 'next cycle', source: 'temp_excepted' } }),
      base({ title: 'off', exception: { active: false, reason: 'stale', kind: 'acknowledge' } }),
      base({ title: 'noexc', exception: undefined }),
      base({ title: 'nullexc', exception: null }),
    ]],
    ['falsy and odd values', [base({ title: 0, priority: 0, owner: null, description: undefined, impact: false, technical: [1, null, 'x'], policies: [], recs: [''] })]],
    ['empty arrays and empty strings', [base({ technical: [], policies: [], recs: [], title: '', description: '' })]],
  ];
  it.each(corpus)('%s', (_name, findings) => {
    const legacy = legacyCsv(findings);
    expect(legacy.type).toBe('text/csv;charset=utf-8;');
    expect(buildCsv(findings as CsvFinding[])).toBe(legacy.text);
  });

  it('the legacy handler refuses an EMPTY list (a warning toast, no file): that guard belongs to the exporter, not to buildCsv', () => {
    expect(() => legacyCsv([])).toThrow('no file');
  });

  it('the Blob text starts with a BOM that survives UTF-8 encoding (EF BB BF)', async () => {
    const bytes = new TextEncoder().encode(buildCsv([base() as CsvFinding]));
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
});

describe('formula injection (security audit FE-5): the one deliberate difference from the legacy file', () => {
  it('a data cell starting with = + - @ TAB or CR gets a leading single quote', () => {
    for (const c of ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']) expect(neutraliseFormula(c), JSON.stringify(c)).toBe(`'${c}`);
  });
  it('other cells are untouched (also a formula character in the middle)', () => {
    for (const c of ['', 'plain', 'a=b', 'x-y', 'כותרת', "'already", ' =leading space']) expect(neutraliseFormula(c)).toBe(c);
  });
  it('buildCsv neutralises title, owner and every other data cell, quoting still applies, headers are untouched', () => {
    const csv = buildCsv([{ title: '=cmd|\' /C calc\'!A0', owner: '@evil', description: '-1,2', technical: ['+x', 'y'], severity: 'high' }]).slice(CSV_BOM.length);
    const [head, row] = csv.split('\r\n');
    expect(head).toBe(CSV_HEADERS.join(','));
    expect(row).toContain("'=cmd|' /C calc'!A0");
    expect(row).toContain("'@evil");
    expect(row).toContain('"\'-1,2"');
    expect(row).toContain("'+x; y");
    expect(row!.split(',').some((cell) => /^[=+\-@]/.test(cell))).toBe(false);
  });
});
