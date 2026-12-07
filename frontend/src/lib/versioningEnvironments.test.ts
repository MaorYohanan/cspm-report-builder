import { describe, expect, it } from 'vitest';
import { defaultSaveEnvironment, inEnvironment, isVersionEnvironment, parseVersionKey, versionKey, versionLabel, versionText } from './versioning';

/* Version KEYS (item h): the number alone when there is no environment, `<environment>@<number>` otherwise. */
describe('version keys', () => {
  it('a version without an environment is its plain number (every old address and stored value stays valid)', () => {
    expect(versionKey('', '1.0')).toBe('1.0');
    expect(parseVersionKey('1.0')).toEqual({ environment: '', version: '1.0' });
  });

  it('a version in an environment carries it, and the two parts come back', () => {
    expect(versionKey('prod', '1.0')).toBe('prod@1.0');
    expect(parseVersionKey('prod@1.0')).toEqual({ environment: 'prod', version: '1.0' });
    expect(parseVersionKey(versionKey('preprod', '12.3'))).toEqual({ environment: 'preprod', version: '12.3' });
  });

  it('shows the key as a label ("prod · v1.0") and as sentence text ("1.0 (prod)")', () => {
    expect(versionLabel('1.0')).toBe('v1.0');
    expect(versionLabel('prod@1.0')).toBe('prod · v1.0');
    expect(versionText('1.0')).toBe('1.0');
    expect(versionText('dev@2.1')).toBe('2.1 (dev)');
  });

  it('knows the four stages and nothing else', () => {
    for (const e of ['prod', 'preprod', 'dev', 'test']) expect(isVersionEnvironment(e)).toBe(true);
    for (const e of ['', 'Prod', 'staging']) expect(isVersionEnvironment(e)).toBe(false);
  });

  it('inEnvironment keeps one line, in the order given', () => {
    const rows = [
      { environment: 'prod', n: 1 },
      { environment: 'dev', n: 1 },
      { environment: 'prod', n: 2 },
      { environment: '', n: 1 },
    ];
    expect(inEnvironment(rows, 'prod').map((r) => r.n)).toEqual([1, 2]);
    expect(inEnvironment(rows, '').length).toBe(1);
    expect(inEnvironment(rows, 'test')).toEqual([]);
  });
});

describe('the environment a report saves into', () => {
  it('follows the version the report was loaded from, over everything else', () => {
    expect(defaultSaveEnvironment('prod@1.0', 'dev', 'test')).toBe('prod');
    expect(defaultSaveEnvironment('1.0', 'dev', 'test')).toBe('');
  });

  it('else the ONE stage ticked in the details', () => {
    expect(defaultSaveEnvironment(null, 'dev', 'prod')).toBe('dev');
    expect(defaultSaveEnvironment(null, ' Preprod ', '')).toBe('preprod');
  });

  it('several or no stages ticked: the environment of the newest version', () => {
    expect(defaultSaveEnvironment(null, 'dev,prod', 'test')).toBe('test');
    expect(defaultSaveEnvironment(null, '', 'prod')).toBe('prod');
    expect(defaultSaveEnvironment(null, '', '')).toBe('');
  });
});
