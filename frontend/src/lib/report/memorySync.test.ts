/**
 * The Product Memory planner (package D): a golden table of every action x finding source x subscriptions x rule key, checked against an
 * ORACLE written from the legacy code (findings.js `saveToProductMemory` / `removeFromProductMemory` / the temporary-action handler /
 * the delete flows) that takes its subscription lists from the legacy `memory-match.js` itself. All inputs are synthetic.
 */
import { describe, expect, it } from 'vitest';
import type { DocFinding } from './doc';
import {
  dequeuePending,
  enqueuePending,
  inverseAction,
  pendingKey,
  planInverse,
  planMemory,
  rollbackEffects,
  sanitizePending,
  snapshotOf,
  subjectFromDoc,
  type DismissState,
  type MemoryAction,
  type MemoryEffect,
  type MemorySubject,
} from './memorySync';

// @ts-expect-error untyped legacy ESM, loaded for parity only
const legacyModule: unknown = await import('../../../../static/js/src/memory-match.js');
interface Legacy {
  memorySubscriptionsForSave: (f: unknown) => string[];
  memorySubscriptionsForRemove: (f: unknown) => string[];
}
const legacy = legacyModule as Legacy;

/* ------------------------------------------------------------------ the subjects: one per way a finding gets its subscriptions */
interface LegacyShape {
  _sourceSubscription?: string;
  _sourceSubscriptions?: string[];
  subscription?: string;
  _pipelineScan?: true;
  _ruleKey?: string;
}
const SOURCES: Record<string, LegacyShape> = {
  manual: {},
  'browser import (one sub, rule key)': { _sourceSubscription: 'Sub-A', _ruleKey: 'configurationfindings|r-1' },
  'browser import (one sub, no rule key)': { _sourceSubscription: 'Sub-A' },
  'pipeline single sub': { _sourceSubscriptions: ['sub-a'], _sourceSubscription: 'sub-a', _pipelineScan: true, _ruleKey: 'inventoryfindings|r-2' },
  'pipeline merged (2 subs)': { _sourceSubscriptions: ['sub-a', 'sub-b'], _sourceSubscription: 'sub-a', _pipelineScan: true, _ruleKey: 'hostconfigurationruleassessments|r-3' },
  'pipeline merged, no rule key, duplicate sub listed': { _sourceSubscriptions: ['sub-a', 'sub-a', 'sub-c'], _pipelineScan: true },
  'plain subscription field only (temporary fallback)': { subscription: 'sub-z' },
  'single sub + plain field': { _sourceSubscription: 'sub-q', subscription: 'sub-z' },
};
const subjectOfLegacy = (title: string, f: LegacyShape): MemorySubject => ({
  title,
  ...(f._ruleKey ? { ruleKey: f._ruleKey } : {}),
  ...(f._sourceSubscriptions ? { sourceSubscriptions: f._sourceSubscriptions } : {}),
  ...(f._sourceSubscription ? { sourceSubscription: f._sourceSubscription } : {}),
  ...(f.subscription ? { subscription: f.subscription } : {}),
  ...(f._pipelineScan ? { pipelineScan: true } : {}),
});

/** The legacy write body for one subscription (`saveToProductMemory`): `rule_key` only when the finding has one. */
const writeBody = (sub: string, title: string, source: string, reason: string, ruleKey?: string): MemoryEffect => ({
  op: 'write',
  subscription: sub,
  title,
  reason,
  source: source as never,
  ...(ruleKey ? { ruleKey } : {}),
});

/** The legacy plan of an action, spelled out from the legacy source (NOT by calling the planner). */
function oracle(f: LegacyShape, title: string, action: MemoryAction, hasProduct: boolean): MemoryEffect[] {
  if (!hasProduct) return [];
  const saveSubs = legacy.memorySubscriptionsForSave(f);
  const removeSubs = legacy.memorySubscriptionsForRemove(f);
  switch (action.type) {
    case 'dismiss': {
      if (action.kind === 'temporary') {
        // tempActionSelected: subscriptions = memorySubscriptionsForSave(f); if none, fall back to finding.subscription; reason ''; source 'temp_excepted'
        const subs = saveSubs.length ? saveSubs : f.subscription ? [f.subscription] : [];
        return subs.map((s) => writeBody(s, title, 'temp_excepted', '', f._ruleKey));
      }
      return saveSubs.map((s) => writeBody(s, title, action.kind === 'acknowledge' ? 'acknowledged' : 'excepted', action.reason, f._ruleKey));
    }
    case 'restore':
      return removeSubs.map((s) => ({ op: 'remove', subscription: s, title, ...(f._ruleKey ? { ruleKey: f._ruleKey } : {}), ...(f._pipelineScan === true ? { clearSiblings: true as const } : {}) }));
    case 'delete':
      if (action.all || action.ruleCovered) return [];
      return saveSubs.map((s) => writeBody(s, title, 'deleted', action.reason, f._ruleKey));
  }
}

