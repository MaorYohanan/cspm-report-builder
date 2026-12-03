/**
 * Parity test: the TypeScript port (memoryMatch.ts) against the LEGACY module static/js/src/memory-match.js.
 *
 * Loading mechanism: the legacy file is plain ESM whose only import is `./state.js` (a plain object, no
 * import-time DOM/network access), and every pure function is exported, so it is loaded with a native dynamic
 * `import()` of its relative path (vite-node transforms it like any source file; nothing is stubbed and the
 * legacy file is not edited). `dropMemoryEntry` (the one legacy function with the pair computation) is driven
 * with a stubbed global `fetch`, and the DELETE bodies it sends are compared with `dropEntryPairs`.
 * All inputs are synthetic.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyMemoryToFindings,
  buildRuleKey,
  computeUnmatchedEntries,
  dropEntryPairs,
  memoryEntriesToList,
  memorySubscriptionsForRemove,
  memorySubscriptionsForSave,
  norm,
  type MemoryEntryLike,
  type MemoryFindingLike,
  type UnmatchedScope,
} from './memoryMatch';

// The legacy file is untyped JS (TS7016 under strict): the module is typed structurally just below.
// @ts-expect-error untyped legacy ESM, loaded for parity only
const legacyModule: unknown = await import('../../../../static/js/src/memory-match.js');

interface Legacy {
  norm: typeof norm;
  buildRuleKey: typeof buildRuleKey;
  memorySubscriptionsForSave: typeof memorySubscriptionsForSave;
  memorySubscriptionsForRemove: typeof memorySubscriptionsForRemove;
  memoryEntriesToList: typeof memoryEntriesToList;
  applyMemoryToFindings: typeof applyMemoryToFindings;
  computeUnmatchedEntries: typeof computeUnmatchedEntries;
  dropMemoryEntry: (productId: string, entry: unknown) => Promise<unknown>;
}
const legacy = legacyModule as Legacy;

afterEach(() => {
  vi.unstubAllGlobals();
});

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A synthetic memory map: key = `subscription::title` (lower-cased, like the server). */
type Mem = Record<string, MemoryEntryLike | null>;
function mem(...rows: [sub: string, title: string, source: string, reason: string, ruleKey: string | null][]): Mem {
  const out: Mem = {};
  for (const [subscription, title, source, reason, rule_key] of rows) {
    out[`${subscription.trim().toLowerCase()}::${title.trim().toLowerCase()}`] = { subscription, title, source, reason, rule_key };
  }
  return out;
}

const RK1 = 'configurationFindings|rule-1';
const RK2 = 'hostConfigurationRuleAssessments|rule-2';
const RK3 = 'inventoryFindings|rule-3';

interface Expected {
  matched: number;
  matchedAck: number;
  tempFlagged: number;
  loose: number;
  tempToConsume: number;
  /** Unmatched entries for scope { subscription } with no `seen`. */
  unmatched: number;
}
interface Case {
  name: string;
  memory: Mem;
  findings: (MemoryFindingLike & Record<string, unknown>)[];
  subscription: string;
  expected: Expected;
}

const F = (title: string, extra: Record<string, unknown> = {}): MemoryFindingLike & Record<string, unknown> => ({ title, ...extra });
const E = (matched: number, matchedAck: number, tempFlagged: number, loose: number, tempToConsume: number, unmatched: number): Expected => ({
  matched,
  matchedAck,
  tempFlagged,
  loose,
  tempToConsume,
  unmatched,
});

