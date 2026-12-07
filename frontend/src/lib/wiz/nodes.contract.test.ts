// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../test/fixtures';
import { WIZ_QUERY_TYPE_IDS, type WizQueryTypeId } from './types';

/**
 * R7: the synthetic Wiz node fixtures must not drift from what the backend really asks Wiz for. This test PARSES the GraphQL selections of
 * `backend/graphql/queries.py` (read only) and checks every node of every `wiz.issues.<type>` / `wiz.bulk-single.<type>` fixture against the
 * selection of its type: no field the query does not select, and every selected field present at least once (a `null` counts).
 */
type Sel = Map<string, Sel | null>;

const SOURCE = readFileSync(resolve(process.cwd(), '..', 'backend', 'graphql', 'queries.py'), 'utf-8');

/** `NAME = """ ... """` -> text. */
function queryStrings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of SOURCE.matchAll(/^([A-Z_]+_QUERY) = """([\s\S]*?)"""/gm)) out[m[1] as string] = m[2] as string;
  return out;
}

/** `QUERY_TYPE_MAP`: query type -> the name of its query constant. */
function queryTypeMap(): Record<string, string> {
  const block = /QUERY_TYPE_MAP = \{([\s\S]*?)\n\}/.exec(SOURCE)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/"(\w+)": \((\w+_QUERY), "\w+"\)/g)) out[m[1] as string] = m[2] as string;
  return out;
}