const ACTIONS: Array<[string, MemoryAction]> = [
  ['exclude', { type: 'dismiss', kind: 'exclude', reason: 'accepted risk' }],
  ['exclude without a reason', { type: 'dismiss', kind: 'exclude', reason: '' }],
  ['acknowledge', { type: 'dismiss', kind: 'acknowledge', reason: 'known' }],
  ['temporary', { type: 'dismiss', kind: 'temporary', reason: 'ignored: a temporary action has no reason' }],
  ['restore', { type: 'restore' }],
  ['delete', { type: 'delete', reason: 'was excluded' }],
  ['delete (a filter rule covers it)', { type: 'delete', reason: '', ruleCovered: true }],
  ['delete all', { type: 'delete', reason: '', all: true }],
];

describe('planMemory: golden table (action x source x subscriptions x rule key) against the legacy rules', () => {
  for (const [sourceName, shape] of Object.entries(SOURCES)) {
    for (const [actionName, action] of ACTIONS) {
      for (const hasProduct of [true, false]) {
        it(`${actionName} | ${sourceName} | ${hasProduct ? 'product' : 'no product'}`, () => {
          const title = 'Example finding 001';
          const plan = planMemory(subjectOfLegacy(title, shape), action, { hasProduct });
          expect(plan.effects).toEqual(oracle(shape, title, action, hasProduct));
          // The temporary kind is the only transaction, and only when there is something to write.
          expect(plan.transactional).toBe(action.type === 'dismiss' && action.kind === 'temporary' && plan.effects.length > 0);
        });
      }
    }
  }
});

describe('planMemory: the user note', () => {
  const wiz = subjectOfLegacy('T', SOURCES['pipeline merged (2 subs)'] as LegacyShape);
  const manual = subjectOfLegacy('T', {});
  const exclude: MemoryAction = { type: 'dismiss', kind: 'exclude', reason: '' };

  it('says how many entries were saved, or why nothing was', () => {
    expect(planMemory(wiz, exclude, { hasProduct: true }).note).toEqual({ kind: 'saved', count: 2 });
    expect(planMemory(wiz, exclude, { hasProduct: false }).note).toEqual({ kind: 'noProduct' });
    expect(planMemory(manual, exclude, { hasProduct: true }).note).toEqual({ kind: 'noSubscription' });
    expect(planMemory(wiz, { type: 'delete', reason: '', ruleCovered: true }, { hasProduct: true }).note).toEqual({ kind: 'ruleCovered' });
  });

  it('the temporary fallbacks have their own outcomes (no product / no source subscription) and write nothing', () => {
    const temp: MemoryAction = { type: 'dismiss', kind: 'temporary', reason: '' };
    expect(planMemory(wiz, temp, { hasProduct: false })).toEqual({ effects: [], note: { kind: 'noProduct' }, transactional: false });
    expect(planMemory(manual, temp, { hasProduct: true })).toEqual({ effects: [], note: { kind: 'noSubscription' }, transactional: false });
    // The plain `subscription` field rescues a finding that has no `_source*` fields (findings.js 4281).
    expect(planMemory({ title: 'T', subscription: 'sub-z' }, temp, { hasProduct: true }).effects).toHaveLength(1);
  });

  it('delete all says nothing at all (legacy writes no memory there); restoring says "removed" only when something can be removed', () => {
    expect(planMemory(wiz, { type: 'delete', reason: '', all: true }, { hasProduct: true })).toEqual({ effects: [], note: null, transactional: false });
    expect(planMemory(manual, { type: 'restore' }, { hasProduct: true }).note).toBeNull();
    expect(planMemory(wiz, { type: 'restore' }, { hasProduct: true }).note).toEqual({ kind: 'removed' });
  });

  it('a finding without a title is never remembered (legacy returns silently)', () => {
    expect(planMemory({ title: '', sourceSubscriptions: ['s'] }, exclude, { hasProduct: true })).toEqual({ effects: [], note: null, transactional: false });
  });

  it('every write carries the rule key, and a restore sweeps siblings ONLY for a pipeline-scanned finding', () => {
    const one = subjectOfLegacy('T', SOURCES['browser import (one sub, rule key)'] as LegacyShape);
    const pipe = subjectOfLegacy('T', SOURCES['pipeline merged (2 subs)'] as LegacyShape);
    expect(planMemory(one, exclude, { hasProduct: true }).effects.every((e) => e.ruleKey === 'configurationfindings|r-1')).toBe(true);
    expect(planMemory(one, { type: 'restore' }, { hasProduct: true }).effects).toEqual([{ op: 'remove', subscription: 'Sub-A', title: 'T', ruleKey: 'configurationfindings|r-1' }]);
    expect(planMemory(pipe, { type: 'restore' }, { hasProduct: true }).effects.every((e) => e.op === 'remove' && e.clearSiblings === true)).toBe(true);
  });
});

