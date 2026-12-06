import { describe, expect, it } from 'vitest';
import legacyFindingsRaw from '../../test/legacy-oracle/findings.legacy.js.txt?raw';
import { buildFilename, normalizeEnvStages, normalizeReportDate } from './fileName';

/** The checkout may have CRLF line endings (git autocrlf); the cut markers use LF. */
const legacyFindings = legacyFindingsRaw.replace(/\r\n/g, '\n');

/*
 * Derived from reading `static/js/src/findings.js:2646-2658` (buildFilename) and :1117-1126 (setDateFromDDMMYYYY, the normalisation the legacy
 * DOM applies to a loaded report date) and :1445-1448 (the env checkboxes). All data is synthetic.
 */
/**
 * The REAL legacy function, cut out of findings.js by its markers (the file runs DOM code at module level, so it cannot be imported) and run against a
 * stub DOM that holds what the legacy page would hold after `applySnapshot(meta)`: the date input normalised, the env checkboxes checked from the stored
 * text. A change of the legacy function makes the cut fail loudly.
 */
/** The end of a function nested in the legacy closure: a line of exactly six spaces and a brace. */
const CLOSE = '\n      }';

function cutFunction(header: string, closing: string): string {
  const start = legacyFindings.indexOf(header);
  expect(start, header).toBeGreaterThan(0);
  const end = legacyFindings.indexOf(`${closing}\n`, start);
  expect(end, header).toBeGreaterThan(start);
  return legacyFindings.slice(start, end + closing.length).replace('export function', 'function');
}

/** The value the legacy date input holds after `setDateFromDDMMYYYY(str)` (findings.js:1117-1126). */
function legacyDateInput(str: string): string {
  const source = cutFunction('function setDateFromDDMMYYYY(str) {', CLOSE);
  const dateInput = { value: '' };
  const run = new Function('dateInput', `${source}\nreturn setDateFromDDMMYYYY;`) as (d: unknown) => (s: string) => void;
  run(dateInput)(str);
  return dateInput.value;
}

function legacyBuildFilename(meta: { client: string; cloud: string; env: string; reportDate: string }, ext: string): string {
  const source = cutFunction('export function buildFilename(ext) {', CLOSE);
  const checked = normalizeEnvStages(meta.env); // what the DOM keeps: ticked boxes, in DOM order
  const values: Record<string, string> = { 'report-client': meta.client, 'report-cloud': meta.cloud };
  const doc = {
    getElementById: (id: string) => ({ value: values[id] ?? '' }),
    querySelectorAll: () => checked.map((value) => ({ value })),
  };
  const run = new Function('document', 'getDateAsDDMMYYYY', `${source}\nreturn buildFilename;`) as (d: unknown, g: () => string) => (e: string) => string;
  return run(doc, () => legacyDateInput(meta.reportDate).trim())(ext);
}

describe('differential: the port equals the real legacy function (cut out of findings.js)', () => {
  const metas = [
    { client: 'Acme', cloud: 'GCP', env: 'prod', reportDate: '01/12/2026' },
    { client: '  חברת   דוגמה, בע"מ ', cloud: 'ענן ציבורי', env: 'prod,dev', reportDate: '1/2/2026' },
    { client: 'A/B\\C:D*E?F', cloud: '', env: '', reportDate: '' },
    { client: '', cloud: '', env: 'preprod, prod , test,dev', reportDate: '3.4.2026' },
    { client: 'x', cloud: 'y', env: 'staging,qa', reportDate: '2026-12' },
    { client: 'a-b_c 2 ✓', cloud: 'AWS (eu)', env: 'test', reportDate: '05-06-2026' },
    { client: '!!!', cloud: '***', env: 'PROD', reportDate: '1//2026' },
  ];
  it.each(metas.map((m, i) => [i, m] as const))('case %i', (_i, m) => {
    for (const ext of ['pdf', 'zip', 'html', 'xlsx', 'csv', 'json']) expect(buildFilename(m, ext)).toBe(legacyBuildFilename(m, ext));
  });
});

describe('differential: the date normaliser equals setDateFromDDMMYYYY', () => {
  it.each(['1/2/2026', '01-02-2026', '3.4.2026', '', '1/2', '2026-12', '1//2026', '//', 'a/b/c', '10/10/10/10', ' 1/2/2026 '])('%j', (v) => {
    expect(normalizeReportDate(v)).toBe(legacyDateInput(v));
  });
});

