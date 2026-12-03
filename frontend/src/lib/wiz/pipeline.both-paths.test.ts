// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { runImport } from './pipeline';
import { createTestBuildApi, existingFinding, make } from './testkit';
import type { ExistingFinding, ImportInput, ImportPath, WizItem, WizRuleInput } from './types';

/**
 * THE both-paths rule (plan D, risk R2): ONE case table of the exclusion semantics, run through `runImport` with the path `'query'` and with `'bulk'`.
 * Both must keep out EXACTLY the same nodes (built-in filter first, then the user's rules, on the RAW node, real category), whatever the screen did before.
 * The by-id path applies no filter at all (legacy), checked at the end.
 */

const rule = (over: Partial<WizRuleInput> & Pick<WizRuleInput, 'type' | 'operator' | 'pattern'>): WizRuleInput => ({ id: 'r1', active: true, ...over });
const nodeId = (i: WizItem): string => String(i.node.id);

interface Case {
  name: string;
  rules?: WizRuleInput[];
  existing?: ExistingFinding[];
  items: WizItem[];
  /** Ids of the nodes that must be kept out, in any order. */
  excluded: string[];
  /** How many of them the built-in filter takes (the rest are the rules'). */
  builtin?: number;
  created: number;
  updated?: number;
  check?: (r: ReturnType<typeof runImport>) => void;
}

