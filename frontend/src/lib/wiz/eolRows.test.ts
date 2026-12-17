// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eolBodyLines, eolDateOnly, EOL_APPENDIX_LABEL, groupEolRows, readEolRows, eolRowsOf, rowsFromBodyLines, type EolRow } from './eolRows';
import type { WizItem } from './types';

/**
 * The same synthetic cases run through the Python scan (`tests/test_bl74_eol_aggregation.py` reads this file too): the browser import and the server scan
 * must build the same rows and the same finding body.
 */
const FILE = resolve(process.cwd(), '..', 'tests', 'fixtures', 'eol_rows_cases.json');
const { cases } = JSON.parse(readFileSync(FILE, 'utf-8')) as { cases: Array<{ name: string; items: WizItem[]; rows: EolRow[]; body: string[] }> };

describe('rows and body lines equal the shared cases', () => {
  it('has the cases', () => expect(cases.length).toBeGreaterThanOrEqual(6));
  for (const c of cases) {
    it(c.name, () => {
      const rows = eolRowsOf(c.items);
      expect(rows).toEqual(c.rows);
      expect(eolBodyLines(rows)).toEqual(c.body);
    });
  }
});

describe('helpers', () => {
  it('eolDateOnly keeps the day of an ISO date and anything else as it is', () => {
    expect(eolDateOnly('2023-05-31T00:00:00Z')).toBe('2023-05-31');
    expect(eolDateOnly('2023-05-31')).toBe('2023-05-31');
    expect(eolDateOnly('soon')).toBe('soon');
    expect(eolDateOnly(null)).toBe('');
  });
  it('readEolRows tolerates stored junk: bad entries are dropped, a bad kind is eol, missing parts are empty', () => {
    expect(readEolRows('x')).toEqual([]);
    expect(readEolRows([null, 3, { component: '' }, { component: 'A', resources: ['r', 5, ''], kind: 'nope' }])).toEqual([
      { kind: 'eol', component: 'A', version: '', target: '', eolDate: '', resources: ['r'], note: '', severity: 'medium' },
    ]);
  });
  it('groupEolRows folds a stored row with a new one and never exceeds the row cap', () => {
    const base: EolRow = { kind: 'eol', component: 'X', version: '1', target: '', eolDate: '', resources: ['a'], note: '', severity: 'low' };
    const [row] = groupEolRows([{ ...base, target: '2', resources: ['b'], severity: 'high' }], [base]);
    expect(row).toMatchObject({ resources: ['a', 'b'], target: '2', severity: 'high' });
    const lots = Array.from({ length: 600 }, (_v, i) => ({ ...base, component: `C${i}` }));
    expect(groupEolRows(lots)).toHaveLength(500);
  });
  it('rowsFromBodyLines reads the old component lines and skips the pointer lines', () => {
    const rows = rowsFromBodyLines(['- Old, EOL date 2024-01-01.', '- Plain.', `- ועוד 3 רכיבים — הרשימה המלאה ב${EOL_APPENDIX_LABEL}.`, `- פירוט המשאבים של כל רכיב ב${EOL_APPENDIX_LABEL}.`, 'Subscription: s']);
    expect(rows.map((r) => [r.component, r.eolDate])).toEqual([['Old', '2024-01-01'], ['Plain', '']]);
  });
});