describe('buildFilename (findings.js:2646-2658)', () => {
  it('cspm_report_<client>_<cloud>_<env>_<DD-MM-YYYY>.<ext>', () => {
    expect(buildFilename({ client: 'Acme', cloud: 'GCP', env: 'prod', reportDate: '01/12/2026' }, 'pdf')).toBe('cspm_report_Acme_GCP_prod_01-12-2026.pdf');
    expect(buildFilename({ client: 'Acme', cloud: 'GCP', env: 'prod', reportDate: '01/12/2026' }, 'xlsx')).toBe('cspm_report_Acme_GCP_prod_01-12-2026.xlsx');
  });

  it('line breaks inside a value (a loaded JSON) never reach the name: the legacy text input held none', () => {
    expect(buildFilename({ client: 'Acme\nCorp\r\nLtd', cloud: 'GCP' }, 'pdf')).toBe('cspm_report_AcmeCorpLtd_GCP.pdf');
  });

  it('keeps Hebrew letters; whitespace runs become one underscore; punctuation is dropped', () => {
    expect(buildFilename({ client: '  חברת   דוגמה, בע"מ ', cloud: 'ענן ציבורי', reportDate: '' }, 'zip')).toBe('cspm_report_חברת_דוגמה_בעמ_ענן_ציבורי.zip');
    expect(buildFilename({ client: 'A/B\\C:D*E?F', cloud: '', reportDate: '' }, 'csv')).toBe('cspm_report_ABCDEF.csv');
    // `-` and `_` and digits survive
    expect(buildFilename({ client: 'a-b_c 2', cloud: '', reportDate: '' }, 'json')).toBe('cspm_report_a-b_c_2.json');
  });

  it('leaves out every empty part, down to the bare prefix', () => {
    expect(buildFilename({}, 'pdf')).toBe('cspm_report.pdf');
    expect(buildFilename({ client: '   ', cloud: null, env: undefined, reportDate: null }, 'pdf')).toBe('cspm_report.pdf');
    expect(buildFilename({ cloud: 'AWS' }, 'html')).toBe('cspm_report_AWS.html');
    expect(buildFilename({ client: '!!!', cloud: '***' }, 'html')).toBe('cspm_report.html');
  });

  it('env stages: the legacy checkbox order dev-test-prod-preprod, known values only, joined with "-"', () => {
    expect(buildFilename({ client: 'C', env: 'prod,dev' }, 'pdf')).toBe('cspm_report_C_dev-prod.pdf');
    expect(buildFilename({ client: 'C', env: 'preprod, prod , test,dev' }, 'pdf')).toBe('cspm_report_C_dev-test-prod-preprod.pdf');
    expect(buildFilename({ client: 'C', env: 'staging,prod,qa' }, 'pdf')).toBe('cspm_report_C_prod.pdf');
    expect(buildFilename({ client: 'C', env: 'staging' }, 'pdf')).toBe('cspm_report_C.pdf');
    // exact, case-sensitive match like `_envValues.includes(cb.value)`
    expect(buildFilename({ client: 'C', env: 'PROD' }, 'pdf')).toBe('cspm_report_C.pdf');
  });

  it('the date is normalised like the date input and its slashes become dashes', () => {
    expect(buildFilename({ reportDate: '1/2/2026' }, 'pdf')).toBe('cspm_report_01-02-2026.pdf');
    expect(buildFilename({ reportDate: '1.2.2026' }, 'pdf')).toBe('cspm_report_01-02-2026.pdf');
    expect(buildFilename({ reportDate: '01-02-2026' }, 'pdf')).toBe('cspm_report_01-02-2026.pdf');
    // not three parts: the legacy input is emptied, so no date part
    expect(buildFilename({ reportDate: '2026-12' }, 'pdf')).toBe('cspm_report.pdf');
    expect(buildFilename({ reportDate: 'yesterday' }, 'pdf')).toBe('cspm_report.pdf');
    expect(buildFilename({ reportDate: '1//2026' }, 'pdf')).toBe('cspm_report.pdf');
  });

  it('is a pure function of its input', () => {
    const meta = { client: 'Acme', cloud: 'GCP', env: 'prod,dev', reportDate: '1/2/2026' };
    const before = JSON.stringify(meta);
    expect(buildFilename(meta, 'pdf')).toBe(buildFilename(meta, 'pdf'));
    expect(JSON.stringify(meta)).toBe(before);
  });
});

describe('normalisers', () => {
  it('normalizeEnvStages', () => {
    expect(normalizeEnvStages('')).toEqual([]);
    expect(normalizeEnvStages(null)).toEqual([]);
    expect(normalizeEnvStages('prod,dev')).toEqual(['dev', 'prod']);
  });
  it('normalizeReportDate (setDateFromDDMMYYYY)', () => {
    expect(normalizeReportDate('3/4/2026')).toBe('03/04/2026');
    expect(normalizeReportDate('')).toBe('');
    expect(normalizeReportDate(undefined)).toBe('');
    expect(normalizeReportDate('1/2')).toBe('');
  });
});