const SA = (email: string) => email;
const CASES: Case[] = [
  {
    name: 'title rule',
    rules: [rule({ type: 'title', operator: 'contains', pattern: '001' })],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')],
    excluded: ['c1'],
    created: 1,
  },
  {
    name: 'category rule uses the REAL category (an issue about a cluster is KSPM)',
    rules: [rule({ type: 'category', operator: 'regex', pattern: '^KSPM$' })],
    items: [make.issue('i1', 'Example finding 001', 'KUBERNETES_CLUSTER'), make.issue('i2', 'Example finding 002', 'SOMETHING_ELSE'), make.cfg('c1', 'Example finding 003', 'example-resource-001')],
    excluded: ['i1'],
    created: 2,
  },
  {
    name: 'category rule on a fixed-category type',
    rules: [rule({ type: 'category', operator: 'contains', pattern: 'secr' })],
    items: [make.secret('s1', 'Example secret 1', '/a/key.pem'), make.cfg('c1', 'Example finding 001', 'example-resource-001')],
    excluded: ['s1'],
    created: 1,
  },
  {
    name: 'title_path pair rule (title AND any path)',
    rules: [rule({ type: 'title_path', operator: 'contains', pattern: 'example secret', path: '.pem' })],
    items: [make.secret('s1', 'Example secret 1', 'src/key.pem'), make.secret('s2', 'Example secret 2', 'src/key.txt'), make.secret('s3', 'Other 3', 'src/other.pem')],
    excluded: ['s1'],
    created: 2,
  },
  {
    name: 'title_resource pair rule',
    rules: [rule({ type: 'title_resource', operator: 'startsWith', pattern: 'example', resource: 'example-resource-00' })],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'other-resource'), make.cfg('c3', 'Different 003', 'example-resource-003')],
    excluded: ['c1'],
    created: 2,
  },
  {
    name: 'title_namespace pair rule (pod namespace, never invented)',
    rules: [rule({ type: 'title_namespace', operator: 'startsWith', pattern: 'example pod', namespace: 'kube-' })],
    items: [make.pod('p1', 'Example pod rule', 'example-pod-001', 'kube-system'), make.pod('p2', 'Example pod rule', 'example-pod-002', 'payments'), make.cfg('c1', 'Example pod rule', 'example-resource-001')],
    excluded: ['p1'],
    created: 1,
  },
  {
    name: 'the same pair rule in the raw wire form (JSON in pattern)',
    rules: [rule({ type: 'title_namespace', operator: 'startsWith', pattern: JSON.stringify({ title: 'example pod', namespace: 'kube-' }) })],
    items: [make.pod('p1', 'Example pod rule', 'example-pod-001', 'kube-system'), make.pod('p2', 'Example pod rule', 'example-pod-002', 'payments')],
    excluded: ['p1'],
    created: 1,
  },
  {
    name: 'built-in: unused Google default service accounts (compute, cloudservices, cloudbuild, appspot, full-path shape)',
    items: [
      make.eapm('e1', SA('example-compute@developer.gserviceaccount.com'), 'DELETE_PRINCIPAL'),
      make.eapm('e2', SA('projects/-/serviceAccounts/example@cloudservices.gserviceaccount.com'), 'DELETE_PRINCIPAL'),
      make.eapm('e3', SA('example@cloudbuild.gserviceaccount.com'), 'DELETE_PRINCIPAL'),
      make.eapm('e4', SA('projects/example-project-001/serviceAccounts/example@appspot.gserviceaccount.com'), 'DELETE_PRINCIPAL'),
      make.eapm('e5', SA('example-compute@developer.gserviceaccount.com'), 'DETACH_POLICY'),
      make.eapm('e6', SA('svc-001@example.com'), 'DELETE_PRINCIPAL'),
    ],
    excluded: ['e1', 'e2', 'e3', 'e4'],
    builtin: 4,
    created: 1, // e5 + e6 share the finding name = one rule-id group
  },
  {
    name: 'built-in reads remediationType case- and space-insensitively and the principal at principal.graphEntity.name',
    items: [make.eapm('e1', 'example@cloudbuild.gserviceaccount.com', ' delete_principal '), make.eapm('e2', 'example@cloudbuild.gserviceaccount.com', null)],
    excluded: ['e1'],
    builtin: 1,
    created: 1,
  },
  {
    name: 'the built-in filter wins when a rule would match as well (counted once, as builtin)',
    rules: [rule({ type: 'title', operator: 'contains', pattern: 'example' })],
    items: [make.eapm('e1', 'example-compute@developer.gserviceaccount.com', 'DELETE_PRINCIPAL'), make.cfg('c1', 'Example finding 001', 'example-resource-001')],
    excluded: ['e1', 'c1'],
    builtin: 1,
    created: 0,
  },
  {
    name: 'an invalid regex is skipped, the other rules still work',
    rules: [rule({ id: 'bad', type: 'title', operator: 'regex', pattern: '(' }), rule({ id: 'good', type: 'title', operator: 'contains', pattern: '002' })],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')],
    excluded: ['c2'],
    created: 1,
  },
  {
    name: 'an EMPTY second value never matches a pair rule',
    rules: [rule({ type: 'title_resource', operator: 'contains', pattern: 'example', resource: '' }), rule({ id: 'raw', type: 'title_resource', operator: 'contains', pattern: JSON.stringify({ title: 'example', resource: '' }) })],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')],
    excluded: [],
    created: 2,
  },
  {
    name: 'inactive and malformed rules are ignored',
    rules: [rule({ type: 'title', operator: 'contains', pattern: 'example', active: false }), rule({ id: 'm', type: 'title_resource', operator: 'contains', pattern: 'example', malformed: true })],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001')],
    excluded: [],
    created: 1,
  },
  {
    name: 'dedupe: a node whose title matches an existing finding (case-insensitive) merges into it, nothing new is created',
    existing: [existingFinding('u1', 'EXAMPLE FINDING 001')],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001')],
    excluded: [],
    created: 0,
    updated: 1,
    check: (r) => {
      expect(r.updates.map((u) => u.uid)).toEqual(['u1']);
      expect((r.updates[0]!.finding.technical as string[])[0]).toContain('example-resource-001');
    },
  },
  {
    name: 'cap: eight resources of one rule become one finding whose resource line is capped (5 + "and N more") with a Reference line',
    items: Array.from({ length: 8 }, (_, i) => make.cfg(`c${i + 1}`, 'Example finding 001', `example-resource-00${i + 1}`)),
    excluded: [],
    created: 1,
    check: (r) => {
      const t = r.created[0]!.technical as string[];
      expect(t[0]).toBe('Resource: example-resource-001, example-resource-002, example-resource-003, example-resource-004, example-resource-005 ועוד 3...');
      expect(t[t.length - 1]).toMatch(/^Reference: /);
      expect((r.created[0]!._resources as string[]).length).toBe(8);
    },
  },
  {
    name: 'rules and dedupe together: the excluded node never reaches the merge',
    rules: [rule({ type: 'title', operator: 'contains', pattern: 'finding 002' })],
    existing: [existingFinding('u1', 'Example finding 001')],
    items: [make.cfg('c1', 'Example finding 001', 'example-resource-001'), make.cfg('c2', 'Example finding 002', 'example-resource-002')],
    excluded: ['c2'],
    created: 0,
    updated: 1,
  },
];