describe('inverse plans (the toast Undo)', () => {
  const wiz = subjectOfLegacy('T', SOURCES['pipeline merged (2 subs)'] as LegacyShape);
  const none: DismissState = { kind: null, reason: '' };
  const excluded: DismissState = { kind: 'exclude', reason: 'old reason' };
  const ctx = { hasProduct: true };

  it('undoing a dismissal removes the entries; undoing a restore dismisses again with the same reason', () => {
    const dismiss: MemoryAction = { type: 'dismiss', kind: 'acknowledge', reason: 'r' };
    expect(planInverse(wiz, dismiss, none, ctx).effects.map((e) => e.op)).toEqual(['remove', 'remove']);
    const back = planInverse(wiz, { type: 'restore' }, excluded, ctx);
    expect(back.effects).toEqual(planMemory(wiz, { type: 'dismiss', kind: 'exclude', reason: 'old reason' }, ctx).effects);
  });

  it('switching kind in place is undone by writing the previous kind with the previous reason', () => {
    const toAck: MemoryAction = { type: 'dismiss', kind: 'acknowledge', reason: 'old reason' };
    expect(planInverse(wiz, toAck, excluded, ctx).effects).toEqual(planMemory(wiz, { type: 'dismiss', kind: 'exclude', reason: 'old reason' }, ctx).effects);
  });

  it('deleting a normal finding is undone by removing the `deleted` entries; deleting a dismissed one puts its exception entry back', () => {
    const del: MemoryAction = { type: 'delete', reason: '' };
    expect(planInverse(wiz, del, none, ctx).effects.every((e) => e.op === 'remove')).toBe(true);
    const restoredException = planInverse(wiz, { type: 'delete', reason: 'old reason' }, excluded, ctx).effects;
    expect(restoredException.every((e) => e.op === 'write' && e.source === 'excepted' && e.reason === 'old reason')).toBe(true);
  });

  it('actions that wrote nothing have nothing to undo (delete all, rule-covered delete, a same-kind no-op)', () => {
    expect(inverseAction({ type: 'delete', reason: '', all: true }, excluded)).toBeNull();
    expect(inverseAction({ type: 'delete', reason: '', ruleCovered: true }, none)).toBeNull();
    expect(inverseAction({ type: 'dismiss', kind: 'exclude', reason: '' }, excluded)).toBeNull();
    expect(inverseAction({ type: 'restore' }, none)).toBeNull();
  });

  it('undoing a temporary dismissal of an already-dismissed finding is transactional again (it writes a temp entry back)', () => {
    const plan = planInverse(wiz, { type: 'restore' }, { kind: 'temporary', reason: '' }, ctx);
    expect(plan.transactional).toBe(true);
  });
});

