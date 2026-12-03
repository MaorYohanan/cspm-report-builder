// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { classify, exclusionOf, rulesGate } from './filters';
import { make } from './testkit';
import type { WizRuleInput } from './types';

const rule = (over: Partial<WizRuleInput> & Pick<WizRuleInput, 'type' | 'operator' | 'pattern'>): WizRuleInput => ({ id: 'r1', active: true, ...over });

describe('classify', () => {
  const sa = make.eapm('e1', 'example-compute@developer.gserviceaccount.com', 'DELETE_PRINCIPAL');
  const keep = make.cfg('c1', 'Example finding 001', 'example-resource-001');
  const hit = make.cfg('c2', 'Example finding 002', 'example-resource-002');

  it('splits kept and excluded in the original order, with the reason and the rule id', () => {
    const rules = [rule({ id: '7', type: 'title', operator: 'contains', pattern: '002' })];
    const r = classify([hit, sa, keep], rules);
    expect(r.kept).toEqual([keep]);
    expect(r.excluded).toEqual([
      { item: hit, reason: 'rule', ruleId: '7' },
      { item: sa, reason: 'builtin' },
    ]);
  });

  it('runs the built-in filter first: a node both built-in and rule-matching is reported as builtin', () => {
    const r = classify([sa], [rule({ type: 'title', operator: 'contains', pattern: 'example' })]);
    expect(r.excluded).toEqual([{ item: sa, reason: 'builtin' }]);
  });

  it('applies the built-in filter even with no rules at all', () => {
    expect(classify([sa, keep], []).excluded.map((e) => e.reason)).toEqual(['builtin']);
  });

  it('ignores inactive rules and reports a rule without an id without the key', () => {
    expect(classify([hit], [rule({ type: 'title', operator: 'contains', pattern: '002', active: false })]).excluded).toEqual([]);
    const noId: WizRuleInput = { type: 'title', operator: 'contains', pattern: '002', active: true };
    expect(classify([hit], [noId]).excluded).toEqual([{ item: hit, reason: 'rule' }]);
  });

  it('decision D2: category rules use the REAL category of the node (an issue about a cluster is KSPM)', () => {
    const issue = make.issue('i1', 'Example finding 001', 'KUBERNETES_CLUSTER');
    const other = make.issue('i2', 'Example finding 002', 'OTHER');
    const r = classify([issue, other], [rule({ type: 'category', operator: 'contains', pattern: 'kspm' })]);
    expect(r.excluded.map((e) => e.item)).toEqual([issue]);
  });

  it('matches pair rules on the raw node: resource, path and pod namespace', () => {
    const pod = make.pod('p1', 'Example pod rule', 'example-pod-001', 'kube-system');
    const secret = make.secret('s1', 'Example secret 1', 'src/key.pem');
    const rules = [
      rule({ id: 'ns', type: 'title_namespace', operator: 'contains', pattern: 'pod', namespace: 'kube' }),
      rule({ id: 'path', type: 'title_path', operator: 'contains', pattern: 'secret', path: '.pem' }),
      rule({ id: 'res', type: 'title_resource', operator: 'contains', pattern: 'finding', resource: 'resource-002' }),
    ];
    const r = classify([pod, secret, keep, hit], rules);
    expect(r.excluded.map((e) => [String(e.item.node.id), e.ruleId])).toEqual([
      ['p1', 'ns'],
      ['s1', 'path'],
      ['c2', 'res'],
    ]);
  });

  it('never mutates its input', () => {
    const items = Object.freeze([hit, keep]);
    const rules = Object.freeze([rule({ type: 'title', operator: 'contains', pattern: '002' })]);
    expect(() => classify(items, rules)).not.toThrow();
    expect(items).toHaveLength(2);
  });

  it('exclusionOf answers for one node (what a table row asks)', () => {
    expect(exclusionOf(keep, [])).toBeNull();
    expect(exclusionOf(sa, [])).toEqual({ reason: 'builtin' });
    expect(exclusionOf(hit, [rule({ id: '3', type: 'title', operator: 'contains', pattern: '002' })])).toEqual({ reason: 'rule', ruleId: '3' });
  });
});

describe('rulesGate (decision D1: rules fail CLOSED)', () => {
  const ready = { status: 'ready' as const, rules: [rule({ type: 'title', operator: 'contains', pattern: 'x' })] };

  it('lets query and bulk import through only when the rules are ready, and hands over the rules', () => {
    for (const path of ['query', 'bulk'] as const) {
      expect(rulesGate(ready, path)).toEqual({ ok: true, rules: ready.rules });
      expect(rulesGate({ status: 'loading' }, path)).toEqual({ ok: false, reason: 'loading' });
      expect(rulesGate({ status: 'failed' }, path)).toEqual({ ok: false, reason: 'failed' });
    }
  });

  it('never blocks by-id (it applies no filter)', () => {
    expect(rulesGate({ status: 'failed' }, 'by-id')).toEqual({ ok: true, rules: [] });
    expect(rulesGate({ status: 'loading' }, 'by-id')).toEqual({ ok: true, rules: [] });
    expect(rulesGate(ready, 'by-id')).toEqual({ ok: true, rules: ready.rules });
  });

  it('defaults to the query path and accepts a screen state with extra fields (the retry callback)', () => {
    const screenState = { status: 'failed' as const, retry: () => undefined };
    expect(rulesGate(screenState)).toEqual({ ok: false, reason: 'failed' });
  });
});
