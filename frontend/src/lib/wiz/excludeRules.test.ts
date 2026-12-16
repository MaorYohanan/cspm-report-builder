// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import vectors from './__fixtures__/extract-vectors.json';
import { getWiziItemPaths, isExcludedByRules, matchRule, parseRulePair, WIZ_PAIR_KEYS } from './excludeRules';
import { itemCategory, itemNamespace, itemPaths, itemResourceName, itemTitle } from './extract';
import type { WizNode, WizQueryTypeId, WizRuleInput, WizRuleOperator, WizRuleType } from './types';

/** A rule as the API / the legacy cache holds it. */
interface WireRule {
  id: number;
  field: string;
  operator: string;
  pattern: string;
  active: boolean;
}
const data = vectors as unknown as {
  rules: WireRule[];
  nodes: Array<{ source: string; queryType: WizQueryTypeId; node: WizNode; ruleMatches: boolean[] }>;
  matchVectors: Array<{ rule: WireRule; title: string; namespace: string | null; expected: boolean }>;
};

/** Wire rule -> the RAW shape the matcher also reads (`pattern` keeps the JSON, no second field). */
const rawOf = (r: WireRule): WizRuleInput => ({ id: String(r.id), type: r.field as WizRuleType, operator: r.operator as WizRuleOperator, pattern: r.pattern, active: r.active });

/** Wire rule -> the structured shape of `FilterRuleLive` (first pattern in `pattern`, second in `path | resource | namespace`; an unreadable pair is `malformed`). */
function structuredOf(r: WireRule): WizRuleInput {
  const base = rawOf(r);
  const key = WIZ_PAIR_KEYS[r.field as keyof typeof WIZ_PAIR_KEYS];
  if (!key) return base;
  try {
    const p = JSON.parse(r.pattern) as Record<string, unknown>;
    if (typeof p.title === 'string' && typeof p[key] === 'string') return { ...base, pattern: p.title, [key]: p[key] };
  } catch {
    /* fall through */
  }
  return { ...base, malformed: true };
}

const subjectOfNode = (v: { queryType: WizQueryTypeId; node: WizNode }) => ({
  title: itemTitle(v.node, v.queryType),
  category: itemCategory(v.node, v.queryType),
  paths: itemPaths(v.node),
  resource: itemResourceName(v.node, v.queryType),
  namespace: itemNamespace(v.node, v.queryType),
});

describe('oracle: every rule x every synthetic node equals ExcludeMatcher.matches_values (Python)', () => {
  for (const shape of ['raw wire shape', 'structured shape'] as const) {
    it(`${shape}`, () => {
      let hits = 0;
      data.rules.forEach((wire, ri) => {
        const rule = shape === 'raw wire shape' ? rawOf(wire) : structuredOf(wire);
        for (const v of data.nodes) {
          const s = subjectOfNode(v);
          const got = matchRule(rule, s) && rule.active;
          expect(got, `rule ${wire.id} (${wire.field}/${wire.operator}) on ${v.source}`).toBe(v.ruleMatches[ri]);
          if (got) hits += 1;
        }
      });
      expect(hits).toBeGreaterThan(15);
    });
  }
});

describe('shared vectors of tests/test_pod_namespace.py (MATCH_VECTORS, title_namespace)', () => {
  it('has all 13 vectors', () => expect(data.matchVectors).toHaveLength(13));
  for (const [i, v] of data.matchVectors.entries()) {
    it(`#${i + 1} ${v.rule.operator} ${v.namespace ?? '(no namespace)'} -> ${String(v.expected)}`, () => {
      for (const rule of [rawOf(v.rule), structuredOf(v.rule)]) {
        expect(isExcludedByRules([rule], v.title, 'CSPM', [], 'some-resource', v.namespace)).toBe(v.expected);
        expect(parseRulePair(rule)?.second).toBeTruthy(); // parseRulePair understands the namespace field in both shapes
      }
    });
  }
});

