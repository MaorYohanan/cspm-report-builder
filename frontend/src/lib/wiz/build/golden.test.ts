// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { LegacyFinding } from '../../report/legacy';
import golden from '../__fixtures__/legacy-golden.json';
import { runImport } from '../pipeline';
import type { ExistingFinding, ImportPath, WizItem, WizQueryTypeId, WizResolvedSubscription, WizRuleInput } from '../types';
import { createBuildApi } from './index';

/**
 * RISK R1 (port drift vs `wizi.js`): the golden file is the output of the REAL legacy code (`scripts/gen-wiz-golden.mjs` cuts the builders, the merge
 * helpers, the query-path "import selected" handler and `importSelectedBulkFindings` out of `static/js/src/wizi.js` and runs them in Node on SYNTHETIC nodes).
 * Every case below runs the TypeScript port on the same input and demands deep equality.
 *
 * Normalisation (the only one): the `id` of every finding is dropped on both sides. The legacy ids come from `generateNextId`, the port's are provisional
 * placeholders (`applyImport` assigns the final unique id); everything else, including `_ruleKey`, `_wizSourceId`, `_sourceSubscription`, `_resources`, the
 * `Reference:` lines and key presence (`exception` / `notes` exist only where the legacy builder wrote them), is compared as is.
 *
 * Explicit exceptions (each is a deliberate, documented difference):
 *  - `LEGACY QUIRK` cases: the legacy SECR pre-merge skips a fold when the first SECR finding sits at report index 0 (`!0`); the port folds (see `merge.ts`).
 *  - `BL-74` / EOL appendix cases (a run with end-of-life, inventory or supply-chain nodes): the legacy kept one finding per package and printed component lines;
 *    the port folds packages into the ONE "End of Life" finding (user decision 2026-12-16) and lists rows + `_eolRows` instead of the legacy component lines
 *    (user decision 2026-12-17). Everything that is neither a package finding nor that aggregate must still equal the legacy output, and the aggregate must equal
 *    the legacy one except for its component lines and rows.
 */

type Counts = { imported: number; consolidated: number; updated: number; skipped: number; filtered: number };
type Finding = Record<string, unknown>;
interface Run {
  name: string;
  path: ImportPath;
  items: WizItem[];
  existing: Finding[];
  subscription: string;
  resolved: WizResolvedSubscription | null;
  rules: Array<{ type: WizRuleInput['type']; operator: WizRuleInput['operator']; pattern: string }>;
  expected: { findings: Finding[]; counts: Counts };
}
interface Single {
  queryType: WizQueryTypeId;
  node: WizItem['node'];
  expected: Finding;
}
const { singles, runs } = golden as unknown as { singles: Single[]; runs: Run[] };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const noId = (f: Finding): Finding => {
  const { id: _id, ...rest } = f;
  void _id;
  return rest;
};

/** Runs the port and applies its plan the way `applyImport` does (updates replace in place, consumed findings leave, created ones are appended). */
function runPort(run: Run): { findings: Finding[]; counts: Counts } {
  const existing: ExistingFinding[] = run.existing.map((f, i) => ({ uid: `u${i}`, legacy: clone(f) as unknown as LegacyFinding }));
  const rules: WizRuleInput[] = run.rules.map((r, i) => ({ id: String(i), ...r, active: true }));
  const r = runImport({ path: run.path, items: run.items, existing, rules, subscription: run.subscription, resolved: run.resolved, complete: true }, createBuildApi());
  const updates = new Map(r.updates.map((u) => [u.uid, u.finding]));
  const removed = new Set(r.removedUids);
  const findings = [...existing.filter((e) => !removed.has(e.uid)).map((e) => updates.get(e.uid) ?? e.legacy), ...r.created] as unknown as Finding[];
  return { findings, counts: { imported: r.counts.imported, consolidated: r.counts.consolidated, updated: r.counts.updated, skipped: r.counts.skipped, filtered: r.counts.filteredBuiltin + r.counts.filteredRule } };
}

