import { describe, expect, it } from 'vitest';
import { ddmmyyyyToIso, formatDDMMYYYY, joinRange, parseDDMMYYYY, rangeIsParsable, splitRange } from './dates';
import { RISK_LABELS, riskLabelOf, tierOfRiskLabel } from './risk';

describe('dd/mm/yyyy', () => {
  it('parses real calendar dates only', () => {
    expect(parseDDMMYYYY('01/11/2026')).toEqual(new Date(2026, 10, 1));
    expect(parseDDMMYYYY(' 1.2.2026 ')).toEqual(new Date(2026, 1, 1));
    expect(parseDDMMYYYY('31/02/2026')).toBeNull();
    expect(parseDDMMYYYY('Q3 2026')).toBeNull();
    expect(parseDDMMYYYY('')).toBeNull();
  });

  it('formats with zero padding and converts to the ISO shape', () => {
    expect(formatDDMMYYYY(new Date(2026, 0, 5))).toBe('05/01/2026');
    expect(ddmmyyyyToIso('05/01/2026')).toBe('2026-01-05');
    expect(ddmmyyyyToIso('nonsense')).toBeNull();
  });
});

describe('scan range text (the legacy hidden #report-range)', () => {
  it('splits at the first " - " like the legacy loader', () => {
    expect(splitRange('01/11/2026 - 30/11/2026')).toEqual({ from: '01/11/2026', to: '30/11/2026' });
    expect(splitRange('01/11/2026')).toEqual({ from: '01/11/2026', to: '' });
    expect(splitRange(' - 30/11/2026')).toEqual({ from: '', to: '30/11/2026' });
    expect(splitRange('')).toEqual({ from: '', to: '' });
  });

  it('joins like the legacy writer, and keeps a lone end in its place', () => {
    expect(joinRange('01/11/2026', '30/11/2026')).toBe('01/11/2026 - 30/11/2026');
    expect(joinRange('01/11/2026', '')).toBe('01/11/2026');
    expect(joinRange('', '30/11/2026')).toBe(' - 30/11/2026');
    expect(joinRange('', '')).toBe('');
    // a round trip of every shape is the identity
    for (const text of ['01/11/2026 - 30/11/2026', '01/11/2026', ' - 30/11/2026', '']) expect(joinRange(splitRange(text).from, splitRange(text).to)).toBe(text);
  });

  it('knows free text from two dates', () => {
    expect(rangeIsParsable('01/11/2026 - 30/11/2026')).toBe(true);
    expect(rangeIsParsable('')).toBe(true);
    expect(rangeIsParsable('01/11/2026')).toBe(true);
    expect(rangeIsParsable('November 2026')).toBe(false);
    expect(rangeIsParsable('01/11/2026 - the end of the quarter')).toBe(false);
  });
});

describe('risk label', () => {
  it('maps the four tiers to the four legacy labels and back', () => {
    expect([1, 2, 3, 4].map(riskLabelOf)).toEqual([RISK_LABELS[1], RISK_LABELS[2], RISK_LABELS[3], RISK_LABELS[4]]);
    expect(riskLabelOf(0)).toBe(RISK_LABELS[1]);
    expect(riskLabelOf(9)).toBe(RISK_LABELS[4]);
    for (const tier of [1, 2, 3, 4] as const) expect(tierOfRiskLabel(RISK_LABELS[tier])).toBe(tier);
    expect(tierOfRiskLabel('')).toBeNull();
    expect(tierOfRiskLabel('High')).toBeNull();
  });
});
