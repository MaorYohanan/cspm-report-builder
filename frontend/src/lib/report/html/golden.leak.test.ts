/**
 * Leak guard over the report-HTML fixtures (project rule: no real data in fixtures, the repository is public; see `__fixtures__/README.md`).
 * The three files are read as TEXT (the oracle is about 11.7 MB; nothing is parsed or normalised here).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILES = ['corpus.json', 'corpus-big.json', 'legacy-golden.json'] as const;
const text = (name: string) => readFileSync(resolve(process.cwd(), 'src/lib/report/html/__fixtures__', name), 'utf8');

/**
 * Hosts that may appear: the synthetic ones, the XML namespace of the SVG chart / evidence image, the loopback of the capture server (console-warning stack
 * traces of the version-PDF scenarios) and `x` (the placeholder host of an invalid-evidence unit vector, `http://x/y.png`).
 */
const ALLOWED_HOST = /^(?:(?:[a-z0-9-]+\.)*example\.(?:com|org)|app\.wiz\.io|www\.w3\.org|127\.0\.0\.1|x)$/i;
const ALLOWED_UUID = /^aaaaaaaa-0000-4000-8000-00000000000\d$/i;

const unique = (xs: Iterable<string>) => [...new Set(xs)];

describe.each(FILES)('fixture leak guard: %s', (name) => {
  const body = text(name);

  it('has no e-mail address other than @example.com, and no gov.il', () => {
    const emails = unique([...body.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)].map((m) => m[0]));
    expect(emails.filter((e) => !/@example\.com$/i.test(e))).toEqual([]);
    expect(body.toLowerCase()).not.toContain('gov.il');
  });

  it('has no host other than example.com / example.org (sub-domains included), app.wiz.io (the synthetic Wiz link shape) and the SVG namespace', () => {
    const hosts = unique([...body.matchAll(/\b(?:https?|ftp):\/\/(?:[^\s/"'\\<>@]*@)?([A-Za-z0-9.-]+)/g)].map((m) => m[1] as string));
    expect(hosts.filter((h) => !ALLOWED_HOST.test(h))).toEqual([]);
  });

  it('has no UUID other than the synthetic aaaaaaaa-0000-4000-8000-00000000000N', () => {
    const uuids = unique([...body.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi)].map((m) => m[0]));
    expect(uuids.filter((u) => !ALLOWED_UUID.test(u))).toEqual([]);
  });

  it('has no database path and no secret environment variable (GOOGLE_ / WIZI_ / GEMINI_)', () => {
    expect(body).not.toMatch(/instance[\\/]+app\.db/i);
    expect(body).not.toMatch(/\b(?:GOOGLE|WIZI|GEMINI)_[A-Z0-9_]+/);
  });

  it('has no private-looking address or token shape', () => {
    expect(body).not.toMatch(/\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?:\.\d{1,3})?\b/);
    expect(body).not.toMatch(/\bAKIA[0-9A-Z]{16}\b/);
    expect(body).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    expect(body).not.toMatch(/\beyJ[A-Za-z0-9_-]{20,}\./); // a JWT
  });
});

describe('fixture leak guard: the corpus names are synthetic', () => {
  // an explicit allowlist: the Example names plus the deliberately odd values of the edge cases (HTML characters, the replacer pitfalls, padding)
  const ALLOWED_NAMES = new Set([
    'Example Client Ltd', 'Example Security Team', 'Example Consultant', 'Example Org',
    'Client $& <Ltd>', 'Team $1 & Co', '$& & co', 'Only a client', 'padded', 'Org', 'A&B <c> "d" $&', '<Team> & "Co" $&', 'Cons <&> $`', 'Org <&> "q" $1',
  ]);
  it('every client / team / consultant / org name of the corpus is on the allowlist', () => {
    const corpus = JSON.parse(text('corpus.json')) as { cases: Array<{ id: string; snapshot: { meta: Record<string, unknown> } }> };
    const bad: string[] = [];
    for (const c of corpus.cases) {
      for (const key of ['client', 'teamName', 'consultant', 'orgName'] as const) {
        const v = String(c.snapshot.meta[key] ?? '').trim();
        if (v && !ALLOWED_NAMES.has(v)) bad.push(`${c.id}.${key}=${v}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