const tokenize = (src: string): string[] =>
  src
    .replace(/#[^\n]*/g, '') // comments
    .match(/\.\.\.|[A-Za-z_][A-Za-z0-9_]*|[{}():$!,[\]=@"'-]/g) ?? [];

/** Parses one `{ ... }` selection starting AFTER its `{`; returns the selection and the index after the closing `}`. */
function parseSelection(tokens: string[], start: number): { sel: Sel; next: number } {
  const sel: Sel = new Map();
  let i = start;
  const merge = (name: string, child: Sel | null) => {
    const prev = sel.get(name);
    if (child && prev) for (const [k, v] of child) prev.set(k, prev.get(k) ?? v);
    else sel.set(name, child ?? prev ?? null);
  };
  while (i < tokens.length && tokens[i] !== '}') {
    const t = tokens[i] as string;
    if (t === '...') {
      // inline fragment `... on Type { fields }`: its fields belong to the parent
      i += 3; // `...`, `on`, TypeName
      const inner = parseSelection(tokens, i + 1);
      for (const [k, v] of inner.sel) merge(k, v);
      i = inner.next;
      continue;
    }
    const name = t;
    i += 1;
    if (tokens[i] === ':') {
      // alias: the RESPONSE key is the alias (`packageName: componentName`)
      i += 2;
    }
    if (tokens[i] === '(') {
      let depth = 0;
      do {
        if (tokens[i] === '(') depth += 1;
        if (tokens[i] === ')') depth -= 1;
        i += 1;
      } while (depth > 0 && i < tokens.length);
    }
    if (tokens[i] === '{') {
      const inner = parseSelection(tokens, i + 1);
      merge(name, inner.sel);
      i = inner.next;
    } else merge(name, null);
  }
  return { sel, next: i + 1 };
}

/** The selection of `nodes { ... }` of a query string. */
function nodeSelection(query: string): Sel {
  const tokens = tokenize(query);
  const at = tokens.findIndex((t, i) => t === 'nodes' && tokens[i + 1] === '{');
  if (at < 0) throw new Error('no nodes selection');
  return parseSelection(tokens, at + 2).sel;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Problems of `value` against `sel` (unknown fields), and the selection paths seen (for the coverage check). */
function check(value: unknown, sel: Sel, path: string, seen: Set<string>, problems: string[]): void {
  if (Array.isArray(value)) {
    for (const v of value) check(v, sel, path, seen, problems);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    if (!sel.has(key)) {
      problems.push(`${here}: not selected by the query`);
      continue;
    }
    seen.add(here);
    const sub = sel.get(key);
    if (sub) check(child, sub, here, seen, problems);
  }
}

const leafPaths = (sel: Sel, prefix = ''): string[] => [...sel].flatMap(([k, v]) => (v ? [`${prefix}${k}`, ...leafPaths(v, `${prefix}${k}.`)] : [`${prefix}${k}`]));

describe('the parser reads queries.py correctly', () => {
  it('finds the 12 query types and a selection for each', () => {
    const map = queryTypeMap();
    expect(Object.keys(map).sort()).toEqual([...WIZ_QUERY_TYPE_IDS].sort());
    const queries = queryStrings();
    for (const [qt, name] of Object.entries(map)) expect(queries[name], `${qt} -> ${name}`).toBeTruthy();
  });

  it('keeps aliases, merges union fragments and reads nested selections', () => {
    const queries = queryStrings();
    const ssc = nodeSelection(queries.SOFTWARE_SUPPLY_CHAIN_QUERY as string);
    expect(ssc.has('packageName')).toBe(true); // alias of componentName
    expect(ssc.has('componentName')).toBe(false);
    const vuln = nodeSelection(queries.VULN_FINDINGS_QUERY as string);
    expect([...(vuln.get('vulnerableAsset') ?? new Map()).keys()].sort()).toEqual(['name', 'subscriptionExternalId', 'subscriptionName', 'type']);
    const issues = nodeSelection(queries.ISSUES_QUERY as string);
    expect([...(issues.get('entitySnapshot') ?? new Map()).keys()]).toContain('kubernetesNamespaceName');
  });
});

describe('synthetic Wiz node fixtures match the field lists of backend/graphql/queries.py', () => {
  const map = queryTypeMap();
  const queries = queryStrings();

  const fixtureNodes = (qt: WizQueryTypeId): Array<{ from: string; nodes: unknown[] }> => [
    { from: `wiz.issues.${qt}`, nodes: (fixtureBody<Record<string, { nodes: unknown[] }>>(`wiz.issues.${qt}`)[qt] as { nodes: unknown[] }).nodes },
    { from: `wiz.bulk-single.${qt}`, nodes: fixtureBody<{ result: { nodes: unknown[] } }>(`wiz.bulk-single.${qt}`).result.nodes },
  ];

  /** Fields the SERVER adds after the fetch: Wiz cannot return the SSC subscription name, `narrow_ssc_to_subscription` (wiz_service.py) stamps it. */
  const serverStamped = (qt: WizQueryTypeId, sel: Sel): Sel => {
    if (qt === 'softwareSupplyChainFindings') sel.get('resource')?.get('subscription')?.set('name', null);
    return sel;
  };

  for (const qt of WIZ_QUERY_TYPE_IDS) {
    it(`${qt}: no unselected field, every selected field present at least once`, () => {
      const sel = serverStamped(qt, nodeSelection(queries[map[qt] as string] as string));
      for (const { from, nodes } of fixtureNodes(qt)) {
        expect(nodes.length, from).toBeGreaterThanOrEqual(3);
        const problems: string[] = [];
        const seen = new Set<string>();
        for (const n of nodes) check(n, sel, '', seen, problems);
        expect(problems, from).toEqual([]);
        expect(leafPaths(sel).filter((p) => !seen.has(p)), `${from}: selected fields no node carries`).toEqual([]);
      }
    });
  }

  it('find-by-id nodes use the same shapes', () => {
    const paged = fixtureBody<{ queryType: WizQueryTypeId; nodes: unknown[] }>('wiz.find-by-id.paged');
    const single = fixtureBody<{ queryType: WizQueryTypeId; nodes: unknown[] }>('wiz.find-by-id.single');
    for (const b of [paged, single]) {
      const sel = nodeSelection(queries[map[b.queryType] as string] as string);
      const problems: string[] = [];
      for (const n of b.nodes) check(n, sel, '', new Set(), problems);
      expect(problems).toEqual([]);
    }
  });
});