const CASES: Case[] = [
  { name: 'exact title match (excepted)', memory: mem(['sub-a', 'Open port 22', 'excepted', 'accepted', null]), findings: [F('Open port 22')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'exact match ignores case and whitespace on every side', memory: mem(['SUB-A ', '  Open Port 22', 'excepted', 'r', null]), findings: [F('  OPEN port 22 ', { _ruleKey: '  ' })], subscription: ' Sub-A', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'rule_key match with a changed title is loose', memory: mem(['sub-a', 'Old title', 'excepted', 'accepted', RK1]), findings: [F('New title', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'rule key compared lower-cased and trimmed', memory: mem(['sub-a', 'Old', 'excepted', 'r', ` ${RK1.toUpperCase()} `]), findings: [F('New', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'exact and rule match on the same entry are not loose', memory: mem(['sub-a', 'Same', 'excepted', 'r', RK1]), findings: [F('Same', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'exact acknowledged loses to a rule-only excepted (source order)', memory: mem(['sub-a', 'T', 'acknowledged', 'exact', null], ['sub-a', 'Other title', 'excepted', 'by rule', RK1]), findings: [F('T', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'exact excepted wins over rule-only excepted entry', memory: mem(['sub-a', 'T', 'excepted', 'exact', null], ['sub-a', 'Other', 'excepted', 'rule', RK1]), findings: [F('T', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'deleted exact restores as an exclusion', memory: mem(['sub-a', 'Gone', 'deleted', 'removed', null]), findings: [F('Gone')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'deleted rule-only is loose', memory: mem(['sub-a', 'Gone', 'deleted', 'removed', RK2]), findings: [F('Renamed', { _ruleKey: RK2 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'acknowledged exact gets kind acknowledge', memory: mem(['sub-a', 'Ack me', 'acknowledged', 'seen', null]), findings: [F('Ack me')], subscription: 'sub-a', expected: E(0, 1, 0, 0, 0, 0) },
  { name: 'acknowledged rule-only is loose and counted as ack', memory: mem(['sub-a', 'Ack me', 'acknowledged', 'seen', RK3]), findings: [F('Ack renamed', { _ruleKey: RK3 })], subscription: 'sub-a', expected: E(0, 1, 0, 1, 0, 0) },
  { name: 'temp_excepted exact flags the finding and consumes the entry', memory: mem(['sub-a', 'Temp', 'temp_excepted', 'once', null]), findings: [F('Temp')], subscription: 'sub-a', expected: E(0, 0, 1, 0, 1, 0) },
  { name: 'temp_excepted rule-only flags but is not loose', memory: mem(['sub-a', 'Temp', 'temp_excepted', 'once', RK1]), findings: [F('Temp renamed', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(0, 0, 1, 0, 1, 0) },
  { name: 'temp already flagged is not flagged or consumed again', memory: mem(['sub-a', 'Temp', 'temp_excepted', 'once', null]), findings: [F('Temp', { _wasTempActioned: true })], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'temp plus excepted on one finding', memory: mem(['sub-a', 'Both', 'temp_excepted', 'tmp', null], ['sub-a', 'Both renamed', 'excepted', 'perm', RK1]), findings: [F('Both', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 1, 1, 1, 0) },
  { name: 'temp consumes every temp entry matched by rule', memory: mem(['sub-a', 'T1', 'temp_excepted', 'a', RK1], ['sub-a', 'T2', 'temp_excepted', 'b', RK1]), findings: [F('T3', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(0, 0, 1, 0, 2, 0) },
  { name: 'finding with an active exception keeps it', memory: mem(['sub-a', 'Keep', 'excepted', 'memory reason', null]), findings: [F('Keep', { exception: { active: true, reason: 'manual' } })], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'finding with an inactive exception is overwritten', memory: mem(['sub-a', 'Over', 'excepted', 'memory reason', null]), findings: [F('Over', { exception: { active: false, reason: 'old' } })], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'entry of another subscription does not match', memory: mem(['sub-b', 'X', 'excepted', 'r', RK1]), findings: [F('X', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'rule match requires the same subscription', memory: mem(['sub-a', 'X1', 'excepted', 'r', RK1], ['sub-b', 'X2', 'excepted', 'r', RK1]), findings: [F('Y', { _ruleKey: RK1 })], subscription: 'sub-b', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'findings without a title and null findings are skipped', memory: mem(['sub-a', 'X', 'excepted', 'r', null]), findings: [F(''), { title: null }, null as never, F('X')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'empty memory', memory: {}, findings: [F('A'), F('B', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'empty findings: every in-scope entry is unmatched', memory: mem(['sub-a', 'A', 'excepted', 'r', null], ['sub-a', 'B', 'deleted', 'r', RK1], ['sub-b', 'C', 'excepted', 'r', null]), findings: [], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 2) },
  { name: 'duplicate rule entries: the first excepted entry supplies the reason', memory: mem(['sub-a', 'T1', 'excepted', 'first', RK1], ['sub-a', 'T2', 'excepted', 'second', RK1]), findings: [F('T9', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'duplicate sources on one rule: excepted beats deleted beats acknowledged', memory: mem(['sub-a', 'A', 'acknowledged', 'ack', RK1], ['sub-a', 'B', 'deleted', 'del', RK1], ['sub-a', 'C', 'excepted', 'exc', RK1]), findings: [F('Z', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'deleted beats acknowledged when no excepted entry exists', memory: mem(['sub-a', 'A', 'acknowledged', 'ack', RK1], ['sub-a', 'B', 'deleted', 'del', RK1]), findings: [F('Z', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'several findings of one rule are each restored loosely', memory: mem(['sub-a', 'Old', 'excepted', 'r', RK1]), findings: [F('Inst 1', { _ruleKey: RK1 }), F('Inst 2', { _ruleKey: RK1 }), F('Inst 3', { _ruleKey: RK2 })], subscription: 'sub-a', expected: E(2, 0, 0, 2, 0, 0) },
  { name: 'entry without rule_key matches by title only', memory: mem(['sub-a', 'Legacy', 'excepted', 'r', null]), findings: [F('Legacy renamed', { _ruleKey: RK1 })], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 1) },
  { name: 'entry missing source and reason defaults to excepted / empty', memory: { 'sub-a::bare': { subscription: 'sub-a', title: 'bare' } }, findings: [F('bare')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'entry without subscription/title fields derives them from the key', memory: { 'sub-a::from key': { source: 'excepted', reason: 'k' } }, findings: [F('From Key')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'key without separator becomes a title with no subscription', memory: { 'orphan-key': { source: 'excepted' } }, findings: [F('orphan-key')], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'null entry value', memory: { 'sub-a::nullish': null }, findings: [F('nullish')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'unknown source is carried but never restored', memory: mem(['sub-a', 'Odd', 'mystery', 'r', null]), findings: [F('Odd')], subscription: 'sub-a', expected: E(0, 0, 0, 0, 0, 0) },
  { name: 'merged pipeline finding restored in the first contributing subscription', memory: mem(['sub-a', 'Merged', 'excepted', 'r-a', RK1], ['sub-b', 'Merged', 'acknowledged', 'r-b', RK1]), findings: [F('Merged', { _ruleKey: RK1, _sourceSubscriptions: ['sub-a', 'sub-b'] })], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 0) },
  { name: 'merged pipeline finding restored in the second contributing subscription', memory: mem(['sub-a', 'Merged', 'excepted', 'r-a', RK1], ['sub-b', 'Merged', 'acknowledged', 'r-b', RK1]), findings: [F('Merged', { _ruleKey: RK1, _sourceSubscriptions: ['sub-a', 'sub-b'] })], subscription: 'sub-b', expected: E(0, 1, 0, 0, 0, 0) },
  { name: 'single _sourceSubscription finding with a retitled rule', memory: mem(['sub-c', 'Old name', 'deleted', 'r', RK2]), findings: [F('New name', { _ruleKey: RK2, _sourceSubscription: 'sub-c' })], subscription: 'sub-c', expected: E(1, 0, 0, 1, 0, 0) },
  { name: 'unmatched entries stay unmatched next to matched ones', memory: mem(['sub-a', 'Hit', 'excepted', 'r', null], ['sub-a', 'Stale 1', 'excepted', 'r', RK1], ['sub-a', 'Stale 2', 'deleted', 'r', null], ['sub-b', 'Elsewhere', 'excepted', 'r', null]), findings: [F('Hit')], subscription: 'sub-a', expected: E(1, 0, 0, 0, 0, 2) },
  { name: 'mixed: all four sources in one import', memory: mem(['sub-a', 'E', 'excepted', 'e', null], ['sub-a', 'D', 'deleted', 'd', null], ['sub-a', 'A', 'acknowledged', 'a', null], ['sub-a', 'T', 'temp_excepted', 't', null]), findings: [F('E'), F('D'), F('A'), F('T')], subscription: 'sub-a', expected: E(2, 1, 1, 0, 1, 0) },
];

const SCOPES: { name: string; scope: (sub: string) => UnmatchedScope }[] = [
  { name: 'subscription only', scope: (s) => ({ subscription: s }) },
  { name: 'queryType configurationFindings', scope: (s) => ({ subscription: s, queryType: 'configurationFindings' }) },
  { name: 'queryType in mixed case', scope: (s) => ({ subscription: s, queryType: 'HostConfigurationRuleAssessments' }) },
  { name: 'failedTypes inventoryFindings', scope: (s) => ({ subscription: s, failedTypes: ['inventoryFindings'] }) },
  { name: 'failedTypes padded and mixed case', scope: (s) => ({ subscription: s, failedTypes: [' CONFIGURATIONFINDINGS '] }) },
  { name: 'empty subscription', scope: () => ({ subscription: '' }) },
];

describe('applyMemoryToFindings + computeUnmatchedEntries parity with the legacy module', () => {
  it('has at least 25 cases', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(25);
  });

  describe.each(CASES)('$name', (c) => {
    it('entry list, apply result, mutated findings and unmatched lists are identical', () => {
      const legacyList = legacy.memoryEntriesToList(clone(c.memory));
      const portList = memoryEntriesToList(clone(c.memory));
      expect(portList).toEqual(legacyList);

      const legacyFindings = clone(c.findings);
      const portFindings = clone(c.findings);
      const legacyRes = legacy.applyMemoryToFindings(legacyFindings, legacyList, c.subscription);
      const portRes = applyMemoryToFindings(portFindings, portList, c.subscription);

      expect({ ...portRes, matchedKeys: [...portRes.matchedKeys].sort() }).toEqual({ ...legacyRes, matchedKeys: [...legacyRes.matchedKeys].sort() });
      expect(portFindings).toEqual(legacyFindings);

      // A repeated call (a second import) must behave identically too.
      const legacyAgain = legacy.applyMemoryToFindings(legacyFindings, legacyList, c.subscription);
      const portAgain = applyMemoryToFindings(portFindings, portList, c.subscription);
      expect({ ...portAgain, matchedKeys: [...portAgain.matchedKeys].sort() }).toEqual({ ...legacyAgain, matchedKeys: [...legacyAgain.matchedKeys].sort() });
      expect(portFindings).toEqual(legacyFindings);

      const seen = c.findings.map((f) => ({ subscription: c.subscription, title: f?.title, ruleKey: f?._ruleKey }));
      for (const s of SCOPES) {
        const scope = s.scope(c.subscription);
        for (const keys of [legacyRes.matchedKeys, null]) {
          for (const seenArg of [undefined, seen, [{ subscription: 'other-sub', title: 'x' }]]) {
            const l = legacy.computeUnmatchedEntries(legacyList, keys, scope, seenArg);
            const p = computeUnmatchedEntries(portList, keys, scope, seenArg);
            expect(p, `${s.name}`).toEqual(l);
          }
        }
      }
    });

    it('matches the expected outcome (guards against both sides being trivially empty)', () => {
      const list = memoryEntriesToList(clone(c.memory));
      const findings = clone(c.findings);
      const res = applyMemoryToFindings(findings, list, c.subscription);
      expect({
        matched: res.matched,
        matchedAck: res.matchedAck,
        tempFlagged: res.tempFlagged,
        loose: res.loose,
        tempToConsume: res.tempToConsume.length,
        unmatched: computeUnmatchedEntries(list, res.matchedKeys, { subscription: c.subscription }).length,
      }).toEqual(c.expected);
    });
  });

  it('restores concrete fields: reason, kind, loose and temp flags', () => {
    const list = memoryEntriesToList(
      mem(
        ['sub-a', 'Old', 'excepted', 'why', RK1],
        ['sub-a', 'Ack', 'acknowledged', 'seen it', null],
        ['sub-a', 'Tmp', 'temp_excepted', 'once', null],
      ),
    );
    const findings: (MemoryFindingLike & Record<string, unknown>)[] = [F('New', { _ruleKey: RK1 }), F('Ack'), F('Tmp')];
    const res = applyMemoryToFindings(findings, list, 'sub-a');
    expect(findings[0]).toMatchObject({ exception: { active: true, reason: 'why' }, _matchedLoosely: true });
    expect(findings[1]).toMatchObject({ exception: { active: true, reason: 'seen it', kind: 'acknowledge' } });
    expect(findings[1]?._matchedLoosely).toBeUndefined();
    expect(findings[2]).toMatchObject({ _wasTempActioned: true, _tempActionReason: 'excepted' });
    expect(findings[2]?.exception).toBeUndefined();
    expect(res.tempToConsume).toEqual([{ subscription: 'sub-a', title: 'tmp' }]);
  });
});

describe('computeUnmatchedEntries parity on hand-built lists', () => {
  const list = memoryEntriesToList(
    mem(
      ['sub-a', 'By title', 'excepted', 'r1', null],
      ['sub-a', 'By rule', 'deleted', 'r2', RK1],
      ['sub-a', 'Host rule', 'acknowledged', 'r3', RK2],
      ['sub-a', 'Inventory rule', 'temp_excepted', 'r4', RK3],
      ['sub-b', 'Other sub', 'excepted', 'r5', RK1],
    ),
  );
  const seenTable: { name: string; seen: { subscription?: string; title?: string; ruleKey?: string }[] | undefined; scope: UnmatchedScope; expectCount: number }[] = [
    { name: 'no seen: everything in scope', seen: undefined, scope: { subscription: 'sub-a' }, expectCount: 4 },
    { name: 'seen by title', seen: [{ subscription: 'sub-a', title: ' BY TITLE ' }], scope: { subscription: 'sub-a' }, expectCount: 3 },
    { name: 'seen by rule key', seen: [{ subscription: 'sub-a', title: 'renamed', ruleKey: RK1.toUpperCase() }], scope: { subscription: 'sub-a' }, expectCount: 3 },
    { name: 'seen without subscription applies everywhere', seen: [{ title: 'by title' }, { ruleKey: RK3 }], scope: { subscription: 'sub-a' }, expectCount: 2 },
    { name: 'seen in another subscription does not hide the entry', seen: [{ subscription: 'sub-b', title: 'by title' }], scope: { subscription: 'sub-a' }, expectCount: 4 },
    { name: 'queryType keeps only that type, drops title-only', seen: undefined, scope: { subscription: 'sub-a', queryType: 'configurationFindings' }, expectCount: 1 },
    { name: 'queryType prefix must end at the separator', seen: undefined, scope: { subscription: 'sub-a', queryType: 'configuration' }, expectCount: 0 },
    { name: 'failedTypes drops that type and all title-only entries', seen: undefined, scope: { subscription: 'sub-a', failedTypes: ['hostConfigurationRuleAssessments'] }, expectCount: 2 },
    { name: 'empty failedTypes behaves as absent', seen: undefined, scope: { subscription: 'sub-a', failedTypes: [] }, expectCount: 4 },
    { name: 'blank subscription yields nothing', seen: undefined, scope: { subscription: '  ' }, expectCount: 0 },
    { name: 'sub-b scope', seen: undefined, scope: { subscription: 'SUB-B' }, expectCount: 1 },
  ];
  it.each(seenTable)('$name', ({ seen, scope, expectCount }) => {
    const l = legacy.computeUnmatchedEntries(list, new Set<string>(), scope, seen);
    const p = computeUnmatchedEntries(list, new Set<string>(), scope, seen);
    expect(p).toEqual(l);
    expect(p).toHaveLength(expectCount);
  });

  it('a matched key removes the entry; null scope/matchedKeys are tolerated', () => {
    const keys = new Set(['sub-a::by title']);
    expect(computeUnmatchedEntries(list, keys, { subscription: 'sub-a' })).toEqual(legacy.computeUnmatchedEntries(list, keys, { subscription: 'sub-a' }));
    expect(computeUnmatchedEntries(list, keys, { subscription: 'sub-a' })).toHaveLength(3);
    expect(computeUnmatchedEntries(list, undefined, null)).toEqual(legacy.computeUnmatchedEntries(list, undefined, null));
  });
});

describe('buildRuleKey parity', () => {
  const table: { name: string; item: unknown; qt: unknown; expected: string | null }[] = [
    { name: 'configurationFindings', item: { rule: { id: 'Rule-1' } }, qt: 'configurationFindings', expected: 'configurationfindings|rule-1' },
    { name: 'hostConfigurationRuleAssessments', item: { rule: { id: 'R2' } }, qt: 'hostConfigurationRuleAssessments', expected: 'hostconfigurationruleassessments|r2' },
    { name: 'inventoryFindings', item: { rule: { id: ' r3 ' } }, qt: ' inventoryFindings ', expected: 'inventoryfindings|r3' },
    { name: 'issues via sourceRules', item: { sourceRules: [{ id: 'SR-1' }], control: { id: 'C-1' } }, qt: 'issues', expected: 'issues|sr-1' },
    { name: 'issues falls back to control', item: { sourceRules: [], control: { id: 'C-1' } }, qt: 'issues', expected: 'issues|c-1' },
    { name: 'issues with a string source rule falls back to control', item: { sourceRules: ['x'], control: { id: 'C-2' } }, qt: 'issues', expected: 'issues|c-2' },
    { name: 'issues with an id-less first rule falls back to control', item: { sourceRules: [{ name: 'n' }], control: { id: 'C-3' } }, qt: 'issues', expected: 'issues|c-3' },
    { name: 'issues without any id', item: { id: 'issue-instance' }, qt: 'issues', expected: null },
    { name: 'numeric rule id', item: { rule: { id: 42 } }, qt: 'configurationFindings', expected: 'configurationfindings|42' },
    { name: 'zero rule id', item: { rule: { id: 0 } }, qt: 'configurationFindings', expected: 'configurationfindings|0' },
    { name: 'blank rule id', item: { rule: { id: '   ' } }, qt: 'configurationFindings', expected: null },
    { name: 'missing rule', item: {}, qt: 'configurationFindings', expected: null },
    { name: 'null rule', item: { rule: null }, qt: 'inventoryFindings', expected: null },
    { name: 'type without a rule id', item: { rule: { id: 'x' }, id: 'node' }, qt: 'vulnerabilities', expected: null },
    { name: 'empty type', item: { rule: { id: 'x' } }, qt: '', expected: null },
    { name: 'null type', item: { rule: { id: 'x' } }, qt: null, expected: null },
    { name: 'null item', item: null, qt: 'configurationFindings', expected: null },
  ];
  it.each(table)('$name', ({ item, qt, expected }) => {
    const l = legacy.buildRuleKey(item as never, qt as never);
    expect(buildRuleKey(item as never, qt as never)).toBe(l);
    expect(l).toBe(expected);
  });
});

describe('norm / memorySubscriptionsForSave / memorySubscriptionsForRemove parity', () => {
  it.each([[null], [undefined], [''], ['  A b '], [5], [{}]])('norm(%j)', (v) => {
    expect(norm(v)).toBe(legacy.norm(v));
  });

  const subs: { name: string; f: unknown }[] = [
    { name: 'null finding', f: null },
    { name: 'no subscription', f: {} },
    { name: 'single _sourceSubscription', f: { _sourceSubscription: 'sub-a' } },
    { name: 'merged list', f: { _sourceSubscriptions: ['sub-a', 'sub-b'], _sourceSubscription: 'sub-a, sub-b' } },
    { name: 'merged list with duplicates, blanks and non-strings', f: { _sourceSubscriptions: ['sub-a', '', 'sub-a', 7, null, 'sub-b'] } },
    { name: 'empty merged list falls back to single', f: { _sourceSubscriptions: [], _sourceSubscription: 'sub-c' } },
    { name: 'non-array merged list', f: { _sourceSubscriptions: 'sub-a', _sourceSubscription: 'sub-d' } },
    { name: 'single not covered by the list is added for remove only', f: { _sourceSubscriptions: ['sub-a'], _sourceSubscription: 'sub-a, sub-b' } },
    { name: 'non-string single', f: { _sourceSubscription: 12 } },
  ];
  it.each(subs)('$name', ({ f }) => {
    expect(memorySubscriptionsForSave(f as never)).toEqual(legacy.memorySubscriptionsForSave(f as never));
    expect(memorySubscriptionsForRemove(f as never)).toEqual(legacy.memorySubscriptionsForRemove(f as never));
  });
  it('remove adds the legacy comma-joined single entry on top of the list', () => {
    const f = { _sourceSubscriptions: ['sub-a'], _sourceSubscription: 'sub-a, sub-b' };
    expect(memorySubscriptionsForSave(f)).toEqual(['sub-a']);
    expect(memorySubscriptionsForRemove(f)).toEqual(['sub-a', 'sub-a, sub-b']);
  });
});

describe('memoryEntriesToList parity on odd inputs', () => {
  it.each([[null], [undefined], [{}]])('empty input %j', (v) => {
    expect(memoryEntriesToList(v as never)).toEqual(legacy.memoryEntriesToList(v as never));
    expect(memoryEntriesToList(v as never)).toEqual([]);
  });
  it('mixed-case, padded and partial entries', () => {
    const input: Mem = {
      'SUB-A::Mixed Case': { subscription: ' SUB-A ', title: ' Mixed Case ', source: 'deleted', reason: 'r', rule_key: ' ConfigurationFindings|R1 ' },
      'sub-a::no fields': {},
      'sub-a::title only key': { title: 'Explicit' },
      'sub-a::blank rule': { subscription: 'sub-a', title: 'x', rule_key: '   ' },
      'a::b::c': { source: 'acknowledged' },
    };
    const l = legacy.memoryEntriesToList(clone(input));
    expect(memoryEntriesToList(clone(input))).toEqual(l);
    expect(l.find((e) => e.key === 'a::b::c')).toMatchObject({ subscription: 'a', title: 'b::c', source: 'acknowledged' });
    expect(l.find((e) => e.key === 'sub-a::blank rule')?.ruleKey).toBeNull();
  });
});

describe('dropEntryPairs parity with dropMemoryEntry DELETE bodies', () => {
  const table: { name: string; entry: Record<string, unknown>; expected: { subscription: string; title: string }[] }[] = [
    { name: 'single subscription row', entry: { subscription: 'sub-a', title: 'T' }, expected: [{ subscription: 'sub-a', title: 'T' }] },
    { name: 'subscriptions list shares the title', entry: { subscription: 'sub-a, sub-b', title: 'T', subscriptions: ['sub-a', 'sub-b'] }, expected: [{ subscription: 'sub-a', title: 'T' }, { subscription: 'sub-b', title: 'T' }] },
    { name: 'entries list wins over subscriptions', entry: { subscription: 'sub-a, sub-b', title: 'T1', subscriptions: ['sub-a', 'sub-b'], entries: [{ subscription: 'sub-a', title: 'T1' }, { subscription: 'sub-b', title: 'T2' }] }, expected: [{ subscription: 'sub-a', title: 'T1' }, { subscription: 'sub-b', title: 'T2' }] },
    { name: 'empty lists fall back to the single pair', entry: { subscription: 'sub-a', title: 'T', subscriptions: [], entries: [] }, expected: [{ subscription: 'sub-a', title: 'T' }] },
  ];
  it.each(table)('$name', async ({ entry, expected }) => {
    const calls: { subscription: string; title: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: { body: string }) => {
        const b = JSON.parse(init.body) as { subscription: string; title: string };
        calls.push({ subscription: b.subscription, title: b.title });
        return Promise.resolve({ ok: true });
      }),
    );
    await legacy.dropMemoryEntry('p1', clone(entry));
    expect(dropEntryPairs(clone(entry))).toEqual(calls);
    expect(calls).toEqual(expected);
  });
});