describe('multi-value pair rules (twin of tests/test_multi_value_filter_rules.py)', () => {
  const TITLE = 'Private Key in Certificates and Keys';
  const kubelet = '/var/lib/kubelet/pki/kubelet-server-';
  const efs = '/var/amazon/efs/privateKey.pem';
  const wire = (type: WizRuleType, operator: WizRuleOperator, title: string, second: unknown): WizRuleInput => ({ type, operator, pattern: JSON.stringify({ title, [WIZ_PAIR_KEYS[type as keyof typeof WIZ_PAIR_KEYS]]: second }), active: true });
  const values = [
    { operator: 'contains', value: kubelet },
    { operator: 'contains', value: efs },
  ];
  const rule = wire('title_path', 'contains', TITLE, values);

  it('matches when ANY path of the finding matches ANY value, and the title still has to match', () => {
    expect(isExcludedByRules([rule], TITLE, 'SECR', [`${kubelet}2026.pem`], null)).toBe(true);
    expect(isExcludedByRules([rule], TITLE, 'SECR', ['/etc/ssl/other.pem', efs], null)).toBe(true);
    expect(isExcludedByRules([rule], TITLE, 'SECR', ['/etc/ssl/other.pem'], null)).toBe(false);
    expect(isExcludedByRules([rule], TITLE, 'SECR', [], null)).toBe(false);
    expect(isExcludedByRules([rule], 'Something else', 'SECR', [efs], null)).toBe(false);
  });

  it('each value uses its own method; the title uses the rule method', () => {
    const mixed = wire('title_path', 'contains', TITLE, [
      { operator: 'startsWith', value: '/var/lib' },
      { operator: 'regex', value: '\\.pem$' },
      { operator: 'contains', value: '/zzz/' },
    ]);
    expect(isExcludedByRules([mixed], TITLE, 'SECR', ['/var/lib/x.txt'], null)).toBe(true);
    expect(isExcludedByRules([mixed], TITLE, 'SECR', ['/opt/key.PEM'], null)).toBe(true);
    expect(isExcludedByRules([mixed], TITLE, 'SECR', ['/opt/a/zzz/b'], null)).toBe(true);
    expect(isExcludedByRules([mixed], TITLE, 'SECR', ['/opt/key.txt'], null)).toBe(false);
    expect(isExcludedByRules([mixed], TITLE, 'SECR', ['/x/var/lib/y'], null)).toBe(false); // startsWith is not contains
    const startsTitle = wire('title_path', 'startsWith', 'private key', [{ operator: 'contains', value: '.pem' }]);
    expect(isExcludedByRules([startsTitle], 'Private Key found', 'SECR', ['/a/b.pem'], null)).toBe(true);
    expect(isExcludedByRules([startsTitle], 'A Private Key found', 'SECR', ['/a/b.pem'], null)).toBe(false);
  });

  it('works for resource and namespace rules', () => {
    const res = wire('title_resource', 'contains', 't', [{ operator: 'contains', value: 'nomatch' }, { operator: 'startsWith', value: 'role' }]);
    expect(isExcludedByRules([res], 't', 'c', [], 'role-x')).toBe(true);
    expect(isExcludedByRules([res], 't', 'c', [], 'zzz')).toBe(false);
    const ns = wire('title_namespace', 'contains', 't', [{ operator: 'regex', value: '^kube-' }, { operator: 'contains', value: 'prod' }]);
    expect(isExcludedByRules([ns], 't', 'c', [], null, 'prod-1')).toBe(true);
    expect(isExcludedByRules([ns], 't', 'c', [], null, 'dev')).toBe(false);
    expect(isExcludedByRules([ns], 't', 'c', [], null, null)).toBe(false);
  });

  it('reads the structured `seconds` field exactly like the wire list', () => {
    const structured: WizRuleInput = { type: 'title_path', operator: 'contains', pattern: TITLE, path: kubelet, seconds: values as WizRuleInput['seconds'], active: true };
    expect(isExcludedByRules([structured], TITLE, 'SECR', [efs], null)).toBe(true);
    expect(parseRulePair(structured)?.seconds).toEqual(values);
    expect(parseRulePair(rule)?.seconds).toEqual(values);
    // a legacy single value takes the rule's method
    expect(parseRulePair(wire('title_path', 'regex', 't', 'x$'))?.seconds).toEqual([{ operator: 'regex', value: 'x$' }]);
  });

  it.each([
    ['empty list', []],
    ['missing value', [{ operator: 'contains' }]],
    ['unknown method', [{ operator: 'nope', value: 'x' }]],
    ['blank value', [{ operator: 'contains', value: ' ' }]],
    ['extra key', [{ operator: 'contains', value: 'x', extra: 1 }]],
    ['not an object', ['x']],
    ['over 20 values', Array.from({ length: 21 }, () => ({ operator: 'contains', value: 'x' }))],
  ])('a malformed list (%s) matches nothing, like the server skipping it', (_name, bad) => {
    const r = wire('title_path', 'contains', TITLE, bad);
    expect(parseRulePair(r)).toBeNull();
    expect(isExcludedByRules([r], TITLE, 'SECR', [efs, 'x'], null)).toBe(false);
  });

  it('an invalid regex in ONE value makes the whole rule match nothing (the server skips the rule), without throwing', () => {
    const r = wire('title_path', 'contains', TITLE, [{ operator: 'regex', value: '(' }, { operator: 'contains', value: efs }]);
    expect(isExcludedByRules([r], TITLE, 'SECR', [efs], null)).toBe(false);
    expect(isExcludedByRules([r], TITLE, 'SECR', ['/other'], null)).toBe(false);
  });
});

