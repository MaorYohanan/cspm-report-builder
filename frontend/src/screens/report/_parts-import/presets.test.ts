import { beforeEach, describe, expect, it } from 'vitest';
import { WIZ_PRESETS_KEY } from '../../../lib/wiz/registry';
import { limitOf, newPreset, readPresets, writePresets } from './presets';

/**
 * `cspm_wizi_presets` is shared with the LEGACY page (static/js/src/wizi.js): it reads `name, queryType, project, projectId, subscription, severity, status, limit`
 * by index and saves / deletes by index. Whatever this UI writes, the legacy page must be able to read.
 */
const LEGACY_KEYS = ['limit', 'name', 'project', 'projectId', 'queryType', 'severity', 'status', 'subscription'];
beforeEach(() => localStorage.clear());

describe('presets in the legacy shape', () => {
  it('a new preset has exactly the legacy keys, strings and string arrays only', () => {
    const p = newPreset({ name: 'Mine', queryType: 'configurationFindings', subscription: 'acme-prod', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'], limit: '50' });
    expect(Object.keys(p).sort()).toEqual(LEGACY_KEYS);
    expect(p).toEqual({ name: 'Mine', queryType: 'configurationFindings', project: '', projectId: '', subscription: 'acme-prod', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'], limit: '50' });
  });

  it('what is written is what the legacy page parses (JSON array of those objects)', () => {
    writePresets([newPreset({ name: 'A', queryType: 'issues', subscription: '', severity: [], status: ['OPEN'], limit: '10' })]);
    const raw = JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? 'null') as Array<Record<string, unknown>>;
    expect(Array.isArray(raw)).toBe(true);
    expect(Object.keys(raw[0] ?? {}).sort()).toEqual(LEGACY_KEYS);
  });

  it('a list saved by the legacy page is read as it is, in order, and its project fields survive a rewrite', () => {
    const legacy = [
      { name: 'Old 1', queryType: 'vulnerabilityFindings', project: 'Some project', projectId: 'p-1', subscription: 'sub', severity: ['CRITICAL'], status: ['OPEN'], limit: '200' },
      { name: 'Old 2', queryType: 'issues', project: '', projectId: '', subscription: '', severity: [], status: [], limit: '10' },
    ];
    localStorage.setItem(WIZ_PRESETS_KEY, JSON.stringify(legacy));
    const read = readPresets();
    expect(read).toEqual(legacy);
    writePresets([...read, newPreset({ name: 'New', queryType: 'issues', subscription: 'x', severity: [], status: [], limit: '10' })]);
    const after = JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]') as unknown[];
    expect(after.slice(0, 2)).toEqual(legacy);
    expect(after).toHaveLength(3);
  });

  it('a damaged entry is repaired in place (never dropped: the legacy page addresses presets by index)', () => {
    localStorage.setItem(WIZ_PRESETS_KEY, JSON.stringify([{ name: 'No type', limit: 50 }, { name: 'Other', queryType: 'unknownType', severity: 'x' }]));
    const read = readPresets();
    expect(read).toHaveLength(2);
    expect(read[0]).toMatchObject({ name: 'No type', queryType: 'issues', limit: '50', severity: [], status: [], project: '', projectId: '' });
    expect(read[1]).toMatchObject({ queryType: 'issues', severity: [] });
  });

  it('a browser without the key shows the seed it is given (mock only); a value that is not an array reads as empty', () => {
    const seed = [newPreset({ name: 'Demo', queryType: 'issues', subscription: '', severity: [], status: [], limit: '10' })];
    expect(readPresets(seed)).toEqual(seed);
    expect(readPresets()).toEqual([]);
    localStorage.setItem(WIZ_PRESETS_KEY, '{"not":"an array"}');
    expect(readPresets(seed)).toEqual([]);
    localStorage.setItem(WIZ_PRESETS_KEY, 'not json');
    expect(readPresets(seed)).toEqual([]);
  });

  it('limit: only the select values are kept, anything else falls back to 10', () => {
    expect(limitOf('200')).toBe('200');
    expect(limitOf('7')).toBe('10');
  });
});
