import { describe, expect, it } from 'vitest';

const files = import.meta.glob<Record<string, string>>('./*.json', { eager: true, import: 'default' });

describe('i18n catalogue files (one owner per file)', () => {
  const byName = Object.entries(files).map(([path, data]) => ({ name: path.replace('./', ''), data }));

  it('no key is defined in two catalogue files (the merge would silently override one of them)', () => {
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const { name, data } of byName) {
      const lang = name.includes('.he.') ? 'he' : name.includes('.en.') ? 'en' : name === 'he.json' ? 'he' : name === 'en.json' ? 'en' : '?';
      for (const key of Object.keys(data)) {
        const id = `${lang}:${key}`;
        const prev = owner.get(id);
        if (prev) clashes.push(`${key} in ${prev} and ${name}`);
        owner.set(id, name);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('every he catalogue has an en twin with the identical key set', () => {
    for (const { name, data } of byName.filter((f) => f.name.includes('.he.') || f.name === 'he.json')) {
      const twin = name === 'he.json' ? 'en.json' : name.replace('.he.', '.en.');
      const other = byName.find((f) => f.name === twin);
      expect(other, `${twin} exists`).toBeDefined();
      expect(Object.keys(other?.data ?? {}).sort(), name).toEqual(Object.keys(data).sort());
    }
  });
});