describe('golden corpus', () => {
  it('has the size the report claims (regenerate with: node scripts/gen-wiz-golden.mjs)', () => {
    expect(singles.length).toBeGreaterThanOrEqual(150);
    expect(runs.length).toBeGreaterThanOrEqual(140);
    expect(runs.filter((r) => r.path === 'query').length).toBeGreaterThan(60);
    expect(runs.filter((r) => r.path === 'bulk').length).toBeGreaterThan(60);
  });
  it('covers every query type', () => {
    for (const qt of ['issues', 'configurationFindings', 'vulnerabilityFindings', 'hostConfigurationRuleAssessments', 'dataFindingsV2', 'secretInstances', 'excessiveAccessFindings', 'networkExposures', 'inventoryFindings', 'endOfLifeFindings', 'softwareSupplyChainFindings', 'malwareFindings']) {
      expect(singles.some((s) => s.queryType === qt), qt).toBe(true);
    }
  });
});

describe('buildSingle equals the legacy import*Finding for every node (the by-id path)', () => {
  const api = createBuildApi();
  singles.forEach((s, i) => {
    it(`#${i} ${s.queryType} ${String(s.node.id)}`, () => {
      const built = api.buildSingle(s.queryType, s.node, { path: 'by-id', subscription: '', resolved: null });
      expect(noId(clone(built) as unknown as Finding)).toEqual(noId(s.expected));
    });
  });
});

describe('runImport + createBuildApi equals the legacy import (the whole report after the run)', () => {
  for (const run of runs) {
    const quirk = run.name.includes('LEGACY QUIRK');
    const hasSsc = run.items.some((i) => i.queryType === 'softwareSupplyChainFindings');
    // the query path leaves inventory nodes as findings of their own (only the bulk path folds them into the aggregate)
    const touchesEol = hasSsc || run.items.some((i) => i.queryType === 'endOfLifeFindings' || (i.queryType === 'inventoryFindings' && run.path === 'bulk'));
    it(`${run.path}: ${run.name}`, () => {
      const got = runPort(run);
      if (touchesEol) {
        // BL-74 / EOL appendix deviation: the combined "End of Life" finding lists rows (+ `_eolRows`) instead of the legacy component lines, and supply-chain
        // packages fold into it. Everything else must still be the legacy output.
        const isComponentLine = (l: string): boolean => l.startsWith('- ');
        const isPackage = (f: Finding): boolean => ((f.technical as string[] | undefined) ?? []).some((l) => l.startsWith('Package: '));
        const isAggregate = (f: Finding): boolean => f.title === 'רכיבים בסוף חיים (End of Life)';
        const rest = (list: Finding[]): Finding[] => list.filter((f) => !isPackage(f) && !isAggregate(f)).map(noId);
        expect(rest(got.findings.map(clone))).toEqual(rest(run.expected.findings));
        const aggregate = got.findings.filter(isAggregate);
        const legacyAggregates = run.expected.findings.filter(isAggregate);
        expect(aggregate).toHaveLength(Math.max(1, legacyAggregates.length)); // a run can start with an End of Life finding the import does not merge into (query path)
        expect(got.findings.some(isPackage)).toBe(false);
        const legacy = legacyAggregates;
        if (!hasSsc && legacy.length === 1) {
          // same finding but for its component lines and the rows: title, severity, description, impact, recs, owner, Subscription / Reference lines (in order)
          const strip = (f: Finding): Finding => {
            const { _eolRows: _r, technical, ...others } = noId(f);
            void _r;
            return { ...others, technical: ((technical as string[]) ?? []).filter((l) => !isComponentLine(l)) };
          };
          expect(strip(clone(aggregate[0]!))).toEqual(strip(legacy[0]!));
        }
        for (const item of run.items.filter((i) => i.queryType === 'softwareSupplyChainFindings')) {
          const n = item.node as Record<string, unknown>;
          if (!n.packageName && !n.name) continue; // a package without any name has no row (the legacy single builder titled it "Software Package")
          const rows = (aggregate.at(-1)!._eolRows as Array<{ component: string; version: string }>) ?? [];
          expect(rows.some((r) => r.component === String(n.packageName || n.name || '') && r.version === String(n.packageVersion || '')), String(n.packageName)).toBe(true);
        }
        return;
      }
      if (quirk) {
        // the port folds the twins the legacy loop leaves alone: one finding fewer, with both paths
        const dup = got.findings.filter((f) => String(f.title).toLowerCase() === 'dup a');
        expect(dup).toHaveLength(1);
        expect((dup[0]?.technical as string[]).some((l) => l.startsWith('Affected Paths (2)'))).toBe(true);
        expect(got.findings).toHaveLength(run.expected.findings.length - 1);
        return;
      }
      expect(got.counts).toEqual(run.expected.counts);
      expect(got.findings.map(noId).map(clone)).toEqual(run.expected.findings.map(noId));
    });
  }
});
