import { describe, expect, it } from 'vitest';

const files = import.meta.glob<Record<string, string>>('./screens-report-wiz-*.json', { eager: true, import: 'default' });

describe('Phase 6 per-package catalogues (screens-report-wiz-a .. e)', () => {
  it('one he + en pair per package, registered, and every key a package adds carries its own prefix', () => {
    const names = Object.keys(files).map((p) => p.replace('./', '')).sort();
    expect(names).toEqual(['a', 'b', 'c', 'd', 'e'].flatMap((l) => [`screens-report-wiz-${l}.en.json`, `screens-report-wiz-${l}.he.json`]));
    for (const [path, data] of Object.entries(files)) {
      const letter = /wiz-([a-e])\./.exec(path)?.[1];
      for (const key of Object.keys(data)) expect(key.startsWith(`scr.report-wiz-${letter}.`), `${path}: ${key}`).toBe(true);
    }
  });
});