describe('subjectFromDoc', () => {
  const doc = {
    title: 'T',
    _ruleKey: 'configurationfindings|r-1',
    _sourceSubscriptions: ['a', 'b'],
    _sourceSubscription: 'a',
    _pipelineScan: true as const,
    extra: { subscription: 'plain', other: 1 },
  } satisfies Pick<DocFinding, 'title' | '_ruleKey' | '_sourceSubscriptions' | '_sourceSubscription' | '_pipelineScan' | 'extra'>;

  it('reads the legacy `_` fields and the plain `subscription` fallback from `extra`', () => {
    expect(subjectFromDoc(doc)).toEqual({ title: 'T', ruleKey: 'configurationfindings|r-1', sourceSubscriptions: ['a', 'b'], sourceSubscription: 'a', subscription: 'plain', pipelineScan: true });
    expect(subjectFromDoc({ title: 'x', extra: {} })).toEqual({ title: 'x' });
  });
});

describe('the pending queue', () => {
  const w = (sub: string, title: string, source: 'excepted' | 'deleted' = 'excepted'): MemoryEffect => ({ op: 'write', subscription: sub, title, reason: '', source });
  const r = (sub: string, title: string): MemoryEffect => ({ op: 'remove', subscription: sub, title });

  it('keeps one entry per (product, subscription, title): the later decision wins and moves to the end', () => {
    let q = enqueuePending([], 'p1', [w('S', 'A'), w('S', 'B')]);
    q = enqueuePending(q, 'p1', [r(' s ', 'a')]); // the same entry (trimmed, lower-cased)
    expect(q.map((p) => `${p.op}:${p.title}`)).toEqual(['write:B', 'remove:a']);
    q = enqueuePending(q, 'p2', [w('S', 'B')]); // another product is another entry
    expect(q).toHaveLength(3);
    expect(enqueuePending(q, 'p2', [w('S', 'B')])).toEqual(q); // idempotent
    expect(pendingKey({ productId: 'p1', subscription: 'S', title: 'T' })).toBe(pendingKey({ productId: 'p1', subscription: ' s', title: 't ' }));
  });

  it('dequeue removes exactly the entries that were sent', () => {
    const q = enqueuePending([], 'p', [w('S', 'A'), w('S', 'B'), r('S', 'C')]);
    expect(dequeuePending(q, [q[0] as never, q[2] as never]).map((p) => p.title)).toEqual(['B']);
  });

  it('a persisted queue is read defensively (malformed items dropped, unknown sources dropped)', () => {
    expect(sanitizePending(null)).toEqual([]);
    expect(
      sanitizePending([
        { op: 'write', productId: 'p', subscription: 's', title: 't', reason: 5, source: 'excepted', ruleKey: 'a|b' },
        { op: 'write', productId: 'p', subscription: 's', title: 't', source: 'bogus' },
        { op: 'remove', productId: 'p', subscription: 's', title: 't', clearSiblings: true, marker: 'stale_dropped' },
        { op: 'remove', productId: '', subscription: 's', title: 't' },
        'junk',
      ]),
    ).toEqual([
      { op: 'write', productId: 'p', subscription: 's', title: 't', reason: '', source: 'excepted', ruleKey: 'a|b' },
      { op: 'remove', productId: 'p', subscription: 's', title: 't', clearSiblings: true, marker: 'stale_dropped' },
    ]);
  });
});

describe('temporary rollback (pure part): restore what existed, delete what did not', () => {
  const wrote = [
    { op: 'write', subscription: 'Sub-A', title: 'Example Title', reason: '', source: 'temp_excepted', ruleKey: 'configurationfindings|r-1' },
    { op: 'write', subscription: 'sub-b', title: 'Example Title', reason: '', source: 'temp_excepted' },
  ] as const;
  const list = [{ key: 'sub-a::example title', subscription: 'sub-a', title: 'example title', source: 'excepted', reason: 'permanent reason', ruleKey: 'configurationfindings|r-0' }];

  it('re-POSTs the pre-existing entry with its own source, reason and rule key; DELETEs the rest with title + subscription only', () => {
    const snap = snapshotOf(list, wrote);
    expect([...snap.keys()]).toEqual(['Sub-A']);
    expect(rollbackEffects(wrote, snap)).toEqual([
      { op: 'write', subscription: 'Sub-A', title: 'Example Title', reason: 'permanent reason', source: 'excepted', ruleKey: 'configurationfindings|r-0' },
      { op: 'remove', subscription: 'sub-b', title: 'Example Title' },
    ]);
  });
});
