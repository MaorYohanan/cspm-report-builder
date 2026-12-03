// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { runImport } from '../pipeline';
import { existingFinding, make } from '../testkit';
import type { ExistingFinding, WizItem, WizRuleInput } from '../types';
import { createBuildApi } from './index';

/** R5 with the REAL builders: 3,000 raw nodes (the node mix of `pipeline.perf.test.ts`) through classify + the pipeline + `createBuildApi()` in under 300 ms. */

function nodes3000(): WizItem[] {
  const out: WizItem[] = [];
  for (let i = 0; i < 1000; i += 1) out.push(make.cfg(`c${i}`, `Example finding ${String(i % 200).padStart(3, '0')}`, `example-resource-${i}`)); // 200 rules, 5 resources each
  for (let i = 0; i < 700; i += 1) out.push(make.issue(`i${i}`, `Example issue ${i % 150}`, i % 7 === 0 ? 'KUBERNETES_CLUSTER' : 'VIRTUAL_MACHINE', `example-resource-${i}`));
  for (let i = 0; i < 600; i += 1) out.push(make.vuln(`v${i}`, `CVE-2026-${i % 40}`, `example-resource-${i}`));
  for (let i = 0; i < 400; i += 1) out.push(make.secret(`s${i}`, `Example secret ${i % 30}`, `src/key-${i}.pem`));
  for (let i = 0; i < 300; i += 1) out.push(make.eapm(`e${i}`, i % 3 === 0 ? `example-${i}@cloudbuild.gserviceaccount.com` : `svc-${i}@example.com`, i % 2 === 0 ? 'DELETE_PRINCIPAL' : 'DETACH_POLICY'));
  return out;
}

const RULES: WizRuleInput[] = [
  { id: '1', type: 'title', operator: 'contains', pattern: 'finding 1', active: true },
  { id: '2', type: 'title', operator: 'regex', pattern: '^example issue (1|2)\\d$', active: true },
  { id: '3', type: 'category', operator: 'regex', pattern: '^KSPM$', active: true },
  { id: '4', type: 'title_path', operator: 'contains', pattern: 'example secret', path: 'key-1', active: true },
  { id: '5', type: 'title_resource', operator: 'startsWith', pattern: 'cve', resource: 'example-resource-9', active: true },
];

const best = <T>(runs: number, fn: () => T): { ms: number; result: T } => {
  let ms = Infinity;
  let result!: T;
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    result = fn();
    ms = Math.min(ms, performance.now() - t0);
  }
  return { ms, result };
};

describe('3,000 nodes through the real builders', () => {
  const items = nodes3000();
  const existing: ExistingFinding[] = Array.from({ length: 300 }, (_, i) => existingFinding(`u${i}`, `Existing finding ${i}`));
  const api = createBuildApi();
  for (const path of ['query', 'bulk'] as const) {
    it(`${path}: classify + runImport + createBuildApi() in under 300 ms`, () => {
      const go = () => runImport({ path, items, existing, rules: RULES, subscription: 'sub-001', resolved: null, complete: true }, api);
      go(); // warm-up (JIT, regex cache)
      const { ms, result } = best(3, go);
      console.info(`[perf] ${path}: ${ms.toFixed(0)} ms for ${items.length} nodes -> ${result.created.length} created, ${result.updates.length} updated`);
      expect(result.created.length).toBeGreaterThan(100);
      expect(result.counts.filteredBuiltin).toBeGreaterThan(0);
      expect(result.counts.filteredRule).toBeGreaterThan(0);
      expect(ms, `${path} took ${ms.toFixed(0)} ms`).toBeLessThan(300);
    });
  }

  it('worst case: 3,000 nodes that are all different rules (3,000 built findings, nothing consolidated) in under 300 ms', () => {
    const distinct: WizItem[] = Array.from({ length: 3000 }, (_, i) => make.cfg(`d${i}`, `Distinct finding ${i}`, `example-resource-${i}`));
    const go = () => runImport({ path: 'bulk', items: distinct, existing, rules: [], subscription: 'sub-001', resolved: null, complete: true }, api);
    go();
    const { ms, result } = best(3, go);
    console.info(`[perf] worst case: ${ms.toFixed(0)} ms for ${distinct.length} distinct rules -> ${result.created.length} created`);
    expect(result.created).toHaveLength(3000);
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(300);
  });
});