const PATHS: Array<Exclude<ImportPath, 'by-id'>> = ['query', 'bulk'];

describe('both paths exclude exactly the same nodes (query and bulk run one case table)', () => {
  for (const c of CASES) {
    for (const path of PATHS) {
      it(`${path}: ${c.name}`, () => {
        const api = createTestBuildApi();
        const input: ImportInput = { path, items: c.items, existing: c.existing ?? [], rules: c.rules ?? [], subscription: 'sub-001', resolved: null, complete: true };
        const r = runImport(input, api);
        expect(r.excluded.map((e) => nodeId(e.item)).sort(), 'excluded set').toEqual([...c.excluded].sort());
        expect(r.counts.filteredBuiltin, 'builtin count').toBe(c.builtin ?? 0);
        expect(r.counts.filteredRule, 'rule count').toBe(c.excluded.length - (c.builtin ?? 0));
        expect(r.created.length, 'created').toBe(c.created);
        expect(r.counts.updated, 'updated').toBe(c.updated ?? 0);
        // a kept-out node is never handed to a builder or a merger
        const handed = new Set(api.calls.flatMap((x) => x.nodeIds));
        for (const id of c.excluded) expect(handed.has(id), `${id} reached a builder`).toBe(false);
        expect(r.keptCount + r.excluded.length).toBe(c.items.length);
        c.check?.(r);
      });
    }
  }

  it('the two paths give identical exclusion sets on the whole table at once', () => {
    for (const c of CASES) {
      const run = (path: ImportPath) => runImport({ path, items: c.items, existing: c.existing ?? [], rules: c.rules ?? [], subscription: '', resolved: null, complete: true }, createTestBuildApi()).excluded.map((e) => `${nodeId(e.item)}:${e.reason}:${e.ruleId ?? ''}`).sort();
      expect(run('query'), c.name).toEqual(run('bulk'));
    }
  });

  it('by-id applies NO filter (legacy: a direct builder call): the built-in node and the rule-matching node are both built', () => {
    const items = [make.eapm('e1', 'example-compute@developer.gserviceaccount.com', 'DELETE_PRINCIPAL'), make.cfg('c1', 'Example finding 001', 'example-resource-001')];
    const api = createTestBuildApi();
    const r = runImport({ path: 'by-id', items, existing: [existingFinding('u1', 'Example finding 001')], rules: [rule({ type: 'title', operator: 'contains', pattern: 'example' })], subscription: 'sub-001', resolved: null, complete: true }, api);
    expect(r.excluded).toEqual([]);
    expect(r.created).toHaveLength(2);
    expect(r.updates).toEqual([]);
    expect(r.counts).toMatchObject({ imported: 2, filteredBuiltin: 0, filteredRule: 0, updated: 0 });
    expect(api.calls.map((x) => x.fn)).toEqual(['buildSingle', 'buildSingle']);
  });
});