describe('legacy quirks the port keeps', () => {
  const pair = (type: WizRuleType, title: string, second: string, operator: WizRuleOperator = 'contains'): WizRuleInput => ({ type, operator, pattern: JSON.stringify({ title, [WIZ_PAIR_KEYS[type as keyof typeof WIZ_PAIR_KEYS]]: second }), active: true });

  it('an EMPTY second value never matches a pair rule (the legacy JSON parser refuses an empty second pattern)', () => {
    expect(parseRulePair(pair('title_resource', 'pod', ''))).toBeNull();
    expect(isExcludedByRules([pair('title_resource', 'pod', '')], 'Pod x', 'CSPM', [], 'web-1')).toBe(false);
    const structured: WizRuleInput = { type: 'title_resource', operator: 'contains', pattern: 'pod', resource: '', active: true };
    expect(isExcludedByRules([structured], 'Pod x', 'CSPM', [], 'web-1')).toBe(false);
  });

  it('an item with no resource / no path / no namespace never matches a pair rule, whatever the pattern', () => {
    expect(isExcludedByRules([pair('title_resource', 'pod', '.*', 'regex')], 'Pod x', 'CSPM', [], null)).toBe(false);
    expect(isExcludedByRules([pair('title_path', 'secret', '.*', 'regex')], 'Secret', 'CSPM', [], 'x')).toBe(false);
    expect(isExcludedByRules([pair('title_namespace', 'pod', '.*', 'regex')], 'Pod x', 'CSPM', [], 'x', null)).toBe(false);
    expect(isExcludedByRules([pair('title_namespace', 'pod', '.*', 'regex')], 'Pod x', 'CSPM', [], 'x', '')).toBe(false);
  });

  it('an invalid regex is skipped (matches nothing) and does not stop the other rules', () => {
    const bad: WizRuleInput = { type: 'title', operator: 'regex', pattern: '(', active: true };
    const good: WizRuleInput = { type: 'title', operator: 'contains', pattern: 'pod', active: true };
    expect(isExcludedByRules([bad], 'Pod x', 'CSPM', [], null)).toBe(false);
    expect(isExcludedByRules([bad, good], 'Pod x', 'CSPM', [], null)).toBe(true);
    expect(isExcludedByRules([{ ...bad, type: 'title_resource', pattern: JSON.stringify({ title: '(', resource: 'x' }) }], '(', 'CSPM', [], 'x')).toBe(false);
  });

  it('inactive rules are ignored; an unknown operator and a malformed rule match nothing', () => {
    const r: WizRuleInput = { type: 'title', operator: 'contains', pattern: 'pod', active: false };
    expect(isExcludedByRules([r], 'Pod x', 'CSPM', [], null)).toBe(false);
    expect(isExcludedByRules([{ ...r, active: true, operator: 'equals' as WizRuleOperator }], 'Pod x', 'CSPM', [], null)).toBe(false);
    expect(isExcludedByRules([{ ...r, active: true, malformed: true }], 'Pod x', 'CSPM', [], null)).toBe(false);
  });

  it('matching is case-insensitive on both sides, startsWith / contains / regex behave as documented', () => {
    const mk = (operator: WizRuleOperator, pattern: string): WizRuleInput => ({ type: 'title', operator, pattern, active: true });
    expect(isExcludedByRules([mk('startsWith', 'POD ')], 'pod x', 'C', [], null)).toBe(true);
    expect(isExcludedByRules([mk('startsWith', 'x')], 'pod x', 'C', [], null)).toBe(false);
    expect(isExcludedByRules([mk('contains', 'D X')], 'pod x', 'C', [], null)).toBe(true);
    expect(isExcludedByRules([mk('regex', '^POD')], 'pod x', 'C', [], null)).toBe(true);
    expect(isExcludedByRules([mk('regex', 'x$')], 'POD X', 'C', [], null)).toBe(true);
  });

  it('category rules match the category passed in; a legacy path rule matches ANY path', () => {
    const cat: WizRuleInput = { type: 'category', operator: 'regex', pattern: '^(KSPM|EAPM)$', active: true };
    expect(isExcludedByRules([cat], 't', 'EAPM', [], null)).toBe(true);
    expect(isExcludedByRules([cat], 't', 'CSPM', [], null)).toBe(false);
    expect(isExcludedByRules([cat], 't', '', [], null)).toBe(false); // the legacy single-query DISPLAY passed '' and so never hid a row by category
    const path: WizRuleInput = { type: 'path', operator: 'startsWith', pattern: '/etc', active: true };
    expect(isExcludedByRules([path], 't', 'C', ['/tmp/a', '/ETC/b'], null)).toBe(true);
    expect(isExcludedByRules([path], 't', 'C', [], null)).toBe(false);
  });

  it('a title_path rule needs the title AND any one path', () => {
    const r = pair('title_path', 'secret', '.pem');
    expect(isExcludedByRules([r], 'Secret', 'C', ['/a', '/b.PEM'], null)).toBe(true);
    expect(isExcludedByRules([r], 'Secret', 'C', ['/a'], null)).toBe(false);
    expect(isExcludedByRules([r], 'Other', 'C', ['/b.pem'], null)).toBe(false);
  });

  it('getWiziItemPaths is the legacy name of itemPaths', () => {
    expect(getWiziItemPaths({ path: '/a', fileDetails: { path: '/c' } })).toEqual(['/a', '/c']);
    expect(getWiziItemPaths(null)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ legacy vs port: the REAL exclude_rules.js, imports stripped */
interface LegacyModule {
  isExcludedByRules(title: string, category: string, paths: string[] | undefined, resource: string | null | undefined, namespace?: string | null): boolean;
  parseRulePair(rule: unknown): { title: string; second: string } | null;
  getWiziItemPaths(item: unknown): string[];
  __setRules(rules: unknown[]): void;
}
/** `static/js/src/exclude_rules.js` without its `import` lines (it touches the DOM only inside functions), `export`s dropped, plus a rules setter. Same trick as tests/test_pod_namespace.py:315-340. */
function loadLegacy(): LegacyModule {
  const src = readFileSync(resolve(process.cwd(), 'src', 'test', 'legacy-oracle', 'exclude_rules.legacy.js.txt'), 'utf-8');
  const body = src
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('import '))
    .join('\n')
    .replace(/^export (function|var) /gm, '$1 ');
  return new Function(`${body}\nreturn { isExcludedByRules: isExcludedByRules, parseRulePair: parseRulePair, getWiziItemPaths: getWiziItemPaths, __setRules: function (r) { _rules = r; } };`)() as LegacyModule;
}

describe('legacy parity: exclude_rules.js vs the port on a case table', () => {
  const legacy = loadLegacy();
  const toLegacy = (r: WizRuleInput): unknown => {
    const key = WIZ_PAIR_KEYS[r.type as keyof typeof WIZ_PAIR_KEYS];
    if (!key) return { id: r.id, field: r.type, operator: r.operator, pattern: r.pattern, active: r.active };
    const second = r[key];
    const pattern = typeof second === 'string' ? JSON.stringify({ title: r.pattern, [key]: second }) : r.pattern; // raw shape: already JSON
    return { id: r.id, field: r.type, operator: r.operator, pattern, active: r.active };
  };

  const rule = (type: WizRuleType, operator: WizRuleOperator, pattern: string, second?: string, active = true): WizRuleInput => {
    const key = WIZ_PAIR_KEYS[type as keyof typeof WIZ_PAIR_KEYS];
    return { type, operator, pattern, active, ...(key && second !== undefined ? { [key]: second } : {}) };
  };
  const rules: WizRuleInput[] = [
    rule('title', 'contains', 'pod'),
    rule('title', 'startsWith', 'Pod should'),
    rule('title', 'regex', '^pod .* mount$'),
    rule('title', 'regex', '('),
    rule('title', 'contains', 'pod', undefined, false),
    rule('category', 'contains', 'cspm'),
    rule('category', 'regex', '^eapm$'),
    rule('path', 'startsWith', '/etc'),
    rule('path', 'regex', '\\.pem$'),
    rule('title_resource', 'contains', 'pod', 'web'),
    rule('title_resource', 'startsWith', 'pod', 'web-'),
    rule('title_resource', 'regex', '^pod', 'web-\\d+$'),
    rule('title_resource', 'contains', 'pod', ''),
    rule('title_path', 'contains', 'secret', '.pem'),
    rule('title_path', 'regex', 'secret', '(\\.pem|\\.key)$'),
    rule('title_namespace', 'startsWith', 'pod should', 'kube-system'),
    rule('title_namespace', 'contains', 'pod', 'DYNA'),
    rule('title_namespace', 'regex', '^pod', '^(kube-system|dynatrace)$'),
    { type: 'title_resource', operator: 'contains', pattern: JSON.stringify({ title: 'pod', resource: 'web' }), active: true },
    { type: 'title_namespace', operator: 'contains', pattern: 'not json', active: true },
    { type: 'title', operator: 'equals' as WizRuleOperator, pattern: 'pod', active: true },
  ];
  const subjects: Array<{ title: string; category: string; paths: string[]; resource: string | null; namespace: string | null }> = [
    { title: 'Pod should not mount', category: 'CSPM', paths: [], resource: 'web-1', namespace: 'kube-system' },
    { title: 'Pod should not be created with sensitive host file system mount', category: 'CSPM', paths: [], resource: 'db-1', namespace: 'dynatrace' },
    { title: 'Pod x', category: 'EAPM', paths: [], resource: null, namespace: null },
    { title: 'Secret found', category: 'SECR', paths: ['/etc/key.pem', '/tmp/b'], resource: 'repo', namespace: null },
    { title: 'Secret found', category: 'SECR', paths: [], resource: 'repo', namespace: 'x' },
    { title: 'Other', category: 'CSPM', paths: ['/ETC/conf'], resource: 'WEB-22', namespace: '' },
    { title: '', category: '', paths: [], resource: '', namespace: null },
  ];

  it('agrees on every single rule x subject (and on the whole list at once)', () => {
    let hits = 0;
    for (const r of rules) {
      legacy.__setRules([toLegacy(r)]);
      for (const s of subjects) {
        const want = legacy.isExcludedByRules(s.title, s.category, s.paths, s.resource, s.namespace);
        expect(isExcludedByRules([r], s.title, s.category, s.paths, s.resource, s.namespace), `${r.type}/${r.operator}/${r.pattern} on "${s.title}"`).toBe(want);
        if (want) hits += 1;
      }
    }
    legacy.__setRules(rules.map(toLegacy));
    for (const s of subjects) expect(isExcludedByRules(rules, s.title, s.category, s.paths, s.resource, s.namespace)).toBe(legacy.isExcludedByRules(s.title, s.category, s.paths, s.resource, s.namespace));
    expect(hits).toBeGreaterThan(20);
  });

  it('parseRulePair and getWiziItemPaths agree with the legacy functions', () => {
    for (const r of rules) {
      const l = legacy.parseRulePair(toLegacy(r));
      const p = r.type in WIZ_PAIR_KEYS ? parseRulePair(r) : null;
      expect(p && { title: p.title, second: p.second }, `${r.type}/${r.pattern}`).toEqual(l); // the legacy function knows one second pattern; `seconds` is the extension
    }
    for (const item of [null, {}, { path: '/a' }, { filePath: '/b', fileDetails: { path: '/c' } }, { path: '', fileDetails: null }, { path: 5 }]) {
      expect(getWiziItemPaths(item as WizNode | null)).toEqual(legacy.getWiziItemPaths(item));
    }
  });
});
